<?php
/**
 * 设置里的「导入备份」和「把浏览器里以前的数据上传到服务器」已关闭。
 * 任何 HTTP 请求都不会读取或改写家庭文档，也不会写快照。
 * 定时备份和命令行 api/restore.php 不受影响。导出仍走 api/export.php。
 */

declare(strict_types=1);

$message = '上传恢复已关闭，不能用文件覆盖家里的数据';

if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    header('X-Robots-Tag: noindex');
    echo json_encode(['ok' => false, 'error' => $message], JSON_UNESCAPED_UNICODE);
    exit(0);
}

fwrite(STDERR, $message . "\n");
exit(1);
