<?php

require __DIR__ . '/bootstrap.php';

fh_method('GET');
$user = fh_require_pin_ready();
$doc = fh_read_document();
$state = fh_state_for_client($doc['state'], $user['id']);
if ($state === []) {
    $state = new stdClass();
}
$payload = [
    'kind' => 'family-hub-backup',
    'exportedAt' => gmdate('c'),
    'revision' => $doc['revision'],
    'tripFilesOmitted' => true,
    'state' => $state,
    'profiles' => fh_profile_export(),
];
$json = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
if ($json === false) {
    fh_fail(500, '导出失败');
}
$filename = 'family-hub-backup-' . gmdate('Y-m-d') . '.json';
header('Content-Type: application/json; charset=utf-8');
header('Content-Disposition: attachment; filename="' . $filename . '"');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('X-Robots-Tag: noindex');
echo $json;
exit;
