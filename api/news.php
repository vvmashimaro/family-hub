<?php
/**
 * 家长读取最近 30 天的资讯。孩子和未登录返回 403。
 * 只返回标题、摘要、来源、原文链接、时间和分类，不含家庭文档或 PIN。
 */

declare(strict_types=1);

require __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/news_lib.php';

fh_method('GET');
$user = fh_user();
$gate = fh_news_gate(is_array($user) ? $user : null, 'GET');
if ($gate['status'] !== 200) {
    fh_fail($gate['status'], $gate['error']);
}

try {
    $data = fh_news_read_for_parent(fh_db(), fh_news_now());
} catch (Throwable $e) {
    error_log('family-hub news: read failed');
    fh_fail(500, '资讯暂时取不到');
}

fh_ok([
    'updatedAt' => $data['updatedAt'],
    'items' => $data['items'],
]);
