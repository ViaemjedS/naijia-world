# 奶家世界 · 项目长期记忆

> 新会话按顺序读：`AGENTS.md`（项目地图/命令/坑）→ 本文件 → `.workbuddy/memory/` 最近几天的日志 → 需要时 `git log --oneline -15`。

## 当前状态（截至 2026-12-30）
- 已从零依赖版本重构为 **Express 5 + TS 后端 / Vue 3 + Vite + TS 前端 / MySQL 8 + Prisma**（`server/`、`web/` workspaces）；根目录旧实现保留不再维护。
- 界面：首页 `/`、趣物 `/fun`、聊天 `/chat`、我的 `/me` 四个 Tab 页 + 登录 `/login`、注册 `/register` + 管理后台 `/admin` 统一**简洁白色主题**；手机底部四栏导航，≥900px 变左侧 218px 侧栏；奶家争霸入口在「趣物」，游戏页 `/game` 保留中世纪风格与 `<KeepAlive>`，序章 CG 点击「观看序章」后才加载。
- 聊天：私聊「对方正在输入...」、群聊「名称正在输入...」（多人超宽压缩为「名称，名称等正在输入...」），私聊已读/未读回执，群聊不显示已读；SSE `/api/social/events` 驱动未读与会话更新。**2026-12-31 体验优化（已上线）**：乐观发送（点击/回车立即上屏 `pending` 气泡并清空输入框，确认后按 `localId` 原地替换，失败标红可点击重发；聊天与奶歌房间聊天都支持）；服务端 `sendDirect/sendGroup` 返回 `{ok,message}` 并 `emitMessage` 定向推给会话参与者，`notifyUsers` 定向结构更新，`POST /api/social/read` + `read` 事件，`/api/social/messages` 只取最后 300 条；全站在线状态（在线 = 至少一条社交 SSE 连接，`App.vue` 非登录/后台页都连着，`presence` 只推给好友+同群，`getSnapshot` 带 `online`，`AppAvatar :online` 画右下角小绿点，显示在聊天头部/会话列表/群成员/联系人卡片/首页最近消息）；快照缓存 `sessionStorage` + 会话消息页内缓存，已读上报 160ms 节流 + `flushRead`（keepalive）在切会话/卸载/`pagehide`/隐藏时补发；`app.ts` 全局 gzip（阈值 1024，跳过 `/events` 与 `/api/songs/stream/`）；`web/src/lib/prefetch.ts` 分包预取（登录后空闲预取四个 Tab、趣物页预取奶歌/游戏/`legacy/game.js`、全局链接意图预取）。实测：上屏 18–25ms、连发 5 条 85ms、慢网 400ms 仍 24ms 上屏、切聊天 38ms / 奶歌 80ms / 游戏首页 156ms。
- 用户体系：`User.username`（账号，唯一，仅用于登录、不可修改）+ `User.nickname`（昵称，全站展示，注册可填、`POST /api/social/profile` 可改，1–16 字，空值回退账号）+ `User.isGuest`（访客标记）。好友/群聊/消息/正在输入/群主名/管理后台全部展示昵称。
- 访客进入：登录页「以访客身份进入」→ `POST /api/auth/guest`（`guestService.ts`）创建 `guest_`+6 位临时账号、昵称「访客NNNN」、随机口令占位；不能上传/更换头像（接口 403 + 「我的」页隐藏入口），不能密码登录，不占正式名册名额；退出即删，闲置 24 小时自动清理（启动时 + 每 30 分钟），同时在线上限 80。管理后台 `/admin` 有「允许访客进入」开关（`AppSetting` 表 key `guest_entry_enabled`，`settingsService.ts` 缓存 + `GET /api/auth/config` 给登录页）：关闭后登录页隐藏入口、`POST /api/auth/guest` 403、`resolveSessionUser` 把访客视为未登录（全部接口/SSE 401）并清理所有访客账号。
- 管理后台 `/admin`（独立会话，不在导航）：概览（不含访客）、用户搜索/停用/恢复/重置口令/删除、「快速创建账户」（昵称/账号/口令可选，留空自动生成，创建后展示一次性账号+口令）、访客标记徽章、邀请口令批量生成/收回/清理、改密码；防爆破按 IP 与全局锁定；登录页有剩余次数、`mm:ss` 倒计时、显示密码、失败诊断（长度/空白/字符码）。
- 奶家争霸（2026-12-30 晚）：游戏页移除「会客厅」入口与右下角悬浮账号栏（`AuthBar.vue` 已删）；房间准备阶段新增「备战闲谈」聊天面板（手机/桌面自适应），准备阶段聊天带入对局；房间数据内存为准 + 写库防抖，聊天只存内存并走 SSE `chat` 增量事件；对局结束立即删库、广播 `closed`，内存留 3 分钟供看结算；全员离开/房主结束/闲置过期即销毁内存、SSE 与库记录；对局中退出视为退出争夺避免卡局；底栏「结束回合/锁定部署」与部署区「跳过回合/锁定部署」点击后先弹确认框（`confirm-submit`：无部署为“结束回合？”，有部署为“锁定部署？”并提示消耗/作废行动点），确认后才提交，取消保留草稿。
- 奶歌（2026-12-30 深夜，收录在趣物 `/fun` → `/song`）：多人在线听歌房。建房间 / 5 位邀请码 / 互关好友邀请（实时 SSE、10 分钟 TTL）；内存房间（≤80 间、20 人）在 `songService.ts`，用户级 SSE `/api/songs/events`；播放按服务器时钟对齐（`/api/songs/ping` 估时偏 + rAF 进度 + `<audio>` 漂移 >0.32s 重定位），浏览器拦截自动播放时显示「待开启声音 / 点击开启声音」；切歌为在线人数半数投票（可撤票，离线票剔除）；聊天 / 点歌 / 队列 / 滚动歌词；曲库 = 网易云公开接口（服务端代理搜索、LRC 歌词、`/api/songs/stream/:id` 透传 Range，不落盘，VIP/版权受限不可播）+ 6 首脚本合成原创伴奏（`npm run songs:build`，生成 `web/public/assets/music/naige/*.mp3` 与 `server/src/data/songCatalog.ts`）。手机端优先：底部 Dock + 底部抽屉（聊天/点歌/队列）、输入框 ≥16px 防 iOS 放大、触控目标加大、短屏与横屏适配；桌面 ≥960px 右侧常驻侧栏。验证：`typecheck`、`npm test`（17 项）、`npm run build` 通过；本地 4188 三用户桌面 e2e + 移动端专项（390×844 / 360×640 / 320×568 / 横屏 844×390，含自动播放拦截解锁路径）全部通过、控制台无报错、三端网易云流 206，测试访客/房间已清理。 2026-12-31 声音修复（已上线，随 bc66d16 部署）：用户到雅加达链路实测仅 10–25KB/s，旧逻辑每秒强跳丢弃缓冲 + 内置 96kbps + 网易云封面 6MB + 走境外代理，导致进度在走却没声音且误显示「已同步」。已改：网易云浏览器直连外链优先、代理兜底；内置曲 48kbps 单声道（≈6KB/s）；封面 `?param=300y300`；缓冲中不跳转、中途进房/重播/解锁先对齐房间进度、`playing` 才显示「已同步」、缓冲显示「缓冲中」；删下一首预加载。验证：10/12/15KB/s 限速下出声，15KB/s 中途进房 5s 内出声且与房主差 0.2s；e2e 51 项、移动 32 项、回退、midjoin 全过。
- 本地：Express 4173 + Vite 5173；MySQL `127.0.0.1:3306/naijia_world`；`server/.env` 在本机（gitignore，勿提交）。近期 schema 变更：`User.nickname`、`User.isGuest`、`AppSetting` 表（都已 `db:push`，别的环境升级也要跑一次）。
- 线上服务器（2026-12-30 晚已部署成功）：阿里云轻量 印度尼西亚（雅加达）Ubuntu 24.04，实例 `782cab565a654b5589ec98ce470ef8e5`（名称 Ubuntu-toap），公网 `147.139.195.64`、私有 `172.19.0.52`，到期 2027-01-30；本机 SSH 公钥 `~/.ssh/id_rsa` 已绑定该实例，可免密 root 登录。部署用 `scripts/deploy-server.sh`（Node22/MySQL8/Nginx、建库、随机 `.env`、systemd `naijia-world`、Nginx 反代含 SSE、<2G 自动 2G swap）；代码在 `/opt/naijia-world`，运行用户 `naijia`，监听 `127.0.0.1:4173`，对外 80。访问 `http://147.139.195.64/`（已验证 `/api/health`、`/`、`/login`、`/register`、`/admin` 200，访客创建→退出即删正常）。管理员账号现为 `admin`（用户自设口令，口令不入文档/日志），初始默认 `mrsk` 已删除；改密可 SSH 终端 `cd /opt/naijia-world && npm run admin -- reset-password`。域名 `milkhome.site` 尚未解析到此 IP；解析后跑 `DOMAIN=milkhome.site EMAIL=... bash /opt/naijia-world/scripts/deploy-server.sh` 可自动 HTTPS。更新代码重跑同一脚本即可。
- 部署（2026-12-30 晚）：根目录 `Dockerfile` 已改为新栈（`npm ci` + 构建 + `server/docker-entrypoint.sh` 启动前 `prisma db push`），`.dockerignore` 排除旧零依赖文件与 `.env`/存储/构建产物，`render.yaml` 同步更新，`DEPLOYMENT.md` 重写。Back4App Containers 部署必须额外提供公网 MySQL（`DATABASE_URL`）与 ≥32 位 `SESSION_SECRET`，面板 Port 手动填 `4173`；之前部署失败是因为根 Dockerfile 还是旧版（`USER node` 写不了 `/app/data` 且缺少数据库）。
- 奶歌多平台曲源（2026-12-31 晚，已推送并部署线上 `a736a4c`）：`server/src/services/musicService.ts` 聚合 网易云 / QQ音乐 / 酷狗 / 酷我 四平台并行搜索（250–400ms，4 源去重合并、可播优先、结果缓存 5 分钟），id 前缀 `ne_/qq_/kg_/kw_`；播放 `GET /api/songs/audio/:songId?exclude=` 返回浏览器直连地址（网易云外链、QQ `aqqmusic.tc.qq.com` m4a、酷狗 `sharefs.kugou.com` mp3、酷我 `kw-*.kuwo.cn` mp3），失败逐源排除换 altIds/动态补搜候选，仍失败回退 `/api/songs/stream/:id` 服务端代理（Range 透传、不落盘）；歌词按源取 + 跨源兜底（`baseTitleKey` 去副标题匹配）。前端点歌面板改为「全网点歌」+ 源徽标/源标签（`.ng-src-chip` / `.ng-src-tag`）。验证：`.runtime/ng-multi.mjs`（四平台直连播放 + 拦截 QQ CDN 回退 + 320 宽）、`ng-e2e.mjs`、`ng-mobile.mjs`、`ng-multi-api.mjs` 全过。线上验证：`/api/health` 正常、`SongPage-OtYcdinP.js` 含「全网点歌」、`/api/songs/audio/*` 未登录 401、单进程 pid 91039 监听 4173。
- 奶歌改回网易云音乐开放平台官方单源（2026-12-31 晚，本地已提交、**未 push、未部署**）：移除 QQ/酷狗/酷我/网页非官方接口与 `neteaseService.ts`；新增 `server/src/services/neteaseOpenService.ts`（`POST https://openncm.music.163.com`，RSA-SHA256 签名、匿名令牌 + 扫码登录用户令牌存 `server/storage/netease-auth.json`、错误码 1402/1405/1406-1408/300/301 中文提示）与 `server/src/cli/netease.ts`（`npm run netease -- login|status|refresh|logout`，`qrcode-terminal`）；重写 `musicService.ts`（`ne_<hex>` 单源、`parseLrc` + 翻译行 `tr`、`playUrl` 缓存到 `expireTime-60s` 并发去重、VIP/版权 409、配置问题 503）；`songService.ts` / `routes/songs.ts` 适配（删 `POST /summaries`，新增 `GET /api/songs/account`）；`SongPage.vue` 去 JSONP/多源合并/换源，点歌面板改「网易云点歌」，**歌词与音频同步**：`tick()` 在音频稳定播放且与房间时钟差 ≤3s 时以 `audio.currentTime` 驱动 `positionMs`（50ms 量化减重绘），否则用房间时钟，`activeLyricIndex` 仍 `positionMs+60ms` 二分；模板加翻译行 `.ng-lyric-tr`。用户已提供 AppID/AppSecret/PrivateKey，已写入本机 `server/.env`（不入库；私钥先发成公钥、后补对）。实测：演示 AppID（`.runtime/ncm-dummy-key.txt`）+ 环境变量覆盖下 `ng-open-api.mjs` 全过（搜索 491ms、直连 Range 206 119ms、缓存 2ms、代理 206、VIP 409、内置可播），`ng-open-e2e.mjs` 全过（25 次采样高亮行与音频最大偏差 0 行、切歌重同步、390/360/320/横屏无溢出且歌词可见、控制台无错）；用户 AppID 目前因**控制台接口未授权**返回 300，需用户去开放平台申请「搜索歌曲/获取播放地址/获取歌词/用户信息」权限后才可线上使用。
- 验收：`npm run typecheck`、`npm run build`、`npm test`（17 项）、`scripts/e2e.mjs`（60+ 断言、双视口）均通过。

- 奶歌修复原唱/VIP/慢（2026-12-31 晚，本地已提交待部署）：线上印尼服务器被 QQ 限流/地域限制（搜索 `req.code=2001`、`CgiGetVkey` 全 `result=104003`），QQ 曲源改由**浏览器端 JSONP** 搜索（`num_per_page:20`，24h 内有效）并回传 `POST /api/songs/summaries` 登记，播放时浏览器 JSONP `CgiGetVkey` 直接取 QQ CDN 直链（失败/被 exclude 再走 `/api/songs/audio`）；服务端单源超时 2.8s + 3 分钟源级缓存、QQ 兜底 smartbox、酷狗兜底 mobiles、酷我 paytype 0/2 可播且剔除 `588957081.mp3` 试听片段；去重与动态补搜按「歌名+首位歌手+时长 ±15s」分簇（防剪辑版冒充原曲），可播权重 0.8 保持原唱靠前；VIP 曲目带 VIP 小标但可点歌（服务端校验+补搜可出免费完整原唱，实测周杰伦《晴天》4:29 可播）；前端搜索服务端+QQ JSONP 渐进合并（首屏 QQ 约 0.3–0.9s）。验证脚本：`.runtime/ng-qq-jsonp.mjs`（新增）、`ng-multi/ng-mobile/ng-e2e` 全过。待用户通知再 push + `deploy-server.sh`。

## 用户与协作偏好
- 用中文、直接给结论与操作步骤；改动后说明验证结果，不夸大、不藏问题。
- 喜欢简洁白色风格，**网站主要面向手机端（用户 2026-12-30 深夜特别强调：手机端一定要做好）**：新功能/页面必须在 390×844、360×640、320×568 与手机横屏下过一遍（触控目标、无横向溢出、输入框 ≥16px、抽屉/弹层不遮挡、键盘与安全区），再适配桌面；游戏页保持原中世纪风格。
- 反感“临时口令/占位密码”干扰：管理员密码只用用户本人在终端设定的那一串。
- 希望每个新会话都能接上之前的工作（靠本文件 + 日志 + git 历史）；收尾要提交 git。

## 常用任务入口
- 起服务：`npm run dev`（同时 4173+5173，浏览器开 http://localhost:5173）；只重启后端 `npm run dev -w server`。
- 生成邀请口令：`npm run invite -- new --note 朋友A --days 30`（明文只显示一次）；`revoke <id>`、`prune`。
- 管理员忘记密码：请用户自己终端运行 `npm run admin -- reset-password`（不要经手密码）。
- 改表结构：`npm run db:push`（线上/别的机器升级也要先跑一次）。
- 聊天问题看 `server/src/services/socialService.ts` 与 `web/src/stores/chat.ts`；管理登录问题看 `server/src/lib/adminGuard.ts` 与 `server/src/routes/admin.ts`。
- 奶歌问题看 `server/src/services/songService.ts`、`musicService.ts`、`neteaseOpenService.ts`（网易云开放平台）、`web/src/pages/SongPage.vue`、`web/src/styles/song.css`；改内置曲目后 `npm run songs:build`（会重写 catalog 与 MP3）；回归跑 `.runtime/ng-open-api.mjs`（接口级）与 `.runtime/ng-open-e2e.mjs`（浏览器 + 移动端）。
- 验收后清数据：删测试 `User`（级联群/好友/消息）、删测试 `GameRoom`、`invite revoke` 未用口令 + `invite prune`。

## 已知遗留 / 下一步
- 腾讯云 `43.139.191.225` 上仍是旧零依赖版本（systemd `naijia-world`，`127.0.0.1:4173`）；迁到新栈需在服务器装 MySQL 8 / Node 22、`npm install`、`db:push`、`npm run build`、改 systemd 启动为 `npm start`。
- 域名 `milkhome.site` 备案中，80/443 未开；之后用 Caddy 反代 `127.0.0.1:4173` 并配 HTTPS。
- 正在输入状态、在线用户集合（社交 SSE）、管理登录限速、奶歌房间/歌曲缓存存在进程内存，多实例部署前要换共享存储；奶歌在线曲库已改为网易云音乐开放平台官方 OpenAPI 单源（2026-12-31 晚，本地已提交待部署）：凭证 `NETEASE_APP_ID / NETEASE_APP_SECRET / NETEASE_PRIVATE_KEY` 只放 `server/.env`（本机已填好；线上需手动追加），且开放平台应用必须申请接口权限（用户当前 AppID 的搜索/播放地址返回 `300 应用未授权当前接口`，歌词/用户信息返回 `301 用户未授权当前接口`），权限批下来前线上点歌只能靠内置精选；官方曲库不含未授权原唱（如周杰伦），VIP 曲目需 `npm run netease -- login` 扫码登录黑胶会员账号才可能播放。
- 2026-12-31 下午已推送并部署线上 `bc66d16`（含 `816c753` 奶歌声音修复 + 聊天乐观发送/定向推送/预取/在线小绿点）；部署方式：`git push origin main` → SSH `root@147.139.195.64` `cd /opt/naijia-world && git fetch origin main && git reset --hard origin/main && bash scripts/deploy-server.sh`。验证：`/api/health` 正常、新产物 `index-Vt_20E00.js`/`ChatPage-EAXk9Thk.js` 上线且 gzip、`POST /api/social/read` 401（路由存在）、systemd 单进程监听 4173。GitHub 访问正常。
- 根目录旧版 `server.mjs / src / public` 仍保留可运行但不再开发。

## 固定规则
- **口令绝不经我手**：工具链会把疑似口令字面量替换成占位串，写入/校验的都不是用户真实口令。不生成、不重置、不核对用户/管理员密码，不展示任何明文；管理员重置由用户终端执行 `npm run admin -- reset-password`。
- 管理员账号：源码首次初始化默认 `mrsk`（README 有记），线上已于 2026-12-30 改为 `admin`（用户自设口令，不入文档/日志）。
- 视觉一律简洁白色主题（`web/src/styles/app.css` 的 `app-body` 体系），除非用户明确要求；桌面断点 900px。
- 测试产生的账号/群/房间/未用邀请口令要清干净，不留脏数据。
- 每次实质改动收尾：更新 README 相关章节 → 追加当天 `.workbuddy/memory/YYYY-MM-DD.md` → `npm run typecheck && npm test` → `git` 提交（格式见 AGENTS.md）；推送远端先征得同意。
