import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../prisma.js';
import { config } from '../config.js';
import { HttpError, badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import {
  cleanNickname,
  cleanUsername,
  displayNameOf,
  generateFriendCode,
  hashPassword,
  validateNickname,
  validatePassword,
  validateUsername,
  verifyPassword,
} from './authService.js';
import { disconnectSocialUser } from './socialService.js';
import { listInvites } from './inviteService.js';
import { deleteAllGuests } from './guestService.js';
import { getSiteSettings, saveGuestEntryEnabled } from './settingsService.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      admin?: { username: string };
    }
  }
}

export const ADMIN_COOKIE = 'nj_admin';
const ADMIN_COOKIE_PATH = '/api/admin';
const ADMIN_TTL_MS = 8 * 60 * 60 * 1000;

/** 默认管理员账号（mrsk）的 scrypt 盐与哈希；源码不含明文口令，可用环境变量覆盖初始值。 */
const DEFAULT_ADMIN_USERNAME = 'mrsk';
const DEFAULT_ADMIN_SALT = '609c718ea257c2666c1e98f86f47146e';
const DEFAULT_ADMIN_HASH = 'cff6bd16545eeb441edab899c6bf5d491058ba76d00d47d91f961b5eb1e3d9378e9c35fe66254ddfaf1ab972557c30b62fcad665fef00e83aab89e18bf945b59';

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

/** 首次启动且管理员表为空时，按默认账号或环境变量初始化管理员（口令只存哈希）。 */
export async function ensureDefaultAdmin(): Promise<void> {
  const count = await prisma.admin.count();
  if (count > 0) return;

  const envName = (process.env.ADMIN_USERNAME || '').trim();
  const username = /^[A-Za-z0-9_-]{2,32}$/.test(envName) ? envName : DEFAULT_ADMIN_USERNAME;
  let salt = DEFAULT_ADMIN_SALT;
  let hash = DEFAULT_ADMIN_HASH;

  const envHash = (process.env.ADMIN_PASSWORD_HASH || '').trim();
  const envPassword = process.env.ADMIN_PASSWORD || '';
  if (/^[0-9a-f]{16,64}:[0-9a-f]{128}$/i.test(envHash)) {
    [salt, hash] = envHash.split(':');
  } else if (envPassword.length >= 8) {
    ({ salt, hash } = hashPassword(envPassword));
  }

  try {
    await prisma.admin.create({ data: { username, salt, hash } });
    console.log(`[admin] 已初始化管理员账号：${username}`);
  } catch (error) {
    // 并发启动时另一方已创建，忽略唯一键冲突
    if ((error as { code?: string }).code !== 'P2002') throw error;
  }
}

function sessionKey(): Buffer {
  return crypto.createHmac('sha256', config.sessionSecret).update('naijia-admin-session-v1').digest();
}

/** 口令指纹：写进管理会话签名，改密后旧会话立即失效。 */
function passwordVersion(admin: { salt: string; hash: string }): string {
  return crypto.createHash('sha256').update(`${admin.salt}:${admin.hash}`).digest('base64url').slice(0, 22);
}

function buildAdminToken(admin: { username: string; salt: string; hash: string }): string {
  const payload = Buffer.from(JSON.stringify({ sub: admin.username, exp: Date.now() + ADMIN_TTL_MS, pv: passwordVersion(admin) })).toString('base64url');
  const sig = crypto.createHmac('sha256', sessionKey()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function buildAdminCookie(token: string, { secure = false } = {}): string {
  const parts = [
    `${ADMIN_COOKIE}=${encodeURIComponent(token)}`,
    `Path=${ADMIN_COOKIE_PATH}`,
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${Math.floor(ADMIN_TTL_MS / 1000)}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function clearAdminCookie({ secure = false } = {}): string {
  const parts = [`${ADMIN_COOKIE}=`, `Path=${ADMIN_COOKIE_PATH}`, 'HttpOnly', 'SameSite=Strict', 'Max-Age=0'];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

/** 解析管理会话；未登录、签名不符、过期或改密后旧会话均返回 null。 */
export async function resolveAdmin(req: Request): Promise<{ username: string } | null> {
  const token = (req.cookies as Record<string, string> | undefined)?.[ADMIN_COOKIE];
  if (!token || typeof token !== 'string') return null;
  const dot = token.lastIndexOf('.');
  if (dot < 1) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = crypto.createHmac('sha256', sessionKey()).update(payload).digest('base64url');
  if (!safeEqual(sig, expected)) return null;

  let parsed: { sub?: string; exp?: number; pv?: string };
  try {
    parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { sub?: string; exp?: number; pv?: string };
  } catch {
    return null;
  }
  if (!parsed.sub || !parsed.pv || !parsed.exp || parsed.exp < Date.now()) return null;
  const admin = await prisma.admin.findUnique({ where: { username: parsed.sub } });
  if (!admin) return null;
  if (!safeEqual(parsed.pv, passwordVersion(admin))) return null;
  return { username: admin.username };
}

/** 管理员接口鉴权中间件。 */
export async function requireAdmin(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const admin = await resolveAdmin(req);
    if (!admin) throw new HttpError(401, '管理员登录已过期，请重新登录。');
    req.admin = admin;
    next();
  } catch (error) {
    next(error);
  }
}

export async function adminLogin(input: { username?: unknown; password?: unknown }): Promise<{ username: string; token: string }> {
  const username = String(input.username ?? '').trim().slice(0, 64);
  const password = typeof input.password === 'string' ? input.password : '';
  if (!username || !password) throw badRequest('请输入管理员账号和密码。');

  const admin = await prisma.admin.findUnique({ where: { username } });
  // 无论账号是否存在都执行一次 scrypt，避免通过响应耗时枚举账号
  const salt = admin?.salt || DEFAULT_ADMIN_SALT;
  const hash = admin?.hash || DEFAULT_ADMIN_HASH;
  const tooLong = password.length > 128;
  const valid = verifyPassword(tooLong ? '\u0000' : password, salt, hash);
  if (!admin || !valid || tooLong) throw new HttpError(401, '管理员账号或密码不正确。');
  return { username: admin.username, token: buildAdminToken(admin) };
}

export async function changeAdminPassword(username: string, currentPassword: unknown, newPassword: unknown): Promise<{ token: string }> {
  if (typeof currentPassword !== 'string' || !currentPassword) throw badRequest('请输入当前密码。');
  const passError = validatePassword(newPassword);
  if (passError) throw badRequest('新密码需为 8–72 位字符。');
  const next = String(newPassword);
  if (next === currentPassword) throw badRequest('新密码不能与当前密码相同。');

  const admin = await prisma.admin.findUnique({ where: { username } });
  if (!admin) throw notFound('管理员账号不存在。');
  if (!verifyPassword(currentPassword, admin.salt, admin.hash)) throw forbidden('当前密码不正确。');

  const { salt, hash } = hashPassword(next);
  const updated = await prisma.admin.update({ where: { username }, data: { salt, hash } });
  return { token: buildAdminToken(updated) };
}

// ---------- 站点开关（访客进入） ----------

export async function getAdminSettings(): Promise<{ guestEnabled: boolean }> {
  return getSiteSettings();
}

/**
 * 更新站点开关。关闭访客入口时会清空全部访客账号并断开其 SSE，
 * 同时 authService / guest 路由都会按新开关拒绝访客会话与创建请求。
 */
export async function updateAdminSettings(input: { guestEnabled?: unknown }): Promise<{ guestEnabled: boolean; removedGuests: number }> {
  if (typeof input.guestEnabled !== 'boolean') throw badRequest('开关参数不正确。');
  const saved = await saveGuestEntryEnabled(input.guestEnabled);
  let removedGuests = 0;
  if (!saved.guestEnabled) removedGuests = await deleteAllGuests();
  return { guestEnabled: saved.guestEnabled, removedGuests };
}

// ---------- 用户账户管理 ----------

export interface AdminUserRow {
  id: string;
  username: string;
  nickname: string;
  isGuest: boolean;
  friendCode: string;
  signature: string;
  createdAt: string;
  lastLoginAt: string | null;
  disabledAt: string | null;
  friends: number;
  groups: number;
  messages: number;
}

export async function adminStats(): Promise<{
  users: { total: number; active: number; disabled: number };
  groups: number;
  messages: { direct: number; group: number; total: number };
  invites: { total: number; unused: number };
}> {
  const [total, active, disabled, groups, direct, groupMessages, invites] = await Promise.all([
    prisma.user.count({ where: { isGuest: false } }),
    prisma.user.count({ where: { isGuest: false, disabledAt: null } }),
    prisma.user.count({ where: { isGuest: false, disabledAt: { not: null } } }),
    prisma.group.count(),
    prisma.directMessage.count(),
    prisma.groupMessage.count(),
    listInvites(),
  ]);
  return {
    users: { total, active, disabled },
    groups,
    messages: { direct, group: groupMessages, total: direct + groupMessages },
    invites: { total: invites.length, unused: invites.filter((row) => row.status === 'unused').length },
  };
}

export async function listAdminUsers(query: { q?: unknown; status?: unknown; page?: unknown; pageSize?: unknown } = {}): Promise<{
  rows: AdminUserRow[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const q = String(query.q ?? '').trim().slice(0, 32);
  const status = query.status === 'active' || query.status === 'disabled' ? query.status : 'all';
  const pageSize = Math.min(50, Math.max(1, Number.parseInt(String(query.pageSize ?? 15), 10) || 15));
  const page = Math.max(1, Number.parseInt(String(query.page ?? 1), 10) || 1);

  const where: Prisma.UserWhereInput = {};
  if (status === 'active') where.disabledAt = null;
  else if (status === 'disabled') where.disabledAt = { not: null };
  if (q) {
    where.OR = [
      { username: { contains: q } },
      { nickname: { contains: q } },
      { friendCode: { contains: q.toUpperCase() } },
      { id: q },
    ];
  }

  const [total, rows] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        username: true,
        nickname: true,
        isGuest: true,
        friendCode: true,
        signature: true,
        createdAt: true,
        lastLoginAt: true,
        disabledAt: true,
        _count: {
          select: {
            friendsLow: true,
            friendsHigh: true,
            groupMemberships: true,
            directSent: true,
            groupMessages: true,
          },
        },
      },
    }),
  ]);

  return {
    total,
    page,
    pageSize,
    rows: rows.map((row) => ({
      id: row.id,
      username: row.username,
      nickname: row.nickname || row.username,
      isGuest: row.isGuest,
      friendCode: row.friendCode,
      signature: row.signature,
      createdAt: row.createdAt.toISOString(),
      lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
      disabledAt: row.disabledAt ? row.disabledAt.toISOString() : null,
      friends: row._count.friendsLow + row._count.friendsHigh,
      groups: row._count.groupMemberships,
      messages: row._count.directSent + row._count.groupMessages,
    })),
  };
}

const QUICK_USERNAME_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const QUICK_PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

/** 用安全随机数从字母表中取字符（避免取模偏差）。 */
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

/** 生成不重复的默认账号，形如 nj8k3f2a（8 位，满足 2–16 位账号规则）。 */
async function generateQuickUsername(): Promise<string> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const username = `nj${randomChars(QUICK_USERNAME_ALPHABET, 6)}`;
    const existing = await prisma.user.findUnique({ where: { username }, select: { id: true } });
    if (!existing) return username;
  }
  throw new HttpError(500, '生成账号失败，请稍后重试。');
}

/** 生成 12 位随机登录口令（大小写字母 + 数字，去掉易混淆字符）。 */
export function generateQuickPassword(): string {
  return randomChars(QUICK_PASSWORD_ALPHABET, 12);
}

export interface QuickCreateUserInput {
  username?: unknown;
  nickname?: unknown;
  password?: unknown;
}

export interface QuickCreatedUser {
  id: string;
  username: string;
  nickname: string;
  friendCode: string;
  createdAt: string;
  password: string;
}

/**
 * 管理员快速创建账户：跳过邀请口令，直接生成可登录的账号。
 * 未填写的账号 / 口令自动生成；口令只返回一次明文，数据库仅保存 scrypt 哈希。
 */
export async function quickCreateUser(input: QuickCreateUserInput = {}): Promise<{
  user: QuickCreatedUser;
  generated: { username: boolean; password: boolean };
}> {
  const rawUsername = cleanUsername(input.username);
  let username = rawUsername;
  let usernameGenerated = false;
  if (username) {
    const nameError = validateUsername(username);
    if (nameError) throw badRequest(nameError);
  } else {
    username = await generateQuickUsername();
    usernameGenerated = true;
  }

  const rawNickname = cleanNickname(input.nickname);
  const nickname = rawNickname || username;
  const nickError = validateNickname(nickname);
  if (nickError) throw badRequest(nickError);

  let password: string;
  let passwordGenerated = false;
  const hasPassword = typeof input.password === 'string' ? input.password.length > 0 : input.password !== undefined && input.password !== null;
  if (!hasPassword) {
    password = generateQuickPassword();
    passwordGenerated = true;
  } else {
    const passError = validatePassword(input.password);
    if (passError) throw badRequest(passError);
    password = String(input.password);
  }

  const existing = await prisma.user.findUnique({ where: { username }, select: { id: true } });
  if (existing) throw conflict('这个账号已经被占用了，换一个吧。');

  const total = await prisma.user.count({ where: { isGuest: false } });
  if (total >= config.maxUsers) throw forbidden(`名册已满（最多 ${config.maxUsers} 个账号），请先删除不用的账号。`);

  const { salt, hash } = hashPassword(password);
  const friendCode = await generateFriendCode();
  try {
    const created = await prisma.user.create({
      data: { username, nickname, salt, hash, friendCode },
      select: { id: true, username: true, nickname: true, friendCode: true, createdAt: true },
    });
    return {
      user: {
        id: created.id,
        username: created.username,
        nickname: displayNameOf(created),
        friendCode: created.friendCode,
        createdAt: created.createdAt.toISOString(),
        password,
      },
      generated: { username: usernameGenerated, password: passwordGenerated },
    };
  } catch (error) {
    if ((error as { code?: string }).code === 'P2002') throw conflict('这个账号已经被占用了，换一个吧。');
    throw error;
  }
}

export async function setUserDisabled(userId: string, disabled: boolean): Promise<{ id: string; disabledAt: string | null }> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) throw notFound('用户不存在。');
  const updated = await prisma.user.update({
    where: { id: userId },
    data: disabled
      ? { disabledAt: new Date(), sessionVersion: { increment: 1 } }
      : { disabledAt: null },
    select: { id: true, disabledAt: true },
  });
  if (disabled) disconnectSocialUser(userId);
  return { id: updated.id, disabledAt: updated.disabledAt ? updated.disabledAt.toISOString() : null };
}

export async function resetUserPassword(userId: string, newPassword: unknown): Promise<{ id: string; username: string }> {
  const passError = validatePassword(newPassword);
  if (passError) throw badRequest('新口令需为 8–72 位字符。');
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, username: true } });
  if (!user) throw notFound('用户不存在。');
  const { salt, hash } = hashPassword(String(newPassword));
  await prisma.user.update({
    where: { id: userId },
    data: { salt, hash, sessionVersion: { increment: 1 } },
  });
  disconnectSocialUser(userId);
  return { id: user.id, username: user.username };
}

export async function deleteUserAccount(userId: string): Promise<{ username: string }> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, username: true, avatar: true } });
  if (!user) throw notFound('用户不存在。');
  await prisma.$transaction(async (tx) => {
    // 群聊没有 owner 级联：先删除其名下群聊（成员、邀请与群消息随之级联删除），再删用户
    await tx.group.deleteMany({ where: { ownerId: userId } });
    await tx.user.delete({ where: { id: userId } });
  });
  disconnectSocialUser(userId);

  const avatarMatch = /^\/api\/social\/avatars\/([a-z0-9-]{4,80}\.(?:jpg|png|webp))$/.exec(user.avatar || '');
  if (avatarMatch) {
    try {
      fs.unlinkSync(path.join(config.uploadDir, avatarMatch[1]));
    } catch {
      /* 文件已不存在 */
    }
  }
  return { username: user.username };
}
