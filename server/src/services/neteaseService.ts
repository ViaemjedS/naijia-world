import { HttpError } from '../lib/errors.js';
import type { SongDef, SongLyricLine, SongPalette } from '../data/songCatalog.js';

// 说明：网易云音乐没有公开官方开放平台接口，这里使用其网页端公开的搜索/歌词/外链接口，
// 仅做曲目检索与试听转发；音频不落盘，服务端只做 Range 透传并在失败时重新解析链接。

export const NET_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
export const NET_HEADERS: Record<string, string> = {
  'User-Agent': NET_UA,
  Referer: 'https://music.163.com/',
};

const SUMMARY_TTL_MS = 30 * 60 * 1000;
const SEARCH_TTL_MS = 5 * 60 * 1000;
const STREAM_URL_TTL_MS = 8 * 60 * 1000;
const SEARCH_LIMIT = 16;
const MAX_SUMMARIES = 800;
const MAX_SEARCH_CACHE = 120;

const PALETTES: SongPalette[] = [
  { bg: '#ffd9c0', accent: '#e07a4f', ink: '#5a2a18', soft: '#fff3ea' },
  { bg: '#ffe6a8', accent: '#f08a2c', ink: '#5b3410', soft: '#fff8e6' },
  { bg: '#c9c2ff', accent: '#5b5bd6', ink: '#211d52', soft: '#f1efff' },
  { bg: '#cde8da', accent: '#4f9d7a', ink: '#1f4134', soft: '#eef8f3' },
  { bg: '#ffe0e8', accent: '#ef8fa8', ink: '#5a2c43', soft: '#fff2f6' },
  { bg: '#c4d6e6', accent: '#527b9c', ink: '#1e3348', soft: '#eef4fa' },
];
const PICK_ICONS = ['music', 'mic', 'radio', 'planet', 'moon', 'cloud'];

export interface NeteaseSummary {
  id: string;
  neteaseId: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  coverUrl: string;
  playable: boolean;
  palette: SongPalette;
  icon: string;
  tags: string[];
}

const summaries = new Map<string, { item: NeteaseSummary; ts: number }>();
const searchCache = new Map<string, { ts: number; results: NeteaseSummary[] }>();
const streamUrlCache = new Map<string, { url: string; expiresAt: number }>();

function stableHash(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

function cleanText(value: unknown, max: number): string {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

async function neteaseJson(url: string, timeoutMs = 7000): Promise<unknown> {
  const response = await fetch(url, {
    headers: { ...NET_HEADERS, Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`netease http ${response.status}`);
  return response.json();
}

function rememberSummary(item: NeteaseSummary): void {
  const now = Date.now();
  summaries.delete(item.id);
  summaries.set(item.id, { item, ts: now });
  if (summaries.size > MAX_SUMMARIES) {
    for (const [key, entry] of summaries) {
      if (summaries.size <= MAX_SUMMARIES) break;
      if (now - entry.ts > SUMMARY_TTL_MS || summaries.size > MAX_SUMMARIES) summaries.delete(key);
    }
  }
}

export function getRememberedSummary(songId: string): NeteaseSummary | null {
  if (!songId.startsWith('ne_')) return null;
  const entry = summaries.get(songId);
  if (!entry) return null;
  if (Date.now() - entry.ts > SUMMARY_TTL_MS) {
    summaries.delete(songId);
    return null;
  }
  return entry.item;
}

export function isNeteaseSongId(songId: string): boolean {
  return /^ne_\d{4,20}$/.test(songId);
}

export function neteaseIdOf(songId: string): string {
  return songId.replace(/^ne_/, '');
}

function mapRawSong(raw: Record<string, unknown>): NeteaseSummary | null {
  const rawId = String(raw.id ?? '');
  if (!/^\d+$/.test(rawId)) return null;
  const title = cleanText(raw.name, 80);
  if (!title) return null;
  const artistsRaw = Array.isArray(raw.ar) ? raw.ar : Array.isArray(raw.artists) ? raw.artists : [];
  const artist = artistsRaw
    .map((a) => cleanText((a as { name?: unknown })?.name, 40))
    .filter(Boolean)
    .join(' / ')
    .slice(0, 80) || '未知歌手';
  const albumObj = (raw.al || raw.album || {}) as { name?: unknown; picUrl?: unknown };
  const album = cleanText(albumObj?.name, 80);
  const rawPic = String(albumObj?.picUrl || '').trim();
  const coverUrl = rawPic.startsWith('http://')
    ? rawPic.replace(/^http:\/\//, 'https://')
    : rawPic.startsWith('https://') ? rawPic : '';
  const durationMs = Math.round(Number(raw.dt ?? raw.duration ?? 0));
  if (!Number.isFinite(durationMs) || durationMs < 5000 || durationMs > 35 * 60 * 1000) return null;
  const privilege = (raw.privilege || {}) as { fee?: unknown; st?: unknown };
  const fee = Number(raw.fee ?? privilege.fee ?? 0);
  const st = Number(privilege.st ?? 0);
  const playable = fee !== 1 && fee !== 4 && st >= 0;
  const id = `ne_${rawId}`;
  const hash = stableHash(id);
  return {
    id,
    neteaseId: rawId,
    title,
    artist,
    album,
    durationMs,
    coverUrl,
    playable,
    palette: PALETTES[hash % PALETTES.length],
    icon: PICK_ICONS[(hash >>> 3) % PICK_ICONS.length],
    tags: ['网易云'],
  };
}

/** 搜索网易云曲目：服务端做短缓存与并发去重，减少等待与上游压力。 */
export async function searchNeteaseSongs(rawQuery: unknown): Promise<NeteaseSummary[]> {
  const query = String(rawQuery ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!query) throw new HttpError(400, '请输入歌名、歌手或专辑。');
  const key = query.toLowerCase();
  const cached = searchCache.get(key);
  if (cached && Date.now() - cached.ts < SEARCH_TTL_MS) return cached.results;
  let data: unknown;
  try {
    data = await neteaseJson(
      `https://music.163.com/api/cloudsearch/pc?s=${encodeURIComponent(query)}&type=1&offset=0&limit=${SEARCH_LIMIT}`,
      7500,
    );
  } catch {
    throw new HttpError(502, '网易云搜索暂时不可用，请稍后再试，或先听奶歌精选。');
  }
  const payload = data as { result?: { songs?: unknown[] }; code?: number };
  const rawSongs = Array.isArray(payload?.result?.songs) ? payload.result.songs : [];
  const results: NeteaseSummary[] = [];
  for (const raw of rawSongs) {
    if (!raw || typeof raw !== 'object') continue;
    const item = mapRawSong(raw as Record<string, unknown>);
    if (!item) continue;
    rememberSummary(item);
    results.push(item);
  }
  searchCache.set(key, { ts: Date.now(), results });
  if (searchCache.size > MAX_SEARCH_CACHE) {
    for (const [cacheKey, entry] of searchCache) {
      if (searchCache.size <= MAX_SEARCH_CACHE) break;
      if (Date.now() - entry.ts > SEARCH_TTL_MS || searchCache.size > MAX_SEARCH_CACHE) searchCache.delete(cacheKey);
    }
  }
  return results;
}

const LRC_TAG_RE = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const META_LINE_RE = /^(作词|作曲|编曲|制作人?|录音|混音|母带|吉他|贝斯|鼓|和声|弦乐|统筹|企划|监制|出品|发行|词|曲|OP|SP)\s*[:：]/i;

export function parseNeteaseLrc(raw: string): SongLyricLine[] {
  const lines: SongLyricLine[] = [];
  for (const rawLine of String(raw || '').split(/\r?\n/)) {
    const text = rawLine.replace(/\[[^\]]*\]/g, '').trim();
    if (!text) continue;
    const tags = [...rawLine.matchAll(LRC_TAG_RE)];
    if (!tags.length) continue;
    for (const match of tags) {
      const minutes = Number(match[1]);
      const seconds = Number(match[2]);
      let ms = minutes * 60000 + seconds * 1000;
      if (match[3]) {
        const frac = match[3];
        ms += frac.length === 3 ? Number(frac) : frac.length === 2 ? Number(frac) * 10 : Number(frac) * 100;
      }
      if (!Number.isFinite(ms) || ms < 0) continue;
      if (ms < 4000 && META_LINE_RE.test(text) && text.length <= 40) continue;
      lines.push({ t: ms, text: text.slice(0, 120) });
    }
  }
  lines.sort((a, b) => a.t - b.t);
  // 同一时间点重复行去重（有些歌词同时带原文与翻译标签）
  const result: SongLyricLine[] = [];
  for (const line of lines) {
    const prev = result[result.length - 1];
    if (prev && prev.t === line.t && prev.text === line.text) continue;
    result.push(line);
    if (result.length >= 400) break;
  }
  return result;
}

export async function fetchNeteaseLyrics(neteaseId: string): Promise<SongLyricLine[]> {
  try {
    const data = await neteaseJson(
      `https://music.163.com/api/song/lyric?id=${encodeURIComponent(neteaseId)}&lv=1&kv=1&tv=-1`,
      5500,
    );
    const lrc = (data as { lrc?: { lyric?: unknown } })?.lrc?.lyric;
    if (typeof lrc !== 'string' || !lrc.trim()) return [];
    return parseNeteaseLrc(lrc);
  } catch {
    return [];
  }
}

/** 解析网易云外链地址（https 化），带短缓存；播放中如过期由调用方强制刷新。 */
export async function resolveNeteaseStreamUrl(neteaseId: string, force = false): Promise<string> {
  const cached = streamUrlCache.get(neteaseId);
  if (!force && cached && cached.expiresAt > Date.now()) return cached.url;
  const response = await fetch(`https://music.163.com/song/media/outer/url?id=${encodeURIComponent(neteaseId)}.mp3`, {
    headers: NET_HEADERS,
    redirect: 'manual',
    signal: AbortSignal.timeout(6000),
  });
  const location = response.headers.get('location') || '';
  if (response.status < 300 || response.status >= 400 || !location || location.includes('/404')) {
    streamUrlCache.delete(neteaseId);
    throw new Error('netease audio unavailable');
  }
  const url = location.replace(/^http:\/\//, 'https://');
  if (!/^https:\/\//.test(url)) throw new Error('netease audio unavailable');
  streamUrlCache.set(neteaseId, { url, expiresAt: Date.now() + STREAM_URL_TTL_MS });
  return url;
}

export function buildNeteaseTrack(summary: NeteaseSummary, lyrics: SongLyricLine[]): SongDef {
  return {
    id: summary.id,
    source: 'netease',
    title: summary.title,
    artist: summary.artist,
    album: summary.album,
    tags: summary.tags,
    icon: summary.icon,
    palette: summary.palette,
    bpm: 0,
    durationMs: summary.durationMs,
    audioUrl: `/api/songs/stream/${summary.id}`,
    coverUrl: summary.coverUrl,
    lyrics,
  };
}
