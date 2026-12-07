# seven11

给一家人用的小站：孩子练琴计时、思维闯关、语言打卡、攒积分换奖励，也可以玩不计积分的益智游戏；全家共用待办、决策转盘、菜谱、旅行（行李和附件）和足迹地图；爸爸妈妈各自有一份创业笔记，另外还有资讯、孩子管理和家长保险箱。

界面是静态页面，数据放在同一台服务器上的 PHP 接口和 MySQL 里。四个人看到的是同一份家庭数据。日常换日（益智时间、每日单词、每日应用题）按北京时间。

新安装只有四个角色，没有预置的待办、旅行、菜谱、足迹或创业记录。家的地图图钉默认在成都，可以再改。

## 部署到 cPanel（Apache + PHP + MySQL）

网站根目录就是本仓库的根目录：`index.html` 和 `api/` 放在一起。不要放到还需要 Node.js 或 Composer 的环境里。PHP 需要 **8.1 或更新**，并带 PDO MySQL。

### 1. 建数据库

在 cPanel → **MySQL Databases** 里新建一个库和一个用户，把用户加到这个库，权限选全部。记下下面五项，它们对应 `api/config.php` 的键：

| 键 | 填什么 |
| --- | --- |
| `db_host` | 一般是 `localhost` |
| `db_port` | 一般是 `3306` |
| `db_name` | 库名（cPanel 常常会自动加上账号前缀） |
| `db_user` | 数据库用户 |
| `db_pass` | 数据库密码 |
| `data_dir` | 上传文件目录。留空则用网站里的 `data/`（靠 `data/.htaccess` 拒绝直接打开）。更稳妥的是网站根目录**外面**的绝对路径，不要放在 `public_html` 或能被浏览器列目录的位置，例如 `/home/用户名/family-hub-private` |
| `cookie_secure` | 用 HTTPS 时保持 `true` |
| `cookie_name` | 会话 Cookie 名，默认 `fh_session` |
| `session_days` | 登录保持几天，默认 `30`（有操作会顺延） |

把 `api/config.example.php` 复制成 `api/config.php` 再填写。`config.php` 已在 `.gitignore` 里，**不要提交，也不要放进公开的压缩包说明里**。定时备份要求 `data_dir` 使用网站根目录外面的绝对路径，见下面的「服务器定时备份」。

### 2. 导入表结构

cPanel → **phpMyAdmin** → 选中刚建的库 → **导入** → 选择仓库根目录的 `schema.sql` → 执行。

只需要做这一次。以后再导入也不会清掉已经改过的 PIN 或家庭数据（用的是 `INSERT IGNORE`）。

命令行等价于：

```bash
mysql -h localhost -u 数据库用户 -p 数据库名 < schema.sql
```

### 3. 上传文件

把仓库内容上传到网站根目录（`public_html` 或域名对应的目录）。需要能写的目录：

- `data/`（如果 `data_dir` 留空），以及它下面的 `files/`
- 或者 `data_dir` 指向的那个网站外目录

目录权限给运行 PHP 的用户就够，一般是 `750`。`data/.htaccess` 会拒绝从浏览器直接打开这个目录。

如果 `data_dir` 留空，上传之后用浏览器访问 `https://你的域名/data/` 和 `https://你的域名/data/files/`，都应该是 **403**，而不是文件列表。头像和旅行附件只通过 `api/file.php` 在登录后下载。

### 4. PHP 上传限制

旅行附件单个最大 8 MB，整份家庭数据（含压缩后的照片）最大约 8 MB。所有附件加在一起大约 256 MB，同一个人 10 分钟内大约只能传 20 个文件。上传之前，这趟旅行必须已经保存在服务器上。`api/.user.ini` 已写上：

- `upload_max_filesize = 8M`
- `post_max_size = 16M`

cPanel 的 **MultiPHP INI Editor** 里如果更小，请调到不低于上面的值。改完可能要等几分钟。若保存照片时报「内容太大，服务器一次存不下」，把 MySQL 的 `max_allowed_packet` 调到至少 16M。

### 5. 第一次登录必须改 PIN

导入 `schema.sql` 之后，四个人都可以用 PIN **`000000`** 登录。登录页和设置页**不会**写出这个数字。

第一次登录之后，站点会停在改 PIN 的页面，家庭数据暂时打不开，直到换成新的 6 位 PIN。全是同一个数字、顺着数、或者两段重复的数字会被拒绝。改 PIN 之后，这个人在其他设备上的登录会退出，需要重新输入。已经改过 PIN 的旧数据库，在下一次打开网站时会补上这一列，不会把已经改过的 PIN 再标成必须修改。

请分别登录爸爸、妈妈、姐姐、妹妹，改成各自的 PIN，再把网址发给家里人。连续失败会先锁定 30 秒，之后会拉长到 2 分钟、10 分钟、30 分钟；同一 IP 短时间失败太多次也会被拦住。

### 6. 另外确认

- 用 **https://** 打开。`cookie_secure` 为 `true` 时，HTTP 下登录不会记住。
- 不要把 `.git`、`api/config.php` 或数据库导出上传到别人能下载的地方。根目录 `.htaccess` 会拦住 `schema.sql`、`README.md` 和 `.git`。
- 改过页面或脚本后，把 `sw.js` 里的 `CACHE` 版本号加 1，并一起改 `index.html` 和 `assets/data.js` 里的 `?v=`。否则手机可能还在用旧页面。Service Worker **不会**缓存 `api/` 的响应。登录页只预缓存小文件；地图和大图标在打开足迹时再缓存。`?v=` 变了才会重新下载标志，平时重复打开用已经缓存的那一张。
- GitHub Pages 不能跑 PHP。这个仓库的线上使用方式是 cPanel 上的这套接口，不是纯静态页面。

## 备份

⚙️ 设置里可以下载 JSON 备份。不能再从设置里上传或恢复这份文件；直接调用 `api/import.php` 也只会拒绝，不会改家里的数据。旅行附件的文件本体不在 JSON 里，它们留在服务器上。

孩子导出的 JSON 不含家长保险箱，也不含爸爸妈妈的创业笔记。爸爸或妈妈导出的 JSON 只带上自己那一本创业笔记。孩子不能改另一个孩子的积分、练习或存钱罐，也不能改别人的名字和头像。删除旅行附件，需要是上传的那个人，或者爸爸妈妈。

服务器另外有一套定时备份，和设置里下载的 JSON 是两回事。定时备份只给这台服务器自己留底，用来从误覆盖里恢复。

### 服务器定时备份

脚本是 `api/backup.php`。它只用 PHP 的 PDO 读取 **`api/config.php` 里配置的那一个库**，写出 `documents`、`users`、`files`、`sessions`、`login_attempts`。没有 `mysqldump` 也能跑。命令行不会接受参数，因此不能临时改去备份别的库。

备份文件在 `data_dir/backups/`。`data_dir` 若是 `/home/用户名/family-hub-private`，文件就在 `/home/用户名/family-hub-private/backups/`，和上传目录 `files/` 并列，都在网站根目录外面。文件名类似 `familyhub-20261204-030000-123.sql`，时间是北京时间。目录权限 `750`，文件权限 `640`。

`data_dir` 必须是网站根目录之外的绝对路径。留空、写成相对路径，或指到网站目录里面时，脚本会拒绝执行，不会把备份写进网站。浏览器打开 `api/backup.php`、`api/restore.php`、`api/backup_lib.php` 或 `tools/wipe_keep_avatars.php` 也会直接拒绝。

超过 14 天的备份会删掉。清理只看 `backups/` 和它下面的 `snapshots/`，并且只删除本程序生成的那些文件名，不进 `files/`，也不碰其他数据库。

备份留在服务器的私有目录里。不要发到邮箱，不要提交到 git，也不要放到网盘。SQL 里有家庭文档，保险箱是明文，另外还有 PIN 的哈希。

在 cPanel → **Cron Jobs** 里新增一条每天任务，目标是北京时间 03:00。页面顶部会显示 Cron 使用的时区：

- 时区已经是 `Asia/Shanghai`（或 CST、UTC+8）时：分钟 `0`，小时 `3`，日 `*`，月 `*`，星期 `*`。
- 时区是 UTC 时：北京时间 03:00 等于 UTC 前一天 19:00，小时填 `19`，分钟填 `0`。
- 页面若是别的时区，先把「北京时间凌晨 3 点」换算成那个时区的小时再填。

命令填 PHP 可执行文件加脚本路径，不要填网址。PHP 路径在 cPanel 上常见的是 `/usr/local/bin/php`，也可能是 MultiPHP 的路径，例如 `/opt/cpanel/ea-php81/root/usr/bin/php`。可以在 cPanel 的终端里用 `which php` 确认。下面的路径换成这台主机上的实际位置：

```bash
/usr/local/bin/php /home/用户名/网站目录/api/backup.php >> /home/用户名/family-hub-private/backups/backup.log 2>&1
```

Cron 的邮件收件人留空。输出重定向到私有目录里的 `backup.log`，这样备份内容不会出现在邮件里。这条定时任务等代码部署上去之后再在 cPanel 里保存即可。

### 保存前的快照

平时在页面里保存整份家庭数据，会在覆盖前把**当前**家庭文档和各人资料（名字、介绍、表情、昵称、头像文件编号）写到 `data_dir/backups/snapshots/`。这份快照不含 PIN 哈希。大约每小时最多一份。写失败只记到服务器错误日志，不挡住正常保存。文件名类似 `snapshot-save-20261204-092900-123-r253.json`。快照只保留 14 天。

以前从设置里导入时留下的 `snapshot-import-*.json`，只要还在私有目录里，仍可以用下面的 `restore.php` 恢复。设置里已经不能再做这种导入，直接调用 `api/import.php` 也不会写入。

头像和旅行附件的文件本体仍在 `data_dir/files/`。数据库备份和快照都不复制这些文件。在设置里换头像时，旧的头像文件可能会被删掉，快照里只留下当时的 `photo_id`。

### 从备份恢复

先让家里人暂停保存一两分钟。恢复只会修改 `api/config.php` 里的那个库。

用 SQL 备份可以回到那次备份时的文档、账号、PIN 哈希、会话和附件元数据：

```bash
php /home/用户名/网站目录/api/restore.php --file=/home/用户名/family-hub-private/backups/familyhub-20261204-030000-123.sql
```

不带 `--yes` 时，命令只打印数据库名和文件名，**不会写入**。看过数据库名确是家庭库之后，再在同一条命令末尾加上 `--yes`。写入之前会先自动再做一份当前库的备份。

用以前留下的 JSON 快照，可以只把家庭文档和资料放回去。PIN 不会改，版本号会加一，避免另一台还开着的设备用旧版本号再盖上来：

```bash
php /home/用户名/网站目录/api/restore.php --file=/home/用户名/family-hub-private/backups/snapshots/snapshot-import-20261204-092900-123-r253.json --yes
```

`--file` 必须是上面那个私有目录里、由本程序生成的文件。别的路径、符号链接，或其他库的导出，都会被拒绝。

也可以用 phpMyAdmin 导入 SQL 备份，步骤如下：

1. 先在命令行跑一次 `api/backup.php`，把恢复前的现状再留一份。
2. 打开 phpMyAdmin，只选中 `api/config.php` 里的那个库。
3. 导入对应的 `familyhub-*.sql`。它会删除并重建 `users`、`sessions`、`login_attempts`、`documents`、`files`。
4. 不要把这份文件导入服务器上的其他库，也不要在 SQL 里另加 `USE`。

JSON 快照不要贴进 phpMyAdmin，用上面的 `restore.php`。附件文件如果已经从 `files/` 删掉，恢复数据库不会把文件本体找回来。

### 部署之后清空家庭数据（只留头像）

这一步在服务器上做，设置里没有清空按钮。先把去掉「上传恢复」的版本部署上去，再让家里人把页面全部关掉一两分钟，然后在命令行运行。它只动 `api/config.php` 里的那一个库，不能用参数改去别的库。浏览器打开这个脚本会直接拒绝。

先看它准备做什么。这一步不写数据库，也不删文件：

```bash
php /home/用户名/网站目录/tools/wipe_keep_avatars.php
```

确认打印出来的数据库名就是家庭库之后，再加 `--yes`。它会先锁住家庭文档、账号和文件记录，在同一时刻做一份 SQL 备份，然后才清空：

```bash
php /home/用户名/网站目录/tools/wipe_keep_avatars.php --yes
```

**留下的头像和账号**

- `users` 里每个人的 `id`（爸爸 `dad`、妈妈 `mom`、姐姐 `older`、妹妹 `younger`；没有单独的角色列，家长就是 `dad` 和 `mom`）、`pin_hash`、`name`、`avatar`（表情）、`photo_id`（当前头像文件编号）、`must_change_pin`、`fail_count`、`locked_until`。
- `files` 里 `id` 等于某个 `users.photo_id` 的那一行。照片在 `data_dir/files/` 下，路径是 `前两位/完整编号`，例如 `photo_id` 为 `ab…` 时文件是 `data_dir/files/ab/ab…`。这一行和这个文件都留着。就算这一行的 `kind` 不是 `avatar`，只要编号还挂在 `photo_id` 上，也留着。
- `sessions` 和 `login_attempts` 不动，已经登录的设备不用重新输入 PIN。`data_dir/backups/` 里的定时备份和快照也不动。

**清掉的其他数据**

- `documents` 只有一行（`id = 1`）。`body` 改成 `{}`，`revision` 加一。待办、旅行、行李、转盘、菜谱、足迹（含嵌在 JSON 里的照片）、孩子的练习、打卡、积分、口算、思维、语言、游戏记录、商店、家长创业笔记和保险箱都在这份 JSON 里，会一起没掉。下次打开页面时，客户端会补上空白列表和默认的成都地图图钉，不会把旧内容找回来。
- `users.tagline`（个人介绍）和 `users.nick`（昵称）写成空。它们不是头像。名字和表情不动。
- 其余 `files` 行会删掉，包括 `kind = trip` 的旅行附件，以及没有挂在当前 `photo_id` 上的旧头像。对应的磁盘文件只在路径正好是 `files/前两位/编号` 时删除，不扫整个目录，也不进 `backups/`。

SQL 备份不含这些文件的本体。`--yes` 之前如果还想留着旅行附件，先自行复制整个 `data_dir/files/`。清空之后再用 `restore.php` 恢复那份 SQL，可以把文档和 `files` 表的记录放回去，但已经被删掉的附件本体找不回来。头像文件因为没删，所以还在。

## 功能

孩子在宽屏上用左侧大图标；手机上收成「学习 / 玩 / 家庭」，设置和退出一直露在外面。爸爸妈妈用手机底部标签，颜色靠近标志上的绿、橙、红。姐姐仍是粉紫，妹妹仍是薄荷绿。登录前只显示「爸爸」「妈妈」「孩子」，不显示介绍、年级或兴趣。

- **练习**：倒计时、最近 7 天、节拍器、曲目和曲谱照片。
- **啦啦操**（姐姐）：比赛 / 表演、装备、训练打卡、专项次数。
- **思维**：一到六年级闯关，每天两道应用题。
- **口算**：年级、题型、题数和计时。
- **语言**：背诵清单，以及类似百词斩的每日英语。
- **积分、商店、益智**：2048 和翻牌（孩子），数独和扫雷（家长也可以玩 2048 和翻牌）。这些益智游戏不计分，每人每天一共 20 分钟，按北京时间换日。点灯机器人和数字华容道仍按原来的规则给积分。
- **待办、转盘、菜谱、旅行、足迹**：待办可以选「对谁可见」。没有这项，或选了所有人，表示现在和以后的家人都能看到；只勾选一部分，就保持这份名单，新来的家人不会自动加进去。写下这条的人始终能看到和修改自己的待办。看不到的待办，服务器不会发给这个人，也不能被改掉或删掉。旅行可以有多份，左右翻页；行程一行一条；行李按分类；附件上传到服务器。足迹用本地 Leaflet 和本地地图数据，打开足迹时才加载，中国先选省再选城市。
- **资讯**：爸爸妈妈按分类和日期看最近 30 天的公开文章。见下面的「资讯」。
- **创业**：爸爸和妈妈各一本，互不读写。
- **孩子管理、保险箱**：只有家长看得到保险箱。保险箱存在家庭数据里，服务器不会把它发给孩子的登录会话。

## 资讯

爸爸妈妈打开「资讯」，可以按分类（全部、智能体、科技、开源、商业）和日期翻最近 30 天的文章。已读和收藏还是记在家里的数据里，只存文章编号；过期文章的编号，打开这一页时会清掉。点「阅读原文」会在新标签打开原来的网页。

文章不放进家庭文档。它们在同一个数据库的 `news_items` 表里，上次抓取成功的时间在 `news_meta`。平时保存、清空家庭数据，都不会把这些文章清掉。超过 30 天（按北京时间）的会删掉。孩子打不开这个页面，直接请求 `api/news.php` 也是 403。没登录同样是 403。

订阅地址写在 `api/news_lib.php` 里，都是各家公开的 RSS。抓取时只留下标题、摘要、来源、原文链接、发表时间和分类，不下载整篇文章，也不把家里的文档、资料、保险箱或 PIN 发给这些网站。这一步不需要登录。每一路每次最多留下 40 条还在这 30 天里的。

Anthropic 的新闻页没有官方 RSS（试过的地址都是 404，页面里也没有订阅链接）。智能体这一路用 Google DeepMind 的官方博客订阅代替。`https://36kr.com/feed` 在这里拿到的是网页而不是订阅，所以用 `https://www.36kr.com/feed`。GitHub 的 `https://github.blog/feed/` 会跳到 `https://blog.github.com/feed/`，脚本里写的是跳完之后那个地址。

手动跑一次，不要加参数：

```bash
php /home/ztqsklptop/7-11.space/api/news_fetch.php
```

浏览器打开 `api/news_fetch.php` 或 `api/news_lib.php` 会直接拒绝。

每天北京时间 08:00 跑。这台 cPanel 的 Cron 时区之前看到的是 EST（UTC-5），所以分钟填 `0`、小时填 `19`。PHP 用 `/usr/local/bin/php`。网站目录是 `/home/ztqsklptop/7-11.space`。日志写在网站外面的 `data_dir`，这台机器上是 `/home/ztqsklptop/family-hub-private/news.log`。Cron 的邮件收件人留空，输出只追加到这个日志，不要把订阅内容寄出去。

```bash
0 19 * * * /usr/local/bin/php /home/ztqsklptop/7-11.space/api/news_fetch.php >> /home/ztqsklptop/family-hub-private/news.log 2>&1
```

原来每天备份的那条定时任务不要改。代码部署上去之后，再在 cPanel 里另加这一条。

第一次运行会自己建 `news_items` 和 `news_meta`（`CREATE TABLE IF NOT EXISTS`），不会动已经有的账号、家庭文档、附件或会话。新装时导入 `schema.sql` 也会带上这两张表；再导入一次不会清空它们。

某一路订阅失败时，其他路照常保存。至少成功一路之后，会记下更新时间，并删掉 30 天前的文章。全部失败时不会把更新时间改成这次，文章仍按 30 天清理，避免过期内容留下来。

自测是 `php tools/news_selftest.php` 和 `node tools/news_ui_selftest.js`。它们在 `tools/` 里，不必上传到网站。

## 文件

```
index.html                 页面
assets/                    样式、脚本、地图
sw.js                      静态文件缓存（不含 api/）
api/config.example.php    配置样例（复制成 config.php）
api/backup.php             命令行备份（浏览器打开会拒绝）
api/news.php               家长读取资讯（孩子和未登录会拒绝）
api/news_fetch.php         命令行抓取 RSS（浏览器打开会拒绝）
api/news_lib.php           资讯解析和入库（不要从浏览器打开）
api/restore.php            命令行恢复（必须带 --file 和 --yes）
api/backup_lib.php         备份和快照共用逻辑（不要从浏览器打开）
api/import.php             已关闭，任何请求都拒绝，不会覆盖家庭文档
api/*.php                  登录、数据、上传、导出
tools/wipe_keep_avatars.php  命令行清空家庭数据并保留头像（浏览器打开会拒绝，必须带 --yes）
tools/news_selftest.php    资讯自测（不必部署，浏览器打开会拒绝）
tools/news_ui_selftest.js  资讯页面自测（不必部署）
schema.sql                 建表，用 phpMyAdmin 导入
data/.htaccess             禁止直接访问上传目录
```

接口（都要带登录 Cookie，除了登录和读取登录页资料）：

| 路径 | 作用 |
| --- | --- |
| `POST api/login.php` | 校验 PIN，写下 HttpOnly、Secure、SameSite=Lax 的会话 Cookie |
| `POST api/logout.php` | 注销这一次登录 |
| `GET api/me.php` | 当前是谁。未登录时只返回「爸爸」「妈妈」「孩子」和对应表情，没有介绍、昵称或照片 |
| `GET api/state.php` | 家庭数据。`?meta=1` 只返回版本号。孩子看不到保险箱和创业笔记；爸爸和妈妈各自只拿到自己的创业笔记。每个人只能拿到自己能看到的待办 |
| `PUT api/state.php` | 整份保存。请求要带上拿到数据时的版本号（正文里的 `revision`，或 `If-Match`）。对不上就返回 409，请刷新后再存，不会后写覆盖先写 |
| `POST api/pin.php` | 用当前 PIN 换新 PIN，只存 `password_hash`。太简单的 6 位数字会被拒绝，并退出这个人的其他登录 |
| `POST api/profile.php` | 改自己的名字、介绍、表情或头像 |
| `POST api/upload.php` | 上传一趟已经存在的旅行的附件 |
| `GET api/file.php?id=` | 登录后打开头像或旅行附件。`&download=1` 为下载 |
| `DELETE api/file.php?id=` | 删除自己上传的附件；爸爸妈妈也可以删。头像只由本人或家长删除 |
| `GET api/news.php` | 最近 30 天的资讯。只有爸爸妈妈。孩子和未登录都是 403。不含家庭文档和 PIN |
| `GET api/export.php` | 设置里下载 JSON 备份 |
| `api/import.php` | 已关闭。任何请求都返回 403，不读、不写家庭文档 |

表：`users`（角色和 PIN 哈希）、`sessions`、`login_attempts`、`documents`（一份带版本号的 JSON）、`files`（头像和附件的元数据，文件在 `data_dir`）、`news_items` 和 `news_meta`（家长资讯，不在家庭文档里）。

## 地图（可选）

地图在本地用 Leaflet 绘制，不下载底图。重新生成轮廓见 `tools/build_geo.py`。Leaflet 1.9.4 在 `assets/leaflet/`，许可证 BSD-2-Clause。
