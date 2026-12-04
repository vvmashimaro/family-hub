<?php

require __DIR__ . '/bootstrap.php';

fh_method('POST');
$user = fh_require_pin_ready();
if (!fh_is_parent($user['id'])) {
    fh_fail(403, '只有爸爸妈妈可以导入');
}
$data = fh_body();
if (($data['kind'] ?? '') === 'family-hub-backup') {
    $state = $data['state'] ?? null;
    $profiles = $data['profiles'] ?? [];
} else {
    $state = $data;
    unset($state['baseRevision'], $state['kind'], $state['exportedAt'], $state['tripFilesOmitted']);
    $profiles = is_array($data['profiles'] ?? null) ? $data['profiles'] : [];
}
if (!is_array($state) || array_is_list($state) || !isset($state['kids']) || !is_array($state['kids']) || !isset($state['public']) || !is_array($state['public'])) {
    fh_fail(400, '文件格式不对');
}
unset($state['profiles']);
$expected = fh_expected_revision($data, 'baseRevision');
// 覆盖整份家庭数据之前，必须先在私有目录留下快照。
$rev = fh_save_document($state, $user['id'], $expected, fh_normalize_profiles($profiles), 'import');
fh_ok(['revision' => $rev]);
