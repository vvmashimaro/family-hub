<?php
/**
 * 家长资讯的解析、去重和保留期。
 * 订阅地址写死在本文件里。抓取脚本不接受另外的网址或数据库。
 * 不要从浏览器直接打开本文件。
 *
 * Anthropic 的新闻页没有官方 RSS（/rss.xml、/news/rss.xml、/feed.xml 都是 404，
 * 页面里也没有 alternate feed）。智能体这一路改用 Google DeepMind 的官方博客订阅。
 */

declare(strict_types=1);

if (isset($_SERVER['SCRIPT_FILENAME']) && @realpath((string) $_SERVER['SCRIPT_FILENAME']) === @realpath(__FILE__)) {
    if (php_sapi_name() !== 'cli') {
        http_response_code(403);
        header('Content-Type: text/plain; charset=utf-8');
        header('Cache-Control: no-store');
        header('X-Robots-Tag: noindex');
        echo "只能在命令行运行\n";
        exit(1);
    }
    fwrite(STDERR, "请运行 api/news_fetch.php。\n");
    exit(1);
}

/** 最近 30 天。按北京时间计算，到期的文章会删掉。 */
const FH_NEWS_KEEP_DAYS = 30;

/** 每一路订阅每次最多留下这么多条（只要还在保留期内的）。 */
const FH_NEWS_PER_FEED = 40;

/** 单份订阅最多读这么多字节，避免把整站页面拉进内存。 */
const FH_NEWS_MAX_BYTES = 3145728;

const FH_NEWS_CHANNELS = ['agent', 'tech', 'opensource', 'business'];

final class FhNewsBusy extends RuntimeException
{
}

/**
 * 固定的公开 RSS。只保存标题、摘要、来源、原文链接、时间和分类。
 *
 * @return list<array{channel: string, source: string, url: string}>
 */
function fh_news_feeds(): array
{
    return [
        ['channel' => 'agent', 'source' => 'OpenAI', 'url' => 'https://openai.com/news/rss.xml'],
        // Anthropic 没有可用的官方 RSS，用同一类实验室新闻代替。
        ['channel' => 'agent', 'source' => 'DeepMind', 'url' => 'https://deepmind.google/blog/rss.xml'],
        ['channel' => 'tech', 'source' => '少数派', 'url' => 'https://sspai.com/feed'],
        ['channel' => 'tech', 'source' => '爱范儿', 'url' => 'https://www.ifanr.com/feed'],
        ['channel' => 'opensource', 'source' => '开源中国', 'url' => 'https://www.oschina.net/news/rss'],
        ['channel' => 'opensource', 'source' => 'GitHub', 'url' => 'https://blog.github.com/feed/'],
        ['channel' => 'business', 'source' => '36氪', 'url' => 'https://www.36kr.com/feed'],
    ];
}

function fh_news_argv_ok(array $argv): bool
{
    return count($argv) <= 1;
}

function fh_news_channel_ok(string $channel): bool
{
    return in_array($channel, FH_NEWS_CHANNELS, true);
}

function fh_news_is_parent_id(string $id): bool
{
    return $id === 'dad' || $id === 'mom';
}

/**
 * 列表接口的门禁。未登录和孩子都是 403，不返回文章。
 *
 * @param array<string, mixed>|null $user
 * @return array{status: int, error: string}
 */
function fh_news_gate(?array $user, string $method): array
{
    if ($method !== 'GET') {
        return ['status' => 405, 'error' => '不支持的请求'];
    }
    $id = is_array($user) ? (string) ($user['id'] ?? '') : '';
    if (!fh_news_is_parent_id($id)) {
        return ['status' => 403, 'error' => '只有爸爸妈妈可以看资讯'];
    }
    if (!empty($user['must_change_pin'])) {
        return ['status' => 403, 'error' => '请先修改 PIN'];
    }
    return ['status' => 200, 'error' => ''];
}

function fh_news_now(): DateTimeImmutable
{
    return new DateTimeImmutable('now', new DateTimeZone('Asia/Shanghai'));
}

/** 北京时间往前 30 天的同一时刻，再换成 UTC，用来比较库存的发布时间。 */
function fh_news_cutoff_utc(DateTimeImmutable $nowShanghai): DateTimeImmutable
{
    return $nowShanghai->setTimezone(new DateTimeZone('UTC'))->sub(new DateInterval('P' . FH_NEWS_KEEP_DAYS . 'D'));
}

function fh_news_is_kept(DateTimeImmutable $publishedUtc, DateTimeImmutable $nowShanghai): bool
{
    return $publishedUtc >= fh_news_cutoff_utc($nowShanghai);
}

function fh_news_plain(string $raw, int $max): string
{
    $text = $raw;
    for ($i = 0; $i < 2; $i++) {
        $text = html_entity_decode($text, ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $text = preg_replace('/<script\b[^>]*>.*?<\/script>/is', ' ', $text) ?? $text;
        $text = preg_replace('/<style\b[^>]*>.*?<\/style>/is', ' ', $text) ?? $text;
        $text = strip_tags($text);
    }
    if (function_exists('mb_scrub')) {
        $text = mb_scrub($text, 'UTF-8');
    }
    $text = str_replace("\0", '', $text);
    $text = preg_replace('/[\x00-\x1F\x7F]/u', ' ', $text) ?? $text;
    $text = preg_replace('/\s+/u', ' ', $text) ?? $text;
    $text = trim($text);
    $text = preg_replace('/\s*查看全文\s*$/u', '', $text) ?? $text;
    $text = preg_replace('/[#＃]?\s*欢迎关注爱范儿官方微信公众号.*$/u', '', $text) ?? $text;
    $text = preg_replace('/更多精彩内容第一时间为您奉上[。.]?\s*$/u', '', $text) ?? $text;
    $text = preg_replace('/[#＃\s]+$/u', '', $text) ?? $text;
    $text = trim($text);
    if ($max < 1) {
        return '';
    }
    if (mb_strlen($text) > $max) {
        $text = rtrim(mb_substr($text, 0, $max - 1)) . '…';
    }
    if (function_exists('mb_scrub')) {
        $text = mb_scrub($text, 'UTF-8');
    }
    return $text;
}

function fh_news_unescape_url(string $url): string
{
    $url = trim($url);
    for ($i = 0; $i < 2; $i++) {
        $next = html_entity_decode($url, ENT_QUOTES | ENT_HTML5, 'UTF-8');
        if ($next === $url) {
            break;
        }
        $url = trim($next);
    }
    return $url;
}

/** 只接受 http 或 https，拒绝 javascript:、带账号的链接和空白。 */
function fh_news_url_ok(string $url): bool
{
    if ($url === '' || strlen($url) > 1000) {
        return false;
    }
    if (preg_match('/[\x00-\x20\x7F<>\\\\"\'`]/', $url)) {
        return false;
    }
    $lower = strtolower($url);
    foreach (['javascript:', 'data:', 'vbscript:', 'file:', 'blob:'] as $bad) {
        if (str_contains($lower, $bad)) {
            return false;
        }
    }
    $parts = parse_url($url);
    if (!is_array($parts)) {
        return false;
    }
    $scheme = strtolower((string) ($parts['scheme'] ?? ''));
    if ($scheme !== 'http' && $scheme !== 'https') {
        return false;
    }
    if (isset($parts['user']) || isset($parts['pass'])) {
        return false;
    }
    $host = strtolower(trim((string) ($parts['host'] ?? ''), '[]'));
    if ($host === '' || $host === 'localhost' || str_ends_with($host, '.localhost') || str_ends_with($host, '.local')) {
        return false;
    }
    // 括号里的 IPv6（例如 [::1]）和带冒号的地址都不收。文章链接应是普通域名。
    if (str_contains($host, ':')) {
        return false;
    }
    if (filter_var($host, FILTER_VALIDATE_IP)) {
        $public = filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE);
        if ($public === false) {
            return false;
        }
    } elseif (!str_contains($host, '.')) {
        return false;
    }
    return true;
}

/** 去掉片段和常见跟踪参数，得到稳定的原文地址。不安全则返回空字符串。 */
function fh_news_canonical_url(string $url): string
{
    $url = fh_news_unescape_url($url);
    if (!fh_news_url_ok($url)) {
        return '';
    }
    $parts = parse_url($url);
    if (!is_array($parts)) {
        return '';
    }
    $scheme = strtolower((string) $parts['scheme']);
    $host = strtolower((string) $parts['host']);
    $port = isset($parts['port']) ? (int) $parts['port'] : 0;
    $path = (string) ($parts['path'] ?? '');
    if ($path === '') {
        $path = '/';
    }
    $query = [];
    if (!empty($parts['query'])) {
        parse_str((string) $parts['query'], $parsed);
        $drop = ['fbclid', 'gclid', 'mc_cid', 'mc_eid', '_ga', 'igshid', 'ref_src', 'spm'];
        foreach ($parsed as $key => $value) {
            if (!is_string($key) || is_array($value)) {
                continue;
            }
            $name = strtolower($key);
            if (str_starts_with($name, 'utm_') || in_array($name, $drop, true)) {
                continue;
            }
            if ($name === 'f' && (string) $value === 'rss') {
                continue;
            }
            $query[$key] = (string) $value;
        }
        ksort($query);
    }
    $portPart = '';
    if ($port > 0 && !(($scheme === 'https' && $port === 443) || ($scheme === 'http' && $port === 80))) {
        $portPart = ':' . $port;
    }
    $qs = $query === [] ? '' : ('?' . http_build_query($query, '', '&', PHP_QUERY_RFC3986));
    $out = $scheme . '://' . $host . $portPart . $path . $qs;
    if (!fh_news_url_ok($out) || strlen($out) > 500) {
        return '';
    }
    return $out;
}

function fh_news_parse_time(string $raw): ?DateTimeImmutable
{
    $raw = trim(preg_replace('/\s+/', ' ', $raw) ?? '');
    if ($raw === '') {
        return null;
    }
    try {
        $dt = new DateTimeImmutable($raw);
    } catch (Throwable $e) {
        $ts = strtotime($raw);
        if ($ts === false) {
            return null;
        }
        $dt = new DateTimeImmutable('@' . $ts);
    }
    return $dt->setTimezone(new DateTimeZone('UTC'));
}

function fh_news_mysql_utc(DateTimeImmutable $utc): string
{
    return $utc->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
}

function fh_news_mysql_to_iso(string $mysqlUtc): string
{
    $dt = DateTimeImmutable::createFromFormat('Y-m-d H:i:s', $mysqlUtc, new DateTimeZone('UTC'));
    if (!$dt instanceof DateTimeImmutable) {
        return '';
    }
    return $dt->format('Y-m-d\TH:i:s\Z');
}

/**
 * 给家长接口看的一条。多出来的字段（PIN、家庭文档）不会带上。
 * 链接不安全或标题是空的，就整条丢掉。
 *
 * @param array<string, mixed> $row
 * @return array{id: string, channel: string, source: string, title: string, summary: string, url: string, publishedAt: string}|null
 */
function fh_news_public_row(array $row): ?array
{
    $id = strtolower((string) ($row['id'] ?? ''));
    if (!preg_match('/^[a-f0-9]{32}$/', $id)) {
        return null;
    }
    $channel = (string) ($row['channel'] ?? '');
    if (!fh_news_channel_ok($channel)) {
        return null;
    }
    $url = fh_news_canonical_url((string) ($row['url'] ?? ''));
    if ($url === '') {
        return null;
    }
    $title = fh_news_plain((string) ($row['title'] ?? ''), 180);
    if ($title === '') {
        return null;
    }
    $source = fh_news_plain((string) ($row['source'] ?? ''), 40);
    if ($source === '') {
        return null;
    }
    $iso = fh_news_mysql_to_iso((string) ($row['published_at'] ?? ''));
    if ($iso === '') {
        return null;
    }
    return [
        'id' => $id,
        'channel' => $channel,
        'source' => $source,
        'title' => $title,
        'summary' => fh_news_plain((string) ($row['summary'] ?? ''), 240),
        'url' => $url,
        'publishedAt' => $iso,
    ];
}

/**
 * 已经有的去重键留在库里，这次不再当成新文章。
 *
 * @param list<string> $haveKeys
 * @param list<array<string, mixed>> $incoming
 * @return list<array<string, mixed>>
 */
function fh_news_merge_new(array $haveKeys, array $incoming): array
{
    $have = [];
    foreach ($haveKeys as $key) {
        $have[(string) $key] = true;
    }
    $out = [];
    foreach ($incoming as $item) {
        if (!is_array($item)) {
            continue;
        }
        $key = (string) ($item['dedupe_key'] ?? '');
        if ($key === '' || isset($have[$key])) {
            continue;
        }
        $have[$key] = true;
        $out[] = $item;
    }
    return $out;
}

function fh_news_load_xml(string $xml): SimpleXMLElement
{
    $xml = preg_replace('/^\xEF\xBB\xBF/', '', $xml) ?? $xml;
    if (strlen($xml) > FH_NEWS_MAX_BYTES) {
        throw new RuntimeException('订阅太大');
    }
    $head = ltrim(substr($xml, 0, 400));
    if (preg_match('/^(<!doctype\s+html|<html[\s>])/i', $head)) {
        throw new RuntimeException('订阅不是 RSS');
    }
    if (!preg_match('/<(rss|feed)\b/i', substr($xml, 0, 4000))) {
        throw new RuntimeException('订阅不是 RSS');
    }
    libxml_set_external_entity_loader(static function ($publicId, $systemId, $context) {
        return null;
    });
    $prev = libxml_use_internal_errors(true);
    try {
        $sx = simplexml_load_string($xml, 'SimpleXMLElement', LIBXML_NONET | LIBXML_NOCDATA | LIBXML_COMPACT);
    } finally {
        libxml_clear_errors();
        libxml_use_internal_errors($prev);
    }
    if (!$sx instanceof SimpleXMLElement) {
        throw new RuntimeException('订阅内容无法解析');
    }
    return $sx;
}

/**
 * 按本地名找子节点，默认命名空间和带前缀的命名空间都算。
 *
 * @return list<SimpleXMLElement>
 */
function fh_news_named_children(SimpleXMLElement $el, string $name): array
{
    $found = [];
    $push = static function (SimpleXMLElement $child) use (&$found, $name): void {
        if (strcasecmp($child->getName(), $name) !== 0) {
            return;
        }
        $found[] = $child;
    };
    foreach ($el->children() as $child) {
        $push($child);
    }
    $uris = [];
    foreach ($el->getNamespaces(true) as $uri) {
        if (is_string($uri) && $uri !== '') {
            $uris[$uri] = true;
        }
    }
    $own = $el->getNamespaces(false);
    if (isset($own['']) && is_string($own['']) && $own[''] !== '') {
        $uris[$own['']] = true;
    }
    foreach (array_keys($uris) as $uri) {
        foreach ($el->children($uri) as $child) {
            $push($child);
        }
    }
    return $found;
}

function fh_news_child_text(SimpleXMLElement $el, string $name): string
{
    $kids = fh_news_named_children($el, $name);
    if ($kids === []) {
        return '';
    }
    return trim((string) $kids[0]);
}

function fh_news_link_from(SimpleXMLElement $el): string
{
    $text = '';
    $href = '';
    $fallback = '';
    foreach (fh_news_named_children($el, 'link') as $node) {
        $value = trim((string) $node);
        if ($text === '' && $value !== '' && !str_contains($value, '<')) {
            $text = $value;
        }
        $attr = trim((string) $node['href']);
        if ($attr === '') {
            continue;
        }
        $rel = strtolower(trim((string) $node['rel']));
        if ($rel === '' || $rel === 'alternate') {
            if ($href === '') {
                $href = $attr;
            }
            continue;
        }
        if ($fallback === '') {
            $fallback = $attr;
        }
    }
    if ($text !== '') {
        return $text;
    }
    return $href !== '' ? $href : $fallback;
}

/**
 * @return array{title: string, link: string, summary: string, when: string}
 */
function fh_news_from_rss_item(SimpleXMLElement $item): array
{
    $link = fh_news_link_from($item);
    $summary = fh_news_child_text($item, 'description');
    if ($summary === '') {
        $summary = fh_news_child_text($item, 'encoded');
    }
    $when = fh_news_child_text($item, 'pubDate');
    if ($when === '') {
        $when = fh_news_child_text($item, 'date');
    }
    if ($link === '') {
        $link = fh_news_child_text($item, 'guid');
    }
    return [
        'title' => fh_news_child_text($item, 'title'),
        'link' => $link,
        'summary' => $summary,
        'when' => $when,
    ];
}

/**
 * @return array{title: string, link: string, summary: string, when: string}
 */
function fh_news_from_atom_entry(SimpleXMLElement $entry): array
{
    $link = fh_news_link_from($entry);
    $summary = fh_news_child_text($entry, 'summary');
    if ($summary === '') {
        $summary = fh_news_child_text($entry, 'content');
    }
    $when = fh_news_child_text($entry, 'published');
    if ($when === '') {
        $when = fh_news_child_text($entry, 'updated');
    }
    if ($link === '') {
        $link = fh_news_child_text($entry, 'id');
    }
    return [
        'title' => fh_news_child_text($entry, 'title'),
        'link' => $link,
        'summary' => $summary,
        'when' => $when,
    ];
}

/**
 * @param array{title: string, link: string, summary: string, when: string} $raw
 * @return array{id: string, dedupe_key: string, channel: string, source: string, title: string, summary: string, url: string, published_at: string}|null
 */
function fh_news_build_item(array $raw, string $channel, string $source, DateTimeImmutable $now): ?array
{
    if (!fh_news_channel_ok($channel)) {
        return null;
    }
    $source = fh_news_plain($source, 40);
    if ($source === '') {
        return null;
    }
    $url = fh_news_canonical_url($raw['link']);
    if ($url === '') {
        return null;
    }
    $title = fh_news_plain($raw['title'], 180);
    if ($title === '') {
        return null;
    }
    $published = fh_news_parse_time($raw['when']);
    if (!$published instanceof DateTimeImmutable) {
        return null;
    }
    $latest = $now->setTimezone(new DateTimeZone('UTC'))->add(new DateInterval('P2D'));
    if ($published > $latest) {
        return null;
    }
    if (!fh_news_is_kept($published, $now)) {
        return null;
    }
    $dedupe = hash('sha256', $channel . "\n" . $url);
    return [
        'id' => substr($dedupe, 0, 32),
        'dedupe_key' => $dedupe,
        'channel' => $channel,
        'source' => $source,
        'title' => $title,
        'summary' => fh_news_plain($raw['summary'], 240),
        'url' => $url,
        'published_at' => fh_news_mysql_utc($published),
    ];
}

/**
 * 解析一份 RSS 或 Atom，去掉过期、重复和不安全的条目，只留最新的若干条。
 *
 * @return list<array{id: string, dedupe_key: string, channel: string, source: string, title: string, summary: string, url: string, published_at: string}>
 */
function fh_news_prepare_items(string $xml, string $channel, string $source, DateTimeImmutable $now, int $limit = FH_NEWS_PER_FEED): array
{
    if (!fh_news_channel_ok($channel) || $limit < 1) {
        return [];
    }
    $sx = fh_news_load_xml($xml);
    $rawItems = [];
    $root = strtolower($sx->getName());
    if ($root === 'feed') {
        foreach (fh_news_named_children($sx, 'entry') as $entry) {
            $rawItems[] = fh_news_from_atom_entry($entry);
        }
    } else {
        $channels = fh_news_named_children($sx, 'channel');
        if ($channels === [] && $root === 'channel') {
            $channels = [$sx];
        }
        foreach ($channels as $channelNode) {
            foreach (fh_news_named_children($channelNode, 'item') as $item) {
                $rawItems[] = fh_news_from_rss_item($item);
            }
        }
        if ($rawItems === [] && $root !== 'rss' && $root !== 'channel' && $root !== 'rdf') {
            throw new RuntimeException('订阅不是 RSS');
        }
    }
    $built = [];
    foreach ($rawItems as $raw) {
        $item = fh_news_build_item($raw, $channel, $source, $now);
        if ($item !== null) {
            $built[] = $item;
        }
    }
    usort($built, static function (array $a, array $b): int {
        $cmp = strcmp($b['published_at'], $a['published_at']);
        return $cmp !== 0 ? $cmp : strcmp($a['id'], $b['id']);
    });
    $seen = [];
    $out = [];
    foreach ($built as $item) {
        if (isset($seen[$item['dedupe_key']])) {
            continue;
        }
        $seen[$item['dedupe_key']] = true;
        $out[] = $item;
        if (count($out) >= $limit) {
            break;
        }
    }
    return $out;
}

/**
 * 一路失败不影响其他路。$fetch 收到单条订阅配置，失败时抛异常。
 *
 * @param list<array{channel: string, source: string, url: string}> $feeds
 * @param callable(array{channel: string, source: string, url: string}): string $fetch
 * @return array{items: list<array<string, mixed>>, ok: int, failed: int, notes: list<string>}
 */
function fh_news_collect_feeds(array $feeds, callable $fetch, DateTimeImmutable $now): array
{
    $items = [];
    $ok = 0;
    $failed = 0;
    $notes = [];
    foreach ($feeds as $feed) {
        $source = fh_news_plain((string) ($feed['source'] ?? ''), 40);
        if ($source === '') {
            $source = '一路订阅';
        }
        try {
            $body = $fetch($feed);
            if (!is_string($body)) {
                throw new RuntimeException('订阅没有取到');
            }
            $parsed = fh_news_prepare_items($body, (string) ($feed['channel'] ?? ''), (string) ($feed['source'] ?? ''), $now, FH_NEWS_PER_FEED);
            foreach ($parsed as $item) {
                $items[] = $item;
            }
            $ok++;
            $notes[] = $source . ' 得到 ' . count($parsed) . ' 条';
        } catch (Throwable $e) {
            $failed++;
            $notes[] = $source . ' 失败：' . fh_news_safe_error($e);
        }
    }
    return ['items' => $items, 'ok' => $ok, 'failed' => $failed, 'notes' => $notes];
}

function fh_news_safe_error(Throwable $e): string
{
    $msg = str_replace(["\r", "\n"], ' ', $e->getMessage());
    $allowed = ['订阅不是 RSS', '订阅内容无法解析', '订阅太大', '订阅没有取到', '订阅超时', '订阅不存在', '订阅没有成功返回', '订阅不在名单里', '订阅地址不可用'];
    if (!in_array($msg, $allowed, true)) {
        return '订阅没有取到';
    }
    return $msg;
}

function fh_news_site_root(): string
{
    $root = realpath(dirname(__DIR__));
    if ($root === false) {
        throw new RuntimeException('找不到网站目录');
    }
    return $root;
}

function fh_news_path_is_under(string $path, string $dir): bool
{
    $path = rtrim(str_replace('\\', '/', $path), '/');
    $dir = rtrim(str_replace('\\', '/', $dir), '/');
    if ($path === '' || $dir === '') {
        return false;
    }
    return $path === $dir || str_starts_with($path, $dir . '/');
}

/** 配置里的 data_dir。必须是网站根目录之外的绝对路径。日志写在这里，不写进网站。 */
function fh_news_private_root(): string
{
    if (!function_exists('fh_config')) {
        throw new RuntimeException('服务器还没有完成配置');
    }
    $configured = trim((string) (fh_config()['data_dir'] ?? ''));
    if ($configured === '' || ($configured[0] ?? '') !== '/') {
        throw new RuntimeException('data_dir 必须是网站根目录之外的绝对路径');
    }
    if (str_contains($configured, "\0") || str_contains($configured, '..')) {
        throw new RuntimeException('data_dir 不合法');
    }
    $site = fh_news_site_root();
    if (fh_news_path_is_under($configured, $site)) {
        throw new RuntimeException('data_dir 在网站目录里面，拒绝写入');
    }
    if (!is_dir($configured)) {
        if (!@mkdir($configured, 0750, true) && !is_dir($configured)) {
            throw new RuntimeException('无法创建 data_dir');
        }
    }
    if (is_link($configured)) {
        throw new RuntimeException('data_dir 不能是符号链接');
    }
    $root = realpath($configured);
    if ($root === false) {
        throw new RuntimeException('无法解析 data_dir');
    }
    if (fh_news_path_is_under($root, $site)) {
        throw new RuntimeException('data_dir 在网站目录里面，拒绝写入');
    }
    $doc = (string) ($_SERVER['DOCUMENT_ROOT'] ?? '');
    if ($doc !== '') {
        $docReal = realpath($doc);
        if ($docReal !== false && fh_news_path_is_under($root, $docReal)) {
            throw new RuntimeException('data_dir 在网站目录里面，拒绝写入');
        }
    }
    return $root;
}

function fh_news_note(string $message): void
{
    try {
        $root = fh_news_private_root();
    } catch (Throwable $e) {
        return;
    }
    $path = $root . '/news.log';
    if (is_link($path)) {
        return;
    }
    $message = str_replace(["\r", "\n"], ' ', $message);
    if (strlen($message) > 240) {
        $message = substr($message, 0, 240);
    }
    $line = (new DateTimeImmutable('now', new DateTimeZone('Asia/Shanghai')))->format('Y-m-d H:i:s') . ' ' . $message . "\n";
    $fh = @fopen($path, 'ab');
    if ($fh === false) {
        return;
    }
    fwrite($fh, $line);
    fclose($fh);
    @chmod($path, 0640);
}

/**
 * @return resource
 */
function fh_news_acquire_lock()
{
    $root = fh_news_private_root();
    $path = $root . '/news.lock';
    if (is_link($path)) {
        throw new RuntimeException('锁文件不能是符号链接');
    }
    $fh = @fopen($path, 'cb');
    if ($fh === false) {
        throw new RuntimeException('无法创建锁文件');
    }
    if (!flock($fh, LOCK_EX | LOCK_NB)) {
        fclose($fh);
        throw new FhNewsBusy('已有资讯更新在进行');
    }
    return $fh;
}

/** @param resource $fh */
function fh_news_release_lock($fh): void
{
    flock($fh, LOCK_UN);
    fclose($fh);
}

function fh_news_ensure_schema(PDO $pdo): void
{
    $pdo->exec(
        'CREATE TABLE IF NOT EXISTS news_items (
          id CHAR(32) NOT NULL,
          dedupe_key CHAR(64) NOT NULL,
          channel VARCHAR(16) NOT NULL,
          source VARCHAR(40) NOT NULL,
          title VARCHAR(200) NOT NULL,
          summary VARCHAR(400) NOT NULL,
          url VARCHAR(500) NOT NULL,
          published_at DATETIME NOT NULL,
          fetched_at DATETIME NOT NULL,
          PRIMARY KEY (id),
          UNIQUE KEY uniq_news_dedupe (dedupe_key),
          KEY idx_news_published (published_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    $pdo->exec(
        'CREATE TABLE IF NOT EXISTS news_meta (
          id TINYINT UNSIGNED NOT NULL,
          finished_at DATETIME NULL,
          PRIMARY KEY (id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
}

/**
 * @param list<array<string, mixed>> $items
 */
function fh_news_insert_new(PDO $pdo, array $items): int
{
    $before = (int) $pdo->query('SELECT COUNT(*) FROM news_items')->fetchColumn();
    $stmt = $pdo->prepare(
        'INSERT INTO news_items (id, dedupe_key, channel, source, title, summary, url, published_at, fetched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
         ON DUPLICATE KEY UPDATE title = VALUES(title), summary = VALUES(summary), source = VALUES(source)'
    );
    foreach ($items as $item) {
        $id = (string) ($item['id'] ?? '');
        $key = (string) ($item['dedupe_key'] ?? '');
        $channel = (string) ($item['channel'] ?? '');
        $published = (string) ($item['published_at'] ?? '');
        $url = (string) ($item['url'] ?? '');
        if (!preg_match('/^[a-f0-9]{32}$/', $id) || !preg_match('/^[a-f0-9]{64}$/', $key)) {
            continue;
        }
        if (!fh_news_channel_ok($channel) || !preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', $published)) {
            continue;
        }
        if (fh_news_canonical_url($url) !== $url) {
            continue;
        }
        $stmt->execute([
            $id,
            $key,
            $channel,
            fh_news_plain((string) ($item['source'] ?? ''), 40),
            fh_news_plain((string) ($item['title'] ?? ''), 180),
            fh_news_plain((string) ($item['summary'] ?? ''), 240),
            $url,
            $published,
        ]);
    }
    $after = (int) $pdo->query('SELECT COUNT(*) FROM news_items')->fetchColumn();
    return max(0, $after - $before);
}

function fh_news_prune(PDO $pdo, DateTimeImmutable $now): int
{
    $cutoff = fh_news_cutoff_utc($now)->format('Y-m-d H:i:s');
    $stmt = $pdo->prepare('DELETE FROM news_items WHERE published_at < ?');
    $stmt->execute([$cutoff]);
    return $stmt->rowCount();
}

function fh_news_mark_finished(PDO $pdo): void
{
    $pdo->exec(
        'INSERT INTO news_meta (id, finished_at) VALUES (1, UTC_TIMESTAMP())
         ON DUPLICATE KEY UPDATE finished_at = UTC_TIMESTAMP()'
    );
}

function fh_news_http_get(string $url): string
{
    if (!fh_news_url_ok($url)) {
        throw new RuntimeException('订阅地址不可用');
    }
    if (!function_exists('curl_init')) {
        throw new RuntimeException('订阅没有取到');
    }
    $ch = curl_init($url);
    if ($ch === false) {
        throw new RuntimeException('订阅没有取到');
    }
    $buf = '';
    $max = FH_NEWS_MAX_BYTES;
    curl_setopt_array($ch, [
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_TIMEOUT => 12,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_ENCODING => '',
        CURLOPT_USERAGENT => 'seven11-news/1.0',
        CURLOPT_HTTPHEADER => ['Accept: application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9'],
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
        CURLOPT_WRITEFUNCTION => static function ($ch, string $data) use (&$buf, $max): int {
            if (strlen($buf) + strlen($data) > $max) {
                return 0;
            }
            $buf .= $data;
            return strlen($data);
        },
    ]);
    curl_exec($ch);
    $errno = curl_errno($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    if (strlen($buf) > $max) {
        throw new RuntimeException('订阅太大');
    }
    if ($errno === CURLE_OPERATION_TIMEDOUT) {
        throw new RuntimeException('订阅超时');
    }
    if ($errno !== 0) {
        throw new RuntimeException('订阅没有取到');
    }
    if ($code === 404) {
        throw new RuntimeException('订阅不存在');
    }
    if ($code < 200 || $code >= 300) {
        throw new RuntimeException('订阅没有成功返回');
    }
    if (strlen($buf) < 20) {
        throw new RuntimeException('订阅没有取到');
    }
    return $buf;
}

/** @param array{channel?: string, source?: string, url?: string} $feed */
function fh_news_http_get_feed(array $feed): string
{
    $url = (string) ($feed['url'] ?? '');
    $allowed = [];
    foreach (fh_news_feeds() as $row) {
        $allowed[] = $row['url'];
    }
    if (!in_array($url, $allowed, true)) {
        throw new RuntimeException('订阅不在名单里');
    }
    return fh_news_http_get($url);
}

/**
 * @return array{items: list<array<string, string>>, updatedAt: string|null}
 */
function fh_news_read_for_parent(PDO $pdo, DateTimeImmutable $now): array
{
    fh_news_ensure_schema($pdo);
    $cutoff = fh_news_cutoff_utc($now)->format('Y-m-d H:i:s');
    $stmt = $pdo->prepare(
        'SELECT id, channel, source, title, summary, url, published_at
         FROM news_items
         WHERE published_at >= ?
         ORDER BY published_at DESC, id ASC'
    );
    $stmt->execute([$cutoff]);
    $items = [];
    while ($row = $stmt->fetch()) {
        if (!is_array($row)) {
            continue;
        }
        $public = fh_news_public_row($row);
        if ($public !== null) {
            $items[] = $public;
        }
    }
    $updated = null;
    $meta = $pdo->query('SELECT finished_at FROM news_meta WHERE id = 1')->fetch();
    if (is_array($meta) && !empty($meta['finished_at'])) {
        $iso = fh_news_mysql_to_iso((string) $meta['finished_at']);
        if ($iso !== '') {
            $updated = $iso;
        }
    }
    return ['items' => $items, 'updatedAt' => $updated];
}

/**
 * @return array{ok: int, failed: int, inserted: int, pruned: int}
 */
function fh_news_run(PDO $pdo): array
{
    $lock = fh_news_acquire_lock();
    try {
        fh_news_ensure_schema($pdo);
        $now = fh_news_now();
        $collected = fh_news_collect_feeds(fh_news_feeds(), 'fh_news_http_get_feed', $now);
        $inserted = $collected['items'] === [] ? 0 : fh_news_insert_new($pdo, $collected['items']);
        $pruned = fh_news_prune($pdo, $now);
        if ($collected['ok'] > 0) {
            fh_news_mark_finished($pdo);
        }
        foreach ($collected['notes'] as $note) {
            fh_news_note($note);
        }
        fh_news_note('完成：成功 ' . $collected['ok'] . '，失败 ' . $collected['failed'] . '，新增 ' . $inserted . '，清理 ' . $pruned);
        return [
            'ok' => $collected['ok'],
            'failed' => $collected['failed'],
            'inserted' => $inserted,
            'pruned' => $pruned,
        ];
    } finally {
        fh_news_release_lock($lock);
    }
}
