import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { prisma } from '../prisma.js';
import { config } from '../config.js';
import { HttpError, badRequest, conflict, forbidden, unauthorized } from '../lib/errors.js';
import { hashCode, inviteErrorMessage, normalizeCode, peekInvite } from './inviteService.js';
import { isGuestEntryEnabled } from './settingsService.js';

export const SESSION_COOKIE = 'nj_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const FRIEND_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface AuthUser {
  id: string;
  username: string;
  nickname: string;
  isGuest: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

export function hashPassword(password: string, salt = crypto.randomBytes(16).toString('hex')): { salt: string; hash: string } {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { salt, hash };
}

export function verifyPassword(password: string, salt: string, expected: string): boolean {
  try {
    const { hash } = hashPassword(password, salt);
    return safeEqual(hash, expected);
  } catch {
    return false;
  }
}

export function cleanUsername(value: unknown): string {
  return String(value ?? '').trim();
}

export function validateUsername(username: string): string | null {
  if (!/^[\u4e00-\u9fa5A-Za-z0-9_-]{2,16}$/u.test(username)) {
    return '账号需为 2–16 位中文、字母、数字、下划线或连字符。';
  }
  return null;
}

export function cleanNickname(value: unknown): string {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function validateNickname(nickname: string): string | null {
  const count = [...nickname].length;
  if (count < 1 || count > 16) return '昵称需为 1–16 个字。';
  return null;
}

/** 对外展示用昵称：未设置昵称的历史账号回退为账号本身。 */
export function displayNameOf(user: { username: string; nickname?: string | null }): string {
  return (user.nickname || '').trim() || user.username;
}

export function validatePassword(password: unknown): string | null {
  if (typeof password !== 'string' || password.length < 8 || password.length > 72) {
    return '登录口令需为 8–72 位字符。';
  }
  return null;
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

/** 生成形如 ABCD-EFGH 的 8 位专属好友码，保证全局唯一。 */
export async function generateFriendCode(): Promise<string> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const raw = randomChars(FRIEND_CODE_ALPHABET, 8);
    const code = `${raw.slice(0, 4)}-${raw.slice(4)}`;
    const existing = await prisma.user.findUnique({ where: { friendCode: code }, select: { id: true } });
    if (!existing) return code;
  }
  throw new HttpError(500, '生成好友 ID 码失败，请稍后重试。');
}

export function signToken(userId: string, sessionVersion = 0): string {
  const data = Buffer.from(JSON.stringify({ uid: userId, sv: sessionVersion, exp: Date.now() + SESSION_TTL_MS })).toString('base64url');
  const sig = crypto.createHmac('sha256', config.sessionSecret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

/** 校验会话签名与有效期；返回用户 id 与会话版本号（用于改密 / 停用后立即失效旧会话）。 */
export function verifyToken(token: unknown): { userId: string; sessionVersion: number } | null {
  if (!token || typeof token !== 'string') return null;
  const dot = token.lastIndexOf('.');
  if (dot < 1) return null;
  const data = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = crypto.createHmac('sha256', config.sessionSecret).update(data).digest('base64url');
  if (!safeEqual(sig, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as { uid?: string; sv?: number; exp?: number };
    if (!payload?.uid || !payload.exp || payload.exp < Date.now()) return null;
    const sessionVersion = Number.isInteger(payload.sv) ? Number(payload.sv) : 0;
    return { userId: payload.uid, sessionVersion };
  } catch {
    return null;
  }
}

export function buildSessionCookie(token: string, { secure = false } = {}): string {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function clearSessionCookie({ secure = false } = {}): string {
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function isSecureRequest(req: Request): boolean {
  return req.headers['x-forwarded-proto'] === 'https' || Boolean((req.socket as { encrypted?: boolean }).encrypted);
}

export async function getUserById(userId: string): Promise<AuthUser | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, username: true, nickname: true, isGuest: true } });
  if (!user) return null;
  return { id: user.id, username: user.username, nickname: displayNameOf(user), isGuest: user.isGuest };
}

/** 按 Cookie 解析当前登录用户（不抛错，供公开接口按需使用）。停用账号或旧版本会话一律视为未登录。 */
export async function resolveSessionUser(req: Request): Promise<AuthUser | null> {
  const token = (req.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE];
  const parsed = verifyToken(token);
  if (!parsed) return null;
  const user = await prisma.user.findUnique({
    where: { id: parsed.userId },
    select: { id: true, username: true, nickname: true, isGuest: true, disabledAt: true, sessionVersion: true },
  });
  if (!user || user.disabledAt || user.sessionVersion !== parsed.sessionVersion) return null;
  // 管理员关闭访客入口后，已有访客会话也立即视为未登录，只能重新登录/注册正式账号
  if (user.isGuest && !(await isGuestEntryEnabled())) return null;
  return { id: user.id, username: user.username, nickname: displayNameOf(user), isGuest: user.isGuest };
}

export interface RegisterInput {
  username?: unknown;
  nickname?: unknown;
  password?: unknown;
  inviteCode?: unknown;
}

export async function registerUser(input: RegisterInput): Promise<{ user: AuthUser; token: string }> {
  const username = cleanUsername(input.username);
  const nameError = validateUsername(username);
  if (nameError) throw badRequest(nameError);
  const rawNickname = cleanNickname(input.nickname);
  const nickname = rawNickname || username;
  const nickError = validateNickname(nickname);
  if (nickError) throw badRequest(nickError);
  const passError = validatePassword(input.password);
  if (passError) throw badRequest(passError);

  const rawCode = String(input.inviteCode ?? '');
  const submittedCode = normalizeCode(rawCode);
  if (!submittedCode) throw badRequest('请填写邀请口令。');
  if (submittedCode.length > 64) throw badRequest('邀请口令格式不正确。');

  const peeked = await peekInvite(rawCode);
  if (!peeked.ok) throw forbidden(inviteErrorMessage(peeked.reason));

  const existing = await prisma.user.findUnique({ where: { username }, select: { id: true } });
  if (existing) throw conflict('这个账号已经被登记过了，换一个吧。');

  // 访客账号是临时身份，不占用正式名册名额
  const total = await prisma.user.count({ where: { isGuest: false } });
  if (total >= config.maxUsers) throw forbidden('名册已满，无法继续登记。');

  const { salt, hash } = hashPassword(String(input.password));
  const friendCode = await generateFriendCode();

  try {
    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { username, nickname, salt, hash, friendCode },
        select: { id: true, username: true, nickname: true, isGuest: true },
      });
      const consumed = await tx.inviteToken.updateMany({
        where: {
          hash: hashCode(rawCode),
          usedAt: null,
          revokedAt: null,
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
        data: { usedAt: new Date(), usedBy: username },
      });
      if (consumed.count !== 1) throw conflict('这枚邀请口令刚刚被用掉了，请向主人再要一枚。');
      return user;
    });
    return { user: { id: created.id, username: created.username, nickname: displayNameOf(created), isGuest: false }, token: signToken(created.id, 0) };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    const code = (error as { code?: string }).code;
    if (code === 'P2002') throw conflict('这个账号已经被登记过了，换一个吧。');
    throw error;
  }
}

export async function loginUser(input: { username?: unknown; password?: unknown }): Promise<{ user: AuthUser; token: string }> {
  const username = cleanUsername(input.username);
  if (!username || typeof input.password !== 'string' || !input.password) {
    throw badRequest('请输入账号和登录口令。');
  }
  const user = await prisma.user.findUnique({ where: { username } });
  if (!user || !verifyPassword(input.password, user.salt, user.hash)) {
    throw new HttpError(401, '账号或登录口令不正确。');
  }
  if (user.disabledAt) {
    throw forbidden('该账号已被停用，请联系管理员。');
  }
  if (user.isGuest) {
    throw forbidden('访客账号不能使用密码登录，请重新点击「以访客身份进入」。');
  }
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  return { user: { id: user.id, username: user.username, nickname: displayNameOf(user), isGuest: false }, token: signToken(user.id, user.sessionVersion) };
}

/**
 * 修改密码：校验当前密码，更新为新的 scrypt 盐与哈希，并自增 sessionVersion
 * 使其他设备上的旧会话立即失效；返回新会话 token 供当前浏览器重签 Cookie。
 */
export async function changePassword(
  userId: string,
  input: { currentPassword?: unknown; newPassword?: unknown } = {},
): Promise<{ token: string }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, salt: true, hash: true, isGuest: true, disabledAt: true, sessionVersion: true },
  });
  if (!user || user.disabledAt) throw unauthorized();
  if (user.isGuest) throw forbidden('访客账号没有设置密码，注册正式账号后才能修改密码。');
  if (typeof input.currentPassword !== 'string' || !input.currentPassword) {
    throw badRequest('请输入当前密码。');
  }
  if (!verifyPassword(input.currentPassword, user.salt, user.hash)) {
    throw badRequest('当前密码不正确。');
  }
  const passError = validatePassword(input.newPassword);
  if (passError) throw badRequest(passError);
  if (input.newPassword === input.currentPassword) {
    throw badRequest('新密码不能和当前密码相同。');
  }
  const { salt, hash } = hashPassword(String(input.newPassword));
  const nextVersion = user.sessionVersion + 1;
  await prisma.user.update({
    where: { id: userId },
    data: { salt, hash, sessionVersion: nextVersion },
  });
  return { token: signToken(userId, nextVersion) };
}

/** 未登录时抛 401 的中间件（异步解析会话）。 */
export async function requireAuth(req: Request, res: Response, next: (err?: unknown) => void): Promise<void> {
  try {
    const user = await resolveSessionUser(req);
    if (!user) throw unauthorized();
    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}
