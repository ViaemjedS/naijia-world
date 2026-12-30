import crypto from 'node:crypto';
import type { Response } from 'express';
import { prisma } from '../prisma.js';
import { HttpError, badRequest, conflict, forbidden, notFound, tooMany } from '../lib/errors.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const AVATAR_URL_RE = /^\/api\/social\/avatars\/[a-z0-9-]{4,80}\.(jpg|png|webp)$/;
export const PRESET_AVATARS = [
  'dragon', 'bull', 'rat', 'pear', 'castle', 'crown',
  'dove', 'scroll-quill', 'shield', 'crossed-swords', 'treasure-map', 'temple-gate',
] as const;

const MAX_MESSAGES_TO_KEEP = 300;
const MAX_FRIENDS = 60;
const MAX_GROUP_MEMBERS = 30;
const MESSAGE_MAX = 500;

export type GroupRole = 'owner' | 'admin' | 'member';

export interface Profile {
  id: string;
  username: string;
  nickname: string;
  avatar: string;
  signature: string;
}

/** 展示名：优先昵称，历史数据没有昵称时回退为账号。 */
function displayNameOf(user: { username: string; nickname?: string | null }): string {
  return (user.nickname || '').trim() || user.username;
}

function cleanText(value: unknown, max: number): string {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim()
    .slice(0, max);
}

function cleanMultiline(value: unknown, max: number): string {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

function randomChars(alphabet: string, count: number): string {
  const out: string[] = [];
  while (out.length < count) {
    for (const byte of crypto.randomBytes(count * 2)) {
      const limit = 256 - (256 % alphabet.length);
      if (byte < limit) {
        out.push(alphabet[byte % alphabet.length]);
        if (out.length === count) break;
      }
    }
  }
  return out.join('');
}

function randomId(bytes = 6): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function normalizeUserCode(input: unknown): string {
  return String(input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function normalizeGroupCode(input: unknown): string {
  return String(input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function normalizeGroupAvatar(value: unknown, fallback = 'preset:castle'): string {
  const raw = String(value ?? '').trim();
  if (!raw) return fallback;
  if (raw.startsWith('preset:') && (PRESET_AVATARS as readonly string[]).includes(raw.slice(7))) return raw;
  if (AVATAR_URL_RE.test(raw)) return raw;
  throw badRequest('群聊头像格式不正确。');
}

const pairOf = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);
const directKey = (a: string, b: string): string => `d:${pairOf(a, b).join(':')}`;
const groupKey = (groupId: string): string => `g:${groupId}`;

function toProfile(user: { id: string; username: string; nickname?: string | null; avatar: string; signature: string }): Profile {
  return {
    id: user.id,
    username: user.username,
    nickname: displayNameOf(user),
    avatar: user.avatar || '',
    signature: user.signature || '',
  };
}

// ---------- SSE：会客厅变更广播 ----------
const socialClients = new Map<string, Set<Response>>();

export function subscribeSocial(userId: string, res: Response): void {
  let set = socialClients.get(userId);
  if (!set) {
    set = new Set();
    socialClients.set(userId, set);
  }
  set.add(res);
}

export function unsubscribeSocial(userId: string, res: Response): void {
  const set = socialClients.get(userId);
  if (!set) return;
  set.delete(res);
  if (set.size === 0) socialClients.delete(userId);
}

/** 强制断开某用户的全部会客厅 SSE 连接（停用 / 删除账号时立即生效）。 */
export function disconnectSocialUser(userId: string): void {
  const set = socialClients.get(userId);
  if (!set) return;
  socialClients.delete(userId);
  for (const res of set) {
    try {
      res.end();
    } catch {
      /* 连接已断开 */
    }
  }
}

/** 向指定用户集合推送 SSE 事件（每个用户可能同时有多个页面连接）。 */
function emitToUsers(userIds: Iterable<string>, event: string, payload: unknown): void {
  const data = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  const seen = new Set<string>();
  for (const userId of userIds) {
    if (!userId || seen.has(userId)) continue;
    seen.add(userId);
    const set = socialClients.get(userId);
    if (!set) continue;
    for (const res of set) {
      try {
        res.write(data);
      } catch {
        /* 连接已断开，由 close 事件清理 */
      }
    }
  }
}

/** 心跳：防止代理 / 内网穿透隧道断开空闲 SSE 连接。 */
export function pingSocialStreams(): void {
  for (const set of socialClients.values()) {
    for (const res of set) {
      try {
        res.write(': ping\n\n');
      } catch {
        /* 连接已断开，由 close 事件清理 */
      }
    }
  }
}

/** 通知所有在线客户端刷新快照（前端收到 update 后自行拉取 /snapshot）。 */
export function notifySocial(): void {
  const now = Date.now();
  emitToUsers(socialClients.keys(), 'update', { at: now });
}

// ---------- 正在输入（进程内临时状态，4.5 秒无心跳自动过期） ----------
interface TypingEntry {
  id: string;
  name: string;
  at: number;
}

const TYPING_TTL_MS = 4500;
const typingState = new Map<string, Map<string, TypingEntry>>();

function activeTypers(key: string): TypingEntry[] {
  const map = typingState.get(key);
  if (!map) return [];
  const now = Date.now();
  for (const [id, entry] of map) {
    if (now - entry.at > TYPING_TTL_MS) map.delete(id);
  }
  if (!map.size) {
    typingState.delete(key);
    return [];
  }
  return [...map.values()];
}

function pushTyping(key: string, recipients: string[]): void {
  if (!recipients.length) return;
  const users = activeTypers(key).map(({ id, name }) => ({ id, name }));
  emitToUsers(recipients, 'typing', { key, users });
}

function clearTypingFor(key: string, userId: string, recipients: string[]): void {
  const map = typingState.get(key);
  if (!map || !map.has(userId)) return;
  map.delete(userId);
  if (!map.size) typingState.delete(key);
  pushTyping(key, recipients);
}

export async function sendTyping(userId: string, input: { withId?: unknown; groupId?: unknown } = {}) {
  const withId = String(input.withId || '');
  const groupId = String(input.groupId || '');
  let key = '';
  let recipients: string[] = [];
  if (groupId) {
    const group = await requireGroup(groupId);
    requireMember(group, userId);
    key = groupKey(groupId);
    recipients = group.members.map((m) => m.userId).filter((id) => id !== userId);
  } else if (withId) {
    if (withId === userId) throw badRequest('无效的会话。');
    if (!(await areFriends(userId, withId))) throw forbidden('只能给好友发送私聊。');
    key = directKey(userId, withId);
    recipients = [withId];
  } else {
    throw badRequest('缺少会话对象。');
  }
  if (!recipients.length) return { ok: true };
  const me = await prisma.user.findUnique({ where: { id: userId }, select: { username: true, nickname: true } });
  const map = typingState.get(key) || new Map<string, TypingEntry>();
  const now = Date.now();
  for (const [id, entry] of map) {
    if (now - entry.at > TYPING_TTL_MS) map.delete(id);
  }
  map.set(userId, { id: userId, name: me ? displayNameOf(me) : '某位领主', at: now });
  typingState.set(key, map);
  pushTyping(key, recipients);
  return { ok: true };
}

// ---------- 发送限流（进程内，5 秒 10 条） ----------
const recentSends = new Map<string, number[]>();
function throttleSend(userId: string): void {
  const now = Date.now();
  const recent = (recentSends.get(userId) || []).filter((ts) => now - ts < 5000);
  if (recent.length >= 10) throw tooMany('发言太快了，稍等片刻再发。');
  recent.push(now);
  recentSends.set(userId, recent);
}

// ---------- 基础查询 ----------
async function areFriends(a: string, b: string): Promise<boolean> {
  if (!a || !b || a === b) return false;
  const [lowId, highId] = pairOf(a, b);
  const row = await prisma.friendPair.findUnique({ where: { lowId_highId: { lowId, highId } }, select: { id: true } });
  return Boolean(row);
}

async function addFriendship(a: string, b: string): Promise<void> {
  const [lowId, highId] = pairOf(a, b);
  await prisma.friendPair.upsert({
    where: { lowId_highId: { lowId, highId } },
    create: { lowId, highId },
    update: {},
  });
}

async function countFriends(userId: string): Promise<number> {
  return prisma.friendPair.count({ where: { OR: [{ lowId: userId }, { highId: userId }] } });
}

async function getProfile(userId: string): Promise<Profile> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, username: true, nickname: true, avatar: true, signature: true } });
  if (!user) throw notFound('没有找到这位领主。');
  return toProfile(user);
}

export { getProfile };

async function lastMessageOf(key: string): Promise<{ text: string; ts: number; from: string } | null> {
  const keyIsGroup = key.startsWith('g:');
  if (keyIsGroup) {
    const row = await prisma.groupMessage.findFirst({ where: { groupId: key.slice(2) }, orderBy: { createdAt: 'desc' } });
    return row ? { text: row.text, ts: row.createdAt.getTime(), from: row.senderId } : null;
  }
  const row = await prisma.directMessage.findFirst({ where: { pairKey: key }, orderBy: { createdAt: 'desc' } });
  return row ? { text: row.text, ts: row.createdAt.getTime(), from: row.senderId } : null;
}

async function unreadFor(userId: string, key: string): Promise<number> {
  const read = await prisma.chatRead.findUnique({ where: { userId_convKey: { userId, convKey: key } } });
  const since = read?.lastRead ?? new Date(0);
  if (key.startsWith('g:')) {
    return prisma.groupMessage.count({
      where: { groupId: key.slice(2), senderId: { not: userId }, createdAt: { gt: since } },
    });
  }
  return prisma.directMessage.count({
    where: { pairKey: key, senderId: { not: userId }, createdAt: { gt: since } },
  });
}

async function pruneMessages(key: string): Promise<void> {
  if (key.startsWith('g:')) {
    const groupId = key.slice(2);
    const total = await prisma.groupMessage.count({ where: { groupId } });
    if (total <= MAX_MESSAGES_TO_KEEP) return;
    const old = await prisma.groupMessage.findMany({
      where: { groupId },
      orderBy: { createdAt: 'asc' },
      take: total - MAX_MESSAGES_TO_KEEP,
      select: { id: true },
    });
    if (old.length) await prisma.groupMessage.deleteMany({ where: { id: { in: old.map((m) => m.id) } } });
    return;
  }
  const total = await prisma.directMessage.count({ where: { pairKey: key } });
  if (total <= MAX_MESSAGES_TO_KEEP) return;
  const old = await prisma.directMessage.findMany({
    where: { pairKey: key },
    orderBy: { createdAt: 'asc' },
    take: total - MAX_MESSAGES_TO_KEEP,
    select: { id: true },
  });
  if (old.length) await prisma.directMessage.deleteMany({ where: { id: { in: old.map((m) => m.id) } } });
}

// ---------- 群聊辅助 ----------
interface GroupWithMembers {
  id: string;
  code: string;
  name: string;
  intro: string;
  avatar: string;
  ownerId: string;
  joinOpen: boolean;
  createdAt: Date;
  members: { userId: string; isAdmin: boolean; muted: boolean; joinedAt: Date }[];
}

async function loadGroup(groupId: string) {
  return prisma.group.findUnique({
    where: { id: groupId },
    include: { members: { select: { userId: true, isAdmin: true, muted: true, joinedAt: true } } },
  });
}

async function requireGroup(groupId: string) {
  const group = await loadGroup(groupId);
  if (!group) throw notFound('这个群聊不存在或已被解散。');
  return group;
}

interface GroupLike {
  ownerId: string;
  members: { userId: string; isAdmin: boolean; muted?: boolean }[];
}

function roleOf(group: GroupLike, userId: string): GroupRole | '' {
  if (group.ownerId === userId) return 'owner';
  const member = group.members.find((m) => m.userId === userId);
  if (!member) return '';
  return member.isAdmin ? 'admin' : 'member';
}

function requireMember(group: GroupLike, userId: string) {
  const member = group.members.find((m) => m.userId === userId);
  if (!member) throw forbidden('你不在这个群聊里。');
  return member;
}

function requireManager(group: GroupLike, userId: string): 'owner' | 'admin' {
  const role = roleOf(group, userId);
  if (!role) throw forbidden('你不在这个群聊里。');
  if (role !== 'owner' && role !== 'admin') throw forbidden('只有群主和管理员可以这样做。');
  return role;
}

// ---------- 对外接口 ----------

export async function getSnapshot(userId: string) {
  const meRow = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, username: true, nickname: true, avatar: true, signature: true, friendCode: true },
  });
  if (!meRow) throw notFound('没有找到这位领主。');
  const me = { ...toProfile(meRow), code: meRow.friendCode };

  const pairs = await prisma.friendPair.findMany({
    where: { OR: [{ lowId: userId }, { highId: userId }] },
  });
  const friendIds = pairs.map((p) => (p.lowId === userId ? p.highId : p.lowId));
  const friendUsers = friendIds.length
    ? await prisma.user.findMany({ where: { id: { in: friendIds } }, select: { id: true, username: true, nickname: true, avatar: true, signature: true } })
    : [];
  const friends = await Promise.all(friendUsers.map(async (u) => {
    const key = directKey(userId, u.id);
    const [lastMessage, unread] = await Promise.all([lastMessageOf(key), unreadFor(userId, key)]);
    return { ...toProfile(u), lastMessage, unread };
  }));
  friends.sort((a, b) => {
    const delta = (b.lastMessage?.ts || 0) - (a.lastMessage?.ts || 0);
    return delta !== 0 ? delta : displayNameOf(a).localeCompare(displayNameOf(b), 'zh');
  });

  const [incomingRows, outgoingRows] = await Promise.all([
    prisma.friendRequest.findMany({
      where: { toId: userId },
      orderBy: { createdAt: 'desc' },
      include: { from: { select: { id: true, username: true, nickname: true, avatar: true, signature: true } } },
    }),
    prisma.friendRequest.findMany({
      where: { fromId: userId },
      orderBy: { createdAt: 'desc' },
      include: { to: { select: { id: true, username: true, nickname: true, avatar: true, signature: true } } },
    }),
  ]);

  const memberships = await prisma.groupMember.findMany({ where: { userId }, select: { groupId: true } });
  const groupIds = memberships.map((m) => m.groupId);
  const groupRows = groupIds.length
    ? await prisma.group.findMany({
      where: { id: { in: groupIds } },
      include: { members: { select: { userId: true, isAdmin: true, muted: true, joinedAt: true } } },
    })
    : [];
  const groupMemberUserIds = [...new Set(groupRows.flatMap((g) => g.members.map((m) => m.userId)))];
  const groupUsers = groupMemberUserIds.length
    ? await prisma.user.findMany({ where: { id: { in: groupMemberUserIds } }, select: { id: true, username: true, nickname: true, avatar: true, signature: true } })
    : [];
  const userMap = new Map(groupUsers.map((u) => [u.id, u]));

  const groups = await Promise.all(groupRows.map(async (g) => {
    const key = groupKey(g.id);
    const [last, unread] = await Promise.all([lastMessageOf(key), unreadFor(userId, key)]);
    return {
      id: g.id,
      code: g.code,
      name: g.name,
      intro: g.intro || '',
      avatar: g.avatar || 'preset:castle',
      ownerId: g.ownerId,
      role: roleOf(g, userId),
      joinOpen: g.joinOpen !== false,
      createdAt: g.createdAt.getTime(),
      members: g.members
        .filter((m) => userMap.has(m.userId))
        .map((m) => ({
          ...toProfile(userMap.get(m.userId)!),
          role: roleOf(g, m.userId),
          muted: Boolean(m.muted),
          joinedAt: m.joinedAt.getTime(),
        })),
      lastMessage: last ? { ...last, name: (userMap.get(last.from) && displayNameOf(userMap.get(last.from)!)) || '已离开的领主' } : null,
      unread,
    };
  }));
  groups.sort((a, b) => (b.lastMessage?.ts || b.createdAt) - (a.lastMessage?.ts || a.createdAt));

  const inviteRows = await prisma.groupInvite.findMany({
    where: { toId: userId },
    orderBy: { createdAt: 'desc' },
    include: {
      from: { select: { id: true, username: true, nickname: true, avatar: true, signature: true } },
      group: { include: { members: { select: { userId: true } } } },
    },
  });
  const groupInvites = inviteRows.map((invite) => ({
    id: invite.id,
    ts: invite.createdAt.getTime(),
    from: toProfile(invite.from),
    group: {
      id: invite.group.id,
      name: invite.group.name,
      avatar: invite.group.avatar || 'preset:castle',
      intro: invite.group.intro || '',
      memberCount: invite.group.members.length,
      ownerName: (userMap.get(invite.group.ownerId) && displayNameOf(userMap.get(invite.group.ownerId)!)) || invite.group.ownerId,
    },
  }));

  return {
    me,
    friends,
    friendRequests: {
      incoming: incomingRows.map((r) => ({ id: r.id, note: r.note || '', ts: r.createdAt.getTime(), from: toProfile(r.from) })),
      outgoing: outgoingRows.map((r) => ({ id: r.id, note: r.note || '', ts: r.createdAt.getTime(), to: toProfile(r.to) })),
    },
    groups,
    groupInvites,
    presets: [...PRESET_AVATARS],
  };
}

export async function setProfile(userId: string, patch: { signature?: unknown; avatar?: unknown; nickname?: unknown } = {}): Promise<Profile> {
  const data: { signature?: string; avatar?: string; nickname?: string } = {};
  if (patch.nickname !== undefined) {
    const raw = String(patch.nickname ?? '')
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const count = [...raw].length;
    if (count < 1 || count > 16) throw badRequest('昵称需为 1–16 个字。');
    data.nickname = raw;
  }
  if (patch.signature !== undefined) data.signature = cleanMultiline(patch.signature, 80);
  if (patch.avatar !== undefined) {
    const avatar = String(patch.avatar ?? '').trim();
    if (avatar) {
      const owner = await prisma.user.findUnique({ where: { id: userId }, select: { isGuest: true } });
      if (owner?.isGuest) throw forbidden('访客不能上传或更换头像。');
    }
    if (avatar && !AVATAR_URL_RE.test(avatar)) throw badRequest('头像地址不合法。');
    data.avatar = avatar;
  }
  const user = Object.keys(data).length
    ? await prisma.user.update({ where: { id: userId }, data, select: { id: true, username: true, nickname: true, avatar: true, signature: true } })
    : await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, username: true, nickname: true, avatar: true, signature: true } });
  notifySocial();
  return toProfile(user);
}

export async function requestFriend(fromId: string, rawCode: unknown, rawNote: unknown) {
  const code = normalizeUserCode(rawCode);
  if (code.length !== 8) throw notFound('没有找到这个 ID 码对应的领主，请核对后再试。');
  const formatted = `${code.slice(0, 4)}-${code.slice(4)}`;
  const target = await prisma.user.findUnique({ where: { friendCode: formatted }, select: { id: true, username: true, nickname: true, avatar: true, signature: true } });
  if (!target) throw notFound('没有找到这个 ID 码对应的领主，请核对后再试。');
  if (target.id === fromId) throw badRequest('不能添加自己为好友。');
  if (await areFriends(fromId, target.id)) throw conflict('你们已经是好友了。');

  const reverse = await prisma.friendRequest.findUnique({ where: { fromId_toId: { fromId: target.id, toId: fromId } } });
  if (reverse) {
    await prisma.$transaction([
      prisma.friendRequest.delete({ where: { id: reverse.id } }),
      prisma.friendPair.upsert({
        where: { lowId_highId: { lowId: pairOf(fromId, target.id)[0], highId: pairOf(fromId, target.id)[1] } },
        create: { lowId: pairOf(fromId, target.id)[0], highId: pairOf(fromId, target.id)[1] },
        update: {},
      }),
    ]);
    notifySocial();
    return { ok: true, autoAccepted: true, user: toProfile(target) };
  }

  const existing = await prisma.friendRequest.findUnique({ where: { fromId_toId: { fromId, toId: target.id } } });
  if (existing) throw conflict('已经发过好友请求了，等对方回应吧。');
  if ((await countFriends(fromId)) >= MAX_FRIENDS) throw conflict('好友数量已达上限。');
  const outgoing = await prisma.friendRequest.count({ where: { fromId } });
  if (outgoing >= 20) throw tooMany('未处理的好友请求太多了，先等对方回应。');

  await prisma.friendRequest.create({
    data: { id: randomId(), fromId, toId: target.id, note: cleanText(rawNote, 40) },
  });
  notifySocial();
  return { ok: true, autoAccepted: false, user: toProfile(target) };
}

export async function respondFriendRequest(userId: string, requestId: string, accept: boolean) {
  const request = await prisma.friendRequest.findUnique({ where: { id: requestId } });
  if (!request || request.toId !== userId) throw notFound('这条好友请求已经失效了。');
  if (accept && (await countFriends(userId)) >= MAX_FRIENDS) throw conflict('好友数量已达上限。');
  await prisma.$transaction(async (tx) => {
    await tx.friendRequest.delete({ where: { id: requestId } });
    if (accept) {
      const [lowId, highId] = pairOf(request.fromId, userId);
      await tx.friendPair.upsert({ where: { lowId_highId: { lowId, highId } }, create: { lowId, highId }, update: {} });
    }
  });
  notifySocial();
  return { ok: true, accepted: Boolean(accept), user: await getProfile(request.fromId) };
}

export async function removeFriend(userId: string, otherId: string) {
  if (!(await areFriends(userId, otherId))) throw notFound('你们还不是好友。');
  const [lowId, highId] = pairOf(userId, otherId);
  await prisma.friendPair.delete({ where: { lowId_highId: { lowId, highId } } });
  notifySocial();
  return { ok: true };
}

export async function createGroup(userId: string, input: { name?: unknown; intro?: unknown; avatar?: unknown } = {}) {
  const name = cleanText(input.name, 20);
  if (name.length < 1) throw badRequest('请填写群聊名称（1–20 字）。');
  const intro = cleanMultiline(input.intro, 120);
  const avatar = normalizeGroupAvatar(input.avatar, 'preset:castle');
  let code = '';
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const candidate = randomChars(CODE_ALPHABET, 6);
    const exists = await prisma.group.findUnique({ where: { code: candidate }, select: { id: true } });
    if (!exists) { code = candidate; break; }
  }
  if (!code) code = crypto.randomBytes(3).toString('hex').toUpperCase();
  const id = randomId();
  await prisma.group.create({
    data: {
      id, code, name, intro, avatar, ownerId: userId,
      members: { create: { userId, isAdmin: false, muted: false } },
    },
  });
  notifySocial();
  return { ok: true, id, code };
}

export async function updateGroup(userId: string, groupId: string, patch: { name?: unknown; intro?: unknown; avatar?: unknown; joinOpen?: unknown } = {}) {
  const group = await requireGroup(groupId);
  const role = requireManager(group, userId);
  const data: { name?: string; intro?: string; avatar?: string; joinOpen?: boolean } = {};
  if (patch.name !== undefined) {
    const name = cleanText(patch.name, 20);
    if (!name) throw badRequest('群聊名称不能为空（1–20 字）。');
    data.name = name;
  }
  if (patch.intro !== undefined) data.intro = cleanMultiline(patch.intro, 120);
  if (patch.avatar !== undefined) data.avatar = normalizeGroupAvatar(patch.avatar, 'preset:castle');
  if (patch.joinOpen !== undefined) {
    if (role !== 'owner') throw forbidden('只有群主可以修改加入方式。');
    data.joinOpen = Boolean(patch.joinOpen);
  }
  if (Object.keys(data).length) await prisma.group.update({ where: { id: groupId }, data });
  notifySocial();
  return { ok: true };
}

export async function inviteToGroup(actorId: string, groupId: string, targetId: string) {
  const group = await requireGroup(groupId);
  requireMember(group, actorId);
  const target = await prisma.user.findUnique({ where: { id: targetId }, select: { id: true } });
  if (!target) throw notFound('没有找到这位领主。');
  if (group.members.some((m) => m.userId === targetId)) throw conflict('对方已经在这个群聊里了。');
  if (!(await areFriends(actorId, targetId))) throw forbidden('只能邀请自己的好友加入群聊。');
  if (group.members.length >= MAX_GROUP_MEMBERS) throw conflict('群聊人数已达上限。');
  const existing = await prisma.groupInvite.findUnique({ where: { groupId_toId: { groupId, toId: targetId } }, select: { id: true } });
  if (existing) throw conflict('已经邀请过对方了，等对方回应吧。');
  await prisma.groupInvite.create({ data: { id: randomId(), groupId, fromId: actorId, toId: targetId } });
  notifySocial();
  return { ok: true };
}

export async function respondGroupInvite(userId: string, inviteId: string, accept: boolean) {
  const invite = await prisma.groupInvite.findUnique({ where: { id: inviteId } });
  if (!invite || invite.toId !== userId) throw notFound('这条群聊邀请已经失效了。');
  const group = await loadGroup(invite.groupId);
  if (!group) {
    await prisma.groupInvite.deleteMany({ where: { id: inviteId } });
    throw notFound('这个群聊已经被解散了。');
  }
  if (accept) {
    const already = group.members.some((m) => m.userId === userId);
    if (!already && group.members.length >= MAX_GROUP_MEMBERS) throw conflict('群聊人数已达上限。');
    await prisma.$transaction([
      prisma.groupInvite.deleteMany({ where: { id: inviteId } }),
      ...(already ? [] : [prisma.groupMember.create({ data: { groupId: group.id, userId, isAdmin: false, muted: false } })]),
    ]);
    notifySocial();
    return { ok: true, accepted: true, ...(already ? { already: true } : {}), id: group.id };
  }
  await prisma.groupInvite.deleteMany({ where: { id: inviteId } });
  notifySocial();
  return { ok: true, accepted: false, id: group.id };
}

export async function joinGroupByCode(userId: string, rawCode: unknown) {
  const code = normalizeGroupCode(rawCode);
  if (code.length !== 6) throw badRequest('请输入 6 位群号。');
  const group = await prisma.group.findUnique({ where: { code }, include: { members: { select: { userId: true } } } });
  if (!group) throw notFound('没有找到这个群聊，请核对群号。');
  if (group.members.some((m) => m.userId === userId)) throw conflict('你已经在这个群聊里了。');
  if (group.joinOpen === false) throw forbidden('这个群聊已关闭凭群号加入，请联系群成员邀请你。');
  if (group.members.length >= MAX_GROUP_MEMBERS) throw conflict('群聊人数已达上限。');
  await prisma.$transaction([
    prisma.groupMember.create({ data: { groupId: group.id, userId, isAdmin: false, muted: false } }),
    prisma.groupInvite.deleteMany({ where: { groupId: group.id, toId: userId } }),
  ]);
  notifySocial();
  return { ok: true, id: group.id };
}

export async function leaveGroup(userId: string, groupId: string) {
  const group = await requireGroup(groupId);
  requireMember(group, userId);
  if (group.ownerId === userId) throw badRequest('群主不能退出群聊，可以选择解散群聊。');
  await prisma.groupMember.delete({ where: { groupId_userId: { groupId, userId } } });
  notifySocial();
  return { ok: true };
}

export async function kickMember(actorId: string, groupId: string, targetId: string) {
  const group = await requireGroup(groupId);
  const actorRole = requireManager(group, actorId);
  if (!targetId || targetId === actorId) throw badRequest('不能移出自己。');
  const target = group.members.find((m) => m.userId === targetId);
  if (!target) throw notFound('对方不在这个群聊里。');
  const targetRole = roleOf(group, targetId);
  if (targetRole === 'owner') throw forbidden('群主不能被移出群聊。');
  if (actorRole === 'admin' && targetRole === 'admin') throw forbidden('管理员不能移出其他管理员。');
  await prisma.groupMember.delete({ where: { groupId_userId: { groupId, userId: targetId } } });
  notifySocial();
  return { ok: true };
}

export async function muteMember(actorId: string, groupId: string, targetId: string, muted: boolean) {
  const group = await requireGroup(groupId);
  const actorRole = requireManager(group, actorId);
  if (targetId === actorId) throw badRequest('不能禁言自己。');
  const target = group.members.find((m) => m.userId === targetId);
  if (!target) throw notFound('对方不在这个群聊里。');
  const targetRole = roleOf(group, targetId);
  if (targetRole === 'owner') throw forbidden('群主不能被禁言。');
  if (actorRole === 'admin' && targetRole === 'admin') throw forbidden('管理员不能禁言其他管理员。');
  await prisma.groupMember.update({
    where: { groupId_userId: { groupId, userId: targetId } },
    data: { muted: Boolean(muted) },
  });
  notifySocial();
  return { ok: true, muted: Boolean(muted) };
}

export async function setAdmin(actorId: string, groupId: string, targetId: string, makeAdmin: boolean) {
  const group = await requireGroup(groupId);
  if (group.ownerId !== actorId) throw forbidden('只有群主可以任命或撤销管理员。');
  if (targetId === actorId) throw badRequest('群主无需设为管理员。');
  const target = group.members.find((m) => m.userId === targetId);
  if (!target) throw notFound('对方不在这个群聊里。');
  await prisma.groupMember.update({
    where: { groupId_userId: { groupId, userId: targetId } },
    data: { isAdmin: Boolean(makeAdmin) },
  });
  notifySocial();
  return { ok: true, admin: Boolean(makeAdmin) };
}

export async function dissolveGroup(actorId: string, groupId: string) {
  const group = await loadGroup(groupId);
  if (!group) throw notFound('这个群聊不存在或已被解散。');
  if (group.ownerId !== actorId) throw forbidden('只有群主可以解散群聊。');
  await prisma.$transaction([
    prisma.group.delete({ where: { id: groupId } }),
    prisma.chatRead.deleteMany({ where: { convKey: groupKey(groupId) } }),
  ]);
  notifySocial();
  return { ok: true };
}

async function enrichedMessage(message: { id: string; senderId: string; text: string; createdAt: Date }) {
  const sender = await prisma.user.findUnique({
    where: { id: message.senderId },
    select: { username: true, nickname: true, avatar: true },
  });
  return {
    id: message.id,
    from: message.senderId,
    text: message.text,
    ts: message.createdAt.getTime(),
    name: (sender && displayNameOf(sender)) || '已离开的领主',
    avatar: sender?.avatar || '',
  };
}

export async function sendDirect(userId: string, toId: string, rawText: unknown) {
  const target = await prisma.user.findUnique({ where: { id: toId }, select: { id: true } });
  if (!target) throw notFound('没有找到这位领主。');
  if (userId === toId) throw badRequest('不能给自己发私聊。');
  if (!(await areFriends(userId, toId))) throw forbidden('只能给好友发送私聊。');
  const text = cleanMultiline(rawText, MESSAGE_MAX);
  if (!text) throw badRequest('消息内容不能为空。');
  throttleSend(userId);
  const key = directKey(userId, toId);
  const created = await prisma.directMessage.create({
    data: { id: randomId(8), pairKey: key, senderId: userId, recipientId: toId, text },
  });
  await pruneMessages(key);
  clearTypingFor(key, userId, [toId]);
  notifySocial();
  return { ok: true, message: await enrichedMessage(created) };
}

export async function sendGroup(userId: string, groupId: string, rawText: unknown) {
  const group = await requireGroup(groupId);
  const member = requireMember(group, userId);
  if (member.muted) throw forbidden('你已被禁言，暂时无法在群里发言。');
  const text = cleanMultiline(rawText, MESSAGE_MAX);
  if (!text) throw badRequest('消息内容不能为空。');
  throttleSend(userId);
  const key = groupKey(groupId);
  const created = await prisma.groupMessage.create({
    data: { id: randomId(8), groupId, senderId: userId, text },
  });
  await pruneMessages(key);
  clearTypingFor(key, userId, group.members.map((m) => m.userId).filter((id) => id !== userId));
  notifySocial();
  return { ok: true, message: await enrichedMessage(created) };
}

export async function listMessages(userId: string, options: { withId?: string; groupId?: string } = {}) {
  const { withId = '', groupId = '' } = options;
  let key = '';
  let partner: Profile | null = null;
  let group: { id: string; name: string; avatar: string } | null = null;

  if (groupId) {
    const g = await requireGroup(String(groupId));
    requireMember(g, userId);
    key = groupKey(g.id);
    group = { id: g.id, name: g.name, avatar: g.avatar || 'preset:castle' };
  } else if (withId) {
    if (withId === userId) throw badRequest('无效的会话。');
    const other = await prisma.user.findUnique({ where: { id: withId }, select: { id: true, username: true, nickname: true, avatar: true, signature: true } });
    if (!other) throw notFound('没有找到这位领主。');
    if (!(await areFriends(userId, withId))) throw forbidden('你们还不是好友，无法查看私聊。');
    key = directKey(userId, withId);
    partner = toProfile(other);
  } else {
    throw badRequest('缺少会话对象。');
  }

  const rawMessages = key.startsWith('g:')
    ? await prisma.groupMessage.findMany({ where: { groupId: key.slice(2) }, orderBy: { createdAt: 'asc' }, take: MAX_MESSAGES_TO_KEEP })
    : await prisma.directMessage.findMany({ where: { pairKey: key }, orderBy: { createdAt: 'asc' }, take: MAX_MESSAGES_TO_KEEP });

  const senderIds = [...new Set(rawMessages.map((m) => m.senderId))];
  const senders = senderIds.length
    ? await prisma.user.findMany({ where: { id: { in: senderIds } }, select: { id: true, username: true, nickname: true, avatar: true } })
    : [];
  const senderMap = new Map(senders.map((u) => [u.id, u]));
  const isGroupKey = key.startsWith('g:');

  // 私聊已读回执：读取对方在该会话的已读游标，若对方已读时间不早于消息时间则视为已读
  let partnerLastRead = 0;
  if (!isGroupKey && partner) {
    const partnerRead = await prisma.chatRead.findUnique({
      where: { userId_convKey: { userId: partner.id, convKey: key } },
      select: { lastRead: true },
    });
    partnerLastRead = partnerRead ? partnerRead.lastRead.getTime() : 0;
  }

  const messages = rawMessages.map((m) => {
    const ts = m.createdAt.getTime();
    return {
      id: m.id,
      from: m.senderId,
      text: m.text,
      ts,
      name: (senderMap.get(m.senderId) && displayNameOf(senderMap.get(m.senderId)!)) || '已离开的领主',
      avatar: senderMap.get(m.senderId)?.avatar || '',
      // 群聊不展示已读；私聊里自己发出的消息附带对方是否已读
      read: isGroupKey ? false : m.senderId === userId ? partnerLastRead >= ts : true,
    };
  });

  // 已读游标只在读到更新的消息时推进，避免重复刷新触发循环通知
  const lastTs = rawMessages.length ? rawMessages[rawMessages.length - 1].createdAt.getTime() : 0;
  if (lastTs > 0) {
    const existing = await prisma.chatRead.findUnique({
      where: { userId_convKey: { userId, convKey: key } },
      select: { lastRead: true },
    });
    if (!existing || existing.lastRead.getTime() < lastTs) {
      const readAt = new Date(lastTs);
      await prisma.chatRead.upsert({
        where: { userId_convKey: { userId, convKey: key } },
        create: { userId, convKey: key, lastRead: readAt },
        update: { lastRead: readAt },
      });
      notifySocial();
    }
  }

  return { ok: true, key, messages, partner, group };
}
