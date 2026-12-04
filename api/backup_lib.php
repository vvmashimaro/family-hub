<?php
/**
 * 家庭库的备份、导入前快照和恢复。
 * 只读写 api/config.php 里配置的那一个库，备份写在 data_dir/backups（必须在网站目录外面）。
 * 不要从浏览器直接打开本文件。
 */

declare(strict_types=1);

if (isset($_SERVER['SCRIPT_FILENAME']) && @realpath((string) $_SERVER['SCRIPT_FILENAME']) === @realpath(__FILE__)) {
    if (php_sapi_name() !== 'cli') {
        http_response_code(403);
        header('Content-Type: text/plain; charset=utf-8');
        header('Cache-Control: no-store');
        header('X-Robots-Tag: noindex');
        echo "只能在命令行运行\n";
        exit(1);
    }
    fwrite(STDERR, "请运行 api/backup.php 或 api/restore.php。\n");
    exit(1);
}

/** 只备份这些表。名字写死，避免把配置库里意外多出来的表或别的库带出去。 */
const FH_BACKUP_TABLES = ['users', 'sessions', 'login_attempts', 'documents', 'files'];

/** 保留最近 14 天。 */
const FH_BACKUP_KEEP_SECONDS = 1209600;

/** 未完成的临时文件，超过 1 天就删。 */
const FH_BACKUP_PARTIAL_SECONDS = 86400;

/** 平时整份保存最多每小时留一份覆盖前快照。带资料的内部写入每次都会留。网页导入已关闭。 */
const FH_SAVE_SNAPSHOT_INTERVAL = 3600;

/** 快照和 SQL 备份最大读入体积，避免占满内存。 */
const FH_BACKUP_MAX_BYTES = 50331648;

class FhBackupBusy extends RuntimeException
{
}

function fh_backup_safe_detail(Throwable $e): string
{
    $cur = $e;
    while ($cur !== null) {
        if ($cur instanceof PDOException) {
            return '数据库错误';
        }
        $cur = $cur->getPrevious();
    }
    $msg = str_replace(["\r", "\n"], ' ', $e->getMessage());
    if (strlen($msg) > 240) {
        $msg = substr($msg, 0, 240);
    }
    return $msg;
}

function fh_backup_log_once(string $message): void
{
    static $seen = [];
    if (isset($seen[$message])) {
        return;
    }
    $seen[$message] = true;
    error_log('family-hub backup: ' . $message);
}

/** 把简短说明追加到私有目录的 backup.log。调用方不要传入文档正文。 */
function fh_backup_note(string $message): void
{
    try {
        $dir = fh_backup_directory();
    } catch (Throwable $e) {
        return;
    }
    $path = $dir . '/backup.log';
    if (is_link($path)) {
        return;
    }
    $message = str_replace(["\r", "\n"], ' ', $message);
    if (strlen($message) > 240) {
        $message = substr($message, 0, 240);
    }
    if (is_file($path)) {
        $size = filesize($path);
        if ($size !== false && $size > 1048576) {
            $tail = file_get_contents($path, false, null, $size - 65536);
            if (is_string($tail)) {
                file_put_contents($path, $tail, LOCK_EX);
                @chmod($path, 0640);
            }
        }
    }
    $line = (new DateTimeImmutable('now', new DateTimeZone('Asia/Shanghai')))->format('c') . ' ' . $message . "\n";
    $fh = fopen($path, 'ab');
    if ($fh === false) {
        return;
    }
    try {
        if (flock($fh, LOCK_EX)) {
            fwrite($fh, $line);
            fflush($fh);
            flock($fh, LOCK_UN);
        }
    } finally {
        fclose($fh);
    }
    @chmod($path, 0640);
}

function fh_backup_clip(string $value, int $chars): string
{
    if ($chars < 1) {
        return '';
    }
    if (function_exists('mb_substr')) {
        return mb_substr($value, 0, $chars);
    }
    $max = $chars * 4;
    if (strlen($value) <= $max) {
        return $value;
    }
    return substr($value, 0, $max);
}

function fh_site_root(): string
{
    $root = realpath(dirname(__DIR__));
    if ($root === false) {
        throw new RuntimeException('找不到网站目录');
    }
    return $root;
}

/** $path 是否等于 $dir，或在 $dir 里面。两边都应已是规范路径。 */
function fh_path_is_under(string $path, string $dir): bool
{
    $path = rtrim(str_replace('\\', '/', $path), '/');
    $dir = rtrim(str_replace('\\', '/', $dir), '/');
    if ($path === '' || $dir === '') {
        return false;
    }
    return $path === $dir || str_starts_with($path, $dir . '/');
}

function fh_backup_reject_web_path(string $real): void
{
    if (fh_path_is_under($real, fh_site_root())) {
        throw new RuntimeException('data_dir 在网站目录里面，拒绝写入备份');
    }
    $doc = (string) ($_SERVER['DOCUMENT_ROOT'] ?? '');
    if ($doc === '') {
        return;
    }
    $docReal = realpath($doc);
    if ($docReal !== false && fh_path_is_under($real, $docReal)) {
        throw new RuntimeException('data_dir 在网站目录里面，拒绝写入备份');
    }
}

/**
 * 配置里的 data_dir。必须是网站根目录之外的绝对路径。
 * 上传文件在它下面的 files/，备份在 backups/，两者并列。
 */
function fh_private_data_root(): string
{
    $configured = trim((string) (fh_config()['data_dir'] ?? ''));
    if ($configured === '' || $configured[0] !== '/') {
        throw new RuntimeException('data_dir 必须是网站根目录之外的绝对路径');
    }
    if (str_contains($configured, "\0") || str_contains($configured, '..')) {
        throw new RuntimeException('data_dir 不合法');
    }
    $site = fh_site_root();
    $existing = $configured;
    while ($existing !== '/' && $existing !== '' && !file_exists($existing)) {
        $next = dirname($existing);
        if ($next === $existing) {
            break;
        }
        $existing = $next;
    }
    $existingReal = realpath($existing);
    if ($existingReal === false || fh_path_is_under($existingReal, $site)) {
        throw new RuntimeException('data_dir 在网站目录里面，拒绝写入备份');
    }
    if (!is_dir($configured)) {
        if (!@mkdir($configured, 0750, true) && !is_dir($configured)) {
            throw new RuntimeException('无法创建 data_dir');
        }
    }
    if (is_link($configured)) {
        throw new RuntimeException('data_dir 不能是指向网站目录的链接');
    }
    $root = realpath($configured);
    if ($root === false) {
        throw new RuntimeException('无法解析 data_dir');
    }
    fh_backup_reject_web_path($root);
    return $root;
}

function fh_mkdir_private(string $dir): string
{
    if (is_link($dir)) {
        throw new RuntimeException('备份目录不能是符号链接');
    }
    if (!is_dir($dir) && !@mkdir($dir, 0750, true) && !is_dir($dir)) {
        throw new RuntimeException('无法创建备份目录');
    }
    if (is_link($dir)) {
        throw new RuntimeException('备份目录不能是符号链接');
    }
    @chmod($dir, 0750);
    $real = realpath($dir);
    if ($real === false) {
        throw new RuntimeException('无法解析备份目录');
    }
    fh_backup_reject_web_path($real);
    return $real;
}

function fh_backup_directory(): string
{
    $root = fh_private_data_root();
    $real = fh_mkdir_private($root . '/backups');
    if ($real !== $root . '/backups') {
        throw new RuntimeException('备份目录解析结果不一致');
    }
    return $real;
}

function fh_snapshot_directory(): string
{
    $backup = fh_backup_directory();
    $real = fh_mkdir_private($backup . '/snapshots');
    if ($real !== $backup . '/snapshots') {
        throw new RuntimeException('快照目录解析结果不一致');
    }
    return $real;
}

function fh_backup_filename_kind(string $name): string
{
    if (preg_match('/^familyhub-\d{8}-\d{6}-\d{3}(?:-\d+)?\.sql$/', $name)) {
        return 'sql';
    }
    if (preg_match('/^snapshot-(import|save|restore)-\d{8}-\d{6}-\d{3}-r\d+(?:-\d+)?\.json$/', $name)) {
        return 'json';
    }
    if (preg_match('/^(?:familyhub-\d{8}-\d{6}-\d{3}(?:-\d+)?\.sql|snapshot-(?:import|save|restore)-\d{8}-\d{6}-\d{3}-r\d+(?:-\d+)?\.json)\.partial$/', $name)) {
        return 'partial';
    }
    return '';
}

/**
 * 只删除这个目录里、由本程序生成、且超过保留期的文件。
 * 不进入子目录，不跟随符号链接，也不碰文件名对不上的文件。
 */
function fh_prune_backup_dir(string $dir, ?int $now = null): int
{
    $now = $now ?? time();
    $base = basename($dir);
    if ($base !== 'backups' && $base !== 'snapshots') {
        throw new RuntimeException('只清理备份目录');
    }
    if (is_link($dir) || !is_dir($dir)) {
        throw new RuntimeException('备份目录不可用');
    }
    $realDir = realpath($dir);
    if ($realDir === false) {
        throw new RuntimeException('备份目录不可用');
    }
    fh_backup_reject_web_path($realDir);
    $deleted = 0;
    $names = scandir($realDir);
    if ($names === false) {
        throw new RuntimeException('读不到备份目录');
    }
    foreach ($names as $name) {
        if ($name === '.' || $name === '..') {
            continue;
        }
        $kind = fh_backup_filename_kind($name);
        if ($kind === '') {
            continue;
        }
        $path = $realDir . '/' . $name;
        if (is_link($path) || !is_file($path)) {
            continue;
        }
        $real = realpath($path);
        if ($real === false || dirname($real) !== $realDir) {
            continue;
        }
        $mtime = filemtime($real);
        if ($mtime === false) {
            continue;
        }
        $limit = $kind === 'partial' ? FH_BACKUP_PARTIAL_SECONDS : FH_BACKUP_KEEP_SECONDS;
        if ($mtime > $now - $limit) {
            continue;
        }
        if (@unlink($real)) {
            $deleted++;
        }
    }
    return $deleted;
}

function fh_prune_backup_tree(): void
{
    $backup = fh_backup_directory();
    $snap = $backup . '/snapshots';
    if (is_dir($snap) && !is_link($snap)) {
        fh_prune_backup_dir($snap);
    }
    fh_prune_backup_dir($backup);
}

function fh_backup_stamp(): string
{
    $now = new DateTimeImmutable('now', new DateTimeZone('Asia/Shanghai'));
    $ms = (int) floor(((int) $now->format('u')) / 1000);
    return $now->format('Ymd-His') . '-' . sprintf('%03d', $ms);
}

function fh_unique_backup_name(string $dir, string $filename): string
{
    if (fh_backup_filename_kind($filename) === '') {
        throw new RuntimeException('备份文件名不合法');
    }
    if (!is_file($dir . '/' . $filename)) {
        return $filename;
    }
    $dot = strrpos($filename, '.');
    $stem = substr($filename, 0, $dot);
    $ext = substr($filename, $dot);
    for ($i = 2; $i <= 50; $i++) {
        $candidate = $stem . '-' . $i . $ext;
        if (fh_backup_filename_kind($candidate) === '') {
            throw new RuntimeException('备份文件名不合法');
        }
        if (!is_file($dir . '/' . $candidate)) {
            return $candidate;
        }
    }
    throw new RuntimeException('备份文件名冲突');
}

/** @param resource $fh */
function fh_fwrite_all($fh, string $data): void
{
    $len = strlen($data);
    $off = 0;
    while ($off < $len) {
        $n = fwrite($fh, substr($data, $off));
        if ($n === false || $n === 0) {
            throw new RuntimeException('写入备份中断');
        }
        $off += $n;
    }
}

function fh_open_partial(string $dir, string $filename)
{
    $partial = $dir . '/' . $filename . '.partial';
    if (is_link($partial)) {
        throw new RuntimeException('备份文件不能是符号链接');
    }
    $fh = fopen($partial, 'wb');
    if ($fh === false) {
        throw new RuntimeException('写不了备份文件');
    }
    return [$fh, $partial, $dir . '/' . $filename];
}

/** @param resource $fh */
function fh_finish_partial($fh, string $partial, string $final): void
{
    fflush($fh);
    fclose($fh);
    @chmod($partial, 0640);
    if (is_link($partial) || is_link($final)) {
        @unlink($partial);
        throw new RuntimeException('备份文件不能是符号链接');
    }
    if (!rename($partial, $final)) {
        @unlink($partial);
        throw new RuntimeException('写不了备份文件');
    }
    @chmod($final, 0640);
    $real = realpath($final);
    if ($real === false || dirname($real) !== dirname($final)) {
        @unlink($final);
        throw new RuntimeException('备份文件位置不对');
    }
}

function fh_sql_ident(string $name): string
{
    if (!preg_match('/^[A-Za-z0-9_]+$/', $name)) {
        throw new RuntimeException('表名或字段名不合法');
    }
    return '`' . $name . '`';
}

/** 把字符串收成 SQL 字面量。只转义 ASCII，UTF-8 正文原样留下。 */
function fh_sql_literal(string $value): string
{
    return "'" . strtr($value, [
        "\0" => '\\0',
        "\n" => '\\n',
        "\r" => '\\r',
        '\\' => '\\\\',
        "'" => "\\'",
        '"' => '\\"',
        "\x1a" => '\\Z',
    ]) . "'";
}

function fh_sql_value($value): string
{
    if ($value === null) {
        return 'NULL';
    }
    return fh_sql_literal((string) $value);
}

/**
 * 确认这条连接仍然停在配置的库上。
 * 不接受从命令行另指一个库，因此也不会去碰服务器上的其他库。
 */
function fh_assert_configured_database(PDO $pdo): string
{
    $name = (string) (fh_config()['db_name'] ?? '');
    if (!preg_match('/^[A-Za-z0-9_]+$/', $name)) {
        throw new RuntimeException('配置里的数据库名不合法');
    }
    $cur = $pdo->query('SELECT DATABASE()')->fetchColumn();
    if (!is_string($cur) || $cur !== $name) {
        throw new RuntimeException('当前连接的数据库和配置不一致，已停止');
    }
    return $name;
}

function fh_table_exists(PDO $pdo, string $table): bool
{
    fh_sql_ident($table);
    fh_assert_configured_database($pdo);
    foreach ($pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_NUM) as $row) {
        if ((string) ($row[0] ?? '') === $table) {
            return true;
        }
    }
    return false;
}

/** @return list<string> */
function fh_table_columns(PDO $pdo, string $table): array
{
    $cols = [];
    $stmt = $pdo->query('SHOW COLUMNS FROM ' . fh_sql_ident($table));
    foreach ($stmt->fetchAll() as $col) {
        $field = (string) ($col['Field'] ?? '');
        fh_sql_ident($field);
        $cols[] = $field;
    }
    if ($cols === []) {
        throw new RuntimeException('读不到表结构');
    }
    return $cols;
}

function fh_show_create_table(PDO $pdo, string $table): string
{
    $stmt = $pdo->query('SHOW CREATE TABLE ' . fh_sql_ident($table));
    $row = $stmt->fetch();
    if (!$row) {
        throw new RuntimeException('读不到表结构');
    }
    $create = (string) ($row['Create Table'] ?? $row['Create View'] ?? '');
    $create = str_replace("\r\n", "\n", trim($create));
    if (!preg_match('/^CREATE TABLE `' . preg_quote($table, '/') . '`\s*\(/', $create)) {
        throw new RuntimeException('表结构格式不对');
    }
    if (str_contains($create, ';')) {
        throw new RuntimeException('表结构格式不对');
    }
    return $create;
}

/**
 * 去掉引号里的内容，方便检查有没有 USE、跨库表名这类语句。
 * 引号里的家庭文档可能碰巧含有这些词，不能拿来当命令。
 */
function fh_sql_mask_literals(string $sql): string
{
    $len = strlen($sql);
    $out = '';
    $in = false;
    for ($i = 0; $i < $len; $i++) {
        $c = $sql[$i];
        if ($in) {
            if ($c === '\\') {
                $i++;
                if ($i >= $len) {
                    throw new RuntimeException('备份文件格式不对');
                }
                continue;
            }
            if ($c === "'") {
                if ($i + 1 < $len && $sql[$i + 1] === "'") {
                    $i++;
                    continue;
                }
                $in = false;
                $out .= "''";
            }
            continue;
        }
        if ($c === "'") {
            $in = true;
            continue;
        }
        $out .= $c;
    }
    if ($in) {
        throw new RuntimeException('备份文件格式不对');
    }
    return $out;
}

/** @return list<string> */
function fh_split_sql(string $sql): array
{
    $len = strlen($sql);
    $buf = '';
    $stmts = [];
    $in = false;
    for ($i = 0; $i < $len; $i++) {
        $c = $sql[$i];
        if ($in) {
            $buf .= $c;
            if ($c === '\\') {
                if ($i + 1 >= $len) {
                    throw new RuntimeException('备份文件格式不对');
                }
                $buf .= $sql[++$i];
                continue;
            }
            if ($c === "'") {
                if ($i + 1 < $len && $sql[$i + 1] === "'") {
                    $buf .= $sql[++$i];
                    continue;
                }
                $in = false;
            }
            continue;
        }
        if ($c === "'") {
            $in = true;
            $buf .= $c;
            continue;
        }
        if ($c === '-' && $i + 1 < $len && $sql[$i + 1] === '-') {
            $next = $i + 2 < $len ? $sql[$i + 2] : "\n";
            if ($next === ' ' || $next === "\t" || $next === "\n" || $next === "\r") {
                while ($i < $len && $sql[$i] !== "\n") {
                    $i++;
                }
                continue;
            }
        }
        if ($c === ';') {
            $trim = trim($buf);
            if ($trim !== '') {
                $stmts[] = $trim;
            }
            $buf = '';
            continue;
        }
        $buf .= $c;
    }
    if ($in) {
        throw new RuntimeException('备份文件格式不对');
    }
    $trim = trim($buf);
    if ($trim !== '') {
        $stmts[] = $trim;
    }
    return $stmts;
}

function fh_sql_forbidden(string $masked): bool
{
    // UPDATE / DELETE 不写在这里：建表语句里可能有 ON UPDATE。
    // 真正的语句形状只允许 SET、DROP TABLE、CREATE TABLE 和 INSERT。
    if (preg_match('/\b(USE|INTO\s+OUTFILE|INTO\s+DUMPFILE|LOAD_FILE|LOAD\s+DATA|GRANT|REVOKE|CREATE\s+DATABASE|DROP\s+DATABASE|ALTER\s+DATABASE|CREATE\s+USER|DROP\s+USER|SET\s+PASSWORD|CALL|HANDLER|SHUTDOWN|KILL|ALTER\s+TABLE|RENAME|TRUNCATE)\b/i', $masked)) {
        return true;
    }
    if (preg_match('/[A-Za-z0-9_`]`?\s*\.\s*`[A-Za-z0-9_]/', $masked)) {
        return true;
    }
    if (preg_match('/\b[A-Za-z_][A-Za-z0-9_]*\s*\.\s*[A-Za-z_`]/', $masked)) {
        return true;
    }
    return str_contains($masked, ';');
}

/**
 * 恢复前先整份检查。语句必须是本程序写出的 SET / DROP / CREATE / INSERT，
 * 表名必须在固定名单里。检查失败时不要把语句原文放进错误信息。
 */
function fh_assert_backup_sql(string $sql, string $expectedDb): void
{
    if (preg_match_all('/^-- Database: ([A-Za-z0-9_]+)$/m', $sql, $found) !== 1) {
        throw new RuntimeException('备份文件格式不对');
    }
    if ($found[1][0] !== $expectedDb) {
        throw new RuntimeException('备份文件不是当前配置的数据库，已停止');
    }
    $stmts = fh_split_sql($sql);
    if ($stmts === []) {
        throw new RuntimeException('备份文件格式不对');
    }
    $allowedSets = [
        'SET NAMES utf8mb4',
        "SET time_zone = '+00:00'",
        'SET FOREIGN_KEY_CHECKS = 0',
        'SET FOREIGN_KEY_CHECKS = 1',
        "SET SQL_MODE = 'NO_ENGINE_SUBSTITUTION'",
    ];
    $created = [];
    $dropped = [];
    foreach ($stmts as $stmt) {
        $masked = fh_sql_mask_literals($stmt);
        if (fh_sql_forbidden($masked)) {
            throw new RuntimeException('备份文件格式不对');
        }
        if (in_array($stmt, $allowedSets, true)) {
            continue;
        }
        if (preg_match('/^DROP TABLE IF EXISTS `([A-Za-z0-9_]+)`$/', $stmt, $m)) {
            if (!in_array($m[1], FH_BACKUP_TABLES, true)) {
                throw new RuntimeException('备份文件格式不对');
            }
            $dropped[] = $m[1];
            continue;
        }
        if (preg_match('/^CREATE TABLE `([A-Za-z0-9_]+)`\s*\(/s', $stmt, $m)) {
            if (!in_array($m[1], FH_BACKUP_TABLES, true)) {
                throw new RuntimeException('备份文件格式不对');
            }
            $created[] = $m[1];
            continue;
        }
        if (preg_match('/^INSERT INTO `([A-Za-z0-9_]+)` \((?:`[A-Za-z0-9_]+`, )*`[A-Za-z0-9_]+`\) VALUES \(.+\)$/s', $stmt, $m)) {
            if (!in_array($m[1], FH_BACKUP_TABLES, true)) {
                throw new RuntimeException('备份文件格式不对');
            }
            continue;
        }
        throw new RuntimeException('备份文件格式不对');
    }
    if (!in_array('users', $created, true) || !in_array('documents', $created, true)) {
        throw new RuntimeException('备份文件格式不对');
    }
    foreach ($created as $table) {
        if (!in_array($table, $dropped, true)) {
            throw new RuntimeException('备份文件格式不对');
        }
    }
}

/** @param resource $fh */
function fh_dump_table($fh, PDO $pdo, string $table): void
{
    if (!fh_table_exists($pdo, $table)) {
        if ($table === 'users' || $table === 'documents') {
            throw new RuntimeException('数据库还没有初始化');
        }
        fh_fwrite_all($fh, '-- skipped missing table ' . $table . "\n");
        return;
    }
    fh_assert_configured_database($pdo);
    $create = fh_show_create_table($pdo, $table);
    fh_fwrite_all($fh, 'DROP TABLE IF EXISTS ' . fh_sql_ident($table) . ";\n");
    fh_fwrite_all($fh, $create . ";\n");
    $cols = fh_table_columns($pdo, $table);
    $colSql = implode(', ', array_map('fh_sql_ident', $cols));
    $select = 'SELECT ' . $colSql . ' FROM ' . fh_sql_ident($table);
    $stmt = $pdo->query($select);
    while ($row = $stmt->fetch(PDO::FETCH_ASSOC)) {
        $vals = [];
        foreach ($cols as $col) {
            $vals[] = fh_sql_value($row[$col] ?? null);
        }
        fh_fwrite_all($fh, 'INSERT INTO ' . fh_sql_ident($table) . ' (' . $colSql . ') VALUES (' . implode(', ', $vals) . ");\n");
    }
    fh_fwrite_all($fh, "\n");
}

function fh_write_sql_backup(PDO $pdo): string
{
    $dbName = fh_assert_configured_database($pdo);
    $pdo->exec("SET SESSION sql_mode = 'NO_ENGINE_SUBSTITUTION'");
    fh_assert_configured_database($pdo);
    $dir = fh_backup_directory();
    $name = fh_unique_backup_name($dir, 'familyhub-' . fh_backup_stamp() . '.sql');
    [$fh, $partial, $final] = fh_open_partial($dir, $name);
    try {
        $created = (new DateTimeImmutable('now', new DateTimeZone('Asia/Shanghai')))->format('c');
        $header = "-- Family Hub backup\n"
            . "-- Created: {$created}\n"
            . "-- Database: {$dbName}\n"
            . "-- 只含配置中的这一个库。请留在网站外的私有目录，不要发邮件，不要提交到 git。\n"
            . "SET NAMES utf8mb4;\n"
            . "SET time_zone = '+00:00';\n"
            . "SET FOREIGN_KEY_CHECKS = 0;\n"
            . "SET SQL_MODE = 'NO_ENGINE_SUBSTITUTION';\n\n";
        fh_fwrite_all($fh, $header);
        foreach (FH_BACKUP_TABLES as $table) {
            fh_dump_table($fh, $pdo, $table);
        }
        fh_fwrite_all($fh, "SET FOREIGN_KEY_CHECKS = 1;\n");
        fh_finish_partial($fh, $partial, $final);
        $fh = null;
    } catch (Throwable $e) {
        if (is_resource($fh)) {
            fclose($fh);
        }
        if (is_file($partial) && !is_link($partial)) {
            @unlink($partial);
        }
        throw $e;
    }
    $sql = file_get_contents($final);
    if ($sql === false) {
        throw new RuntimeException('写完后读不到备份');
    }
    fh_assert_backup_sql($sql, $dbName);
    fh_assert_configured_database($pdo);
    return $final;
}

/** @param array<string, mixed> $document */
function fh_snapshot_profiles(PDO $pdo): array
{
    fh_assert_configured_database($pdo);
    $stmt = $pdo->query('SELECT id, name, tagline, avatar, nick, photo_id, updated_at FROM users ORDER BY id FOR UPDATE');
    $out = [];
    foreach ($stmt->fetchAll() as $row) {
        $id = (string) ($row['id'] ?? '');
        if (!preg_match('/^[A-Za-z0-9_-]{1,32}$/', $id)) {
            continue;
        }
        $photo = $row['photo_id'];
        $out[] = [
            'id' => $id,
            'name' => (string) ($row['name'] ?? ''),
            'tagline' => (string) ($row['tagline'] ?? ''),
            'avatar' => (string) ($row['avatar'] ?? ''),
            'nick' => (string) ($row['nick'] ?? ''),
            'photo_id' => is_string($photo) && $photo !== '' ? $photo : null,
            'updated_at' => (string) ($row['updated_at'] ?? ''),
        ];
    }
    foreach ($out as $row) {
        if (array_key_exists('pin', $row) || array_key_exists('pin_hash', $row)) {
            throw new RuntimeException('快照里不能带 PIN');
        }
    }
    return $out;
}

function fh_recent_save_snapshot(string $dir, int $now): bool
{
    $names = scandir($dir);
    if ($names === false) {
        return false;
    }
    foreach ($names as $name) {
        if (!preg_match('/^snapshot-save-\d{8}-\d{6}-\d{3}-r\d+(?:-\d+)?\.json$/', $name)) {
            continue;
        }
        $path = $dir . '/' . $name;
        if (is_link($path) || !is_file($path)) {
            continue;
        }
        $mtime = filemtime($path);
        if ($mtime !== false && ($now - $mtime) < FH_SAVE_SNAPSHOT_INTERVAL) {
            return true;
        }
    }
    return false;
}

/**
 * 把覆盖前的家庭文档和资料写成 JSON。
 * 导入必须成功写出，否则调用方应放弃这次写入。平时保存失败只记日志。
 *
 * @param array<string, mixed> $document
 */
function fh_snapshot_before_change(PDO $pdo, array $document, string $reason): ?string
{
    if ($reason !== 'import' && $reason !== 'save' && $reason !== 'restore') {
        throw new RuntimeException('未知的快照原因');
    }
    try {
        $dir = fh_snapshot_directory();
        if ($reason === 'save' && fh_recent_save_snapshot($dir, time())) {
            return null;
        }
        $dbName = fh_assert_configured_database($pdo);
        $profiles = fh_snapshot_profiles($pdo);
        $rev = (int) ($document['revision'] ?? 0);
        $body = (string) ($document['body'] ?? '');
        if (strlen($body) > FH_BACKUP_MAX_BYTES) {
            throw new RuntimeException('家庭文档太大，没能写入快照');
        }
        $payload = [
            'kind' => 'family-hub-snapshot',
            'reason' => $reason,
            'createdAt' => (new DateTimeImmutable('now', new DateTimeZone('Asia/Shanghai')))->format('c'),
            'database' => $dbName,
            'document' => [
                'id' => 1,
                'revision' => $rev,
                'body' => $body,
                'updated_at' => (string) ($document['updated_at'] ?? ''),
                'updated_by' => isset($document['updated_by']) && $document['updated_by'] !== null && $document['updated_by'] !== ''
                    ? (string) $document['updated_by']
                    : null,
            ],
            'profiles' => $profiles,
        ];
        $json = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR);
        $name = fh_unique_backup_name($dir, 'snapshot-' . $reason . '-' . fh_backup_stamp() . '-r' . $rev . '.json');
        [$fh, $partial, $final] = fh_open_partial($dir, $name);
        try {
            fh_fwrite_all($fh, $json);
            fh_finish_partial($fh, $partial, $final);
            $fh = null;
        } catch (Throwable $e) {
            if (is_resource($fh)) {
                fclose($fh);
            }
            if (is_file($partial) && !is_link($partial)) {
                @unlink($partial);
            }
            throw $e;
        }
        try {
            fh_prune_backup_tree();
        } catch (Throwable $e) {
            fh_backup_log_once($e->getMessage());
        }
        return $final;
    } catch (Throwable $e) {
        if ($reason === 'save') {
            fh_backup_log_once(fh_backup_safe_detail($e));
            return null;
        }
        throw $e;
    }
}

function fh_backup_lock(string $dir)
{
    $path = $dir . '/.backup.lock';
    if (is_link($path)) {
        throw new RuntimeException('备份锁不能是符号链接');
    }
    $fh = fopen($path, 'c');
    if ($fh === false || !flock($fh, LOCK_EX | LOCK_NB)) {
        if (is_resource($fh)) {
            fclose($fh);
        }
        throw new FhBackupBusy('已有备份在进行');
    }
    @chmod($path, 0640);
    return $fh;
}

function fh_run_backup($lock = null): string
{
    $dir = fh_backup_directory();
    $ownLock = false;
    if ($lock === null) {
        $lock = fh_backup_lock($dir);
        $ownLock = true;
    }
    try {
        $path = fh_write_sql_backup(fh_db());
        try {
            fh_prune_backup_tree();
        } catch (Throwable $e) {
            fh_backup_log_once($e->getMessage());
        }
        fh_assert_configured_database(fh_db());
        return $path;
    } finally {
        if ($ownLock && is_resource($lock)) {
            flock($lock, LOCK_UN);
            fclose($lock);
        }
    }
}

function fh_restore_target(string $arg): array
{
    if ($arg === '' || str_contains($arg, "\0")) {
        throw new RuntimeException('请用 --file= 指定私有目录里的一份备份');
    }
    if (!is_file($arg) || is_link($arg)) {
        throw new RuntimeException('找不到这份备份，或它是符号链接');
    }
    $real = realpath($arg);
    if ($real === false) {
        throw new RuntimeException('找不到这份备份');
    }
    $size = filesize($real);
    if ($size === false || $size < 1 || $size > FH_BACKUP_MAX_BYTES) {
        throw new RuntimeException('备份文件太大或是空的');
    }
    $backup = fh_backup_directory();
    $snap = fh_snapshot_directory();
    $base = basename($real);
    $kind = fh_backup_filename_kind($base);
    $inBackup = $kind === 'sql' && dirname($real) === $backup;
    $inSnap = $kind === 'json' && dirname($real) === $snap;
    if (!$inBackup && !$inSnap) {
        throw new RuntimeException('只能恢复本程序写在私有 backups 目录里的备份文件');
    }
    return ['path' => $real, 'kind' => $inBackup ? 'sql' : 'json'];
}

/** @param list<string> $argv */
function fh_restore_options(array $argv): array
{
    $file = '';
    $yes = false;
    foreach (array_slice($argv, 1) as $arg) {
        if ($arg === '--yes') {
            $yes = true;
            continue;
        }
        if (str_starts_with($arg, '--file=')) {
            $file = substr($arg, strlen('--file='));
            continue;
        }
        throw new RuntimeException('用法：php restore.php --file=/绝对路径/备份文件 --yes');
    }
    if ($file === '') {
        throw new RuntimeException('用法：php restore.php --file=/绝对路径/备份文件 --yes');
    }
    return ['file' => $file, 'yes' => $yes];
}

function fh_apply_sql_backup(PDO $pdo, string $sql): void
{
    $dbName = fh_assert_configured_database($pdo);
    fh_assert_backup_sql($sql, $dbName);
    $stmts = fh_split_sql($sql);
    foreach ($stmts as $stmt) {
        fh_assert_configured_database($pdo);
        $pdo->exec($stmt);
    }
    $after = fh_assert_configured_database($pdo);
    if ($after !== $dbName) {
        throw new RuntimeException('恢复之后数据库和配置不一致，请停止使用并检查');
    }
}

/**
 * @param array<string, mixed> $data
 */
function fh_assert_snapshot_payload(array $data, string $expectedDb): void
{
    $allowed = ['kind', 'reason', 'createdAt', 'database', 'document', 'profiles'];
    foreach (array_keys($data) as $key) {
        if (!in_array($key, $allowed, true)) {
            throw new RuntimeException('快照格式不对');
        }
    }
    if (($data['kind'] ?? '') !== 'family-hub-snapshot') {
        throw new RuntimeException('快照格式不对');
    }
    if (!in_array($data['reason'] ?? '', ['import', 'save', 'restore'], true)) {
        throw new RuntimeException('快照格式不对');
    }
    if (($data['database'] ?? '') !== $expectedDb) {
        throw new RuntimeException('快照不是当前配置的数据库，已停止');
    }
    $doc = $data['document'] ?? null;
    if (!is_array($doc) || array_is_list($doc)) {
        throw new RuntimeException('快照格式不对');
    }
    if ((int) ($doc['id'] ?? 0) !== 1) {
        throw new RuntimeException('快照格式不对');
    }
    $body = $doc['body'] ?? null;
    if (!is_string($body) || $body === '' || strlen($body) > FH_BACKUP_MAX_BYTES) {
        throw new RuntimeException('快照格式不对');
    }
    $decoded = json_decode($body, true);
    if (!is_array($decoded) || array_is_list($decoded)) {
        throw new RuntimeException('快照里的家庭文档格式不对');
    }
    if (!isset($data['profiles']) || !is_array($data['profiles']) || !array_is_list($data['profiles'])) {
        throw new RuntimeException('快照格式不对');
    }
    foreach ($data['profiles'] as $row) {
        if (!is_array($row) || array_is_list($row)) {
            throw new RuntimeException('快照格式不对');
        }
        if (array_key_exists('pin', $row) || array_key_exists('pin_hash', $row)) {
            throw new RuntimeException('快照格式不对');
        }
        $id = (string) ($row['id'] ?? '');
        if (!preg_match('/^[A-Za-z0-9_-]{1,32}$/', $id)) {
            throw new RuntimeException('快照格式不对');
        }
    }
}

function fh_apply_json_snapshot(PDO $pdo, array $data): void
{
    $dbName = fh_assert_configured_database($pdo);
    fh_assert_snapshot_payload($data, $dbName);
    $body = (string) $data['document']['body'];
    $pdo->beginTransaction();
    try {
        fh_assert_configured_database($pdo);
        $cur = $pdo->query('SELECT revision FROM documents WHERE id = 1 FOR UPDATE')->fetch();
        if (!$cur) {
            throw new RuntimeException('数据库还没有初始化');
        }
        $upd = $pdo->prepare('UPDATE documents SET body = ?, revision = revision + 1, updated_at = UTC_TIMESTAMP(), updated_by = ? WHERE id = 1');
        $upd->execute([$body, 'restore']);
        $profile = $pdo->prepare('UPDATE users SET name = ?, tagline = ?, avatar = ?, nick = ?, photo_id = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?');
        foreach ($data['profiles'] as $row) {
            $id = (string) $row['id'];
            $name = (string) ($row['name'] ?? '');
            if ($name === '') {
                continue;
            }
            $photo = $row['photo_id'] ?? null;
            if ($photo !== null && !preg_match('/^[a-f0-9]{32}$/', (string) $photo)) {
                $photo = null;
            }
            $profile->execute([
                fh_backup_clip($name, 32),
                fh_backup_clip((string) ($row['tagline'] ?? ''), 80),
                fh_backup_clip((string) ($row['avatar'] ?? ''), 64),
                fh_backup_clip((string) ($row['nick'] ?? ''), 32),
                $photo,
                $id,
            ]);
        }
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }
    fh_assert_configured_database($pdo);
    if (fh_assert_configured_database($pdo) !== $dbName) {
        throw new RuntimeException('恢复之后数据库和配置不一致，请停止使用并检查');
    }
}

function fh_read_restore_file(string $path): string
{
    $raw = file_get_contents($path);
    if ($raw === false || $raw === '') {
        throw new RuntimeException('读不到备份文件');
    }
    if (strlen($raw) > FH_BACKUP_MAX_BYTES) {
        throw new RuntimeException('备份文件太大');
    }
    return $raw;
}
