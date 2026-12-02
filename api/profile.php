<?php

require __DIR__ . '/bootstrap.php';

fh_method('POST');
$user = fh_require_pin_ready();

$name = fh_clip((string) ($_POST['name'] ?? ''), 12);
if ($name === '') {
    fh_fail(400, '名字不能空着');
}
$tagline = fh_clip((string) ($_POST['tagline'] ?? ''), 40);
$avatar = str_replace(['<', '>', '"', "'"], '', fh_clip((string) ($_POST['avatar'] ?? ''), 16));
if ($avatar === '') {
    fh_fail(400, '头像不能空着');
}
$nick = fh_clip((string) ($_POST['nick'] ?? ''), 12);
$remove = (string) ($_POST['removePhoto'] ?? '') === '1';
$hasFile = !empty($_FILES['photo']) && (int) ($_FILES['photo']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE;

if ($hasFile) {
    $up = fh_take_upload('photo', FH_MAX_AVATAR);
    if (!str_starts_with($up['mime'], 'image/') || $up['mime'] === 'image/svg+xml') {
        fh_fail(400, '请选择一张照片');
    }
    $info = @getimagesize($up['tmp']);
    $allowed = [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_GIF, IMAGETYPE_WEBP];
    if (!$info || !in_array($info[2], $allowed, true)) {
        fh_fail(400, '头像图片无法识别');
    }
    $sel = fh_db()->prepare('SELECT photo_id FROM users WHERE id = ?');
    $sel->execute([$user['id']]);
    $old = (string) ($sel->fetchColumn() ?: '');
    $meta = fh_insert_file('avatar', $user['id'], 'avatar.jpg', $up['mime'], $user['id'], $up['tmp'], true);
    if ($old !== '') {
        fh_delete_file_row($old);
    }
    fh_db()->prepare(
        'UPDATE users SET name = ?, tagline = ?, avatar = ?, nick = ?, photo_id = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?'
    )->execute([$name, $tagline, $avatar, $nick, $meta['id'], $user['id']]);
} else {
    $row = [
        'name' => $name,
        'tagline' => $tagline,
        'avatar' => $avatar,
        'nick' => $nick,
    ];
    if ($remove) {
        $row['photo'] = '';
    }
    fh_apply_profiles([$user['id'] => $row]);
}

fh_ok(['profiles' => fh_profiles(true)]);
