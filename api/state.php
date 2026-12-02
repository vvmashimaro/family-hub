<?php

require __DIR__ . '/bootstrap.php';

fh_method('GET', 'PUT', 'POST');
$user = fh_require_pin_ready();

if (($_SERVER['REQUEST_METHOD'] ?? '') === 'GET') {
    $doc = fh_read_document();
    if (isset($_GET['meta'])) {
        fh_ok(['revision' => $doc['revision']]);
    }
    $state = fh_state_for_client($doc['state'], $user['id']);
    if ($state === []) {
        $state = new stdClass();
    }
    fh_ok([
        'revision' => $doc['revision'],
        'state' => $state,
        'profiles' => fh_profiles(true),
    ]);
}

$body = fh_body();
if (!isset($body['state']) || !is_array($body['state']) || array_is_list($body['state'])) {
    fh_fail(400, '数据格式不对');
}
$rev = fh_save_document($body['state'], $user['id'], fh_expected_revision($body));
fh_ok(['revision' => $rev]);
