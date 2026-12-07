<?php
/**
 * 命令行抓取公开 RSS，写入 api/config.php 那个库的 news_items。
 * 浏览器打开会直接拒绝。不接受参数，以免指到别的数据库或别的订阅。
 * 日志在 data_dir/news.log，不要把输出寄到邮箱。
 *
 * 例：php /home/ztqsklptop/7-11.space/api/news_fetch.php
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
set_time_limit(180);

if (!fh_news_fetch_args_ok($_SERVER['argv'] ?? [])) {
    fwrite(STDERR, "资讯抓取不接受参数，以免指到别的数据库或别的订阅。\n");
    exit(1);
}

if (!is_file(__DIR__ . '/config.php')) {
    fwrite(STDERR, "找不到 api/config.php，资讯没有更新。\n");
    exit(1);
}

require __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/news_lib.php';

try {
    $stats = fh_news_run(fh_db());
} catch (FhNewsBusy $e) {
    fwrite(STDOUT, "已有资讯更新在进行，这次跳过。\n");
    exit(0);
} catch (Throwable $e) {
    if (function_exists('fh_news_note')) {
        $known = [
            'data_dir 必须是网站根目录之外的绝对路径',
            'data_dir 不合法',
            'data_dir 在网站目录里面，拒绝写入',
            '无法创建 data_dir',
            'data_dir 不能是符号链接',
            '无法解析 data_dir',
            '找不到网站目录',
            '服务器还没有完成配置',
            '锁文件不能是符号链接',
            '无法创建锁文件',
        ];
        $msg = $e->getMessage();
        fh_news_note(in_array($msg, $known, true) ? $msg : '失败');
    }
    fwrite(STDERR, "资讯更新失败。详情在私有目录的 news.log 里。\n");
    exit(1);
}

if ($stats['ok'] < 1) {
    fwrite(STDERR, '每一路订阅都没有取到。30 天前的文章已清理 ' . $stats['pruned'] . " 条。详情在 news.log。\n");
    exit(1);
}

fwrite(STDOUT, '资讯已更新：新增 ' . $stats['inserted'] . ' 条，清理 ' . $stats['pruned'] . " 条\n");
if ($stats['failed'] > 0) {
    fwrite(STDOUT, '有 ' . $stats['failed'] . " 路订阅没取到，其余已保存。\n");
}
exit(0);

/** 在加载别的文件之前先看参数。名字不能和 news_lib 里的函数撞车。 */
function fh_news_fetch_args_ok(array $argv): bool
{
    return count($argv) <= 1;
}
