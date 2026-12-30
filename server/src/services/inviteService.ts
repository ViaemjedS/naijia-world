import crypto from 'node:crypto';
import { prisma } from '../prisma.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const CODE_LENGTH = 16;
export const DEFAULT_TTL_DAYS = 7;

/** 去掉粘贴时带进来的空格、连字符、下划线，区分大小写。 */
export function normalizeCode(input: unknown): string {
  return String(input ?? '').replace(/[\s\-_]/g, '');
}

export function hashCode(code: string): string {
  return crypto.createHash('sha256').update(normalizeCode(code)).digest('hex');
}

export function generateCode(): string {
  const chars: string[] = [];
  while (chars.length < CODE_LENGTH) {
    for (const byte of crypto.randomBytes(CODE_LENGTH * 2)) {
      if (byte < 256 - (256 % ALPHABET.length)) {
        chars.push(ALPHABET[byte % ALPHABET.length]);
        if (chars.length === CODE_LENGTH) break;
      }
    }
  }
  return chars.join('').match(/.{4}/g)!.join('-');
}

export type InviteStatus = 'unused' | 'used' | 'revoked' | 'expired';

export interface InviteRow {
  id: string;
  note: string;
  createdAt: Date;
  expiresAt: Date | null;
  usedAt: Date | null;
  usedBy: string | null;
  revokedAt: Date | null;
  status: InviteStatus;
}

export interface CreatedInvite {
  code: string;
  id: string;
  note: string;
  expiresAt: string | null;
}

function statusOf(row: { usedAt: Date | null; revokedAt: Date | null; expiresAt: Date | null }, now = Date.now()): InviteStatus {
  if (row.usedAt) return 'used';
  if (row.revokedAt) return 'revoked';
  if (row.expiresAt && row.expiresAt.getTime() <= now) return 'expired';
  return 'unused';
}

/** 生成 count 枚一次性口令；明文只返回一次，数据库只存 SHA-256 哈希。 */
export async function createInvites(options: { count?: number; note?: string; ttlDays?: number | string } = {}): Promise<CreatedInvite[]> {
  const n = Math.max(1, Math.min(20, Number.parseInt(String(options.count ?? 1), 10) || 1));
  const parsedDays = Number(options.ttlDays ?? DEFAULT_TTL_DAYS);
  const days = Number.isFinite(parsedDays) ? parsedDays : DEFAULT_TTL_DAYS;
  const note = String(options.note ?? '').trim().slice(0, 60);
  const now = Date.now();
  const created: CreatedInvite[] = [];
  const rows: { id: string; hash: string; note: string; createdAt: Date; expiresAt: Date | null }[] = [];

  for (let i = 0; i < n; i += 1) {
    const code = generateCode();
    const id = crypto.randomBytes(4).toString('hex');
    const expiresAt = days > 0 ? new Date(now + days * 86_400_000) : null;
    rows.push({ id, hash: hashCode(code), note, createdAt: new Date(now), expiresAt });
    created.push({ code, id, note, expiresAt: expiresAt ? expiresAt.toISOString() : null });
  }
  await prisma.inviteToken.createMany({ data: rows });
  return created;
}

export type PeekResult =
  | { ok: true; invite: { id: string; note: string; expiresAt: Date | null } }
  | { ok: false; reason: 'missing' | 'unknown' | 'used' | 'revoked' | 'expired' };

/** 校验但不消耗，用于注册时先判断用户名是否重复。 */
export async function peekInvite(code: string): Promise<PeekResult> {
  if (!normalizeCode(code)) return { ok: false, reason: 'missing' };
  const row = await prisma.inviteToken.findUnique({ where: { hash: hashCode(code) } });
  if (!row) return { ok: false, reason: 'unknown' };
  const status = statusOf(row);
  if (status === 'used') return { ok: false, reason: 'used' };
  if (status === 'revoked') return { ok: false, reason: 'revoked' };
  if (status === 'expired') return { ok: false, reason: 'expired' };
  return { ok: true, invite: { id: row.id, note: row.note, expiresAt: row.expiresAt } };
}

/** 原子核销：只有未使用、未收回、未过期时才能更新成功。 */
export async function consumeInvite(code: string, usedBy: string): Promise<boolean> {
  const now = new Date();
  const result = await prisma.inviteToken.updateMany({
    where: {
      hash: hashCode(code),
      usedAt: null,
      revokedAt: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    data: { usedAt: now, usedBy },
  });
  return result.count === 1;
}

export async function listInvites(now = Date.now()): Promise<InviteRow[]> {
  const rows = await prisma.inviteToken.findMany({ orderBy: { createdAt: 'desc' } });
  return rows.map((row) => ({
    id: row.id,
    note: row.note,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    usedAt: row.usedAt,
    usedBy: row.usedBy,
    revokedAt: row.revokedAt,
    status: statusOf(row, now),
  }));
}

export type RevokeResult = { entry: InviteRow; changed: boolean; reason?: 'used' | 'already' } | null;

/** 按明文口令或编号（完整/唯一前缀）收回。 */
export async function revokeInvite(input: string): Promise<RevokeResult> {
  const raw = String(input ?? '').trim();
  if (!raw) return null;
  let row = await prisma.inviteToken.findUnique({ where: { hash: hashCode(raw) } });
  if (!row) {
    const matches = await prisma.inviteToken.findMany({
      where: { id: { startsWith: raw.toLowerCase() } },
      orderBy: { createdAt: 'desc' },
    });
    if (matches.length === 1) row = matches[0];
  }
  const found = row;
  if (!found) return null;
  type InviteRecord = NonNullable<typeof found>;
  const toRow = (r: InviteRecord, changed: boolean, reason?: 'used' | 'already'): RevokeResult => ({
    entry: {
      id: r.id,
      note: r.note,
      createdAt: r.createdAt,
      expiresAt: r.expiresAt,
      usedAt: r.usedAt,
      usedBy: r.usedBy,
      revokedAt: r.revokedAt,
      status: statusOf(r),
    },
    changed,
    reason,
  });
  if (found.usedAt) return toRow(found, false, 'used');
  if (found.revokedAt) return toRow(found, false, 'already');
  const updated = await prisma.inviteToken.update({ where: { id: found.id }, data: { revokedAt: new Date() } });
  return toRow(updated, true);
}

/** 清理已用、已收回、已过期的记录，返回删除条数。 */
export async function pruneInvites(): Promise<number> {
  const now = new Date();
  const result = await prisma.inviteToken.deleteMany({
    where: {
      OR: [
        { usedAt: { not: null } },
        { revokedAt: { not: null } },
        { AND: [{ expiresAt: { not: null } }, { expiresAt: { lte: now } }] },
      ],
    },
  });
  return result.count;
}

export function inviteErrorMessage(reason: string): string {
  const map: Record<string, string> = {
    used: '这枚邀请口令已经用过了，每枚口令只能用一次。',
    revoked: '这枚邀请口令已被主人收回。',
    expired: '这枚邀请口令已过期，请向主人再要一枚。',
    unknown: '邀请口令不正确，请核对后重试。',
    missing: '请填写邀请口令。',
  };
  return map[reason] || '邀请口令无效。';
}

export { badRequest, conflict, forbidden, notFound };
