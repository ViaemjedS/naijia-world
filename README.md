# 奶家世界

奶家世界是一个中世纪幻想互动游戏厅，首部作品《奶家争霸》是一款 2–4 人在线阵营策略游戏。玩家从奶龙、牛门、鼠门、梨门中选择阵营，在前三回合和平拓荒、发展专属机制并派遣使者结盟；战争解禁后争夺圣所，或撑到终局按领地、圣所和首都计分。

![奶家世界桌面端对局界面](docs/screenshots/game-desktop.jpg)

<p>
  <img src="docs/screenshots/game-desktop-drawer.jpg" width="49%" alt="桌面端点开据点后的部署抽屉">
  <img src="docs/screenshots/game-mobile-drawer.jpg" width="24%" alt="手机端点开据点后的部署抽屉">
  <img src="docs/screenshots/game-tactics-mobile.jpg" width="24%" alt="手机端生肖手牌">
</p>

## 技术栈与分层

项目已重构为 npm workspaces 双包结构：

| 层 | 技术 |
|---|---|
| 前端 | Vue 3 + Vite 6 + TypeScript + Vue Router + Pinia |
| 后端 | Node 22 + Express 5 + TypeScript（tsx 开发、tsc 构建） |
| 数据 | MySQL 8 + Prisma ORM（关系表 + 房间状态 JSON 列） |
| 校验 | vue-tsc / tsc 严格类型检查 + Node 原生测试 |

路由分为 `/`（首页）、`/fun`（趣物）、`/chat`（聊天）、`/me`（我的）四个 Tab 页，以及 `/game`（奶家争霸游戏页）、`/login`、`/register`、`/admin`（管理后台，独立管理员会话）。四个 Tab 页、登录/注册页与管理后台统一采用简洁白色主题：手机端是底部导航栏，桌面端（≥900px）自动变为左侧固定导航 + 加宽内容区；登录/注册页为浅白底居中白色卡片，表单控件与 Tab 页共用同一套配色与圆角；奶家争霸收录在「趣物」里（进入游戏 / 立即试玩 / 观看序章）。游戏页以 Vue 路由壳保留原有 DOM 结构与交互脚本，并通过 `<KeepAlive>` 在路由往返时保持对局/房间状态。所有前台页面均需登录后访问（注册必须使用一次性邀请口令）。登录页另提供「以访客身份进入」：免注册即时生成临时访客账号，可体验主要功能但不能上传个人头像，退出登录立即销毁、闲置 24 小时自动清理（同时在线访客上限 80，不占用正式名册名额，也不能用密码登录）。管理后台提供「允许访客进入」开关（默认开启，持久化在数据库）：关闭后登录页隐藏访客入口，`POST /api/auth/guest` 一律返回 403，已有访客账号立即清理、旧访客会话全部失效，只能登录或注册进入。注册时填写「账号」与「昵称」：账号仅用于登录且不可修改，昵称用于全站展示（聊天、好友、群聊、后台列表等），可在「我的」里随时修改。旧地址 `/social`、`/social.html`、`/game.html` 等会重定向到新路由，旧邀请链接 `/?room=XXXXX` 会跳到 `/game?room=XXXXX`。

- 前端按路由与功能懒加载：首页首屏不加载游戏与聊天代码，序章 `cg.css` 与视频仅在趣物页点击「观看序章」后加载，首屏不请求任何视频。
- 聊天基于 `/api/social/events` SSE 实时推送：新消息与好友/群邀请即时刷新会话列表与未读角标；私聊消息带「已读/未读」回执，正在输入状态以 `typing` 事件定向推送给对方或群成员。
- 后端所有 `/api/*` 接口（除 `/api/auth/*`、`/api/admin/*` 与 `/api/health`）都需要登录会话；会话为 HMAC-SHA256 签名 Cookie（`nj_session`），口令使用 scrypt 加盐哈希存储；管理后台使用完全隔离的管理员账号与 Cookie（详见「管理后台」）。
- 房间状态以进程内内存为准，防抖写 MySQL `GameRoom` 表（JSON 列，便于服务重启恢复）；聊天记录只存内存、不写库。对局结束立即删除数据库记录，内存短暂保留供查看结算后自动销毁；全员离开、房主结束房间或闲置房间也会立刻销毁内存、SSE 连接与数据库记录。房间 SSE 推送整份状态，聊天另走轻量 `chat` 增量事件。会客厅使用 `User` / `FriendPair` / `FriendRequest` / `Group` / `GroupMember` / `DirectMessage` / `GroupMessage` 等关系表；游戏页只保留房间内聊天，不再显示会客厅与悬浮账号栏。

<p>
  <img src="docs/screenshots/e2e-home-mobile.png" width="24%" alt="手机端简洁白色首页（底部四个导航）">
  <img src="docs/screenshots/e2e-fun-mobile.png" width="24%" alt="趣物页：奶家争霸入口">
  <img src="docs/screenshots/e2e-chat-direct-read-mobile.png" width="24%" alt="私聊：已读回执">
  <img src="docs/screenshots/e2e-group-typing-mobile.png" width="24%" alt="群聊：多人正在输入截断提示">
</p>
<p>
  <img src="docs/screenshots/e2e-chat-desktop.png" width="62%" alt="桌面端聊天两栏布局">
  <img src="docs/screenshots/e2e-me-mobile.png" width="24%" alt="手机端我的页">
</p>

## 界面与聊天交互

- **首页**：时间问候与头像入口、奶家争霸主推卡、四个快捷入口（趣物 / 聊天 / 好友 / 我的）与最近消息；底部（桌面端为左侧）导航依次是 首页、趣物、聊天、我的。
- **趣物**：奶家争霸卡片提供「进入游戏」「立即试玩」「观看序章」，并预留了后续趣物的位置。
- **聊天**：左侧（手机端为列表页）支持全部 / 私聊 / 群聊筛选、好友请求与群邀请通知、加好友、创建群聊、凭 6 位群号加入；群资料里可改群名与简介、邀请好友、设管理员、禁言、移出、退出或解散。
- **正在输入**：输入框上方显示实时输入提示——私聊为「对方正在输入...」；群聊为「名称正在输入...」，多人同时输入且超出宽度时压缩为「名称，名称等正在输入...」（按画布实测文字宽度逐级缩短）。停止输入约 5 秒或发出消息后自动消失。
- **已读回执**：私聊中自己发出的消息显示「已读 / 未读」，对方打开会话后实时变为「已读」；群聊不显示已读。
- **我的**：头像上传与纹章预设（访客不显示上传入口，接口也会拒绝）、个性签名、好友 ID 码复制、好友/群聊/未读统计、退出登录。

<p>
  <img src="docs/screenshots/e2e-home-desktop.png" width="62%" alt="桌面端首页（左侧导航）">
  <img src="docs/screenshots/e2e-me-desktop.png" width="24%" alt="桌面端我的页">
</p>

## 启动（本地开发）

需要 Node.js 22+ 与本机 MySQL 8（默认连接 `127.0.0.1:3306`，库名 `naijia_world`）。

```powershell
# 1. 安装依赖（在仓库根目录一次装齐 server / web 两个 workspace）
npm install

# 2. 准备数据库与配置：
#    确保 MySQL 已启动，并创建空库：
#    CREATE DATABASE naijia_world CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
#    复制 server/.env.example 为 server/.env，按需修改 DATABASE_URL 与 SESSION_SECRET
npm run db:push        # 用 Prisma 建表（首次或修改 schema 后执行）

# 3. 启动开发环境（同时启动 Express 4173 与 Vite 5173）
npm run dev
```

开发时浏览器打开 <http://localhost:5173>（Vite 会把 `/api` 代理到 `http://127.0.0.1:4173`）。也可以只启动后端 `npm run dev -w server`，直接访问 `http://127.0.0.1:4173`。

### 生产构建与运行

```powershell
npm run build          # vue-tsc + vite build 生成 web/dist，tsc 生成 server/dist
npm start              # 自动以生产模式启动，Express 直接托管 web/dist（端口 4173）
```

生产环境必须提供至少 32 位的 `SESSION_SECRET`，否则启动即报错退出。

### 本地运行并通过内网穿透给朋友访问

数据（MySQL、头像）都在本机时，可以用内网穿透工具（如 SakuraFrp / 樱花内网穿透）把本机服务发布到公网，不需要云服务器：

1. `npm run build` 后用 `npm start` 启动（自动以生产模式运行，单端口 4173 同时提供页面与 API，监听 `127.0.0.1` 即可）。
2. 在穿透平台创建 HTTP(S) 隧道，指向本地 `127.0.0.1:4173` 并绑定域名（平台分配的免费子域或已备案的自有域名）。
3. 服务端已按反向代理环境处理：信任一层代理（按真实客户端 IP 限流）、根据 `X-Forwarded-Proto` 自动为会话 Cookie 加 `Secure`；SSE 每 20 秒心跳，适配隧道长连接。

注意：本机需保持开机联网；免费穿透通常有流量/带宽限制（序章两段视频共约 39 MB，观看会占用较多流量）；公网暴露时只映射 4173 端口、不要映射 MySQL 的 3306，并定期备份数据库与 `server/storage/`。

### 生成邀请口令

注册必须使用主人生成的一次性邀请口令（数据库只保存 SHA-256 哈希，明文只在生成时显示一次）：

```powershell
npm run invite -- new --note 朋友A --days 30   # 生成一枚；--days 0 表示永不过期
npm run invite -- list                         # 查看可用 / 已用 / 已收回 / 已过期
npm run invite -- revoke <口令或编号前缀>       # 收回尚未使用的口令
npm run invite -- prune                        # 清理已用 / 已收回 / 已过期记录
```

## 管理后台（`/admin`）

管理后台独立于普通用户系统，入口为 `/admin`，不出现在导航或任何页面链接中。首次启动且数据库中还没有管理员时，会用默认管理员账号 `mrsk` 初始化（口令只以 scrypt 加盐哈希保存，源码不含明文）。升级已有数据库后需执行一次 `npm run db:push`（新增 `Admin` 表与 `User.lastLoginAt` / `disabledAt` / `sessionVersion` 字段）。

- **用户账户管理**：按昵称 / 账号 / ID 码搜索与状态筛选，查看昵称与账号、访客标记、注册时间、最近登录、好友 / 群聊 / 发言统计（概览统计不含访客）；支持「允许访客进入」开关（关闭即隐藏登录页访客入口、拒绝访客接口并清理现有访客账号与会话）；支持「快速创建账户」（跳过邀请口令，昵称/账号/口令均可留空自动生成，创建后一次性展示账号与口令，可一键复制）、停用 / 恢复账号、重置登录口令（可随机生成并一键复制）、永久删除账号（名下群聊、好友关系与消息一并清理）；提供账号总数、停用数、群聊数与消息总数概览。
- **邀请口令管理**：批量生成 1–20 枚口令，设置有效期（1–365 天或永不过期）与备注；明文只在生成时显示一次，支持逐枚或全部复制；按可用 / 已使用 / 已收回 / 已过期筛选，可收回未使用口令、清理失效记录。
- **防破解与安全措施**：
  - 管理员口令使用 scrypt 加盐哈希与恒时比较，未知账号同样执行一次 scrypt，避免通过耗时枚举账号；源码不保存明文。
  - 管理会话使用独立 Cookie `nj_admin`（HttpOnly、SameSite=Strict、Path=/api/admin、8 小时过期），签名密钥由 `SESSION_SECRET` 派生，并把口令指纹写入会话，改密后所有旧管理会话立即失效。
  - 登录限速：同一 IP 10 分钟内失败 5 次锁定 15 分钟；全局累计失败 10 次锁定 30 分钟。口令按原样严格比对（不去空格、不做全半角归一，首尾空格或全角字符都会导致失败）。每次失败会在响应里返回 `attemptsLeft`（还可尝试次数），触发锁定或锁定期间返回 `429`、`Retry-After` 以及 `retryAfterSeconds` / `lockedScope`；登录页据此显示「还可尝试 N 次」与带秒级倒计时的锁定提示框（按钮、输入框同时禁用，刷新页面也会通过 `GET /api/admin/login-status` 恢复倒计时）。锁定状态保存在进程内存中，等待到期或重启服务即可解除。
  - 管理接口统一禁止缓存、禁止 iframe 嵌入；写操作必须携带自定义头 `x-admin-request: 1` 并校验 `Origin`，配合 SameSite=Strict 防御 CSRF；普通用户会话无法访问 `/api/admin/*`。
  - 停用账号、重置口令或删除账号后，该用户的旧登录会话立即失效并被强制断开聊天 SSE；停用账号无法登录。
- **修改 / 找回管理员密码**：登录后可在右上角「修改密码」；忘记密码或需要命令行重置时：

```powershell
npm run admin -- list                        # 查看管理员账号
npm run admin -- reset-password              # 交互式输入新密码（不回显、输两次确认，推荐）
npm run admin -- reset-password <新密码>      # 直接带参数重置（密码会留在终端历史里）
"<新密码>" | npm run admin -- reset-password --stdin   # 从标准输入读取一行（仅去掉末尾换行）
```

重置后旧的管理登录会话全部失效。建议用交互式方式在**自己的终端**里输入密码，这样密码不会出现在命令行历史、脚本或聊天记录中；登录时密码必须与设置时一字不差（区分大小写与全半角，首尾空格也算）。

首次初始化时可用环境变量 `ADMIN_USERNAME` 覆盖管理员账号名、`ADMIN_PASSWORD`（或 `ADMIN_PASSWORD_HASH`，格式 `盐:哈希`）覆盖初始口令；`Admin` 表已有记录时环境变量不再覆盖，请用「修改密码」或命令行重置。

### 上线说明

部署步骤与排错详见 `DEPLOYMENT.md`：根目录 `Dockerfile` 与 `render.yaml` 已按新栈（MySQL 8 + 前后端构建）重写。容器平台（Back4App Containers / Render）只跑应用，需要另配公网 MySQL：在平台环境变量里填 `DATABASE_URL` 与至少 32 位的 `SESSION_SECRET`，端口填 `4173`，健康检查 `/api/health`；容器启动时会自动 `prisma db push` 建表。长期稳定建议用海外/香港轻量服务器自建 MySQL + 应用（Ubuntu 一键脚本：`scripts/deploy-server.sh`，步骤见 `DEPLOYMENT.md` 第四节）。

- **立即试玩**：自动用 AI 补齐 2–4 人席位。
- **真人联机**：创建房间后发送 5 位房间码或邀请链接。同一浏览器可用两个标签页分别加入，每个标签页拥有独立席位。
- **局域网联机**：把 `server/.env` 中 `HOST` 改为 `0.0.0.0` 后，同一网络的设备可访问 `http://你的主机IP:4173`。

## 开场 CG 序章

开场 CG 入口在 **趣物页**（`/fun`）的「观看序章」按钮，首页与游戏页都不会自动播放或预加载视频。CG 保持中世纪神秘风格：全屏暗色手抄本底纹、蜡封与金色画框，每次从两段 12 秒序章视频中随机选播一段。视频自动播放；若浏览器拦截有声自动播放，会自动静音继续播放，并提供「开启声音」按钮。右下角可随时「跳过序章」（Esc 同样有效），关闭后停留在趣物页。视频通过服务端 HTTP Range 分段流式传输，并在关闭后释放视频源。

<p>
  <img src="docs/screenshots/cg-desktop.jpg" width="62%" alt="桌面端开场 CG">
  <img src="docs/screenshots/cg-mobile.jpg" width="24%" alt="手机端开场 CG">
</p>

## 移动端体验

首页、趣物、聊天、我的四个 Tab 页针对手机优先设计：底部固定四栏导航（带未读数角标），进入具体对话后隐藏导航并让出整屏，顶部显示返回按钮；桌面端（≥900px）同一套页面自动切换为左侧 218px 固定导航与加宽内容区，聊天为会话列 + 对话窗两栏布局，弹层居中显示。

对局界面以地图为主体：进入对局时只显示整屏战场与底部一条细栏（行动点、粮草、能量、部署、手牌、聊天、结束回合）。点击「结束回合 / 锁定部署」（或部署区的「跳过回合 / 锁定部署」）会先弹出确认框，说明是否已安排部署、将消耗与作废的行动点，确认后才会提交；取消则保留当前草稿。点击任意据点后，部署抽屉才会滑出——手机端为底部半屏抽屉，电脑端为右侧卷轴抽屉；点击空白地图或关闭按钮即可收起。十二生肖、战报、势力与聊天同样按需从底栏或抽屉页签展开。

手机端顶栏压缩为两行：第一行只留纹章、回合徽章与三个操作按钮；第二行是三位领主的纹章名牌（资源收进抽屉，不挤占地图）。地图画布为 1100×780，可上下左右自由拖动并带惯性与自动定位；电脑端 1440×960 直接完整显示整张 25 据点地图，无需拖动。弹窗与抽屉针对 360–390px 宽度重新排版，页面无横向或纵向溢出。

<p>
  <img src="docs/screenshots/game-mobile.jpg" width="24%" alt="手机对局默认纯地图">
  <img src="docs/screenshots/game-mobile-drawer.jpg" width="24%" alt="手机点击据点展开部署">
  <img src="docs/screenshots/rules-mobile.jpg" width="24%" alt="手机规则弹窗">
</p>

## 当前已实现

- 简洁白色主题四 Tab：`/` 首页、`/fun` 趣物、`/chat` 聊天、`/me` 我的；手机端底部导航、桌面端左侧导航；奶家争霸收录在趣物页（进入游戏 / 立即试玩 / 观看序章），旧 `/social`、`/game.html` 等地址自动重定向。
- 聊天实时体验：SSE 推送会话、未读角标与输入状态；私聊显示「已读 / 未读」回执，群聊不显示已读；私聊输入时显示「对方正在输入...」，群聊显示「名称正在输入...」，多人同时输入超宽时压缩为「名称，名称等正在输入...」；群资料支持改资料、邀请、设管理员、禁言、移出、退出与解散。
- 演出与性能：进入趣物页点击「观看序章」才加载序章视频（随机两段 12 秒视频之一，自动播放、静音回退、声音开关、进度条、跳过与 Esc、关闭后释放）；服务端启用 gzip 与 MP4 Range，进入游戏前不初始化地图与联机状态。
- 奶家争霸游戏页保持中世纪手抄本视觉：深胡桃木桌面、羊皮纸与泥金手抄本底纹、蜡封纹章、盾形据点、墨线虚线道路、地图卷轴题签与罗盘；简洁白色主题的四个 Tab 页用古挂毯画《The Mystical Grapes》作奶家争霸主视觉。
- 四阵营纹章系统：奶龙、牛门、鼠门、梨门分别以龙首、牛角、鼠与梨的线描纹章呈现，用于游戏页、选阵营、对局顶栏、群头像预设、结算与规则面板；图标统一使用线描 SVG 图标，不再使用 emoji 或 AI 位图。
- 点击据点才展开部署：默认只显示地图与底栏；点击据点后手机端底部弹出抽屉、电脑端右侧滑出卷轴抽屉；点击空白地图或关闭按钮收起。地图可切换隐藏次要地名，选中与可攻击据点始终显示全名；外交提议与部署清单默认折叠为单行摘要，点击展开；当前不可用的操作按钮不再占位。
- 局部刷新提速：安排/移除指令、切换页签、聊天与选牌不再重绘整张地图，仅在需要时刷新地图层；浏览器回归脚本会断言聊天时地图 DOM 未被重建。
- 2、3、4 人房间与 25 据点均衡地图（960×680 四境对称构图），圣所数量随人数调整。
- 12 回合流程（2 人为 10 回合），前 3 回合禁止互相进攻。
- 粮仓决定行动点：每回合开始时 0–3 粮为 2 点、4–7 粮为 3 点、8–11 粮为 4 点、12 粮以上为 5 点；当回合内锁定，花粮会影响下一回合的行动点。
- 四阵营差异化玩法：奶龙哺育、牛门牛角冲阵、鼠门地道与搬运、梨门三条流派研习。
- 隐藏十二生肖手牌：开局 2 张、每回合抽 1 张、最多保留 3 张，每回合可免费打出 1 张。子鼠穿隙、丑牛镇岳、寅虎破阵、卯兔脱兔、辰龙君临、巳蛇蜕皮、午马奔袭、未羊献祭、申猴变化、酉鸡司晨、戌狗守夜、亥猪丰食各有独立效果；对手只能看到剩余手牌数量。
- 使者系统：互不侵犯、贸易协定、正式同盟、解除同盟预告。
- 准备阶段与对局内聊天：房间准备阶段（选阵营/等待开局）提供「备战闲谈」面板，对局内提供「聊天」页签；消息只存在房间内存（最多 80 条），准备阶段记录带入对局，新开一局清空，对局结束随房间销毁；通过 SSE `chat` 事件增量推送并局部追加，不触发数据库写入。
- 确定性战斗、多军争抢处理、鼠门地道撤退、圣所连胜与终局计分。
- 每回合结束后的结算报告：明确展示本回合战报、所有玩家新资源与据点变化，再由玩家进入下一回合。
- 单人 AI 补位、手机一屏布局、事件战报、聊天局部更新与断线期间自动重连。
- 服务端权威结算和 SSE 实时房间推送。

## 验收

```powershell
npm test          # 规则引擎测试（和平期、战斗、四阵营能力、外交、AI、终局计分）
npm run typecheck # 后端 tsc + 前端 vue-tsc 严格类型检查
npm run e2e       # 端到端浏览器验收（需先启动服务并准备 5 枚未使用的邀请口令）
```

`npm run e2e` 使用本机 Chrome 无头模式跑完整链路：未登录重定向 → 手机端注册与白色首页 / 底部四导航 → 趣物页与序章懒加载 → 从趣物进入游戏建房并验证 KeepAlive → 桌面端注册与左侧导航 → 我的页（ID 码、个性签名）→ 加好友 → 私聊「未读 → 已读」与「对方正在输入...」→ 建群 / 邀请 / 群号加入 → 群聊不显示已读、单人「名称正在输入...」与多人超宽截断 → 禁言 / 解禁实时生效 → 退出与重新登录 → 旧路径跳转与桌面端聊天两栏布局。运行方式：

```powershell
npm run build && npm start                       # 或 npm run dev（Vite 5173）
mkdir .runtime -ErrorAction SilentlyContinue
npm run invite -- new --count 5 --note e2e --days 1 > .runtime/invites.txt
$env:E2E_BASE='http://127.0.0.1:4173'           # 或 http://localhost:5173（Vite 开发模式）
npm run e2e                                      # 脚本读取 .runtime/invites.txt 或 E2E_TOKENS="口令1,口令2,口令3,口令4,口令5"
```

脚本会注册 5 个测试账号（`测试甲/乙/丙/丁/戊XXXX`）并创建群聊与消息，验收后可自行清理这些测试数据。

`scripts/` 下其余 `cdp-*.mjs`、`api-smoke.mjs`、`social-smoke.mjs` 为重构前旧栈的验收脚本，仅作历史参考。

## 目录

| 路径 | 说明 |
|---|---|
| `server/` | Express 5 + TypeScript 后端（Prisma schema、路由、服务、邀请与管理员 CLI） |
| `server/src/engine.mjs` | 规则引擎：地图、规则校验、战斗、外交、AI 与胜负结算 |
| `server/src/routes/` | `/api/auth`、`/api/admin`、`/api/rooms`、`/api/social` 路由 |
| `server/src/services/` | 账号/会话、管理员认证与用户管理、一次性邀请口令、房间状态、会客厅业务逻辑 |
| `server/prisma/schema.prisma` | MySQL 数据模型（User / Admin / InviteToken / 房间 / 好友 / 群聊 / 消息） |
| `web/` | Vue 3 + Vite 前端 |
| `web/src/pages/` | HomePage / FunPage / ChatPage / MePage / GamePage / LoginPage / RegisterPage / AdminPage |
| `web/src/components/` | TabBar（底部/侧栏导航）、AppIcon、AppAvatar、CgOverlay（序章） |
| `web/src/legacy/` | 奶家争霸交互脚本 `game.js`（由 GamePage 壳组件动态 import） |
| `web/src/stores/` | `auth.ts`（登录态）、`chat.ts`（会话快照、SSE、未读角标与正在输入） |
| `web/src/router.ts` | 路由表、登录守卫与旧地址重定向 |
| `web/src/styles/` | `app.css`（简洁白色主题与桌面适配）、`admin.css`（管理后台）、认证 / 游戏 / 序章样式与字体子集 CSS |
| `web/public/assets/` | 图标、公版古画、自托管字体与序章视频 |
| `server/tests/engine.test.mjs` | 规则引擎自动化测试 |
| `scripts/e2e.mjs` | 新栈端到端浏览器验收脚本 |
| 旧栈文件（`server.mjs`、`src/*.mjs`、`public/*`、`scripts/cdp-*.mjs`） | 重构前实现，保留作参考，不再被启动脚本使用 |
| `docs/screenshots/` | 桌面端与手机端验收截图 |

## 素材与授权

- 字体：ZCOOL XiaoWei（站酷小薇）、Ma Shan Zheng（马善政楷书）、IM Fell English SC，均为 SIL Open Font License 1.1，来自 Google Fonts，已下载到 `web/public/assets/fonts/` 自托管。
- 图标：Game Icons（CC BY 3.0），通过 Iconify 获取并打包为 `web/public/assets/icons.svg`，门户首页仅加载其中 3 个图标的 `portal-icons.svg`。
- 古画：Cleveland Museum of Art Open Access（CC0）——《View of Venice》（1500 年木刻）、《Illuminated Manuscript Leaf》（约 1225–50 年）、《The Mystical Grapes》（约 1500 年挂毯）、《The Small Playing Cards》（1450–67 年）。
- 原 AI 生成的阵营位图已全部移除，界面不再依赖任何外部图片链接；国内访问无需加载境外资源。

## 原型边界

进行中的房间状态防抖写入 MySQL 便于重启恢复，对局结束立即删除数据库记录并广播关闭，内存保留约 3 分钟供查看结算后销毁；聊天只存内存，不落库；好友、群聊与私聊消息、已读游标同样落库，正在输入为进程内临时状态（多实例部署时需另行共享）。当前已实现账号注册（一次性邀请口令，账号登录 + 昵称展示）、访客免注册进入（不能上传头像）、登录态与管理后台（`/admin`，可管理用户账户与邀请口令），暂无观战模式、排行榜与永久房间；固定地图与数值平衡适合继续试玩调整。旧版零依赖实现仍保留在仓库根部，未被新的启动链路引用。
