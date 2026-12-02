<?php

require __DIR__ . '/bootstrap.php';

fh_method('GET');
$user = fh_user();
if (!$user) {
    fh_ok([
        'user' => null,
        'profiles' => fh_login_profiles(),
    ]);
}
fh_ok([
    'user' => [
        'id' => $user['id'],
        'mustChangePin' => !empty($user['must_change_pin']),
    ],
    'profiles' => fh_profiles(true),
]);
