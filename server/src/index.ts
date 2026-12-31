import net from 'node:net';
import { config } from './config.js';
import { disconnectPrisma, prisma } from './prisma.js';
import { createApp } from './app.js';
import { cleanOldRooms, flushAllRooms, pingRoomStreams } from './services/roomService.js';
import { pingSocialStreams } from './services/socialService.js';
import { ensureDefaultAdmin } from './services/adminService.js';
import { cleanStaleGuests } from './services/guestService.js';
import { prewarmSongSearch } from './services/musicService.js';
import { pruneRateLimits } from './lib/rateLimit.js';
import { pruneAdminGuard } from './lib/adminGuard.js';

// 海外服务器访问境内接口 / CDN 时 TCP 建连常需 300–400ms，超过 Node 全局 fetch（undici）默认 250ms 的
// 单地址尝试超时，会偶发 ETIMEDOUT（对外表现为「连接失败」）。这里统一放宽到 3 秒。
if (typeof net.setDefaultAutoSelectFamilyAttemptTimeout === 'function') {
  net.setDefaultAutoSelectFamilyAttemptTimeout(3000);
}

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

  // 闲置访客账号清理：启动时执行一次，之后每 30 分钟检查一次
  const sweepGuests = (): void => {
    cleanStaleGuests()
      .then((removed) => {
        if (removed > 0) console.log(`[guests] 已清理 ${removed} 个闲置访客账号`);
      })
      .catch((error) => console.warn('[guests] 清理访客账号失败：', error));
  };
  sweepGuests();
  const guestTimer = setInterval(sweepGuests, 30 * 60_000);
  guestTimer.unref();

  // 奶歌搜索预热：启动后后台串行预热常见搜索词，之后每 15 分钟补一次过期缓存
  const warmSearch = (): void => {
    prewarmSongSearch()
      .then(() => console.log('[songs] 常见搜索词已预热'))
      .catch((error) => console.warn('[songs] 预热搜索失败：', error));
  };
  setTimeout(warmSearch, 1500).unref();
  const searchWarmTimer = setInterval(warmSearch, 15 * 60_000);
  searchWarmTimer.unref();

  async function shutdown(signal: string): Promise<void> {
    console.log(`收到 ${signal}，正在关闭服务…`);
    clearInterval(timer);
    clearInterval(guestTimer);
    clearInterval(searchWarmTimer);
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
