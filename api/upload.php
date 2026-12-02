<?php

require __DIR__ . '/bootstrap.php';

fh_method('POST');
$user = fh_require_pin_ready();
$tripId = (string) ($_POST['tripId'] ?? '');
if (!fh_trip_exists($tripId)) {
    fh_fail(400, '找不到这趟旅行');
}
$up = fh_take_upload('file', FH_MAX_TRIP);
$meta = fh_insert_file('trip', $tripId, $up['name'], $up['mime'], $user['id'], $up['tmp'], true);
fh_ok(['file' => $meta]);
