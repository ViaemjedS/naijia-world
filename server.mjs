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

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '0.0.0.0';

const rooms = new Map();
const streams = new Map();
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

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': MIME['.json'],
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 64 * 1024) throw new Error('请求内容过大。');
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
    const ext = path.extname(filePath).toLowerCase();
    const size = stat.size;
    const cacheable = ['.mp4', '.webm', '.jpg', '.jpeg', '.png', '.svg', '.woff2', '.ttf', '.ico'].includes(ext);
    const compressible = COMPRESSIBLE.has(ext);
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Cache-Control': cacheable ? 'public, max-age=86400' : 'no-cache',
      ...(compressible ? { Vary: 'Accept-Encoding' } : {}),
    };
    const rangeHeader = req.headers.range;
    const gzipOk = compressible && !rangeHeader && req.method === 'GET' && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
    if (gzipOk) {
      res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip' });
      const zip = zlib.createGzip({ level: 6 });
      const stream = fs.createReadStream(filePath);
      stream.on('error', () => { try { res.destroy(); } catch { /* ignore */ } });
      zip.on('error', () => { try { res.destroy(); } catch { /* ignore */ } });
      stream.pipe(zip).pipe(res);
      return;
    }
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
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname === '/api/health') {
    json(res, 200, { ok: true, rooms: rooms.size, now: Date.now() });
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    const handled = apiRoute(req, res, url);
    if (!handled) json(res, 404, { error: '接口不存在。' });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405); res.end('Method Not Allowed'); return;
  }
  serveStatic(req, res, url);
});

setInterval(() => {
  for (const clients of streams.values()) {
    for (const res of clients.values()) {
      try { res.write(': ping\n\n'); } catch { /* closed */ }
    }
  }
  cleanOldRooms();
}, 20000).unref();

server.listen(PORT, HOST, () => {
  console.log(`奶家世界已启动: http://localhost:${PORT}`);
  console.log('按 Ctrl+C 停止服务');
});
