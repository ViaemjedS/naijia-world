#!/bin/sh
# 容器启动入口：同步 Prisma 表结构后启动服务
set -e

cd "$(dirname "$0")"

if [ -z "$DATABASE_URL" ]; then
  echo "[start] 缺少 DATABASE_URL，请先在平台的环境变量里配置 MySQL 连接串（mysql://用户:密码@主机:3306/库名）。" >&2
  exit 1
fi

echo "[start] 正在同步数据库表结构（prisma db push）…"
npm run db:deploy --silent

echo "[start] 启动奶家世界服务：http://${HOST:-0.0.0.0}:${PORT:-4173}"
exec node dist/index.js
