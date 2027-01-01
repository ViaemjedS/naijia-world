import crypto from 'node:crypto';
import type { Response } from 'express';
import { prisma } from '../prisma.js';
import { HttpError, badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { emitSocialEvent } from './socialService.js';
import {
  FACTIONS as RAW_FACTIONS,
  FACTION_ORDER as RAW_FACTION_ORDER,
  createGame,
  submitHumanOrders,
  resolveRound,
  generateAllAIOrders,
  createProposal,
  respondToProposal,
  resolveAIProposal,
  dissolveAlliance,
} from '../engine.mjs';

const FACTIONS = RAW_FACTIONS as Record<string, { name: string }>;
const FACTION_ORDER = RAW_FACTION_ORDER as string[];

const AI_NAMES: Record<string, string> = { dragon: '团子', bull: '铁角', rat: '灰尾', pear: '青枝' };

/** 房间数据先在内存中生效，写库做防抖合并；对局结束立即删除内存与数据库记录。 */
const PERSIST_DEBOUNCE_MS = 350;
const FINISHED_GRACE_MS = 3 * 60 * 1000;
const LOBBY_IDLE_MS = 30 * 60 * 1000;
const PLAYING_IDLE_MS = 3 * 60 * 60 * 1000;
const DB_STALE_MS = 6 * 60 * 60 * 1000;
const MAX_CHAT = 80;

export interface RoomMember {
  id: string;
  name: string;
  faction: string | null;
}

export interface RoomChatMessage {
  id: string;
  from: string;
  name: string;
  faction: string;
  text: string;
  ts: number;
}

export interface RoomState {
  id: string;
  hostId: string;
  maxPlayers: number;
  aiFill: boolean;
  status: string;
  members: RoomMember[];
  game: any;
  orders: Record<string, any>;
  chat: RoomChatMessage[];
  chatSeq: number;
  lastChatAt: Record<string, number>;
  version: number;
  chatVersion: number;
  updatedAt: number;
  finishedAt?: number | null;
  /** 运行时字段，不写入数据库 */
  dirty?: boolean;
  destroyed?: boolean;
  persistTimer?: NodeJS.Timeout | null;
}

/** 进程内缓存 + SSE 连接表；房间进行中写库（防抖），结束即销毁全部数据。 */
const roomCache = new Map<string, RoomState>();
const roomStreams = new Map<string, Map<string, Response>>();
const endTimers = new Map<string, NodeJS.Timeout>();
const writeChains = new Map<string, Promise<void>>();

// ---------- 好友邀请（仅用于房主 / 房内成员邀请自己的好友进入大厅） ----------
const INVITE_TTL_MS = 10 * 60 * 1000;
export interface GameRoomInvite {
  id: string;
  code: string;
  toUserId: string;
  from: { id: string; nickname: string; avatar: string };
  createdAt: number;
  expiresAt: number;
}
const roomInvites = new Map<string, GameRoomInvite>();

function pruneRoomInvites(now = Date.now()): void {
  for (const [id, invite] of roomInvites) {
    if (invite.expiresAt <= now) roomInvites.delete(id);
  }
}

function dropRoomInvitesFor(code: string): void {
  for (const [id, invite] of roomInvites) {
    if (invite.code === code) roomInvites.delete(id);
  }
}

function publicRoomInvite(invite: GameRoomInvite, room: RoomState) {
  return {
    id: invite.id,
    code: invite.code,
    from: invite.from,
    memberCount: room.members.length,
    maxPlayers: room.maxPlayers,
    aiFill: room.aiFill,
    hostName: room.members.find((m) => m.id === room.hostId)?.name || '',
    createdAt: invite.createdAt,
    expiresAt: invite.expiresAt,
  };
}

/** 房内成员直接邀请自己的好友（好友关系存于 FriendPair，与奶歌邀请一致）。 */
export async function inviteFriendsToRoom(
  user: { id: string; nickname: string; username?: string },
  rawCode: string,
  rawClientId: unknown,
  rawFriendIds: unknown,
): Promise<{ ok: boolean; invited: number; skipped: { id: string; reason: string }[] }> {
  const room = await getRoom(rawCode);
  if (!room) throw notFound('房间不存在或已结束。');
  const clientId = cleanClientId(rawClientId);
  if (!room.members.some((m) => m.id === clientId)) throw forbidden('你不在这个房间里。');
  if (room.status !== 'lobby') throw conflict('对局已经开始，无法再邀请好友加入。');
  const rawList = Array.isArray(rawFriendIds) ? rawFriendIds : [];
  const ids = [...new Set(rawList.map((id) => String(id || '')).filter(Boolean))].slice(0, 20);
  if (!ids.length) throw badRequest('请选择要邀请的好友。');
  const pairs = await prisma.friendPair.findMany({
    where: {
      OR: [
        { lowId: user.id, highId: { in: ids } },
        { highId: user.id, lowId: { in: ids } },
      ],
    },
    select: { lowId: true, highId: true },
  });
  const friendSet = new Set(pairs.map((pair) => (pair.lowId === user.id ? pair.highId : pair.lowId)));
  const meRow = await prisma.user.findUnique({ where: { id: user.id }, select: { id: true, nickname: true, username: true, avatar: true } });
  const from = {
    id: meRow?.id || user.id,
    nickname: meRow?.nickname || user.nickname || meRow?.username || user.username || '领主',
    avatar: meRow?.avatar || '',
  };
  pruneRoomInvites();
  const skipped: { id: string; reason: string }[] = [];
  let invited = 0;
  const now = Date.now();
  for (const friendId of ids) {
    if (friendId === user.id) {
      skipped.push({ id: friendId, reason: '不能邀请自己' });
      continue;
    }
    if (!friendSet.has(friendId)) {
      skipped.push({ id: friendId, reason: '不是好友' });
      continue;
    }
    if (room.members.some((m) => m.id === friendId)) {
      skipped.push({ id: friendId, reason: '已在房间' });
      continue;
    }
    let existing: GameRoomInvite | null = null;
    for (const inv of roomInvites.values()) {
      if (inv.code === room.id && inv.toUserId === friendId) {
        existing = inv;
        break;
      }
    }
    let invite: GameRoomInvite;
    if (existing) {
      existing.from = from;
      existing.expiresAt = now + INVITE_TTL_MS;
      existing.createdAt = now;
      invite = existing;
    } else {
      invite = {
        id: crypto.randomBytes(6).toString('hex'),
        code: room.id,
        toUserId: friendId,
        from,
        createdAt: now,
        expiresAt: now + INVITE_TTL_MS,
      };
      roomInvites.set(invite.id, invite);
    }
    emitSocialEvent([friendId], 'game-invite', { invite: publicRoomInvite(invite, room) });
    invited += 1;
  }
  return { ok: true, invited, skipped };
}

/** 用户待处理的奶家争霸房间邀请（只保留仍在等待开局的大厅）。 */
export async function listRoomInvites(userId: string) {
  pruneRoomInvites();
  const mine = [...roomInvites.values()].filter((inv) => inv.toUserId === userId);
  const out: ReturnType<typeof publicRoomInvite>[] = [];
  for (const invite of mine) {
    const room = await getRoom(invite.code);
    if (!room || room.destroyed || room.status !== 'lobby') {
      roomInvites.delete(invite.id);
      continue;
    }
    out.push(publicRoomInvite(invite, room));
  }
  out.sort((a, b) => b.createdAt - a.createdAt);
  return out;
}

export async function dismissRoomInvite(userId: string, inviteId: string): Promise<{ ok: boolean }> {
  const invite = roomInvites.get(String(inviteId || ''));
  if (!invite || invite.toUserId !== userId) return { ok: true };
  roomInvites.delete(invite.id);
  return { ok: true };
}

function cleanName(value: unknown, fallback = '无名领主'): string {
  const text = String(value || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 12);
  return text || fallback;
}

function cleanClientId(value: unknown): string {
  return String(value || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
}

function cleanChatText(value: unknown): string {
  return String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
}

function touchRoom(room: RoomState): void {
  room.version = (room.version || 0) + 1;
  room.updatedAt = Date.now();
}

function publicGame(game: any, clientId: string) {
  if (!game) return null;
  return {
    ...game,
    rngState: 0,
    tacticDeck: [],
    tacticDiscard: [],
    players: game.players.map((player: any) => ({
      ...player,
      hand: player.id === clientId ? (player.hand || []).map((card: any) => ({ ...card })) : [],
      handSize: (player.hand || []).length,
    })),
  };
}

export function publicState(room: RoomState, clientId = '') {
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
      members: room.members.map((m) => ({ id: m.id, name: m.name, faction: m.faction, isHost: m.id === room.hostId })),
    },
    game: publicGame(room.game, clientId),
  };
}

function sendEvent(res: Response, event: string, data: unknown): void {
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch {
    /* close handler cleans up */
  }
}

export function subscribeRoom(roomId: string, clientId: string, res: Response): void {
  let clients = roomStreams.get(roomId);
  if (!clients) {
    clients = new Map();
    roomStreams.set(roomId, clients);
  }
  // 同一客户端重连（刷新 / 重进游戏页）时主动关闭旧连接，避免连接泄漏与重复推送
  const previous = clients.get(clientId);
  if (previous && previous !== res) {
    try { previous.end(); } catch { /* already closed */ }
  }
  clients.set(clientId, res);
  res.on('close', () => {
    const current = roomStreams.get(roomId);
    if (current?.get(clientId) === res) current.delete(clientId);
    if (current && current.size === 0) roomStreams.delete(roomId);
  });
}

export function pingRoomStreams(): void {
  for (const clients of roomStreams.values()) {
    for (const res of clients.values()) {
      try { res.write(': ping\n\n'); } catch { /* closed */ }
    }
  }
}

function broadcast(room: RoomState): void {
  const clients = roomStreams.get(room.id);
  if (!clients) return;
  for (const [clientId, res] of clients.entries()) {
    sendEvent(res, 'state', publicState(room, clientId));
  }
}

/** 聊天只推增量消息（不重发整份对局状态），显著降低广播开销。 */
function broadcastChat(room: RoomState, message: RoomChatMessage): void {
  const clients = roomStreams.get(room.id);
  if (!clients) return;
  const payload = JSON.stringify({ chatVersion: room.chatVersion, message });
  const frame = `event: chat\ndata: ${payload}\n\n`;
  for (const res of clients.values()) {
    try { res.write(frame); } catch { /* closed */ }
  }
}

// ---------- 持久化（防抖 + 串行写队列） ----------
function toRow(room: RoomState) {
  return {
    hostId: room.hostId,
    maxPlayers: room.maxPlayers,
    aiFill: room.aiFill,
    status: room.status,
    version: room.version,
    // 聊天只存在内存中，不写库
    chatVersion: 0,
    data: {
      members: room.members,
      game: room.game,
      orders: room.orders,
      updatedAt: room.updatedAt,
    } as any,
  };
}

function fromRow(row: {
  id: string;
  hostId: string;
  maxPlayers: number;
  aiFill: boolean;
  status: string;
  version: number;
  data: any;
  updatedAt: Date;
}): RoomState {
  const data = (row.data || {}) as Partial<RoomState>;
  return {
    id: row.id,
    hostId: row.hostId,
    maxPlayers: row.maxPlayers,
    aiFill: row.aiFill,
    status: row.status,
    version: row.version,
    chatVersion: 0,
    members: data.members || [],
    game: data.game ?? null,
    orders: data.orders || {},
    chat: [],
    chatSeq: 0,
    lastChatAt: {},
    updatedAt: row.updatedAt.getTime(),
    finishedAt: null,
  };
}

function enqueueRoomWrite(roomId: string, task: () => Promise<void>): Promise<void> {
  const previous = writeChains.get(roomId) || Promise.resolve();
  const next = previous.then(task).catch((error) => {
    console.warn(`[rooms] 房间 ${roomId} 写入数据库失败：`, error);
  });
  writeChains.set(roomId, next);
  void next.then(() => {
    if (writeChains.get(roomId) === next) writeChains.delete(roomId);
  });
  return next;
}

function cancelPersistTimer(room: RoomState): void {
  if (room.persistTimer) {
    clearTimeout(room.persistTimer);
    room.persistTimer = null;
  }
}

function schedulePersist(room: RoomState): void {
  if (room.destroyed) return;
  room.dirty = true;
  if (room.persistTimer) return;
  room.persistTimer = setTimeout(() => {
    room.persistTimer = null;
    if (room.destroyed || !room.dirty || !roomCache.has(room.id)) return;
    room.dirty = false;
    const snapshot = toRow(room);
    const roomId = room.id;
    void enqueueRoomWrite(roomId, async () => {
      if (room.destroyed || !roomCache.has(roomId)) return;
      await prisma.gameRoom.upsert({
        where: { id: roomId },
        create: { id: roomId, ...snapshot },
        update: snapshot,
      });
    });
  }, PERSIST_DEBOUNCE_MS);
  room.persistTimer.unref?.();
}

async function persistRoomNow(room: RoomState): Promise<void> {
  const row = toRow(room);
  await enqueueRoomWrite(room.id, async () => {
    if (room.destroyed) return;
    await prisma.gameRoom.upsert({
      where: { id: room.id },
      create: { id: room.id, ...row },
      update: row,
    });
  });
}

function deleteRoomRecord(roomId: string): Promise<void> {
  return enqueueRoomWrite(roomId, async () => {
    await prisma.gameRoom.deleteMany({ where: { id: roomId } });
  });
}

/** 对局结束：立即销毁数据库中的数据；内存保留短暂时间供玩家查看结算（到期自动销毁）。 */
function markRoomFinished(room: RoomState): void {
  if (room.finishedAt) return;
  room.finishedAt = Date.now();
  cancelPersistTimer(room);
  room.dirty = false;
  void deleteRoomRecord(room.id);
  const timer = setTimeout(() => {
    endTimers.delete(room.id);
    void destroyRoom(room.id, 'finished');
  }, FINISHED_GRACE_MS);
  timer.unref?.();
  endTimers.set(room.id, timer);
}

function clearFinishedState(room: RoomState): void {
  room.finishedAt = null;
  const timer = endTimers.get(room.id);
  if (timer) {
    clearTimeout(timer);
    endTimers.delete(room.id);
  }
}

/** 销毁房间：内存、订阅连接、计时器与数据库记录一并清理。 */
async function destroyRoom(roomId: string, reason: string): Promise<void> {
  const id = String(roomId || '').toUpperCase();
  const room = roomCache.get(id);
  if (room) {
    room.destroyed = true;
    cancelPersistTimer(room);
    room.dirty = false;
  }
  roomCache.delete(id);
  dropRoomInvitesFor(id);
  const timer = endTimers.get(id);
  if (timer) {
    clearTimeout(timer);
    endTimers.delete(id);
  }
  const clients = roomStreams.get(id);
  roomStreams.delete(id);
  if (clients) {
    const frame = `event: closed\ndata: ${JSON.stringify({ reason })}\n\n`;
    for (const res of clients.values()) {
      try { res.write(frame); res.end(); } catch { /* already closed */ }
    }
  }
  await deleteRoomRecord(id);
}

async function getRoom(rawId: string): Promise<RoomState | null> {
  const id = String(rawId || '').toUpperCase();
  const cached = roomCache.get(id);
  if (cached && !cached.destroyed) return cached;
  const row = await prisma.gameRoom.findUnique({ where: { id } });
  if (!row) return null;
  const room = fromRow(row);
  roomCache.set(id, room);
  if (room.game?.status === 'finished') markRoomFinished(room);
  return room;
}

async function makeRoomCode(): Promise<string> {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 100; attempt += 1) {
    let code = '';
    const bytes = crypto.randomBytes(5);
    for (const byte of bytes) code += alphabet[byte % alphabet.length];
    if (roomCache.has(code)) continue;
    const existing = await prisma.gameRoom.findUnique({ where: { id: code }, select: { id: true } });
    if (!existing) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function requireMember(room: RoomState, clientId: string): RoomMember {
  const member = room.members.find((m) => m.id === clientId);
  if (!member) throw forbidden('你不在这个房间中。');
  return member;
}

function memberFactionTaken(room: RoomState, faction: string, exceptId: string | null = null): boolean {
  return room.members.some((m) => m.id !== exceptId && m.faction === faction);
}

function maybeResolve(room: RoomState): void {
  if (room.status !== 'playing' || !room.game) return;
  const humans = room.game.players.filter((p: any) => !p.isAI && !p.eliminated);
  if (humans.some((p: any) => !p.submitted)) return;
  let combined: Record<string, any> = { ...room.orders };
  let guard = 0;
  while (room.game.status === 'playing' && guard < 24) {
    guard += 1;
    const aiOrders = generateAllAIOrders(room.game);
    resolveRound(room.game, { ...combined, ...aiOrders });
    room.orders = {};
    combined = {};
    const activeHumans = room.game.players.filter((p: any) => !p.isAI && !p.eliminated);
    if (room.game.status !== 'playing' || activeHumans.length > 0) break;
  }
}

export async function createRoom(body: any): Promise<{ status: number; payload: unknown }> {
  const clientId = cleanClientId(body.clientId);
  if (!clientId) throw badRequest('缺少客户端标识。');
  const maxPlayers = Number(body.maxPlayers);
  if (![2, 3, 4].includes(maxPlayers)) throw badRequest('玩家人数只能是 2、3 或 4。');
  const code = await makeRoomCode();
  const room: RoomState = {
    id: code,
    hostId: clientId,
    maxPlayers,
    aiFill: Boolean(body.aiFill),
    status: 'lobby',
    members: [{ id: clientId, name: cleanName(body.name), faction: null }],
    game: null,
    orders: {},
    chat: [],
    chatSeq: 0,
    lastChatAt: {},
    version: 1,
    chatVersion: 0,
    updatedAt: Date.now(),
    finishedAt: null,
  };
  roomCache.set(code, room);
  await persistRoomNow(room);
  return { status: 201, payload: publicState(room, clientId) };
}

export async function getRoomState(roomId: string, clientId: string) {
  const room = await getRoom(roomId);
  if (!room) throw notFound('没有找到这个房间，请检查房间码。');
  return publicState(room, cleanClientId(clientId));
}

export async function ensureRoomExists(roomId: string): Promise<RoomState> {
  const room = await getRoom(roomId);
  if (!room) throw notFound('没有找到这个房间，请检查房间码。');
  return room;
}

export async function handleRoomAction(
  roomId: string,
  action: string | undefined,
  subId: string | undefined,
  body: any,
): Promise<unknown> {
  const room = await getRoom(roomId);
  if (!room) throw notFound('没有找到这个房间，请检查房间码。');
  const clientId = cleanClientId(body.clientId);
  room.updatedAt = Date.now();

  if (action === 'join') {
    if (room.status !== 'lobby') {
      const existing = room.members.find((m) => m.id === clientId);
      if (!existing) throw conflict('对局已经开始，无法中途加入。');
    } else {
      let member = room.members.find((m) => m.id === clientId);
      if (!member) {
        if (room.members.length >= room.maxPlayers) throw conflict('这个房间已经坐满了。');
        member = { id: clientId, name: cleanName(body.name), faction: null };
        room.members.push(member);
      } else if (body.name) {
        member.name = cleanName(body.name);
      }
    }
    touchRoom(room);
    schedulePersist(room);
    broadcast(room);
    return publicState(room, clientId);
  }

  const member = requireMember(room, clientId);

  if (action === 'faction') {
    if (room.status !== 'lobby') throw conflict('对局已经开始，不能更换阵营。');
    const faction = String(body.faction || '');
    if (!FACTIONS[faction]) throw badRequest('未知的阵营。');
    if (memberFactionTaken(room, faction, member.id)) throw conflict('这个阵营已经被其他玩家选择。');
    member.faction = faction;
    touchRoom(room);
    schedulePersist(room);
    broadcast(room);
    return publicState(room, clientId);
  }

  if (action === 'start') {
    if (member.id !== room.hostId) throw forbidden('只有房主可以开始游戏。');
    if (room.status !== 'lobby') throw conflict('游戏已经开始。');
    const humans = room.members;
    if (humans.some((m) => !m.faction)) throw badRequest('所有玩家都需要先选择一个阵营。');
    if (!room.aiFill && humans.length !== room.maxPlayers) throw badRequest(`还需要 ${room.maxPlayers - humans.length} 位玩家加入。`);
    const aiCount = room.aiFill ? Math.max(0, room.maxPlayers - humans.length) : 0;
    if (humans.length + aiCount < 2) throw badRequest('至少需要 2 位领主才能开始。');
    const unused = FACTION_ORDER.filter((id) => !humans.some((m) => m.faction === id)).slice(0, aiCount);
    const seats = humans.map((m) => ({ id: m.id, name: m.name, faction: m.faction, isAI: false }));
    for (let i = 0; i < aiCount; i += 1) {
      const faction = unused[i] || FACTION_ORDER.find((id) => !seats.some((s) => s.faction === id))!;
      seats.push({ id: `ai-${room.id}-${i + 1}`, name: `${FACTIONS[faction].name}·${AI_NAMES[faction]}`, faction, isAI: true });
    }
    room.game = createGame(seats);
    room.orders = {};
    room.status = 'playing';
    // 准备阶段的聊天记录保留到对局中继续使用，只有新开一局（rematch）才会清空
    touchRoom(room);
    schedulePersist(room);
    broadcast(room);
    return publicState(room, clientId);
  }

  if (action === 'submit') {
    if (room.status !== 'playing') throw conflict('当前不在部署阶段。');
    if (room.game?.status !== 'playing') throw conflict('对局已经结束。');
    const player = room.game.players.find((p: any) => p.id === member.id);
    if (!player) throw forbidden('你不在本局游戏中。');
    const result = submitHumanOrders(room.game, member.id, body.orders || []) as
      | { ok: true; orders: any }
      | { ok: false; error: string };
    if (!result.ok) throw badRequest(result.error);
    room.orders[member.id] = result.orders;
    player.submitted = true;
    maybeResolve(room);
    touchRoom(room);
    if (room.game.status === 'finished') markRoomFinished(room);
    else schedulePersist(room);
    broadcast(room);
    return publicState(room, clientId);
  }

  if (action === 'propose') {
    if (room.status !== 'playing') throw conflict('对局已经结束。');
    if (room.game?.status !== 'playing') throw conflict('对局已经结束。');
    const targetId = String(body.targetId || '');
    const result = createProposal(room.game, member.id, targetId, String(body.type ?? ''), Number(body.duration ?? 0)) as
      | { ok: true; proposal: any }
      | { ok: false; error: string };
    if (!result.ok) throw badRequest(result.error);
    const target = room.game.players.find((p: any) => p.id === targetId);
    if (target?.isAI) resolveAIProposal(room.game, result.proposal);
    touchRoom(room);
    schedulePersist(room);
    broadcast(room);
    return publicState(room, clientId);
  }

  if (action === 'respondProposal' && subId) {
    if (room.status !== 'playing' || room.game?.status !== 'playing') throw conflict('对局已经结束。');
    const result = respondToProposal(room.game, String(subId), member.id, Boolean(body.accept)) as
      | { ok: true }
      | { ok: false; error: string };
    if (!result.ok) throw badRequest(result.error);
    touchRoom(room);
    schedulePersist(room);
    broadcast(room);
    return publicState(room, clientId);
  }

  if (action === 'dissolve') {
    if (room.status !== 'playing' || room.game?.status !== 'playing') throw conflict('对局已经结束。');
    const result = dissolveAlliance(room.game, member.id, String(body.targetId || '')) as { ok: true } | { ok: false; error: string };
    if (!result.ok) throw badRequest(result.error);
    touchRoom(room);
    schedulePersist(room);
    broadcast(room);
    return publicState(room, clientId);
  }

  if (action === 'chat') {
    const inLobby = room.status === 'lobby';
    const inPlaying = room.game?.status === 'playing';
    if (!inLobby && !inPlaying) throw conflict('房间已结束，无法继续聊天。');
    const now = Date.now();
    if (now - (room.lastChatAt?.[clientId] || 0) < 650) throw new HttpError(429, '消息发送得有点快，稍等一下。');
    const text = cleanChatText(body.text);
    if (!text) throw badRequest('消息不能为空。');
    let senderName = member.name;
    let senderFaction = member.faction || '';
    if (!inLobby) {
      const gamePlayer = room.game?.players.find((p: any) => p.id === clientId);
      if (!gamePlayer) throw forbidden('你不在本局游戏中。');
      senderName = gamePlayer.name;
      senderFaction = gamePlayer.faction || '';
    }
    room.lastChatAt ||= {};
    room.lastChatAt[clientId] = now;
    room.chatSeq = (room.chatSeq || 0) + 1;
    room.chat ||= [];
    const message: RoomChatMessage = {
      id: `c${room.chatSeq}`,
      from: clientId,
      name: senderName,
      faction: senderFaction,
      text,
      ts: now,
    };
    room.chat.push(message);
    if (room.chat.length > MAX_CHAT) room.chat.splice(0, room.chat.length - MAX_CHAT);
    room.chatVersion = (room.chatVersion || 0) + 1;
    // 聊天只存内存，不触发数据库写入
    broadcastChat(room, message);
    return { ...publicState(room, clientId), chatMessage: message };
  }

  if (action === 'rematch') {
    if (member.id !== room.hostId) throw forbidden('只有房主可以发起再来一局。');
    if (room.game?.status === 'playing') throw conflict('对局还在进行中。');
    clearFinishedState(room);
    room.status = 'lobby';
    room.game = null;
    room.orders = {};
    room.chat = [];
    room.chatSeq = 0;
    room.lastChatAt = {};
    room.chatVersion = (room.chatVersion || 0) + 1;
    touchRoom(room);
    schedulePersist(room);
    broadcast(room);
    return publicState(room, clientId);
  }

  if (action === 'leave') {
    const existing = room.members.find((m) => m.id === clientId);
    if (!existing) return { ok: true };
    const inGame = room.status !== 'lobby';
    room.members = room.members.filter((m) => m.id !== clientId);
    if (room.members.length === 0) {
      await destroyRoom(room.id, 'empty');
      return { ok: true, destroyed: true };
    }
    if (inGame && room.game) {
      const player = room.game.players.find((p: any) => p.id === clientId);
      if (player && !player.isAI && room.game.status === 'playing' && !player.eliminated) {
        // 主动退出对局：退出争夺，避免其余玩家因为等待其部署而卡住
        player.eliminated = true;
        player.submitted = true;
        maybeResolve(room);
      }
    }
    if (room.hostId === clientId) {
      const nextHost = room.members.find((m) => !room.game || room.game.players.some((p: any) => p.id === m.id && !p.isAI));
      room.hostId = (nextHost || room.members[0]).id;
    }
    touchRoom(room);
    if (room.game?.status === 'finished') markRoomFinished(room);
    else schedulePersist(room);
    broadcast(room);
    return { ok: true };
  }

  if (action === 'destroy') {
    if (member.id !== room.hostId) throw forbidden('只有房主可以结束房间。');
    if (room.game?.status === 'playing') throw conflict('对局进行中，不能结束房间。');
    await destroyRoom(room.id, 'ended');
    return { ok: true, destroyed: true };
  }

  throw notFound('未知的房间操作。');
}

/** 清理闲置房间与过期数据库记录；进行中的房间结束后立即销毁。 */
export async function cleanOldRooms(): Promise<void> {
  const now = Date.now();
  for (const [id, room] of [...roomCache.entries()]) {
    if (room.destroyed) continue;
    const finished = room.game?.status === 'finished';
    const hasStreams = (roomStreams.get(id)?.size || 0) > 0;
    const idle = now - (room.updatedAt || 0);
    const limit = finished ? FINISHED_GRACE_MS : hasStreams ? PLAYING_IDLE_MS : LOBBY_IDLE_MS;
    if (idle > limit) await destroyRoom(id, finished ? 'finished' : 'expired');
  }
  const liveIds = [...roomCache.keys()];
  await prisma.gameRoom.deleteMany({
    where: {
      updatedAt: { lt: new Date(now - DB_STALE_MS) },
      ...(liveIds.length ? { id: { notIn: liveIds } } : {}),
    },
  });
}

/** 关闭服务前把尚未落库的房间状态刷入数据库。 */
export async function flushAllRooms(): Promise<void> {
  const tasks: Promise<void>[] = [];
  for (const room of roomCache.values()) {
    if (room.destroyed || !room.dirty) continue;
    cancelPersistTimer(room);
    room.dirty = false;
    const snapshot = toRow(room);
    const roomId = room.id;
    tasks.push(enqueueRoomWrite(roomId, async () => {
      if (room.destroyed) return;
      await prisma.gameRoom.upsert({
        where: { id: roomId },
        create: { id: roomId, ...snapshot },
        update: snapshot,
      });
    }));
  }
  await Promise.allSettled(tasks);
  await Promise.allSettled([...writeChains.values()]);
}
