# AGENTS.md · 给接手本项目的新 Agent

> 每次开始一个新会话，先按顺序读这几处，再动手：
> 1. 本文件（项目地图、命令、约定与坑）
> 2. `.workbuddy/memory/MEMORY.md`（长期约定、偏好、当前状态与遗留事项）
> 3. `.workbuddy/memory/YYYY-MM-DD.md`（最近几天的日志，倒着读到上次交接；文件名即日期）
> 4. 需要看最近改了什么时 `git log --oneline -15` 与对应提交的 `git show --stat`
>
> **每次会话收尾（实质改动必做）**：
> 1. 更新 `README.md` 对应章节；
> 2. 在当天 `.workbuddy/memory/YYYY-MM-DD.md` **追加重写**一条记录（模板见下，只追加不改旧行，若文件不存在就新建）；
> 3. 跑 `npm run typecheck && npm test`（动过前端再 `npm run build -w web`），清理测试数据与临时文件；
> 4. `git add` + 按文末格式提交，工作区保持干净；推送远端先问用户。
>
> 日志条目模板：
> ```markdown
> ## <本次主题>
> - 做了什么：改了哪些文件/行为
> - 为什么：用户需求或问题根因
> - 验证：跑了什么、结果如何（不夸大）
> - 遗留 / 下一步：还没做的、需要用户自己操作的
> ```

## 这是什么项目

「奶家世界」——一个带中世纪幻想风格的游戏厅，核心是 2–4 人在线阵营策略游戏《奶家争霸》（奶龙 / 牛门 / 鼠门 / 梨门，前三回合拓荒结盟，之后争圣所或终局计分）。除游戏外还有社交（私聊 / 群聊 / 好友）、一次性邀请口令注册、管理后台。

- **现行技术栈**（仓库根 `npm` workspaces）：
  - `server/`：Express 5 + TypeScript + Prisma 6 + MySQL 8（`tsx watch` 开发，`tsc` 构建）
  - `web/`：Vue 3.5 + Vite 6 + TypeScript + Vue Router 4 + Pinia 2
  - `scripts/`：验收与运维脚本（`e2e.mjs`、`build-fonts.mjs`、`invite.mjs` 等）
- **旧实现**：仓库根部的 `server.mjs`、`src/`、`public/`、若干 `.html` 是重构前零依赖版本，**仍在仓库中但已不参与新启动链路**，不要往里加新功能；`web/public/assets/` 里保留了它们复用过来的字体、美术与序章视频。
- 路由：`/` 首页、`/fun` 趣物、`/chat` 聊天、`/me` 我的（四个 Tab），`/game` 游戏页，`/song` 奶歌（一起听歌，收录在趣物页），`/login`、`/register`，`/admin` 管理后台（独立入口，不在导航里）。旧地址 `/social`、`/social.html`、`/game.html`、`/song.html` 等重定向到新路由。

## 目录速查

| 位置 | 内容 |
|---|---|
| `server/src/app.ts` / `index.ts` | Express 装配、静态托管 `web/dist`、错误处理 / 启动、20s 心跳与清理定时器 |
| `server/src/routes/` | `auth.ts`、`rooms.ts`、`social.ts`、`songs.ts`（奶歌：搜索 / 歌词 / 音频代理 / SSE / 房间动作）、`admin.ts` |
| `server/src/services/` | `authService` 账号（username 登录）/ 昵称（nickname 展示）与会话、`guestService` 访客进入（临时账号 `User.isGuest`）/退出清理/闲置 24 小时过期清理/关闭入口全量清理、`settingsService` 站点开关（`AppSetting` 表，`guest_entry_enabled`，内存缓存）、`inviteService` 邀请口令、`roomService` 房间与对局、`socialService` 好友/群/消息/SSE/输入中/已读、`songService` 奶歌内存房间 / 队列 / 投票 / 聊天 / SSE、`musicService` 全网曲库聚合（网易云 / QQ音乐 / 酷狗 / 酷我 搜索、直链解析、歌词跨源兜底、代理上游）、`neteaseService` 网易云基础能力（搜索 / 歌词 / 外链解析与缓存，被 `musicService` 复用）、`adminService` 管理后台 |
| `server/src/lib/` | `adminGuard` 管理员登录限速、`rateLimit`、`errors`（`HttpError` 带可选 `details`） |
| `server/src/cli/` | `invite.ts`、`admin.ts`（维护 CLI） |
| `server/src/data/songCatalog.ts` | 由 `npm run songs:build` 自动生成的奶歌内置 6 首曲目（歌词、调色板、时长、音频路径） |
| `server/prisma/schema.prisma` | 全部数据模型 |
| `web/src/pages/` | `HomePage` `FunPage` `ChatPage` `MePage` `GamePage` `SongPage`（奶歌）`LoginPage` `RegisterPage` `AdminPage` |
| `web/src/components/` | `TabBar` `AppIcon` `AppAvatar` `CgOverlay` `SongCover`（奶歌曲目封面 / 调色板占位）等通用组件 |
| `web/src/stores/` | `auth.ts`（登录态）、`chat.ts`（社交快照 + SSE） |
| `web/src/styles/` | `app.css`（白色主题设计系统与 Tab/聊天/游戏外壳）、`song.css`（奶歌入口 / 房间 / 抽屉 / 桌面侧栏）、`auth.css`、`admin.css`、`game.css`、`cg.css` 等 |
| `web/src/legacy/` | 从旧版抽出的游戏交互脚本（供 `GamePage.vue` 按需动态 import） |
| `docs/screenshots/` | README 配图与验收截图（`e2e-*.png` 由 E2E 脚本生成） |
| `.runtime/` | 临时脚本与临时输出（已 gitignore），可以放心放一次性验证脚本 |

## 常用命令（都在仓库根执行）

```powershell
npm run dev          # 同时起 Express 4173 + Vite 5173；浏览器开 http://localhost:5173
npm run typecheck    # tsc --noEmit（server）+ vue-tsc --noEmit（web）
npm run build        # web（vue-tsc + vite build）→ server（tsc）
npm start            # 生产模式（自动 NODE_ENV=production，单端口 4173 托管 web/dist）
npm test             # 规则引擎单测（node --test，17 项）
npm run db:push      # 修改 schema.prisma 后同步数据库

npm run invite -- new --count 5 --note e2e --days 1 > .runtime/invites.txt   # 生成测试邀请口令
npm run invite -- list | revoke <id/前缀> | prune
npm run admin -- list
npm run admin -- reset-password        # 交互式隐藏输入（推荐，密码由用户本人在终端输入）

$env:E2E_BASE='http://127.0.0.1:4173'; $env:E2E_TOKEN='XXXX-XXXX-XXXX-XXXX'; npm run e2e
```

- **环境与端口**：`server/.env`（已被 gitignore，键为 `DATABASE_URL / PORT / HOST / SESSION_SECRET / UPLOAD_DIR`），模板见 `server/.env.example`。本地默认 MySQL `127.0.0.1:3306/naijia_world`，后端 4173、前端 5173（Vite 代理 `/api` 到 4173）。生产模式 `SESSION_SECRET` 必须 ≥32 位。
- **E2E**：`scripts/e2e.mjs` 用 `playwright-core` + 本机 Chrome，手机 390×844 与桌面 1440×900 双上下文，跑完会重写 `docs/screenshots/e2e-*.png`。跑之前要准备未使用的邀请口令（每次注册消耗 1 枚）；跑完记得清理测试账号、房间、群与剩余口令（`npm run invite -- prune`，用户在库里删测试 `User` 时级联清理其群/好友/消息、`GameRoom` 单独删）。E2E 默认连 `E2E_BASE`；不设时看脚本里的默认值。
- 临时文件放 `.runtime/`（已 gitignore）：截图、一次性验证脚本、cookie jar 都放这里。

## 约定与易踩的坑

1. **口令绝不经过工具链（最重要）**。本环境会把工具调用参数/输出里的疑似口令替换成占位串，所以我这边写入或校验的都不是用户真实口令。因此：
   - 不要用命令/脚本生成、重置、核对用户或管理员口令；不要要求用户把密码发给我。
   - 管理员口令重置交给用户在自己终端执行 `npm run admin -- reset-password`（隐藏回显 + 两次确认）；用户登录口令由用户在 `/register`、`/admin` 页面自己输入。
   - 日志、README、提交信息里不出现任何明文口令；需要排查登录失败时用页面上的「登录诊断」（长度、空白、字符码，不含明文）。
2. **视觉主题与手机优先**：四个 Tab 页、登录/注册页、`/admin`、奶歌统一为**简洁白色主题**（浅白底 `#f5f5f2`、白色圆角卡片、主色 `#b4622d`、系统字体、胶囊按钮），设计变量与通用类集中在 `web/src/styles/app.css` 的 `body.app-body` 作用域内；手机端底部 4 栏导航，≥900px 自动变左侧 218px 侧栏。**用户明确网站主要面向手机端：任何新页面/改动先在 390×844、360×640、320×568 与手机横屏下验过（无横向溢出、触控目标 ≥36–44px、输入框字号 ≥16px 防 iOS 聚焦放大、抽屉关闭不可误触），再适配桌面。** `/game` 保留中世纪手抄本风格（`.cg-theme` / `game.css`）。`App.vue` 按路由切换 `body` 的 `app-body` / `auth-body` 类，新增页面别忘了对应 `meta`（`tab` / `auth` / `public` / `admin`）。
3. **`body.app-body a` 别写高优先级**：样式用 `:where(body.app-body) a` 或限定类名，否则会把卡片里按钮的文字颜色覆盖掉（踩过）。
4. **聊天实时与性能**（`server/src/services/socialService.ts` + `routes/social.ts` + `web/src/stores/chat.ts` + `web/src/pages/ChatPage.vue`）：SSE `/api/social/events` 推 `update`（结构性变更，仅 `notifyUsers` 定向）/ `typing` / `presence` / `message` / `read`。在线判定 = 该用户至少有一条社交 SSE 连接（`socialClients`），`App.vue` 的 `shouldConnect` 让全站非登录/后台页面都连着，`AppAvatar` 的 `online` 属性画右下角小绿点（`getSnapshot` 里好友/群成员带 `online`，`presence` 只推给好友+同群成员）。**不要**再在发送消息后调用全量 `loadMessages` / `chatStore.refresh()`：前端是乐观发送（`localId` 临时气泡 → `reconcileMessage` 原地替换，失败标红可 `retrySend`），服务端 `POST /api/social/message` 返回 `{ ok, message }` 并用 `emitMessage(key, message, recipients)` 定向推给参与者，`notifySocial()` 已无调用点；`/api/social/messages` 只取最后 300 条（`orderBy desc, take, reverse`）。已读回执复用 `ChatRead` 表，仅私聊显示、群聊恒为 `false`；前端 `chatStore.markRead` 节流上报 `POST /api/social/read`，切会话/卸载/`pagehide`/`visibilitychange hidden` 时用 `flushReads()`（`fetch keepalive`）补发，别让 `goto` 丢掉未读清零。正在输入为进程内 Map（TTL 4.5s，发消息即清），在线集合也在进程内存，**多实例部署需改共享存储**。`app.ts` 全局 `compression`（阈值 1024，过滤 `/events` 与 `/api/songs/stream/`）；分包预取在 `web/src/lib/prefetch.ts`（`prefetchPath` / `prefetchSoon` / `prefetchGameRuntime`），`main.ts` 做 `a[href]` 指针意图预取，新增懒加载页面记得在 `App.vue` 或 `FunPage.vue` 的预热列表里加上。
5. **访客模式**：`POST /api/auth/guest` 免注册创建 `User.isGuest=true` 的临时账号（`guest_xxxxxx`，昵称「访客NNNN」），不能上传/更换头像（`POST /api/social/profile` 带 `avatarData`/`avatar` 直接 403），不占名册上限、不能用密码登录；退出登录即删除账号，闲置 24 小时由 `cleanStaleGuests` 清理（启动时 + 每 30 分钟）。管理后台开关「允许访客进入」存 `AppSetting` 表（`guest_entry_enabled`，`settingsService.ts` 带进程缓存），默认开启；`GET /api/auth/config` 公开给登录页；关闭后 `POST /api/auth/guest` 403、`resolveSessionUser` 对访客一律返回 null（所有需登录接口/SSE 401）、`updateAdminSettings` 会 `deleteAllGuests` 并断开其社交 SSE——改这块要保持三条防线同时生效，别留绕过入口。
6. **管理后台**：`/api/admin/*` 用独立 Cookie `nj_admin`（HttpOnly + SameSite=Strict + Path=/api/admin + 8h，签名含口令指纹，改密即失效），写操作必须带 `x-admin-request: 1` 且校验 `Origin`；登录按 IP 5 次/10 分钟锁 15 分钟、全局 10 次/30 分钟锁 30 分钟（进程内，重启清零）。改管理接口时别把这些防护拆掉。
6. **测试数据要清干净**：用测试账号注册会消耗邀请口令、建房间/群/消息。收尾前删测试 `User`（会级联群/好友/消息）、删测试 `GameRoom`、`revoke` 未用口令并 `prune`，别把脏数据留在用户的真实库里。
7. **房间生命周期与性能**（`server/src/services/roomService.ts` + `web/src/legacy/game.js`）：房间以内存为准，写库 350ms 防抖 + 串行写队列；聊天只存内存（最多 80 条）且只推 SSE `chat` 增量事件；对局结束立即删库并广播 `closed`，内存保留 3 分钟供看结算；全员离开 / 房主 `destroy` / 闲置过期都会销毁内存、SSE 与数据库记录。前端聊天走增量追加而非整页重绘，大厅输入草稿在重绘后保留。游戏页不再有会客厅入口与悬浮账号栏（`AuthBar` 已删除）。底栏/部署区的结束回合与锁定部署（`data-action="submit-orders"`）不会直接提交，而是先打开 `confirm-submit` 确认框（`openConfirmSubmitModal`），确认（`confirm-submit-orders`）后才调用 `/submit`，取消保留草稿。
8. `server` 与 `web` 的类型检查是严格的；改完代码至少跑 `npm run typecheck`，涉及界面跑 `npm run build -w web`，提交前跑 `npm test`。不要把 `server/.env`、`server/dist`、`web/dist`、`server/storage`、`.runtime/`、`data/` 之类提交进仓库。
9. **奶歌（`/song`）**（`server/src/services/songService.ts` + `musicService.ts` + `neteaseService.ts` + `routes/songs.ts` + `web/src/pages/SongPage.vue` + `styles/song.css`）：房间 / 队列 / 投票 / 聊天全在进程内存，SSE 用户级总线 `/api/songs/events`（`room`/`chat`/`state`/`closed`/`invite`/`hello`，25s 心跳）；在线判定 = SSE 连接存在或 10s 内 API 活跃，切歌阈值 `ceil(在线人数/2)` 且离线票会被剔除；房间上限 80、每间 20 人、队列 40、每人待播 6、空房 20 分钟 / 闲置 6 小时回收。**全网多平台曲源（`musicService.ts`）**：聚合 网易云 / QQ音乐 / 酷狗 / 酷我 四个平台，曲目 id 前缀 `ne_<数字>` / `qq_<mid>` / `kg_<32hex>` / `kw_<rid>`（`isExternalSongId`）；`searchAllSongs` 四源 `Promise.all` 并行（每源 `safeProvider` 6200ms 超时，单源挂不影响其它源，4 源全挂才 502），每源取 8 条，按 `normalizeText(title)::primaryArtistKey(artist)` 去重合并（组内先可播再按平台优先级 netease→qq→kugou→kuwo 选主条目，其余进 `best.altIds`），按相关性排序取前 30，缓存 5 分钟；`summaries` 缓存 6h、直链缓存 qq 4min / kugou 5min / kuwo 3min / netease 10min。接口细节与坑：网易云搜索 `music.163.com/api/cloudsearch/pc`、歌词 `api/song/lyric`、外链 `music.163.com/song/media/outer/url`（302 到 CDN），`fee` 1/4 或 `st<0` 不可播；QQ 搜索必须走 `u.y.qq.com/cgi-bin/musicu.fcg` 的移动端 `music.search.SearchCgiService.DoSearchForQQMusicMobile` 且 **`grp:1`**（桌面接口 / 不带 `grp` 都返回空，`item_song` 是对象须 `Object.values`），可播判断 `pay.pay_play===0`，取链 `vkey.GetVkeyServer.CgiGetVkey` → `purl`（VIP 为空）拼 `sip`（http→https）得 `aqqmusic.tc.qq.com/*.m4a`，歌词 `c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg`（HTML 实体需反转义，可能 base64），封面 `y.gtimg.cn/music/photo_new/T002R300x300M000<albummid>.jpg`；酷狗搜索 `songsearch.kugou.com/song_search_v2`（`PayType===0` 免费）、取链 `m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash=` → `url`（`sharefs.kugou.com`），歌词 `krcs.kugou.com/search` + `lyrics.kugou.com/download`（base64、去 BOM）；酷我搜索 `search.kuwo.cn/r.s`（http/https 均可，`payInfo.paytype===0`）、取链 `antiserver.kuwo.cn/anti.s?type=convert_url&format=mp3&response=url&rid=MUSIC_<rid>`，**坑：部分曲目宿主会返回 181KB 试听片段（或同 URL），故 `resolveKuwoDirect` 用 `HEAD content-length` 按时长估算码率，<40kbps 且时长 >60s 判不可用**，网页 `playUrl` API 始终 illegal 已弃用；咪咕仅搜索可用、取链全 299996 或加密，不接入。`resolveMusicAudio(songId,{excludeSources,force})` 依次尝试主条目 → `altIds` → `ensureDynamicCandidates`（每首只补搜一次：用「歌名 + 首位歌手」重跑聚合搜索，筛同名同歌手，按可播/优先级取 8 条），返回 `{url,kind,source,songId}` 或 null；`ensureMusicPlayable` 入队校验：网易云可播即信任浏览器直连，其它平台要求至少解析出一个直链；`fetchMusicLyrics` 先按本曲源取歌词，为空时用**基础歌名**（`baseTitleKey` 去掉括号补充 / `-` 副标题，如“起风了-BILIBILI 11周年演讲”→ 起风了）+ 同歌手去网易云、QQ 兜底（`withTimeout` 2.6s）；`resolveProxyUpstream` 为代理层按候选顺序解析上游，`proxyHeaders(source)` 给对应 Referer。
   **音频路由（直连优先 + 逐源回退）**：点歌时 `songService.resolveTrackForQueue` 先确认可播再入队；切到外部曲目时前端 `resolveAndLoadAudio` 调 `GET /api/songs/audio/:songId?exclude=<已失败源>` 换直连地址（`kind:'browser'` 网易云外链 / `kind:'direct'` 其它平台 CDN），拿到 `url` 就 `applyAudioSrc`，拿不到或报错就置 `audioProxyFallback` 改用 `/api/songs/stream/:songId`；`onAudioError` 会把 `audioCurrentSource` 加入 `audioTriedSources`（最多 4 个源）后重新解析，服务端据此跳过失败源换 `altIds`/动态补搜候选，全失败才走代理；代理 `/api/songs/stream/:songId` 由 `resolveProxyUpstream` 重新解析上游、透传 Range，200/206 原样回传，**不下载不落盘**；线上服务器在印尼，网易云 `outer/url` 对境外 IP 常 404、酷我直链在境外反而多为整曲，所以始终以浏览器直连用户本地网络为先、代理兜底。内置 6 首用 `npm run songs:build` 生成（`scripts/naige-song-defs.mjs` 改词曲后重跑，重写 `songCatalog.ts` 与 MP3；`lamejs` 仅 devDependency）；**码率 22050Hz 单声道 48kbps（≈6KB/s，单首 450–700KB）**——用户到服务器实测只有 10–25KB/s，码率必须远低于链路带宽。网易云封面在 `SongCover.vue` 统一加 `?param=300y300` 缩略图（原图可达 6MB），QQ 封面为 300×300 直接用，酷狗 / 酷我暂用调色板占位。前端 `SongPage.vue` 单大文件：类型 `SongSource = 'builtin'|'netease'|'qq'|'kugou'|'kuwo'`，点歌面板分「全网点歌 / 奶歌精选」（`libSource: 'online'|'builtin'`），搜索结果行带 `.ng-src-chip` 音源徽标、当前曲目带 `.ng-src-tag` 源标签（`sourceLabel`），单页 SSE、`/api/songs/ping` 估时偏并用 `requestAnimationFrame` 驱动进度；`<audio>` 对齐规则：`pendingAlign`（新载入 / 中途进房 / 同曲重播 / 解锁）时跳到房间进度再拉流，平时只在目标已在 `buffered` 内或「稳定 `playing` 且偏离 >10s 且距上次 seek >8s」时追一次，**`buffering`/目标未缓冲时严禁每秒强跳**（会反复 abort Range 请求，表现为进度条在走却没声音）；只有在 `playing` 事件后才标记「已同步」，`loading`/`buffering` 显示「缓冲中」并在 3.8s 后提示「网络较慢，正在缓冲音频…」；曲目切换 watch 用字符串 key（数组 getter 在每次房间快照都会误触发回调）；**不再预加载下一首**（慢网下会与当前曲抢带宽，`preloadEl` 已删）；自动播放被拦时显示「点击开启声音」（`audioBlocked`/`unlockAudio`）。慢网回归：用 CDP `Network.emulateNetworkConditions` 限速 10–15KB/s 跑 `.runtime/ng-throttle.mjs`、`.runtime/ng-midjoin.mjs`；多源回归跑 `.runtime/ng-multi.mjs`（四平台直连 206 + 播放推进 + 拦截 QQ CDN 回退）与 `.runtime/ng-e2e.mjs`、`.runtime/ng-mobile.mjs`。房间页移动端是「底部 Dock + 底部抽屉」，桌面 ≥960px 右侧常驻侧栏。**层叠坑**：`.ng-room` 用 `isolation:isolate` + `.ng-room-bg{z-index:-1}`，`.ng-room-body` 不能带 z-index，否则抽屉会被困在低层被 Dock 盖住，或主体反过来盖住 Dock；`.ng-skip-btn.voted` 必须同时写 `:hover:not(:disabled)`，否则悬停样式会把白字变成白底。**多平台补充（2026-12-31 修复原唱/VIP/慢）**：前端搜索改为渐进式：同时请求服务端 `/api/songs/search`（网易云/酷狗/酷我/QQ 兜底）与浏览器端 QQ JSONP 搜索（`DoSearchForQQMusicMobile`，`num_per_page: 20`），谁先回来先渲染，客户端按与后端相同的规则（歌名+首位歌手+时长 ±15s 分簇、可播优先、VIP 仅 +0.8 权重以免原唱被翻唱淹没）合并；QQ 结果经 `POST /api/songs/summaries` 回传登记进服务端摘要缓存（境外服务器访问 QQ 搜索/取链会 2001/无 purl，必须浏览器本地取链）。QQ 曲目播放时前端优先 JSONP `CgiGetVkey` 取直链（遵守 `audioTriedSources`，失败/被 exclude 才走服务端 `/api/songs/audio`）；`ensureMusicPlayable` 对 QQ `playable=true` 直接放行。服务端单源搜超时 2.8s + 3 分钟源级缓存；QQ 搜索兜底 `smartbox`、酷狗兜底 `mobiles`（`song_search_v2` 偶发 0 条）；酷我 `paytype` 0/2 视为可播，`anti.s` 固定试听文件 `588957081.mp3` 或码率 <40kbps 直接判不可用；动态补搜与去重都做 ±15s 时长兼容（防铃声/剪辑版冒充完整原唱）。列表里 VIP 曲目带 VIP 小标但按钮仍可点歌（服务端校验 + 同歌手补搜常能找到免费完整原唱，如周杰伦《晴天》）。各平台接口均为非官方公开 API，可能随时变动或失效，不要把它们当稳定 SLA。
10. **Docker / Back4App 部署**：根目录 `Dockerfile` 按新栈构建（`npm ci` → `prisma generate` → `npm run build`），入口 `server/docker-entrypoint.sh` 先 `prisma db push`（`npm run db:deploy`）再启动；容器需要外部 MySQL（`DATABASE_URL`）与 ≥32 位 `SESSION_SECRET`，Back4App 面板端口要手动填 `4173`。旧零依赖版 `server.mjs/src/public` 已被 `.dockerignore` 排除，不要再拿旧 Dockerfile 思路部署。详见 `DEPLOYMENT.md`。

## Git 工作流

- 单一主分支 `main`，远端 `origin`（GitHub）。工作在本地直接提交到 `main` 即可；改动大（跨前后端/改表结构）时先开分支 `feat/<主题>`，验收通过再合回。
- 一个逻辑改动一个提交，别把无关修改塞一起。提交前检查：
  ```powershell
  git status --short          # 确认没有 .env / 临时文件 / 测试数据
  git diff --cached --stat    # 确认改动范围
  npm run typecheck && npm test
  ```
- 提交信息格式：
  ```
  <类型>: <一句话做了什么>

  - 要点/原因，必要时写「验证：…」
  ```
  类型用 `feat` / `fix` / `refactor` / `style` / `docs` / `chore` / `test`。例如：`feat: 聊天页支持正在输入提示与私聊已读回执`。
- 提交前记得同步 `README.md` 与当天 `.workbuddy/memory/YYYY-MM-DD.md`。
- 推送 `git push origin main` 属于对外操作，先确认用户同意再推；不要 force push，不要改写已经推送的历史。
