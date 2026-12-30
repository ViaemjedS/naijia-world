import crypto from 'node:crypto';
import type { Response } from 'express';
import { prisma } from '../prisma.js';
import { HttpError, badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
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
}

/** 进程内缓存 + SSE 连接表；数据以 MySQL 为准，缓存可随重启重建。 */
const roomCache = new Map<string, RoomState>();
const roomStreams = new Map<string, Map<string, Response>>();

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

// ---------- MySQL 持久化 ----------
function toRow(room: RoomState) {
  return {
    hostId: room.hostId,
    maxPlayers: room.maxPlayers,
    aiFill: room.aiFill,
    status: room.status,
    version: room.version,
    chatVersion: room.chatVersion,
    data: {
      members: room.members,
      game: room.game,
      orders: room.orders,
      chat: room.chat,
      chatSeq: room.chatSeq,
      lastChatAt: room.lastChatAt,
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
  chatVersion: number;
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
    chatVersion: row.chatVersion,
    members: data.members || [],
    game: data.game ?? null,
    orders: data.orders || {},
    chat: data.chat || [],
    chatSeq: data.chatSeq || 0,
    lastChatAt: data.lastChatAt || {},
    updatedAt: row.updatedAt.getTime(),
  };
}

async function persistRoom(room: RoomState): Promise<void> {
  const row = toRow(room);
  await prisma.gameRoom.upsert({
    where: { id: room.id },
    create: { id: room.id, ...row },
    update: row,
  });
}

async function getRoom(rawId: string): Promise<RoomState | null> {
  const id = String(rawId || '').toUpperCase();
  const cached = roomCache.get(id);
  if (cached) return cached;
  const row = await prisma.gameRoom.findUnique({ where: { id } });
  if (!row) return null;
  const room = fromRow(row);
  roomCache.set(id, room);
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
  };
  roomCache.set(code, room);
  await persistRoom(room);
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
    await persistRoom(room);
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
    await persistRoom(room);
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
    room.chat = [];
    room.chatSeq = 0;
    room.lastChatAt = {};
    room.chatVersion = (room.chatVersion || 0) + 1;
    touchRoom(room);
    await persistRoom(room);
    broadcast(room);
    return publicState(room, clientId);
  }

  if (action === 'submit') {
    if (room.status !== 'playing') throw conflict('当前不在部署阶段。');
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
    await persistRoom(room);
    broadcast(room);
    return publicState(room, clientId);
  }

  if (action === 'propose') {
    if (room.status !== 'playing') throw conflict('对局已经结束。');
    const targetId = String(body.targetId || '');
    const result = createProposal(room.game, member.id, targetId, String(body.type ?? ''), Number(body.duration ?? 0)) as
      | { ok: true; proposal: any }
      | { ok: false; error: string };
    if (!result.ok) throw badRequest(result.error);
    const target = room.game.players.find((p: any) => p.id === targetId);
    if (target?.isAI) resolveAIProposal(room.game, result.proposal);
    touchRoom(room);
    await persistRoom(room);
    broadcast(room);
    return publicState(room, clientId);
  }

  if (action === 'respondProposal' && subId) {
    if (room.status !== 'playing') throw conflict('对局已经结束。');
    const result = respondToProposal(room.game, String(subId), member.id, Boolean(body.accept)) as
      | { ok: true }
      | { ok: false; error: string };
    if (!result.ok) throw badRequest(result.error);
    touchRoom(room);
    await persistRoom(room);
    broadcast(room);
    return publicState(room, clientId);
  }

  if (action === 'dissolve') {
    if (room.status !== 'playing') throw conflict('对局已经结束。');
    const result = dissolveAlliance(room.game, member.id, String(body.targetId || '')) as { ok: true } | { ok: false; error: string };
    if (!result.ok) throw badRequest(result.error);
    touchRoom(room);
    await persistRoom(room);
    broadcast(room);
    return publicState(room, clientId);
  }

  if (action === 'chat') {
    if (room.status !== 'playing') throw conflict('进入对局后才能发送聊天消息。');
    const now = Date.now();
    if (now - (room.lastChatAt?.[clientId] || 0) < 650) throw new HttpError(429, '消息发送得有点快，稍等一下。');
    const text = cleanChatText(body.text);
    if (!text) throw badRequest('消息不能为空。');
    const gamePlayer = room.game?.players.find((p: any) => p.id === clientId);
    if (!gamePlayer) throw forbidden('你不在本局游戏中。');
    room.lastChatAt ||= {};
    room.lastChatAt[clientId] = now;
    room.chatSeq = (room.chatSeq || 0) + 1;
    room.chat ||= [];
    room.chat.push({ id: `c${room.chatSeq}`, from: clientId, name: gamePlayer.name, faction: gamePlayer.faction, text, ts: now });
    if (room.chat.length > 80) room.chat.splice(0, room.chat.length - 80);
    room.chatVersion = (room.chatVersion || 0) + 1;
    await persistRoom(room);
    broadcast(room);
    return publicState(room, clientId);
  }

  if (action === 'rematch') {
    if (member.id !== room.hostId) throw forbidden('只有房主可以发起再来一局。');
    room.status = 'lobby';
    room.game = null;
    room.orders = {};
    room.chat = [];
    room.chatSeq = 0;
    room.lastChatAt = {};
    room.chatVersion = (room.chatVersion || 0) + 1;
    touchRoom(room);
    await persistRoom(room);
    broadcast(room);
    return publicState(room, clientId);
  }

  if (action === 'leave') {
    if (room.status === 'lobby') {
      room.members = room.members.filter((m) => m.id !== clientId);
      if (room.members.length === 0) {
        roomCache.delete(room.id);
        roomStreams.delete(room.id);
        await prisma.gameRoom.deleteMany({ where: { id: room.id } });
      } else {
        if (room.hostId === clientId) room.hostId = room.members[0].id;
        touchRoom(room);
        await persistRoom(room);
        broadcast(room);
      }
    }
    return { ok: true };
  }

  throw notFound('未知的房间操作。');
}

/** 清理 12 小时未活动的房间（内存 + MySQL）。 */
export async function cleanOldRooms(): Promise<void> {
  const cutoff = Date.now() - 12 * 60 * 60 * 1000;
  for (const [id, room] of roomCache.entries()) {
    if (room.updatedAt < cutoff) {
      roomCache.delete(id);
      roomStreams.delete(id);
    }
  }
  await prisma.gameRoom.deleteMany({ where: { updatedAt: { lt: new Date(cutoff) } } });
}
