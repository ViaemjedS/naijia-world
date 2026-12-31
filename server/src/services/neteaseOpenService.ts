import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import zlib from 'node:zlib';
import { SERVER_ROOT } from '../config.js';

// 网易云音乐开放平台官方接口（个人 / 云音乐-CLI 版应用同一套 OpenAPI）：
// - 域名 openncm.music.163.com（与官方 CLI @music163/ncm-cli 一致），POST JSON
// - 公共参数 appId / signType=RSA_SHA256 / timestamp / device / bizContent（+ accessToken）
// - sign = Base64(RSA-SHA256(按 key ASCII 升序拼接的 k=v&... 字符串))，用控制台 PrivateKey 签名
// - 个人「云音乐-CLI版」应用：匿名 accessToken 只能拿登录二维码；搜索(v3) / 歌词(v2) / 歌曲详情(v2 带 withUrl 取播放地址) /
//   用户信息(v2) 都必须带扫码登录后的用户 accessToken（匿名调用返回 301），旧的 search v2 与 playurl v2 未授权（返回 300）
// 凭证只从 server/.env 读取（NETEASE_APP_ID / NETEASE_APP_SECRET / NETEASE_PRIVATE_KEY），绝不写进代码或日志。

const API_HOST = 'https://openncm.music.163.com';
const USER_AGENT = 'ncm-0.1.7';
const REFERER = 'https://music.163.com/';
const DEFAULT_TIMEOUT_MS = 8000;

const AUTH_FILE = process.env.NETEASE_AUTH_FILE
  ? path.resolve(process.env.NETEASE_AUTH_FILE)
  : path.join(SERVER_ROOT, 'storage', 'netease-auth.json');

const DEVICE_INFO = JSON.stringify({
  deviceType: 'openapi',
  os: 'ncmcli',
  appVer: '0.1.7',
  channel: 'ncmcli',
  model: 'Windows_x64_cli',
  brand: 'ncmcli',
  osVer: '10.0.22631',
  clientIp: '127.0.0.1',
  deviceId: 'ncmcli_naijiaworld001',
});

export type NeteaseErrorKind =
  | 'config'
  | 'sign'
  | 'appid'
  | 'auth'
  | 'vip'
  | 'copyright'
  | 'rate_limit'
  | 'network'
  | 'upstream';

export class NeteaseOpenError extends Error {
  code: number;
  subCode: string | null;
  kind: NeteaseErrorKind;

  constructor(kind: NeteaseErrorKind, code: number, subCode: string | null, message: string) {
    super(message);
    this.name = 'NeteaseOpenError';
    this.kind = kind;
    this.code = code;
    this.subCode = subCode;
  }
}

interface Credentials {
  appId: string;
  appSecret: string;
  privateKey: crypto.KeyObject;
}

interface StoredAuth {
  accessToken: string;
  refreshToken: string;
  /** 毫秒时间戳；0 表示不过期（匿名令牌） */
  expiresAt: number;
  nickname: string;
  userId: string;
  vipLevel: number;
  updatedAt: number;
}

interface ApiEnvelope<T = unknown> {
  code?: number | string | null;
  subCode?: number | string | null;
  message?: string | null;
  msg?: string | null;
  data?: T | null;
  [key: string]: unknown;
}

// ---------- 凭证 ----------

let cachedCredentials: { signature: string; value: Credentials } | null = null;

function parsePrivateKey(raw: string): crypto.KeyObject {
  const clean = raw
    .replace(/\\n/g, '')
    .replace(/-----[^-]+-----/g, '')
    .replace(/\s+/g, '');
  if (!clean) throw new Error('empty key');
  const body = clean.match(/.{1,64}/g)?.join('\n') || clean;
  for (const label of ['PRIVATE KEY', 'RSA PRIVATE KEY']) {
    try {
      return crypto.createPrivateKey(`-----BEGIN ${label}-----\n${body}\n-----END ${label}-----`);
    } catch {
      /* 尝试下一种格式 */
    }
  }
  throw new Error('unrecognized key');
}

function getCredentials(): Credentials {
  const appId = (process.env.NETEASE_APP_ID || '').trim();
  const appSecret = (process.env.NETEASE_APP_SECRET || '').trim();
  const privateKeyRaw = (process.env.NETEASE_PRIVATE_KEY || '').trim();
  if (!appId || !privateKeyRaw) {
    throw new NeteaseOpenError(
      'config',
      0,
      null,
      '网易云点歌服务尚未配置完成（缺少 NETEASE_APP_ID / NETEASE_PRIVATE_KEY），请稍后再试。',
    );
  }
  const signature = `${appId}|${appSecret}|${privateKeyRaw}`;
  if (cachedCredentials && cachedCredentials.signature === signature) return cachedCredentials.value;
  let privateKey: crypto.KeyObject;
  try {
    privateKey = parsePrivateKey(privateKeyRaw);
  } catch {
    throw new NeteaseOpenError(
      'config',
      0,
      null,
      'NETEASE_PRIVATE_KEY 格式无法解析：请粘贴网易云开放平台控制台 PrivateKey 的完整单行内容（不要带 BEGIN/END 和换行）。',
    );
  }
  const value: Credentials = { appId, appSecret, privateKey };
  cachedCredentials = { signature, value };
  return value;
}

export function hasNeteaseCredentials(): boolean {
  return Boolean((process.env.NETEASE_APP_ID || '').trim() && (process.env.NETEASE_PRIVATE_KEY || '').trim());
}

function buildSignedBody(creds: Credentials, bizContent: unknown, accessToken?: string): string {
  const params: Record<string, string> = {
    appId: creds.appId,
    signType: 'RSA_SHA256',
    timestamp: String(Date.now()),
    device: DEVICE_INFO,
    bizContent: JSON.stringify(bizContent ?? {}),
  };
  if (accessToken) params.accessToken = accessToken;
  const content = Object.keys(params)
    .filter((key) => params[key] !== '')
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');
  const sign = crypto.createSign('RSA-SHA256').update(content, 'utf8').sign(creds.privateKey, 'base64');
  return JSON.stringify({ ...params, sign });
}

function classifyCode(code: number): NeteaseErrorKind {
  if (code === 1402) return 'sign';
  if (code === 1405) return 'appid';
  if (code === 1406 || code === 1407 || code === 1408) return 'auth';
  if (code === 429 || code === -444 || code === -445 || code === -446) return 'rate_limit';
  return 'upstream';
}

function friendlyError(kind: NeteaseErrorKind, code: number, rawMessage: string): string {
  if (code === 300) {
    return '网易云开放平台应用尚未开通该接口权限：请在开发者控制台为应用申请「搜索歌曲 / 获取播放地址 / 获取歌词」等接口权限后再试。';
  }
  if (code === 301) {
    return '该网易云接口需要登录用户授权：请在服务器终端运行 npm run netease -- login 扫码登录后再试。';
  }
  if (kind === 'sign') {
    return '网易云开放平台签名校验失败，请检查 server/.env 里的 NETEASE_PRIVATE_KEY 是否为控制台当前应用（AppID 对应）的完整私钥。';
  }
  if (kind === 'appid') {
    return '网易云开放平台 AppID 无效或应用尚未生效，请检查 server/.env 里的 NETEASE_APP_ID。';
  }
  if (kind === 'rate_limit') {
    return '网易云接口调用太频繁，请稍后再试。';
  }
  if (kind === 'network') {
    return '连接网易云接口失败，请检查服务器网络后重试。';
  }
  if (kind === 'auth') {
    return '网易云访问令牌已失效，请稍后重试或在服务器终端重新运行 npm run netease -- login。';
  }
  if (rawMessage && /appId|sign|timestamp|device|parameter/i.test(rawMessage)) {
    return `网易云接口拒绝了本次请求：${rawMessage.slice(0, 80)}`;
  }
  if (rawMessage) return `网易云接口返回异常：${rawMessage.slice(0, 80)}`;
  return `网易云接口暂时不可用（code ${code}），请稍后再试。`;
}

function envelopeCode(res: ApiEnvelope): number {
  const code = Number(res?.code ?? NaN);
  return Number.isFinite(code) ? code : 0;
}

function isAuthExpired(res: ApiEnvelope): boolean {
  const code = envelopeCode(res);
  return code === 1406 || code === 1407 || code === 1408;
}

/**
 * 用 node:https 发 POST JSON（而不是全局 fetch/undici）：
 * undici 默认开启 Happy Eyeballs，单地址尝试超时只有 250ms；海外服务器到网易云节点 TCP 建连常需 300–400ms，
 * 会被直接判成 ETIMEDOUT（表现为「连接网易云接口失败」）。改用 https 模块并固定 IPv4（family:4），
 * 按显式 timeout 控制，必要时回退系统默认地址族。
 */
/**
 * 连接复用（keep-alive）：海外服务器到网易云节点 TCP+TLS 握手要 0.8–2.5 秒，
 * 每次搜索都重新握手是此前最大的耗时来源。这里按地址族（IPv4 / 系统默认）各保持一个长连接池，
 * 空闲连接保留 30 秒；配合响应 gzip（10 万级搜索 JSON 144KB → 16KB），冷查询从 1.2–3.2s 降到约 0.6–0.85s。
 */
const keepAliveAgents: Record<string, https.Agent> = {
  '4': new https.Agent({ keepAlive: true, keepAliveMsecs: 30_000, maxSockets: 16, maxFreeSockets: 6 }),
  '0': new https.Agent({ keepAlive: true, keepAliveMsecs: 30_000, maxSockets: 16, maxFreeSockets: 6 }),
};

function decodeResponseBody(raw: Buffer, contentEncoding: string | string[] | undefined): Buffer {
  const encoding = String(Array.isArray(contentEncoding) ? contentEncoding[0] : contentEncoding || '')
    .toLowerCase()
    .trim();
  if (!encoding || encoding === 'identity') return raw;
  try {
    if (encoding.includes('gzip')) return zlib.gunzipSync(raw);
    if (encoding.includes('deflate')) return zlib.inflateSync(raw);
    if (encoding.includes('br')) return zlib.brotliDecompressSync(raw);
  } catch {
    /* 解压失败按原文处理，由 JSON 解析给出明确错误 */
  }
  return raw;
}

function postJsonViaHttps(
  urlStr: string,
  payload: string,
  timeoutMs: number,
  family: 4 | 0,
): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const url = new URL(urlStr);
    const req = https.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || 443,
        path: `${url.pathname}${url.search}`,
        method: 'POST',
        family,
        agent: keepAliveAgents[String(family)],
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          'Accept-Encoding': 'gzip, deflate',
          'User-Agent': USER_AGENT,
          Referer: REFERER,
          Accept: 'application/json',
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let total = 0;
        res.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > 4 * 1024 * 1024) {
            req.destroy(new Error('response too large'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          const body = decodeResponseBody(Buffer.concat(chunks), res.headers['content-encoding']);
          resolve({ status: res.statusCode || 0, text: body.toString('utf8') });
        });
        res.on('error', reject);
      },
    );
    req.on('timeout', () => {
      const err = new Error(`request timeout after ${timeoutMs}ms`) as NodeJS.ErrnoException;
      err.code = 'ETIMEDOUT';
      req.destroy(err);
    });
    req.on('error', reject);
    req.end(payload);
  });
}

async function postOpenApi<T>(
  apiPath: string,
  bizContent: unknown,
  accessToken: string | undefined,
  timeoutMs: number,
): Promise<ApiEnvelope<T>> {
  const creds = getCredentials();
  const body = buildSignedBody(creds, bizContent, accessToken);
  const url = `${API_HOST}${apiPath}`;
  let result: { status: number; text: string };
  try {
    result = await postJsonViaHttps(url, body, timeoutMs, 4);
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    // 仅当本机没有可用 IPv4 路由时退回系统默认（可能走 IPv6）
    if (err?.code === 'ENETUNREACH' || err?.code === 'EHOSTUNREACH' || err?.code === 'EAI_AGAIN') {
      result = await postJsonViaHttps(url, body, timeoutMs, 0).catch((retryError: unknown) => {
        const e = retryError as NodeJS.ErrnoException;
        console.warn(`[netease] ${apiPath} 请求失败: ${e?.code || ''} ${e?.message || ''}`);
        throw new NeteaseOpenError('network', 0, null, friendlyError('network', 0, ''));
      });
    } else {
      console.warn(`[netease] ${apiPath} 请求失败: ${err?.code || ''} ${err?.message || ''}`);
      throw new NeteaseOpenError('network', 0, null, friendlyError('network', 0, ''));
    }
  }
  const response = { ok: result.status >= 200 && result.status < 300, status: result.status };
  let json: ApiEnvelope<T>;
  try {
    json = JSON.parse(result.text) as ApiEnvelope<T>;
  } catch {
    throw new NeteaseOpenError('upstream', response.status, null, `网易云接口返回异常（HTTP ${response.status}）。`);
  }
  if (!response.ok && json?.code === undefined) {
    throw new NeteaseOpenError('upstream', response.status, null, `网易云接口返回异常（HTTP ${response.status}）。`);
  }
  return json;
}

function ensureEnvelopeOk(res: ApiEnvelope, context: string): void {
  const code = envelopeCode(res);
  if (code === 200) return;
  const kind = classifyCode(code);
  const raw = String(res?.message || res?.msg || '').trim();
  throw new NeteaseOpenError(kind, code, res?.subCode != null ? String(res.subCode) : null, friendlyError(kind, code, raw || context));
}

// ---------- 令牌管理 ----------

let authLoaded = false;
let authFileMtime = -1;
let authState: StoredAuth | null = null;
let anonymousToken: string | null = null;
let anonymousInFlight: Promise<string> | null = null;
let refreshInFlight: Promise<StoredAuth | null> | null = null;

function readAuthFile(): StoredAuth | null {
  let mtime = 0;
  try {
    mtime = fs.statSync(AUTH_FILE).mtimeMs;
  } catch {
    mtime = 0;
  }
  if (authLoaded && mtime === authFileMtime) return authState;
  authLoaded = true;
  authFileMtime = mtime;
  authState = null;
  if (mtime <= 0) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8')) as Partial<StoredAuth>;
    if (typeof parsed?.accessToken === 'string' && parsed.accessToken && typeof parsed.refreshToken === 'string' && parsed.refreshToken) {
      authState = {
        accessToken: parsed.accessToken,
        refreshToken: parsed.refreshToken,
        expiresAt: Number(parsed.expiresAt || 0),
        nickname: String(parsed.nickname || ''),
        userId: String(parsed.userId || ''),
        vipLevel: Number(parsed.vipLevel || 0),
        updatedAt: Number(parsed.updatedAt || Date.now()),
      };
    }
  } catch {
    authState = null;
  }
  return authState;
}

function writeAuthFile(auth: StoredAuth | null): void {
  authLoaded = true;
  authState = auth;
  try {
    if (!auth) {
      fs.rmSync(AUTH_FILE, { force: true });
      authFileMtime = 0;
      return;
    }
    fs.mkdirSync(path.dirname(AUTH_FILE), { recursive: true });
    const temp = `${AUTH_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(auth, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(temp, AUTH_FILE);
    try {
      fs.chmodSync(AUTH_FILE, 0o600);
    } catch {
      /* Windows 忽略 chmod */
    }
    try {
      authFileMtime = fs.statSync(AUTH_FILE).mtimeMs;
    } catch {
      authFileMtime = Date.now();
    }
  } catch (error) {
    console.warn('[netease] 写入登录状态失败：', (error as Error).message);
  }
}

async function getAnonymousToken(force = false): Promise<string> {
  if (!force && anonymousToken) return anonymousToken;
  if (!force && anonymousInFlight) return anonymousInFlight;
  const creds = getCredentials();
  const task = (async () => {
    const res = await postOpenApi<{ accessToken?: string }>(
      '/openapi/music/basic/oauth2/login/anonymous',
      { clientId: creds.appId },
      undefined,
      9000,
    );
    ensureEnvelopeOk(res, '匿名登录');
    const token = String(res?.data?.accessToken || '');
    if (!token) throw new NeteaseOpenError('auth', 0, null, '网易云匿名登录失败：未返回访问令牌。');
    anonymousToken = token;
    return token;
  })();
  anonymousInFlight = task;
  try {
    return await task;
  } finally {
    if (anonymousInFlight === task) anonymousInFlight = null;
  }
}

async function refreshUserAuth(): Promise<StoredAuth | null> {
  if (refreshInFlight) return refreshInFlight;
  const current = readAuthFile();
  if (!current?.refreshToken) return null;
  const creds = getCredentials();
  if (!creds.appSecret) return null;
  const task = (async (): Promise<StoredAuth | null> => {
    try {
      const res = await postOpenApi<{ accessToken?: string; refreshToken?: string; expiresTime?: number; expireTime?: number }>(
        '/openapi/music/basic/user/oauth2/token/refresh/v2',
        { clientId: creds.appId, clientSecret: creds.appSecret, refreshToken: current.refreshToken },
        current.accessToken,
        9000,
      );
      if (envelopeCode(res) !== 200) return null;
      const accessToken = String(res?.data?.accessToken || '');
      const refreshToken = String(res?.data?.refreshToken || current.refreshToken);
      if (!accessToken) return null;
      const seconds = Number(res?.data?.expiresTime ?? res?.data?.expireTime ?? 604800);
      const next: StoredAuth = {
        ...current,
        accessToken,
        refreshToken,
        expiresAt: Date.now() + (Number.isFinite(seconds) && seconds > 0 ? seconds : 604800) * 1000,
        updatedAt: Date.now(),
      };
      writeAuthFile(next);
      return next;
    } catch {
      return null;
    }
  })();
  refreshInFlight = task;
  try {
    return await task;
  } finally {
    if (refreshInFlight === task) refreshInFlight = null;
  }
}

type AuthMode = 'auto' | 'anonymous' | 'user';

async function callApi<T>(
  apiPath: string,
  bizContent: unknown,
  options: { auth?: AuthMode; timeoutMs?: number } = {},
): Promise<ApiEnvelope<T>> {
  const mode: AuthMode = options.auth || 'auto';
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  if (mode === 'user') {
    const auth = readAuthFile();
    if (!auth) {
      throw new NeteaseOpenError('auth', 1406, null, '尚未登录网易云账号，请在服务器终端运行 npm run netease -- login 用网易云 App 扫码登录。');
    }
    let current: StoredAuth | null = auth;
    if (current.expiresAt > 0 && current.expiresAt <= Date.now() + 30_000) {
      current = await refreshUserAuth();
    }
    if (!current) {
      throw new NeteaseOpenError('auth', 1406, null, '网易云账号登录已过期，请在服务器终端重新运行 npm run netease -- login 扫码登录。');
    }
    let res = await postOpenApi<T>(apiPath, bizContent, current.accessToken, timeoutMs);
    if (isAuthExpired(res)) {
      const refreshed = await refreshUserAuth();
      if (refreshed) res = await postOpenApi<T>(apiPath, bizContent, refreshed.accessToken, timeoutMs);
    }
    return res;
  }

  if (mode === 'anonymous') {
    let token = await getAnonymousToken();
    let res = await postOpenApi<T>(apiPath, bizContent, token, timeoutMs);
    if (isAuthExpired(res)) {
      token = await getAnonymousToken(true);
      res = await postOpenApi<T>(apiPath, bizContent, token, timeoutMs);
    }
    return res;
  }

  // auto：已扫码登录则优先使用用户令牌（可播放其会员曲目），失效时自动刷新，刷新失败回退匿名令牌
  const stored = readAuthFile();
  if (stored) {
    let current: StoredAuth | null = stored;
    if (current.expiresAt > 0 && current.expiresAt <= Date.now() + 30_000) {
      current = await refreshUserAuth();
    }
    if (current) {
      let res = await postOpenApi<T>(apiPath, bizContent, current.accessToken, timeoutMs);
      if (!isAuthExpired(res)) return res;
      const refreshed = await refreshUserAuth();
      if (refreshed) {
        res = await postOpenApi<T>(apiPath, bizContent, refreshed.accessToken, timeoutMs);
        if (!isAuthExpired(res)) return res;
      }
    }
  }

  let token = await getAnonymousToken();
  let res = await postOpenApi<T>(apiPath, bizContent, token, timeoutMs);
  if (isAuthExpired(res)) {
    token = await getAnonymousToken(true);
    res = await postOpenApi<T>(apiPath, bizContent, token, timeoutMs);
  }
  return res;
}

// ---------- 业务接口 ----------

export interface OfficialSongRecord {
  id: string;
  name: string;
  duration?: number;
  artists?: { id?: string; name?: string }[];
  fullArtists?: { id?: string; name?: string }[];
  album?: { id?: string; name?: string };
  playFlag?: boolean;
  payPlayFlag?: boolean;
  vipFlag?: boolean;
  vipPlayFlag?: boolean;
  coverImgUrl?: string;
  originCoverType?: number;
  songFee?: number;
}

export async function fetchOfficialSearch(
  keyword: string,
  limit = 30,
  offset = 0,
): Promise<{ records: OfficialSongRecord[]; recordCount: number }> {
  // 个人 / 云音乐-CLI 版应用授权的是新版搜索接口（v3），且必须带登录用户令牌（匿名令牌会返回 301）
  const res = await callApi<{ records?: OfficialSongRecord[]; recordCount?: number }>(
    '/openapi/music/basic/search/song/get/v3',
    { keyword, limit, offset, qualityFlag: 'true' },
    { auth: 'user', timeoutMs: 8000 },
  );
  ensureEnvelopeOk(res, '搜索歌曲');
  const data = res.data || {};
  const records = Array.isArray(data.records)
    ? data.records.filter((record) => record && /^[0-9A-Za-z]{16,64}$/.test(String(record.id || '')))
    : [];
  return { records, recordCount: Number(data.recordCount || records.length) };
}

export interface OfficialPlayUrl {
  url: string;
  br: number;
  size: number;
  level: string;
  durationMs: number;
  expiresAt: number;
  trial: { start: number; end: number } | null;
  type: string;
}

export async function fetchOfficialPlayUrl(songId: string, bitrate = 128): Promise<OfficialPlayUrl> {
  // 云音乐-CLI 版应用未授权旧接口 song/playurl/get/v2；新版 song/detail/get/v2 带 withUrl:true 即可拿到播放地址
  const res = await callApi<Record<string, unknown>>(
    '/openapi/music/basic/song/detail/get/v2',
    { songId, withUrl: 'true', bitrate },
    { auth: 'user', timeoutMs: 8000 },
  );
  const code = envelopeCode(res);
  if (code !== 200) ensureEnvelopeOk(res, '获取播放地址');
  const data = (res.data || {}) as Record<string, unknown>;
  const rawUrl = String(data.playUrl || '').trim();
  if (!rawUrl) {
    const vipFlag = data.vipFlag === true;
    throw new NeteaseOpenError(
      vipFlag ? 'vip' : 'copyright',
      200,
      null,
      vipFlag
        ? '这首歌是 VIP / 付费歌曲，当前网易云账号无法在线播放；换一首试试，或在服务器终端扫码登录黑胶会员账号。'
        : '这首歌暂时没有可播放的音源（可能受版权限制或已下架），换一首试试。',
    );
  }
  const trialRaw = data.freeTrail as { start?: unknown; end?: unknown } | null | undefined;
  let trial: { start: number; end: number } | null = null;
  if (data.freeTrailFlag === true && trialRaw && typeof trialRaw === 'object') {
    const start = Number(trialRaw.start || 0);
    const end = Number(trialRaw.end || 0);
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) trial = { start, end };
  }
  const expiresRaw = Number(data.playUrlExpireTime || 0);
  const expiresAt = Number.isFinite(expiresRaw) && expiresRaw > Date.now() ? expiresRaw : Date.now() + 20 * 60 * 1000;
  return {
    url: rawUrl.replace(/^http:\/\//, 'https://'),
    br: Number(data.br || 0),
    size: Number(data.songSize || 0),
    level: String(data.level || ''),
    durationMs: Number(data.duration || 0),
    expiresAt,
    trial,
    type: String(data.type || 'mp3'),
  };
}

export interface OfficialLyric {
  lyric: string;
  transLyric: string;
  noLyric: boolean;
}

export async function fetchOfficialLyric(songId: string): Promise<OfficialLyric> {
  const res = await callApi<{ lyric?: string; transLyric?: string; noLyric?: boolean }>(
    '/openapi/music/basic/song/lyric/get/v2',
    { songId },
    { auth: 'user', timeoutMs: 7000 },
  );
  ensureEnvelopeOk(res, '获取歌词');
  const data = res.data || {};
  return {
    lyric: typeof data.lyric === 'string' ? data.lyric : '',
    transLyric: typeof data.transLyric === 'string' ? data.transLyric : '',
    noLyric: Boolean(data.noLyric),
  };
}

export interface OfficialProfile {
  id?: string;
  nickname?: string;
  avatarUrl?: string;
  redVipLevel?: number;
  vipDetail?: { type?: number; expireTime?: number }[];
}

export async function fetchOfficialProfile(): Promise<OfficialProfile> {
  const res = await callApi<OfficialProfile>('/openapi/music/basic/user/profile/get/v2', {}, { auth: 'user', timeoutMs: 6000 });
  ensureEnvelopeOk(res, '获取用户信息');
  return res.data || {};
}

// ---------- 扫码登录（供 CLI 使用） ----------

export interface NeteaseAccountBrief {
  hasCredentials: boolean;
  loggedIn: boolean;
  nickname: string;
  vipLevel: number;
  vipActive: boolean;
  expiresAt: number;
}

export function getNeteaseAccountBrief(): NeteaseAccountBrief {
  const auth = readAuthFile();
  const vipLevel = Number(auth?.vipLevel || 0);
  return {
    hasCredentials: hasNeteaseCredentials(),
    loggedIn: Boolean(auth?.accessToken),
    nickname: auth?.nickname || '',
    vipLevel,
    vipActive: vipLevel > 0,
    expiresAt: auth?.expiresAt || 0,
  };
}

export function getStoredNeteaseAuth(): { nickname: string; userId: string; vipLevel: number; expiresAt: number; updatedAt: number } | null {
  const auth = readAuthFile();
  if (!auth) return null;
  return { nickname: auth.nickname, userId: auth.userId, vipLevel: auth.vipLevel, expiresAt: auth.expiresAt, updatedAt: auth.updatedAt };
}

export async function startNeteaseQrLogin(): Promise<{ url: string; key: string }> {
  const res = await callApi<{ qrCodeUrl?: string; uniKey?: string }>(
    '/openapi/music/basic/user/oauth2/qrcodekey/get/v2',
    { type: 2, expiredKey: '300' },
    { auth: 'anonymous', timeoutMs: 8000 },
  );
  ensureEnvelopeOk(res, '获取登录二维码');
  const url = String(res.data?.qrCodeUrl || '');
  const key = String(res.data?.uniKey || '');
  if (!url || !key) throw new NeteaseOpenError('upstream', 0, null, '获取登录二维码失败，请稍后重试。');
  return { url, key };
}

export interface QrPollResult {
  status: number;
  message: string;
  done: boolean;
  auth?: StoredAuth;
}

export async function pollNeteaseQrLogin(key: string): Promise<QrPollResult> {
  const creds = getCredentials();
  const res = await callApi<{
    status?: number;
    msg?: string;
    accessToken?: { accessToken?: string; refreshToken?: string; expireTime?: number };
  }>(
    '/openapi/music/basic/oauth2/device/login/qrcode/get',
    { key, clientId: creds.appId },
    { auth: 'anonymous', timeoutMs: 6000 },
  );
  ensureEnvelopeOk(res, '轮询登录状态');
  const status = Number(res.data?.status || 0);
  const message = String(res.data?.msg || '');
  if (status !== 803) return { status, message, done: false };

  const accessToken = String(res.data?.accessToken?.accessToken || '');
  const refreshToken = String(res.data?.accessToken?.refreshToken || '');
  const seconds = Number(res.data?.accessToken?.expireTime || 604800);
  if (!accessToken || !refreshToken) {
    throw new NeteaseOpenError('auth', 0, null, '登录成功但未返回访问令牌，请重新扫码。');
  }
  const base: StoredAuth = {
    accessToken,
    refreshToken,
    expiresAt: Date.now() + (Number.isFinite(seconds) && seconds > 0 ? seconds : 604800) * 1000,
    nickname: '',
    userId: '',
    vipLevel: 0,
    updatedAt: Date.now(),
  };
  writeAuthFile(base);
  try {
    const profile = await fetchOfficialProfile();
    const vipDetail = Array.isArray(profile.vipDetail) ? profile.vipDetail : [];
    const hasVipType = vipDetail.some(
      (item) =>
        [6, 13, 15, 16, 17, 18].includes(Number(item?.type || 0)) && Number(item?.expireTime || 0) > Date.now(),
    );
    const vipLevel = Number(profile.redVipLevel || 0) || (hasVipType ? 1 : 0);
    const next: StoredAuth = {
      ...base,
      nickname: String(profile.nickname || ''),
      userId: String(profile.id || ''),
      vipLevel,
      updatedAt: Date.now(),
    };
    writeAuthFile(next);
    return { status, message, done: true, auth: next };
  } catch {
    return { status, message, done: true, auth: base };
  }
}

export async function refreshNeteaseProfile(): Promise<NeteaseAccountBrief> {
  try {
    const profile = await fetchOfficialProfile();
    const current = readAuthFile();
    if (current) {
      const vipDetail = Array.isArray(profile.vipDetail) ? profile.vipDetail : [];
      const hasVipType = vipDetail.some(
        (item) =>
          [6, 13, 15, 16, 17, 18].includes(Number(item?.type || 0)) && Number(item?.expireTime || 0) > Date.now(),
      );
      const next: StoredAuth = {
        ...current,
        nickname: String(profile.nickname || current.nickname || ''),
        userId: String(profile.id || current.userId || ''),
        vipLevel: Number(profile.redVipLevel || 0) || (hasVipType ? 1 : 0),
        updatedAt: Date.now(),
      };
      writeAuthFile(next);
    }
    return getNeteaseAccountBrief();
  } catch {
    return getNeteaseAccountBrief();
  }
}

export async function refreshNeteaseUserToken(): Promise<NeteaseAccountBrief> {
  const refreshed = await refreshUserAuth();
  if (!refreshed) {
    const current = readAuthFile();
    if (!current) throw new NeteaseOpenError('auth', 1406, null, '尚未登录网易云账号。');
    throw new NeteaseOpenError('auth', 1406, null, '刷新网易云登录状态失败，请重新运行 npm run netease -- login 扫码登录。');
  }
  return refreshNeteaseProfile();
}

export function logoutNeteaseAccount(): void {
  writeAuthFile(null);
  anonymousToken = null;
}

/** 仅用于测试/排查：清掉内存里的匿名令牌缓存。 */
export function resetNeteaseAnonymousToken(): void {
  anonymousToken = null;
}
