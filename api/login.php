<?php

require __DIR__ . '/bootstrap.php';

fh_method('POST');
$body = fh_body();
$id = (string) ($body['id'] ?? '');
$pin = (string) ($body['pin'] ?? '');
fh_verify_pin($id, $pin);
fh_start_session($id);
$stmt = fh_db()->prepare('SELECT must_change_pin FROM users WHERE id = ?');
$stmt->execute([$id]);
$must = (int) $stmt->fetchColumn() === 1;
fh_ok([
    'user' => ['id' => $id, 'mustChangePin' => $must],
    'mustChangePin' => $must,
]);
