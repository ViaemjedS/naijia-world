# 奶家世界 生产镜像：Express + Prisma + MySQL 后端，同时托管构建后的 Vue 前端
FROM node:22-alpine

WORKDIR /app
RUN apk add --no-cache openssl

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4173

# 先安装依赖（利用 Docker 层缓存）
COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY web/package.json ./web/package.json
RUN npm ci

# 再拷贝源码，生成 Prisma Client 并构建前端与服务端
COPY server ./server
COPY web ./web
RUN npm run generate -w server \
    && npm run build \
    && mkdir -p server/storage/avatars \
    && chown -R node:node /app

USER node

EXPOSE 4173

# 启动前先同步表结构（prisma db push），再拉起服务；需要外部 MySQL（DATABASE_URL）
CMD ["sh", "./server/docker-entrypoint.sh"]
