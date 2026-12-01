<?php

require __DIR__ . '/bootstrap.php';

fh_method('POST');
$body = fh_body();
$id = (string) ($body['id'] ?? '');
$pin = (string) ($body['pin'] ?? '');
fh_verify_pin($id, $pin);
fh_start_session($id);
fh_ok(['user' => ['id' => $id]]);
