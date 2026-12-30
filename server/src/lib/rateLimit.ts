import type { Request } from 'express';

interface Bucket {
  count: number;
  resetAt: number;
}

const attempts = new Map<string, Bucket>();

function clientIp(req: Request): string {
  // 依赖 app.set('trust proxy', 1)：由 Express 从 X-Forwarded-For 右侧解析真实客户端 IP，
  // 避免客户端伪造请求头绕过限流
  return req.ip || req.socket.remoteAddress || 'unknown';
}

/** 简单的进程内限流：同一 IP 在 windowMs 内超过 limit 次返回 true。 */
export function tooManyAttempts(req: Request, bucket: string, limit: number, windowMs: number): boolean {
  const key = `${bucket}:${clientIp(req)}`;
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.resetAt <= now) {
    attempts.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }
  entry.count += 1;
  return entry.count > limit;
}

export function pruneRateLimits(): void {
  const now = Date.now();
  for (const [key, entry] of attempts.entries()) {
    if (entry.resetAt <= now) attempts.delete(key);
  }
}
