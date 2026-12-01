<?php

require __DIR__ . '/bootstrap.php';

$method = (string) ($_SERVER['REQUEST_METHOD'] ?? '');
if ($method === 'DELETE') {
    fh_method('DELETE');
    $user = fh_require_user();
    $id = (string) ($_GET['id'] ?? '');
    if (!preg_match('/^[a-f0-9]{32}$/', $id)) {
        fh_fail(404, '找不到这个文件');
    }
    $stmt = fh_db()->prepare('SELECT kind, ref_id, created_by FROM files WHERE id = ?');
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if (!$row) {
        fh_fail(404, '找不到这个文件');
    }
    if ($row['kind'] === 'avatar' && $row['ref_id'] !== $user['id'] && $row['created_by'] !== $user['id']) {
        fh_fail(403, '只能修改自己的头像');
    }
    fh_delete_file_row($id);
    if ($row['kind'] === 'avatar') {
        fh_db()->prepare('UPDATE users SET photo_id = NULL, updated_at = UTC_TIMESTAMP() WHERE photo_id = ?')->execute([$id]);
    }
    fh_ok();
}

if ($method !== 'GET' && $method !== 'HEAD') {
    fh_fail(405, '不支持的请求');
}

fh_require_user();
$id = (string) ($_GET['id'] ?? '');
if (!preg_match('/^[a-f0-9]{32}$/', $id)) {
    http_response_code(404);
    header('Content-Type: text/plain; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo '找不到这个文件';
    exit;
}
$stmt = fh_db()->prepare('SELECT filename, mime, size FROM files WHERE id = ?');
$stmt->execute([$id]);
$row = $stmt->fetch();
$path = $row ? fh_file_path($id) : null;
if (!$row || !$path) {
    http_response_code(404);
    header('Content-Type: text/plain; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo '找不到这个文件';
    exit;
}
$mime = preg_replace('/[^a-zA-Z0-9.+\/-]/', '', (string) $row['mime']) ?: 'application/octet-stream';
$name = fh_safe_filename((string) $row['filename']);
$ascii = preg_replace('/[^A-Za-z0-9._-]+/', '_', $name) ?: 'file';
$download = isset($_GET['download']) || $mime === 'application/octet-stream';
$disp = $download ? 'attachment' : 'inline';
header('Content-Type: ' . $mime);
header('Content-Length: ' . (string) filesize($path));
header('Content-Disposition: ' . $disp . '; filename="' . $ascii . '"; filename*=UTF-8\'\'' . rawurlencode($name));
header('Cache-Control: private, no-store');
header('X-Content-Type-Options: nosniff');
header('X-Robots-Tag: noindex');
if ($method !== 'HEAD') {
    readfile($path);
}
exit;
