import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { config } from '../config.js';
import { prisma } from '../prisma.js';
import { badRequest, forbidden } from '../lib/errors.js';
import { requireAuth } from '../services/authService.js';
import * as social from '../services/socialService.js';

const AVATAR_URL_RE = /^\/api\/social\/avatars\/([a-z0-9-]{4,80})\.(jpg|png|webp)$/;
const AVATAR_NAME_RE = /^[a-z0-9-]{4,80}\.(jpg|png|webp)$/;
const AVATAR_MIME: Record<string, string> = { '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

export const socialRouter = Router();
socialRouter.use(requireAuth);

function saveAvatarFile(dataUrl: unknown, prefix: string): string {
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(dataUrl || ''));
  if (!match) throw badRequest('头像图片格式不支持，请换一张 JPG / PNG / WebP 图片。');
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length) throw badRequest('头像图片为空，请重新选择。');
  if (buffer.length > 400 * 1024) throw badRequest('头像图片太大了，请换一张小一点的。');
  const kind = match[1];
  const magicOk =
    (kind === 'jpeg' && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) ||
    (kind === 'png' && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) ||
    (kind === 'webp' && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP');
  if (!magicOk) throw badRequest('头像图片内容无法识别，请重新选择。');
  const ext = kind === 'jpeg' ? 'jpg' : kind;
  fs.mkdirSync(config.uploadDir, { recursive: true });
  const name = `${prefix}-${crypto.randomBytes(8).toString('hex')}.${ext}`;
  const filePath = path.join(config.uploadDir, name);
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, buffer, { mode: 0o644 });
  fs.renameSync(tmp, filePath);
  return `/api/social/avatars/${name}`;
}

function removeAvatarFile(url: unknown): void {
  const match = AVATAR_URL_RE.exec(String(url || ''));
  if (!match) return;
  try {
    fs.unlinkSync(path.join(config.uploadDir, `${match[1]}.${match[2]}`));
  } catch {
    /* 文件已不存在 */
  }
}

function serveAvatar(res: Response, rawName: string): void {
  const clean = String(rawName || '');
  if (!AVATAR_NAME_RE.test(clean)) {
    res.status(404).type('text/plain; charset=utf-8').send('头像不存在');
    return;
  }
  const filePath = path.join(config.uploadDir, clean);
  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.status(404).setHeader('Cache-Control', 'no-store').type('text/plain; charset=utf-8').send('头像不存在');
      return;
    }
    const ext = path.extname(clean).toLowerCase();
    res
      .status(200)
      .setHeader('Content-Type', AVATAR_MIME[ext] || 'application/octet-stream')
      .setHeader('Cache-Control', 'private, max-age=86400')
      .setHeader('Content-Length', String(data.length))
      .end(data);
  });
}

socialRouter.get('/events', (req, res) => {
  const user = req.user!;
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(': connected\n\n');
  social.subscribeSocial(user.id, res);
  res.write(`event: update\ndata: ${JSON.stringify({ at: Date.now() })}\n\n`);
  req.on('close', () => social.unsubscribeSocial(user.id, res));
});

socialRouter.get('/snapshot', async (req, res) => {
  res.json(await social.getSnapshot(req.user!.id));
});

socialRouter.get('/messages', async (req, res) => {
  const result = await social.listMessages(req.user!.id, {
    withId: String(req.query.with || ''),
    groupId: String(req.query.group || ''),
  });
  res.json(result);
});

socialRouter.get('/avatars/:name', (req, res) => {
  serveAvatar(res, decodeURIComponent(req.params.name));
});

socialRouter.post('/profile', async (req: Request, res: Response) => {
  const userId = req.user!.id;
  const body = req.body || {};
  // 访客不允许上传、更换或清除个人头像（昵称与签名仍可修改）
  if (req.user!.isGuest && (body.avatarData !== undefined || body.avatar !== undefined)) {
    throw forbidden('访客不能上传或更换头像。');
  }
  const current = await prisma.user.findUnique({ where: { id: userId }, select: { avatar: true } });
  const oldAvatar = current?.avatar || '';
  const patch: { signature?: unknown; avatar?: unknown; nickname?: unknown } = {};
  if (body.nickname !== undefined) patch.nickname = body.nickname;
  if (body.signature !== undefined) patch.signature = body.signature;
  let uploaded = '';
  if (body.avatarData) {
    uploaded = saveAvatarFile(body.avatarData, 'u');
    patch.avatar = uploaded;
  } else if (body.avatar === '') {
    patch.avatar = '';
  }
  try {
    const result = await social.setProfile(userId, patch);
    if (oldAvatar && oldAvatar !== result.avatar) removeAvatarFile(oldAvatar);
    res.json(result);
  } catch (error) {
    if (uploaded) removeAvatarFile(uploaded);
    throw error;
  }
});

socialRouter.post('/friends/request', async (req, res) => {
  res.json(await social.requestFriend(req.user!.id, req.body?.code, req.body?.note, req.body?.userId));
});

socialRouter.get('/users/:id', async (req, res) => {
  res.json(await social.getPublicProfile(req.user!.id, String(req.params.id || '')));
});

socialRouter.post('/friends/respond', async (req, res) => {
  res.json(await social.respondFriendRequest(req.user!.id, String(req.body?.id || ''), Boolean(req.body?.accept)));
});

socialRouter.post('/friends/remove', async (req, res) => {
  res.json(await social.removeFriend(req.user!.id, String(req.body?.id || '')));
});

socialRouter.post('/groups/create', async (req, res) => {
  const body = req.body || {};
  if (!String(body.name ?? '').trim()) throw badRequest('请填写群聊名称（1–20 字）。');
  let uploaded = '';
  if (body.avatarData) uploaded = saveAvatarFile(body.avatarData, 'g');
  try {
    const result = await social.createGroup(req.user!.id, { name: body.name, intro: body.intro, avatar: uploaded || body.avatar });
    res.json(result);
  } catch (error) {
    if (uploaded) removeAvatarFile(uploaded);
    throw error;
  }
});

socialRouter.post('/groups/update', async (req, res) => {
  const body = req.body || {};
  const groupId = String(body.id || '');
  const current = await prisma.group.findUnique({ where: { id: groupId }, select: { avatar: true } });
  const oldAvatar = current?.avatar || '';
  const patch: { name?: unknown; intro?: unknown; joinOpen?: unknown; avatar?: unknown } = {};
  if (body.name !== undefined) patch.name = body.name;
  if (body.intro !== undefined) patch.intro = body.intro;
  if (body.joinOpen !== undefined) patch.joinOpen = body.joinOpen;
  if (body.avatar !== undefined) patch.avatar = body.avatar;
  let uploaded = '';
  if (body.avatarData) {
    uploaded = saveAvatarFile(body.avatarData, 'g');
    patch.avatar = uploaded;
  }
  try {
    const result = await social.updateGroup(req.user!.id, groupId, patch);
    if (uploaded && oldAvatar && oldAvatar !== uploaded) removeAvatarFile(oldAvatar);
    res.json(result);
  } catch (error) {
    if (uploaded) removeAvatarFile(uploaded);
    throw error;
  }
});

socialRouter.post('/groups/invite', async (req, res) => {
  res.json(await social.inviteToGroup(req.user!.id, String(req.body?.id || ''), String(req.body?.userId || '')));
});

socialRouter.post('/groups/invite-respond', async (req, res) => {
  res.json(await social.respondGroupInvite(req.user!.id, String(req.body?.id || ''), Boolean(req.body?.accept)));
});

socialRouter.post('/groups/join', async (req, res) => {
  res.json(await social.joinGroupByCode(req.user!.id, req.body?.code));
});

socialRouter.post('/groups/leave', async (req, res) => {
  res.json(await social.leaveGroup(req.user!.id, String(req.body?.id || '')));
});

socialRouter.post('/groups/kick', async (req, res) => {
  res.json(await social.kickMember(req.user!.id, String(req.body?.id || ''), String(req.body?.userId || '')));
});

socialRouter.post('/groups/mute', async (req, res) => {
  res.json(await social.muteMember(req.user!.id, String(req.body?.id || ''), String(req.body?.userId || ''), Boolean(req.body?.muted)));
});

socialRouter.post('/groups/admin', async (req, res) => {
  res.json(await social.setAdmin(req.user!.id, String(req.body?.id || ''), String(req.body?.userId || ''), Boolean(req.body?.admin)));
});

socialRouter.post('/groups/dissolve', async (req, res) => {
  res.json(await social.dissolveGroup(req.user!.id, String(req.body?.id || '')));
});

socialRouter.post('/typing', async (req, res) => {
  const body = req.body || {};
  res.json(await social.sendTyping(req.user!.id, { withId: body.with, groupId: body.groupId }));
});

socialRouter.post('/read', async (req, res) => {
  const body = req.body || {};
  res.json(await social.markRead(req.user!.id, { withId: body.with, groupId: body.groupId, ts: body.ts }));
});

socialRouter.post('/message', async (req, res) => {
  const body = req.body || {};
  if (body.groupId) res.json(await social.sendGroup(req.user!.id, String(body.groupId), body.text));
  else res.json(await social.sendDirect(req.user!.id, String(body.to || ''), body.text));
});

socialRouter.post('/*splat', (_req, res) => {
  res.status(404).json({ error: '接口不存在。' });
});
