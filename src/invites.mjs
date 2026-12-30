import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const CODE_LENGTH = 16; // 80 bit 熵，4 组 × 4 位
export const DEFAULT_TTL_DAYS = 7;

function atomicWrite(file, text, mode = 0o600) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, { mode });
  fs.renameSync(tmp, file);
}

/** 去掉用户粘贴时带进来的空格、连字符、下划线，其余字符保持原样（区分大小写）。 */
export function normalizeCode(input) {
  return String(input ?? '').replace(/[\s\-_]/g, '');
}

export function hashCode(code) {
  return crypto.createHash('sha256').update(normalizeCode(code)).digest('hex');
}

export function generateCode() {
  const chars = [];
  while (chars.length < CODE_LENGTH) {
    for (const byte of crypto.randomBytes(CODE_LENGTH * 2)) {
      if (byte < 256 - (256 % ALPHABET.length)) {
        chars.push(ALPHABET[byte % ALPHABET.length]);
        if (chars.length === CODE_LENGTH) break;
      }
    }
  }
  return chars.join('').match(/.{4}/g).join('-');
}

export function createInviteStore({ dataDir }) {
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, 'invites.json');

  const load = () => {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      const codes = Array.isArray(parsed?.codes) ? parsed.codes.filter((c) => c && c.hash) : [];
      return { version: 1, codes };
    } catch {
      return { version: 1, codes: [] };
    }
  };
  const save = (db) => atomicWrite(file, `${JSON.stringify(db, null, 2)}\n`);

  const isExpired = (entry, now = Date.now()) => Boolean(entry.expiresAt) && Date.parse(entry.expiresAt) <= now;
  const isUsable = (entry, now = Date.now()) => !entry.usedAt && !entry.revokedAt && !isExpired(entry, now);

  /** 校验但不消耗，用于注册时先检查用户名是否重复。 */
  const peek = (code, now = Date.now()) => {
    const hash = hashCode(code);
    if (!normalizeCode(code)) return { ok: false, reason: 'missing' };
    const db = load();
    const entry = db.codes.find((c) => c.hash === hash);
    if (!entry) return { ok: false, reason: 'unknown' };
    if (entry.usedAt) return { ok: false, reason: 'used', entry };
    if (entry.revokedAt) return { ok: false, reason: 'revoked', entry };
    if (isExpired(entry, now)) return { ok: false, reason: 'expired', entry };
    return { ok: true, entry };
  };

  /** 消耗一个口令；成功返回 true。重新读盘，避免与命令行生成/吊销不同步。 */
  const consume = (code, { usedBy = '' } = {}) => {
    const hash = hashCode(code);
    const db = load();
    const entry = db.codes.find((c) => c.hash === hash);
    if (!entry || !isUsable(entry)) return false;
    entry.usedAt = new Date().toISOString();
    entry.usedBy = usedBy;
    save(db);
    return true;
  };

  /** 生成 count 个一次性口令，明文只在此返回值里出现一次。 */
  const create = ({ count = 1, note = '', ttlDays = DEFAULT_TTL_DAYS } = {}) => {
    const n = Math.max(1, Math.min(20, Number.parseInt(count, 10) || 1));
    const days = Number.isFinite(Number(ttlDays)) ? Number(ttlDays) : DEFAULT_TTL_DAYS;
    const db = load();
    const now = Date.now();
    const created = [];
    for (let i = 0; i < n; i += 1) {
      const code = generateCode();
      const entry = {
        id: crypto.randomBytes(4).toString('hex'),
        hash: hashCode(code),
        note: String(note || '').trim().slice(0, 60),
        createdAt: new Date(now).toISOString(),
        expiresAt: days > 0 ? new Date(now + days * 86400 * 1000).toISOString() : null,
        usedAt: null,
        usedBy: null,
        revokedAt: null,
      };
      db.codes.push(entry);
      created.push({ code, id: entry.id, note: entry.note, expiresAt: entry.expiresAt });
    }
    save(db);
    return created;
  };

  /** 按明文口令或编号（完整/前缀）吊销；返回 { ok, entry, reason }。 */
  const revoke = (input) => {
    const raw = String(input ?? '').trim();
    if (!raw) return null;
    const hash = hashCode(raw);
    const db = load();
    const now = Date.now();
    let target = db.codes.find((c) => c.hash === hash);
    if (!target) {
      const matches = db.codes.filter((c) => c.id && c.id.startsWith(raw.toLowerCase()));
      if (matches.length === 1) target = matches[0];
    }
    if (!target) return null;
    if (target.usedAt) return { entry: target, changed: false, reason: 'used' };
    if (target.revokedAt) return { entry: target, changed: false, reason: 'already' };
    target.revokedAt = new Date(now).toISOString();
    save(db);
    return { entry: target, changed: true };
  };

  const list = (now = Date.now()) => {
    const db = load();
    return db.codes
      .map((entry) => {
        let status = 'unused';
        if (entry.usedAt) status = 'used';
        else if (entry.revokedAt) status = 'revoked';
        else if (isExpired(entry, now)) status = 'expired';
        return { ...entry, status };
      })
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  };

  const prune = () => {
    const db = load();
    const now = Date.now();
    const kept = db.codes.filter((c) => isUsable(c, now));
    const removed = db.codes.length - kept.length;
    if (removed > 0) save({ version: 1, codes: kept });
    return removed;
  };

  return { file, load, peek, consume, create, revoke, list, prune };
}
