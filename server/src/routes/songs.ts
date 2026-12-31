import { Readable } from 'node:stream';
import { Router } from 'express';
import { requireAuth } from '../services/authService.js';
import { tooMany } from '../lib/errors.js';
import { tooManyAttempts } from '../lib/rateLimit.js';
import * as songs from '../services/songService.js';
import { resolveProxyUpstream } from '../services/musicService.js';

export const songsRouter = Router();

/** 轻量时钟校准（无需登录，避免每次 ping 都查会话）。 */
songsRouter.get('/ping', (_req, res) => {
  res.json({ now: Date.now() });
});

songsRouter.use(requireAuth);
songsRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

songsRouter.get('/catalog', (_req, res) => {
  res.json({ songs: songs.songCatalog() });
});

songsRouter.get('/search', async (req, res) => {
  if (tooManyAttempts(req, 'song-search', 90, 5 * 60 * 1000)) throw tooMany('搜索太频繁了，请稍后再试。');
  const query = String(req.query.q ?? '');
  res.json(await songs.searchSongs(query));
});

/** 网易云音乐开放平台账号状态（登录昵称 / VIP 是否生效），用于房间内提示可播范围。 */
songsRouter.get('/account', (_req, res) => {
  res.json({ account: songs.getSongAccount() });
});

songsRouter.get('/track/:songId', async (req, res) => {
  res.json({ song: await songs.getSongTrack(req.params.songId) });
});

songsRouter.get('/invites', (req, res) => {
  res.json({ invites: songs.getInvites(req.user!.id) });
});

songsRouter.post('/invites/:id/dismiss', async (req, res) => {
  res.json(await songs.dismissInvite(req.user!.id, req.params.id));
});

/** 用户级 SSE 总线：同时推送待处理邀请与当前所在房间的状态/聊天/关闭事件。 */
songsRouter.get('/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(': connected\n\n');
  songs.subscribeSongUser(req.user!.id, res);
});

/** 解析当前曲目的官方播放直连地址（网易云音乐开放平台），失败时抛错并带中文原因，由前端提示或切服务端代理。 */
songsRouter.get('/audio/:songId', async (req, res) => {
  const songId = String(req.params.songId || '');
  const force = req.query.force === '1';
  const result = await songs.resolveSongAudio(songId, { force });
  res.json({
    url: result?.url || null,
    kind: result?.kind || null,
    source: result?.source || null,
    songId: result?.songId || songId,
    proxyUrl: `/api/songs/stream/${encodeURIComponent(songId)}`,
  });
});

/** 外部音源代理：Range 透传，链接过期/失败时自动重新解析，不落盘、不暴露源地址。 */
songsRouter.get('/stream/:songId', async (req, res) => {
  const { songId } = songs.getStreamTarget(req.params.songId);
  const range = typeof req.headers.range === 'string' ? req.headers.range : '';
  const controller = new AbortController();
  let upstream: Response | null = null;
  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const target = await resolveProxyUpstream(songId, attempt > 0);
        if (!target) continue;
        const headers: Record<string, string> = { ...target.headers, Accept: '*/*' };
        if (range) headers.Range = range;
        const response = await fetch(target.url, { headers, signal: controller.signal });
        if (response.status === 200 || response.status === 206) {
          upstream = response;
          break;
        }
        try {
          await response.body?.cancel();
        } catch {
          /* ignore */
        }
      } catch (error) {
        if (controller.signal.aborted) break;
        const e = error as Error & { cause?: { code?: string } };
        console.warn(`[songs] 代理音频上游失败（${songId} 第 ${attempt + 1} 次）: ${e?.cause?.code || ''} ${e?.message || ''}`);
      }
    }
    if (!upstream) {
      res.status(502).json({ error: '音频加载失败，请稍后重试。' });
      return;
    }
    res.status(upstream.status);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'audio/mpeg');
    const length = upstream.headers.get('content-length');
    if (length) res.setHeader('Content-Length', length);
    const contentRange = upstream.headers.get('content-range');
    if (contentRange) res.setHeader('Content-Range', contentRange);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=600');
    if (!upstream.body) {
      res.end();
      return;
    }
    const body = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]);
    const onClose = () => {
      controller.abort();
      body.destroy();
    };
    res.on('close', onClose);
    body.on('error', () => {
      try {
        res.end();
      } catch {
        /* ignore */
      }
    });
    body.pipe(res);
  } catch (error) {
    controller.abort();
    if (!res.headersSent) {
      res.status(502).json({ error: '音频加载失败，请稍后重试。' });
    } else {
      try {
        res.end();
      } catch {
        /* ignore */
      }
    }
    void error;
  }
});

songsRouter.post('/rooms', async (req, res) => {
  if (tooManyAttempts(req, 'song-room-create', 12, 10 * 60 * 1000)) throw tooMany('创建房间太频繁了，请稍后再试。');
  const result = await songs.createSongRoom(req.user!, req.body?.name);
  res.status(201).json(result);
});

songsRouter.post('/rooms/:code/join', async (req, res) => {
  if (tooManyAttempts(req, 'song-room-join', 120, 10 * 60 * 1000)) throw tooMany('加入房间太频繁了，请稍后再试。');
  res.json(await songs.joinSongRoom(req.user!, req.params.code));
});

songsRouter.post('/rooms/:code/leave', async (req, res) => {
  res.json(await songs.leaveSongRoom(req.user!, req.params.code));
});

songsRouter.post('/rooms/:code/queue', async (req, res) => {
  res.json(await songs.queueSong(req.user!, req.params.code, req.body?.songId));
});

songsRouter.post('/rooms/:code/queue/:itemId/remove', async (req, res) => {
  res.json(await songs.removeQueueItem(req.user!, req.params.code, req.params.itemId));
});

songsRouter.post('/rooms/:code/skip', async (req, res) => {
  res.json(await songs.voteSkipSong(req.user!, req.params.code));
});

songsRouter.post('/rooms/:code/chat', async (req, res) => {
  res.json(await songs.sendSongChat(req.user!, req.params.code, req.body?.text));
});

songsRouter.post('/rooms/:code/invite', async (req, res) => {
  res.json(await songs.inviteFriendsToRoom(req.user!, req.params.code, req.body?.friendIds));
});
