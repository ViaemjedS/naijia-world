import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));

/** server/ 目录（开发时 src/config.ts，编译后 dist/config.js 都满足 dirname/.. = server） */
export const SERVER_ROOT = path.resolve(here, '..');

dotenv.config({ path: path.join(SERVER_ROOT, '.env') });

const rawSecret = process.env.SESSION_SECRET || '';
if (rawSecret.length < 32) {
  console.warn('[config] SESSION_SECRET 缺失或过短，本次进程使用临时随机密钥（重启后会话失效）。');
}

export const config = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT || 4173),
  host: process.env.HOST || '127.0.0.1',
  sessionSecret: rawSecret.length >= 32 ? rawSecret : crypto.randomBytes(32).toString('hex'),
  uploadDir: path.resolve(SERVER_ROOT, process.env.UPLOAD_DIR || 'storage/avatars'),
  webDist: path.resolve(SERVER_ROOT, '..', 'web', 'dist'),
  maxUsers: 50,
} as const;

if (config.nodeEnv === 'production' && rawSecret.length < 32) {
  throw new Error('生产环境必须提供至少 32 位的 SESSION_SECRET。');
}
