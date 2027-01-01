import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { HttpError } from './lib/errors.js';
import { authRouter } from './routes/auth.js';
import { adminRouter } from './routes/admin.js';
import { roomsRouter } from './routes/rooms.js';
import { socialRouter } from './routes/social.js';
import { songsRouter } from './routes/songs.js';

export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  // 部署在反向代理 / 内网穿透隧道后：信任最近一层代理，使 req.ip 取到真实客户端地址
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  // 文本型响应统一 gzip（快照 / 消息列表等 JSON 体积可降 5–10 倍，慢网下明显提速）；
  // SSE 长连接与音频流必须跳过，避免缓冲导致事件延迟或 Range 失效。
  app.use(compression({
    threshold: 1024,
    filter: (req, res) => {
      const url = req.originalUrl || req.url || '';
      if (/\/events(?:\?|$)/.test(url) || url.startsWith('/api/songs/stream/')) return false;
      return compression.filter(req, res);
    },
  }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, now: Date.now() });
  });
  app.use('/api/auth', authRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/rooms', roomsRouter);
  app.use('/api/social', socialRouter);
  app.use('/api/songs', songsRouter);
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: '接口不存在。' });
  });

  if (config.isProd) {
    app.use(express.static(config.webDist, {
      index: false,
      setHeaders(res, filePath) {
        const base = path.basename(filePath);
        if (/[/\\]assets[/\\].+-[A-Za-z0-9_-]{8}\.(?:js|css)$/.test(filePath)) {
          // Vite 输出的带内容哈希的分包：一年不可变缓存
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (/\.(?:mp3|m4a|ogg|wav)$/i.test(base)) {
          // 奶歌内置音频：30 天缓存，支持 Range 拖动播放
          res.setHeader('Cache-Control', 'public, max-age=2592000');
        } else if (base.toLowerCase().endsWith('.woff2')) {
          // opt/ 下的字体切片文件名自带内容哈希（mashan-title-71599232.woff2 等）：
          // 内容变更必然换文件名，可放心一年不可变缓存，避免重复访问重新下载几百 KB 字体
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (/\.(?:mp4|webp|jpe?g|png|svg)$/i.test(base)) {
          // public/ 下原样拷贝的视频、古画与图标（文件名不含哈希，内容可能被替换）：缓存 7 天
          res.setHeader('Cache-Control', 'public, max-age=604800');
        } else {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    }));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(config.webDist, 'index.html'));
    });
  }

  app.use((_req, res) => {
    res.status(404).json({ error: '页面不存在' });
  });

  // 统一错误处理：HttpError → 对应状态码；JSON 解析失败 → 400；其余 → 500
  app.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    if (error instanceof HttpError) {
      res.status(error.status).json({ error: error.message, ...(error.details ?? {}) });
      return;
    }
    if (error instanceof SyntaxError && 'body' in error) {
      res.status(400).json({ error: '请求格式不是有效的 JSON。' });
      return;
    }
    const bodyError = error as { type?: string; status?: number };
    if (bodyError?.type === 'entity.too.large') {
      res.status(413).json({ error: '请求内容过大。' });
      return;
    }
    console.error('[server] 未处理的错误：', error);
    res.status(500).json({ error: '服务器处理请求失败。' });
  });

  return app;
}
