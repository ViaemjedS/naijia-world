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
- 路由：`/` 首页、`/fun` 趣物、`/chat` 聊天、`/notifications` 通知、`/me` 我的（五个 Tab，通知位于聊天与我的之间），`/game` 游戏页，`/song` 奶歌（一起听歌，收录在趣物页），`/login`、`/register`，`/admin` 管理后台（独立入口，不在导航里）。旧地址 `/social`、`/social.html`、`/game.html`、`/song.html` 等重定向到新路由。

## 目录速查

| 位置 | 内容 |
|---|---|
| `server/src/app.ts` / `index.ts` | Express 装配、静态托管 `web/dist`、错误处理 / 启动、20s 心跳与清理定时器 |
| `server/src/routes/` | `auth.ts`、`rooms.ts`、`social.ts`、`songs.ts`（奶歌：搜索 / 歌词 / 音频代理 / SSE / 房间动作）、`admin.ts` |
| `server/src/services/` | `authService` 账号（username 登录）/ 昵称（nickname 展示）与会话、`guestService` 访客进入（临时账号 `User.isGuest`）/退出清理/闲置 24 小时过期清理/关闭入口全量清理、`settingsService` 站点开关（`AppSetting` 表，`guest_entry_enabled`，内存缓存）、`inviteService` 邀请口令、`roomService` 房间与对局、`socialService` 好友/群/消息/SSE/输入中/已读/`getPublicProfile`（领主资料卡，含 `relation` 与在线）、`authService.changePassword`、`songService` 奶歌内存房间 / 队列 / 投票 / 聊天 / SSE、`musicService` 全网曲库聚合（网易云 / QQ音乐 / 酷狗 / 酷我 搜索、直链解析、歌词跨源兜底、代理上游）、`neteaseService` 网易云基础能力（搜索 / 歌词 / 外链解析与缓存，被 `musicService` 复用）、`adminService` 管理后台 |
| `server/src/lib/` | `adminGuard` 管理员登录限速、`rateLimit`、`errors`（`HttpError` 带可选 `details`） |
| `server/src/cli/` | `invite.ts`、`admin.ts`（维护 CLI） |
| `server/src/data/songCatalog.ts` | 由 `npm run songs:build` 自动生成的奶歌内置 6 首曲目（歌词、调色板、时长、音频路径） |
| `server/prisma/schema.prisma` | 全部数据模型 |
| `web/src/pages/` | `HomePage` `FunPage` `ChatPage` `NotificationsPage`（通知）`MePage` `GamePage` `SongPage`（奶歌）`LoginPage` `RegisterPage` `AdminPage` |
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
2. **视觉主题与手机优先**：五个 Tab 页、登录/注册页、`/admin`、奶歌统一为**简洁白色主题**（浅白底 `#f5f5f2`、白色圆角卡片、主色 `#b4622d`、系统字体、胶囊按钮），设计变量与通用类集中在 `web/src/styles/app.css` 的 `body.app-body` 作用域内；手机端底部 5 栏导航，≥900px 自动变左侧 218px 侧栏。**用户明确网站主要面向手机端：任何新页面/改动先在 390×844、360×640、320×568 与手机横屏下验过（无横向溢出、触控目标 ≥36–44px、输入框字号 ≥16px 防 iOS 聚焦放大、抽屉关闭不可误触），再适配桌面。** `/game` 保留中世纪手抄本风格（`.cg-theme` / `game.css`）。`App.vue` 按路由切换 `body` 的 `app-body` / `auth-body` 类，新增页面别忘了对应 `meta`（`tab` / `auth` / `public` / `admin`）。
3. **`body.app-body a` 别写高优先级**：样式用 `:where(body.app-body) a` 或限定类名，否则会把卡片里按钮的文字颜色覆盖掉（踩过）。
4. **聊天实时与性能**（`server/src/services/socialService.ts` + `routes/social.ts` + `web/src/stores/chat.ts` + `web/src/pages/ChatPage.vue`）：SSE `/api/social/events` 推 `update`（结构性变更，仅 `notifyUsers` 定向）/ `typing` / `presence` / `message` / `read`。在线判定 = 该用户至少有一条社交 SSE 连接（`socialClients`），`App.vue` 的 `shouldConnect` 让全站非登录/后台页面都连着，`AppAvatar` 的 `online` 属性画右下角小绿点（`getSnapshot` 里好友/群成员带 `online`，`presence` 只推给好友+同群成员）。**不要**再在发送消息后调用全量 `loadMessages` / `chatStore.refresh()`：前端是乐观发送（`localId` 临时气泡 → `reconcileMessage` 原地替换，失败标红可 `retrySend`），服务端 `POST /api/social/message` 返回 `{ ok, message }` 并用 `emitMessage(key, message, recipients)` 定向推给参与者，`notifySocial()` 已无调用点；`/api/social/messages` 只取最后 300 条（`orderBy desc, take, reverse`）。已读回执复用 `ChatRead` 表，仅私聊显示、群聊恒为 `false`；前端 `chatStore.markRead` 节流上报 `POST /api/social/read`，切会话/卸载/`pagehide`/`visibilitychange hidden` 时用 `flushReads()`（`fetch keepalive`）补发，别让 `goto` 丢掉未读清零。正在输入为进程内 Map（TTL 4.5s，发消息即清），在线集合也在进程内存，**多实例部署需改共享存储**。`app.ts` 全局 `compression`（阈值 1024，过滤 `/events` 与 `/api/songs/stream/`）；分包预取在 `web/src/lib/prefetch.ts`（`prefetchPath` / `prefetchSoon`，`prefetchGameRuntime` 已删除），`main.ts` 做 `a[href]` 指针意图预取，新增 Tab 懒加载页面记得加进 `App.vue` 的 `prefetchSoon` 预热列表；**不要在趣物或全局预取 `/game`、`/song` 分包或 `legacy/game.js`**（应用隔离，见第 12 条）。
5. **访客模式**：`POST /api/auth/guest` 免注册创建 `User.isGuest=true` 的临时账号（`guest_xxxxxx`，昵称「访客NNNN」），不能上传/更换头像（`POST /api/social/profile` 带 `avatarData`/`avatar` 直接 403），不占名册上限、不能用密码登录；退出登录即删除账号，闲置 24 小时由 `cleanStaleGuests` 清理（启动时 + 每 30 分钟）。管理后台开关「允许访客进入」存 `AppSetting` 表（`guest_entry_enabled`，`settingsService.ts` 带进程缓存），默认开启；`GET /api/auth/config` 公开给登录页；关闭后 `POST /api/auth/guest` 403、`resolveSessionUser` 对访客一律返回 null（所有需登录接口/SSE 401）、`updateAdminSettings` 会 `deleteAllGuests` 并断开其社交 SSE——改这块要保持三条防线同时生效，别留绕过入口。
6. **管理后台**：`/api/admin/*` 用独立 Cookie `nj_admin`（HttpOnly + SameSite=Strict + Path=/api/admin + 8h，签名含口令指纹，改密即失效），写操作必须带 `x-admin-request: 1` 且校验 `Origin`；登录按 IP 5 次/10 分钟锁 15 分钟、全局 10 次/30 分钟锁 30 分钟（进程内，重启清零）。改管理接口时别把这些防护拆掉。
6. **测试数据要清干净**：用测试账号注册会消耗邀请口令、建房间/群/消息。收尾前删测试 `User`（会级联群/好友/消息）、删测试 `GameRoom`、`revoke` 未用口令并 `prune`，别把脏数据留在用户的真实库里。
7. **房间生命周期与性能**（`server/src/services/roomService.ts` + `web/src/legacy/game.js`）：房间以内存为准，写库 350ms 防抖 + 串行写队列；聊天只存内存（最多 80 条）且只推 SSE `chat` 增量事件；对局结束立即删库并广播 `closed`，内存保留 3 分钟供看结算；全员离开 / 房主 `destroy` / 闲置过期都会销毁内存、SSE 与数据库记录。前端聊天走增量追加而非整页重绘，大厅输入草稿在重绘后保留。游戏页不再有会客厅入口与悬浮账号栏（`AuthBar` 已删除）。底栏/部署区的结束回合与锁定部署（`data-action="submit-orders"`）不会直接提交，而是先打开 `confirm-submit` 确认框（`openConfirmSubmitModal`），确认（`confirm-submit-orders`）后才调用 `/submit`，取消保留草稿。
取消保留草稿。**2027-01-01 手机端布局与性能**：`GamePage.vue` 首页顺序为 标题 → 入场操作卡（含创建联机房间）→ 装饰图/亮点；大厅 `renderLobby()` 拆成 `lobbySections()`，首次渲染 `#lobbyShell` 后只局部更新 `#lobbySeats`/`#lobbyBottom` 与聊天（`updateLobbyChatOnly()` 增量追加，保留输入框焦点与草稿）；`renderMap()` 用 `state.mapSig` 签名命中时只跑 `patchMapState()` 增量切节点/连线类名（不再整块重建 SVG），`updateDrawerUI()` 只 `scheduleMapRecentering()` 轻量居中，`renderGame()` 仅在 `state.drawerOpen || state.pendingMove` 时 `renderPanel()`；`switchScreen()` 仅真正换屏且页面已滚动时才 `window.scrollTo`（首屏不强制同步布局），并给 `body` 切 `gj-lobby` 类；手机端用 CSS 关掉 `.home-noise/.entry-card::before/.map-panel::after` 混合层、`backdrop-filter`、SVG 连续动画与 `.lobby-screen` fixed 背景图，`#mapSvg` 960×680。大厅 `.lobby-actions` 为两列 grid（`.primary-btn` 整行 `order:-1`），`.lobby-chat .chat-composer` 用 `!important` 盖掉 `app.css` 全局 `.chat-composer` 白底并把 input/发送键固定等高 44px；**注意 `app.css` 全局 `.chat-composer` 与 `.chat-bubble`（带 `white-space: pre-wrap`）会串进游戏页**，游戏页气泡空白/白底问题要用 `.screen .chat-bubble` 这类更高优先级覆盖，别只写 `.chat-bubble`。**2027-01-01 电脑端**：`medieval.css` 末尾 `@media (min-width: 861px)` 段负责桌面大厅宽屏（`.lobby-main/.lobby-header` 1360px、`.lobby-body` 列 `minmax(0,1fr) clamp(310px,25vw,360px)`、`.lobby-body .seats-grid` 用 `repeat(var(--seat-cols,4),...)` 盖掉 styles.css ≤1024 的 2 列规则）与全站桌面字号上调；861–1239px 用单独的 `@media (min-width: 861px) and (max-width: 1239px)` 把大厅改成「seats / bottom / chat」单列。席位模板里 `房主/你` 标签已挪进 `.seat-number` 行，`.seat-name` 只放昵称（`overflow-wrap:anywhere` 最多两行）——再改席位结构时保持这个顺序。桌面字号都写在 `min-width:861px` 内，改手机字号别动这一段。
8. **奶家争霸手机地图与好友邀请（2027-01-01）**：手机端（≤860px）`.command-panel` 是覆盖在地图上的底部抽屉，`.game-screen.drawer-open` 时 `.map-panel` 必须留出 `padding-bottom: clamp(210px, 40dvh, 350px)`（横屏改右侧抽屉 + `padding-right`），否则抽屉盖住地图导致点击只落在抽屉上、面板一直停在初始主城；`renderMap()` 自动居中的缓存键要带 `drawerOpen` 与视口尺寸，`updateDrawerUI()` 末尾在游戏页且无弹窗时补调 `renderMap()`。好友邀请：`roomService.inviteFriendsToRoom/listRoomInvites/dismissRoomInvite`（`FriendPair` 校验、仅大厅阶段、10 分钟过期、`emitSocialEvent` 推 SSE `game-invite`），路由 `POST /api/rooms/:id/invite`、`GET /api/rooms/invites`、`POST /api/rooms/invites/:id/dismiss`；`chat.ts` 把 `game-invite` 转成 `window` 事件 `nj-game-invite`，`game.js` 在 `#gameInvites`（位于 `.home-main` 网格首行，`grid-column: 1 / -1`）渲染邀请卡并每 5 秒轮询，首页不弹 toast（卡片本身已提示，避免与手机端顶部 toast 重叠）。`destroyRoom` 时 `dropRoomInvitesFor`。邀请链接 `/game?room=CODE` 在 `init()` 里自动 `joinRoom`。**应用隔离（2027-01-01）**：`game.js` 末尾导出 `init / suspend / resume`，`GamePage.vue`（`defineOptions({ name: 'GamePage' })`）在 `onDeactivated` 调 `suspend()`、`onActivated` 调 `resume()`：暂停时 `appSuspended=true`、`closeEvents()`、清邀请定时器、取消地图 rAF/惯性/splash 定时器；恢复时若 `location.search` 带新 `room` 且与当前房间不同则先 `leaveRoom()` 再 `joinRoom()`，否则重连房间 SSE 并恢复 5s 邀请轮询（首页时）；`connectEvents` / `nj-game-invite` 监听 / `resize` 在 `appSuspended` 时直接 return。
12. **通知 / 群聊资料卡 / 修改密码（2027-01-01）**：① 导航通知：`web/src/stores/chat.ts` 持有 `gameInvites/songInvites` 与 `inviteCount`，SSE `open` 时 `loadInvites()` 拉 `GET /api/rooms/invites` + `GET /api/songs/invites`（不要在 `init()` 另拉一次，会重复请求）；`game-invite` 事件与新增的 `song-invite` 事件（`songService.inviteFriendsToRoom` 在原有用户级 `invite` 之外额外 `emitSocialEvent([friendId],'song-invite',{invite})`）负责实时写入；`NotificationsPage.vue` 对应路由 `/notifications`（`meta.tab='notify'`，`TabBar.vue` 的 `TABS` 第 4 项 `notify`，`icon: 'bell'`，角标取 `chat.inviteCount`），同意 = `dismiss*` + 跳 `/game?room=CODE` 或 `/song?room=CODE`，忽略 = `POST /api/rooms/invites/:id/dismiss` 或 `/api/songs/invites/:id/dismiss`。② 群聊资料卡：`GET /api/social/users/:id` → `socialService.getPublicProfile(viewerId, targetId)`（返回 `toProfile` + `online` + `relation: self|friend|outgoing|incoming|none`）；`POST /api/social/friends/request` 新增可传 `userId`（`socialService.requestFriend` 第 4 参数 `rawUserId`，按 id 找目标，原 `code` 逻辑不变）；`ChatPage.vue` 群聊他人消息头像 `.chat-avatar-btn` 与群成员 `.member-avatar-btn` 打开 `modal='member'` 的「领主资料」弹层（`openMemberProfile` / `addProfileFriend` / `acceptProfileFriend` / `messageProfile`）。③ 修改密码：`POST /api/auth/change-password`（`requireAuth` + `tooManyAttempts(req,'change-password',10,10min)`）→ `authService.changePassword` 校验当前密码、新密码 8–72 位且不与旧密码相同、访客 403，成功则 `sessionVersion+1` 使其他设备旧会话失效并用新版本重签当前 `nj_session` Cookie；`MePage.vue` `.me-menu` 的「修改密码」按钮打开 `nj-sheet[aria-label="修改密码"]`（输入框 `.me-pwd-input` 16px 防 iOS 放大）。④ 隔离：`FunPage.vue` 不再 `prefetchSoon`/`prefetchGameRuntime`，`main.ts` 不再预取游戏运行时，只有进入 `/game` 才动态 import `legacy/game.js`。
9. `server` 与 `web` 的类型检查是严格的；改完代码至少跑 `npm run typecheck`，涉及界面跑 `npm run build -w web`，提交前跑 `npm test`。不要把 `server/.env`、`server/dist`、`web/dist`、`server/storage`、`.runtime/`、`data/` 之类提交进仓库。
10. **奶歌（`/song`）**（`server/src/services/songService.ts` + `musicService.ts` + `neteaseOpenService.ts` + `routes/songs.ts` + `web/src/pages/SongPage.vue` + `styles/song.css`）：房间 / 队列 / 投票 / 聊天全在进程内存，SSE 用户级总线 `/api/songs/events`（`room`/`chat`/`state`/`closed`/`invite`/`hello`，25s 心跳）；在线判定 = SSE 连接存在或 10s 内 API 活跃，切歌阈值 `ceil(在线人数/2)` 且离线票会被剔除；房间上限 80、每间 20 人、队列 40、每人待播 6、空房 20 分钟 / 闲置 6 小时回收。**在线曲库只走网易云音乐开放平台 OpenAPI（2026-12-31 起单源，QQ/酷狗/酷我/网页非官方接口已全部移除）**：`neteaseOpenService.ts` 封装 `POST https://openncm.music.163.com`（与官方 CLI `@music163/ncm-cli` 一致），body 为 `appId / signType=RSA_SHA256 / timestamp(ms) / device(JSON字符串) / bizContent(JSON字符串) [/ accessToken] / sign`，`sign = Base64(RSA-SHA256(除 sign 外非空参数按 key ASCII 升序拼 k=v&k=v 的原文))`，用 `server/.env` 的 `NETEASE_PRIVATE_KEY`（控制台 PrivateKey，PKCS#8 单行 base64 或带首尾/换行均可）签名；`NETEASE_APP_ID / NETEASE_APP_SECRET / NETEASE_PRIVATE_KEY` 三个键（`.env.example` 有占位，`.env` 已 gitignore）。**易踩坑**（2026-12-31 晚实测更新）：① 个人入驻默认拿到「云音乐-CLI版」应用（前端 AppID `b3010d00…782a`），控制台只有基本信息页、**没有接口权限申请入口**；它把新接口授权给「登录用户」——匿名 token 只能加二维码（匿名登录 `/openapi/music/basic/oauth2/login/anonymous` biz `{clientId:appId}` 与 `qrcodekey/get/v2` biz `{type:2,expiredKey:"300"}` 是匿名可用），搜索 v3 / 歌词 v2 / 歌曲详情 v2 / 用户信息 v2 匿名调用返回 `code 301 用户未授权当前接口`，旧 `search/song/get/v2` 与 `song/playurl/get/v2` 返回 `code 300 应用未授权当前接口`（别用）。所以**必须 `npm run netease -- login` 扫码登录**（accessToken 约 1 天，`expiresAt` 前自动用 refreshToken 刷新、约 20 天不用需重新扫码；令牌 `server/storage/netease-auth.json` 0600）。② 搜索 `/openapi/music/basic/search/song/get/v3`（biz `{keyword,limit,offset,qualityFlag:"true"}`，结果 `records[]` 的 `artists[]` 常为空要用 `fullArtists[]`，`id` 32 位 hex，`playFlag===false` / `vipFlag` 提示 VIP/受限）。③ 播放地址用 `/openapi/music/basic/song/detail/get/v2`（biz `{songId,withUrl:"true",bitrate:128}`，`auth:user`）：`data.playUrl`（http 需转 https）、`playUrlExpireTime`(ms，约 20 分钟)、`br`、`songSize`、`freeTrailFlag`/`freeTrail`、`playFlag`、`vipFlag`；无 `playUrl` 时 `vipFlag` 报 VIP 否则报版权/无音源；`freeTrailFlag` 且试听跨度远小于曲长（实测 VIP 曲 0–45s）按试听拒绝（提示「这首歌当前账号只有试听片段，换一首完整版试试。」）；实测登录非会员 token 可播部分付费歌整曲（如《晴天》/Jay）、VIP 曲只给试听片段。④ 歌词 `/openapi/music/basic/song/lyric/get/v2`（`auth:user`）返回 `lyric`(LRC)/`transLyric`。⑤ 错误码 `1402` 非法 sign（私钥与 AppID 不匹配）、`1405` 非法 appId、`1406/1407/1408` token 失效（用户 token 先自动 refresh）、`2509` 缺 accessToken。⑥ **网络坑**：线上在阿里云雅加达，`openncm.music.163.com` 解析出 IPv4 `111.124.200.65` + IPv6（无 IPv6 路由），IPv4 建连 300–400ms，超过 Node 全局 fetch（undici）Happy Eyeballs 默认 250ms 单地址尝试超时 → `fetch failed / ETIMEDOUT` 被显示成「连接网易云接口失败」；因此 `postOpenApi` 用 `node:https`（`postJsonViaHttps`，`family:4`、显式 timeout、失败 `console.warn`），`server/src/index.ts` 启动时 `net.setDefaultAutoSelectFamilyAttemptTimeout(3000)` 保护音频代理等其它 fetch。用户账号：`npm run netease -- login|status|refresh|logout`（`server/src/cli/netease.ts`，用 `qrcode-terminal` 在终端打印二维码，令牌存 `server/storage/netease-auth.json` 0600 并热加载）。`musicService.ts` 负责规范化曲目 `id='ne_<官方songId>'`（`isExternalSongId = /^ne_[0-9A-Za-z]{16,64}$/`）、调色板/图标、`parseLrc`（支持 `[offset:]`、跳过 4s 前元信息行、最多 400 行）与 `mergeTranslationLines`（±150ms 合并翻译到 `SongLyricLine.tr`，类型已加可选 `tr?: string`，`scripts/generate-naige-songs.mjs` 模板同步）、`SongSource = 'builtin' | 'netease'`；搜索缓存 30 分钟（6 小时内过期可先返回旧结果并后台刷新；同一关键词并发合并；启动 1.5s 后与每 15 分钟后台串行预热 `HOT_SEARCH_TERMS` 24 个热词）、摘要 6h、播放地址缓存到 `expiresAt-60s` 并做并发去重；`ensureMusicPlayable` 返回 `{ok,message}`，`resolveMusicAudio(songId,{force})` 失败抛带中文原因的 HostError（vip/copyright→409、config/sign/appid→503、其它→502）；`resolveProxyUpstream(songId,force)` 给代理用（headers 带 Referer）。**音频路由（直连优先 + 代理兜底）**：点歌时 `songService.resolveTrackForQueue` 先确认可播再入队（VIP/版权直接 409 提示）；切到外部曲目时前端 `resolveAndLoadAudio` 调 `GET /api/songs/audio/:songId` 拿官方直连地址（已转 https）→ `applyAudioSrc`；直连失败（`onAudioError`）或接口网络错误 → `audioProxyFallback=true` 走 `/api/songs/stream/:songId`（服务端重新解析地址并透传 Range，支持拖动与恢复，**不下载不落盘**）；409/503（VIP、版权、未配置凭证）不重试代理，直接提示原因。另有 `GET /api/songs/account` 返回 `{hasCredentials,loggedIn,nickname,vipLevel,vipActive,expiresAt}` 供点歌面板展示；`POST /api/songs/summaries` 已删除。内置 6 首用 `npm run songs:build` 生成（`scripts/naige-song-defs.mjs` 改词曲后重跑，重写 `songCatalog.ts` 与 MP3；`lamejs` 仅 devDependency）；**码率 22050Hz 单声道 48kbps（≈6KB/s，单首 450–700KB）**，因用户到服务器链路只有 10–25KB/s，码率必须远低于带宽。网易云封面在 `SongCover.vue` 统一加 `?param=300y300` 缩略图。前端 `SongPage.vue` 单大文件：`SongSource = 'builtin'|'netease'`，点歌面板分「网易云点歌 / 奶歌精选」（`libSource: 'online'|'builtin'`），在线搜索只调 `/api/songs/search`（150ms 防抖；`sessionStorage` 30 分钟本地缓存 `nj_song_search_v1`，命中时免防抖立即出结果；点开点歌面板预取 `HOT_TERMS`；搜索中保留旧结果不闪烁；结果按 id 去重；后端 `rankOfficialSearch` 取官方前 100 条本地重排：原唱优先、过滤无关与 <45s 条目、不展示无音源翻唱（只保留官方靠前的原唱灰条目）、同名同歌手同版本去重，取前 30 条；结果带 `versionTag` 原唱/翻唱/Live/伴奏/纯音乐/DJ/片段/改编，前端显示 `.ng-ver-chip` 小标，`!playable` 的显示「无音源」并禁用点歌按钮；注意网易云未收录周杰伦等歌手原版，只能搜到翻唱，`HOT_TERMS` 已换成有原版可播的热词），不再有 JSONP/多源合并/VIP 可点；**歌词与音频同步**：`tick()` 里当音频已对齐稳定播放（`!paused && readyState>=2 && !seeking`）且 `audio.currentTime*1000` 与房间时钟差 ≤3s 时，进度与歌词直接用 `audio.currentTime`，否则用房间时钟，写入 `positionMs` 前按 50ms 量化减少手机端重绘；`activeLyricIndex` 二分查找 `positionMs + 60ms`；歌词模板每个 `.ng-lyric-line` 内 `.ng-lyric-text` + 可选 `.ng-lyric-tr`（翻译行）；`<audio>` 对齐规则：`pendingAlign`（新载入 / 中途进房 / 同曲重播 / 解锁）时跳到房间进度再拉流，平时只在目标已在 `buffered` 内或「稳定 `playing` 且偏离 >10s 且距上次 seek >8s」时追一次，**`buffering`/目标未缓冲时严禁每秒强跳**（会反复 abort Range 请求，表现为进度条在走却没声音）；只有在 `playing` 事件后才标记「已同步」，`loading`/`buffering` 显示「缓冲中」并在 3.8s 后提示「网络较慢，正在缓冲音频…」；曲目切换 watch 用字符串 key；**不再预加载下一首**；自动播放被拦时显示「点击开启声音」（`audioBlocked`/`unlockAudio`）。房间页移动端是「底部 Dock + 底部抽屉」，桌面 ≥960px 右侧常驻侧栏。**层叠坑**：`.ng-room` 用 `isolation:isolate` + `.ng-room-bg{z-index:-1}`，`.ng-room-body` 不能带 z-index，否则抽屉会被困在低层被 Dock 盖住，或主体反过来盖住 Dock；`.ng-skip-btn.voted` 必须同时写 `:hover:not(:disabled)`，否则悬停样式会把白字变成白底。**验收脚本**：`.runtime/ng-open-api.mjs`（官方单源接口级：搜索/点歌/歌词时间轴/直连 Range 206/代理 206/VIP 409/内置曲目）+ `.runtime/ng-open-e2e.mjs`（Playwright，需 `--autoplay-policy=no-user-gesture-required`：点歌后音频推进、25 次采样高亮行与 `audio.currentTime` 偏差 ≤1 行、切歌重同步、VIP 提示、390/360/320/横屏无溢出与歌词可见、控制台无报错）；旧 `ng-e2e.mjs` / `ng-multi*.mjs` / `ng-qq-jsonp.mjs` 属多源时代已过时，仅作历史参考。本地验证注意：`server/.env` 已填用户真实凭证（AppID/AppSecret/PrivateKey），本机 `server/storage/netease-auth.json` 已扫码登录网易云账号（昵称「雪中忧郁放牛呀」，黑胶会员，到期 2027-01-30），本地 4188 直接用真实凭证即可；线上服务器同样需要凭证三项 + 有效的 `netease-auth.json`（已从本机复制上去，0600/naijia）。**搜索耗时（2026-12-31 深夜优化后）**：官方接口用 keep-alive 长连接池（`https.Agent`，`family:4` / 回退 `family:0` 各一个）+ `Accept-Encoding: gzip` 解压（搜索响应 144KB → 约 16KB），线上热词预热后命中 0.01–0.13ms、冷查询 0.6–0.9s（优化前每次新建连接 1.2–3.2s）；前端点开点歌面板预取热词后输入「起风了」约 30ms 出结果、复搜约 10ms；登录态变化后在服务器跑 `npm run netease -- refresh` 并 `chown naijia:naijia storage/netease-auth.json` 后重启即可刷新 VIP 状态。直连 CDN Range 206 约 80ms；搜索接口限流 90 次 / 5 分钟（进程内，重启 4188 即可清零）。验收脚本补充 `.runtime/ng-search-perf.mjs`（搜索提速专项：热词秒出、冷查询、复搜本地缓存）。
11. **Docker / Back4App 部署**：根目录 `Dockerfile` 按新栈构建（`npm ci` → `prisma generate` → `npm run build`），入口 `server/docker-entrypoint.sh` 先 `prisma db push`（`npm run db:deploy`）再启动；容器需要外部 MySQL（`DATABASE_URL`）与 ≥32 位 `SESSION_SECRET`，Back4App 面板端口要手动填 `4173`。旧零依赖版 `server.mjs/src/public` 已被 `.dockerignore` 排除，不要再拿旧 Dockerfile 思路部署。详见 `DEPLOYMENT.md`。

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
