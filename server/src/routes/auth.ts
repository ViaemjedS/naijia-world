import { Router } from 'express';
import {
  buildSessionCookie, clearSessionCookie, isSecureRequest, loginUser, registerUser, resolveSessionUser,
} from '../services/authService.js';
import { tooManyAttempts } from '../lib/rateLimit.js';
import { tooMany } from '../lib/errors.js';

export const authRouter = Router();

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

authRouter.post('/logout', (req, res) => {
  res
    .status(200)
    .setHeader('Set-Cookie', clearSessionCookie({ secure: isSecureRequest(req) }))
    .json({ ok: true });
});
