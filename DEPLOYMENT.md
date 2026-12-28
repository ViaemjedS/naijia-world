# 免费公网部署

这个项目是单个 Node.js 进程，没有数据库和第三方依赖，使用 SSE 推送房间状态。最多约 10 人同时在线时，免费容器通常只需要 256–512 MB 内存。

## 推荐：Back4App Containers（无需银行卡）

Back4App Containers 的免费方案为 $0/月，不需要信用卡，包含 0.25 CPU、256 MB RAM、100 GB 流量、GitHub 自动部署和 Docker 容器。项目根目录已有 `Dockerfile`，可以直接部署。

1. 打开 <https://containers.back4app.com/>，使用 GitHub 登录。
2. 创建新的 Web Deployment App，连接 GitHub 仓库 `ViaemjedS/naijia-world`。
3. Branch 选择 `main`，Root 保持 `/`，平台会识别根目录的 `Dockerfile`。
4. 套餐选择 **Free**，不需要填写银行卡。
5. 点击部署并等待状态变为运行中。应用地址可以在 **Actions → URL** 中找到。

Dockerfile 已设置 `HOST=0.0.0.0`、`PORT=4173`，服务器会自动读取平台传入的 `PORT` 环境变量。若 Back4App 控制台要求手工填写端口，请填写 `4173`。

免费方案位于美国区域，适合小范围测试。免费额度和资源规格可能调整，请以 Back4App 控制台与定价页当前显示为准。

## 备选：Render Free

> 部分新 Render 账号即使选择 Free 也可能触发付款方式验证。如果出现 Add Card 弹窗且不允许跳过，请改用上面的 Back4App Containers。

Render 的免费 Web Service 可以通过 GitHub 仓库直接部署，支持 Node.js、SSE 和健康检查。仓库已包含 `render.yaml`，正常情况下不需要手工填写构建命令。

1. 把项目提交并推送到一个 GitHub 仓库。
2. 登录 Render，选择 **New → Blueprint**，连接这个仓库。
3. Render 会读取根目录的 `render.yaml`，确认服务为 `Free` 后点击部署。
4. 等待构建完成，访问分配到的 `https://*.onrender.com` 地址。
5. 访问 `https://你的域名/api/health`，看到 `{"ok":true,...}` 即表示服务正常。

也可以不使用 Blueprint，手动创建 Web Service：

| 配置项 | 值 |
|---|---|
| Runtime | Node |
| Region | Singapore（国内访问通常更近） |
| Build Command | `npm install --omit=dev` |
| Start Command | `node server.mjs` |
| Health Check Path | `/api/health` |
| Node Version | `22.15.0` 或更高 |
| Instance Type | Free |

## 立即临时上线（无需账号）

项目附带免费 HTTPS 隧道脚本，按 localhost.run、Pinggy 的顺序自动尝试，适合马上发给少量朋友测试：

```powershell
powershell -ExecutionPolicy Bypass -File scripts/start-public-tunnel.ps1
```

脚本会确认本地服务正在运行，在后台建立 SSH 隧道，并把公网 HTTPS 地址写入 `.runtime/public-urls.txt`。需要停止隧道时运行：

```powershell
powershell -ExecutionPolicy Bypass -File scripts/stop-public-tunnel.ps1
```

匿名免费隧道可能限速、轮换域名或自动到期，电脑休眠、断网或关闭 SSH 进程也会导致地址失效。到期或限速严重时重新运行启动脚本即可；它适合临时开黑，不适合作为长期固定官网。

### Render 免费方案的限制

- 免费实例在一段时间没有流量后会休眠，第一位访问者可能需要等待约 30–60 秒冷启动；有玩家保持 SSE 连接时通常不会休眠。
- 免费实例重启或重新部署时，内存中的房间会丢失。正在进行的对局会失效，需要重新创建房间。
- 免费实例有每月运行时长和带宽限制，具体额度以 Render 控制台当前显示为准。一个约 10 人的房间不会产生很高的 CPU 或流量消耗。
- 免费域名使用平台分配的 `onrender.com` 子域名；绑定自定义域名通常不是免费方案的必要条件。

## 备选方案

### Hugging Face Spaces（Docker）

项目根目录已有 `Dockerfile`，可以创建 Docker 类型的 Space 部署。适合演示和短期使用，不需要服务器运维；免费实例也可能休眠，平台环境与端口限制以 Space 设置为准。

### Oracle Cloud Always Free

Always Free 虚拟机可以长期运行且没有免费 PaaS 的休眠问题，最适合固定玩家群，但注册通常需要验证支付方式，创建 ARM 实例时也可能遇到容量不足。需要自行配置 Node 22、进程守护和 HTTPS 反向代理。

### Cloudflare Quick Tunnel（临时演示）

在自己的电脑上保持 `npm start` 运行，再执行：

```powershell
cloudflared tunnel --url http://localhost:4173
```

Cloudflare 会返回一个临时 HTTPS 地址，不需要付费或登录。它适合马上给朋友看，但电脑、网络或隧道进程停止后链接就会失效，而且临时隧道每次地址可能变化。

## 不建议直接使用 Vercel 或 Netlify Functions

当前房间状态保存在 Node 进程内存中，并通过 SSE 保持长连接。传统 Serverless Function 会按请求启动或销毁实例，也无法保证同一个房间始终落到同一实例。直接迁移会造成房间丢失、SSE 断开或不同玩家看到不同状态；如果以后要使用 Serverless，需要先把房间状态迁移到数据库或 Durable Object。

## 上线前检查

- 首次部署完成后先打开 `/api/health`，再创建房间、让两台设备加入并完成一个回合。
- 把带 `?room=房间码` 的地址发给朋友，朋友打开后会看到已预填的房间码。
- 免费实例休眠后旧房间不会恢复，建议约好时间再统一创建房间。
- 当前没有账号、聊天、限流和持久化存储，只适合小范围分享链接，不建议公开到大型社区。
