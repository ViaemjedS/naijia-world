import { Router } from 'express';
import { isSecureRequest } from '../services/authService.js';
import { HttpError, badRequest, conflict, notFound, tooMany } from '../lib/errors.js';
import { tooManyAttempts } from '../lib/rateLimit.js';
import {
  adminLoginStatus,
  recordAdminLoginFailure,
  resetAdminLoginFailures,
  type AdminLockStatus,
} from '../lib/adminGuard.js';
import * as admin from '../services/adminService.js';
import { createInvites, DEFAULT_TTL_DAYS, listInvites, pruneInvites, revokeInvite } from '../services/inviteService.js';

export const adminRouter = Router();

/** 把限速状态整理成前端可直接使用的字段（锁定来源、剩余秒数、剩余尝试次数）。 */
function lockDetails(status: AdminLockStatus): Record<string, unknown> {
  return {
    locked: status.lockedMs > 0,
    lockedScope: status.scope,
    retryAfterSeconds: Math.ceil(status.lockedMs / 1000),
    lockedMinutes: status.lockedMs > 0 ? Math.max(1, Math.ceil(status.lockedMs / 60000)) : 0,
    attemptsLeft: status.attemptsLeft,
    maxAttempts: status.maxAttempts,
  };
}

/** 当前是否被锁定、还能试几次（公开接口，不含任何账号信息，仅按来源 IP 计算）。 */
adminRouter.get('/login-status', (req, res) => {
  const status = adminLoginStatus(req);
  const details = lockDetails(status);
  res.json({
    ...details,
    message:
      status.lockedMs > 0
        ? `登录已临时锁定，请 ${details.lockedMinutes as number} 分钟后再试（剩余 ${details.retryAfterSeconds as number} 秒）。`
        : '',
  });
});

/** 管理接口统一禁止缓存、禁止被嵌入，并附加基础安全响应头。 */
adminRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

/**
 * 跨站请求防护：
 * 1) 所有写操作必须带自定义请求头 x-admin-request: 1（跨域携带自定义头会触发预检，而本站不开放 CORS）；
 * 2) 若请求带 Origin，则其主机必须与当前站点 Host / X-Forwarded-Host 一致。
 */
adminRouter.use((req, _res, next) => {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }
  if (req.get('x-admin-request') !== '1') {
    throw new HttpError(403, '请求来源校验失败。');
  }
  const origin = req.get('origin');
  if (origin) {
    let originHost = '';
    try {
      originHost = new URL(origin).host;
    } catch {
      originHost = '';
    }
    const allowed = new Set<string>();
    const host = req.get('host');
    if (host) allowed.add(host);
    const forwarded = req.get('x-forwarded-host');
    if (forwarded) allowed.add(forwarded.split(',')[0].trim());
    if (!originHost || !allowed.has(originHost)) {
      throw new HttpError(403, '请求来源校验失败。');
    }
  }
  next();
});

adminRouter.get('/me', async (req, res) => {
  const session = await admin.resolveAdmin(req);
  res.json({ admin: session });
});

adminRouter.post('/login', async (req, res) => {
  const before = adminLoginStatus(req);
  if (before.lockedMs > 0) {
    res.setHeader('Retry-After', String(Math.ceil(before.lockedMs / 1000)));
    throw tooMany(
      `登录已临时锁定，请 ${lockDetails(before).lockedMinutes as number} 分钟后再试（剩余 ${Math.ceil(before.lockedMs / 1000)} 秒）。`,
      lockDetails(before),
    );
  }
  try {
    const result = await admin.adminLogin(req.body || {});
    resetAdminLoginFailures(req);
    console.log(`[admin] 管理员登录成功 ip=${req.ip || 'unknown'}`);
    res
      .status(200)
      .setHeader('Set-Cookie', admin.buildAdminCookie(result.token, { secure: isSecureRequest(req) }))
      .json({ admin: { username: result.username } });
  } catch (error) {
    recordAdminLoginFailure(req);
    const after = adminLoginStatus(req);
    const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';
    // 诊断信息不含口令本身，仅记录长度与形态，便于排查「密码明明没错却登不上」
    const diag = `len=${rawPassword.length} edgeSpace=${rawPassword.trim() !== rawPassword} nonAscii=${/[^\x20-\x7E]/.test(rawPassword)}`;
    console.warn(`[admin] 登录失败 ip=${req.ip || 'unknown'} time=${new Date().toISOString()} ${diag}`);
    if (error instanceof HttpError && error.status === 400) throw error;
    if (error instanceof HttpError && error.status === 401 && after.attemptsLeft >= 0) {
      if (after.lockedMs > 0) {
        const details = lockDetails(after);
        res.setHeader('Retry-After', String(details.retryAfterSeconds as number));
        throw tooMany(
          `密码连续输错 ${after.maxAttempts} 次，登录已锁定 ${details.lockedMinutes as number} 分钟；可在倒计时结束后重试。`,
          details,
        );
      }
      throw new HttpError(
        401,
        `管理员账号或密码不正确，还可尝试 ${after.attemptsLeft} 次（连续输错 ${after.maxAttempts} 次将锁定 ${Math.round(after.lockMs / 60000)} 分钟）。`,
        undefined,
        lockDetails(after),
      );
    }
    throw error;
  }
});

adminRouter.post('/logout', (req, res) => {
  res
    .status(200)
    .setHeader('Set-Cookie', admin.clearAdminCookie({ secure: isSecureRequest(req) }))
    .json({ ok: true });
});

// ---------- 以下接口均要求已登录管理后台 ----------
adminRouter.use(admin.requireAdmin);

adminRouter.get('/overview', async (_req, res) => {
  res.json(await admin.adminStats());
});

adminRouter.get('/settings', async (_req, res) => {
  res.json(await admin.getAdminSettings());
});

adminRouter.put('/settings', async (req, res) => {
  const result = await admin.updateAdminSettings(req.body || {});
  console.log(`[admin] ${req.admin!.username} ${result.guestEnabled ? '开启' : '关闭'}访客进入${result.guestEnabled ? '' : `（清理 ${result.removedGuests} 个访客账号）`}`);
  res.json({
    ok: true,
    ...result,
    message: result.guestEnabled ? '已开启访客进入' : '已关闭访客进入',
  });
});

adminRouter.get('/users', async (req, res) => {
  const result = await admin.listAdminUsers({
    q: req.query.q,
    status: req.query.status,
    page: req.query.page,
    pageSize: req.query.pageSize,
  });
  res.json(result);
});

adminRouter.post('/users', async (req, res) => {
  const result = await admin.quickCreateUser(req.body || {});
  // 日志只记录账号，不记录口令明文
  console.log(`[admin] ${req.admin!.username} 快速创建账号 ${result.user.username}${result.generated.username ? '（自动账号）' : ''}`);
  res.status(201).json({ ok: true, ...result, message: '账号已创建' });
});

adminRouter.post('/users/:id/disable', async (req, res) => {
  const disabled = req.body?.disabled;
  if (typeof disabled !== 'boolean') throw badRequest('参数不正确。');
  const user = await admin.setUserDisabled(String(req.params.id || ''), disabled);
  res.json({ ok: true, user, message: disabled ? '账号已停用' : '账号已恢复' });
});

adminRouter.post('/users/:id/reset-password', async (req, res) => {
  const user = await admin.resetUserPassword(String(req.params.id || ''), req.body?.password);
  res.json({ ok: true, user, message: '登录口令已重置，原登录会话已失效' });
});

adminRouter.delete('/users/:id', async (req, res) => {
  const result = await admin.deleteUserAccount(String(req.params.id || ''));
  res.json({ ok: true, ...result, message: '账号及关联数据已删除' });
});

adminRouter.post('/password', async (req, res) => {
  if (tooManyAttempts(req, 'admin-password', 10, 10 * 1000 * 60)) {
    throw tooMany('操作过于频繁，请稍后再试。');
  }
  const result = await admin.changeAdminPassword(req.admin!.username, req.body?.currentPassword, req.body?.newPassword);
  res
    .status(200)
    .setHeader('Set-Cookie', admin.buildAdminCookie(result.token, { secure: isSecureRequest(req) }))
    .json({ ok: true, message: '管理员密码已修改，其他设备的登录已失效' });
});

adminRouter.get('/invites', async (req, res) => {
  const allowed = ['all', 'unused', 'used', 'revoked', 'expired'] as const;
  type StatusFilter = (typeof allowed)[number];
  const raw = String(req.query.status || 'all');
  const status: StatusFilter = (allowed as readonly string[]).includes(raw) ? (raw as StatusFilter) : 'all';
  const rows = await listInvites();
  const counts: Record<StatusFilter, number> = { all: rows.length, unused: 0, used: 0, revoked: 0, expired: 0 };
  for (const row of rows) counts[row.status] += 1;
  const filtered = status === 'all' ? rows : rows.filter((row) => row.status === status);
  const pageSize = 20;
  const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
  const total = filtered.length;
  res.json({
    rows: filtered.slice((page - 1) * pageSize, page * pageSize),
    counts,
    total,
    page,
    pageSize,
  });
});

adminRouter.post('/invites', async (req, res) => {
  const body = req.body || {};
  const count = Number(body.count);
  if (!Number.isInteger(count) || count < 1 || count > 20) throw badRequest('生成数量需为 1–20 之间的整数。');
  const days = body.days === undefined ? DEFAULT_TTL_DAYS : Number(body.days);
  if (!Number.isInteger(days) || days < 0 || days > 365) throw badRequest('有效期需为 0–365 天（0 表示永不过期）。');
  const note = String(body.note ?? '').trim();
  if (note.length > 60) throw badRequest('备注最多 60 个字。');
  const created = await createInvites({ count, note, ttlDays: days });
  console.log(`[admin] ${req.admin!.username} 生成 ${created.length} 枚邀请口令`);
  res.status(201).json({ created });
});

adminRouter.post('/invites/:id/revoke', async (req, res) => {
  const id = String(req.params.id || '').toLowerCase();
  if (!/^[0-9a-f]{8}$/.test(id)) throw badRequest('口令编号格式不正确。');
  const result = await revokeInvite(id);
  if (!result) throw notFound('没有找到这枚口令。');
  if (result.reason === 'used') throw conflict('这枚口令已被使用，无法收回。');
  res.json({
    ok: true,
    changed: result.changed,
    message: result.reason === 'already' ? '这枚口令此前已经收回过了。' : '口令已收回，无法再用于注册。',
  });
});

adminRouter.post('/invites/prune', async (_req, res) => {
  const removed = await pruneInvites();
  res.json({ ok: true, removed, message: removed > 0 ? `已清理 ${removed} 条失效记录` : '没有需要清理的记录' });
});
