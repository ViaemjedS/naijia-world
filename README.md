# 奶家世界

奶家世界是一个中世纪幻想互动游戏厅，首部作品《奶家争霸》是一款 2–4 人在线阵营策略游戏。玩家从奶龙、牛门、鼠门、梨门中选择阵营，在前三回合和平拓荒、发展专属机制并派遣使者结盟；战争解禁后争夺圣所，或撑到终局按领地、圣所和首都计分。

![奶家世界桌面端对局界面](docs/screenshots/game-desktop.jpg)

<p>
  <img src="docs/screenshots/game-desktop-drawer.jpg" width="49%" alt="桌面端点开据点后的部署抽屉">
  <img src="docs/screenshots/game-mobile-drawer.jpg" width="24%" alt="手机端点开据点后的部署抽屉">
  <img src="docs/screenshots/game-tactics-mobile.jpg" width="24%" alt="手机端生肖手牌">
</p>

## 奶家世界门户与《奶家争霸》

网站分为两层：`/` 是轻量的 **奶家世界** 门户首页，展示游戏厅与《奶家争霸》入口；`/game.html` 是独立的 **奶家争霸** 游戏页（游戏入口、房间大厅、对局与结算）。门户首页只加载 `portal.js`、`portal.css`、`cg.css` 与门户图标，**完全不加载** `app.js`、`styles.css`、`medieval.css`，也不会创建游戏 DOM、渲染 25 个地图据点或连接 SSE。点击「进入《奶家争霸》」后才按需加载游戏资源。

- 代码体积：门户代码 + 样式 + 图标约 32 KB（gzip 约 11 KB），游戏包约 332 KB（gzip 约 95 KB），首页未启动游戏时的代码量约轻 **10 倍**。
- 服务端对 HTML / CSS / JS / SVG 启用 gzip 压缩，静态字体与古画本地缓存，视频使用 Range 分段传输。
- 门户「立即试玩」直达 `/game.html?demo=1`，自动创建演示房间进入选阵营；旧邀请链接 `/?room=XXXXX` 会自动跳转到 `/game.html?room=XXXXX`。

<p>
  <img src="docs/screenshots/portal-desktop.jpg" width="62%" alt="奶家世界门户首页">
  <img src="docs/screenshots/portal-mobile.jpg" width="24%" alt="手机端奶家世界门户首页">
</p>

## 启动

需要 Node.js 22 或更高版本，不需要安装任何第三方依赖。

```powershell
npm start
```

浏览器打开 <http://localhost:4173> 进入奶家世界门户首页；游戏页面为 <http://localhost:4173/game.html>。

免费上线到公网请查看 [DEPLOYMENT.md](DEPLOYMENT.md)。推荐使用无需银行卡的 Back4App Containers；仓库同时包含 Dockerfile 和 Render 免费蓝图。

- **立即试玩**：自动用 AI 补齐 2–4 人席位。
- **真人联机**：创建房间后发送 5 位房间码或邀请链接。同一浏览器可用两个标签页分别加入，每个标签页拥有独立席位。
- **局域网联机**：服务监听 `0.0.0.0:4173`，同一网络的设备可访问 `http://你的主机IP:4173`。

## 开场 CG 序章

开场 CG 只在 **奶家世界门户首页**（`/`）触发，进入 `/game.html` 游戏页或通过邀请链接直达游戏时不会播放。CG 保持中世纪神秘风格：全屏暗色手抄本底纹、蜡封与金色画框，每次从两段 12 秒序章视频中随机选播一段。视频自动播放；若浏览器拦截有声自动播放，会自动静音继续播放，并提供「开启声音」按钮。右下角可随时「跳过序章」（Esc 同样有效），播放完毕自动淡出并进入门户首页。视频通过服务端 HTTP Range 分段流式传输，并在关闭后释放视频源。

<p>
  <img src="docs/screenshots/cg-desktop.jpg" width="62%" alt="桌面端开场 CG">
  <img src="docs/screenshots/cg-mobile.jpg" width="24%" alt="手机端开场 CG">
</p>

## 移动端体验

对局界面以地图为主体：进入对局时只显示整屏战场与底部一条细栏（行动点、粮草、能量、部署、手牌、聊天、结束回合）。点击任意据点后，部署抽屉才会滑出——手机端为底部半屏抽屉，电脑端为右侧卷轴抽屉；点击空白地图或关闭按钮即可收起。十二生肖、战报、势力与聊天同样按需从底栏或抽屉页签展开。

手机端顶栏压缩为两行：第一行只留纹章、回合徽章与三个操作按钮；第二行是三位领主的纹章名牌（资源收进抽屉，不挤占地图）。地图画布为 1100×780，可上下左右自由拖动并带惯性与自动定位；电脑端 1440×960 直接完整显示整张 25 据点地图，无需拖动。弹窗与抽屉针对 360–390px 宽度重新排版，页面无横向或纵向溢出。

<p>
  <img src="docs/screenshots/home-mobile.jpg" width="24%" alt="手机首页">
  <img src="docs/screenshots/game-mobile.jpg" width="24%" alt="手机对局默认纯地图">
  <img src="docs/screenshots/game-mobile-drawer.jpg" width="24%" alt="手机点击据点展开部署">
  <img src="docs/screenshots/rules-mobile.jpg" width="24%" alt="手机规则弹窗">
</p>

## 当前已实现

- 门户与游戏分离：`/` 为奶家世界门户，`/game.html` 为奶家争霸游戏页；首页不加载任何游戏 JS/CSS/DOM，点击入口后才按需加载游戏包。
- 演出与性能：开门户首页时才触发开场 CG 序章（随机两段 12 秒视频之一，自动播放、静音回退、声音开关、进度条、跳过与 Esc、播完自动淡出）；服务端启用 gzip 与 MP4 Range，进入游戏前不初始化地图与联机状态。
- 中世纪手抄本视觉：深胡桃木桌面、羊皮纸与泥金手抄本底纹、蜡封纹章、盾形据点、墨线虚线道路、地图卷轴题签与罗盘；首页主视觉使用 1500 年木刻古地图《威尼斯鸟瞰图》。
- 四阵营纹章系统：奶龙、牛门、鼠门、梨门分别以龙首、牛角、鼠与梨的线描纹章呈现，用于首页、选阵营、对局顶栏、聊天头像、结算与规则面板；界面图标统一使用 Game Icons 线描图标，不再使用 emoji 或 AI 位图。
- 点击据点才展开部署：默认只显示地图与底栏；点击据点后手机端底部弹出抽屉、电脑端右侧滑出卷轴抽屉；点击空白地图或关闭按钮收起。地图可切换隐藏次要地名，选中与可攻击据点始终显示全名；外交提议与部署清单默认折叠为单行摘要，点击展开；当前不可用的操作按钮不再占位。
- 局部刷新提速：安排/移除指令、切换页签、聊天与选牌不再重绘整张地图，仅在需要时刷新地图层；浏览器回归脚本会断言聊天时地图 DOM 未被重建。
- 2、3、4 人房间与 25 据点均衡地图（960×680 四境对称构图），圣所数量随人数调整。
- 12 回合流程（2 人为 10 回合），前 3 回合禁止互相进攻。
- 粮仓决定行动点：每回合开始时 0–3 粮为 2 点、4–7 粮为 3 点、8–11 粮为 4 点、12 粮以上为 5 点；当回合内锁定，花粮会影响下一回合的行动点。
- 四阵营差异化玩法：奶龙哺育、牛门牛角冲阵、鼠门地道与搬运、梨门三条流派研习。
- 隐藏十二生肖手牌：开局 2 张、每回合抽 1 张、最多保留 3 张，每回合可免费打出 1 张。子鼠穿隙、丑牛镇岳、寅虎破阵、卯兔脱兔、辰龙君临、巳蛇蜕皮、午马奔袭、未羊献祭、申猴变化、酉鸡司晨、戌狗守夜、亥猪丰食各有独立效果；对手只能看到剩余手牌数量。
- 使者系统：互不侵犯、贸易协定、正式同盟、解除同盟预告。
- 房间内简易聊天：消息只保存在当前房间内存中，不写入磁盘，新开一局或服务重启后自动清空。
- 确定性战斗、多军争抢处理、鼠门地道撤退、圣所连胜与终局计分。
- 每回合结束后的结算报告：明确展示本回合战报、所有玩家新资源与据点变化，再由玩家进入下一回合。
- 单人 AI 补位、手机一屏布局、事件战报、聊天局部更新与断线期间自动重连。
- 服务端权威结算和 SSE 实时房间推送。

## 验收

```powershell
npm test
```

规则引擎测试覆盖和平期、战斗、四阵营能力、外交、AI 合法指令、完整 AI 对局与终局计分。

服务启动后，还可以用两位模拟玩家验收房间 API：

```powershell
node scripts/api-smoke.mjs
```

浏览器验收脚本位于 `scripts/`：`cdp-cg.mjs`（门户首页 CG 播放与随机选片、跳过、播完关闭、Range 响应、首页不加载游戏资源、游戏页无 CG、`/?room=` 跳转与 `demo=1` 试玩）、`cdp-visual.mjs`（游戏页视觉与布局）、`cdp-fixes.mjs`（手机交互）、`cdp-smoke.mjs`（桌面流程）、`cdp-finish.mjs`（整局终局）。

视觉验收覆盖 1440×960 桌面端、390×844 与 360×800 手机端；两个手机视口均确认无页面横向溢出、无纵向滚动溢出，顶栏、地图、底栏完整落在一屏内。手机端交互回归还会验证：初始仅显示地图、点击据点展开部署抽屉、地图四向拖动、地名显隐、部署清单与外交提议折叠、聊天局部更新、生肖页签出牌、回合结算；电脑端验证整张地图 25 个据点完整可见且无溢出。

## 目录

| 路径 | 说明 |
|---|---|
| `server.mjs` | HTTP 服务、房间 API、SSE 推送与静态文件服务 |
| `src/engine.mjs` | 地图、规则校验、战斗、外交、AI 与胜负结算 |
| `public/assets/icons.svg` | 游戏页 Game Icons 线描图标精灵 |
| `public/assets/portal-icons.svg` | 门户首页 3 个图标的迷你精灵 |
| `public/assets/art/` | 公版古画：木刻地图、手抄本底纹、挂毯与纸牌 |
| `public/assets/fonts/` | 本地自托管开源字体与子集 CSS |
| `public/index.html` | 奶家世界门户首页（轻量，仅门户 + CG） |
| `public/portal.css` / `public/portal.js` | 门户首页样式与 CG 播放逻辑 |
| `public/game.html` | 奶家争霸游戏页：游戏入口、大厅、对局与弹窗容器 |
| `public/styles.css` | 游戏页基础布局与响应式样式（仅游戏页加载） |
| `public/medieval.css` | 游戏页中世纪视觉层、图标、纹章、底栏与抽屉样式（仅游戏页加载） |
| `public/cg.css` | 开场 CG 序章弹层样式 |
| `public/assets/video/` | 两段开场 CG 视频（只在门户首页随机播放其一） |
| `public/app.js` | 奶家争霸游戏逻辑（仅 `game.html` 加载） |
| `tests/engine.test.mjs` | 规则引擎自动化测试 |
| `scripts/` | 联机与浏览器验收脚本 |
| `docs/screenshots/` | 桌面端与手机端验收截图 |

## 素材与授权

- 字体：ZCOOL XiaoWei（站酷小薇）、Ma Shan Zheng（马善政楷书）、IM Fell English SC，均为 SIL Open Font License 1.1，来自 Google Fonts，已下载到 `public/assets/fonts/` 自托管。
- 图标：Game Icons（CC BY 3.0），通过 Iconify 获取并打包为 `public/assets/icons.svg`，门户首页仅加载其中 3 个图标的 `portal-icons.svg`。
- 古画：Cleveland Museum of Art Open Access（CC0）——《View of Venice》（1500 年木刻）、《Illuminated Manuscript Leaf》（约 1225–50 年）、《The Mystical Grapes》（约 1500 年挂毯）、《The Small Playing Cards》（1450–67 年）。
- 原 AI 生成的阵营位图已全部移除，界面不再依赖任何外部图片链接；国内访问无需加载境外资源。

## 原型边界

房间与对局状态保存在当前 Node 进程内存中，重启服务会清空所有房间。当前没有账号系统、观战模式、排行榜和永久房间；固定地图与数值平衡也适合在下一轮试玩后继续调整。
