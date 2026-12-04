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
const FH_QUOTA_BYTES = 268435456; // 256 MiB of avatars and trip files
const FH_UPLOAD_BURST = 20; // uploads per user per 10 minutes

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
    if (php_sapi_name() !== 'cli' && !headers_sent()) {
        http_response_code(500);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        header('X-Content-Type-Options: nosniff');
    }
    echo json_encode(['ok' => false, 'error' => $error], JSON_UNESCAPED_UNICODE);
    exit(php_sapi_name() === 'cli' ? 1 : 0);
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
    static $inFail = false;
    if (!$inFail) {
        $inFail = true;
        if (is_file(__DIR__ . '/config.php')) {
            try {
                $pdo = fh_db();
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
            } catch (Throwable $e) {
                error_log('family-hub rollback: ' . $e->getMessage());
            }
        }
    }
    if (php_sapi_name() !== 'cli') {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        header('X-Content-Type-Options: nosniff');
        header('X-Robots-Tag: noindex');
    }
    echo json_encode(array_merge(['ok' => false, 'error' => $error], $extra), JSON_UNESCAPED_UNICODE);
    exit(php_sapi_name() === 'cli' ? 1 : 0);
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
            PDO::MYSQL_ATTR_MULTI_STATEMENTS => false,
        ]);
    } catch (PDOException $e) {
        error_log('family-hub db: ' . $e->getMessage());
        fh_fail(500, '暂时连不上数据库');
    }
    $pdo->exec("SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci");
    $pdo->exec("SET time_zone = '+00:00'");
    fh_ensure_columns($pdo);
    return $pdo;
}

/**
 * Existing databases created before must_change_pin get the column on the next request.
 * Accounts still using the install bootstrap PIN are asked to change it; others are not.
 */
function fh_ensure_columns(PDO $pdo): void
{
    static $done = false;
    if ($done) {
        return;
    }
    $done = true;
    try {
        $has = $pdo->query("SHOW COLUMNS FROM users LIKE 'must_change_pin'")->fetch();
        if ($has) {
            return;
        }
        $pdo->exec('ALTER TABLE users ADD COLUMN must_change_pin TINYINT NOT NULL DEFAULT 1');
        $rows = $pdo->query('SELECT id, pin_hash FROM users')->fetchAll();
        $upd = $pdo->prepare('UPDATE users SET must_change_pin = ? WHERE id = ?');
        foreach ($rows as $row) {
            $hash = (string) ($row['pin_hash'] ?? '');
            $still = $hash !== '' && password_verify('000000', $hash);
            $upd->execute([$still ? 1 : 0, $row['id']]);
        }
    } catch (Throwable $e) {
        error_log('family-hub schema: ' . $e->getMessage());
    }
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
        'SELECT s.token_hash, s.user_id, s.expires_at, s.last_seen, u.name, u.tagline, u.avatar, u.nick, u.photo_id, u.must_change_pin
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
        'must_change_pin' => (int) ($row['must_change_pin'] ?? 0) === 1,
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

function fh_require_pin_ready(): array
{
    $user = fh_require_user();
    if (!empty($user['must_change_pin'])) {
        fh_fail(403, '请先修改 PIN');
    }
    return $user;
}

function fh_pin_too_simple(string $pin): bool
{
    if (!preg_match('/^\d{6}$/', $pin)) {
        return true;
    }
    if (preg_match('/^(\d)\1{5}$/', $pin)) {
        return true;
    }
    if (str_contains('0123456789', $pin) || str_contains('9876543210', $pin)) {
        return true;
    }
    if ($pin[0] === $pin[2] && $pin[2] === $pin[4] && $pin[1] === $pin[3] && $pin[3] === $pin[5]) {
        return true;
    }
    if (substr($pin, 0, 3) === substr($pin, 3, 3)) {
        return true;
    }
    if ($pin[0] === $pin[1] && $pin[2] === $pin[3] && $pin[4] === $pin[5]) {
        return true;
    }
    return false;
}

function fh_drop_other_sessions(string $userId): void
{
    $token = (string) ($_COOKIE[fh_cookie_name()] ?? '');
    $hash = preg_match('/^[a-f0-9]{64}$/', $token) ? hash('sha256', $token) : '';
    fh_db()->prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?')->execute([$userId, $hash]);
}

/** Generic labels for the login screen. No names, taglines, grades, or photos. */
function fh_login_profiles(): array
{
    $labels = [
        'older' => ['name' => '孩子', 'avatar' => '👧🏻'],
        'younger' => ['name' => '孩子', 'avatar' => '🧒'],
        'mom' => ['name' => '妈妈', 'avatar' => '👩🏻'],
        'dad' => ['name' => '爸爸', 'avatar' => '👨🏻'],
    ];
    $out = [];
    foreach ($labels as $id => $row) {
        $out[] = [
            'id' => $id,
            'name' => $row['name'],
            'tagline' => '',
            'avatar' => $row['avatar'],
            'nick' => '',
            'photoId' => '',
        ];
    }
    return $out;
}

function fh_profiles(bool $includePhotos): array
{
    $stmt = fh_db()->query('SELECT id, name, tagline, avatar, nick, photo_id FROM users');
    $rows = [];
    foreach ($stmt->fetchAll() as $row) {
        if (!fh_safe_member_id((string) $row['id'])) {
            continue;
        }
        $rows[] = $row;
    }
    usort($rows, function (array $a, array $b): int {
        $ia = array_search($a['id'], FH_IDS, true);
        $ib = array_search($b['id'], FH_IDS, true);
        $ia = $ia === false ? 100 : $ia;
        $ib = $ib === false ? 100 : $ib;
        if ($ia !== $ib) {
            return $ia <=> $ib;
        }
        return strcmp((string) $a['id'], (string) $b['id']);
    });
    $out = [];
    foreach ($rows as $row) {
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

function fh_clean_id(string $id): string
{
    if (preg_match('/^[A-Za-z0-9_-]{1,64}$/', $id)) {
        return $id;
    }
    return 'id' . substr(hash('sha256', $id), 0, 16);
}

/** Stored entity ids are limited to a safe alphabet so they cannot break out of markup. */
function fh_sanitize_ids($node)
{
    if (!is_array($node)) {
        return $node;
    }
    $list = array_is_list($node);
    $out = [];
    foreach ($node as $k => $v) {
        if (!$list && $k === 'id') {
            if (is_int($v)) {
                $v = fh_clean_id((string) $v);
            } elseif (is_string($v)) {
                $v = fh_clean_id($v);
            } else {
                $v = fh_clean_id('id');
            }
        }
        $out[$k] = is_array($v) ? fh_sanitize_ids($v) : $v;
    }
    return $out;
}

function fh_safe_member_id(string $id): bool
{
    return (bool) preg_match('/^[A-Za-z0-9_-]{1,32}$/', $id);
}

function fh_user_table_ids(): array
{
    static $ids = null;
    if ($ids !== null) {
        return $ids;
    }
    $ids = [];
    if (!is_file(__DIR__ . '/config.php')) {
        return $ids;
    }
    try {
        $rows = fh_db()->query('SELECT id FROM users')->fetchAll();
    } catch (Throwable $e) {
        error_log('family-hub members: ' . $e->getMessage());
        return $ids;
    }
    foreach ($rows as $row) {
        $id = (string) ($row['id'] ?? '');
        if (fh_safe_member_id($id)) {
            $ids[] = $id;
        }
    }
    return $ids;
}

/** @param array<int, string> $ids */
function fh_collect_member_ids(array $state, array $ids): array
{
    $profiles = (isset($state['profiles']) && is_array($state['profiles']) && !array_is_list($state['profiles']))
        ? $state['profiles'] : [];
    foreach (array_keys($profiles) as $id) {
        if (is_string($id) && fh_safe_member_id($id) && !in_array($id, $ids, true)) {
            $ids[] = $id;
        }
    }
    $pub = (isset($state['public']) && is_array($state['public']) && !array_is_list($state['public']))
        ? $state['public'] : [];
    $members = $pub['members'] ?? null;
    if (is_array($members)) {
        foreach ($members as $member) {
            $id = is_string($member) ? $member : (is_array($member) ? (string) ($member['id'] ?? '') : '');
            if (fh_safe_member_id($id) && !in_array($id, $ids, true)) {
                $ids[] = $id;
            }
        }
    }
    return $ids;
}

function fh_family_member_ids(array $current, array $incoming): array
{
    $ids = FH_IDS;
    foreach (fh_user_table_ids() as $id) {
        if (!in_array($id, $ids, true)) {
            $ids[] = $id;
        }
    }
    $ids = fh_collect_member_ids($current, $ids);
    return fh_collect_member_ids($incoming, $ids);
}

function fh_visibility_is_public($value): bool
{
    if ($value === null || $value === '*' || $value === '') {
        return true;
    }
    if (is_array($value)) {
        foreach ($value as $item) {
            if ($item === '*') {
                return true;
            }
        }
        return false;
    }
    // 认不出的旧形状按「所有人」处理，避免把原来的待办藏起来。
    return true;
}

function fh_todo_is_public(array $todo): bool
{
    if (!array_key_exists('visibleTo', $todo)) {
        return true;
    }
    return fh_visibility_is_public($todo['visibleTo']);
}

function fh_todo_can_see(array $todo, string $userId): bool
{
    if (fh_todo_is_public($todo)) {
        return true;
    }
    $by = (isset($todo['createdBy']) && is_string($todo['createdBy'])) ? $todo['createdBy'] : '';
    if ($by !== '' && $by === $userId) {
        return true;
    }
    $vis = $todo['visibleTo'] ?? null;
    if (!is_array($vis)) {
        return false;
    }
    foreach ($vis as $id) {
        if (is_string($id) && $id === $userId) {
            return true;
        }
    }
    return false;
}

function fh_todo_can_edit_meta(array $todo, string $userId): bool
{
    if (!fh_todo_can_see($todo, $userId)) {
        return false;
    }
    $by = (isset($todo['createdBy']) && is_string($todo['createdBy'])) ? $todo['createdBy'] : '';
    return fh_is_parent($userId) || ($by !== '' && $by === $userId);
}

function fh_todo_can_delete(array $todo, string $userId): bool
{
    return fh_todo_can_edit_meta($todo, $userId);
}

function fh_todo_id(array $todo): string
{
    $id = $todo['id'] ?? '';
    if (!is_string($id) && !is_int($id)) {
        return '';
    }
    $id = (string) $id;
    if (!preg_match('/^[A-Za-z0-9_-]{1,64}$/', $id)) {
        return '';
    }
    return $id;
}

function fh_todo_flag($value): bool
{
    return $value === true || $value === 1 || $value === '1';
}

function fh_todo_text($value): string
{
    return is_string($value) ? $value : '';
}

/** @param array<int, string> $allowed */
function fh_normalize_visible_list($value, array $allowed): array
{
    $out = [];
    if (!is_array($value)) {
        return $out;
    }
    foreach ($value as $id) {
        if (!is_string($id) || $id === '*' || !in_array($id, $allowed, true) || in_array($id, $out, true)) {
            continue;
        }
        $out[] = $id;
    }
    return $out;
}

/** @return array<int, string>|null null means visible to everyone, including members added later */
function fh_visible_ids(array $todo): ?array
{
    if (fh_todo_is_public($todo)) {
        return null;
    }
    $ids = fh_normalize_visible_list($todo['visibleTo'] ?? [], array_values(array_filter(
        is_array($todo['visibleTo'] ?? null) ? $todo['visibleTo'] : [],
        'is_string'
    )));
    sort($ids);
    return $ids;
}

function fh_visibility_same(array $current, array $incoming): bool
{
    $cur = fh_visible_ids($current);
    $inTodo = $incoming;
    if (!array_key_exists('visibleTo', $incoming)) {
        $inTodo = [];
    }
    $in = fh_visible_ids($inTodo);
    return $cur === $in;
}

function fh_todo_assignee($value, array $members, string $previous): string
{
    $s = is_string($value) ? $value : '';
    if ($s === '' || in_array($s, $members, true) || $s === $previous) {
        return $s;
    }
    return '';
}

function fh_canon($value)
{
    if (!is_array($value)) {
        return $value;
    }
    if (array_is_list($value)) {
        return array_map('fh_canon', $value);
    }
    ksort($value);
    $out = [];
    foreach ($value as $k => $item) {
        $out[$k] = fh_canon($item);
    }
    return $out;
}

function fh_todo_same(array $a, array $b): bool
{
    return json_encode(fh_canon($a), JSON_UNESCAPED_UNICODE) === json_encode(fh_canon($b), JSON_UNESCAPED_UNICODE);
}

/**
 * @param array<int, string> $members
 * @return array<string, mixed>
 */
function fh_todo_apply(?array $current, array $incoming, string $userId, array $members, bool $isNew): array
{
    if ($isNew || $current === null) {
        $text = fh_clip(fh_todo_text($incoming['text'] ?? ''), 500);
        if ($text === '') {
            fh_fail(400, '待办要写一点内容');
        }
        $id = fh_todo_id($incoming);
        if ($id === '') {
            fh_fail(400, '这条待办格式不对');
        }
        $now = (int) round(microtime(true) * 1000);
        $todo = [
            'id' => $id,
            'text' => $text,
            'assignee' => fh_todo_assignee($incoming['assignee'] ?? '', $members, ''),
            'createdBy' => $userId,
            'createdAt' => $now,
            'done' => fh_todo_flag($incoming['done'] ?? false),
            'archived' => fh_todo_flag($incoming['archived'] ?? false),
        ];
        if ($todo['done']) {
            $todo['doneBy'] = $userId;
            $todo['doneAt'] = $now;
        }
        if (array_key_exists('visibleTo', $incoming) && !fh_visibility_is_public($incoming['visibleTo'])) {
            $todo['visibleTo'] = fh_normalize_visible_list($incoming['visibleTo'], $members);
        }
        return $todo;
    }

    $canMeta = fh_todo_can_edit_meta($current, $userId);
    $next = $current;
    $curBy = (isset($current['createdBy']) && is_string($current['createdBy'])) ? $current['createdBy'] : '';
    if (isset($incoming['createdBy']) && is_string($incoming['createdBy']) && $incoming['createdBy'] !== $curBy) {
        fh_fail(403, '这条待办你不能改');
    }
    if ($canMeta) {
        $text = fh_clip(fh_todo_text($incoming['text'] ?? ''), 500);
        if ($text === '') {
            fh_fail(400, '待办要写一点内容');
        }
        $next['text'] = $text;
        $prevAssignee = (isset($current['assignee']) && is_string($current['assignee'])) ? $current['assignee'] : '';
        $next['assignee'] = fh_todo_assignee($incoming['assignee'] ?? '', $members, $prevAssignee);
        $allowed = $members;
        if (isset($current['visibleTo']) && is_array($current['visibleTo'])) {
            foreach ($current['visibleTo'] as $id) {
                if (is_string($id) && fh_safe_member_id($id) && !in_array($id, $allowed, true)) {
                    $allowed[] = $id;
                }
            }
        }
        if (!array_key_exists('visibleTo', $incoming) || fh_visibility_is_public($incoming['visibleTo'])) {
            unset($next['visibleTo']);
        } else {
            $next['visibleTo'] = fh_normalize_visible_list($incoming['visibleTo'], $allowed);
        }
    } else {
        if (fh_todo_text($incoming['text'] ?? '') !== fh_todo_text($current['text'] ?? '')) {
            fh_fail(403, '这条待办你不能改');
        }
        $inAssignee = (isset($incoming['assignee']) && is_string($incoming['assignee'])) ? $incoming['assignee'] : '';
        $curAssignee = (isset($current['assignee']) && is_string($current['assignee'])) ? $current['assignee'] : '';
        if ($inAssignee !== $curAssignee) {
            fh_fail(403, '这条待办你不能改');
        }
        if (!fh_visibility_same($current, $incoming)) {
            fh_fail(403, '这条待办你不能改');
        }
    }

    $wasDone = fh_todo_flag($current['done'] ?? false);
    $nowDone = array_key_exists('done', $incoming) ? fh_todo_flag($incoming['done']) : $wasDone;
    if ($nowDone !== $wasDone) {
        $next['done'] = $nowDone;
        if ($nowDone) {
            $next['doneBy'] = $userId;
            $next['doneAt'] = (int) round(microtime(true) * 1000);
        } else {
            unset($next['doneBy'], $next['doneAt']);
        }
    } elseif ($wasDone) {
        $inBy = (isset($incoming['doneBy']) && is_string($incoming['doneBy'])) ? $incoming['doneBy'] : '';
        $curDoneBy = (isset($current['doneBy']) && is_string($current['doneBy'])) ? $current['doneBy'] : '';
        if ($inBy !== '' && $inBy !== $curDoneBy) {
            fh_fail(403, '这条待办你不能改');
        }
    }
    if (array_key_exists('archived', $incoming)) {
        $next['archived'] = fh_todo_flag($incoming['archived']);
    }
    $next['id'] = fh_todo_id($current);
    return $next;
}

/**
 * Hide todos this person cannot see, keep the ones they cannot see from being
 * deleted by omission, and reject edits or deletes they are not allowed to make.
 *
 * @param array<int, string> $members
 * @return list<array<string, mixed>>
 */
function fh_authorize_todos($incoming, $current, string $userId, array $members): array
{
    $curList = [];
    if (is_array($current)) {
        foreach ($current as $todo) {
            if (is_array($todo)) {
                $curList[] = $todo;
            }
        }
    }
    if (!is_array($incoming) || !array_is_list($incoming)) {
        return $curList;
    }

    $curById = [];
    foreach ($curList as $i => $todo) {
        $id = fh_todo_id($todo);
        if ($id !== '' && !isset($curById[$id])) {
            $curById[$id] = $i;
        }
    }
    $hiddenAt = [];
    foreach ($curList as $i => $todo) {
        if (!fh_todo_can_see($todo, $userId)) {
            $hiddenAt[$i] = $todo;
        }
    }

    $used = [];
    $visibleOut = [];
    foreach ($incoming as $raw) {
        if (!is_array($raw)) {
            continue;
        }
        $id = fh_todo_id($raw);
        if ($id === '' || isset($used[$id])) {
            continue;
        }
        $used[$id] = true;
        if (isset($curById[$id])) {
            $cur = $curList[$curById[$id]];
            if (!fh_todo_can_see($cur, $userId)) {
                if (!fh_todo_same($raw, $cur)) {
                    fh_fail(403, '这条待办你不能改');
                }
                continue;
            }
            $visibleOut[] = fh_todo_apply($cur, $raw, $userId, $members, false);
            continue;
        }
        $visibleOut[] = fh_todo_apply(null, $raw, $userId, $members, true);
    }

    foreach ($curList as $todo) {
        if (!fh_todo_can_see($todo, $userId)) {
            continue;
        }
        $id = fh_todo_id($todo);
        if ($id === '' || isset($used[$id])) {
            continue;
        }
        if (!fh_todo_can_delete($todo, $userId)) {
            fh_fail(403, '这条待办你不能删');
        }
    }

    $result = $visibleOut;
    foreach ($hiddenAt as $i => $todo) {
        array_splice($result, min((int) $i, count($result)), 0, [$todo]);
    }
    return array_values($result);
}

function fh_redact_todos(array $state, string $userId): array
{
    if (!isset($state['public']) || !is_array($state['public']) || array_is_list($state['public'])) {
        return $state;
    }
    $todos = $state['public']['todos'] ?? null;
    if (!is_array($todos)) {
        return $state;
    }
    $kept = [];
    foreach ($todos as $todo) {
        if (is_array($todo) && fh_todo_can_see($todo, $userId)) {
            $kept[] = $todo;
        }
    }
    $state['public']['todos'] = $kept;
    return $state;
}

function fh_redact_private(array $state, string $userId): array
{
    if (!isset($state['parents']) || !is_array($state['parents']) || array_is_list($state['parents'])) {
        return $state;
    }
    if (!fh_is_parent($userId)) {
        unset($state['parents']['vault'], $state['parents']['startupByUser']);
        return $state;
    }
    $books = $state['parents']['startupByUser'] ?? null;
    $mine = (is_array($books) && isset($books[$userId]) && is_array($books[$userId]))
        ? $books[$userId]
        : ['notes' => [], 'ledger' => [], 'bookmarks' => []];
    $state['parents']['startupByUser'] = [$userId => $mine];
    return $state;
}

function fh_state_for_client(array $state, string $userId): array
{
    unset($state['profiles']);
    $state = fh_strip_secrets($state);
    $state = fh_sanitize_ids($state);
    $state = fh_redact_private($state, $userId);
    $state = fh_redact_todos($state, $userId);
    if ($state === [] || array_is_list($state)) {
        return [];
    }
    return $state;
}

/**
 * Kids cannot write the vault, either parent's startup book, or the other child's record.
 * A parent can write only their own startup book. The other book and a kid's vault merge stay.
 * Todos the caller cannot see are left as stored. Changing or deleting one they cannot
 * see, or deleting one they can see but do not own (unless they are a parent), is rejected.
 */
function fh_authorize_state(array $incoming, array $current, string $userId): array
{
    $curParents = (isset($current['parents']) && is_array($current['parents']) && !array_is_list($current['parents']))
        ? $current['parents'] : [];
    if (!isset($incoming['parents']) || !is_array($incoming['parents']) || array_is_list($incoming['parents'])) {
        $incoming['parents'] = [];
    }
    if (!fh_is_parent($userId)) {
        if (array_key_exists('vault', $curParents)) {
            $incoming['parents']['vault'] = $curParents['vault'];
        } else {
            unset($incoming['parents']['vault']);
        }
        if (array_key_exists('startupByUser', $curParents)) {
            $incoming['parents']['startupByUser'] = $curParents['startupByUser'];
        } else {
            unset($incoming['parents']['startupByUser']);
        }
        $curKids = (isset($current['kids']) && is_array($current['kids']) && !array_is_list($current['kids']))
            ? $current['kids'] : [];
        if (!isset($incoming['kids']) || !is_array($incoming['kids']) || array_is_list($incoming['kids'])) {
            $incoming['kids'] = [];
        }
        foreach (['older', 'younger'] as $kidId) {
            if ($kidId === $userId) {
                continue;
            }
            if (array_key_exists($kidId, $curKids)) {
                $incoming['kids'][$kidId] = $curKids[$kidId];
            } else {
                unset($incoming['kids'][$kidId]);
            }
        }
    } else {
        $curBooks = (isset($curParents['startupByUser']) && is_array($curParents['startupByUser']) && !array_is_list($curParents['startupByUser']))
            ? $curParents['startupByUser'] : [];
        $inBooks = (isset($incoming['parents']['startupByUser']) && is_array($incoming['parents']['startupByUser']) && !array_is_list($incoming['parents']['startupByUser']))
            ? $incoming['parents']['startupByUser'] : [];
        $books = [
            'dad' => (isset($curBooks['dad']) && is_array($curBooks['dad'])) ? $curBooks['dad'] : ['notes' => [], 'ledger' => [], 'bookmarks' => []],
            'mom' => (isset($curBooks['mom']) && is_array($curBooks['mom'])) ? $curBooks['mom'] : ['notes' => [], 'ledger' => [], 'bookmarks' => []],
        ];
        if (isset($inBooks[$userId]) && is_array($inBooks[$userId]) && !array_is_list($inBooks[$userId])) {
            $books[$userId] = $inBooks[$userId];
        }
        $incoming['parents']['startupByUser'] = $books;
    }
    if (!isset($incoming['public']) || !is_array($incoming['public']) || array_is_list($incoming['public'])) {
        $incoming['public'] = [];
    }
    $curPublic = (isset($current['public']) && is_array($current['public']) && !array_is_list($current['public']))
        ? $current['public'] : [];
    $incoming['public']['todos'] = fh_authorize_todos(
        $incoming['public']['todos'] ?? null,
        $curPublic['todos'] ?? null,
        $userId,
        fh_family_member_ids($current, $incoming)
    );
    return $incoming;
}

function fh_revision_value($value): ?int
{
    if (is_int($value) && $value >= 0) {
        return $value;
    }
    if (is_float($value) && $value >= 0 && $value < 4294967295 && floor($value) === $value) {
        return (int) $value;
    }
    if (is_string($value) && preg_match('/^\d{1,10}$/', $value)) {
        return (int) $value;
    }
    return null;
}

function fh_expected_revision(array $body, string $field = 'revision'): int
{
    $fromBody = array_key_exists($field, $body) ? fh_revision_value($body[$field]) : null;
    $fromHeader = null;
    $im = trim((string) ($_SERVER['HTTP_IF_MATCH'] ?? ''));
    if ($im !== '' && preg_match('/^(?:W\/)?"?(\d{1,10})"?$/', $im, $m)) {
        $fromHeader = (int) $m[1];
    }
    if ($fromBody === null && $fromHeader === null) {
        fh_fail(400, '请刷新页面后再保存');
    }
    if ($fromBody !== null && $fromHeader !== null && $fromBody !== $fromHeader) {
        fh_fail(400, '版本号对不上，请刷新后再试');
    }
    return $fromBody !== null ? $fromBody : (int) $fromHeader;
}

/**
 * Replace the family document if the caller's revision still matches.
 * Returns the new revision.
 * Import (when profiles are supplied) writes a private snapshot first and
 * cancels the overwrite if that snapshot cannot be stored.
 */
function fh_save_document(array $state, string $userId, int $expectedRevision, ?array $profiles = null, string $reason = 'save'): int
{
    if (array_is_list($state)) {
        fh_fail(400, '数据格式不对');
    }
    if ($profiles !== null) {
        $reason = 'import';
    }
    if ($reason !== 'save' && $reason !== 'import') {
        fh_fail(500, '服务器出错了，请稍后再试');
    }
    $state = fh_sanitize_ids($state);
    $pdo = fh_db();
    $pdo->beginTransaction();
    try {
        $stmt = $pdo->query('SELECT body, revision, updated_at, updated_by FROM documents WHERE id = 1 FOR UPDATE');
        $row = $stmt->fetch();
        if (!$row) {
            $pdo->rollBack();
            fh_fail(500, '数据库还没有初始化');
        }
        $currentRev = (int) $row['revision'];
        if ($expectedRevision !== $currentRev) {
            $pdo->rollBack();
            fh_fail(409, '家里有人刚保存过，请再试一次', ['revision' => $currentRev]);
        }
        // 先留下覆盖前的文档。导入写失败就放弃；平时保存写失败不挡住使用。
        require_once __DIR__ . '/backup_lib.php';
        try {
            fh_snapshot_before_change($pdo, [
                'revision' => $currentRev,
                'body' => (string) $row['body'],
                'updated_at' => (string) ($row['updated_at'] ?? ''),
                'updated_by' => $row['updated_by'] ?? null,
            ], $reason);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            error_log('family-hub snapshot: ' . (function_exists('fh_backup_safe_detail') ? fh_backup_safe_detail($e) : 'snapshot failed'));
            fh_fail(500, '导入前没能先做好备份，已取消，原来的数据还在');
        }
        $current = fh_sanitize_ids(fh_decode_state((string) $row['body']));
        $state = fh_authorize_state($state, $current, $userId);
        if ($profiles !== null) {
            fh_apply_profiles($profiles);
        }
        $json = fh_encode_state($state);
        $rev = $currentRev + 1;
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

function fh_storage_used(): int
{
    return (int) fh_db()->query('SELECT COALESCE(SUM(size), 0) FROM files')->fetchColumn();
}

function fh_upload_blocked(string $userId): bool
{
    $stmt = fh_db()->prepare(
        'SELECT COUNT(*) FROM files WHERE created_by = ? AND created_at > (UTC_TIMESTAMP() - INTERVAL 10 MINUTE)'
    );
    $stmt->execute([$userId]);
    return (int) $stmt->fetchColumn() >= FH_UPLOAD_BURST;
}

function fh_trip_exists(string $tripId): bool
{
    if (!preg_match('/^[A-Za-z0-9_-]{1,64}$/', $tripId)) {
        return false;
    }
    $doc = fh_read_document();
    $trips = $doc['state']['public']['trips'] ?? null;
    if (!is_array($trips)) {
        return false;
    }
    foreach ($trips as $trip) {
        if (is_array($trip) && isset($trip['id']) && (string) $trip['id'] === $tripId) {
            return true;
        }
    }
    return false;
}

function fh_can_read_file(array $row): bool
{
    $kind = (string) ($row['kind'] ?? '');
    return $kind === 'avatar' || $kind === 'trip';
}

function fh_can_delete_file(array $row, array $user): bool
{
    $kind = (string) ($row['kind'] ?? '');
    $owner = (string) ($row['created_by'] ?? '');
    $ref = (string) ($row['ref_id'] ?? '');
    if ($kind === 'avatar') {
        return $ref === $user['id'] || $owner === $user['id'] || fh_is_parent($user['id']);
    }
    if ($kind === 'trip') {
        return fh_is_parent($user['id']) || $owner === $user['id'];
    }
    return false;
}

function fh_insert_file(string $kind, string $refId, string $filename, string $mime, string $userId, string $source, bool $uploaded): array
{
    $incoming = @filesize($source);
    if ($incoming === false) {
        $incoming = 0;
    }
    if (fh_storage_used() + (int) $incoming > FH_QUOTA_BYTES) {
        fh_fail(413, '家里的附件空间已经用完了，请删掉一些旅行文件后再试');
    }
    if (fh_upload_blocked($userId)) {
        fh_fail(429, '上传太频繁，请过几分钟再试');
    }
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
        'createdBy' => $userId,
    ];
}

function fh_security_headers(): void
{
    header_remove('X-Powered-By');
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: DENY');
    header('Referrer-Policy: strict-origin-when-cross-origin');
    header('Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
    header('X-Robots-Tag: noindex');
    if (fh_https()) {
        header('Strict-Transport-Security: max-age=15552000');
    }
}

if (php_sapi_name() !== 'cli') {
    fh_security_headers();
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
        if (!fh_safe_member_id($id)) {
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
        if (!fh_safe_member_id((string) $row['id'])) {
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
