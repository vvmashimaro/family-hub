<?php
/**
 * Shared helpers for the Family Hub API.
 * Not meant to be requested directly (see api/.htaccess).
 */

declare(strict_types=1);

const FH_IDS = ['dad', 'mom', 'older', 'younger'];
const FH_PARENTS = ['dad', 'mom'];
const FH_MAX_STATE = 8388608; // 8 MiB of JSON
const FH_MAX_BODY = 16777216; // 16 MiB HTTP body
const FH_MAX_TRIP = 8388608; // 8 MiB per trip file
const FH_MAX_AVATAR = 2097152; // 2 MiB avatar upload

ini_set('display_errors', '0');
ini_set('log_errors', '1');

$fhHandling = false;
set_exception_handler(function (Throwable $e) use (&$fhHandling): void {
    if ($fhHandling) {
        exit(1);
    }
    $fhHandling = true;
    error_log('family-hub: ' . $e->getMessage());
    $error = '服务器出错了，请稍后再试';
    if ($e instanceof PDOException) {
        $msg = $e->getMessage();
        if (stripos($msg, 'max_allowed_packet') !== false) {
            $error = '内容太大，服务器一次存不下。请少放一些照片。';
        } elseif (stripos($msg, 'Base table or view not found') !== false || str_contains($msg, "doesn't exist")) {
            $error = '数据库还没有初始化';
        } else {
            $error = '暂时连不上数据库';
        }
    }
    if (!headers_sent()) {
        http_response_code(500);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        header('X-Content-Type-Options: nosniff');
    }
    echo json_encode(['ok' => false, 'error' => $error], JSON_UNESCAPED_UNICODE);
    exit;
});

function fh_config(): array
{
    static $cfg = null;
    if ($cfg !== null) {
        return $cfg;
    }
    $path = __DIR__ . '/config.php';
    if (!is_file($path)) {
        fh_fail(500, '服务器还没有完成配置');
    }
    $loaded = require $path;
    if (!is_array($loaded)) {
        fh_fail(500, '服务器还没有完成配置');
    }
    $cfg = $loaded;
    return $cfg;
}

function fh_fail(int $status, string $error, array $extra = []): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    header('X-Robots-Tag: noindex');
    echo json_encode(array_merge(['ok' => false, 'error' => $error], $extra), JSON_UNESCAPED_UNICODE);
    exit;
}

function fh_ok(array $data = []): void
{
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    header('X-Robots-Tag: noindex');
    echo json_encode(array_merge(['ok' => true], $data), JSON_UNESCAPED_UNICODE);
    exit;
}

function fh_db(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }
    $c = fh_config();
    $host = (string) ($c['db_host'] ?? 'localhost');
    $port = (int) ($c['db_port'] ?? 3306);
    $name = (string) ($c['db_name'] ?? '');
    $user = (string) ($c['db_user'] ?? '');
    $pass = (string) ($c['db_pass'] ?? '');
    if ($name === '' || $user === '') {
        fh_fail(500, '服务器还没有完成配置');
    }
    $dsn = 'mysql:host=' . $host . ';port=' . $port . ';dbname=' . $name . ';charset=utf8mb4';
    try {
        $pdo = new PDO($dsn, $user, $pass, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
    } catch (PDOException $e) {
        error_log('family-hub db: ' . $e->getMessage());
        fh_fail(500, '暂时连不上数据库');
    }
    $pdo->exec("SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci");
    $pdo->exec("SET time_zone = '+00:00'");
    return $pdo;
}

function fh_is_parent(string $id): bool
{
    return in_array($id, FH_PARENTS, true);
}

function fh_client_ip(): string
{
    $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? '');
    return substr($ip, 0, 64);
}

function fh_session_days(): int
{
    $days = (int) (fh_config()['session_days'] ?? 30);
    if ($days < 1) {
        $days = 1;
    }
    if ($days > 90) {
        $days = 90;
    }
    return $days;
}

function fh_cookie_name(): string
{
    $name = (string) (fh_config()['cookie_name'] ?? 'fh_session');
    return preg_match('/^[A-Za-z0-9_]{1,32}$/', $name) ? $name : 'fh_session';
}

function fh_https(): bool
{
    if (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') {
        return true;
    }
    if ((int) ($_SERVER['SERVER_PORT'] ?? 0) === 443) {
        return true;
    }
    return strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';
}

function fh_cookie_secure(): bool
{
    $c = fh_config();
    if (array_key_exists('cookie_secure', $c) && is_bool($c['cookie_secure'])) {
        return $c['cookie_secure'];
    }
    return fh_https();
}

function fh_set_cookie(string $token, int $expires): void
{
    setcookie(fh_cookie_name(), $token, [
        'expires' => $expires,
        'path' => '/',
        'secure' => fh_cookie_secure(),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

function fh_clear_cookie(): void
{
    fh_set_cookie('', time() - 3600);
}

function fh_request_host(): string
{
    $host = strtolower((string) ($_SERVER['HTTP_HOST'] ?? ''));
    return (string) preg_replace('/:\d+$/', '', $host);
}

function fh_require_origin(): void
{
    $origin = (string) ($_SERVER['HTTP_ORIGIN'] ?? '');
    if ($origin === '') {
        $origin = (string) ($_SERVER['HTTP_REFERER'] ?? '');
    }
    $parts = parse_url($origin);
    $host = strtolower((string) ($parts['host'] ?? ''));
    if ($host === '' || $host !== fh_request_host()) {
        fh_fail(403, '请求来源不对');
    }
}

function fh_method(string ...$allowed): void
{
    $method = (string) ($_SERVER['REQUEST_METHOD'] ?? '');
    if (!in_array($method, $allowed, true)) {
        fh_fail(405, '不支持的请求');
    }
    if ($method !== 'GET' && $method !== 'HEAD') {
        fh_require_origin();
    }
}

function fh_body(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false) {
        fh_fail(400, '读不到请求');
    }
    if (strlen($raw) > FH_MAX_BODY) {
        fh_fail(413, '内容太大');
    }
    if ($raw === '') {
        return [];
    }
    $data = json_decode($raw, true);
    if (!is_array($data)) {
        fh_fail(400, '数据格式不对');
    }
    return $data;
}

function fh_clip(string $s, int $max): string
{
    $s = preg_replace('/[\x00-\x1F\x7F]/u', '', $s) ?? '';
    $s = trim($s);
    if (function_exists('mb_strlen') && function_exists('mb_substr')) {
        if (mb_strlen($s) > $max) {
            $s = mb_substr($s, 0, $max);
        }
        return $s;
    }
    if (strlen($s) > $max * 4) {
        $s = substr($s, 0, $max * 4);
    }
    return $s;
}

function fh_cleanup(): void
{
    $pdo = fh_db();
    $pdo->exec('DELETE FROM login_attempts WHERE created_at < (UTC_TIMESTAMP() - INTERVAL 2 DAY)');
    $pdo->exec('DELETE FROM sessions WHERE expires_at < UTC_TIMESTAMP()');
}

function fh_ip_blocked(string $ip): int
{
    if ($ip === '') {
        return 0;
    }
    $stmt = fh_db()->prepare(
        'SELECT COUNT(*) FROM login_attempts WHERE ip = ? AND ok = 0 AND created_at > (UTC_TIMESTAMP() - INTERVAL 10 MINUTE)'
    );
    $stmt->execute([$ip]);
    $n = (int) $stmt->fetchColumn();
    return $n >= 20 ? 600 : 0;
}

function fh_log_attempt(string $userId, string $ip, bool $ok): void
{
    $stmt = fh_db()->prepare('INSERT INTO login_attempts (user_id, ip, ok, created_at) VALUES (?, ?, ?, UTC_TIMESTAMP())');
    $stmt->execute([substr($userId, 0, 16), substr($ip, 0, 64), $ok ? 1 : 0]);
}

function fh_lock_seconds(int $fails): int
{
    $step = intdiv($fails, 5);
    if ($step < 1) {
        return 0;
    }
    if ($step === 1) {
        return 30;
    }
    if ($step === 2) {
        return 120;
    }
    if ($step === 3) {
        return 600;
    }
    return 1800;
}

/**
 * Check a PIN for this role. On success, clears the failure counter.
 * Does not create a session. Exits with an error response on failure.
 */
function fh_verify_pin(string $id, string $pin): void
{
    if (!in_array($id, FH_IDS, true) || !preg_match('/^\d{6}$/', $pin)) {
        $ip = fh_client_ip();
        $wait = fh_ip_blocked($ip);
        if ($wait > 0) {
            fh_fail(429, '尝试次数太多，请稍后再试', ['retryAfter' => $wait]);
        }
        fh_log_attempt('', $ip, false);
        fh_fail(401, 'PIN 不对');
    }
    $ip = fh_client_ip();
    $pdo = fh_db();
    $pdo->beginTransaction();
    try {
        $stmt = $pdo->prepare('SELECT id, pin_hash, fail_count, locked_until FROM users WHERE id = ? FOR UPDATE');
        $stmt->execute([$id]);
        $user = $stmt->fetch();
        if (!$user) {
            $pdo->commit();
            fh_fail(401, 'PIN 不对');
        }
        $now = gmdate('Y-m-d H:i:s');
        if (!empty($user['locked_until']) && $user['locked_until'] > $now) {
            $pdo->commit();
            $retry = max(1, strtotime($user['locked_until'] . ' UTC') - time());
            fh_fail(429, '尝试次数太多，请稍后再试', ['retryAfter' => $retry]);
        }
        $ipWait = fh_ip_blocked($ip);
        if ($ipWait > 0) {
            $pdo->commit();
            fh_fail(429, '尝试次数太多，请稍后再试', ['retryAfter' => $ipWait]);
        }
        $ok = is_string($user['pin_hash']) && $user['pin_hash'] !== '' && password_verify($pin, $user['pin_hash']);
        if (!$ok) {
            $fails = (int) $user['fail_count'] + 1;
            $lockFor = ($fails % 5 === 0) ? fh_lock_seconds($fails) : 0;
            $lockedUntil = $lockFor > 0 ? gmdate('Y-m-d H:i:s', time() + $lockFor) : null;
            $upd = $pdo->prepare('UPDATE users SET fail_count = ?, locked_until = ? WHERE id = ?');
            $upd->execute([$fails, $lockedUntil, $id]);
            $log = $pdo->prepare('INSERT INTO login_attempts (user_id, ip, ok, created_at) VALUES (?, ?, 0, UTC_TIMESTAMP())');
            $log->execute([$id, $ip]);
            $pdo->commit();
            if ($lockFor > 0) {
                fh_fail(429, '尝试次数太多，请稍后再试', ['retryAfter' => $lockFor]);
            }
            fh_fail(401, 'PIN 不对');
        }
        $pdo->prepare('UPDATE users SET fail_count = 0, locked_until = NULL WHERE id = ?')->execute([$id]);
        $pdo->prepare('INSERT INTO login_attempts (user_id, ip, ok, created_at) VALUES (?, ?, 1, UTC_TIMESTAMP())')->execute([$id, $ip]);
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }
}

function fh_start_session(string $userId): void
{
    $token = bin2hex(random_bytes(32));
    $hash = hash('sha256', $token);
    $days = fh_session_days();
    $stmt = fh_db()->prepare(
        'INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen, ip) VALUES (?, ?, UTC_TIMESTAMP(), DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? DAY), UTC_TIMESTAMP(), ?)'
    );
    $stmt->execute([$hash, $userId, $days, fh_client_ip()]);
    fh_set_cookie($token, time() + $days * 86400);
    fh_cleanup();
}

function fh_user(): ?array
{
    $token = (string) ($_COOKIE[fh_cookie_name()] ?? '');
    if (!preg_match('/^[a-f0-9]{64}$/', $token)) {
        return null;
    }
    $hash = hash('sha256', $token);
    $stmt = fh_db()->prepare(
        'SELECT s.token_hash, s.user_id, s.expires_at, s.last_seen, u.name, u.tagline, u.avatar, u.nick, u.photo_id
         FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?'
    );
    $stmt->execute([$hash]);
    $row = $stmt->fetch();
    if (!$row) {
        return null;
    }
    if (strtotime($row['expires_at'] . ' UTC') < time()) {
        fh_db()->prepare('DELETE FROM sessions WHERE token_hash = ?')->execute([$hash]);
        return null;
    }
    $seen = strtotime($row['last_seen'] . ' UTC');
    if ($seen !== false && $seen < time() - 3600) {
        $days = fh_session_days();
        fh_db()->prepare(
            'UPDATE sessions SET last_seen = UTC_TIMESTAMP(), expires_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? DAY) WHERE token_hash = ?'
        )->execute([$days, $hash]);
        fh_set_cookie($token, time() + $days * 86400);
    }
    return [
        'id' => $row['user_id'],
        'name' => $row['name'],
        'tagline' => $row['tagline'],
        'avatar' => $row['avatar'],
        'nick' => $row['nick'],
        'photo_id' => $row['photo_id'] ?: '',
    ];
}

function fh_require_user(): array
{
    $user = fh_user();
    if (!$user) {
        fh_fail(401, '请先登录');
    }
    return $user;
}

function fh_profiles(bool $includePhotos): array
{
    $stmt = fh_db()->query(
        'SELECT id, name, tagline, avatar, nick, photo_id FROM users ORDER BY FIELD(id, "older", "younger", "mom", "dad")'
    );
    $out = [];
    foreach ($stmt->fetchAll() as $row) {
        if (!in_array($row['id'], FH_IDS, true)) {
            continue;
        }
        $out[] = [
            'id' => $row['id'],
            'name' => $row['name'],
            'tagline' => $row['tagline'],
            'avatar' => $row['avatar'],
            'nick' => $row['nick'],
            'photoId' => ($includePhotos && !empty($row['photo_id'])) ? $row['photo_id'] : '',
        ];
    }
    return $out;
}

function fh_strip_secrets(array $data): array
{
    foreach ($data as $k => $v) {
        if ($k === 'pin' || $k === 'pin_hash') {
            unset($data[$k]);
            continue;
        }
        if (is_array($v)) {
            $data[$k] = fh_strip_secrets($v);
        }
    }
    return $data;
}

function fh_decode_state(string $body): array
{
    $data = json_decode($body, true);
    if (!is_array($data)) {
        return [];
    }
    return $data;
}

function fh_encode_state(array $state): string
{
    $state = fh_strip_secrets($state);
    unset($state['profiles']);
    if ($state === []) {
        return '{}';
    }
    $json = json_encode($state, JSON_UNESCAPED_UNICODE);
    if ($json === false) {
        fh_fail(400, '数据格式不对');
    }
    if (strlen($json) > FH_MAX_STATE) {
        fh_fail(413, '内容太大，请少放一些照片后再试');
    }
    return $json;
}

function fh_state_for_client(array $state, string $userId): array
{
    unset($state['profiles']);
    $state = fh_strip_secrets($state);
    if (!fh_is_parent($userId) && isset($state['parents']) && is_array($state['parents'])) {
        unset($state['parents']['vault']);
    }
    if ($state === [] || array_is_list($state)) {
        return [];
    }
    return $state;
}

/**
 * Replace the family document. Kids cannot overwrite the parent vault.
 * Returns the new revision. Last write wins; the row update is atomic.
 */
function fh_save_document(array $state, string $userId): int
{
    if (array_is_list($state)) {
        fh_fail(400, '数据格式不对');
    }
    $pdo = fh_db();
    $pdo->beginTransaction();
    try {
        $stmt = $pdo->query('SELECT body, revision FROM documents WHERE id = 1 FOR UPDATE');
        $row = $stmt->fetch();
        if (!$row) {
            $pdo->rollBack();
            fh_fail(500, '数据库还没有初始化');
        }
        $current = fh_decode_state((string) $row['body']);
        if (!fh_is_parent($userId)) {
            if (!isset($state['parents']) || !is_array($state['parents'])) {
                $state['parents'] = [];
            }
            if (isset($current['parents']['vault'])) {
                $state['parents']['vault'] = $current['parents']['vault'];
            } else {
                unset($state['parents']['vault']);
            }
        }
        $json = fh_encode_state($state);
        $rev = (int) $row['revision'] + 1;
        $upd = $pdo->prepare('UPDATE documents SET body = ?, revision = ?, updated_at = UTC_TIMESTAMP(), updated_by = ? WHERE id = 1');
        $upd->execute([$json, $rev, $userId]);
        $pdo->commit();
        return $rev;
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }
}

function fh_read_document(): array
{
    $stmt = fh_db()->query('SELECT body, revision FROM documents WHERE id = 1');
    $row = $stmt->fetch();
    if (!$row) {
        fh_fail(500, '数据库还没有初始化');
    }
    return [
        'revision' => (int) $row['revision'],
        'state' => fh_decode_state((string) $row['body']),
    ];
}

function fh_data_dir(): string
{
    static $dir = null;
    if ($dir !== null) {
        return $dir;
    }
    $configured = trim((string) (fh_config()['data_dir'] ?? ''));
    $root = $configured !== '' ? $configured : dirname(__DIR__) . '/data';
    if (!is_dir($root) && !@mkdir($root, 0750, true)) {
        error_log('family-hub cannot create data dir');
        fh_fail(500, '服务器还不能保存文件');
    }
    $files = rtrim($root, '/') . '/files';
    if (!is_dir($files) && !@mkdir($files, 0750, true)) {
        fh_fail(500, '服务器还不能保存文件');
    }
    $real = realpath($files);
    if ($real === false) {
        fh_fail(500, '服务器还不能保存文件');
    }
    $dir = $real;
    return $dir;
}

function fh_file_path(string $id): ?string
{
    if (!preg_match('/^[a-f0-9]{32}$/', $id)) {
        return null;
    }
    $base = fh_data_dir();
    $path = $base . '/' . substr($id, 0, 2) . '/' . $id;
    if (!is_file($path)) {
        return null;
    }
    $real = realpath($path);
    if ($real === false) {
        return null;
    }
    $prefix = $base . DIRECTORY_SEPARATOR;
    if (strncmp($real, $prefix, strlen($prefix)) !== 0) {
        return null;
    }
    return $real;
}

function fh_safe_filename(string $name): string
{
    $name = str_replace(["\0", '/', '\\', "\r", "\n"], '', $name);
    $name = trim($name);
    if ($name === '' || $name === '.' || $name === '..') {
        $name = 'file';
    }
    if (function_exists('mb_substr')) {
        $name = mb_substr($name, 0, 180);
    } else {
        $name = substr($name, 0, 180);
    }
    return $name;
}

function fh_blocked_upload(string $tmp, string $filename): bool
{
    $ext = strtolower(pathinfo($filename, PATHINFO_EXTENSION));
    $deny = ['php', 'phtml', 'pht', 'phar', 'html', 'htm', 'js', 'mjs', 'svg', 'xml', 'xhtml', 'exe', 'dll', 'sh', 'bash', 'cgi', 'htaccess', 'shtml'];
    if (in_array($ext, $deny, true)) {
        return true;
    }
    $sample = file_get_contents($tmp, false, null, 0, 4096);
    if ($sample === false) {
        return true;
    }
    if (preg_match('/^\s*</', $sample) && preg_match('/<\s*(html|script|svg|!doctype)/i', $sample)) {
        return true;
    }
    if (str_starts_with($sample, '<?php') || str_contains(substr($sample, 0, 80), '<?php')) {
        return true;
    }
    return false;
}

function fh_sniff_mime(string $tmp, string $filename): string
{
    $fh = fopen($tmp, 'rb');
    $head = $fh ? (string) fread($fh, 16) : '';
    if ($fh) {
        fclose($fh);
    }
    if (strncmp($head, '%PDF', 4) === 0) {
        return 'application/pdf';
    }
    if (strncmp($head, "\xFF\xD8\xFF", 3) === 0) {
        return 'image/jpeg';
    }
    if (strncmp($head, "\x89PNG", 4) === 0) {
        return 'image/png';
    }
    if (strncmp($head, 'GIF8', 4) === 0) {
        return 'image/gif';
    }
    if (strncmp($head, 'RIFF', 4) === 0 && substr($head, 8, 4) === 'WEBP') {
        return 'image/webp';
    }
    if (strncmp($head, "PK\x03\x04", 4) === 0) {
        $ext = strtolower(pathinfo($filename, PATHINFO_EXTENSION));
        $office = [
            'docx' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'xlsx' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'pptx' => 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        ];
        return $office[$ext] ?? 'application/zip';
    }
    $info = @getimagesize($tmp);
    if ($info && !empty($info['mime']) && str_starts_with((string) $info['mime'], 'image/')) {
        return (string) $info['mime'];
    }
    return 'application/octet-stream';
}

function fh_insert_file(string $kind, string $refId, string $filename, string $mime, string $userId, string $source, bool $uploaded): array
{
    $id = bin2hex(random_bytes(16));
    $base = fh_data_dir();
    $folder = $base . '/' . substr($id, 0, 2);
    if (!is_dir($folder) && !mkdir($folder, 0750, true) && !is_dir($folder)) {
        fh_fail(500, '文件保存失败');
    }
    $dest = $folder . '/' . $id;
    $ok = $uploaded ? @move_uploaded_file($source, $dest) : @copy($source, $dest);
    if (!$ok) {
        fh_fail(500, '文件保存失败');
    }
    @chmod($dest, 0640);
    $size = filesize($dest);
    if ($size === false) {
        @unlink($dest);
        fh_fail(500, '文件保存失败');
    }
    $stmt = fh_db()->prepare(
        'INSERT INTO files (id, kind, ref_id, filename, mime, size, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), ?)'
    );
    try {
        $stmt->execute([$id, $kind, substr($refId, 0, 64), $filename, $mime, $size, $userId]);
    } catch (Throwable $e) {
        @unlink($dest);
        throw $e;
    }
    return [
        'id' => $id,
        'name' => $filename,
        'type' => $mime,
        'size' => (int) $size,
        'addedAt' => (int) round(microtime(true) * 1000),
    ];
}

function fh_delete_file_row(string $id): void
{
    if (!preg_match('/^[a-f0-9]{32}$/', $id)) {
        return;
    }
    $path = fh_file_path($id);
    fh_db()->prepare('DELETE FROM files WHERE id = ?')->execute([$id]);
    if ($path && is_file($path)) {
        @unlink($path);
    }
}

function fh_store_data_url(string $userId, string $dataUrl): string
{
    if (!preg_match('#^data:image/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/=\r\n]+)$#', $dataUrl, $m)) {
        fh_fail(400, '头像图片无法识别');
    }
    $bin = base64_decode($m[2], true);
    if ($bin === false || strlen($bin) < 32 || strlen($bin) > FH_MAX_AVATAR) {
        fh_fail(400, '头像图片无法识别');
    }
    $tmp = tempnam(sys_get_temp_dir(), 'fh');
    if ($tmp === false) {
        fh_fail(500, '文件保存失败');
    }
    file_put_contents($tmp, $bin);
    $info = @getimagesize($tmp);
    $allowed = [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_GIF, IMAGETYPE_WEBP];
    if (!$info || !in_array($info[2], $allowed, true)) {
        @unlink($tmp);
        fh_fail(400, '头像图片无法识别');
    }
    $mime = (string) ($info['mime'] ?? 'image/jpeg');
    $meta = fh_insert_file('avatar', $userId, 'avatar.jpg', $mime, $userId, $tmp, false);
    @unlink($tmp);
    return $meta['id'];
}

function fh_normalize_profiles($profiles): array
{
    if (!is_array($profiles)) {
        return [];
    }
    $out = [];
    foreach ($profiles as $key => $row) {
        if (!is_array($row)) {
            continue;
        }
        $id = isset($row['id']) && is_string($row['id']) ? $row['id'] : (is_string($key) ? $key : '');
        if (!in_array($id, FH_IDS, true)) {
            continue;
        }
        $out[$id] = $row;
    }
    return $out;
}

function fh_apply_profiles(array $map): void
{
    $pdo = fh_db();
    $sel = $pdo->prepare('SELECT photo_id FROM users WHERE id = ?');
    $upd = $pdo->prepare('UPDATE users SET name = ?, tagline = ?, avatar = ?, nick = ?, photo_id = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?');
    foreach ($map as $id => $p) {
        $sel->execute([$id]);
        $cur = $sel->fetch();
        if (!$cur) {
            continue;
        }
        $name = fh_clip((string) ($p['name'] ?? ''), 12);
        if ($name === '') {
            continue;
        }
        $tagline = fh_clip((string) ($p['tagline'] ?? ''), 40);
        $avatar = str_replace(['<', '>', '"', "'"], '', fh_clip((string) ($p['avatar'] ?? ''), 16));
        if ($avatar === '') {
            $avatar = '🙂';
        }
        $nick = fh_clip((string) ($p['nick'] ?? ''), 12);
        $photoId = $cur['photo_id'] ?: null;
        if (array_key_exists('photo', $p)) {
            $photo = (string) $p['photo'];
            if ($photo === '') {
                if ($photoId) {
                    fh_delete_file_row($photoId);
                }
                $photoId = null;
            } elseif (str_starts_with($photo, 'data:image/')) {
                $newId = fh_store_data_url($id, $photo);
                if ($photoId && $photoId !== $newId) {
                    fh_delete_file_row($photoId);
                }
                $photoId = $newId;
            }
        }
        $upd->execute([$name, $tagline, $avatar, $nick, $photoId, $id]);
    }
}

function fh_profile_export(): array
{
    $rows = fh_db()->query('SELECT id, name, tagline, avatar, nick, photo_id FROM users')->fetchAll();
    $fileStmt = fh_db()->prepare('SELECT mime FROM files WHERE id = ? AND kind = "avatar"');
    $out = [];
    foreach ($rows as $row) {
        if (!in_array($row['id'], FH_IDS, true)) {
            continue;
        }
        $photo = '';
        if (!empty($row['photo_id'])) {
            $path = fh_file_path($row['photo_id']);
            $fileStmt->execute([$row['photo_id']]);
            $mime = (string) ($fileStmt->fetchColumn() ?: '');
            if ($path && str_starts_with($mime, 'image/')) {
                $bin = file_get_contents($path);
                if ($bin !== false && strlen($bin) <= FH_MAX_AVATAR) {
                    $photo = 'data:' . $mime . ';base64,' . base64_encode($bin);
                }
            }
        }
        $out[$row['id']] = [
            'name' => $row['name'],
            'tagline' => $row['tagline'],
            'avatar' => $row['avatar'],
            'nick' => $row['nick'],
            'photo' => $photo,
        ];
    }
    return $out;
}

function fh_take_upload(string $field, int $maxBytes): array
{
    if (empty($_FILES[$field]) || !is_array($_FILES[$field])) {
        fh_fail(400, '没有收到文件');
    }
    $file = $_FILES[$field];
    $err = (int) ($file['error'] ?? UPLOAD_ERR_NO_FILE);
    if ($err === UPLOAD_ERR_INI_SIZE || $err === UPLOAD_ERR_FORM_SIZE) {
        fh_fail(413, '文件太大');
    }
    if ($err !== UPLOAD_ERR_OK) {
        fh_fail(400, '文件上传失败');
    }
    $tmp = (string) ($file['tmp_name'] ?? '');
    if ($tmp === '' || !is_uploaded_file($tmp)) {
        fh_fail(400, '文件上传失败');
    }
    $size = (int) ($file['size'] ?? 0);
    if ($size <= 0 || $size > $maxBytes) {
        fh_fail(413, '文件太大');
    }
    $name = fh_safe_filename((string) ($file['name'] ?? 'file'));
    if (fh_blocked_upload($tmp, $name)) {
        fh_fail(400, '这种文件不能上传');
    }
    return ['tmp' => $tmp, 'name' => $name, 'size' => $size, 'mime' => fh_sniff_mime($tmp, $name)];
}
