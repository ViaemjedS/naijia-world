import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createInviteStore, normalizeCode } from './invites.mjs';

export const SESSION_COOKIE = 'nj_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function atomicWrite(file, text, mode = 0o600) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, { mode });
  fs.renameSync(tmp, file);
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, user) {
  try {
    const { hash } = hashPassword(password, user.salt);
    return safeEqual(hash, user.hash);
  } catch {
    return false;
  }
}

function cleanUsername(value) {
  return String(value ?? '').trim();
}

function validateUsername(username) {
  if (!/^[\u4e00-\u9fa5A-Za-z0-9_-]{2,16}$/u.test(username)) {
    return '领主名需为 2–16 位中文、字母、数字、下划线或连字符。';
  }
  return null;
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 72) {
    return '登录口令需为 8–72 位字符。';
  }
  return null;
}

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) {
      try { out[key] = decodeURIComponent(value); } catch { out[key] = value; }
    }
  }
  return out;
}

export function createAuth({ dataDir }) {
  fs.mkdirSync(dataDir, { recursive: true });
  const usersFile = path.join(dataDir, 'users.json');
  const secretFile = path.join(dataDir, 'session-secret');
  const invites = createInviteStore({ dataDir });

  let users = [];
  try {
    const parsed = JSON.parse(fs.readFileSync(usersFile, 'utf8'));
    if (Array.isArray(parsed)) users = parsed.filter((u) => u && u.id && u.username && u.salt && u.hash);
  } catch {
    users = [];
  }

  let secret;
  try {
    secret = fs.readFileSync(secretFile, 'utf8').trim();
  } catch {
    secret = '';
  }
  if (!secret || secret.length < 32) {
    secret = crypto.randomBytes(32).toString('hex');
    atomicWrite(secretFile, `${secret}\n`);
  }

  const saveUsers = () => atomicWrite(usersFile, `${JSON.stringify(users, null, 2)}\n`);

  const signToken = (userId) => {
    const data = Buffer.from(JSON.stringify({ uid: userId, exp: Date.now() + SESSION_TTL_MS })).toString('base64url');
    const sig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
    return `${data}.${sig}`;
  };

  const verifyToken = (token) => {
    if (!token || typeof token !== 'string') return null;
    const dot = token.lastIndexOf('.');
    if (dot < 1) return null;
    const data = token.slice(0, dot);
    const sig = token.slice(dot + 1);
    const expected = crypto.createHmac('sha256', secret).update(data).digest('base64url');
    if (!safeEqual(sig, expected)) return null;
    try {
      const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
      if (!payload?.uid || !payload.exp || payload.exp < Date.now()) return null;
      return users.find((u) => u.id === payload.uid) || null;
    } catch {
      return null;
    }
  };

  const publicUser = (user) => ({ id: user.id, username: user.username });

  return {
    inviteFile: invites.file,
    usersFile,

    getUser(userId) {
      const user = users.find((u) => u.id === userId);
      return user ? publicUser(user) : null;
    },

    listUsers() {
      return users.map(publicUser);
    },

    getUserFromRequest(req) {
      const cookies = parseCookies(req.headers.cookie);
      return verifyToken(cookies[SESSION_COOKIE]);
    },

    register({ username: rawName, password, inviteCode: rawCode } = {}) {
      const username = cleanUsername(rawName);
      const nameError = validateUsername(username);
      if (nameError) return { ok: false, status: 400, error: nameError };
      const passError = validatePassword(password);
      if (passError) return { ok: false, status: 400, error: passError };
      const submittedCode = normalizeCode(rawCode);
      if (!submittedCode) return { ok: false, status: 400, error: '请填写邀请口令。' };
      if (submittedCode.length > 64) return { ok: false, status: 400, error: '邀请口令格式不正确。' };
      const peeked = invites.peek(submittedCode);
      if (!peeked.ok) {
        const reasonText = {
          used: '这枚邀请口令已经用过了，每枚口令只能用一次。',
          revoked: '这枚邀请口令已被主人收回。',
          expired: '这枚邀请口令已过期，请向主人再要一枚。',
          unknown: '邀请口令不正确，请核对后重试。',
          missing: '请填写邀请口令。',
        }[peeked.reason] || '邀请口令无效。';
        return { ok: false, status: 403, error: reasonText };
      }
      if (users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
        return { ok: false, status: 409, error: '这个领主名已经被登记过了，换一个吧。' };
      }
      if (users.length >= 50) {
        return { ok: false, status: 403, error: '名册已满，无法继续登记。' };
      }
      const { salt, hash } = hashPassword(password);
      const user = {
        id: crypto.randomUUID(), username, salt, hash,
        createdAt: new Date().toISOString(),
      };
      if (!invites.consume(submittedCode, { usedBy: username })) {
        return { ok: false, status: 409, error: '这枚邀请口令刚刚被用掉了，请向主人再要一枚。' };
      }
      users.push(user);
      saveUsers();
      return { ok: true, user: publicUser(user), token: signToken(user.id) };
    },

    login({ username: rawName, password } = {}) {
      const username = cleanUsername(rawName);
      if (!username || typeof password !== 'string' || !password) {
        return { ok: false, status: 400, error: '请输入领主名和登录口令。' };
      }
      const user = users.find((u) => u.username.toLowerCase() === username.toLowerCase());
      if (!user || !verifyPassword(password, user)) {
        return { ok: false, status: 401, error: '领主名或登录口令不正确。' };
      }
      return { ok: true, user: publicUser(user), token: signToken(user.id) };
    },

    buildCookie(token, { secure = false } = {}) {
      const parts = [
        `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
        'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
      ];
      if (secure) parts.push('Secure');
      return parts.join('; ');
    },

    clearCookie({ secure = false } = {}) {
      const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
      if (secure) parts.push('Secure');
      return parts.join('; ');
    },
  };
}
