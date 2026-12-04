<?php
/**
 * 备份脚本的纯逻辑自测：保留期、路径、SQL 字面量和语句白名单。
 * 不连接数据库，也不读取 api/config.php。只能在命令行运行。
 */

declare(strict_types=1);

if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    header('Content-Type: text/plain; charset=utf-8');
    header('Cache-Control: no-store');
    echo "只能在命令行运行\n";
    exit(1);
}

require dirname(__DIR__) . '/api/backup_lib.php';

$failed = 0;

function expect(bool $ok, string $label): void
{
    global $failed;
    if ($ok) {
        fwrite(STDOUT, "通过：$label\n");
        return;
    }
    $failed++;
    fwrite(STDERR, "失败：$label\n");
}

function expect_throw(callable $fn, string $label): void
{
    try {
        $fn();
        expect(false, $label);
    } catch (Throwable $e) {
        expect(!str_contains($e->getMessage(), 'UNIQUEPAYLOAD'), $label);
    }
}

expect(fh_path_is_under('/home/user/private/backups', '/home/user/private'), '私有目录在 data_dir 里面');
expect(!fh_path_is_under('/home/user/private-other', '/home/user/private'), '前缀相近的目录不算在里面');
expect(fh_path_is_under('/home/user/private', '/home/user/private'), '目录本身算在里面');
expect_throw(static function (): void {
    fh_backup_reject_web_path(fh_site_root());
}, '网站根目录不能当备份位置');
expect((static function (): bool {
    try {
        fh_backup_reject_web_path('/tmp');
        return true;
    } catch (Throwable $e) {
        return false;
    }
})(), '临时目录不在网站里面');

$root = sys_get_temp_dir() . '/fh-backup-selftest-' . bin2hex(random_bytes(4));
$backupDir = $root . '/backups';
$snapDir = $backupDir . '/snapshots';
$filesDir = $root . '/files';
mkdir($snapDir, 0750, true);
mkdir($filesDir, 0750, true);

$oldSql = $backupDir . '/familyhub-20000101-000000-000.sql';
$newSql = $backupDir . '/familyhub-20990101-000000-000.sql';
$note = $backupDir . '/notes.txt';
$oldPartial = $backupDir . '/familyhub-20000101-000000-001.sql.partial';
$newPartial = $backupDir . '/familyhub-20990101-000000-001.sql.partial';
$nested = $backupDir . '/extra';
mkdir($nested, 0750, true);
$nestedSql = $nested . '/familyhub-20000101-000000-000.sql';
$decoy = $filesDir . '/familyhub-20000101-000000-000.sql';
$outside = $root . '/outside-keep.txt';
file_put_contents($oldSql, 'old');
file_put_contents($newSql, 'new');
file_put_contents($note, 'keep');
file_put_contents($oldPartial, 'partial');
file_put_contents($newPartial, 'partial');
file_put_contents($nestedSql, 'nested');
file_put_contents($decoy, 'files');
file_put_contents($outside, 'outside');
touch($oldSql, time() - (15 * 86400));
touch($newSql, time() - 3600);
touch($oldPartial, time() - (2 * 86400));
touch($newPartial, time() - 60);
symlink($outside, $backupDir . '/familyhub-20000101-000000-002.sql');
$oldSnap = $snapDir . '/snapshot-import-20000101-000000-000-r1.json';
$newSnap = $snapDir . '/snapshot-save-20990101-000000-000-r2.json';
file_put_contents($oldSnap, '{}');
file_put_contents($newSnap, '{}');
touch($oldSnap, time() - (15 * 86400));

$deleted = fh_prune_backup_dir($backupDir);
$deleted += fh_prune_backup_dir($snapDir);
expect($deleted >= 2, '删掉了过期的备份和快照');
expect(!is_file($oldSql), '14 天前的 SQL 已删除');
expect(is_file($newSql), '较新的 SQL 还在');
expect(is_file($note), '其他文件名不会删');
expect(!is_file($oldPartial), '过期的临时文件已删除');
expect(is_file($newPartial), '刚写的临时文件还在');
expect(is_file($nestedSql), '不进入子目录删除');
expect(is_file($decoy), '上传目录里的同名文件还在');
expect(is_file($outside), '符号链接指向的文件还在');
expect(is_link($backupDir . '/familyhub-20000101-000000-002.sql'), '不删除符号链接本身');
expect(!is_file($oldSnap), '过期快照已删除');
expect(is_file($newSnap), '较新的快照还在');
expect_throw(static function () use ($filesDir): void {
    fh_prune_backup_dir($filesDir);
}, '不会清理上传目录');

$payload = "家庭保险箱 '); DROP DATABASE other_db; USE other_db; LOAD_FILE('/etc/passwd');\n第二行\\引号'";
$literal = fh_sql_literal($payload);
expect(!str_contains($literal, "\n"), '换行被收进字面量');
expect(str_starts_with($literal, "'") && str_ends_with($literal, "'"), '字面量有引号');

function unescape_literal(string $literal): string
{
    if (strlen($literal) < 2 || $literal[0] !== "'" || $literal[strlen($literal) - 1] !== "'") {
        throw new RuntimeException('not a literal');
    }
    $inner = substr($literal, 1, -1);
    $out = '';
    $len = strlen($inner);
    for ($i = 0; $i < $len; $i++) {
        if ($inner[$i] === '\\' && $i + 1 < $len) {
            $n = $inner[++$i];
            $map = ['0' => "\0", 'n' => "\n", 'r' => "\r", '\\' => '\\', "'" => "'", '"' => '"', 'Z' => "\x1a"];
            $out .= $map[$n] ?? $n;
            continue;
        }
        $out .= $inner[$i];
    }
    return $out;
}

expect(unescape_literal($literal) === $payload, '字面量可以还原出原文');
expect(unescape_literal(fh_sql_literal("含\0空字节")) === "含\0空字节", '空字节可以还原');

$sql = "-- Family Hub backup\n"
    . "-- Database: family_test\n"
    . "SET NAMES utf8mb4;\n"
    . "SET time_zone = '+00:00';\n"
    . "SET FOREIGN_KEY_CHECKS = 0;\n"
    . "SET SQL_MODE = 'NO_ENGINE_SUBSTITUTION';\n"
    . "DROP TABLE IF EXISTS `users`;\n"
    . "CREATE TABLE `users` (\n"
    . "  `id` varchar(16) NOT NULL,\n"
    . "  `updated_at` datetime NOT NULL ON UPDATE CURRENT_TIMESTAMP,\n"
    . "  PRIMARY KEY (`id`)\n"
    . ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;\n"
    . "DROP TABLE IF EXISTS `documents`;\n"
    . "CREATE TABLE `documents` (\n"
    . "  `id` tinyint unsigned NOT NULL,\n"
    . "  `body` longtext NOT NULL,\n"
    . "  PRIMARY KEY (`id`)\n"
    . ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;\n"
    . 'INSERT INTO `documents` (`id`, `body`) VALUES (1, ' . $literal . ");\n"
    . "SET FOREIGN_KEY_CHECKS = 1;\n";

$stmts = fh_split_sql($sql);
$inserts = array_values(array_filter($stmts, static function (string $stmt): bool {
    return str_starts_with($stmt, 'INSERT INTO `documents`');
}));
expect(count($inserts) === 1, '正文里的分号没有拆成第二条语句');
expect(!str_contains(fh_sql_mask_literals($inserts[0]), 'DROP DATABASE'), '引号里的命令不会被当成语句');
try {
    fh_assert_backup_sql($sql, 'family_test');
    expect(true, '合法备份通过检查');
} catch (Throwable $e) {
    expect(false, '合法备份通过检查');
}

expect_throw(static function () use ($sql): void {
    fh_assert_backup_sql($sql, 'other_db');
}, '数据库名不一致时拒绝');
expect_throw(static function (): void {
    fh_assert_backup_sql("-- Database: family_test\nUSE other_db;\n", 'family_test');
}, '拒绝 USE UNIQUEPAYLOAD');
expect_throw(static function (): void {
    $bad = "-- Database: family_test\n"
        . "DROP TABLE IF EXISTS `users`;\n"
        . "CREATE TABLE `users` (`id` varchar(16) NOT NULL);\n"
        . "DROP TABLE IF EXISTS `documents`;\n"
        . "CREATE TABLE `documents` (`id` tinyint unsigned NOT NULL, `body` longtext NOT NULL);\n"
        . "DROP DATABASE other_db;\n";
    fh_assert_backup_sql($bad, 'family_test');
}, '拒绝 DROP DATABASE UNIQUEPAYLOAD');
expect_throw(static function (): void {
    $bad = "-- Database: family_test\n"
        . "DROP TABLE IF EXISTS `users`;\n"
        . "CREATE TABLE `users` (`id` varchar(16) NOT NULL);\n"
        . "DROP TABLE IF EXISTS `documents`;\n"
        . "CREATE TABLE `documents` (`id` tinyint unsigned NOT NULL);\n"
        . "INSERT INTO `other_db`.`documents` (`id`) VALUES (1);\n";
    fh_assert_backup_sql($bad, 'family_test');
}, '拒绝跨库表名 UNIQUEPAYLOAD');
expect_throw(static function (): void {
    $bad = "-- Database: family_test\n"
        . "DROP TABLE IF EXISTS `documents`;\n"
        . "CREATE TABLE `documents` (`id` tinyint unsigned NOT NULL);\n";
    fh_assert_backup_sql($bad, 'family_test');
}, '缺少 users 表时拒绝');
expect(fh_backup_filename_kind('familyhub-20261204-030000-123.sql') === 'sql', 'SQL 文件名符合规则');
expect(fh_backup_filename_kind('familyhub-20261204-030000-123-2.sql') === 'sql', '重名后缀仍然符合规则');
expect(fh_backup_filename_kind('snapshot-import-20261204-092900-123-r253.json') === 'json', '快照文件名符合规则');
expect(fh_backup_filename_kind('notes.txt') === '', '其他文件名不会被当成备份');
expect(fh_backup_safe_detail(new PDOException("INSERT INTO documents VALUES ('UNIQUEPAYLOAD')")) === '数据库错误', '数据库错误不会带出语句');

$siteBackup = fh_site_root() . '/data/backups';
@mkdir($siteBackup, 0750, true);
$siteFile = $siteBackup . '/familyhub-20000101-000000-000.sql';
file_put_contents($siteFile, 'do-not-delete');
touch($siteFile, time() - (20 * 86400));
expect_throw(static function () use ($siteBackup): void {
    fh_prune_backup_dir($siteBackup);
}, '网站目录里的 backups 不会被清理');
expect(is_file($siteFile), '网站目录里的文件还在');
@unlink($siteFile);
@rmdir($siteBackup);

function remove_tree(string $dir): void
{
    if (!is_dir($dir)) {
        return;
    }
    $items = scandir($dir);
    if ($items === false) {
        return;
    }
    foreach ($items as $item) {
        if ($item === '.' || $item === '..') {
            continue;
        }
        $path = $dir . '/' . $item;
        if (is_link($path) || is_file($path)) {
            unlink($path);
            continue;
        }
        remove_tree($path);
    }
    rmdir($dir);
}
remove_tree($root);

require_once __DIR__ . '/wipe_keep_avatars.php';
$avatar = str_repeat('a', 32);
$trip = str_repeat('b', 32);
$orphan = str_repeat('c', 32);
$weird = str_repeat('d', 32);
$plan = fh_wipe_classify_files([$avatar . '  ', '', null, 'not-an-id'], [
    ['id' => strtoupper($avatar), 'kind' => 'avatar'],
    ['id' => $trip, 'kind' => 'trip'],
    ['id' => $orphan, 'kind' => 'avatar'],
    ['id' => 'short', 'kind' => 'trip'],
    ['id' => $trip, 'kind' => 'trip'],
]);
expect($plan['keep'] === [$avatar], '只保留当前头像编号');
expect($plan['drop'] === [$trip, $orphan], '旅行附件和没挂上的旧头像都会删');
$planWeird = fh_wipe_classify_files([$weird], [
    ['id' => $weird, 'kind' => 'trip'],
]);
expect($planWeird['keep'] === [$weird] && $planWeird['drop'] === [], '当前照片编号即使不是 avatar 也保留');
$missing = str_repeat('e', 32);
$planMissing = fh_wipe_classify_files([$missing], [
    ['id' => $trip, 'kind' => 'trip'],
]);
expect($planMissing['keep'] === [] && $planMissing['drop'] === [$trip], '没有文件行的头像编号不会凭空造出文件');
expect(fh_wipe_file_id('ZZ') === '' && fh_wipe_file_id(null) === '', '对不上的编号不会当成文件');

if ($failed > 0) {
    fwrite(STDERR, "失败 {$failed} 项\n");
    exit(1);
}
fwrite(STDOUT, "全部通过\n");
