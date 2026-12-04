<?php
/**
 * 命令行备份。只导出 api/config.php 里的那一个库，写到 data_dir/backups/。
 * 浏览器打开会直接拒绝。不要把输出寄到邮箱。
 *
 * 例：php /home/用户名/网站目录/api/backup.php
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

$args = $_SERVER['argv'] ?? [];
if (count($args) > 1) {
    fwrite(STDERR, "备份不接受参数，以免指到别的数据库。\n");
    exit(1);
}

if (!is_file(__DIR__ . '/config.php')) {
    fwrite(STDERR, "找不到 api/config.php，备份没有运行。\n");
    exit(1);
}

require __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/backup_lib.php';

try {
    $path = fh_run_backup();
    fwrite(STDOUT, '已备份：' . basename($path) . "\n");
} catch (FhBackupBusy $e) {
    fwrite(STDOUT, "已有备份在进行，这次跳过。\n");
    exit(0);
} catch (Throwable $e) {
    fh_backup_note(fh_backup_safe_detail($e));
    fwrite(STDERR, "备份失败。数据库没有改动。详情在私有目录的 backup.log 里。\n");
    exit(1);
}
