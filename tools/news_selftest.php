<?php
/**
 * 资讯的解析、去重、保留期、家长门禁和不安全链接。
 * 不连接数据库，也不读取 api/config.php。只能在命令行运行。
 *
 * 例：php tools/news_selftest.php
 */

declare(strict_types=1);

if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    header('Content-Type: text/plain; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Robots-Tag: noindex');
    echo "只能在命令行运行\n";
    exit(1);
}

require dirname(__DIR__) . '/api/news_lib.php';

$failed = 0;

function expect(bool $ok, string $label): void
{
    global $failed;
    if ($ok) {
        fwrite(STDOUT, "通过：$label\n");
        return;
    }
    $failed++;
    fwrite(STDERR, "失败：$label\n");
}

$now = new DateTimeImmutable('2026-12-07 08:00:00', new DateTimeZone('Asia/Shanghai'));

expect(fh_news_cutoff_utc($now)->format('Y-m-d H:i:s') === '2026-11-07 00:00:00', '保留期是北京时间往前 30 天');
expect(fh_news_is_kept(new DateTimeImmutable('2026-11-07 00:00:00 UTC'), $now), '刚好 30 天的还留着');
expect(!fh_news_is_kept(new DateTimeImmutable('2026-11-06 23:59:59 UTC'), $now), '超过 30 天的删掉');

$plain = fh_news_plain('<p>你好<script>alert(1)</script><b>世界</b></p> &#60;img onerror=alert(1)&#62;', 180);
expect($plain === '你好 世界', '标题里的标签和脚本被去掉：' . $plain);
expect(!str_contains($plain, '<') && !str_contains($plain, 'onerror') && !str_contains($plain, 'alert'), '剥离之后不再有标签或脚本');
$footer = fh_news_plain('一台好车。#欢迎关注爱范儿官方微信公众号：爱范儿（微信号：ifanr），更多精彩内容第一时间为您奉上。', 240);
expect($footer === '一台好车。', '爱范儿摘要去掉公众号套话：' . $footer);
$cjk = '三星电子、SK海力士再次提高通用DRAM基板采购价格';
$keptCjk = fh_news_plain($cjk, 180);
expect($keptCjk === $cjk && mb_check_encoding($keptCjk, 'UTF-8'), '中文标题不会被切坏');
$long = fh_news_plain(str_repeat('甲', 50), 10);
expect(mb_strlen($long) === 10 && str_ends_with($long, '…'), '摘要会被截短');

expect(fh_news_canonical_url('javascript:alert(1)') === '', '拒绝 javascript 链接');
expect(fh_news_canonical_url('JavaScript:alert(1)') === '', '拒绝大小写混写的 javascript 链接');
expect(fh_news_canonical_url('javascript&#58;alert(1)') === '', '拒绝编码过的 javascript 链接');
expect(fh_news_canonical_url('data:text/html,hi') === '', '拒绝 data 链接');
expect(fh_news_canonical_url('file:///etc/passwd') === '', '拒绝 file 链接');
expect(fh_news_canonical_url('http://user:pass@example.com/a') === '', '拒绝带账号的链接');
expect(fh_news_canonical_url('http://127.0.0.1/a') === '', '拒绝本机地址');
expect(fh_news_canonical_url('http://[::1]/a') === '', '拒绝 IPv6 本机地址');
expect(fh_news_canonical_url('http://10.1.2.3/a') === '', '拒绝内网地址');
expect(fh_news_canonical_url('http://169.254.169.254/latest') === '', '拒绝链路本地地址');
expect(fh_news_canonical_url('https://example.com/a?utm_source=rss&utm_medium=rss&id=1') === 'https://example.com/a?id=1', '去掉跟踪参数');
expect(fh_news_canonical_url('https://36kr.com/p/1?f=rss') === 'https://36kr.com/p/1', '去掉 36氪 的 f=rss');
expect(fh_news_canonical_url('https://www.ifanr.com/1?utm_source=rss&utm_medium=rss&utm_campaign') === 'https://www.ifanr.com/1', '爱范儿的空跟踪参数也会去掉');

$rss = <<<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <item>
      <title><![CDATA[你好<script>alert(1)</script><b>世界</b>]]></title>
      <link>https://example.com/new?utm_source=rss</link>
      <guid>guid-a</guid>
      <description>&lt;p&gt;短摘要&lt;img src=x onerror=alert(1)&gt;&lt;/p&gt;查看全文</description>
      <content:encoded><![CDATA[<p>这是不应该整篇保存的长正文。]]></content:encoded>
      <pubDate>2026-12-06T01:00:00Z</pubDate>
    </item>
    <item>
      <title>同一篇的另一个标题</title>
      <link>https://example.com/new</link>
      <guid>guid-b</guid>
      <description>重复</description>
      <pubDate>2026-12-05T01:00:00Z</pubDate>
    </item>
    <item>
      <title>坏链接</title>
      <link>javascript:alert(1)</link>
      <description>不能要</description>
      <pubDate>2026-12-06T02:00:00Z</pubDate>
    </item>
    <item>
      <title>太旧了</title>
      <link>https://example.com/old</link>
      <description>上个月以前</description>
      <pubDate>2026-11-06T23:59:59Z</pubDate>
    </item>
    <item>
      <title>边界上</title>
      <link>https://example.com/edge</link>
      <description>刚好三十天</description>
      <pubDate>2026-11-07T00:00:00Z</pubDate>
    </item>
    <item>
      <title>空格时区</title>
      <link>https://36kr.com/p/9?f=rss</link>
      <description>商业</description>
      <pubDate>2026-12-07 09:00:00  +0800</pubDate>
    </item>
    <item>
      <title>更早一点但仍在窗口里</title>
      <link>https://example.com/mid</link>
      <description>中间</description>
      <pubDate>2026-12-01T00:00:00Z</pubDate>
    </item>
  </channel>
</rss>
XML;

$items = fh_news_prepare_items($rss, 'tech', '测试来源', $now, 10);
$urls = array_column($items, 'url');
expect(in_array('https://example.com/new', $urls, true), '跟踪参数不同的同一篇只留一条');
expect(count(array_filter($urls, static fn (string $u): bool => $u === 'https://example.com/new')) === 1, '同一篇没有重复');
expect(!in_array('javascript:alert(1)', $urls, true), '解析结果里没有 javascript 链接');
expect(!in_array('https://example.com/old', $urls, true), '过期文章不会入库');
expect(in_array('https://example.com/edge', $urls, true), '刚好满 30 天的会留下');
expect(in_array('https://36kr.com/p/9', $urls, true), '36氪那种多空格的时间也能解析');
$kept = null;
foreach ($items as $item) {
    if ($item['url'] === 'https://example.com/new') {
        $kept = $item;
    }
}
expect(is_array($kept) && $kept['title'] === '你好 世界', '标题去掉了脚本和标签');
expect(is_array($kept) && $kept['summary'] === '短摘要' && !str_contains($kept['summary'], '长正文'), '有短摘要时不保存正文');
expect(is_array($kept) && $kept['published_at'] === '2026-12-06 01:00:00', '留下较新的那一条');
expect(is_array($kept) && preg_match('/^[a-f0-9]{32}$/', $kept['id']) === 1, '编号是稳定的十六进制');

$again = fh_news_prepare_items($rss, 'tech', '测试来源', $now, 10);
expect(is_array($kept) && $again[0]['id'] !== '' && array_column($again, 'id') === array_column($items, 'id'), '再解析一次编号不变');
$merged = fh_news_merge_new(array_column($items, 'dedupe_key'), $again);
expect($merged === [], '同一批再跑一遍不会有新文章');
$extra = $items;
$extra[0]['dedupe_key'] = hash('sha256', 'tech' . "\n" . 'https://example.com/brand-new');
$extra[0]['url'] = 'https://example.com/brand-new';
$extra[0]['id'] = substr($extra[0]['dedupe_key'], 0, 32);
$onlyNew = fh_news_merge_new(array_column($items, 'dedupe_key'), [$items[0], $extra[0]]);
expect(count($onlyNew) === 1 && $onlyNew[0]['url'] === 'https://example.com/brand-new', '只把没见过的链接当成新文章');

$capped = fh_news_prepare_items($rss, 'tech', '测试来源', $now, 2);
expect(count($capped) === 2, '每路订阅有条数上限');
expect($capped[0]['published_at'] >= $capped[1]['published_at'], '留下的是较新的');

$atom = <<<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <title>Atom 标题</title>
    <link rel="alternate" href="https://example.com/atom-post"/>
    <id>tag:example.com,2026:atom-post</id>
    <published>2026-12-04T03:04:05Z</published>
    <summary type="html">&lt;p&gt;Atom 摘要&lt;/p&gt;</summary>
  </entry>
</feed>
XML;
$atomItems = fh_news_prepare_items($atom, 'agent', 'DeepMind', $now, 5);
expect(count($atomItems) === 1 && $atomItems[0]['url'] === 'https://example.com/atom-post', '能解析 Atom');
expect($atomItems !== [] && $atomItems[0]['summary'] === 'Atom 摘要', 'Atom 摘要会去掉标签');
expect($atomItems !== [] && $atomItems[0]['published_at'] === '2026-12-04 03:04:05', 'Atom 时间按 UTC 保存');

$xxe = <<<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE rss [
  <!ENTITY xxe SYSTEM "file:///etc/passwd">
]>
<rss version="2.0"><channel><item>
  <title>&xxe;安全标题</title>
  <link>https://example.com/xxe</link>
  <description>摘要</description>
  <pubDate>2026-12-06T00:00:00Z</pubDate>
</item></channel></rss>
XML;
$leaked = false;
try {
    $xxeItems = fh_news_prepare_items($xxe, 'tech', '测试', $now, 5);
    foreach ($xxeItems as $item) {
        if (str_contains($item['title'] . $item['summary'], 'root:') || str_contains($item['title'], '/bin/')) {
            $leaked = true;
        }
    }
} catch (Throwable $e) {
    if (str_contains($e->getMessage(), 'root:') || str_contains($e->getMessage(), '/bin/')) {
        $leaked = true;
    }
}
expect(!$leaked, '外部实体不会读进标题或错误信息');

$html = '<!DOCTYPE html><html><title>不是订阅</title></html>';
$htmlThrew = false;
try {
    fh_news_prepare_items($html, 'tech', '测试', $now, 5);
} catch (Throwable $e) {
    $htmlThrew = $e->getMessage() === '订阅不是 RSS';
}
expect($htmlThrew, '网页不会当成订阅');

$oneBad = fh_news_collect_feeds([
    ['channel' => 'tech', 'source' => '甲', 'url' => 'https://example.com/a.xml'],
    ['channel' => 'business', 'source' => '乙', 'url' => 'https://example.com/b.xml'],
], static function (array $feed) use ($rss): string {
    if (($feed['source'] ?? '') === '甲') {
        throw new RuntimeException('密钥 secret <html> 家庭文档');
    }
    return $rss;
}, $now);
expect($oneBad['ok'] === 1 && $oneBad['failed'] === 1 && $oneBad['items'] !== [], '一路失败不会拖垮其他路');
$noteText = implode("\n", $oneBad['notes']);
expect(!str_contains($noteText, 'secret') && !str_contains($noteText, '家庭文档') && str_contains($noteText, '订阅没有取到'), '失败日志不带订阅正文或家里的数据');

expect(fh_news_prepare_items($rss, 'nope', '测试', $now, 5) === [], '不认识的分类直接丢掉');

$row = [
    'id' => str_repeat('ab', 16),
    'channel' => 'tech',
    'source' => '少数派',
    'title' => '<b>标题</b>',
    'summary' => '摘要',
    'url' => 'https://sspai.com/post/1?utm_source=rss',
    'published_at' => '2026-12-07 01:02:03',
    'pin_hash' => 'secret-pin',
    'body' => '{"vault":"密码"}',
    'dedupe_key' => str_repeat('c', 64),
];
$public = fh_news_public_row($row);
expect(is_array($public), '正常的一行可以给家长看');
expect(is_array($public) && array_keys($public) === ['id', 'channel', 'source', 'title', 'summary', 'url', 'publishedAt'], '返回字段只有资讯本身');
expect(is_array($public) && !isset($public['pin_hash']) && !isset($public['body']) && $public['title'] === '标题', '不带 PIN 和家庭文档，标题已转成纯文本');
expect(is_array($public) && $public['url'] === 'https://sspai.com/post/1' && $public['publishedAt'] === '2026-12-07T01:02:03Z', '链接和时间给前端的格式是固定的');
$badRow = $row;
$badRow['url'] = 'javascript:alert(1)';
expect(fh_news_public_row($badRow) === null, '库存里的不安全链接不会发给页面');

$gateCases = [
    [null, 'GET', 403],
    [['id' => 'older'], 'GET', 403],
    [['id' => 'younger'], 'GET', 403],
    [['id' => 'guest'], 'GET', 403],
    [['id' => 'dad', 'must_change_pin' => true], 'GET', 403],
    [['id' => 'dad', 'must_change_pin' => false], 'GET', 200],
    [['id' => 'mom'], 'GET', 200],
    [['id' => 'dad'], 'POST', 405],
];
foreach ($gateCases as [$user, $method, $status]) {
    $gate = fh_news_gate($user, $method);
    expect($gate['status'] === $status, $method . ' ' . json_encode($user, JSON_UNESCAPED_UNICODE) . ' => ' . $gate['status']);
    if ($status === 403) {
        expect(!str_contains($gate['error'], 'pin_hash') && $gate['error'] !== '', '拒绝时没有敏感内容');
    }
}

expect(fh_news_argv_ok(['news_fetch.php']), '抓取不带参数可以通过');
expect(!fh_news_argv_ok(['news_fetch.php', '--url=https://evil.example/rss']), '不能从参数换成别的订阅');
expect(!fh_news_argv_ok(['news_fetch.php', '--db=other']), '不能从参数换成别的数据库');

$feeds = fh_news_feeds();
$feedUrls = array_column($feeds, 'url');
$expectedUrls = [
    'https://openai.com/news/rss.xml',
    'https://deepmind.google/blog/rss.xml',
    'https://sspai.com/feed',
    'https://www.ifanr.com/feed',
    'https://www.oschina.net/news/rss',
    'https://blog.github.com/feed/',
    'https://www.36kr.com/feed',
];
expect($feedUrls === $expectedUrls, '订阅地址就是核对过的那几路');
foreach ($feeds as $feed) {
    expect(fh_news_channel_ok($feed['channel']) && str_starts_with($feed['url'], 'https://'), '每一路都是 https 和已知分类');
    expect(!str_contains($feed['url'], 'anthropic.com'), '不要把 Anthropic 的 404 地址写进订阅');
}
expect(count($feedUrls) === count(array_unique($feedUrls)), '订阅地址没有重复');

expect(fh_news_path_is_under('/home/ztqsklptop/family-hub-private/news.log', '/home/ztqsklptop/family-hub-private'), '日志在 data_dir 里面');
expect(!fh_news_path_is_under('/home/ztqsklptop/family-hub-private-other', '/home/ztqsklptop/family-hub-private'), '前缀相近的目录不算在里面');
$site = fh_news_site_root();
expect(fh_news_path_is_under($site . '/api/news.php', $site), '网站里的文件算在网站目录内');

$root = dirname(__DIR__);
$schema = (string) file_get_contents($root . '/schema.sql');
expect(str_contains($schema, 'CREATE TABLE IF NOT EXISTS news_items'), 'schema 里有资讯表');
expect(str_contains($schema, 'CREATE TABLE IF NOT EXISTS news_meta'), 'schema 里有更新时间表');
expect(str_contains($schema, 'uniq_news_dedupe'), '资讯表按链接去重');
expect(!preg_match('/DROP TABLE[^;]*news_items/i', $schema), 'schema 不会删掉已有的资讯');

$apiHt = (string) file_get_contents($root . '/api/.htaccess');
expect(str_contains($apiHt, 'news_fetch') && str_contains($apiHt, 'news_lib'), '网站规则拦住抓取脚本和解析库');
expect(!preg_match('/(?<![A-Za-z_])news\.php/', $apiHt), '列表接口没有被规则拦死');
$rootHt = (string) file_get_contents($root . '/.htaccess');
expect(str_contains($rootHt, 'news_selftest'), '自测脚本不从网站提供');

$api = (string) file_get_contents($root . '/api/news.php');
expect(str_contains($api, 'fh_news_gate'), '列表接口走家长校验');
expect(!str_contains($api, 'pin_hash') && !str_contains($api, 'fh_read_document'), '列表接口不读 PIN 或家庭文档');
$fetch = (string) file_get_contents($root . '/api/news_fetch.php');
expect(str_contains($fetch, "php_sapi_name() !== 'cli'") && str_contains($fetch, 'http_response_code(403)'), '抓取脚本在浏览器里会拒绝');

$readme = (string) file_get_contents($root . '/README.md');
expect(str_contains($readme, '0 19 * * * /usr/local/bin/php /home/ztqsklptop/7-11.space/api/news_fetch.php >> /home/ztqsklptop/family-hub-private/news.log 2>&1'), '文档里有北京时间早上 8 点的 cron');
expect(str_contains($readme, 'news_items'), '文档说明文章存在数据库里');

if ($failed > 0) {
    fwrite(STDERR, "失败 {$failed} 项\n");
    exit(1);
}
fwrite(STDOUT, "全部通过\n");
exit(0);
