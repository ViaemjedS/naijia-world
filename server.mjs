import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import {
  FACTIONS, FACTION_ORDER, createGame, submitHumanOrders, resolveRound,
  generateAllAIOrders, createProposal, respondToProposal, resolveAIProposal,
  dissolveAlliance, validateOrders, addLog,
} from './src/engine.mjs';
import { createAuth } from './src/auth.mjs';
import { createSocial } from './src/social.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '0.0.0.0';
const auth = createAuth({ dataDir: DATA_DIR });

const socialStreams = new Map();
const social = createSocial({
  dataDir: DATA_DIR,
  resolveUser: (id) => auth.getUser(id),
  onChange: () => broadcastSocial(),
});
try { social.ensureUsers(auth.listUsers()); } catch { /* 社交资料初始化失败不应阻止启动 */ }

const rooms = new Map();
const streams = new Map();
const authAttempts = new Map();
const PUBLIC_PATHS = new Set(['/login.html', '/register.html', '/auth.css', '/auth.js', '/favicon.svg']);
const AI_NAMES = {
  dragon: '团子', bull: '铁角', rat: '灰尾', pear: '青枝',
};

const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.mjs', '.json', '.svg', '.txt']);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.ttf': 'font/ttf',
};

function makeRoomCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 100; attempt += 1) {
    let code = '';
    const bytes = crypto.randomBytes(5);
    for (const byte of bytes) code += alphabet[byte % alphabet.length];
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function cleanName(value, fallback = '无名领主') {
  const text = String(value || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 12);
  return text || fallback;
}

function cleanClientId(value) {
  return String(value || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
}

function cleanChatText(value) {
  return String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
}

function touchRoom(room) {
  room.version = (room.version || 0) + 1;
}

function publicGame(game, clientId) {
  if (!game) return null;
  return {
    ...game,
    rngState: 0,
    tacticDeck: [],
    tacticDiscard: [],
    players: game.players.map((player) => ({
      ...player,
      hand: player.id === clientId ? (player.hand || []).map((card) => ({ ...card })) : [],
      handSize: (player.hand || []).length,
    })),
  };
}

function publicState(room, clientId = '') {
  return {
    viewerId: clientId,
    room: {
      id: room.id,
      hostId: room.hostId,
      maxPlayers: room.maxPlayers,
      aiFill: room.aiFill,
      status: room.status,
      version: room.version || 0,
      chatVersion: room.chatVersion || 0,
      chat: room.chat || [],
      members: room.members.map((m) => ({
        id: m.id, name: m.name, faction: m.faction, isHost: m.id === room.hostId,
      })),
    },
    game: publicGame(room.game, clientId),
  };
}

function sendEvent(res, event, data) {
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch {
    // The close handler cleans up disconnected streams.
  }
}

function broadcast(room) {
  const clients = streams.get(room.id);
  if (!clients) return;
  for (const [clientId, res] of clients.entries()) {
    sendEvent(res, 'state', publicState(room, clientId));
  }
}

function json(res, status, payload, headers = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': MIME['.json'],
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
    ...headers,
  });
  res.end(body);
}

function isSecureRequest(req) {
  return req.headers['x-forwarded-proto'] === 'https' || Boolean(req.socket.encrypted);
}

function isPublicPath(pathname) {
  return PUBLIC_PATHS.has(pathname) || pathname.startsWith('/assets/fonts/');
}

function tooManyAuthAttempts(req, bucket, limit, windowMs) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const key = `${bucket}:${forwarded || req.socket.remoteAddress || 'unknown'}`;
  const now = Date.now();
  const entry = authAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    authAttempts.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }
  entry.count += 1;
  return entry.count > limit;
}

async function handleAuthRoute(req, res, url) {
  const route = url.pathname.slice('/api/auth/'.length);
  const cookieOpts = { secure: isSecureRequest(req) };

  if (route === 'me' && req.method === 'GET') {
    const user = auth.getUserFromRequest(req);
    if (!user) return json(res, 401, { error: '尚未登录。' });
    return json(res, 200, { user: { id: user.id, username: user.username } });
  }

  if (route === 'register' && req.method === 'POST') {
    if (tooManyAuthAttempts(req, 'register', 20, 10 * 60 * 1000)) {
      return json(res, 429, { error: '尝试次数过多，请稍后再试。' });
    }
    try {
      const body = await readJson(req);
      const result = auth.register(body);
      if (!result.ok) return json(res, result.status || 400, { error: result.error });
      try { social.ensureUsers([result.user]); } catch { /* 不影响注册 */ }
      return json(res, 201, { user: result.user }, { 'Set-Cookie': auth.buildCookie(result.token, cookieOpts) });
    } catch (error) {
      return json(res, 400, { error: error.message || '注册失败。' });
    }
  }

  if (route === 'login' && req.method === 'POST') {
    if (tooManyAuthAttempts(req, 'login', 60, 10 * 60 * 1000)) {
      return json(res, 429, { error: '尝试次数过多，请稍后再试。' });
    }
    try {
      const body = await readJson(req);
      const result = auth.login(body);
      if (!result.ok) return json(res, result.status || 401, { error: result.error });
      return json(res, 200, { user: result.user }, { 'Set-Cookie': auth.buildCookie(result.token, cookieOpts) });
    } catch (error) {
      return json(res, 400, { error: error.message || '登录失败。' });
    }
  }

  if (route === 'logout' && req.method === 'POST') {
    return json(res, 200, { ok: true }, { 'Set-Cookie': auth.clearCookie(cookieOpts) });
  }

  return json(res, 404, { error: '接口不存在。' });
}

async function readJson(req, maxBytes = 64 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw new Error('请求内容过大。');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new Error('请求格式不是有效的 JSON。');
  }
}

function getRoom(id) {
  return rooms.get(String(id || '').toUpperCase()) || null;
}

function requireMember(room, clientId) {
  const member = room.members.find((m) => m.id === clientId);
  if (!member) throw new Error('你不在这个房间中。');
  return member;
}

function memberFactionTaken(room, faction, exceptId = null) {
  return room.members.some((m) => m.id !== exceptId && m.faction === faction);
}

function maybeResolve(room) {
  if (room.status !== 'playing' || !room.game) return;
  const humans = room.game.players.filter((p) => !p.isAI && !p.eliminated);
  if (humans.some((p) => !p.submitted)) return;
  let combined = { ...room.orders };
  let guard = 0;
  while (room.game.status === 'playing' && guard < 24) {
    guard += 1;
    const aiOrders = generateAllAIOrders(room.game);
    resolveRound(room.game, { ...combined, ...aiOrders });
    room.orders = {};
    combined = {};
    // A human can be eliminated during resolution. Once no human remains active,
    // let the AI factions finish the round instead of leaving the room stuck.
    const activeHumans = room.game.players.filter((p) => !p.isAI && !p.eliminated);
    if (room.game.status !== 'playing' || activeHumans.length > 0) break;
  }
}

function cleanOldRooms() {
  const now = Date.now();
  for (const [id, room] of rooms.entries()) {
    if (now - room.updatedAt > 1000 * 60 * 60 * 12) {
      rooms.delete(id);
      streams.delete(id);
    }
  }
}

function apiRoute(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean);
  // /api/rooms
  if (parts[1] !== 'rooms') return false;
  if (parts.length === 2 && req.method === 'POST') {
    return (async () => {
      const body = await readJson(req);
      const clientId = cleanClientId(body.clientId);
      if (!clientId) return json(res, 400, { error: '缺少客户端标识。' });
      const maxPlayers = Number(body.maxPlayers);
      if (![2, 3, 4].includes(maxPlayers)) return json(res, 400, { error: '玩家人数只能是 2、3 或 4。' });
      const code = makeRoomCode();
      const member = { id: clientId, name: cleanName(body.name), faction: null };
      const room = {
        id: code, hostId: clientId, maxPlayers, aiFill: Boolean(body.aiFill), status: 'lobby',
        members: [member], game: null, orders: {}, updatedAt: Date.now(),
        version: 1, chatVersion: 0, chat: [], chatSeq: 0, lastChatAt: {},
      };
      rooms.set(code, room);
      json(res, 201, publicState(room, clientId));
    })().catch((error) => json(res, 400, { error: error.message }));
  }

  const room = getRoom(parts[2]);
  if (!room) {
    json(res, 404, { error: '没有找到这个房间，请检查房间码。' });
    return true;
  }
  const action = parts[3];
  const subId = parts[4];

  if (req.method === 'GET' && action === 'state') {
    json(res, 200, publicState(room, cleanClientId(url.searchParams.get('clientId'))));
    return true;
  }

  if (req.method === 'GET' && action === 'events') {
    const clientId = cleanClientId(url.searchParams.get('clientId'));
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(': connected\n\n');
    if (!streams.has(room.id)) streams.set(room.id, new Map());
    streams.get(room.id).set(clientId, res);
    sendEvent(res, 'state', publicState(room, clientId));
    req.on('close', () => {
      const clients = streams.get(room.id);
      if (clients?.get(clientId) === res) clients.delete(clientId);
      if (clients && clients.size === 0) streams.delete(room.id);
    });
    return true;
  }

  if (req.method !== 'POST') {
    json(res, 405, { error: '不支持的请求方式。' });
    return true;
  }

  return (async () => {
    const body = await readJson(req);
    const clientId = cleanClientId(body.clientId);
    room.updatedAt = Date.now();

    if (action === 'join') {
      if (room.status !== 'lobby') {
        const existing = room.members.find((m) => m.id === clientId);
        if (!existing) return json(res, 409, { error: '对局已经开始，无法中途加入。' });
      } else {
        let member = room.members.find((m) => m.id === clientId);
        if (!member) {
          if (room.members.length >= room.maxPlayers) return json(res, 409, { error: '这个房间已经坐满了。' });
          member = { id: clientId, name: cleanName(body.name), faction: null };
          room.members.push(member);
        } else if (body.name) {
          member.name = cleanName(body.name);
        }
      }
      touchRoom(room);
      broadcast(room);
      return json(res, 200, publicState(room, clientId));
    }

    const member = requireMember(room, clientId);

    if (action === 'faction') {
      if (room.status !== 'lobby') return json(res, 409, { error: '对局已经开始，不能更换阵营。' });
      const faction = String(body.faction || '');
      if (!FACTIONS[faction]) return json(res, 400, { error: '未知的阵营。' });
      if (memberFactionTaken(room, faction, member.id)) return json(res, 409, { error: '这个阵营已经被其他玩家选择。' });
      member.faction = faction;
      touchRoom(room);
      broadcast(room);
      return json(res, 200, publicState(room, clientId));
    }

    if (action === 'start') {
      if (member.id !== room.hostId) return json(res, 403, { error: '只有房主可以开始游戏。' });
      if (room.status !== 'lobby') return json(res, 409, { error: '游戏已经开始。' });
      const humans = room.members;
      if (humans.some((m) => !m.faction)) return json(res, 400, { error: '所有玩家都需要先选择一个阵营。' });
      if (!room.aiFill && humans.length !== room.maxPlayers) return json(res, 400, { error: `还需要 ${room.maxPlayers - humans.length} 位玩家加入。` });
      const aiCount = room.aiFill ? Math.max(0, room.maxPlayers - humans.length) : 0;
      if (humans.length + aiCount < 2) return json(res, 400, { error: '至少需要 2 位领主才能开始。' });
      const unused = FACTION_ORDER.filter((id) => !humans.some((m) => m.faction === id)).slice(0, aiCount);
      const seats = humans.map((m) => ({ id: m.id, name: m.name, faction: m.faction, isAI: false }));
      for (let i = 0; i < aiCount; i += 1) {
        const faction = unused[i] || FACTION_ORDER.find((id) => !seats.some((s) => s.faction === id));
        seats.push({ id: `ai-${room.id}-${i + 1}`, name: `${FACTIONS[faction].name}·${AI_NAMES[faction]}`, faction, isAI: true });
      }
      room.game = createGame(seats);
      room.orders = {};
      room.status = 'playing';
      room.chat = [];
      room.chatSeq = 0;
      room.lastChatAt = {};
      room.chatVersion = (room.chatVersion || 0) + 1;
      touchRoom(room);
      broadcast(room);
      return json(res, 200, publicState(room, clientId));
    }

    if (action === 'submit') {
      if (room.status !== 'playing') return json(res, 409, { error: '当前不在部署阶段。' });
      const player = room.game.players.find((p) => p.id === member.id);
      if (!player) return json(res, 403, { error: '你不在本局游戏中。' });
      const result = submitHumanOrders(room.game, member.id, body.orders || []);
      if (!result.ok) return json(res, 400, { error: result.error });
      room.orders[member.id] = result.orders;
      player.submitted = true;
      maybeResolve(room);
      touchRoom(room);
      broadcast(room);
      return json(res, 200, publicState(room, clientId));
    }

    if (action === 'propose') {
      if (room.status !== 'playing') return json(res, 409, { error: '对局已经结束。' });
      const targetId = String(body.targetId || '');
      const result = createProposal(room.game, member.id, targetId, body.type, body.duration);
      if (!result.ok) return json(res, 400, { error: result.error });
      const target = room.game.players.find((p) => p.id === targetId);
      if (target?.isAI) resolveAIProposal(room.game, result.proposal);
      touchRoom(room);
      broadcast(room);
      return json(res, 200, publicState(room, clientId));
    }

    if (action === 'respondProposal' && subId) {
      if (room.status !== 'playing') return json(res, 409, { error: '对局已经结束。' });
      const result = respondToProposal(room.game, subId, member.id, Boolean(body.accept));
      if (!result.ok) return json(res, 400, { error: result.error });
      touchRoom(room);
      broadcast(room);
      return json(res, 200, publicState(room, clientId));
    }

    if (action === 'dissolve') {
      if (room.status !== 'playing') return json(res, 409, { error: '对局已经结束。' });
      const result = dissolveAlliance(room.game, member.id, String(body.targetId || ''));
      if (!result.ok) return json(res, 400, { error: result.error });
      touchRoom(room);
      broadcast(room);
      return json(res, 200, publicState(room, clientId));
    }

    if (action === 'chat') {
      if (room.status !== 'playing') return json(res, 409, { error: '进入对局后才能发送聊天消息。' });
      const now = Date.now();
      if (now - (room.lastChatAt?.[clientId] || 0) < 650) {
        return json(res, 429, { error: '消息发送得有点快，稍等一下。' });
      }
      const text = cleanChatText(body.text);
      if (!text) return json(res, 400, { error: '消息不能为空。' });
      const gamePlayer = room.game?.players.find((p) => p.id === clientId);
      if (!gamePlayer) return json(res, 403, { error: '你不在本局游戏中。' });
      room.lastChatAt ||= {};
      room.lastChatAt[clientId] = now;
      room.chatSeq = (room.chatSeq || 0) + 1;
      room.chat ||= [];
      room.chat.push({
        id: `c${room.chatSeq}`, from: clientId, name: gamePlayer.name,
        faction: gamePlayer.faction, text, ts: now,
      });
      if (room.chat.length > 80) room.chat.splice(0, room.chat.length - 80);
      room.chatVersion = (room.chatVersion || 0) + 1;
      broadcast(room);
      return json(res, 200, publicState(room, clientId));
    }

    if (action === 'rematch') {
      if (member.id !== room.hostId) return json(res, 403, { error: '只有房主可以发起再来一局。' });
      room.status = 'lobby';
      room.game = null;
      room.orders = {};
      room.chat = [];
      room.chatSeq = 0;
      room.lastChatAt = {};
      room.chatVersion = (room.chatVersion || 0) + 1;
      touchRoom(room);
      broadcast(room);
      return json(res, 200, publicState(room, clientId));
    }

    if (action === 'leave') {
      if (room.status === 'lobby') {
        room.members = room.members.filter((m) => m.id !== clientId);
        if (room.members.length === 0) {
          rooms.delete(room.id);
        } else {
          if (room.hostId === clientId) room.hostId = room.members[0].id;
          touchRoom(room);
          broadcast(room);
        }
      }
      return json(res, 200, { ok: true });
    }

    return json(res, 404, { error: '未知的房间操作。' });
  })().catch((error) => {
    const message = error.message || '服务器处理请求失败。';
    const status = message.includes('不在这个房间') ? 403 : 400;
    if (!res.headersSent) json(res, status, { error: message });
  });
}

// ========== 会客厅：个人资料 / 好友 / 私聊 / 群聊 ==========
const AVATAR_DIR = path.join(DATA_DIR, 'avatars');
const AVATAR_URL_RE = /^\/api\/social\/avatars\/([a-z0-9-]{4,80})\.(jpg|png|webp)$/;

function socialError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function saveAvatarFile(dataUrl, prefix) {
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(dataUrl || ''));
  if (!match) throw socialError(400, '头像图片格式不支持，请换一张 JPG / PNG / WebP 图片。');
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length) throw socialError(400, '头像图片为空，请重新选择。');
  if (buffer.length > 400 * 1024) throw socialError(400, '头像图片太大了，请换一张小一点的。');
  const kind = match[1];
  const magicOk =
    (kind === 'jpeg' && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) ||
    (kind === 'png' && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) ||
    (kind === 'webp' && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP');
  if (!magicOk) throw socialError(400, '头像图片内容无法识别，请重新选择。');
  const ext = kind === 'jpeg' ? 'jpg' : kind;
  fs.mkdirSync(AVATAR_DIR, { recursive: true });
  const name = `${prefix}-${crypto.randomBytes(8).toString('hex')}.${ext}`;
  const filePath = path.join(AVATAR_DIR, name);
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, buffer, { mode: 0o644 });
  fs.renameSync(tmp, filePath);
  return `/api/social/avatars/${name}`;
}

function removeAvatarFile(url) {
  const match = AVATAR_URL_RE.exec(String(url || ''));
  if (!match) return;
  try { fs.unlinkSync(path.join(AVATAR_DIR, `${match[1]}.${match[2]}`)); } catch { /* ignore */ }
}

function serveAvatar(res, name) {
  const clean = String(name || '');
  if (!/^[a-z0-9-]{4,80}\.(jpg|png|webp)$/.test(clean)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('头像不存在');
    return;
  }
  fs.readFile(path.join(AVATAR_DIR, clean), (error, data) => {
    if (error) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('头像不存在');
      return;
    }
    const ext = path.extname(clean).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'private, max-age=86400',
      'Content-Length': data.length,
    });
    res.end(data);
  });
}

function broadcastSocial() {
  for (const clients of socialStreams.values()) {
    for (const client of clients) sendEvent(client, 'update', { at: Date.now() });
  }
}

async function handleSocialRoute(req, res, url, user) {
  const rest = url.pathname.slice('/api/social/'.length);
  try {
    if (req.method === 'GET' && rest === 'events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write(': connected\n\n');
      let clients = socialStreams.get(user.id);
      if (!clients) { clients = new Set(); socialStreams.set(user.id, clients); }
      clients.add(res);
      sendEvent(res, 'update', { at: Date.now() });
      req.on('close', () => {
        const current = socialStreams.get(user.id);
        if (!current) return;
        current.delete(res);
        if (current.size === 0) socialStreams.delete(user.id);
      });
      return;
    }
    if (req.method === 'GET' && rest === 'snapshot') {
      json(res, 200, social.snapshot(user.id));
      return;
    }
    if (req.method === 'GET' && rest === 'messages') {
      const result = social.messages(user.id, {
        withId: url.searchParams.get('with') || '',
        groupId: url.searchParams.get('group') || '',
      });
      json(res, 200, result);
      return;
    }
    if (req.method === 'GET' && rest.startsWith('avatars/')) {
      serveAvatar(res, decodeURIComponent(rest.slice('avatars/'.length)));
      return;
    }
    if (req.method !== 'POST') {
      json(res, 405, { error: '不支持的请求方式。' });
      return;
    }
    const body = await readJson(req, 1024 * 1024);
    let result = { ok: true };
    switch (rest) {
      case 'profile': {
        const oldAvatar = social.getProfile(user.id).avatar || '';
        const patch = {};
        if (body.signature !== undefined) patch.signature = body.signature;
        let uploaded = '';
        if (body.avatarData) { uploaded = saveAvatarFile(body.avatarData, 'u'); patch.avatar = uploaded; }
        else if (body.avatar === '') patch.avatar = '';
        try {
          result = social.setProfile(user.id, patch);
        } catch (error) {
          if (uploaded) removeAvatarFile(uploaded);
          throw error;
        }
        if (oldAvatar && oldAvatar !== result.avatar) removeAvatarFile(oldAvatar);
        break;
      }
      case 'friends/request':
        result = social.requestFriend(user.id, body.code, body.note);
        break;
      case 'friends/respond':
        result = social.respondFriendRequest(user.id, String(body.id || ''), Boolean(body.accept));
        break;
      case 'friends/remove':
        result = social.removeFriend(user.id, String(body.id || ''));
        break;
      case 'groups/create': {
        if (!String(body.name ?? '').trim()) throw socialError(400, '请填写群聊名称（1–20 字）。');
        let uploaded = '';
        if (body.avatarData) uploaded = saveAvatarFile(body.avatarData, 'g');
        try {
          result = social.createGroup(user.id, { name: body.name, intro: body.intro, avatar: uploaded || body.avatar });
        } catch (error) {
          if (uploaded) removeAvatarFile(uploaded);
          throw error;
        }
        break;
      }
      case 'groups/update': {
        const groupId = String(body.id || '');
        const oldAvatar = social.snapshot(user.id).groups.find((g) => g.id === groupId)?.avatar || '';
        const patch = {};
        if (body.name !== undefined) patch.name = body.name;
        if (body.intro !== undefined) patch.intro = body.intro;
        if (body.joinOpen !== undefined) patch.joinOpen = body.joinOpen;
        if (body.avatar !== undefined) patch.avatar = body.avatar;
        let uploaded = '';
        if (body.avatarData) { uploaded = saveAvatarFile(body.avatarData, 'g'); patch.avatar = uploaded; }
        try {
          result = social.updateGroup(user.id, groupId, patch);
        } catch (error) {
          if (uploaded) removeAvatarFile(uploaded);
          throw error;
        }
        if (uploaded && oldAvatar && oldAvatar !== uploaded) removeAvatarFile(oldAvatar);
        break;
      }
      case 'groups/invite':
        result = social.inviteToGroup(user.id, String(body.id || ''), String(body.userId || ''));
        break;
      case 'groups/invite-respond':
        result = social.respondGroupInvite(user.id, String(body.id || ''), Boolean(body.accept));
        break;
      case 'groups/join':
        result = social.joinGroupByCode(user.id, body.code);
        break;
      case 'groups/leave':
        result = social.leaveGroup(user.id, String(body.id || ''));
        break;
      case 'groups/kick':
        result = social.kickMember(user.id, String(body.id || ''), String(body.userId || ''));
        break;
      case 'groups/mute':
        result = social.muteMember(user.id, String(body.id || ''), String(body.userId || ''), Boolean(body.muted));
        break;
      case 'groups/admin':
        result = social.setAdmin(user.id, String(body.id || ''), String(body.userId || ''), Boolean(body.admin));
        break;
      case 'groups/dissolve':
        result = social.dissolveGroup(user.id, String(body.id || ''));
        break;
      case 'message': {
        if (body.groupId) result = social.sendGroup(user.id, String(body.groupId), body.text);
        else result = social.sendDirect(user.id, String(body.to || ''), body.text);
        break;
      }
      default:
        json(res, 404, { error: '接口不存在。' });
        return;
    }
    json(res, 200, result);
  } catch (error) {
    if (res.headersSent) return;
    json(res, error.status || 400, { error: error.message || '操作失败，请稍后重试。' });
  }
}

// ---------- 静态资源：预压缩缓存、ETag 协商、长期缓存与版本化 ----------
const textCache = new Map(); // key: filePath -> { mtimeMs, size, hash, raw, br, gzip }
const htmlCache = new Map(); // key: filePath -> { mtimeMs, size, etag, raw, br, gzip }
const META_CACHE = new Map();

function fileHash(filePath, stat) {
  let meta = META_CACHE.get(filePath);
  if (meta && meta.mtimeMs === stat.mtimeMs && meta.size === stat.size) return meta.hash;
  let hash = '';
  try { hash = crypto.createHash('sha1').update(fs.readFileSync(filePath)).digest('hex').slice(0, 10); } catch { /* ignore */ }
  META_CACHE.set(filePath, { mtimeMs: stat.mtimeMs, size: stat.size, hash });
  return hash;
}

function pickEncoding(req) {
  const accept = String(req.headers['accept-encoding'] || '');
  if (/\bbr\b/.test(accept)) return 'br';
  if (/\bgzip\b/.test(accept)) return 'gzip';
  return '';
}

function compressBody(buf) {
  const out = { raw: buf };
  if (buf.length >= 512) {
    out.br = zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } });
    out.gzip = zlib.gzipSync(buf, { level: 9 });
  }
  return out;
}

function loadTextAsset(filePath, stat) {
  let entry = textCache.get(filePath);
  if (entry && entry.mtimeMs === stat.mtimeMs && entry.size === stat.size) return entry;
  const raw = fs.readFileSync(filePath);
  entry = { mtimeMs: stat.mtimeMs, size: stat.size, hash: crypto.createHash('sha1').update(raw).digest('hex').slice(0, 10), ...compressBody(raw) };
  textCache.set(filePath, entry);
  return entry;
}

function versionHtml(filePath, stat) {
  let entry = htmlCache.get(filePath);
  if (entry && entry.mtimeMs === stat.mtimeMs && entry.size === stat.size) return entry;
  const source = fs.readFileSync(filePath, 'utf8');
  const body = source.replace(/\b(href|src)="(\/[^"?#]+\.(?:css|js))"/g, (match, attr, assetPath) => {
    const target = path.resolve(PUBLIC_DIR, `.${assetPath}`);
    if (!target.startsWith(PUBLIC_DIR + path.sep)) return match;
    try {
      const assetStat = fs.statSync(target);
      if (!assetStat.isFile()) return match;
      return `${attr}="${assetPath}?v=${fileHash(target, assetStat)}"`;
    } catch { return match; }
  });
  const buf = Buffer.from(body);
  entry = {
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    etag: `"${crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16)}"`,
    ...compressBody(buf),
  };
  htmlCache.set(filePath, entry);
  return entry;
}

function etagMatches(req, etag) {
  const header = req.headers['if-none-match'];
  if (!header) return false;
  if (header.trim() === '*') return true;
  return header.split(',').some((part) => part.trim().replace(/^W\//, '') === etag.replace(/^W\//, ''));
}

function sendNotModified(req, res, etag, cacheControl, vary) {
  res.writeHead(304, {
    ETag: etag,
    'Cache-Control': cacheControl,
    ...(vary ? { Vary: 'Accept-Encoding' } : {}),
  });
  res.end();
}

function serveStatic(req, res, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400); res.end('Bad Request'); return;
  }
  if (pathname === '/') pathname = '/index.html';
  const filePath = path.resolve(PUBLIC_DIR, `.${pathname}`);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== PUBLIC_DIR) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  fs.stat(filePath, (statError, stat) => {
    if (statError || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('页面不存在');
      return;
    }
    try {
      const ext = path.extname(filePath).toLowerCase();
      const size = stat.size;
      const isHtml = ext === '.html';
      const compressible = COMPRESSIBLE.has(ext) && size < 1024 * 1024;
      const cacheable = ['.mp4', '.webm', '.jpg', '.jpeg', '.png', '.svg', '.woff2', '.ttf', '.ico'].includes(ext);
      const versionParam = url.searchParams.get('v');

      // ---- HTML：注入资源版本号 + 压缩缓存 ----
      if (isHtml) {
        const built = versionHtml(filePath, stat);
        const cacheControl = 'no-cache';
        const headers = { 'Content-Type': MIME[ext], 'Cache-Control': cacheControl, Vary: 'Accept-Encoding', ETag: built.etag };
        if (etagMatches(req, built.etag)) return sendNotModified(req, res, built.etag, cacheControl, true);
        if (req.method === 'HEAD') {
          res.writeHead(200, { ...headers, 'Content-Length': built.raw.length });
          return res.end();
        }
        const enc = pickEncoding(req);
        const bodyBuf = enc && built[enc] ? built[enc] : built.raw;
        res.writeHead(200, { ...headers, ...(enc && built[enc] ? { 'Content-Encoding': enc } : {}), 'Content-Length': bodyBuf.length });
        return res.end(bodyBuf);
      }

      // ---- 可压缩文本资源：Brotli / Gzip 预压缩 + 内容哈希缓存 ----
      if (compressible && !req.headers.range) {
        const entry = loadTextAsset(filePath, stat);
        const versioned = versionParam && versionParam === entry.hash;
        const isFontOrArt = false;
        const cacheControl = versioned ? 'public, max-age=31536000, immutable'
          : (['.css', '.js', '.mjs'].includes(ext) ? 'public, max-age=0, must-revalidate' : 'public, max-age=3600');
        const etag = `"${entry.hash}"`;
        const headers = { 'Content-Type': MIME[ext], 'Cache-Control': cacheControl, Vary: 'Accept-Encoding', ETag: etag, 'Last-Modified': stat.mtime.toUTCString() };
        if (etagMatches(req, etag)) return sendNotModified(req, res, etag, cacheControl, true);
        const enc = pickEncoding(req);
        const bodyBuf = enc && entry[enc] ? entry[enc] : entry.raw;
        res.writeHead(200, { ...headers, ...(enc && entry[enc] ? { 'Content-Encoding': enc } : {}), 'Content-Length': bodyBuf.length });
        if (req.method === 'HEAD') return res.end();
        return res.end(bodyBuf);
      }

      // ---- 二进制/大文件：ETag + 长期缓存 + Range 流式传输 ----
      const etag = `W/"${size.toString(16)}-${Math.round(stat.mtimeMs).toString(16)}"`;
      let cacheControl = 'public, max-age=86400';
      if (ext === '.woff2' || ext === '.ttf') cacheControl = 'public, max-age=31536000, immutable';
      else if (pathname.startsWith('/assets/video/')) cacheControl = 'public, max-age=2592000';
      else if (pathname.startsWith('/assets/art/')) cacheControl = 'public, max-age=2592000';
      else if (cacheable) cacheControl = 'public, max-age=604800';
      const vary = compressible ? 'Accept-Encoding' : '';
      const headers = {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Accept-Ranges': 'bytes',
        'Cache-Control': cacheControl,
        ETag: etag,
        'Last-Modified': stat.mtime.toUTCString(),
        ...(vary ? { Vary: vary } : {}),
      };
      if (!req.headers.range && etagMatches(req, etag)) return sendNotModified(req, res, etag, cacheControl, vary);

      const rangeHeader = req.headers.range;
      if (rangeHeader) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader).trim());
        let start = NaN;
        let end = NaN;
        if (match) {
          if (match[1] === '' && match[2] !== '') {
            const suffix = Number(match[2]);
            if (Number.isInteger(suffix) && suffix > 0) {
              start = Math.max(0, size - suffix);
              end = size - 1;
            }
          } else if (match[1] !== '') {
            start = Number(match[1]);
            end = match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1);
          }
        }
        if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start > end || start >= size) {
          res.writeHead(416, { ...headers, 'Content-Range': `bytes */${size}` });
          res.end();
          return;
        }
        res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
        if (req.method === 'HEAD') { res.end(); return; }
        const stream = fs.createReadStream(filePath, { start, end });
        stream.on('error', () => { try { res.destroy(); } catch { /* ignore */ } });
        stream.pipe(res);
        return;
      }
      res.writeHead(200, { ...headers, 'Content-Length': size });
      if (req.method === 'HEAD') { res.end(); return; }
      const stream = fs.createReadStream(filePath);
      stream.on('error', () => { try { res.destroy(); } catch { /* ignore */ } });
      stream.pipe(res);
    } catch (error) {
      if (res.headersSent) { try { res.destroy(); } catch { /* ignore */ } return; }
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('读取资源失败');
    }
  });
}

function warmStaticCache() {
  const targets = ['index.html', 'game.html', 'social.html', 'login.html', 'register.html', 'portal.css', 'portal.js', 'cg.css',
    'styles.css', 'medieval.css', 'app.js', 'social.css', 'social.js', 'auth.css', 'auth.js', 'auth-bar.js',
    'assets/fonts/fonts-portal.css', 'assets/fonts/fonts-game.css', 'assets/fonts/fonts-social.css', 'assets/fonts/fonts-auth.css',
    'assets/icons.svg', 'assets/portal-icons.svg'];
  for (const rel of targets) {
    try {
      const fp = path.join(PUBLIC_DIR, rel);
      const stat = fs.statSync(fp);
      if (rel.endsWith('.html')) versionHtml(fp, stat);
      else if (COMPRESSIBLE.has(path.extname(fp).toLowerCase())) loadTextAsset(fp, stat);
    } catch { /* ignore */ }
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname === '/api/health') {
    json(res, 200, { ok: true, now: Date.now() });
    return;
  }
  if (url.pathname.startsWith('/api/auth/')) {
    await handleAuthRoute(req, res, url);
    return;
  }
  const user = auth.getUserFromRequest(req);
  if (url.pathname.startsWith('/api/')) {
    if (!user) {
      json(res, 401, { error: '请先注册并登录。' });
      return;
    }
    if (url.pathname.startsWith('/api/social/')) {
      await handleSocialRoute(req, res, url, user);
      return;
    }
    const handled = apiRoute(req, res, url);
    if (!handled) json(res, 404, { error: '接口不存在。' });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405); res.end('Method Not Allowed'); return;
  }
  if (!isPublicPath(url.pathname) && !user) {
    const isPage = !path.extname(url.pathname) || url.pathname.endsWith('.html');
    if (isPage) {
      const next = encodeURIComponent(url.pathname + url.search);
      res.writeHead(302, { Location: `/login.html?next=${next}`, 'Cache-Control': 'no-store' });
      res.end();
      return;
    }
    res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('请先注册并登录。');
    return;
  }
  serveStatic(req, res, url);
});

setInterval(() => {
  for (const clients of streams.values()) {
    for (const res of clients.values()) {
      try { res.write(': ping\n\n'); } catch { /* closed */ }
    }
  }
  for (const clients of socialStreams.values()) {
    for (const res of clients) {
      try { res.write(': ping\n\n'); } catch { /* closed */ }
    }
  }
  const now = Date.now();
  for (const [key, entry] of authAttempts.entries()) {
    if (entry.resetAt <= now) authAttempts.delete(key);
  }
  cleanOldRooms();
}, 20000).unref();

setImmediate(() => { try { warmStaticCache(); } catch { /* 预热失败不影响启动 */ } });

server.listen(PORT, HOST, () => {
  console.log(`奶家世界已启动: http://localhost:${PORT}`);
  console.log(`一次性邀请口令库: ${auth.inviteFile}（用 scripts/invite.mjs 生成/查看/收回）`);
  console.log(`会客厅数据: ${social.file}`);
  console.log('按 Ctrl+C 停止服务');
});
