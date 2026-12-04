<?php
/**
 * 用一个临时测试库跑通备份、快照和恢复。
 * 只接受库名以 fh_backup_test 开头、且 data_dir 在 /tmp 下的配置。
 * 只能在命令行运行。不要对生产库执行。
 */

declare(strict_types=1);

if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    header('Content-Type: text/plain; charset=utf-8');
    echo "只能在命令行运行\n";
    exit(1);
}

$root = dirname(__DIR__);
require $root . '/api/bootstrap.php';
require_once $root . '/api/backup_lib.php';

$dbName = (string) (fh_config()['db_name'] ?? '');
$dataDir = (string) (fh_config()['data_dir'] ?? '');
if (!str_starts_with($dbName, 'fh_backup_test')) {
    fwrite(STDERR, "拒绝：集成测试只连接名字以 fh_backup_test 开头的库。\n");
    exit(1);
}
$dataReal = realpath($dataDir);
if ($dataReal === false || !str_starts_with($dataReal, '/tmp/')) {
    fwrite(STDERR, "拒绝：集成测试的 data_dir 必须在 /tmp 下面。\n");
    exit(1);
}

$failed = 0;
$token = 'sample-vault-token';

function check(bool $ok, string $label): void
{
    global $failed;
    if ($ok) {
        fwrite(STDOUT, "通过：$label\n");
        return;
    }
    $failed++;
    fwrite(STDERR, "失败：$label\n");
}

function leaked(string $text): bool
{
    global $token;
    return str_contains($text, $token) || str_contains($text, 'pin_hash') || str_contains($text, '$2y$');
}

/** @return array{0:int,1:string,2:string} */
function run_cli(array $args): array
{
    $cmd = array_merge([PHP_BINARY], $args);
    $proc = proc_open($cmd, [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, dirname(__DIR__));
    if (!is_resource($proc)) {
        return [1, '', '无法启动 PHP'];
    }
    $out = stream_get_contents($pipes[1]);
    $err = stream_get_contents($pipes[2]);
    fclose($pipes[1]);
    fclose($pipes[2]);
    return [proc_close($proc), is_string($out) ? $out : '', is_string($err) ? $err : ''];
}

function newest(string $dir, string $prefix): string
{
    $best = '';
    $bestMtime = -1;
    foreach (scandir($dir) ?: [] as $name) {
        if (!str_starts_with($name, $prefix) || str_ends_with($name, '.partial')) {
            continue;
        }
        $path = $dir . '/' . $name;
        if (is_link($path) || !is_file($path)) {
            continue;
        }
        $mtime = filemtime($path);
        if ($mtime !== false && $mtime >= $bestMtime) {
            $bestMtime = $mtime;
            $best = $path;
        }
    }
    return $best;
}

function count_prefix(string $dir, string $prefix): int
{
    $n = 0;
    if (!is_dir($dir)) {
        return 0;
    }
    foreach (scandir($dir) ?: [] as $name) {
        if (str_starts_with($name, $prefix) && is_file($dir . '/' . $name) && !is_link($dir . '/' . $name)) {
            $n++;
        }
    }
    return $n;
}

$pdo = fh_db();
check(fh_assert_configured_database($pdo) === $dbName, '连接的是配置里的库');

$filesDir = $dataReal . '/files';
if (!is_dir($filesDir)) {
    mkdir($filesDir, 0750, true);
}
$decoy = $filesDir . '/familyhub-20000101-000000-000.sql';
file_put_contents($decoy, 'leave-this-file');

$body0 = (string) $pdo->query('SELECT body FROM documents WHERE id = 1')->fetchColumn();
$rev0 = (int) $pdo->query('SELECT revision FROM documents WHERE id = 1')->fetchColumn();
$hashBefore = (string) $pdo->query("SELECT pin_hash FROM users WHERE id = 'dad'")->fetchColumn();
check($hashBefore !== '', '测试库里有 PIN 哈希');

$stateA = [
    'kids' => ['older' => ['points' => 3], 'younger' => ['points' => 1]],
    'public' => ['todos' => [], 'home' => 'before'],
    'parents' => ['vault' => ['note' => $token . " '); DROP DATABASE other_db; USE other_db;"]],
];
$revA = fh_save_document($stateA, 'dad', $rev0, [], 'import');
check($revA === $rev0 + 1, '导入写入了新版本');
$bodyA = (string) $pdo->query('SELECT body FROM documents WHERE id = 1')->fetchColumn();
check(str_contains($bodyA, $token), '导入后的文档含测试标记');
$snapA = newest($dataReal . '/backups/snapshots', 'snapshot-import-');
check($snapA !== '', '导入前写出了快照');
$snapAJson = file_get_contents($snapA);
$snapAData = is_string($snapAJson) ? json_decode($snapAJson, true) : null;
check(is_array($snapAData) && ($snapAData['document']['body'] ?? null) === $body0 && !str_contains((string) $snapAJson, $hashBefore), '快照是覆盖前的文档且不含 PIN 哈希');
check(is_string($snapAJson) && !str_contains($snapAJson, '"pin_hash"'), '快照没有 pin_hash 字段');
check((fileperms($snapA) & 0777) === 0640, '快照文件权限是 640');

[$code, $out, $err] = run_cli([$root . '/api/backup.php']);
check($code === 0 && preg_match('/^已备份：familyhub-\d{8}-\d{6}-\d{3}\.sql\n$/', $out) === 1, '命令行备份只打印文件名');
check(!leaked($out) && !leaked($err), '备份命令的输出不含文档');
$sqlPath = dirname($snapA) === $dataReal . '/backups/snapshots'
    ? newest($dataReal . '/backups', 'familyhub-')
    : '';
check($sqlPath !== '' && fh_path_is_under($sqlPath, $dataReal . '/backups') && !fh_path_is_under($sqlPath, fh_site_root()), 'SQL 备份在网站外面的私有目录');
$sql = file_get_contents($sqlPath);
check(is_string($sql) && str_contains($sql, '-- Database: ' . $dbName) && str_contains($sql, $token) && str_contains($sql, $hashBefore), 'SQL 备份含这个库的文档和账号哈希');
check(is_string($sql) && !preg_match('/^USE /m', $sql) && !str_contains($sql, 'CREATE DATABASE'), 'SQL 备份没有 USE 或 CREATE DATABASE');
if (is_string($sql)) {
    $maskedBad = false;
    foreach (fh_split_sql($sql) as $stmt) {
        if (str_contains(fh_sql_mask_literals($stmt), 'DROP DATABASE')) {
            $maskedBad = true;
        }
    }
    check(!$maskedBad, '文档里的 DROP DATABASE 只出现在字符串里');
    try {
        fh_assert_backup_sql($sql, $dbName);
        check(true, '刚写出的 SQL 能通过恢复前检查');
    } catch (Throwable $e) {
        check(false, '刚写出的 SQL 能通过恢复前检查');
    }
}
check((fileperms($sqlPath) & 0777) === 0640, 'SQL 文件权限是 640');
check((fileperms($dataReal . '/backups') & 0777) === 0750, '备份目录权限是 750');
check(fh_assert_configured_database($pdo) === $dbName, '备份之后仍连接配置的库');

file_put_contents($dataReal . '/backups/notes.txt', 'keep-me');
$oldBackup = $dataReal . '/backups/familyhub-20000101-000000-000.sql';
file_put_contents($oldBackup, 'old');
touch($oldBackup, time() - (15 * 86400));

$trashed = '{"kids":{"older":{},"younger":{}},"public":{"todos":[],"trashed":true},"parents":{}}';
$pdo->prepare('UPDATE documents SET body = ?, revision = revision + 1, updated_at = UTC_TIMESTAMP(), updated_by = ? WHERE id = 1')
    ->execute([$trashed, 'dad']);
$revTrashed = (int) $pdo->query('SELECT revision FROM documents WHERE id = 1')->fetchColumn();

[$code, $out, $err] = run_cli([$root . '/api/restore.php', '--file=' . $sqlPath]);
$still = (string) $pdo->query('SELECT body FROM documents WHERE id = 1')->fetchColumn();
check($code === 2 && str_contains($out, '数据库：' . $dbName) && str_contains($out, basename($sqlPath)) && !str_contains($out, '已恢复'), '没有 --yes 时不写入');
check($still === $trashed && !leaked($out) && !leaked($err), '预览输出不含文档，库也没变');

[$code, $out, $err] = run_cli([$root . '/api/restore.php', '--file=' . $sqlPath, '--yes']);
$restored = (string) $pdo->query('SELECT body FROM documents WHERE id = 1')->fetchColumn();
check($code === 0 && str_contains($restored, $token) && !str_contains($restored, 'trashed'), '带 --yes 的 SQL 恢复把文档放回去');
check(str_contains($out, '已恢复：' . basename($sqlPath)) && !leaked($out) && !leaked($err), '恢复命令只打印文件名');
check(fh_assert_configured_database($pdo) === $dbName, '恢复之后仍是配置的库');
check(!is_file($oldBackup), '恢复时顺带删掉了 14 天前的备份');
check(is_file($dataReal . '/backups/notes.txt'), '备份目录里的其他文件还在');
check(is_file($decoy), '上传目录没有被清理');

$revNow = (int) $pdo->query('SELECT revision FROM documents WHERE id = 1')->fetchColumn();
$bodyBeforeRename = (string) $pdo->query('SELECT body FROM documents WHERE id = 1')->fetchColumn();
$momBefore = (string) $pdo->query("SELECT name FROM users WHERE id = 'mom'")->fetchColumn();
$revB = fh_save_document(
    [
        'kids' => ['older' => ['points' => 9], 'younger' => ['points' => 1]],
        'public' => ['todos' => [], 'home' => 'after-import'],
        'parents' => ['vault' => ['note' => $token . '-after']],
    ],
    'dad',
    $revNow,
    ['mom' => ['name' => '已导入', 'tagline' => '测试', 'avatar' => '👩🏻', 'nick' => '']],
    'import'
);
check($revB === $revNow + 1, '第二次导入成功');
check((string) $pdo->query("SELECT name FROM users WHERE id = 'mom'")->fetchColumn() === '已导入', '导入改写了资料里的名字');
$snapB = newest($dataReal . '/backups/snapshots', 'snapshot-import-');
$snapBRaw = file_get_contents($snapB);
$snapBData = is_string($snapBRaw) ? json_decode($snapBRaw, true) : null;
$snapMom = '';
if (is_array($snapBData)) {
    foreach ($snapBData['profiles'] as $row) {
        if (($row['id'] ?? '') === 'mom') {
            $snapMom = (string) ($row['name'] ?? '');
        }
    }
}
check(is_array($snapBData) && $snapMom === $momBefore && ($snapBData['document']['body'] ?? null) === $bodyBeforeRename && !str_contains((string) $snapBRaw, $hashBefore), '第二次快照保留覆盖前的名字和文档');

$hashMid = (string) $pdo->query("SELECT pin_hash FROM users WHERE id = 'dad'")->fetchColumn();
[$code, $out, $err] = run_cli([$root . '/api/restore.php', '--file=' . $snapB, '--yes']);
check($code === 0, 'JSON 快照可以恢复');
check((string) $pdo->query('SELECT body FROM documents WHERE id = 1')->fetchColumn() === $bodyBeforeRename, '快照恢复了当时的家庭文档');
check((string) $pdo->query("SELECT name FROM users WHERE id = 'mom'")->fetchColumn() === $momBefore, '快照恢复了当时的名字');
check((string) $pdo->query("SELECT pin_hash FROM users WHERE id = 'dad'")->fetchColumn() === $hashMid, '快照恢复没有改 PIN');
check((int) $pdo->query('SELECT revision FROM documents WHERE id = 1')->fetchColumn() > $revB, '快照恢复把版本号加一');
check(!leaked($out) && !leaked($err), '快照恢复的输出不含文档');

$revSave = (int) $pdo->query('SELECT revision FROM documents WHERE id = 1')->fetchColumn();
$saveCount = count_prefix($dataReal . '/backups/snapshots', 'snapshot-save-');
fh_save_document([
    'kids' => ['older' => ['points' => 4], 'younger' => ['points' => 1]],
    'public' => ['todos' => [], 'home' => 'routine-1'],
    'parents' => ['vault' => ['note' => $token]],
], 'dad', $revSave);
$afterFirstSave = count_prefix($dataReal . '/backups/snapshots', 'snapshot-save-');
check($afterFirstSave === $saveCount + 1, '平时保存会留一份快照');
$revSave2 = (int) $pdo->query('SELECT revision FROM documents WHERE id = 1')->fetchColumn();
fh_save_document([
    'kids' => ['older' => ['points' => 5], 'younger' => ['points' => 1]],
    'public' => ['todos' => [], 'home' => 'routine-2'],
    'parents' => ['vault' => ['note' => $token]],
], 'dad', $revSave2);
check(count_prefix($dataReal . '/backups/snapshots', 'snapshot-save-') === $afterFirstSave, '一小时内的第二次保存不再写快照');
check((int) $pdo->query('SELECT revision FROM documents WHERE id = 1')->fetchColumn() === $revSave2 + 1, '快照被跳过时保存仍然成功');

$evil = $dataReal . '/backups/familyhub-20990101-000000-000.sql';
file_put_contents($evil, "-- Database: {$dbName}\nUSE other_db;\n");
$beforeEvil = (string) $pdo->query('SELECT body FROM documents WHERE id = 1')->fetchColumn();
[$code, $out, $err] = run_cli([$root . '/api/restore.php', '--file=' . $evil, '--yes']);
check($code === 1 && (string) $pdo->query('SELECT body FROM documents WHERE id = 1')->fetchColumn() === $beforeEvil, '含 USE 的文件不会被执行');
check(!leaked($out) && !leaked($err), '拒绝恢复时的输出不含文档');

$outside = '/tmp/familyhub-20990102-000000-000.sql';
file_put_contents($outside, (string) file_get_contents($sqlPath));
[$code, $out, $err] = run_cli([$root . '/api/restore.php', '--file=' . $outside, '--yes']);
check($code === 1 && !leaked($out) && !leaked($err), '私有目录以外的文件不能恢复');
@unlink($outside);

$link = $dataReal . '/backups/familyhub-20990103-000000-000.sql';
symlink($sqlPath, $link);
[$code, $out, $err] = run_cli([$root . '/api/restore.php', '--file=' . $link, '--yes']);
check($code === 1, '符号链接不能当备份文件');
@unlink($link);

[$code, $out, $err] = run_cli([$root . '/api/backup.php', '--database=other_db']);
check($code === 1 && !str_contains($out, '已备份'), '备份命令拒绝额外参数');

$good = fh_config();
$revBeforeBlock = (int) $pdo->query('SELECT revision FROM documents WHERE id = 1')->fetchColumn();
$bodyBeforeBlock = (string) $pdo->query('SELECT body FROM documents WHERE id = 1')->fetchColumn();
$nameBeforeBlock = (string) $pdo->query("SELECT name FROM users WHERE id = 'mom'")->fetchColumn();
$blockedConfig = $good;
$blockedConfig['data_dir'] = fh_site_root() . '/data';
$configPath = $root . '/api/config.php';
$blocker = '/tmp/fh-block-import.php';
file_put_contents($blocker, <<<'PHP'
<?php
require $argv[1];
$row = fh_db()->query('SELECT revision FROM documents WHERE id = 1')->fetch();
fh_save_document([
    'kids' => ['older' => ['points' => 1], 'younger' => []],
    'public' => ['todos' => []],
    'parents' => ['vault' => ['note' => 'should-not-land']],
], 'dad', (int) $row['revision'], [
    'mom' => ['name' => '不该写入', 'tagline' => '', 'avatar' => '👩🏻', 'nick' => ''],
], 'import');
PHP);
try {
    file_put_contents($configPath, "<?php\nreturn " . var_export($blockedConfig, true) . ";\n");
    @chmod($configPath, 0640);
    [$childCode, $childOut, $childErr] = run_cli([$blocker, $root . '/api/bootstrap.php']);
    check($childCode !== 0 && str_contains($childOut, '原来的数据还在'), '网站目录里的 data_dir 会取消导入');
    check(!is_dir(fh_site_root() . '/data/backups'), '取消导入时没有在网站里创建 backups');
    check(!leaked($childOut) && !leaked($childErr), '取消导入的输出不含文档');
} finally {
    file_put_contents($configPath, "<?php\nreturn " . var_export($good, true) . ";\n");
    @chmod($configPath, 0640);
    @unlink($blocker);
}
check((int) $pdo->query('SELECT revision FROM documents WHERE id = 1')->fetchColumn() === $revBeforeBlock, '被拒绝的导入没有改版本号');
check((string) $pdo->query('SELECT body FROM documents WHERE id = 1')->fetchColumn() === $bodyBeforeBlock, '被拒绝的导入没有改文档');
check((string) $pdo->query("SELECT name FROM users WHERE id = 'mom'")->fetchColumn() === $nameBeforeBlock, '被拒绝的导入没有改名字');
check(fh_assert_configured_database($pdo) === $dbName, '结束时仍然只连接测试库');

if ($failed > 0) {
    fwrite(STDERR, "失败 {$failed} 项\n");
    exit(1);
}
fwrite(STDOUT, "集成测试通过\n");
