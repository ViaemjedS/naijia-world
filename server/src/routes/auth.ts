import { Router } from 'express';
import {
  buildSessionCookie, changePassword, clearSessionCookie, isSecureRequest, loginUser, registerUser, requireAuth,
  resolveSessionUser,
} from '../services/authService.js';
import { deleteGuestAccount, guestLogin } from '../services/guestService.js';
import { isGuestEntryEnabled } from '../services/settingsService.js';
import { tooManyAttempts } from '../lib/rateLimit.js';
import { forbidden, tooMany } from '../lib/errors.js';

export const authRouter = Router();

/** 公开的站点入口配置：登录页据此决定是否渲染「以访客身份进入」。 */
authRouter.get('/config', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ guestEnabled: await isGuestEntryEnabled() });
});

authRouter.get('/me', async (req, res) => {
  // 会话探测接口：未登录时返回 200 + user:null，避免浏览器控制台出现无意义的 401 报错
  const user = await resolveSessionUser(req);
  res.json({ user: user ?? null });
});

authRouter.post('/register', async (req, res) => {
  if (tooManyAttempts(req, 'register', 20, 10 * 60 * 1000)) throw tooMany('尝试次数过多，请稍后再试。');
  const result = await registerUser(req.body || {});
  res
    .status(201)
    .setHeader('Set-Cookie', buildSessionCookie(result.token, { secure: isSecureRequest(req) }))
    .json({ user: result.user });
});

authRouter.post('/login', async (req, res) => {
  if (tooManyAttempts(req, 'login', 60, 10 * 60 * 1000)) throw tooMany('尝试次数过多，请稍后再试。');
  const result = await loginUser(req.body || {});
  res
    .status(200)
    .setHeader('Set-Cookie', buildSessionCookie(result.token, { secure: isSecureRequest(req) }))
    .json({ user: result.user });
});

/** 访客进入：无需注册，创建一个临时账号并直接登录；不能上传头像。管理员关闭入口后一律拒绝。 */
authRouter.post('/guest', async (req, res) => {
  if (!(await isGuestEntryEnabled())) throw forbidden('访客入口已关闭，请登录或注册账号。');
  if (tooManyAttempts(req, 'guest', 20, 10 * 60 * 1000)) throw tooMany('尝试次数过多，请稍后再试。');
  const existing = await resolveSessionUser(req);
  if (existing) {
    res.json({ user: existing });
    return;
  }
  const result = await guestLogin();
  res
    .status(201)
    .setHeader('Set-Cookie', buildSessionCookie(result.token, { secure: isSecureRequest(req) }))
    .json({ user: result.user });
});

/** 修改密码：需登录，校验当前密码；成功后旧会话失效并用新会话版本重签当前 Cookie。 */
authRouter.post('/change-password', requireAuth, async (req, res) => {
  if (tooManyAttempts(req, 'change-password', 10, 10 * 60 * 1000)) throw tooMany('尝试次数过多，请稍后再试。');
  const result = await changePassword(req.user!.id, req.body || {});
  res
    .status(200)
    .setHeader('Set-Cookie', buildSessionCookie(result.token, { secure: isSecureRequest(req) }))
    .json({ ok: true });
});

authRouter.post('/logout', async (req, res) => {
  const user = await resolveSessionUser(req);
  if (user?.isGuest) {
    try {
      await deleteGuestAccount(user.id);
    } catch (error) {
      console.warn('[auth] 清理访客账号失败：', error);
    }
  }
  res
    .status(200)
    .setHeader('Set-Cookie', clearSessionCookie({ secure: isSecureRequest(req) }))
    .json({ ok: true });
});
