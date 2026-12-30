import crypto from 'node:crypto';
import { prisma } from '../prisma.js';
import { HttpError, forbidden } from '../lib/errors.js';
import { displayNameOf, generateFriendCode, hashPassword, signToken, type AuthUser } from './authService.js';
import { disconnectSocialUser } from './socialService.js';
import { isGuestEntryEnabled } from './settingsService.js';

/** 访客账号闲置多久后自动清理（毫秒）。 */
export const GUEST_TTL_MS = 24 * 60 * 60 * 1000;
/** 同时存在的访客账号上限，避免临时账号无限堆积。 */
export const GUEST_MAX = 80;

const GUEST_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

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

async function generateGuestUsername(): Promise<string> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const username = `guest_${randomChars(GUEST_ALPHABET, 6)}`;
    const existing = await prisma.user.findUnique({ where: { username }, select: { id: true } });
    if (!existing) return username;
  }
  throw new HttpError(500, '创建访客账号失败，请稍后再试。');
}

/** 删除指定访客账号（先删其名下群聊，其余关系由外键级联删除）并断开其社交 SSE。 */
async function deleteGuestIds(ids: string[]): Promise<number> {
  if (!ids.length) return 0;
  await prisma.$transaction(async (tx) => {
    await tx.group.deleteMany({ where: { ownerId: { in: ids } } });
    await tx.user.deleteMany({ where: { id: { in: ids } } });
  });
  for (const id of ids) disconnectSocialUser(id);
  return ids.length;
}

/** 清理闲置过期的访客账号。 */
export async function cleanStaleGuests(now = Date.now()): Promise<number> {
  const cutoff = new Date(now - GUEST_TTL_MS);
  const stale = await prisma.user.findMany({
    where: {
      isGuest: true,
      OR: [{ lastLoginAt: { lt: cutoff } }, { lastLoginAt: null, createdAt: { lt: cutoff } }],
    },
    select: { id: true },
  });
  return deleteGuestIds(stale.map((row) => row.id));
}

/** 关闭访客入口时清空全部访客账号，并立即使其会话失效（账号被删后会话无法解析）。 */
export async function deleteAllGuests(): Promise<number> {
  const guests = await prisma.user.findMany({ where: { isGuest: true }, select: { id: true } });
  return deleteGuestIds(guests.map((row) => row.id));
}

/** 退出登录时立即清理单个访客账号。 */
export async function deleteGuestAccount(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, isGuest: true } });
  if (!user || !user.isGuest) return false;
  await deleteGuestIds([userId]);
  return true;
}

/**
 * 访客进入：创建一个临时账号并签发正常会话。
 * 管理员关闭访客入口后一律拒绝；访客不能上传头像；闲置超过 GUEST_TTL_MS 或被退出登录时自动清理。
 */
export async function guestLogin(): Promise<{ user: AuthUser; token: string }> {
  if (!(await isGuestEntryEnabled())) {
    throw forbidden('访客入口已关闭，请登录或注册账号。');
  }
  await cleanStaleGuests();
  const guestCount = await prisma.user.count({ where: { isGuest: true } });
  if (guestCount >= GUEST_MAX) {
    throw new HttpError(503, '访客席位已满，请稍后再试或注册账号进入。');
  }

  const nickname = `访客${String(crypto.randomInt(0, 10000)).padStart(4, '0')}`;
  // 随机口令仅用于哈希占位，不对外提供；普通登录接口也会拒绝访客账号
  const { salt, hash } = hashPassword(crypto.randomBytes(24).toString('hex'));

  const createGuest = async (): Promise<AuthUser> => {
    const username = await generateGuestUsername();
    const friendCode = await generateFriendCode();
    const created = await prisma.user.create({
      data: { username, nickname, salt, hash, friendCode, isGuest: true, lastLoginAt: new Date() },
      select: { id: true, username: true, nickname: true },
    });
    return { id: created.id, username: created.username, nickname: displayNameOf(created), isGuest: true };
  };

  let user: AuthUser;
  try {
    user = await createGuest();
  } catch (error) {
    // 极小概率账号或好友码撞车，重试一次
    if ((error as { code?: string }).code !== 'P2002') throw error;
    user = await createGuest();
  }
  return { user, token: signToken(user.id, 0) };
}
