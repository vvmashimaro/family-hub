<?php

require __DIR__ . '/bootstrap.php';

fh_method('GET');
$user = fh_user();
fh_ok([
    'user' => $user ? ['id' => $user['id']] : null,
    'profiles' => fh_profiles($user !== null),
]);
