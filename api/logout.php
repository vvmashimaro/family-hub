<?php

require __DIR__ . '/bootstrap.php';

fh_method('POST');
$token = (string) ($_COOKIE[fh_cookie_name()] ?? '');
if (preg_match('/^[a-f0-9]{64}$/', $token)) {
    fh_db()->prepare('DELETE FROM sessions WHERE token_hash = ?')->execute([hash('sha256', $token)]);
}
fh_clear_cookie();
fh_ok();
