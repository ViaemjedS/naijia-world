// 管理员登录防爆破：按来源 IP 与全局（单管理员账号）双重计数并临时锁定
import type { Request } from 'express';

interface LockEntry {
  fails: number;
  windowStart: number;
  lockedUntil: number;
}

const IP_MAX_FAILS = 5;
const IP_WINDOW_MS = 10 * 60 * 1000;
const IP_LOCK_MS = 15 * 60 * 1000;
const GLOBAL_MAX_FAILS = 10;
const GLOBAL_WINDOW_MS = 30 * 60 * 1000;
const GLOBAL_LOCK_MS = 30 * 60 * 1000;
const MAX_TRACKED_IPS = 5000;

/** 对外展示的锁定/剩余次数状态，供登录接口和前端倒计时使用。 */
export interface AdminLockStatus {
  /** 仍需等待的毫秒数；0 表示当前允许尝试登录。 */
  lockedMs: number;
  /** 当前锁定来源：ip=该来源连续输错，global=全局多次失败；未锁定为 null。 */
  scope: 'ip' | 'global' | null;
  /** 锁定前还能输错几次；锁定后为 0。 */
  attemptsLeft: number;
  /** 触发该来源锁定的失败次数上限（用于提示「连续输错 N 次」）。 */
  maxAttempts: number;
  /** 该来源单次锁定时长（毫秒）。 */
  lockMs: number;
}

const ipState = new Map<string, LockEntry>();
const globalState: LockEntry = { fails: 0, windowStart: 0, lockedUntil: 0 };

function clientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function remaining(entry: LockEntry | undefined, now: number): number {
  if (!entry) return 0;
  return entry.lockedUntil > now ? entry.lockedUntil - now : 0;
}

/** 仍需等待的毫秒数；0 表示当前允许尝试登录。 */
export function adminLoginBlockedMs(req: Request, now = Date.now()): number {
  return Math.max(remaining(ipState.get(clientIp(req)), now), remaining(globalState, now));
}

/** 当前登录限制状态：是否锁定、锁定来源、剩余秒数与剩余尝试次数。 */
export function adminLoginStatus(req: Request, now = Date.now()): AdminLockStatus {
  const ip = ipState.get(clientIp(req));
  const ipLocked = remaining(ip, now);
  if (ipLocked > 0) {
    return { lockedMs: ipLocked, scope: 'ip', attemptsLeft: 0, maxAttempts: IP_MAX_FAILS, lockMs: IP_LOCK_MS };
  }
  const globalLocked = remaining(globalState, now);
  if (globalLocked > 0) {
    return { lockedMs: globalLocked, scope: 'global', attemptsLeft: 0, maxAttempts: GLOBAL_MAX_FAILS, lockMs: GLOBAL_LOCK_MS };
  }
  const ipFails = ip && ip.windowStart > 0 && now - ip.windowStart <= IP_WINDOW_MS ? ip.fails : 0;
  const globalFails =
    globalState.windowStart > 0 && now - globalState.windowStart <= GLOBAL_WINDOW_MS ? globalState.fails : 0;
  const attemptsLeft = Math.max(0, Math.min(IP_MAX_FAILS - ipFails, GLOBAL_MAX_FAILS - globalFails));
  return { lockedMs: 0, scope: null, attemptsLeft, maxAttempts: IP_MAX_FAILS, lockMs: IP_LOCK_MS };
}

function bump(entry: LockEntry, maxFails: number, windowMs: number, lockMs: number, now: number): void {
  if (entry.lockedUntil > now) return;
  if (entry.windowStart === 0 || now - entry.windowStart > windowMs) {
    entry.fails = 0;
    entry.windowStart = now;
  }
  entry.fails += 1;
  if (entry.fails >= maxFails) {
    entry.lockedUntil = now + lockMs;
    entry.fails = 0;
    entry.windowStart = 0;
  }
}

/** 记录一次登录失败：来源 IP 失败 5 次锁 15 分钟；全局累计失败 10 次锁 30 分钟。 */
export function recordAdminLoginFailure(req: Request): void {
  const now = Date.now();
  const ip = clientIp(req);
  const current = ipState.get(ip) ?? { fails: 0, windowStart: 0, lockedUntil: 0 };
  bump(current, IP_MAX_FAILS, IP_WINDOW_MS, IP_LOCK_MS, now);
  ipState.delete(ip);
  ipState.set(ip, current);
  bump(globalState, GLOBAL_MAX_FAILS, GLOBAL_WINDOW_MS, GLOBAL_LOCK_MS, now);
  if (ipState.size > MAX_TRACKED_IPS) pruneAdminGuard(now);
}

/** 登录成功后清空失败计数（以及该 IP 的锁定状态）。 */
export function resetAdminLoginFailures(req: Request): void {
  ipState.delete(clientIp(req));
  if (globalState.lockedUntil <= Date.now()) {
    globalState.fails = 0;
    globalState.windowStart = 0;
  }
}

/** 定期清理过期记录（由主进程心跳调用）。 */
export function pruneAdminGuard(now = Date.now()): void {
  for (const [ip, entry] of ipState) {
    const idle = entry.windowStart === 0 || now - entry.windowStart > IP_WINDOW_MS;
    if (entry.lockedUntil <= now && idle) ipState.delete(ip);
  }
  if (globalState.lockedUntil <= now && (globalState.windowStart === 0 || now - globalState.windowStart > GLOBAL_WINDOW_MS)) {
    globalState.fails = 0;
    globalState.windowStart = 0;
  }
}
