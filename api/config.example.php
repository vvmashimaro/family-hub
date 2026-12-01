<?php
/**
 * Copy this file to api/config.php and fill in the database account from cPanel.
 * config.php is gitignored. Do not commit passwords or real family data.
 *
 * Keys:
 *   db_host, db_port, db_name, db_user, db_pass
 *   data_dir       absolute directory for uploads, preferably outside the site root
 *   cookie_secure  true on HTTPS
 *   cookie_name    session cookie name
 *   session_days   how long a login lasts (extended by use)
 */
return [
    'db_host' => 'localhost',
    'db_port' => 3306,
    'db_name' => '',
    'db_user' => '',
    'db_pass' => '',
    // Empty uses the site's data/ folder, which data/.htaccess blocks from the web.
    // On cPanel, prefer something like /home/USERNAME/family-hub-private
    'data_dir' => '',
    'cookie_secure' => true,
    'cookie_name' => 'fh_session',
    'session_days' => 30,
];
