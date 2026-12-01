# 家庭数字小屋 · Family Hub Pro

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
| `data_dir` | 上传文件目录。留空则用网站里的 `data/`。更稳妥的是网站外面的绝对路径，例如 `/home/用户名/family-hub-private` |
| `cookie_secure` | 用 HTTPS 时保持 `true` |
| `cookie_name` | 会话 Cookie 名，默认 `fh_session` |
| `session_days` | 登录保持几天，默认 `30`（有操作会顺延） |

把 `api/config.example.php` 复制成 `api/config.php` 再填写。`config.php` 已在 `.gitignore` 里，**不要提交，也不要放进公开的压缩包说明里**。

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

旅行附件单个最大 8 MB，整份家庭数据（含压缩后的照片）最大约 8 MB。`api/.user.ini` 已写上：

- `upload_max_filesize = 8M`
- `post_max_size = 16M`

cPanel 的 **MultiPHP INI Editor** 里如果更小，请调到不低于上面的值。改完可能要等几分钟。若保存照片时报「内容太大，服务器一次存不下」，把 MySQL 的 `max_allowed_packet` 调到至少 16M。

### 5. 第一次登录后立刻改 PIN

导入 `schema.sql` 之后，四个人都可以用 PIN **`000000`** 登录。登录页和设置页**不会**写出这个数字。

请在站点能打开之后，马上分别登录爸爸、妈妈、姐姐、妹妹，到 ⚙️ **设置**里改成各自的 6 位 PIN，再把网址发给家里人。改 PIN 要先输入现在的 PIN。连续失败会先锁定 30 秒，之后会拉长到 2 分钟、10 分钟、30 分钟；同一 IP 短时间失败太多次也会被拦住。

### 6. 另外确认

- 用 **https://** 打开。`cookie_secure` 为 `true` 时，HTTP 下登录不会记住。
- 不要把 `.git`、`api/config.php` 或数据库导出上传到别人能下载的地方。根目录 `.htaccess` 会拦住 `schema.sql`、`README.md` 和 `.git`。
- 改过页面或脚本后，把 `sw.js` 里的 `CACHE` 版本号加 1，否则手机可能还在用旧页面。Service Worker **不会**缓存 `api/` 的响应。
- GitHub Pages 不能跑 PHP。这个仓库的线上使用方式是 cPanel 上的这套接口，不是纯静态页面。

## 备份

⚙️ 设置里可以导出 / 导入 JSON。导入会覆盖服务器上的家庭数据，并经过服务器校验。旅行附件的文件本体不在 JSON 里，它们留在服务器上。孩子登录时导出的备份不含家长保险箱；孩子导入也不会改掉保险箱里已有的内容。

如果这台浏览器里还留着旧版 `localStorage` 数据，设置里会出现「把这台浏览器里以前的数据上传到服务器」。那一次上传成功后会删掉浏览器里的旧副本。旧的旅行附件当时只存在那台浏览器的 IndexedDB 里，不会跟着上传。

## 功能

孩子用左侧大图标（iPad），爸爸妈妈用手机底部标签。姐姐是粉紫主题，妹妹是薄荷绿主题。

- **练习**：倒计时、最近 7 天、节拍器、曲目和曲谱照片。
- **啦啦操**（姐姐）：比赛 / 表演、装备、训练打卡、专项次数。
- **思维**：一到六年级闯关，每天两道应用题。
- **口算**：年级、题型、题数和计时。
- **语言**：背诵清单，以及类似百词斩的每日英语。
- **积分、商店、益智**：2048 和翻牌（孩子），数独和扫雷（家长也可以玩 2048 和翻牌）。这些益智游戏不计分，每人每天一共 20 分钟，按北京时间换日。点灯机器人和数字华容道仍按原来的规则给积分。
- **待办、转盘、菜谱、旅行、足迹**：旅行可以有多份，左右翻页；行程一行一条；行李按分类；附件上传到服务器。足迹用本地 Leaflet 和本地地图数据，中国先选省再选城市。
- **资讯**：列表默认是空的。要放固定文章时，改 `assets/data.js` 里的 `DAILY_NEWS`。
- **创业**：爸爸和妈妈各一本，互不读写。
- **孩子管理、保险箱**：只有家长看得到保险箱。保险箱存在家庭数据里，服务器不会把它发给孩子的登录会话。

## 文件

```
index.html                 页面
assets/                    样式、脚本、地图
sw.js                      静态文件缓存（不含 api/）
api/config.example.php    配置样例（复制成 config.php）
api/*.php                  登录、数据、上传、备份
schema.sql                 建表，用 phpMyAdmin 导入
data/.htaccess             禁止直接访问上传目录
```

接口（都要带登录 Cookie，除了登录和读取登录页资料）：

| 路径 | 作用 |
| --- | --- |
| `POST api/login.php` | 校验 PIN，写下 HttpOnly、Secure、SameSite=Lax 的会话 Cookie |
| `POST api/logout.php` | 注销这一次登录 |
| `GET api/me.php` | 当前是谁；未登录时只返回四个角色的名字和表情 |
| `GET api/state.php` | 家庭数据。`?meta=1` 只返回版本号 |
| `PUT api/state.php` | 整份保存。同一行加锁后替换，后写的覆盖先写的，不会写坏半份 JSON |
| `POST api/pin.php` | 用当前 PIN 换新 PIN，只存 `password_hash` |
| `POST api/profile.php` | 改自己的名字、介绍、表情或头像 |
| `POST api/upload.php` | 上传一趟旅行的附件 |
| `GET api/file.php?id=` | 登录后打开头像或附件。`&download=1` 为下载 |
| `DELETE api/file.php?id=` | 删除附件 |
| `GET api/export.php` / `POST api/import.php` | 备份 |

表：`users`（角色和 PIN 哈希）、`sessions`、`login_attempts`、`documents`（一份带版本号的 JSON）、`files`（头像和附件的元数据，文件在 `data_dir`）。

## 地图（可选）

地图在本地用 Leaflet 绘制，不下载底图。重新生成轮廓见 `tools/build_geo.py`。Leaflet 1.9.4 在 `assets/leaflet/`，许可证 BSD-2-Clause。
