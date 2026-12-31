import { HttpError } from '../lib/errors.js';
import type { SongDef, SongLyricLine, SongPalette } from '../data/songCatalog.js';
import {
  NeteaseOpenError,
  fetchOfficialLyric,
  fetchOfficialPlayUrl,
  fetchOfficialSearch,
  getNeteaseAccountBrief,
  type NeteaseAccountBrief,
  type OfficialSongRecord,
} from './neteaseOpenService.js';

// 奶歌在线曲库：只使用网易云音乐开放平台官方接口（搜索 / 播放地址 / 歌词）。
// 音频链接有效期约 20–25 分钟，前端直连网易云 CDN，失败再走本站 /api/songs/stream 代理（Range 透传，不落盘）。

const AUDIO_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const SUMMARY_TTL_MS = 6 * 60 * 60 * 1000;
const SEARCH_TTL_MS = 3 * 60 * 1000;
const LYRIC_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_SUMMARIES = 1500;
const MAX_SEARCH_CACHE = 80;
const MAX_LYRIC_CACHE = 400;
const SEARCH_LIMIT = 30;

const PALETTES: SongPalette[] = [
  { bg: '#ffd9c0', accent: '#e07a4f', ink: '#5a2a18', soft: '#fff3ea' },
  { bg: '#ffe6a8', accent: '#f08a2c', ink: '#5b3410', soft: '#fff8e6' },
  { bg: '#c9c2ff', accent: '#5b5bd6', ink: '#211d52', soft: '#f1efff' },
  { bg: '#cde8da', accent: '#4f9d7a', ink: '#1f4134', soft: '#eef8f3' },
  { bg: '#ffe0e8', accent: '#ef8fa8', ink: '#5a2c43', soft: '#fff2f6' },
  { bg: '#c4d6e6', accent: '#527b9c', ink: '#1e3348', soft: '#eef4fa' },
];
const PICK_ICONS = ['music', 'mic', 'radio', 'planet', 'moon', 'cloud'];

export interface MusicSummary {
  id: string;
  source: 'netease';
  sourceId: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  coverUrl: string;
  playable: boolean;
  /** 平台标记为 VIP / 付费曲目（当前账号无会员权益时需要会员账号才能播） */
  vipOnly: boolean;
  palette: SongPalette;
  icon: string;
  tags: string[];
}

export interface ResolvedAudio {
  url: string;
  kind: 'direct';
  source: 'netease';
  songId: string;
}

export interface ProxyUpstream {
  url: string;
  headers: Record<string, string>;
  source: 'netease';
  songId: string;
}

const summaries = new Map<string, { item: MusicSummary; ts: number }>();
const searchCache = new Map<string, { ts: number; items: MusicSummary[] }>();
const lyricCache = new Map<string, { ts: number; lines: SongLyricLine[] }>();
const playUrlCache = new Map<string, { url: string; expiresAt: number; durationMs: number; trial: boolean }>();
const playUrlInFlight = new Map<string, Promise<{ url: string; expiresAt: number; durationMs: number; trial: boolean }>>();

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

function normalizeUrl(raw: unknown): string {
  const text = String(raw ?? '').trim();
  if (text.startsWith('https://')) return text;
  if (text.startsWith('http://')) return text.replace(/^http:\/\//, 'https://');
  return '';
}

export function isExternalSongId(songId: string): boolean {
  return /^ne_[0-9A-Za-z]{16,64}$/.test(songId);
}

function rememberSummary(item: MusicSummary): void {
  const now = Date.now();
  summaries.delete(item.id);
  summaries.set(item.id, { item, ts: now });
  if (summaries.size <= MAX_SUMMARIES) return;
  for (const [key, entry] of summaries) {
    if (summaries.size <= MAX_SUMMARIES) break;
    if (now - entry.ts > SUMMARY_TTL_MS || summaries.size > MAX_SUMMARIES) summaries.delete(key);
  }
}

export function getRememberedMusicSummary(songId: string): MusicSummary | null {
  if (!isExternalSongId(songId)) return null;
  const entry = summaries.get(songId);
  if (!entry) return null;
  if (Date.now() - entry.ts > SUMMARY_TTL_MS) {
    summaries.delete(songId);
    return null;
  }
  return entry.item;
}

function mapOfficialRecord(record: OfficialSongRecord): MusicSummary | null {
  const rawId = String(record.id || '').trim();
  if (!/^[0-9A-Za-z]{16,64}$/.test(rawId)) return null;
  const title = cleanText(record.name, 80);
  if (!title) return null;
  const artistList = Array.isArray(record.artists) && record.artists.length ? record.artists : record.fullArtists;
  const artist = (Array.isArray(artistList) ? artistList : [])
    .map((item) => cleanText(item?.name, 40))
    .filter(Boolean)
    .join(' / ')
    .slice(0, 80) || '未知歌手';
  const album = cleanText(record.album?.name, 80);
  const coverUrl = normalizeUrl(record.coverImgUrl);
  const durationMs = Math.round(Number(record.duration || 0));
  const id = `ne_${rawId}`;
  const hash = stableHash(id);
  const vipOnly = Boolean(record.vipFlag || record.vipPlayFlag || record.payPlayFlag);
  return {
    id,
    source: 'netease',
    sourceId: rawId,
    title,
    artist,
    album,
    durationMs: Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0,
    coverUrl,
    playable: record.playFlag !== false,
    vipOnly,
    palette: PALETTES[hash % PALETTES.length],
    icon: PICK_ICONS[(hash >>> 3) % PICK_ICONS.length],
    tags: ['网易云'],
  };
}

function toHttpError(error: unknown): HttpError {
  if (error instanceof HttpError) return error;
  if (error instanceof NeteaseOpenError) {
    if (error.kind === 'vip' || error.kind === 'copyright') return new HttpError(409, error.message);
    if (error.kind === 'config' || error.kind === 'sign' || error.kind === 'appid') return new HttpError(503, error.message);
    return new HttpError(502, error.message);
  }
  return new HttpError(502, '网易云曲库暂时不可用，请稍后再试。');
}

export function getMusicAccountBrief(): NeteaseAccountBrief {
  return getNeteaseAccountBrief();
}

/** 搜索网易云音乐官方曲库（单源直查，带 3 分钟结果缓存）。 */
export async function searchAllSongs(rawQuery: unknown): Promise<MusicSummary[]> {
  const query = String(rawQuery ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!query) throw new HttpError(400, '请输入歌名、歌手或专辑。');
  const cacheKey = query.toLowerCase();
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < SEARCH_TTL_MS) return cached.items;
  try {
    const { records } = await fetchOfficialSearch(query, SEARCH_LIMIT, 0);
    const items: MusicSummary[] = [];
    for (const record of records) {
      const item = mapOfficialRecord(record);
      if (!item) continue;
      rememberSummary(item);
      items.push(item);
    }
    searchCache.delete(cacheKey);
    searchCache.set(cacheKey, { ts: Date.now(), items });
    if (searchCache.size > MAX_SEARCH_CACHE) {
      for (const [key, entry] of searchCache) {
        if (searchCache.size <= MAX_SEARCH_CACHE) break;
        if (Date.now() - entry.ts > SEARCH_TTL_MS || searchCache.size > MAX_SEARCH_CACHE) searchCache.delete(key);
      }
    }
    return items;
  } catch (error) {
    throw toHttpError(error);
  }
}

// ---------- 歌词 ----------

const LRC_TAG_RE = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const META_LINE_RE = /^(作词|作曲|编曲|制作人?|录音|混音|母带|吉他|贝斯|鼓|和声|弦乐|统筹|企划|监制|出品|发行|词|曲|OP|SP|Produced|Written|Composer|Lyricist|Arranger|Mixing|Master)\s*[:：]/i;
const OFFSET_TAG_RE = /\[offset:\s*([+-]?\d+)\s*\]/i;

export function parseLrc(raw: string): SongLyricLine[] {
  const source = String(raw || '');
  let offsetMs = 0;
  const offsetMatch = source.match(OFFSET_TAG_RE);
  if (offsetMatch) {
    const value = Number(offsetMatch[1]);
    if (Number.isFinite(value)) offsetMs = value;
  }
  const lines: SongLyricLine[] = [];
  for (const rawLine of source.split(/\r?\n/)) {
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
      if (!Number.isFinite(ms)) continue;
      ms = Math.max(0, ms + offsetMs);
      if (ms < 4000 && META_LINE_RE.test(text) && text.length <= 40) continue;
      lines.push({ t: Math.round(ms), text: text.slice(0, 120) });
    }
  }
  lines.sort((a, b) => a.t - b.t);
  const result: SongLyricLine[] = [];
  for (const line of lines) {
    const prev = result[result.length - 1];
    if (prev && prev.t === line.t && prev.text === line.text) continue;
    result.push(line);
    if (result.length >= 400) break;
  }
  return result;
}

function mergeTranslationLines(lines: SongLyricLine[], transRaw: string): SongLyricLine[] {
  if (!lines.length || !String(transRaw || '').trim()) return lines;
  const trans = parseLrc(transRaw);
  if (!trans.length) return lines;
  let cursor = 0;
  for (const line of lines) {
    while (cursor < trans.length && trans[cursor].t < line.t - 150) cursor += 1;
    for (let i = cursor; i < trans.length && trans[i].t <= line.t + 150; i += 1) {
      if (Math.abs(trans[i].t - line.t) <= 150 && trans[i].text !== line.text) {
        line.tr = trans[i].text.slice(0, 120);
        break;
      }
    }
  }
  return lines;
}

export async function fetchMusicLyrics(summary: MusicSummary): Promise<SongLyricLine[]> {
  const cached = lyricCache.get(summary.id);
  if (cached && Date.now() - cached.ts < LYRIC_TTL_MS) return cached.lines;
  let lines: SongLyricLine[] = [];
  try {
    const data = await fetchOfficialLyric(summary.sourceId);
    lines = mergeTranslationLines(parseLrc(data.lyric), data.transLyric);
  } catch {
    lines = [];
  }
  lyricCache.delete(summary.id);
  lyricCache.set(summary.id, { ts: Date.now(), lines });
  if (lyricCache.size > MAX_LYRIC_CACHE) {
    for (const [key, entry] of lyricCache) {
      if (lyricCache.size <= MAX_LYRIC_CACHE) break;
      if (Date.now() - entry.ts > LYRIC_TTL_MS || lyricCache.size > MAX_LYRIC_CACHE) lyricCache.delete(key);
    }
  }
  return lines;
}

export function buildMusicTrack(summary: MusicSummary, lyrics: SongLyricLine[]): SongDef {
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

// ---------- 播放地址 ----------

interface PlayEntry {
  url: string;
  expiresAt: number;
  durationMs: number;
  trial: boolean;
}

async function getOfficialPlay(songId: string, force = false): Promise<PlayEntry> {
  const summary = getRememberedMusicSummary(songId);
  if (!summary) throw new HttpError(409, '歌曲信息已过期，请重新搜索这首歌。');
  const now = Date.now();
  const cached = playUrlCache.get(songId);
  if (!force && cached && cached.expiresAt - 60_000 > now) return cached;
  if (!force) {
    const pending = playUrlInFlight.get(songId);
    if (pending) return pending;
  }
  const task = (async (): Promise<PlayEntry> => {
    const result = await fetchOfficialPlayUrl(summary.sourceId, 128);
    const durationMs = result.durationMs || summary.durationMs || 0;
    const trialSpan = result.trial ? Math.max(0, result.trial.end - result.trial.start) : 0;
    const trial = Boolean(result.trial && durationMs > 60_000 && trialSpan < (durationMs / 1000) * 0.8);
    if (trial) {
      throw new NeteaseOpenError('vip', 200, 'trial', '这首歌当前账号只有试听片段，换一首完整版试试。');
    }
    const entry: PlayEntry = { url: result.url, expiresAt: Math.min(result.expiresAt, now + 24 * 60 * 1000), durationMs, trial };
    playUrlCache.delete(songId);
    playUrlCache.set(songId, entry);
    if (playUrlCache.size > 1000) {
      for (const [key, value] of playUrlCache) {
        if (playUrlCache.size <= 1000) break;
        if (value.expiresAt <= Date.now() || playUrlCache.size > 1000) playUrlCache.delete(key);
      }
    }
    return entry;
  })();
  playUrlInFlight.set(songId, task);
  try {
    return await task;
  } catch (error) {
    if (error instanceof NeteaseOpenError) throw toHttpError(error);
    if (error instanceof HttpError) throw error;
    throw toHttpError(error);
  } finally {
    if (playUrlInFlight.get(songId) === task) playUrlInFlight.delete(songId);
  }
}

/** 点歌时校验：向官方接口确认能拿到完整播放地址（同时把地址缓存下来，切歌时秒开）。 */
export async function ensureMusicPlayable(songId: string): Promise<{ ok: boolean; message: string }> {
  try {
    await getOfficialPlay(songId, false);
    return { ok: true, message: '' };
  } catch (error) {
    return { ok: false, message: error instanceof HttpError ? error.message : '这首歌暂时无法播放，换一首试试。' };
  }
}

/** 返回浏览器可直连的网易云 CDN 播放地址（https 化）。 */
export async function resolveMusicAudio(songId: string, opts: { force?: boolean } = {}): Promise<ResolvedAudio> {
  const entry = await getOfficialPlay(songId, Boolean(opts.force));
  return { url: entry.url, kind: 'direct', source: 'netease', songId };
}

/** 服务端代理上游地址：每次按需向官方接口取最新地址（force 时强制刷新，处理过期链接）。 */
export async function resolveProxyUpstream(songId: string, force = false): Promise<ProxyUpstream | null> {
  try {
    const entry = await getOfficialPlay(songId, force);
    return {
      url: entry.url,
      headers: { 'User-Agent': AUDIO_UA, Referer: 'https://music.163.com/' },
      source: 'netease',
      songId,
    };
  } catch {
    return null;
  }
}

export function musicSummaryCount(): number {
  return summaries.size;
}
