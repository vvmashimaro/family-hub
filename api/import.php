<?php

require __DIR__ . '/bootstrap.php';

fh_method('POST');
$user = fh_require_user();
$data = fh_body();
if (($data['kind'] ?? '') === 'family-hub-backup') {
    $state = $data['state'] ?? null;
    $profiles = $data['profiles'] ?? [];
} else {
    $state = $data;
    $profiles = is_array($data['profiles'] ?? null) ? $data['profiles'] : [];
}
if (!is_array($state) || array_is_list($state) || !isset($state['kids']) || !is_array($state['kids']) || !isset($state['public']) || !is_array($state['public'])) {
    fh_fail(400, '文件格式不对');
}
fh_apply_profiles(fh_normalize_profiles($profiles));
$rev = fh_save_document($state, $user['id']);
fh_ok(['revision' => $rev]);
