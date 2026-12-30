import { config } from './config.js';
import { disconnectPrisma, prisma } from './prisma.js';
import { createApp } from './app.js';
import { cleanOldRooms, flushAllRooms, pingRoomStreams } from './services/roomService.js';
import { pingSocialStreams } from './services/socialService.js';
import { ensureDefaultAdmin } from './services/adminService.js';
import { pruneRateLimits } from './lib/rateLimit.js';
import { pruneAdminGuard } from './lib/adminGuard.js';

async function bootstrap(): Promise<void> {
  await prisma.$connect();
  await ensureDefaultAdmin();
  const app = createApp();

  const server = app.listen(config.port, config.host, () => {
    console.log(`奶家世界（Express + Prisma + MySQL）已启动: http://${config.host}:${config.port}`);
    console.log(`数据目录（头像上传）: ${config.uploadDir}`);
    if (!config.isProd) console.log('开发模式：前端由 Vite 提供（默认 http://localhost:5173），API 通过代理转发到本服务。');
  });

  const timer = setInterval(() => {
    try {
      pingRoomStreams();
      pingSocialStreams();
    } catch {
      /* ignore ping failures */
    }
    pruneRateLimits();
    pruneAdminGuard();
    cleanOldRooms().catch((error) => console.warn('[rooms] 清理旧房间失败：', error));
  }, 20_000);
  timer.unref();

  async function shutdown(signal: string): Promise<void> {
    console.log(`收到 ${signal}，正在关闭服务…`);
    clearInterval(timer);
    server.close(() => {
      void flushAllRooms()
        .catch((error) => console.warn('[rooms] 关闭前刷新房间失败：', error))
        .finally(() => disconnectPrisma().finally(() => process.exit(0)));
    });
    setTimeout(() => process.exit(0), 5000).unref();
  }

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

void bootstrap().catch((error) => {
  console.error('[prisma] 数据库连接失败，请检查 server/.env 的 DATABASE_URL 与 MySQL 服务，并确认已执行 npm run db:push：', error);
  process.exit(1);
});
