#!/usr/bin/env bash
# 奶家世界 · Ubuntu 22.04/24.04 云服务器一键部署脚本
# 用法（root 或 sudo）：
#   bash scripts/deploy-server.sh
# 可选环境变量：
#   DOMAIN=naijia.bond EMAIL=you@example.com bash scripts/deploy-server.sh
#   DOMAIN=naijia.bond ALT_DOMAINS="www.naijia.bond" EMAIL=you@example.com bash scripts/deploy-server.sh
#   已有证书时重跑脚本会直接保留 HTTPS 配置，不会退回纯 HTTP；证书自动续期由 certbot.timer 负责。
# 说明：安装 Node 22、MySQL 8、Nginx；首次运行自动建库建账号并生成 server/.env（随机密码，不回显）；
#       部署目录默认 /opt/naijia-world，服务由 systemd 守护（naijia-world.service），内部监听 127.0.0.1:4173。
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/ViaemjedS/naijia-world.git}"
BRANCH="${BRANCH:-main}"
APP_DIR="${APP_DIR:-/opt/naijia-world}"
APP_USER="${APP_USER:-naijia}"
DB_NAME="${DB_NAME:-naijia_world}"
DB_USER="${DB_USER:-naijia}"
DOMAIN="${DOMAIN:-}"
ALT_DOMAINS="${ALT_DOMAINS:-}"
EMAIL="${EMAIL:-}"

if [ "$(id -u)" -ne 0 ]; then
  echo "请用 root 或 sudo 运行本脚本。" >&2
  exit 1
fi

log() { echo -e "\n==> $*"; }

# ---------- 1. 低内存自动加 2G swap ----------
MEM_MB="$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo)"
if [ "$MEM_MB" -lt 2000 ] && [ ! -f /swapfile ]; then
  log "检测到内存 ${MEM_MB}MB，创建 2G swap"
  fallocate -l 2G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# ---------- 2. 安装基础软件 ----------
log "安装系统依赖（git / nginx / mysql-server / node 22）"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y ca-certificates curl git openssl nginx mysql-server

NEED_NODE=1
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -v | sed 's/^v//' | cut -d. -f1)"
  if [ "$NODE_MAJOR" -ge 22 ]; then NEED_NODE=0; fi
fi
if [ "$NEED_NODE" -eq 1 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
systemctl enable --now mysql

# 低内存时给 MySQL 减负
if [ "$MEM_MB" -lt 2000 ] && [ ! -f /etc/mysql/mysql.conf.d/zz-naijia.cnf ]; then
  cat > /etc/mysql/mysql.conf.d/zz-naijia.cnf <<'EOF'
[mysqld]
innodb_buffer_pool_size = 96M
performance_schema = OFF
max_connections = 50
EOF
  systemctl restart mysql
fi

# ---------- 3. 获取代码 ----------
log "获取项目代码到 ${APP_DIR}"
# 仓库首次构建后会 chown 给运行用户 APP_USER；root 再次更新代码时需声明 safe.directory，否则 git 报 dubious ownership
git config --global --add safe.directory "${APP_DIR}" 2>/dev/null || true
if [ -d "${APP_DIR}/.git" ]; then
  git -C "${APP_DIR}" fetch origin "${BRANCH}"
  git -C "${APP_DIR}" reset --hard "origin/${BRANCH}"
else
  mkdir -p "${APP_DIR}"
  git clone --branch "${BRANCH}" "${REPO_URL}" "${APP_DIR}"
fi

# ---------- 4. 创建运行用户与数据库 ----------
id -u "${APP_USER}" >/dev/null 2>&1 || useradd --system --home-dir "${APP_DIR}" --shell /usr/sbin/nologin "${APP_USER}"

ENV_FILE="${APP_DIR}/server/.env"
if [ ! -f "${ENV_FILE}" ]; then
  log "首次部署：创建数据库 ${DB_NAME}、用户 ${DB_USER} 与 server/.env（随机密码，不会显示）"
  DB_PASS="$(openssl rand -hex 16)"
  mysql -e "CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
  mysql -e "CREATE USER IF NOT EXISTS '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASS}'; ALTER USER '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASS}'; GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'localhost'; FLUSH PRIVILEGES;"
  cat > "${ENV_FILE}" <<EOF
DATABASE_URL="mysql://${DB_USER}:${DB_PASS}@127.0.0.1:3306/${DB_NAME}"
PORT=4173
HOST=127.0.0.1
SESSION_SECRET="$(openssl rand -hex 32)"
UPLOAD_DIR=storage/avatars
EOF
  chmod 600 "${ENV_FILE}"
else
  log "检测到已有 server/.env，保留原配置（数据库连接与密钥不变）"
  chmod 600 "${ENV_FILE}"
fi

# ---------- 5. 构建 ----------
log "安装依赖并构建前后端"
chown -R "${APP_USER}:${APP_USER}" "${APP_DIR}"
run_app() {
  sudo -u "${APP_USER}" env HOME="${APP_DIR}" bash -c "cd '${APP_DIR}' && $1"
}
run_app "npm ci"
run_app "npm run generate -w server"
run_app "npm run build"
mkdir -p "${APP_DIR}/server/storage/avatars"
chown -R "${APP_USER}:${APP_USER}" "${APP_DIR}/server/storage"

log "同步数据库表结构（prisma db push）"
run_app "npm run db:push"

# ---------- 6. systemd 服务 ----------
log "写入并启动 systemd 服务 naijia-world.service"
cat > /etc/systemd/system/naijia-world.service <<EOF
[Unit]
Description=Naijia World (Express + Prisma + MySQL)
After=network-online.target mysql.service
Wants=network-online.target

[Service]
Type=simple
User=${APP_USER}
Group=${APP_USER}
WorkingDirectory=${APP_DIR}/server
Environment=HOME=${APP_DIR}
ExecStartPre=/usr/bin/npm run db:deploy --silent
ExecStart=/usr/bin/npm start
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable naijia-world >/dev/null
systemctl restart naijia-world

# ---------- 7. Nginx 反向代理（含 SSE 不缓冲；已有证书时直接写 HTTPS，重跑不丢配置） ----------
if [ -n "${DOMAIN}" ]; then
  SERVER_NAMES="${DOMAIN}${ALT_DOMAINS:+ ${ALT_DOMAINS}}"
  CERT_DIR="/etc/letsencrypt/live/${DOMAIN}"
else
  SERVER_NAMES="_"
  CERT_DIR=""
fi

write_nginx_conf() {
  local ssl_block=""
  if [ -n "${CERT_DIR}" ] && [ -f "${CERT_DIR}/fullchain.pem" ]; then
    ssl_block="    ssl_certificate ${CERT_DIR}/fullchain.pem;
    ssl_certificate_key ${CERT_DIR}/privkey.pem;"
    if [ -f /etc/letsencrypt/options-ssl-nginx.conf ]; then
      ssl_block="${ssl_block}
    include /etc/letsencrypt/options-ssl-nginx.conf;"
    fi
    if [ -f /etc/letsencrypt/ssl-dhparams.pem ]; then
      ssl_block="${ssl_block}
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;"
    fi
  fi

  if [ -n "${ssl_block}" ]; then
    log "写入 Nginx 配置（80 跳转 HTTPS + 443 反向代理）"
    cat > /etc/nginx/sites-available/naijia-world <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name ${SERVER_NAMES};
    return 301 https://\$host\$request_uri;
}

server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name ${SERVER_NAMES};

${ssl_block}

    client_max_body_size 8m;

    location / {
        proxy_pass http://127.0.0.1:4173;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 60s;
    }

    # SSE 长连接（房间实时状态、聊天推送、奶歌事件）：关闭缓冲与缓存
    location ~ ^/api/(social/events|rooms/[^/]+/events|songs/events) {
        proxy_pass http://127.0.0.1:4173;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_buffering off;
        proxy_cache off;
        gzip off;
        proxy_read_timeout 3600s;
    }
}
EOF
  else
    log "写入 Nginx 配置（HTTP，尚未申请证书）"
    cat > /etc/nginx/sites-available/naijia-world <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name ${SERVER_NAMES};

    client_max_body_size 8m;

    location / {
        proxy_pass http://127.0.0.1:4173;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 60s;
    }

    # SSE 长连接（房间实时状态、聊天推送、奶歌事件）：关闭缓冲与缓存
    location ~ ^/api/(social/events|rooms/[^/]+/events|songs/events) {
        proxy_pass http://127.0.0.1:4173;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_buffering off;
        proxy_cache off;
        gzip off;
        proxy_read_timeout 3600s;
    }
}
EOF
  fi

  rm -f /etc/nginx/sites-enabled/default
  ln -sf /etc/nginx/sites-available/naijia-world /etc/nginx/sites-enabled/naijia-world
  nginx -t
  systemctl reload nginx
}

write_nginx_conf

# ---------- 8. 检查服务 ----------
sleep 2
if ! curl -fsS -m 5 http://127.0.0.1:4173/api/health; then
  echo
  echo "服务未能在预期时间内响应，最近日志：" >&2
  journalctl -u naijia-world -n 30 --no-pager >&2 || true
  exit 1
fi
echo

# ---------- 9. 可选 HTTPS（仅在没有证书时申请；已有证书时重跑脚本会保留 HTTPS） ----------
if [ -n "${DOMAIN}" ] && [ ! -f "${CERT_DIR}/fullchain.pem" ]; then
  if [ -n "${EMAIL}" ]; then
    log "申请 HTTPS 证书（${SERVER_NAMES}）"
    apt-get install -y certbot python3-certbot-nginx
    CERTBOT_ARGS=()
    for d in ${SERVER_NAMES}; do
      CERTBOT_ARGS+=(-d "${d}")
    done
    if certbot --nginx "${CERTBOT_ARGS[@]}" --non-interactive --agree-tos -m "${EMAIL}" --redirect; then
      # 证书就绪后按统一模板重写 Nginx 配置（80 跳 443 + SSE 反代），保证与手工配置一致
      write_nginx_conf
    else
      echo "证书申请失败：请确认域名已解析到本机公网 IP、控制台防火墙已放行 80/443 后再执行：certbot --nginx -d ${DOMAIN} --redirect"
    fi
  else
    echo "未提供 EMAIL，跳过证书申请；可运行：certbot --nginx -d ${SERVER_NAMES} --redirect"
  fi
fi

PUBLIC_IP="$(curl -fsS -m 5 https://api.ipify.org 2>/dev/null || echo '<服务器公网IP>')"
echo
echo "================ 部署完成 ================"
if [ -n "${DOMAIN}" ] && [ -n "${CERT_DIR}" ] && [ -f "${CERT_DIR}/fullchain.pem" ]; then
  echo "访问地址：https://${DOMAIN}（HTTP 自动跳转 HTTPS）"
elif [ -n "${DOMAIN}" ]; then
  echo "访问地址：http://${DOMAIN}（尚未配置 HTTPS，提供 DOMAIN 与 EMAIL 重跑脚本可自动申请证书）"
else
  echo "访问地址：http://${PUBLIC_IP}"
fi
echo "管理后台：/admin    健康检查：/api/health"
echo "服务状态：systemctl status naijia-world"
echo "查看日志：journalctl -u naijia-world -f"
echo "注意：阿里云控制台「防火墙」需放行入方向 TCP 80、443（SSH 22）"
echo "域名解析：把域名的 A 记录指向 ${PUBLIC_IP}，再运行："
echo "  DOMAIN=你的域名 ALT_DOMAINS=\"www.你的域名\" EMAIL=你的邮箱 bash scripts/deploy-server.sh"
echo "=========================================="
