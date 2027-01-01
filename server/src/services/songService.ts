import crypto from 'node:crypto';
import type { Response } from 'express';
import { prisma } from '../prisma.js';
import { SONG_CATALOG, type SongDef } from '../data/songCatalog.js';
import { badRequest, conflict, forbidden, notFound, tooMany } from '../lib/errors.js';
import type { AuthUser } from './authService.js';
import { emitSocialEvent } from './socialService.js';
import {
  buildMusicTrack,
  ensureMusicPlayable,
  fetchMusicLyrics,
  getMusicAccountBrief,
  getRememberedMusicSummary,
  isExternalSongId,
  resolveMusicAudio,
  searchAllSongs,
} from './musicService.js';

// ---------- 常量 ----------
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_MEMBERS = 20;
const MAX_ROOMS = 80;
const MAX_QUEUE = 40;
const MAX_PENDING_PER_USER = 6;
const MAX_CHAT = 120;
const CHAT_MAX_LEN = 200;
const CHAT_COOLDOWN_MS = 350;
const INVITE_TTL_MS = 10 * 60 * 1000;
const EMPTY_ROOM_TTL_MS = 20 * 60 * 1000;
const IDLE_ROOM_TTL_MS = 6 * 60 * 60 * 1000;
const API_PRESENCE_WINDOW_MS = 10 * 1000;

const SONG_BY_ID = new Map<string, SongDef>(SONG_CATALOG.map((song) => [song.id, song]));
/** 外部（网易云音乐开放平台）曲目注册表：仅在内存中保留，最多 MAX_EXTERNAL_TRACKS 首，优先淘汰未被房间引用的旧曲目。 */
const externalTracks = new Map<string, SongDef>();
const MAX_EXTERNAL_TRACKS = 400;

function songById(songId: string): SongDef | undefined {
  return SONG_BY_ID.get(songId) || externalTracks.get(songId);
}

function isTrackReferenced(songId: string): boolean {
  for (const room of rooms.values()) {
    if (room.current?.songId === songId) return true;
    if (room.queue.some((item) => item.songId === songId)) return true;
  }
  return false;
}

function rememberExternalTrack(track: SongDef): void {
  externalTracks.delete(track.id);
  externalTracks.set(track.id, track);
  if (externalTracks.size <= MAX_EXTERNAL_TRACKS) return;
  for (const [id] of externalTracks) {
    if (externalTracks.size <= MAX_EXTERNAL_TRACKS) break;
    if (!isTrackReferenced(id)) externalTracks.delete(id);
  }
}

export function songSummary(song: SongDef) {
  return {
    id: song.id,
    source: song.source,
    title: song.title,
    artist: song.artist,
    album: song.album,
    tags: song.tags,
    icon: song.icon,
    palette: song.palette,
    durationMs: song.durationMs,
    audioUrl: song.audioUrl,
    coverUrl: song.coverUrl,
  };
}

// ---------- 类型 ----------
interface SongMember {
  id: string;
  nickname: string;
  avatar: string;
  isGuest: boolean;
  joinedAt: number;
  /** 无 SSE 连接时的活跃时间（如纯 API 调用）；SSE 断线时置 0 代表离线。 */
  seenAt: number;
}

interface QueueItem {
  itemId: string;
  songId: string;
  addedBy: { id: string; nickname: string };
  addedAt: number;
}

interface CurrentSong {
  songId: string;
  startedAt: number;
  durationMs: number;
  requestedBy: { id: string; nickname: string } | null;
}

interface SystemChatMessage {
  id: string;
  kind: 'system';
  text: string;
  ts: number;
}

interface UserChatMessage {
  id: string;
  kind: 'user';
  text: string;
  ts: number;
  sender: { id: string; nickname: string; avatar: string };
}

type ChatMessage = SystemChatMessage | UserChatMessage;

interface SongRoom {
  code: string;
  name: string;
  hostId: string;
  createdAt: number;
  version: number;
  members: Map<string, SongMember>;
  queue: QueueItem[];
  current: CurrentSong | null;
  skipVotes: Set<string>;
  chat: ChatMessage[];
  timer: NodeJS.Timeout | null;
  emptySince: number | null;
  lastActivityAt: number;
  lastChatAt: Map<string, number>;
}

interface SongInvite {
  id: string;
  code: string;
  roomName: string;
  toUserId: string;
  from: { id: string; nickname: string; avatar: string };
  createdAt: number;
  expiresAt: number;
}

interface ProfileLite {
  id: string;
  nickname: string;
  avatar: string;
  isGuest: boolean;
}

// ---------- 内存状态 ----------
const rooms = new Map<string, SongRoom>();
const invites = new Map<string, SongInvite>();
/** 用户 → 其所有 SSE 连接（单用户一条总线，同时接收邀请与所在房间事件）。 */
const streams = new Map<string, Set<Response>>();

// ---------- 工具函数 ----------
function randomId(bytes = 6): string {
  return crypto.randomBytes(bytes).toString('hex');
}

function randomCode(length = 5): string {
  const out: string[] = [];
  while (out.length < length) {
    for (const byte of crypto.randomBytes(length * 2)) {
      const limit = 256 - (256 % CODE_ALPHABET.length);
      if (byte < limit) {
        out.push(CODE_ALPHABET[byte % CODE_ALPHABET.length]);
        if (out.length === length) break;
      }
    }
  }
  return out.join('');
}

export function normalizeSongRoomCode(input: unknown): string {
  return String(input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

function cleanRoomName(value: unknown): string {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
}

function cleanChatText(value: unknown): string {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim()
    .slice(0, CHAT_MAX_LEN);
}

async function loadProfile(user: AuthUser): Promise<ProfileLite> {
  const row = await prisma.user.findUnique({
    where: { id: user.id },
    select: { id: true, username: true, nickname: true, avatar: true, isGuest: true },
  });
  if (!row) throw notFound('没有找到这位领主。');
  return {
    id: row.id,
    nickname: (row.nickname || '').trim() || row.username,
    avatar: row.avatar || '',
    isGuest: row.isGuest,
  };
}

function onlineMemberIds(room: SongRoom): Set<string> {
  const now = Date.now();
  const online = new Set<string>();
  for (const member of room.members.values()) {
    const connected = (streams.get(member.id)?.size || 0) > 0;
    const recentlyActive = member.seenAt > 0 && now - member.seenAt < API_PRESENCE_WINDOW_MS;
    if (connected || recentlyActive) online.add(member.id);
  }
  return online;
}

function touchRoom(room: SongRoom): void {
  room.lastActivityAt = Date.now();
}

function touchMember(room: SongRoom, userId: string): void {
  const member = room.members.get(userId);
  if (member) member.seenAt = Date.now();
  room.lastActivityAt = Date.now();
}

function bumpRoom(room: SongRoom): void {
  room.version += 1;
  room.lastActivityAt = Date.now();
}

function appendChat(room: SongRoom, message: ChatMessage): void {
  room.chat.push(message);
  if (room.chat.length > MAX_CHAT) room.chat.splice(0, room.chat.length - MAX_CHAT);
  room.lastActivityAt = Date.now();
}

function publicInvite(invite: SongInvite) {
  const room = rooms.get(invite.code);
  return {
    id: invite.id,
    code: invite.code,
    roomName: room?.name || invite.roomName,
    from: invite.from,
    createdAt: invite.createdAt,
    expiresAt: invite.expiresAt,
    memberCount: room?.members.size || 0,
    onlineCount: room ? onlineMemberIds(room).size : 0,
  };
}

function publicChat(room: SongRoom): ChatMessage[] {
  return room.chat.slice(-MAX_CHAT);
}

function publicRoom(room: SongRoom) {
  const online = onlineMemberIds(room);
  const onlineCount = online.size;
  const required = Math.max(1, Math.ceil(onlineCount / 2));
  return {
    code: room.code,
    name: room.name,
    hostId: room.hostId,
    version: room.version,
    createdAt: room.createdAt,
    onlineCount,
    members: [...room.members.values()]
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map((m) => ({
        id: m.id,
        nickname: m.nickname,
        avatar: m.avatar,
        isGuest: m.isGuest,
        isHost: m.id === room.hostId,
        online: online.has(m.id),
      })),
    queue: room.queue.map((item) => {
      const song = songById(item.songId);
      return {
        itemId: item.itemId,
        songId: item.songId,
        title: song?.title || '未知曲目',
        artist: song?.artist || '',
        durationMs: song?.durationMs || 0,
        icon: song?.icon || 'music',
        palette: song?.palette || null,
        coverUrl: song?.coverUrl || '',
        source: song?.source || 'builtin',
        addedBy: item.addedBy,
        addedAt: item.addedAt,
      };
    }),
    current: room.current
      ? {
          ...room.current,
          song: (() => {
            const song = songById(room.current!.songId);
            return song ? songSummary(song) : null;
          })(),
        }
      : null,
    skipVote: room.current
      ? {
          voterIds: [...room.skipVotes].filter((id) => online.has(id)),
          required,
          onlineCount,
        }
      : null,
  };
}

function enterPayload(room: SongRoom, _userId: string) {
  return {
    code: room.code,
    room: publicRoom(room),
    chat: publicChat(room),
  };
}

// ---------- SSE 发送 ----------
function sseWrite(res: Response, event: string, data: unknown): void {
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch {
    /* 连接已断开 */
  }
}

function sendToUser(userId: string, event: string, data: unknown): void {
  const set = streams.get(userId);
  if (!set || !set.size) return;
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of set) {
    try {
      res.write(payload);
    } catch {
      /* 连接已断开 */
    }
  }
}

function broadcastRoom(room: SongRoom): void {
  const payload = `event: room\ndata: ${JSON.stringify({ code: room.code, serverNow: Date.now(), room: publicRoom(room) })}\n\n`;
  for (const member of room.members.values()) {
    const set = streams.get(member.id);
    if (!set || !set.size) continue;
    for (const res of set) {
      try {
        res.write(payload);
      } catch {
        /* 连接已断开 */
      }
    }
  }
}

function emitChat(room: SongRoom, message: ChatMessage): void {
  const payload = `event: chat\ndata: ${JSON.stringify({ code: room.code, message })}\n\n`;
  for (const member of room.members.values()) {
    const set = streams.get(member.id);
    if (!set || !set.size) continue;
    for (const res of set) {
      try {
        res.write(payload);
      } catch {
        /* 连接已断开 */
      }
    }
  }
}

function pushSystem(room: SongRoom, text: string): void {
  const message: SystemChatMessage = { id: `s-${randomId(5)}`, kind: 'system', text, ts: Date.now() };
  appendChat(room, message);
  emitChat(room, message);
}

// ---------- 播放推进 ----------
function startNext(room: SongRoom): CurrentSong | null {
  if (room.timer) {
    clearTimeout(room.timer);
    room.timer = null;
  }
  room.skipVotes.clear();
  while (room.queue.length) {
    const item = room.queue.shift()!;
    const song = songById(item.songId);
    if (!song) continue;
    const startedAt = Date.now();
    const current: CurrentSong = {
      songId: song.id,
      startedAt,
      durationMs: song.durationMs,
      requestedBy: item.addedBy,
    };
    room.current = current;
    const timer = setTimeout(() => {
      if (!rooms.has(room.code)) return;
      if (room.current !== current) return;
      startNext(room);
      bumpRoom(room);
      broadcastRoom(room);
    }, Math.max(0, song.durationMs) + 40);
    timer.unref?.();
    room.timer = timer;
    return current;
  }
  room.current = null;
  return null;
}

function skipCurrent(room: SongRoom): void {
  const old = room.current;
  if (!old) return;
  const oldTitle = songById(old.songId)?.title || '当前歌曲';
  const next = startNext(room);
  bumpRoom(room);
  const nextTitle = next ? songById(next.songId)?.title || '下一首' : '';
  pushSystem(room, next ? `切歌通过：《${oldTitle}》→《${nextTitle}》` : '切歌通过，队列暂时空了。');
  broadcastRoom(room);
}

/** 若在线上成员同意票数达到半数（向上取整），自动切歌并广播。 */
function applySkipIfPassed(room: SongRoom): boolean {
  const online = onlineMemberIds(room);
  for (const id of [...room.skipVotes]) {
    if (!online.has(id)) room.skipVotes.delete(id);
  }
  if (!room.current) {
    room.skipVotes.clear();
    return false;
  }
  const onlineCount = online.size;
  if (!onlineCount) return false;
  const required = Math.max(1, Math.ceil(onlineCount / 2));
  if (room.skipVotes.size < required) return false;
  skipCurrent(room);
  return true;
}

// ---------- 房间回收 ----------
function destroyRoom(room: SongRoom, reason: string): void {
  if (!rooms.has(room.code)) return;
  if (room.timer) {
    clearTimeout(room.timer);
    room.timer = null;
  }
  rooms.delete(room.code);
  for (const [id, inv] of invites) {
    if (inv.code === room.code) invites.delete(id);
  }
  const payload = `event: closed\ndata: ${JSON.stringify({ code: room.code, reason })}\n\n`;
  for (const member of room.members.values()) {
    const set = streams.get(member.id);
    if (!set || !set.size) continue;
    for (const res of set) {
      try {
        res.write(payload);
      } catch {
        /* 连接已断开 */
      }
    }
  }
}

function removeMember(room: SongRoom, userId: string): void {
  const member = room.members.get(userId);
  if (!member) return;
  const wasHost = room.hostId === userId;
  room.members.delete(userId);
  room.skipVotes.delete(userId);
  room.lastChatAt.delete(userId);
  if (room.members.size === 0) {
    destroyRoom(room, '房间已没有成员，自动结束。');
    return;
  }
  if (wasHost) {
    const nextHost = [...room.members.values()].sort((a, b) => a.joinedAt - b.joinedAt)[0];
    room.hostId = nextHost.id;
  }
  bumpRoom(room);
  pushSystem(room, `${member.nickname} 离开了房间`);
  if (wasHost) {
    const nextHost = room.members.get(room.hostId);
    if (nextHost) pushSystem(room, `新房主是 ${nextHost.nickname}`);
  }
  if (!applySkipIfPassed(room)) broadcastRoom(room);
}

function pruneInvites(): void {
  const now = Date.now();
  for (const [id, inv] of invites) {
    if (inv.expiresAt <= now || !rooms.has(inv.code)) invites.delete(id);
  }
}

function inviteListFor(userId: string) {
  pruneInvites();
  return [...invites.values()]
    .filter((inv) => inv.toUserId === userId && inv.expiresAt > Date.now() && rooms.has(inv.code))
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(publicInvite);
}

// ---------- 对外：曲库与邀请 ----------
export function songCatalog(): SongDef[] {
  return SONG_CATALOG;
}

export function getInvites(userId: string) {
  return inviteListFor(userId);
}

export async function dismissInvite(userId: string, inviteId: string) {
  const inv = invites.get(String(inviteId || ''));
  if (inv && inv.toUserId === userId) invites.delete(inv.id);
  return { ok: true };
}

// ---------- 对外：房间操作 ----------
export async function createSongRoom(user: AuthUser, rawName: unknown) {
  if (rooms.size >= MAX_ROOMS) throw tooMany('当前听歌房间过多，请稍后再试。');
  const profile = await loadProfile(user);
  let code = '';
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const candidate = randomCode(5);
    if (!rooms.has(candidate)) {
      code = candidate;
      break;
    }
  }
  if (!code) throw conflict('房间码已用尽，请稍后再试。');
  const now = Date.now();
  const name = cleanRoomName(rawName) || `${profile.nickname}的听歌房`;
  const room: SongRoom = {
    code,
    name,
    hostId: profile.id,
    createdAt: now,
    version: 1,
    members: new Map([[profile.id, { ...profile, joinedAt: now, seenAt: now }]]),
    queue: [],
    current: null,
    skipVotes: new Set(),
    chat: [],
    timer: null,
    emptySince: streams.get(profile.id)?.size ? null : now,
    lastActivityAt: now,
    lastChatAt: new Map(),
  };
  rooms.set(code, room);
  pushSystem(room, `${profile.nickname} 创建了房间`);
  return enterPayload(room, profile.id);
}

export async function joinSongRoom(user: AuthUser, rawCode: unknown) {
  const code = normalizeSongRoomCode(rawCode);
  if (code.length !== 5) throw badRequest('房间码应为 5 位字母或数字。');
  const room = rooms.get(code);
  if (!room) throw notFound('房间不存在或已结束。');
  let member = room.members.get(user.id);
  if (!member) {
    if (room.members.size >= MAX_MEMBERS) throw conflict('房间人数已满（上限 20 人）。');
    if (rooms.size >= MAX_ROOMS && !rooms.has(code)) throw tooMany('当前听歌房间过多，请稍后再试。');
    // 每个用户同时只在一个听歌房间：加入前自动退出其他房间
    for (const other of [...rooms.values()]) {
      if (other.code !== room.code && other.members.has(user.id)) removeMember(other, user.id);
    }
    const profile = await loadProfile(user);
    const now = Date.now();
    member = { ...profile, joinedAt: now, seenAt: now };
    room.members.set(user.id, member);
    room.emptySince = null;
    bumpRoom(room);
    pushSystem(room, `${member.nickname} 加入了房间`);
    applySkipIfPassed(room); // 人数变化可能影响阈值（虽然通常是变高）
    // applySkipIfPassed 通过时会广播，否则这里补发
    if (rooms.has(room.code)) {
      // 如果 applySkipIfPassed 已经通过并广播，重复广播无实际危害，但保持一次以同步新成员在线状态
      const alreadySkipBroadcast = false;
      void alreadySkipBroadcast;
      broadcastRoom(room);
    }
  } else {
    const profile = await loadProfile(user);
    member.nickname = profile.nickname;
    member.avatar = profile.avatar;
    member.isGuest = profile.isGuest;
    touchMember(room, user.id);
    room.emptySince = null;
    broadcastRoom(room);
  }
  // 接受邀请后清理该房间发给自己的邀请
  for (const [id, inv] of invites) {
    if (inv.toUserId === user.id && inv.code === room.code) invites.delete(id);
  }
  return enterPayload(room, user.id);
}

export async function leaveSongRoom(user: AuthUser, rawCode: unknown) {
  const room = rooms.get(normalizeSongRoomCode(rawCode));
  if (!room || !room.members.has(user.id)) return { ok: true };
  removeMember(room, user.id);
  return { ok: true };
}

async function resolveTrackForQueue(songId: string): Promise<SongDef> {
  const builtin = SONG_BY_ID.get(songId);
  if (builtin) return builtin;
  if (!isExternalSongId(songId)) throw badRequest('歌曲不存在。');
  const existing = externalTracks.get(songId);
  if (existing) return existing;
  const summary = getRememberedMusicSummary(songId);
  if (!summary) throw conflict('搜索结果已过期，请重新搜索这首歌。');
  const [playable, lyrics] = await Promise.all([
    ensureMusicPlayable(songId).catch(() => ({ ok: false, message: '' })),
    fetchMusicLyrics(summary).catch(() => []),
  ]);
  if (!playable.ok) throw conflict(playable.message || '这首歌暂时无法播放，换一首试试。');
  const track = buildMusicTrack(summary, lyrics);
  rememberExternalTrack(track);
  return track;
}

export async function queueSong(user: AuthUser, rawCode: unknown, rawSongId: unknown) {
  const room = rooms.get(normalizeSongRoomCode(rawCode));
  if (!room) throw notFound('房间不存在或已结束。');
  let member = room.members.get(user.id);
  if (!member) throw forbidden('你不在这个房间里。');
  const rawId = String(rawSongId ?? '');
  if (!SONG_BY_ID.has(rawId) && !isExternalSongId(rawId)) throw badRequest('歌曲不存在。');
  if (room.queue.length >= MAX_QUEUE) throw conflict('队列已满，等当前歌曲播完再点吧。');
  if (room.current?.songId === rawId || room.queue.some((item) => item.songId === rawId)) {
    throw conflict('这首歌已经在播放或队列里了。');
  }
  const mineBefore = room.queue.filter((item) => item.addedBy.id === user.id).length;
  if (mineBefore >= MAX_PENDING_PER_USER) throw conflict(`每人最多同时点 ${MAX_PENDING_PER_USER} 首，等你的歌播放后再点吧。`);

  const song = await resolveTrackForQueue(rawId);

  // 解析外部歌曲期间状态可能变化，重新校验
  if (!rooms.has(room.code)) throw notFound('房间不存在或已结束。');
  member = room.members.get(user.id);
  if (!member) throw forbidden('你不在这个房间里。');
  if (room.queue.length >= MAX_QUEUE) throw conflict('队列已满，等当前歌曲播完再点吧。');
  if (room.current?.songId === song.id || room.queue.some((item) => item.songId === song.id)) {
    throw conflict('这首歌已经在播放或队列里了。');
  }
  const mine = room.queue.filter((item) => item.addedBy.id === user.id).length;
  if (mine >= MAX_PENDING_PER_USER) throw conflict(`每人最多同时点 ${MAX_PENDING_PER_USER} 首，等你的歌播放后再点吧。`);
  touchMember(room, user.id);
  const item: QueueItem = {
    itemId: randomId(6),
    songId: song.id,
    addedBy: { id: member.id, nickname: member.nickname },
    addedAt: Date.now(),
  };
  room.queue.push(item);
  let started = false;
  if (!room.current) {
    startNext(room);
    started = true;
  }
  bumpRoom(room);
  pushSystem(room, `${member.nickname} 点了一首《${song.title}》`);
  broadcastRoom(room);
  return { ok: true, started, room: publicRoom(room) };
}

export async function removeQueueItem(user: AuthUser, rawCode: unknown, itemId: unknown) {
  const room = rooms.get(normalizeSongRoomCode(rawCode));
  if (!room) throw notFound('房间不存在或已结束。');
  const member = room.members.get(user.id);
  if (!member) throw forbidden('你不在这个房间里。');
  const index = room.queue.findIndex((item) => item.itemId === String(itemId ?? ''));
  if (index < 0) throw notFound('这首歌已经不在队列里了。');
  const item = room.queue[index];
  if (item.addedBy.id !== user.id && room.hostId !== user.id) {
    throw forbidden('只能撤回自己点的歌（房主可以管理队列）。');
  }
  room.queue.splice(index, 1);
  touchMember(room, user.id);
  bumpRoom(room);
  broadcastRoom(room);
  return { ok: true, room: publicRoom(room) };
}

export async function voteSkipSong(user: AuthUser, rawCode: unknown) {
  const room = rooms.get(normalizeSongRoomCode(rawCode));
  if (!room) throw notFound('房间不存在或已结束。');
  const member = room.members.get(user.id);
  if (!member) throw forbidden('你不在这个房间里。');
  if (!room.current) throw badRequest('当前没有正在播放的歌曲。');
  member.seenAt = Date.now();
  let voted: boolean;
  if (room.skipVotes.has(user.id)) {
    room.skipVotes.delete(user.id);
    voted = false;
  } else {
    room.skipVotes.add(user.id);
    voted = true;
  }
  const skipped = applySkipIfPassed(room);
  if (!skipped) {
    bumpRoom(room);
    broadcastRoom(room);
  }
  return { ok: true, voted, skipped, room: publicRoom(room) };
}

export async function sendSongChat(user: AuthUser, rawCode: unknown, rawText: unknown) {
  const room = rooms.get(normalizeSongRoomCode(rawCode));
  if (!room) throw notFound('房间不存在或已结束。');
  const member = room.members.get(user.id);
  if (!member) throw forbidden('你不在这个房间里。');
  const text = cleanChatText(rawText);
  if (!text) throw badRequest('说点什么吧。');
  const now = Date.now();
  const last = room.lastChatAt.get(user.id) || 0;
  if (now - last < CHAT_COOLDOWN_MS) throw tooMany('发言太快了，歇一下再来。');
  room.lastChatAt.set(user.id, now);
  touchMember(room, user.id);
  const message: UserChatMessage = {
    id: randomId(8),
    kind: 'user',
    text,
    ts: now,
    sender: { id: member.id, nickname: member.nickname, avatar: member.avatar },
  };
  appendChat(room, message);
  emitChat(room, message);
  return { ok: true, message };
}

export async function inviteFriendsToRoom(user: AuthUser, rawCode: unknown, rawFriendIds: unknown) {
  const room = rooms.get(normalizeSongRoomCode(rawCode));
  if (!room) throw notFound('房间不存在或已结束。');
  const member = room.members.get(user.id);
  if (!member) throw forbidden('你不在这个房间里。');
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
  pruneInvites();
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
    if (room.members.has(friendId)) {
      skipped.push({ id: friendId, reason: '已在房间' });
      continue;
    }
    let existing: SongInvite | null = null;
    for (const inv of invites.values()) {
      if (inv.code === room.code && inv.from.id === user.id && inv.toUserId === friendId && inv.expiresAt > now) {
        existing = inv;
        break;
      }
    }
    let invite: SongInvite;
    if (existing) {
      existing.roomName = room.name;
      existing.expiresAt = now + INVITE_TTL_MS;
      invite = existing;
    } else {
      invite = {
        id: randomId(8),
        code: room.code,
        roomName: room.name,
        toUserId: friendId,
        from: { id: member.id, nickname: member.nickname, avatar: member.avatar },
        createdAt: now,
        expiresAt: now + INVITE_TTL_MS,
      };
      invites.set(invite.id, invite);
    }
    const payload = publicInvite(invite);
    sendToUser(friendId, 'invite', { invite: payload });
    // 同步推送到会客厅 SSE：即使用户不在奶歌页，导航栏「通知」也能实时收到房间邀请
    emitSocialEvent([friendId], 'song-invite', { invite: payload });
    invited += 1;
  }
  touchMember(room, user.id);
  return { ok: true, invited, skipped };
}

// ---------- SSE 总线 ----------
export function subscribeSongUser(userId: string, res: Response): () => void {
  let set = streams.get(userId);
  const wasOnline = Boolean(set && set.size);
  if (!set) {
    set = new Set();
    streams.set(userId, set);
  }
  set.add(res);

  // 1) 初始数据：待处理邀请 + 当前所在房间快照（含聊天）
  const now = Date.now();
  sseWrite(res, 'hello', { serverNow: now, invites: inviteListFor(userId) });
  for (const room of rooms.values()) {
    const member = room.members.get(userId);
    if (!member) continue;
    member.seenAt = now;
    room.emptySince = null;
    sseWrite(res, 'state', { code: room.code, serverNow: now, room: publicRoom(room), chat: publicChat(room) });
  }

  // 2) 首次上线：广播在线状态变化
  if (!wasOnline) {
    for (const room of rooms.values()) {
      const member = room.members.get(userId);
      if (!member) continue;
      member.seenAt = now;
      room.emptySince = null;
      broadcastRoom(room);
    }
  }

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      /* 连接已断开 */
    }
  }, 25000);
  heartbeat.unref?.();

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    clearInterval(heartbeat);
    const currentSet = streams.get(userId);
    if (!currentSet) return;
    currentSet.delete(res);
    if (currentSet.size > 0) return;
    streams.delete(userId);
    // 最后一个连接断开：房间内该成员转为离线
    for (const room of rooms.values()) {
      const member = room.members.get(userId);
      if (!member) continue;
      member.seenAt = 0;
      room.skipVotes.delete(userId);
      if (onlineMemberIds(room).size === 0) room.emptySince = Date.now();
      if (!applySkipIfPassed(room)) broadcastRoom(room);
    }
  };
  res.on('close', cleanup);
  return cleanup;
}


// ---------- 对外：曲库检索与单曲详情 ----------
export async function searchSongs(rawQuery: unknown) {
  return { results: await searchAllSongs(rawQuery) };
}

/** 网易云开放平台账号状态（是否配置凭证、是否扫码登录/VIP）。 */
export function getSongAccount() {
  return getMusicAccountBrief();
}

export async function getSongTrack(rawSongId: unknown): Promise<SongDef> {
  const id = String(rawSongId ?? '');
  const builtin = SONG_BY_ID.get(id);
  if (builtin) return builtin;
  if (!isExternalSongId(id)) throw notFound('歌曲不存在。');
  const existing = externalTracks.get(id);
  if (existing) return existing;
  const summary = getRememberedMusicSummary(id);
  if (!summary) throw notFound('歌曲信息已过期，请重新搜索。');
  const lyrics = await fetchMusicLyrics(summary);
  const track = buildMusicTrack(summary, lyrics);
  rememberExternalTrack(track);
  return track;
}

/** 校验外部曲目存在（曲目表或摘要缓存中），返回供流代理使用的 songId。 */
export function getStreamTarget(rawSongId: unknown): { songId: string } {
  const id = String(rawSongId ?? '');
  if (!isExternalSongId(id)) throw notFound('音频不存在。');
  if (!externalTracks.has(id) && !getRememberedMusicSummary(id)) throw notFound('歌曲信息已过期，请重新搜索。');
  return { songId: id };
}

/** 返回客户端可用的播放地址解析结果（网易云官方播放地址直连；失败时由前端切服务端代理或提示原因）。 */
export async function resolveSongAudio(rawSongId: unknown, opts: { force?: boolean } = {}) {
  const id = String(rawSongId ?? '');
  const builtin = SONG_BY_ID.get(id);
  if (builtin) return { url: builtin.audioUrl, kind: 'builtin' as const, source: 'builtin', songId: id };
  if (!isExternalSongId(id)) throw notFound('歌曲不存在。');
  if (!externalTracks.has(id) && !getRememberedMusicSummary(id)) throw notFound('歌曲信息已过期，请重新搜索。');
  return resolveMusicAudio(id, { force: opts.force });
}

// ---------- 周期清理 ----------
function sweepSongs(): void {
  pruneInvites();
  const now = Date.now();
  for (const room of [...rooms.values()]) {
    if (!rooms.has(room.code)) continue;
    const online = onlineMemberIds(room).size;
    const emptySince = room.emptySince ?? (online === 0 ? room.lastActivityAt : null);
    if (online === 0 && emptySince !== null && now - emptySince > EMPTY_ROOM_TTL_MS) {
      destroyRoom(room, '房间长时间无人，已自动结束。');
      continue;
    }
    if (now - room.lastActivityAt > IDLE_ROOM_TTL_MS) {
      destroyRoom(room, '房间闲置过久，已自动结束。');
    }
  }
  // 进程内房间数超限保护：先回收无人在线的旧房间
  if (rooms.size >= MAX_ROOMS) {
    const empties = [...rooms.values()]
      .filter((room) => onlineMemberIds(room).size === 0)
      .sort((a, b) => a.lastActivityAt - b.lastActivityAt);
    for (const room of empties.slice(0, Math.max(1, rooms.size - MAX_ROOMS + 1))) {
      destroyRoom(room, '房间闲置过久，已自动结束。');
    }
  }
}

const sweeper = setInterval(sweepSongs, 60_000);
sweeper.unref?.();

/** 仅测试/诊断用：当前内存中的房间数。 */
export function songRoomCount(): number {
  return rooms.size;
}
