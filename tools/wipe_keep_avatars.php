<?php
/**
 * 命令行清空家庭内容，只留下账号和头像。
 * 浏览器打开会直接拒绝。没有 --yes 时只打印数量，不写数据库，也不删文件。
 * 不会接受另外指定数据库的参数，只动 api/config.php 里的那一个库。
 * 页面里没有入口。不要把它链到设置或任何按钮上。
 *
 * 保留：
 *   users 的 id、pin_hash、fail_count、locked_until、name、avatar、photo_id、must_change_pin
 *   当前 photo_id 对应的 files 行，以及 data_dir/files/ 里的那份头像文件
 *   sessions、login_attempts、data_dir/backups/
 * 清空：
 *   documents.body 改成 {}，revision 加一
 *   users.tagline 和 users.nick（介绍和昵称，不是头像）
 *   其他 files 行，以及这些行对应的磁盘文件（旅行附件、没挂在当前头像上的旧文件）
 *
 * 例：php tools/wipe_keep_avatars.php
 *     php tools/wipe_keep_avatars.php --yes
 */

declare(strict_types=1);

if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    header('Content-Type: text/plain; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Robots-Tag: noindex');
    echo "只能在命令行运行\n";
    exit(1);
}

/**
 * 把 photo_id 或 files.id 收成小写 32 位十六进制。CHAR 补空格和大小写都不算数。
 */
function fh_wipe_file_id($value): string
{
    if (!is_string($value) && !is_int($value)) {
        return '';
    }
    $id = strtolower(rtrim((string) $value));
    if (!preg_match('/^[a-f0-9]{32}$/', $id)) {
        return '';
    }
    return $id;
}

/**
 * 当前头像编号留着，其余文件编号删掉。
 * 没有文件行的头像编号不会被造出来；kind 不是 avatar 但编号正被 photo_id 用着，也留着。
 *
 * @param list<mixed> $photoIds
 * @param list<array<string, mixed>> $files
 * @return array{keep: list<string>, drop: list<string>}
 */
function fh_wipe_classify_files(array $photoIds, array $files): array
{
    $keepSet = [];
    foreach ($photoIds as $photoId) {
        $id = fh_wipe_file_id($photoId);
        if ($id !== '') {
            $keepSet[$id] = true;
        }
    }
    $keep = [];
    $drop = [];
    $seen = [];
    foreach ($files as $row) {
        if (!is_array($row)) {
            continue;
        }
        $id = fh_wipe_file_id($row['id'] ?? '');
        if ($id === '' || isset($seen[$id])) {
            continue;
        }
        $seen[$id] = true;
        if (isset($keepSet[$id])) {
            $keep[] = $id;
        } else {
            $drop[] = $id;
        }
    }
    return ['keep' => $keep, 'drop' => $drop];
}

final class FhWipeStop extends RuntimeException
{
}

/**
 * 本文件被直接执行时才清空。被别的脚本 require 时只提供上面的分类函数。
 */
function fh_wipe_is_main(): bool
{
    $argv0 = (string) ($_SERVER['argv'][0] ?? '');
    if ($argv0 === '') {
        return false;
    }
    $script = realpath($argv0);
    $self = realpath(__FILE__);
    return is_string($script) && is_string($self) && $script === $self;
}

if (fh_wipe_is_main()) {
    fh_wipe_main($_SERVER['argv'] ?? []);
}

function fh_wipe_main(array $argv): void
{
    $yes = false;
    foreach (array_slice($argv, 1) as $arg) {
        if ($arg === '--yes') {
            $yes = true;
            continue;
        }
        fwrite(STDERR, "只接受 --yes。不能用参数指定别的数据库或文件。\n");
        exit(1);
    }
    if (!is_file(dirname(__DIR__) . '/api/config.php')) {
        fwrite(STDERR, "找不到 api/config.php，没有清空。\n");
        exit(1);
    }

    require dirname(__DIR__) . '/api/bootstrap.php';
    require_once dirname(__DIR__) . '/api/backup_lib.php';

    try {
        $pdo = fh_db();
        $dbName = fh_assert_configured_database($pdo);
        if (!$yes) {
            $plan = fh_wipe_read_plan($pdo);
            fwrite(STDOUT, "还没有清空。\n");
            fwrite(STDOUT, '数据库：' . $dbName . "\n");
            fwrite(STDOUT, '家庭文档版本：' . $plan['revision'] . '（正文 ' . $plan['bytes'] . " 字节）\n");
            fwrite(STDOUT, '账号：' . $plan['accounts'] . " 个。名字、表情头像、照片编号和 PIN 不会改。\n");
            fwrite(STDOUT, '介绍或昵称不是空的：' . $plan['intros'] . " 个，清空时会写成空。\n");
            fwrite(STDOUT, '头像文件将保留：' . $plan['keep'] . " 个\n");
            fwrite(STDOUT, '其他文件将删除：' . $plan['drop'] . " 个\n");
            fwrite(STDOUT, "确认无误后，在同一条命令末尾加上 --yes 才会清空。\n");
            fwrite(STDOUT, "清空时会先锁住文档、账号和文件记录，再备份，然后才改数据。此命令只会修改上面这个库。\n");
            fwrite(STDOUT, "请先让家里人关掉页面一两分钟，避免旧页面把数据存回去。\n");
            exit(2);
        }
        $dir = fh_backup_directory();
        $lock = fh_backup_lock($dir);
        try {
            $result = fh_wipe_apply($pdo, $lock);
        } finally {
            if (is_resource($lock)) {
                flock($lock, LOCK_UN);
                fclose($lock);
            }
        }
        fwrite(STDOUT, '已先备份当前数据：' . basename($result['backup']) . "\n");
        fwrite(STDOUT, '已清空家庭文档，版本号：' . $result['revision'] . "\n");
        fwrite(STDOUT, '保留头像文件：' . $result['keep'] . "\n");
        fwrite(STDOUT, '已从数据库删掉其他文件：' . $result['dropped'] . "\n");
        fwrite(STDOUT, '已从磁盘删掉：' . $result['removed'] . "\n");
        if ($result['missing'] > 0) {
            fwrite(STDOUT, '有 ' . $result['missing'] . " 个文件的记录已删，磁盘上本来就没有对应文件。\n");
        }
        fwrite(STDOUT, "介绍和昵称已清空。账号、PIN 和头像没有改。\n");
        if ($result['blocked'] !== '') {
            fwrite(STDERR, $result['blocked'] . "\n");
        }
        if ($result['failed'] !== []) {
            fwrite(STDERR, '家庭文档已经清空。有 ' . count($result['failed']) . " 个附件没能从磁盘删掉，头像文件没有动。\n");
            fwrite(STDERR, '没能删掉的文件编号：' . implode(' ', $result['failed']) . "\n");
            exit(1);
        }
    } catch (FhBackupBusy $e) {
        fwrite(STDERR, "已有备份在进行，这次没有清空。\n");
        exit(1);
    } catch (FhWipeStop $e) {
        fwrite(STDERR, $e->getMessage() . "\n");
        exit(1);
    } catch (Throwable $e) {
        if (function_exists('fh_backup_note') && function_exists('fh_backup_safe_detail')) {
            fh_backup_note(fh_backup_safe_detail($e));
        }
        fwrite(STDERR, "没有清空。详情在私有目录的 backup.log 里。\n");
        exit(1);
    }
}

/**
 * @return array{revision: int, bytes: int, accounts: int, intros: int, keep: int, drop: int}
 */
function fh_wipe_read_plan(PDO $pdo): array
{
    fh_assert_configured_database($pdo);
    $doc = $pdo->query('SELECT revision, CHAR_LENGTH(body) AS bytes FROM documents WHERE id = 1')->fetch(PDO::FETCH_ASSOC);
    if (!$doc) {
        throw new FhWipeStop('数据库还没有初始化，没有清空。');
    }
    $users = $pdo->query('SELECT photo_id, tagline, nick FROM users')->fetchAll(PDO::FETCH_ASSOC);
    $files = $pdo->query('SELECT id FROM files')->fetchAll(PDO::FETCH_ASSOC);
    $photoIds = [];
    $intros = 0;
    foreach ($users as $row) {
        $photoIds[] = $row['photo_id'] ?? '';
        $tagline = trim((string) ($row['tagline'] ?? ''));
        $nick = trim((string) ($row['nick'] ?? ''));
        if ($tagline !== '' || $nick !== '') {
            $intros++;
        }
    }
    $classified = fh_wipe_classify_files($photoIds, $files);
    return [
        'revision' => (int) $doc['revision'],
        'bytes' => (int) $doc['bytes'],
        'accounts' => count($users),
        'intros' => $intros,
        'keep' => count($classified['keep']),
        'drop' => count($classified['drop']),
    ];
}

/**
 * @return array{backup: string, revision: int, keep: int, dropped: int, removed: int, missing: int, failed: list<string>, blocked: string}
 */
function fh_wipe_apply(PDO $pdo, $lock): array
{
    $applied = fh_wipe_database($pdo, $lock);
    $disk = fh_wipe_remove_blobs($applied['drop'], $applied['keepIds']);
    return [
        'backup' => $applied['backup'],
        'revision' => $applied['revision'],
        'keep' => count($applied['keepIds']),
        'dropped' => count($applied['drop']),
        'removed' => $disk['removed'],
        'missing' => $disk['missing'],
        'failed' => $disk['failed'],
        'blocked' => $disk['blocked'],
    ];
}

/**
 * 先锁住文档、账号和文件，再在同一事务里备份，然后才改数据。
 *
 * @param resource $lock
 * @return array{backup: string, revision: int, keepIds: list<string>, drop: list<string>}
 */
function fh_wipe_database(PDO $pdo, $lock): array
{
    $pdo->beginTransaction();
    try {
        fh_assert_configured_database($pdo);
        $doc = $pdo->query('SELECT revision FROM documents WHERE id = 1 FOR UPDATE')->fetch(PDO::FETCH_ASSOC);
        if (!$doc) {
            throw new FhWipeStop('数据库还没有初始化，没有清空。');
        }
        $rev = (int) $doc['revision'];
        if ($rev < 0 || $rev >= 4294967295) {
            throw new FhWipeStop('版本号不能再增加，没有清空。');
        }
        $userRows = $pdo->query(
            'SELECT id, pin_hash, fail_count, locked_until, name, avatar, photo_id, must_change_pin FROM users ORDER BY id FOR UPDATE'
        )->fetchAll(PDO::FETCH_ASSOC);
        if ($userRows === []) {
            throw new FhWipeStop('没有账号，没有清空。');
        }
        $fileRows = $pdo->query('SELECT id FROM files FOR UPDATE')->fetchAll(PDO::FETCH_ASSOC);
        $before = [];
        $photoIds = [];
        foreach ($userRows as $row) {
            $id = (string) ($row['id'] ?? '');
            if ($id === '' || isset($before[$id])) {
                throw new FhWipeStop('账号核对没通过，没有清空。');
            }
            $before[$id] = [
                'pin_hash' => (string) ($row['pin_hash'] ?? ''),
                'fail_count' => (string) ($row['fail_count'] ?? ''),
                'locked_until' => $row['locked_until'],
                'name' => (string) ($row['name'] ?? ''),
                'avatar' => (string) ($row['avatar'] ?? ''),
                'photo_id' => $row['photo_id'],
                'must_change_pin' => (string) ($row['must_change_pin'] ?? ''),
            ];
            $photoIds[] = $row['photo_id'] ?? '';
        }
        $classified = fh_wipe_classify_files($photoIds, $fileRows);
        $backup = '';
        try {
            $backup = fh_run_backup($lock);
        } catch (FhBackupBusy $e) {
            throw $e;
        } catch (Throwable $e) {
            if (function_exists('fh_backup_note') && function_exists('fh_backup_safe_detail')) {
                fh_backup_note(fh_backup_safe_detail($e));
            }
            throw new FhWipeStop('没能先做好备份，所以没有清空。详情在私有目录的 backup.log 里。');
        }
        if ($backup === '' || !is_file($backup)) {
            throw new FhWipeStop('没能先做好备份，所以没有清空。');
        }
        $updDoc = $pdo->prepare('UPDATE documents SET body = ?, revision = ?, updated_at = UTC_TIMESTAMP(), updated_by = NULL WHERE id = 1');
        $updDoc->execute(['{}', $rev + 1]);
        $pdo->exec("UPDATE users SET tagline = '', nick = '', updated_at = UTC_TIMESTAMP()");
        $del = $pdo->prepare('DELETE FROM files WHERE id = ?');
        foreach ($classified['drop'] as $id) {
            $del->execute([$id]);
        }
        fh_wipe_assert_accounts($pdo, $before);
        $bodyNow = (string) $pdo->query('SELECT body FROM documents WHERE id = 1')->fetchColumn();
        $revNow = (int) $pdo->query('SELECT revision FROM documents WHERE id = 1')->fetchColumn();
        if ($bodyNow !== '{}' || $revNow !== $rev + 1) {
            throw new FhWipeStop('文档核对没通过，没有清空。');
        }
        $left = $pdo->query('SELECT id FROM files')->fetchAll(PDO::FETCH_ASSOC);
        $leftIds = [];
        foreach ($left as $row) {
            $leftIds[] = fh_wipe_file_id($row['id'] ?? '');
        }
        sort($leftIds);
        $expectKeep = $classified['keep'];
        sort($expectKeep);
        if ($leftIds !== $expectKeep) {
            throw new FhWipeStop('文件核对没通过，没有清空。');
        }
        fh_assert_configured_database($pdo);
        $pdo->commit();
        return [
            'backup' => $backup,
            'revision' => $revNow,
            'keepIds' => $classified['keep'],
            'drop' => $classified['drop'],
        ];
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }
}

/**
 * @param array<string, array<string, mixed>> $before
 */
function fh_wipe_assert_accounts(PDO $pdo, array $before): void
{
    $rows = $pdo->query(
        'SELECT id, pin_hash, fail_count, locked_until, name, tagline, avatar, nick, photo_id, must_change_pin FROM users ORDER BY id'
    )->fetchAll(PDO::FETCH_ASSOC);
    if (count($rows) !== count($before)) {
        throw new FhWipeStop('账号行数变了，没有清空。');
    }
    foreach ($rows as $row) {
        $id = (string) ($row['id'] ?? '');
        if (!isset($before[$id])) {
            throw new FhWipeStop('账号行数变了，没有清空。');
        }
        $old = $before[$id];
        $samePhoto = fh_wipe_file_id($old['photo_id']) === fh_wipe_file_id($row['photo_id'] ?? '');
        $bothEmpty = fh_wipe_file_id($old['photo_id']) === '' && ($row['photo_id'] === null || trim((string) $row['photo_id']) === '');
        $photoChanged = !$samePhoto && !$bothEmpty;
        if ((string) ($row['pin_hash'] ?? '') !== $old['pin_hash']
            || (string) ($row['fail_count'] ?? '') !== $old['fail_count']
            || $photoChanged
            || (string) ($row['name'] ?? '') !== $old['name']
            || (string) ($row['avatar'] ?? '') !== $old['avatar']
            || (string) ($row['must_change_pin'] ?? '') !== $old['must_change_pin']
            || (string) ($row['tagline'] ?? '') !== ''
            || (string) ($row['nick'] ?? '') !== '') {
            throw new FhWipeStop('账号核对没通过，没有清空。');
        }
        $oldLock = $old['locked_until'];
        $newLock = $row['locked_until'];
        $oldLockEmpty = $oldLock === null || $oldLock === '';
        $newLockEmpty = $newLock === null || $newLock === '';
        if ($oldLockEmpty !== $newLockEmpty || (!$oldLockEmpty && (string) $oldLock !== (string) $newLock)) {
            throw new FhWipeStop('账号核对没通过，没有清空。');
        }
    }
}

/**
 * 只删除 drop 名单里、路径正好是 files/xx/<id> 的文件。不跟随指向别的文件的符号链接。
 *
 * @param list<string> $dropIds
 * @param list<string> $keepIds
 * @return array{removed: int, missing: int, failed: list<string>, blocked: string}
 */
function fh_wipe_remove_blobs(array $dropIds, array $keepIds): array
{
    $keep = array_fill_keys($keepIds, true);
    $removed = 0;
    $missing = 0;
    $failed = [];
    if ($dropIds === []) {
        return ['removed' => 0, 'missing' => 0, 'failed' => [], 'blocked' => ''];
    }
    $located = fh_wipe_files_root();
    if ($located['blocked'] !== '') {
        return ['removed' => 0, 'missing' => 0, 'failed' => array_values($dropIds), 'blocked' => $located['blocked']];
    }
    $root = $located['root'];
    foreach ($dropIds as $id) {
        if (!preg_match('/^[a-f0-9]{32}$/', $id) || isset($keep[$id])) {
            $failed[] = $id;
            continue;
        }
        if ($root === null) {
            $missing++;
            continue;
        }
        $path = $root . '/' . substr($id, 0, 2) . '/' . $id;
        if (is_link($path)) {
            if (@unlink($path)) {
                $removed++;
            } else {
                $failed[] = $id;
            }
            continue;
        }
        if (!is_file($path)) {
            $missing++;
            continue;
        }
        $real = realpath($path);
        $prefix = $root . DIRECTORY_SEPARATOR;
        if ($real === false || basename($real) !== $id || strncmp($real, $prefix, strlen($prefix)) !== 0) {
            $failed[] = $id;
            continue;
        }
        if (@unlink($real)) {
            $removed++;
        } else {
            $failed[] = $id;
        }
    }
    return ['removed' => $removed, 'missing' => $missing, 'failed' => $failed, 'blocked' => ''];
}

/**
 * @return array{root: ?string, blocked: string}
 */
function fh_wipe_files_root(): array
{
    $configured = trim((string) (fh_config()['data_dir'] ?? ''));
    $root = $configured !== '' ? $configured : dirname(__DIR__) . '/data';
    $files = rtrim(str_replace('\\', '/', $root), '/') . '/files';
    if (is_link($files)) {
        return ['root' => null, 'blocked' => '家庭文档已经清空。上传目录是符号链接，没有跟着链接去删文件，头像也没有动。'];
    }
    if (!is_dir($files)) {
        return ['root' => null, 'blocked' => ''];
    }
    $real = realpath($files);
    if ($real === false || !is_dir($real)) {
        return ['root' => null, 'blocked' => '家庭文档已经清空。上传目录打不开，没有从磁盘删附件，头像也没有动。'];
    }
    return ['root' => $real, 'blocked' => ''];
}
