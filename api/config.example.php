<?php
/**
 * 复制本文件为 api/config.php，再填上 cPanel 里的数据库账号。
 * config.php 已在 .gitignore 里。不要提交密码，也不要提交真实的家庭数据。
 *
 * 键：
 *   db_host, db_port, db_name, db_user, db_pass
 *   data_dir       上传文件的绝对路径，生产环境请放在网站根目录外面
 *   cookie_secure  使用 HTTPS 时为 true
 *   cookie_name    会话 Cookie 名
 *   session_days   登录保持几天（有操作会顺延）
 *
 * 不需要为备份再增加密码或密钥。
 * data_dir 指向网站外的目录时，命令行备份写到 data_dir/backups/，
 * 覆盖前的快照写到 data_dir/backups/snapshots/。网页上的导入已关闭。
 * 这些文件留在服务器上，不要发邮件，也不要放进 git。
 * 资讯抓取的日志写在 data_dir/news.log。文章在数据库的 news_items 表，不在家庭文档里。
 */
return [
    'db_host' => 'localhost',
    'db_port' => 3306,
    'db_name' => '',
    'db_user' => '',
    'db_pass' => '',
    // 留空时，上传文件放在网站里的 data/（由 data/.htaccess 拒绝直接打开）。
    // 服务器备份和覆盖前快照要求这里是网站根目录之外的绝对路径，
    // 例如 /home/用户名/family-hub-private 。其下 files/ 放附件，backups/ 放备份。
    'data_dir' => '',
    'cookie_secure' => true,
    'cookie_name' => 'fh_session',
    'session_days' => 30,
];
