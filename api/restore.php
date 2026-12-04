<?php
/**
 * 命令行恢复。只能恢复本程序写在私有 backups 目录里的文件。
 * 必须同时带上 --file=绝对路径 和 --yes。没有 --yes 时只打印将要操作的库和文件名，不写数据库。
 * 浏览器打开会直接拒绝。不会接受另外指定数据库的参数。
 *
 * 例：php api/restore.php --file=/home/用户名/family-hub-private/backups/familyhub-20261204-030000-000.sql --yes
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

ini_set('display_errors', '0');
ini_set('log_errors', '1');

if (!is_file(__DIR__ . '/config.php')) {
    fwrite(STDERR, "找不到 api/config.php，没有恢复。\n");
    exit(1);
}

require __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/backup_lib.php';

try {
    $opt = fh_restore_options($_SERVER['argv'] ?? []);
    $target = fh_restore_target($opt['file']);
    $pdo = fh_db();
    $dbName = fh_assert_configured_database($pdo);
    $raw = fh_read_restore_file($target['path']);
    $data = null;
    if ($target['kind'] === 'sql') {
        fh_assert_backup_sql($raw, $dbName);
    } else {
        $decoded = json_decode($raw, true);
        if (!is_array($decoded) || array_is_list($decoded)) {
            throw new RuntimeException('快照格式不对');
        }
        fh_assert_snapshot_payload($decoded, $dbName);
        $data = $decoded;
    }
    if (!$opt['yes']) {
        fwrite(STDOUT, "还没有写入。\n");
        fwrite(STDOUT, '数据库：' . $dbName . "\n");
        fwrite(STDOUT, '文件：' . basename($target['path']) . "\n");
        fwrite(STDOUT, "确认无误后，在同一条命令末尾加上 --yes 才会恢复。\n");
        fwrite(STDOUT, "恢复前会先自动再备份当前数据。此命令只会修改上面这个库。\n");
        exit(2);
    }
    $dir = fh_backup_directory();
    $lock = fh_backup_lock($dir);
    $pre = '';
    try {
        $pre = fh_run_backup($lock);
        if ($target['kind'] === 'sql') {
            fh_apply_sql_backup($pdo, $raw);
        } else {
            fh_apply_json_snapshot($pdo, $data);
        }
        fh_assert_configured_database($pdo);
    } catch (Throwable $e) {
        fh_backup_note(fh_backup_safe_detail($e));
        if ($pre !== '') {
            fwrite(STDERR, '恢复没有完成。开始前的备份还在：' . basename($pre) . "\n");
        } else {
            fwrite(STDERR, "恢复没有开始，当前数据没有改动。\n");
        }
        exit(1);
    } finally {
        if (is_resource($lock)) {
            flock($lock, LOCK_UN);
            fclose($lock);
        }
    }
    fwrite(STDOUT, '已先备份当前数据：' . basename($pre) . "\n");
    fwrite(STDOUT, '已恢复：' . basename($target['path']) . "\n");
} catch (FhBackupBusy $e) {
    fwrite(STDERR, "已有备份在进行，这次没有恢复。\n");
    exit(1);
} catch (Throwable $e) {
    if (function_exists('fh_backup_note') && function_exists('fh_backup_safe_detail')) {
        fh_backup_note(fh_backup_safe_detail($e));
    }
    fwrite(STDERR, "没有恢复。详情在私有目录的 backup.log 里。\n");
    exit(1);
}
