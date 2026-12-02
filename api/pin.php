<?php

require __DIR__ . '/bootstrap.php';

fh_method('POST');
$user = fh_require_user();
$body = fh_body();
$current = (string) ($body['current'] ?? '');
$next = (string) ($body['next'] ?? '');
if (!preg_match('/^\d{6}$/', $next)) {
    fh_fail(400, '新 PIN 需要是 6 位数字');
}
if ($next === $current || fh_pin_too_simple($next)) {
    fh_fail(400, '这个 PIN 太简单了，请换一组不容易猜到的 6 位数字');
}
fh_verify_pin($user['id'], $current);
$hash = password_hash($next, PASSWORD_DEFAULT);
if ($hash === false) {
    fh_fail(500, '服务器出错了，请稍后再试');
}
fh_db()->prepare('UPDATE users SET pin_hash = ?, must_change_pin = 0, updated_at = UTC_TIMESTAMP() WHERE id = ?')->execute([$hash, $user['id']]);
fh_drop_other_sessions($user['id']);
fh_ok();
