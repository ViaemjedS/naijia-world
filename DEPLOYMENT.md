# 部署说明

当前项目是「Express + Prisma + MySQL 后端 + Vue 3 前端」的前后端一体应用：构建后由同一个 Node 进程在 `4173` 端口同时提供页面与 `/api`。部署到容器平台（Back4App Containers、Render 等）时，**必须额外准备一个可公网访问的 MySQL 数据库**，因为容器只跑应用、不提供数据库；房间/好友/群聊/账号等数据都存在 MySQL 里。

> 根目录重构前的零依赖旧版（`server.mjs`、`src/`、`public/`）已归档，不再用于部署；`Dockerfile`、`render.yaml` 现在都按新架构编写。

## 一、部署前准备（三项）

| 变量 | 说明 |
|---|---|
| `DATABASE_URL` | MySQL 连接串，如 `mysql://用户:密码@主机:3306/库名`。数据库需提前建好空库（utf8mb4）。容器启动时会自动 `prisma db push` 建表。 |
| `SESSION_SECRET` | 会话签名密钥，**至少 32 位**；生产环境缺省会直接启动失败。可用 `openssl rand -hex 32` 生成。 |
| `HOST` / `PORT` | 容器内固定 `0.0.0.0` / `4173`（镜像里已设好；平台若要求填端口就填 `4173`）。 |

可选：`ADMIN_USERNAME`、`ADMIN_PASSWORD`（仅首次初始化管理员时生效；之后改密请用后台「修改密码」或 `npm run admin -- reset-password`）。

**没有 MySQL？** 可选：
- **TiDB Cloud Starter**（免费 5 GiB，MySQL 协议兼容，免绑卡）：创建实例后在 Connect 里复制连接信息，改成 `mysql://用户:密码@主机:4000/库名?sslaccept=strict`（TiDB 要求 TLS）。注意它兼容 MySQL 协议但不是 MySQL 本身，个别语法有差异。
- **已有的 MySQL 8**：本机 / 阿里云 RDS / 朋友的服务器等，只要 Back4App 容器能连上且放行 3306（或对应端口）入站。
- 免费 MySQL（Aiven 免费版已于 2026-12 下线、PlanetScale 无免费档）目前只剩 TiDB Cloud Starter、Raff、Railway 试用等小额度方案，长期稳定建议直接买一台香港轻量服务器自建（见第四节）。

## 二、Back4App Containers（Dockerfile）

仓库根目录的 `Dockerfile` 按新架构构建：`npm ci` → `prisma generate` → 构建前端与后端 → 以非 root 用户 `node` 运行；容器入口 `server/docker-entrypoint.sh` 会先执行 `prisma db push` 同步表结构，再启动 `node dist/index.js`。

1. 打开 <https://containers.back4app.com/> 用 GitHub 登录。
2. **New App → Deploy from GitHub**，授权并选择仓库 `ViaemjedS/naijia-world`。
3. 配置页：
   | 配置项 | 值 |
   |---|---|
   | Branch | `main` |
   | Root directory | `./` |
   | Build method | **Dockerfile**（自动识别） |
   | **Port** | **`4173`**（面板不会自动读 Dockerfile 的 EXPOSE，必须手动填） |
   | Health check | `/api/health` |
   | Plan | Free |
4. **Environment variables**（关键，缺一个都会启动失败）：
   - `DATABASE_URL` = 你的 MySQL 连接串
   - `SESSION_SECRET` = 至少 32 位的随机字符串
   - `HOST` = `0.0.0.0`、`PORT` = `4173`（镜像里已有，可省略）
5. 点击 **Deploy**。日志依次出现 `BUILDING IMAGE`、`LAUNCHING CONTAINER`，运行日志里看到：
   ```
   [start] 正在同步数据库表结构（prisma db push）…
   [start] 启动奶家世界服务：http://0.0.0.0:4173
   奶家世界（Express + Prisma + MySQL）已启动: http://0.0.0.0:4173
   ```
   即部署成功。用平台给的 `https://*.b4a.run` 地址打开 `/login`、`/api/health` 验证，管理后台在 `/admin`。

**常见失败原因**
- **部署失败 / 健康检查不通过**：看 Deployments 的构建日志和 Runtime Logs。`缺少 DATABASE_URL` = 没配环境变量；`P1001` / `Can't reach database server` = 连接串错或数据库未放行公网；`SESSION_SECRET` 过短会直接抛错退出；端口没填 `4173` 会卡在 launch/health。
- **构建失败**：确认没有把 `server/.env` 提交进仓库（连接信息只用平台环境变量），`package-lock.json` 已提交。
- **页面能开但登录/接口 500**：多半是数据库连上了但表没建成功，看运行日志里 `prisma db push` 的输出。

**免费容器注意**
- 免费规格约 0.25 CPU / 256 MB 内存，单实例运行；房间状态、正在输入、管理登录锁定等放在进程内存里，重启后房间丢失，无法水平扩容。
- 文件系统是临时的：用户上传的头像存在容器内 `server/storage/avatars`，**重新部署或容器重建后会丢**（账号、聊天等数据库数据不受影响）。想要头像持久，后续可接对象存储。
- 平台终止 TLS 后转发到容器，`http://` 与 `https://` 访问都以平台分配的 HTTPS 域名为准；Cookie 是否带 `Secure` 取决于平台是否转发 `X-Forwarded-Proto: https`，若登录状态异常请优先检查这一点。
- SSE 长连接（房间实时状态、聊天）在免费容器上可用，但长时间无流量/实例休眠后需重新进入房间。

**本地 Docker 验证**（本机装了 Docker 时）：
```bash
docker build -t naijia-world .
docker run --rm -p 4173:4173 \
  -e DATABASE_URL="mysql://用户:密码@主机:3306/库名" \
  -e SESSION_SECRET="至少32位随机字符串" \
  naijia-world
```

## 三、Render Blueprint（备选）

`render.yaml` 已按新架构更新：构建命令 `npm ci && npm run build`、启动命令 `npm start`，需要手动填写 `DATABASE_URL` 与 `SESSION_SECRET` 两个环境变量（标了 `sync: false`，不会存进仓库）。整体步骤仍是 **New → Blueprint → 选仓库 → 填环境变量 → Deploy**。注意 Render 免费实例同样会休眠，且需要外部 MySQL。

## 四、自建服务器（海外/香港轻量，推荐长期使用）

Back4App 免费容器 256 MB 内存 + 临时磁盘 + 外部免费数据库，只适合临时试玩。长期稳定建议用一台自己的轻量服务器（阿里云中国香港/印度尼西亚等海外地域免 ICP 备案），应用和 MySQL 放在同一台机器上，域名解析过去即可用 HTTPS。

**一键部署脚本**（Ubuntu 22.04/24.04，root 或 sudo 运行）：

```bash
ssh root@你的服务器IP
git clone --depth 1 https://github.com/ViaemjedS/naijia-world.git /opt/naijia-world
bash /opt/naijia-world/scripts/deploy-server.sh
# 如需自动申请 HTTPS（先把域名 A 记录指向服务器 IP，并在控制台防火墙放行 80/443）：
# DOMAIN=naijia.bond ALT_DOMAINS="www.naijia.bond" EMAIL=你的邮箱 bash /opt/naijia-world/scripts/deploy-server.sh
# 证书申请成功后脚本会把 Nginx 写成 80 跳转 HTTPS + 443 反向代理；之后重跑同一命令（或只带 DOMAIN）会保留 HTTPS 配置。
```

脚本会做这些事：内存不足 2G 时加 2G swap 并给 MySQL 减负 → 安装 Node 22、MySQL 8、Nginx → 拉取 `main` 分支到 `/opt/naijia-world` → 首次运行自动建库 `naijia_world`/用户 `naijia`，生成随机数据库密码与 `SESSION_SECRET` 写入 `server/.env`（`chmod 600`，不回显）→ `npm ci`、`prisma generate`、`npm run build`、`prisma db push` → 写 systemd 服务 `naijia-world.service`（`ExecStartPre` 自动同步表结构，异常自动重启）→ Nginx 反代 `127.0.0.1:4173`（SSE 路径关闭缓冲）→ 健康检查 `/api/health`。重复运行脚本即更新代码（保留 `server/.env` 与数据库）。

部署后：
- 访问 `http://服务器IP`（或配置好的 `https://域名`）即登录页；`/admin` 管理后台。首次管理员仍按 `ADMIN_USERNAME/ADMIN_PASSWORD` 或源码内置哈希初始化；忘记密码在服务器执行 `cd /opt/naijia-world && npm run admin -- reset-password`。
- HTTPS 证书由 Let's Encrypt（certbot）签发，保存在 `/etc/letsencrypt/live/<域名>/`，`certbot.timer` 每天自动检查续期（`certbot renew --dry-run` 可演练）；续期后执行 `systemctl reload nginx` 生效（certbot 的 nginx 插件部署时会自动 reload）。
- 控制台**防火墙**要放行入方向 TCP 22、80、443（不要放行 3306）。
- 常用运维：`systemctl status naijia-world`、`journalctl -u naijia-world -f`、`systemctl restart naijia-world`。
- 手动步骤等价于：装 Node 22 + MySQL 8、建库、写 `server/.env`（`DATABASE_URL`、`SESSION_SECRET`、`HOST=127.0.0.1`、`PORT=4173`，以及奶歌在线曲库需要的 `NETEASE_APP_ID`、`NETEASE_APP_SECRET`、`NETEASE_PRIVATE_KEY`）、`npm ci && npm run build && npm run db:push`、systemd/pm2 守护 `npm start`、Nginx 反代（SSE 关缓冲）并 certbot 申请证书。
- 奶歌在线曲库（网易云音乐开放平台）：在 `server/.env` 追加 `NETEASE_APP_ID` / `NETEASE_APP_SECRET` / `NETEASE_PRIVATE_KEY` 后 `systemctl restart naijia-world`。个人入驻默认拿到「云音乐-CLI版」应用（控制台没有单独的接口权限申请页），它的搜索 / 播放地址 / 歌词接口都要求登录用户令牌，所以**必须**在服务器终端 `cd /opt/naijia-world && npm run netease -- login` 用网易云 App 扫码登录；登录黑胶会员账号才能播会员曲目。令牌保存在 `/opt/naijia-world/server/storage/netease-auth.json`（0600，accessToken 约 1 天、自动用 refreshToken 续期，约 20 天不用需重新扫码）；`npm run netease -- status` 查看状态。也可把本机已登录的 `server/storage/netease-auth.json` 安全复制到服务器同路径（`chown naijia:naijia`、`chmod 600`）后重启服务。

## 五、上线前检查

- 先打开 `/api/health`，再注册/登录、进聊天、创建房间用两台设备跑一个回合。
- 立刻检查 `/admin` 能否用你设置的管理员口令登录；忘记密码在服务器上执行 `npm run admin -- reset-password`。
- 确认数据库已有账号表数据后再做重新部署测试，验证数据不丢；头像在免费容器上会丢属正常现象。
- 不要公开传播 `DATABASE_URL`、`SESSION_SECRET`、`NETEASE_PRIVATE_KEY`、网易云登录令牌与管理员口令；它们只放平台环境变量或服务器 `.env`，不进 Git。
