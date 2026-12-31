import type { SongDef, SongLyricLine, SongPalette } from '../data/songCatalog.js';
import { HttpError } from '../lib/errors.js';
import {
  NET_HEADERS,
  NET_UA,
  fetchNeteaseLyrics,
  parseNeteaseLrc,
  resolveNeteaseStreamUrl,
  searchNeteaseSongs,
} from './neteaseService.js';

// 说明：网易云、QQ 音乐、酷狗、酷我均没有面向第三方的公开开放接口，这里统一使用各自网页端/移动端公开接口，
// 仅做曲目检索、歌词读取与试听地址解析；音频不落盘，浏览器优先直连各平台 CDN，失败时由服务端代理兜底。

export type ExternalSource = 'netease' | 'qq' | 'kugou' | 'kuwo';

export interface MusicSummary {
  id: string;
  source: ExternalSource;
  sourceId: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  coverUrl: string;
  playable: boolean;
  palette: SongPalette;
  icon: string;
  tags: string[];
  /** 同名同歌手的备选音源（搜索去重时合并，主音源失败时自动回退） */
  altIds?: string[];
  /** 是否已经做过跨源动态补搜 */
  dynamicLoaded?: boolean;
}

export interface ResolvedAudio {
  url: string;
  kind: 'browser' | 'direct';
  source: ExternalSource;
  songId: string;
  expiresAt: number;
}

export interface ProxyUpstream {
  url: string;
  headers: Record<string, string>;
  source: ExternalSource;
  songId: string;
}

const ID_PREFIX: Record<ExternalSource, string> = {
  netease: 'ne_',
  qq: 'qq_',
  kugou: 'kg_',
  kuwo: 'kw_',
};

const PROVIDERS: Record<ExternalSource, { label: string; priority: number; referer: string }> = {
  netease: { label: '网易云', priority: 0, referer: 'https://music.163.com/' },
  qq: { label: 'QQ音乐', priority: 1, referer: 'https://y.qq.com/' },
  kugou: { label: '酷狗', priority: 2, referer: 'https://www.kugou.com/' },
  kuwo: { label: '酷我', priority: 3, referer: 'https://www.kuwo.cn/' },
};

const SUMMARY_TTL_MS = 6 * 60 * 60 * 1000;
const SEARCH_TTL_MS = 5 * 60 * 1000;
const STREAM_TTL_MS = 5 * 60 * 1000;
const MAX_SUMMARIES = 2500;
const MAX_SEARCH_CACHE = 200;
const MAX_STREAM_CACHE = 1200;
const PER_PROVIDER_LIMIT = 8;
// QQ 音乐一次多取一些：同一首歌常有 VIP 版与免费完整版并存，取 20 条才能直接在列表里找到可播原唱
const QQ_SEARCH_LIMIT = 20;
const MAX_RESULTS = 30;

const PALETTES: SongPalette[] = [
  { bg: '#ffd9c0', accent: '#e07a4f', ink: '#5a2a18', soft: '#fff3ea' },
  { bg: '#ffe6a8', accent: '#f08a2c', ink: '#5b3410', soft: '#fff8e6' },
  { bg: '#c9c2ff', accent: '#5b5bd6', ink: '#211d52', soft: '#f1efff' },
  { bg: '#cde8da', accent: '#4f9d7a', ink: '#1f4134', soft: '#eef8f3' },
  { bg: '#ffe0e8', accent: '#ef8fa8', ink: '#5a2c43', soft: '#fff2f6' },
  { bg: '#c4d6e6', accent: '#527b9c', ink: '#1e3348', soft: '#eef4fa' },
];
const PICK_ICONS = ['music', 'mic', 'radio', 'planet', 'moon', 'cloud'];

const summaries = new Map<string, { item: MusicSummary; ts: number }>();
const searchCache = new Map<string, { ts: number; items: MusicSummary[]; all: MusicSummary[] }>();
const providerCache = new Map<string, { ts: number; items: MusicSummary[] }>();
const streamCache = new Map<string, { url: string; expiresAt: number; source: ExternalSource }>();
const dynamicInFlight = new Map<string, Promise<void>>();
const PROVIDER_CACHE_TTL_MS = 3 * 60 * 1000;
const MAX_PROVIDER_CACHE = 300;

// ---------- 通用工具 ----------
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
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function normalizeText(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[（）()[\]【】《》·'"`~!@#$%^&*+=|\\/:;,.?！？，。、\-_—]/g, '');
}

function firstArtistName(artist: string): string {
  return String(artist || '').split(/\s*[/,，&、]\s*/)[0] || '';
}

function primaryArtistKey(artist: string): string {
  return normalizeText(firstArtistName(artist));
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(fallback);
    }, ms);
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}

async function fetchJson<T = any>(
  url: string,
  opts: { headers?: Record<string, string>; referer?: string; timeoutMs?: number } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    'User-Agent': NET_UA,
    Accept: 'application/json, text/plain, */*',
    ...(opts.referer ? { Referer: opts.referer } : {}),
    ...(opts.headers || {}),
  };
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(opts.timeoutMs ?? 5000) });
  if (!response.ok) {
    try {
      await response.body?.cancel();
    } catch {
      /* ignore */
    }
    throw new Error(`http ${response.status}`);
  }
  const text = await response.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error('invalid json');
  }
}

async function fetchText(
  url: string,
  opts: { headers?: Record<string, string>; referer?: string; timeoutMs?: number } = {},
): Promise<string> {
  const headers: Record<string, string> = {
    'User-Agent': NET_UA,
    ...(opts.referer ? { Referer: opts.referer } : {}),
    ...(opts.headers || {}),
  };
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(opts.timeoutMs ?? 5000) });
  if (!response.ok) throw new Error(`http ${response.status}`);
  return response.text();
}

// ---------- 曲目摘要 ----------
function buildSummary(
  source: ExternalSource,
  sourceId: string,
  input: { title: string; artist: string; album?: string; durationMs: number; coverUrl?: string; playable: boolean },
): MusicSummary | null {
  const title = cleanText(input.title, 80);
  if (!title) return null;
  const durationMs = Math.round(Number(input.durationMs) || 0);
  if (!Number.isFinite(durationMs) || durationMs < 5000 || durationMs > 35 * 60 * 1000) return null;
  const rawCover = String(input.coverUrl || '').trim();
  const coverUrl = rawCover.startsWith('http://') ? rawCover.replace(/^http:\/\//, 'https://') : /^https:\/\//.test(rawCover) ? rawCover : '';
  const id = `${ID_PREFIX[source]}${sourceId}`;
  const hash = stableHash(id);
  return {
    id,
    source,
    sourceId,
    title,
    artist: cleanText(input.artist, 80) || '未知歌手',
    album: cleanText(input.album || '', 80),
    durationMs,
    coverUrl,
    playable: Boolean(input.playable),
    palette: PALETTES[hash % PALETTES.length],
    icon: PICK_ICONS[(hash >>> 3) % PICK_ICONS.length],
    tags: [PROVIDERS[source].label],
  };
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

export function isExternalSongId(songId: string): boolean {
  return /^(?:ne_\d{4,20}|qq_[0-9A-Za-z]{8,24}|kg_[0-9A-Fa-f]{32}|kw_\d{3,20})$/.test(songId);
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

// ---------- 各平台搜索 ----------
async function searchNeteaseProvider(query: string): Promise<MusicSummary[]> {
  const list = await searchNeteaseSongs(query);
  const out: MusicSummary[] = [];
  for (const n of list) {
    const item = buildSummary('netease', n.neteaseId, {
      title: n.title,
      artist: n.artist,
      album: n.album,
      durationMs: n.durationMs,
      coverUrl: n.coverUrl,
      playable: n.playable,
    });
    if (item) out.push(item);
  }
  return out;
}

/** QQ 搜索兜底：smartbox 联想接口（字段较少、不含付费标记，但不能播放的由浏览器端 vkey 再判定）。 */
async function searchQqSmartbox(query: string): Promise<MusicSummary[]> {
  const json = await fetchJson<any>(
    `https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg?key=${encodeURIComponent(query)}&format=json&inCharset=utf8&outCharset=utf-8&notice=0&platform=yqq.json&needNewCode=0`,
    { referer: PROVIDERS.qq.referer, timeoutMs: 2800 },
  );
  const rawList: any[] = Array.isArray(json?.data?.song?.itemlist) ? json.data.song.itemlist : [];
  const out: MusicSummary[] = [];
  for (const raw of rawList.slice(0, PER_PROVIDER_LIMIT)) {
    if (!raw || typeof raw !== 'object') continue;
    const mid = String(raw.mid || '');
    if (!/^[0-9A-Za-z]{8,24}$/.test(mid)) continue;
    const item = buildSummary('qq', mid, {
      title: cleanText(raw.name, 80),
      artist: cleanText(raw.singer, 80) || '未知歌手',
      album: '',
      durationMs: 240000,
      coverUrl: '',
      // smartbox 不返回付费信息：统一标不可点播占位，浏览器端 QQ 搜索回传的条目会覆盖它
      playable: false,
    });
    if (item) out.push(item);
  }
  return out;
}

async function searchQqProvider(query: string): Promise<MusicSummary[]> {
  try {
    const data = {
      comm: { ct: 11, cv: 1003006, v: 1003006, os: 'android', uin: 0 },
      req: {
        module: 'music.search.SearchCgiService',
        method: 'DoSearchForQQMusicMobile',
        param: { search_type: 0, query, num_per_page: QQ_SEARCH_LIMIT, page_num: 1, grp: 1 },
      },
    };
    const json = await fetchJson<any>(
      `https://u.y.qq.com/cgi-bin/musicu.fcg?format=json&data=${encodeURIComponent(JSON.stringify(data))}`,
      { referer: PROVIDERS.qq.referer, timeoutMs: 2800 },
    );
    const rawMap = json?.req?.data?.body?.item_song;
    const rawList: any[] = Array.isArray(rawMap) ? rawMap : rawMap && typeof rawMap === 'object' ? Object.values(rawMap) : [];
    if (Number(json?.req?.code ?? 0) === 0 && rawList.length) {
      const out: MusicSummary[] = [];
      for (const raw of rawList) {
        if (!raw || typeof raw !== 'object') continue;
        const mid = String(raw.mid || '');
        if (!/^[0-9A-Za-z]{8,24}$/.test(mid)) continue;
        const singers = Array.isArray(raw.singer) ? raw.singer : [];
        const artist = singers
          .map((s: any) => cleanText(s?.name, 40))
          .filter(Boolean)
          .join(' / ')
          .slice(0, 80);
        const albumObj = (raw.album || {}) as { name?: unknown; mid?: unknown };
        const albumMid = /^[0-9A-Za-z]+$/.test(String(albumObj.mid || '')) ? String(albumObj.mid) : '';
        const coverUrl = albumMid ? `https://y.gtimg.cn/music/photo_new/T002R300x300M000${albumMid}.jpg` : '';
        const play = raw.pay || {};
        const item = buildSummary('qq', mid, {
          title: cleanText(raw.name || raw.title, 80),
          artist: artist || '未知歌手',
          album: cleanText(albumObj.name, 80),
          durationMs: Number(raw.interval || 0) * 1000,
          coverUrl,
          playable: Number(play.pay_play ?? 0) === 0,
        });
        if (item) out.push(item);
      }
      if (out.length) return out;
    }
  } catch {
    /* 主接口在部分机房 IP / 高频请求下会返回 2001，走 smartbox 兜底 */
  }
  return searchQqSmartbox(query);
}

/** 酷狗搜索兜底：mobiles 接口（song_search_v2 偶尔返回空列表）。 */
async function searchKugouMobiles(query: string): Promise<MusicSummary[]> {
  const json = await fetchJson<any>(
    `https://mobiles.kugou.com/api/v3/search/song?format=json&keyword=${encodeURIComponent(query)}&page=1&pagesize=${PER_PROVIDER_LIMIT}&showtype=1`,
    { referer: PROVIDERS.kugou.referer, timeoutMs: 2800 },
  );
  const rawList: any[] = Array.isArray(json?.data?.info) ? json.data.info : [];
  const out: MusicSummary[] = [];
  for (const raw of rawList) {
    if (!raw || typeof raw !== 'object') continue;
    const hash = String(raw.hash || raw.FileHash || '').trim();
    if (!/^[0-9A-Fa-f]{32}$/.test(hash)) continue;
    const item = buildSummary('kugou', hash.toUpperCase(), {
      title: cleanText(raw.songname || raw.filename || raw.songname_original, 80),
      artist: cleanText(raw.singername, 80) || '未知歌手',
      album: cleanText(raw.album_name, 80),
      durationMs: Number(raw.duration || 0) * 1000,
      coverUrl: '',
      playable: Number(raw.pay_type ?? 0) === 0,
    });
    if (item) out.push(item);
  }
  return out;
}

async function searchKugouProvider(query: string): Promise<MusicSummary[]> {
  try {
    const json = await fetchJson<any>(
      `https://songsearch.kugou.com/song_search_v2?keyword=${encodeURIComponent(query)}&page=1&pagesize=${PER_PROVIDER_LIMIT}&platform=WebFilter&userid=-1&clientver=2000&iscorrection=1&privilege_filter=0`,
      { referer: PROVIDERS.kugou.referer, timeoutMs: 2300 },
    );
    const rawList: any[] = Array.isArray(json?.data?.lists) ? json.data.lists : [];
    if (rawList.length) {
      const out: MusicSummary[] = [];
      for (const raw of rawList) {
        if (!raw || typeof raw !== 'object') continue;
        const hash = String(raw.FileHash || '').trim();
        if (!/^[0-9A-Fa-f]{32}$/.test(hash)) continue;
        const item = buildSummary('kugou', hash.toUpperCase(), {
          title: cleanText(raw.SongName || raw.OriSongName || raw.FileName, 80),
          artist: cleanText(raw.SingerName, 80) || '未知歌手',
          album: cleanText(raw.AlbumName, 80),
          durationMs: Number(raw.Duration || 0) * 1000,
          coverUrl: '',
          playable: Number(raw.PayType ?? 0) === 0,
        });
        if (item) out.push(item);
      }
      if (out.length) return out;
    }
  } catch {
    /* 走 mobiles 兜底 */
  }
  return searchKugouMobiles(query);
}

async function searchKuwoProvider(query: string): Promise<MusicSummary[]> {
  const json = await fetchJson<any>(
    `https://search.kuwo.cn/r.s?client=kt&all=${encodeURIComponent(query)}&pn=0&rn=${PER_PROVIDER_LIMIT}&uid=0&ver=kwplayer_ar_9.3.2.1&vipver=1&show_copyright_off=1&newver=1&ft=music&cluster=0&strategy=2012&encoding=utf8&rformat=json&vermerge=1&mobi=1`,
    { referer: PROVIDERS.kuwo.referer, timeoutMs: 2600 },
  );
  const rawList: any[] = Array.isArray(json?.abslist) ? json.abslist : [];
  const out: MusicSummary[] = [];
  for (const raw of rawList) {
    if (!raw || typeof raw !== 'object') continue;
    const rid = String(raw.MUSICRID || raw.DC_TARGETID || '').replace(/^MUSIC_/i, '');
    if (!/^\d{3,20}$/.test(rid)) continue;
    const pay = raw.payInfo || {};
    const paytype = Number(pay.paytype ?? 0);
    const item = buildSummary('kuwo', rid, {
      title: cleanText(raw.SONGNAME || raw.NAME, 80),
      artist: cleanText(raw.ARTIST, 80) || '未知歌手',
      album: cleanText(raw.ALBUM, 80),
      durationMs: Number(raw.DURATION || 0) * 1000,
      coverUrl: '',
      // 酷我 paytype：0 免费、2 普通（anti.s 实测可出整曲）、3 VIP（只给试听片段）
      playable: paytype === 0 || paytype === 2,
    });
    if (item) out.push(item);
  }
  return out;
}

async function safeProvider(
  fn: () => Promise<MusicSummary[]>,
  timeoutMs: number,
): Promise<{ items: MusicSummary[]; ok: boolean }> {
  try {
    const items = await new Promise<MusicSummary[] | null>((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        resolve(null);
      }, timeoutMs);
      fn().then(
        (value) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(value);
        },
        () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(null);
        },
      );
    });
    if (!items) return { items: [], ok: false };
    return { items, ok: true };
  } catch {
    return { items: [], ok: false };
  }
}

function relevanceScore(item: MusicSummary, query: string): number {
  const qNorm = normalizeText(query);
  const title = normalizeText(item.title);
  const artist = normalizeText(item.artist);
  let score: number;
  if (title === qNorm) score = 0;
  else if (title.startsWith(qNorm)) score = 1;
  else if (title.includes(qNorm)) score = 2;
  else if (artist.includes(qNorm)) score = 3;
  else score = 6;
  const tokens = query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => normalizeText(t))
    .filter(Boolean);
  if (tokens.length && !tokens.every((tok) => `${title}${artist}`.includes(tok))) score += 3;
  // 同名结果里优先展示能直接播放的版本，避免满屏 VIP 把可播原唱压到后面
  if (!item.playable) score += 0.8;
  return score + PROVIDERS[item.source].priority * 0.05;
}

interface AggregatedSearch {
  items: MusicSummary[];
  all: MusicSummary[];
}

function withProviderCache(source: ExternalSource, query: string, run: () => Promise<MusicSummary[]>): Promise<MusicSummary[]> {
  const key = `${source}:${query.toLowerCase()}`;
  const cached = providerCache.get(key);
  if (cached && Date.now() - cached.ts < PROVIDER_CACHE_TTL_MS) return Promise.resolve(cached.items);
  return run().then((items) => {
    if (items.length) {
      providerCache.delete(key);
      providerCache.set(key, { ts: Date.now(), items });
      if (providerCache.size > MAX_PROVIDER_CACHE) {
        for (const [cacheKey, entry] of providerCache) {
          if (providerCache.size <= MAX_PROVIDER_CACHE) break;
          if (Date.now() - entry.ts > PROVIDER_CACHE_TTL_MS || providerCache.size > MAX_PROVIDER_CACHE) providerCache.delete(cacheKey);
        }
      }
    }
    return items;
  });
}

async function aggregateSearchInternal(query: string, useCache: boolean): Promise<AggregatedSearch> {
  const key = query.toLowerCase();
  const now = Date.now();
  if (useCache) {
    const cached = searchCache.get(key);
    if (cached && now - cached.ts < SEARCH_TTL_MS) return { items: cached.items, all: cached.all };
  }
  const providers: { source: ExternalSource; run: () => Promise<MusicSummary[]> }[] = [
    { source: 'netease', run: () => searchNeteaseProvider(query) },
    { source: 'qq', run: () => searchQqProvider(query) },
    { source: 'kugou', run: () => searchKugouProvider(query) },
    { source: 'kuwo', run: () => searchKuwoProvider(query) },
  ];
  // 单个平台超时 2.8s：任何一个源卡住都不能拖慢整次搜索（国内机房实测各源 0.3–1.5s）
  const settled = await Promise.all(
    providers.map((p) => safeProvider(() => withProviderCache(p.source, query, p.run), 2800)),
  );
  const okCount = settled.filter((s) => s.ok).length;
  if (!okCount) throw new HttpError(502, '搜索服务暂时不可用，请稍后再试，或先听奶歌精选。');

  const all: MusicSummary[] = [];
  for (const result of settled) {
    for (const item of result.items) {
      rememberSummary(item);
      all.push(item);
    }
  }

  // 同名同歌手去重合并：优先可播放的，其次按平台优先级（网易云 → QQ → 酷狗 → 酷我）；
  // 时长差超过 15 秒的（如完整版与铃声/试听剪辑）视为不同版本，不合并，避免把剪辑版当成原曲。
  const clusters = new Map<string, MusicSummary[][]>();
  for (const item of all) {
    const gk = `${normalizeText(item.title)}::${primaryArtistKey(item.artist)}`;
    const list = clusters.get(gk);
    const bucket = list || [];
    let target = bucket.find((group) => group.some((g) => Math.abs(g.durationMs - item.durationMs) <= 15000));
    if (!target) {
      target = [];
      bucket.push(target);
    }
    target.push(item);
    if (!list) clusters.set(gk, bucket);
  }
  const chosen: MusicSummary[] = [];
  for (const bucket of clusters.values()) {
    for (const group of bucket) {
      const sorted = [...group].sort((a, b) => {
        if (a.playable !== b.playable) return a.playable ? -1 : 1;
        return PROVIDERS[a.source].priority - PROVIDERS[b.source].priority;
      });
      const best = sorted[0];
      best.altIds = sorted.slice(1).map((s) => s.id);
      rememberSummary(best);
      chosen.push(best);
    }
  }
  chosen.sort((a, b) => relevanceScore(a, query) - relevanceScore(b, query));

  const items = chosen.slice(0, MAX_RESULTS);
  searchCache.set(key, { ts: Date.now(), items, all });
  if (searchCache.size > MAX_SEARCH_CACHE) {
    for (const [cacheKey, entry] of searchCache) {
      if (searchCache.size <= MAX_SEARCH_CACHE) break;
      if (Date.now() - entry.ts > SEARCH_TTL_MS || searchCache.size > MAX_SEARCH_CACHE) searchCache.delete(cacheKey);
    }
  }
  return { items, all };
}

function toSearchResult(item: MusicSummary) {
  return {
    id: item.id,
    source: item.source,
    sourceId: item.sourceId,
    title: item.title,
    artist: item.artist,
    album: item.album,
    durationMs: item.durationMs,
    coverUrl: item.coverUrl,
    playable: item.playable,
    palette: item.palette,
    icon: item.icon,
    tags: item.tags,
  };
}

/** 聚合全网曲库搜索（网易云 / QQ 音乐 / 酷狗 / 酷我），返回去重合并后的结果。 */
export async function searchAllSongs(rawQuery: unknown): Promise<MusicSummary[]> {
  const query = String(rawQuery ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!query) throw new HttpError(400, '请输入歌名、歌手或专辑。');
  const { items } = await aggregateSearchInternal(query, true);
  return items.map(toSearchResult) as MusicSummary[];
}

/**
 * 浏览器端通过 QQ 音乐 JSONP 搜到的结果回传登记（服务端所在机房可能被 QQ 限流/遮挡），
 * 校验后写入摘要缓存，后续点歌、歌词与其它客户端播放都能按 songId 取到元数据。
 */
export function importClientSummaries(rawList: unknown) {
  if (!Array.isArray(rawList)) throw new HttpError(400, '曲目数据格式不正确。');
  const out: MusicSummary[] = [];
  for (const raw of rawList.slice(0, 30)) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    if (String(r.source ?? '') !== 'qq') continue;
    const sourceId = String(r.sourceId ?? '').trim();
    if (!/^[0-9A-Za-z]{8,24}$/.test(sourceId)) continue;
    const durationRaw = Number(r.durationMs || 0);
    const durationMs = durationRaw >= 5000 && durationRaw <= 35 * 60 * 1000 ? durationRaw : 240000;
    const item = buildSummary('qq', sourceId, {
      title: cleanText(r.title, 80),
      artist: cleanText(r.artist, 80) || '未知歌手',
      album: cleanText(r.album, 80),
      durationMs,
      coverUrl: String(r.coverUrl || ''),
      playable: Boolean(r.playable),
    });
    if (!item) continue;
    rememberSummary(item);
    out.push(item);
  }
  return out.map(toSearchResult);
}

// ---------- 歌词 ----------
function unescapeLrcHtml(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');
}

function dedupeLyricLines(lines: SongLyricLine[]): SongLyricLine[] {
  const out: SongLyricLine[] = [];
  for (const line of lines) {
    const prev = out[out.length - 1];
    if (prev && prev.t === line.t && prev.text === line.text) continue;
    out.push(line);
    if (out.length >= 400) break;
  }
  return out;
}

async function fetchQqLyrics(mid: string): Promise<SongLyricLine[]> {
  const json = await fetchJson<any>(
    `https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=${encodeURIComponent(mid)}&format=json&nobase64=1&g_tk=5381&inCharset=utf8&outCharset=utf-8&notice=0&platform=yqq.json&needNewCode=0`,
    { referer: PROVIDERS.qq.referer, timeoutMs: 4500 },
  );
  let lyric = String(json?.lyric || '');
  if (!lyric) return [];
  lyric = unescapeLrcHtml(lyric);
  if (!/\[\d{1,3}:\d{1,2}/.test(lyric)) {
    try {
      const decoded = Buffer.from(lyric, 'base64').toString('utf8');
      if (/\[\d{1,3}:\d{1,2}/.test(decoded)) lyric = unescapeLrcHtml(decoded);
    } catch {
      /* ignore */
    }
  }
  return parseNeteaseLrc(lyric);
}

async function fetchKugouLyrics(hash: string, title: string, artist: string, durationMs: number): Promise<SongLyricLine[]> {
  const keyword = `${firstArtistName(artist)} - ${title}`.trim();
  const search = await fetchJson<any>(
    `https://krcs.kugou.com/search?ver=1&man=yes&client=mobi&keyword=${encodeURIComponent(keyword)}&duration=${Math.round(durationMs)}&hash=${encodeURIComponent(hash)}`,
    { referer: PROVIDERS.kugou.referer, timeoutMs: 4500 },
  );
  const candidate = Array.isArray(search?.candidates) ? search.candidates[0] : null;
  if (!candidate?.id || !candidate?.accesskey) return [];
  const dl = await fetchJson<any>(
    `https://lyrics.kugou.com/download?ver=1&client=pc&id=${encodeURIComponent(candidate.id)}&accesskey=${encodeURIComponent(candidate.accesskey)}&fmt=lrc&charset=utf8`,
    { referer: PROVIDERS.kugou.referer, timeoutMs: 4500 },
  );
  if (!dl?.content) return [];
  const text = Buffer.from(String(dl.content), 'base64')
    .toString('utf8')
    .replace(/^\uFEFF/, '');
  return parseNeteaseLrc(text);
}

async function fetchKuwoLyrics(rid: string): Promise<SongLyricLine[]> {
  const json = await fetchJson<any>(`https://m.kuwo.cn/newh5/singles/songinfoandlrc?musicId=${encodeURIComponent(rid)}`, {
    referer: 'https://m.kuwo.cn/',
    timeoutMs: 4500,
  });
  const list: any[] = Array.isArray(json?.data?.lrclist) ? json.data.lrclist : [];
  if (!list.length) return [];
  const lines: SongLyricLine[] = [];
  for (const raw of list) {
    const t = Math.round(Number(raw?.time) * 1000);
    const text = cleanText(raw?.lineLyric, 120);
    if (!Number.isFinite(t) || t < 0 || !text) continue;
    lines.push({ t, text });
  }
  lines.sort((a, b) => a.t - b.t);
  return dedupeLyricLines(lines);
}

function artistMatches(a: string, b: string): boolean {
  const ka = primaryArtistKey(a);
  const kb = primaryArtistKey(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  return normalizeText(a).includes(kb) || normalizeText(b).includes(ka);
}

/** 兜底匹配用的“基础歌名”：去掉括号补充说明、副标题（如“起风了-BILIBILI 11周年演讲”“海阔天空 (Live)”）。 */
function baseTitleKey(value: string): string {
  const raw = String(value || '');
  const cut = raw.split(/[（(\[【\-—–]/)[0] || raw;
  return normalizeText(cut) || normalizeText(raw);
}

/** 当前音源没有歌词时，用同名同歌手的其它平台歌词兜底（整体限时，避免拖慢点歌）。 */
async function fallbackLyrics(title: string, artist: string): Promise<SongLyricLine[]> {
  const query = `${title} ${firstArtistName(artist)}`.trim();
  if (!query) return [];
  const normTitle = baseTitleKey(title);
  const titleMatches = (otherTitle: string): boolean => baseTitleKey(otherTitle) === normTitle;
  try {
    const list = await searchNeteaseSongs(query);
    const match = list.find((it) => titleMatches(it.title) && artistMatches(it.artist, artist));
    if (match) {
      const lines = await fetchNeteaseLyrics(match.neteaseId);
      if (lines.length) return lines;
    }
  } catch {
    /* ignore */
  }
  try {
    const list = await searchQqProvider(query);
    const match = list.find((it) => titleMatches(it.title) && artistMatches(it.artist, artist));
    if (match) {
      const lines = await fetchQqLyrics(match.sourceId);
      if (lines.length) return lines;
    }
  } catch {
    /* ignore */
  }
  return [];
}

export async function fetchMusicLyrics(summary: MusicSummary): Promise<SongLyricLine[]> {
  let lines: SongLyricLine[] = [];
  try {
    if (summary.source === 'netease') lines = await fetchNeteaseLyrics(summary.sourceId);
    else if (summary.source === 'qq') lines = await fetchQqLyrics(summary.sourceId);
    else if (summary.source === 'kugou') lines = await fetchKugouLyrics(summary.sourceId, summary.title, summary.artist, summary.durationMs);
    else lines = await fetchKuwoLyrics(summary.sourceId);
  } catch {
    lines = [];
  }
  if (lines.length) return lines;
  try {
    return await withTimeout(fallbackLyrics(summary.title, summary.artist), 2600, [] as SongLyricLine[]);
  } catch {
    return [];
  }
}

// ---------- 播放地址解析 ----------
function neteaseOuterUrl(sourceId: string): string {
  return `https://music.163.com/song/media/outer/url?id=${encodeURIComponent(sourceId)}.mp3`;
}

async function resolveQqDirect(sourceId: string): Promise<string> {
  const data = {
    req_0: {
      module: 'vkey.GetVkeyServer',
      method: 'CgiGetVkey',
      param: { guid: '10000', songmid: [sourceId], songtype: [0], uin: '0', loginflag: 1, platform: '20' },
    },
    comm: { uin: 0, format: 'json', ct: 24, cv: 0 },
  };
  const json = await fetchJson<any>(
    `https://u.y.qq.com/cgi-bin/musicu.fcg?format=json&data=${encodeURIComponent(JSON.stringify(data))}`,
    { referer: PROVIDERS.qq.referer, timeoutMs: 5000 },
  );
  const info = (json?.req_0?.data?.midurlinfo || [])[0] || {};
  const purl = String(info.purl || '');
  if (!purl) throw new Error('qq audio unavailable');
  const sipRaw = Array.isArray(json?.req_0?.data?.sip) && json.req_0.data.sip[0] ? String(json.req_0.data.sip[0]) : 'https://ws.stream.qqmusic.qq.com/';
  const base = sipRaw.replace(/^http:\/\//, 'https://').replace(/\/?$/, '/');
  return `${base}${purl.replace(/^\//, '')}`;
}

async function resolveKugouDirect(hash: string): Promise<string> {
  const json = await fetchJson<any>(
    `https://m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash=${encodeURIComponent(hash)}`,
    { referer: PROVIDERS.kugou.referer, timeoutMs: 5000 },
  );
  const url = String(json?.url || '').trim();
  if (!url) throw new Error('kugou audio unavailable');
  return url.replace(/^http:\/\//, 'https://');
}

async function resolveKuwoDirect(rid: string, durationMs: number): Promise<string> {
  const url = `https://antiserver.kuwo.cn/anti.s?type=convert_url&format=mp3&response=url&rid=MUSIC_${encodeURIComponent(rid)}`;
  let rawUrl = '';
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2 && !rawUrl; attempt += 1) {
    try {
      rawUrl = (await fetchText(url, { referer: PROVIDERS.kuwo.referer, timeoutMs: 4000 })).trim();
    } catch (error) {
      lastError = error;
    }
  }
  if (!/^https?:\/\//.test(rawUrl)) {
    if (lastError) throw lastError;
    throw new Error('kuwo audio unavailable');
  }
  const directUrl = rawUrl.replace(/^http:\/\//, 'https://');
  // 酷我对部分 VIP / 付费歌曲只返回固定试听片段（约 11–12 秒，文件名 588957081.mp3）
  if (/\/588957081\.mp3(?:\?|$)/i.test(directUrl)) throw new Error('kuwo preview only');
  // 另按文件大小估算码率，过低（<40kbps）也视为试听片段不可用；HEAD 失败不拦截，交给实际播放请求判断
  if (durationMs > 60_000) {
    let tooShort = false;
    try {
      const head = await fetch(directUrl, {
        method: 'HEAD',
        headers: { 'User-Agent': NET_UA, Referer: PROVIDERS.kuwo.referer },
        signal: AbortSignal.timeout(3000),
      });
      const len = Number(head.headers.get('content-length') || 0);
      if (head.ok && len > 0) {
        const kbps = (len * 8) / (durationMs / 1000) / 1000;
        if (kbps < 40) tooShort = true;
      }
    } catch {
      /* HEAD 失败不拦截 */
    }
    if (tooShort) throw new Error('kuwo preview only');
  }
  return directUrl;
}

async function getDirectAudio(summary: MusicSummary, force: boolean): Promise<{ url: string; kind: 'browser' | 'direct'; expiresAt: number }> {
  if (summary.source === 'netease') {
    if (!summary.playable) throw new Error('netease vip');
    return { url: neteaseOuterUrl(summary.sourceId), kind: 'browser', expiresAt: Date.now() + 10 * 60 * 1000 };
  }
  if (!force) {
    const cached = streamCache.get(summary.id);
    if (cached && cached.expiresAt > Date.now()) return { url: cached.url, kind: 'direct', expiresAt: cached.expiresAt };
  }
  let url = '';
  let ttl = STREAM_TTL_MS;
  if (summary.source === 'qq') {
    url = await resolveQqDirect(summary.sourceId);
    ttl = 4 * 60 * 1000;
  } else if (summary.source === 'kugou') {
    url = await resolveKugouDirect(summary.sourceId);
    ttl = 5 * 60 * 1000;
  } else {
    url = await resolveKuwoDirect(summary.sourceId, summary.durationMs);
    ttl = 3 * 60 * 1000;
  }
  const expiresAt = Date.now() + ttl;
  streamCache.delete(summary.id);
  streamCache.set(summary.id, { url, expiresAt, source: summary.source });
  if (streamCache.size > MAX_STREAM_CACHE) {
    for (const [key, entry] of streamCache) {
      if (streamCache.size <= MAX_STREAM_CACHE) break;
      if (entry.expiresAt <= Date.now() || streamCache.size > MAX_STREAM_CACHE) streamCache.delete(key);
    }
  }
  return { url, kind: 'direct', expiresAt };
}

function collectStaticCandidates(summary: MusicSummary): MusicSummary[] {
  const seen = new Set<string>();
  const out: MusicSummary[] = [];
  const push = (item: MusicSummary | null | undefined) => {
    if (!item || seen.has(item.id)) return;
    seen.add(item.id);
    out.push(item);
  };
  push(summary);
  for (const id of summary.altIds || []) {
    const entry = summaries.get(id);
    if (entry && Date.now() - entry.ts <= SUMMARY_TTL_MS) push(entry.item);
  }
  return out;
}

/** 主音源与静态备选都失败时，用「歌名 + 歌手」跨平台补搜一次（每首歌只补搜一次）。 */
async function ensureDynamicCandidates(summary: MusicSummary): Promise<void> {
  if (summary.dynamicLoaded) return;
  const existing = dynamicInFlight.get(summary.id);
  if (existing) {
    await existing;
    return;
  }
  const task = (async () => {
    try {
      const query = `${summary.title} ${firstArtistName(summary.artist)}`.trim();
      if (!query) return;
      const { all } = await aggregateSearchInternal(query, true);
      const normTitle = normalizeText(summary.title);
      const matches = all
        .filter(
          (it) =>
            it.id !== summary.id &&
            normalizeText(it.title) === normTitle &&
            artistMatches(it.artist, summary.artist) &&
            // 时长明显不符的（铃声 / 试听剪辑）不能当作原曲完整版
            (!summary.durationMs || !it.durationMs || Math.abs(it.durationMs - summary.durationMs) <= 15000),
        )
        .sort((a, b) => {
          if (a.playable !== b.playable) return a.playable ? -1 : 1;
          return PROVIDERS[a.source].priority - PROVIDERS[b.source].priority;
        })
        .slice(0, 8);
      const ids = matches.map((m) => m.id);
      summary.altIds = [...new Set([...(summary.altIds || []), ...ids])];
    } catch {
      /* 补搜失败不阻塞 */
    } finally {
      summary.dynamicLoaded = true;
      dynamicInFlight.delete(summary.id);
    }
  })();
  dynamicInFlight.set(summary.id, task);
  await task;
}

async function tryCandidates(
  list: MusicSummary[],
  excludeSources: Set<string>,
  force: boolean,
): Promise<ResolvedAudio | null> {
  for (const cand of list) {
    if (excludeSources.has(cand.source)) continue;
    try {
      const res = await getDirectAudio(cand, force);
      return { url: res.url, kind: res.kind, source: cand.source, songId: cand.id, expiresAt: res.expiresAt };
    } catch {
      /* 尝试下一个候选音源 */
    }
  }
  return null;
}

/** 解析一首歌的可播放地址：主音源 → 合并备选 → 跨平台动态补搜；excludeSources 用于客户端某个源加载失败后跳过。 */
export async function resolveMusicAudio(
  songId: string,
  opts: { excludeSources?: string[]; force?: boolean } = {},
): Promise<ResolvedAudio | null> {
  const summary = getRememberedMusicSummary(songId);
  if (!summary) return null;
  const exclude = new Set((opts.excludeSources || []).map((s) => String(s || '').trim()).filter(Boolean));
  const force = opts.force === true;
  const base = collectStaticCandidates(summary);
  let hit = await tryCandidates(base, exclude, force);
  if (hit) return hit;
  await ensureDynamicCandidates(summary);
  const baseIds = new Set(base.map((s) => s.id));
  const extra = collectStaticCandidates(summary).filter((s) => !baseIds.has(s.id));
  hit = await tryCandidates(extra, exclude, force);
  return hit;
}

/** 点歌时校验：确认这首歌至少有一个可播放的完整音源。 */
export async function ensureMusicPlayable(songId: string): Promise<boolean> {
  const summary = getRememberedMusicSummary(songId);
  if (!summary) return false;
  if (summary.source === 'netease' && summary.playable) return true;
  // QQ 免费曲目由浏览器端 JSONP 取 vkey 播放（线上服务器在境外，QQ 取链会被拒），这里信任搜索结果里的可播标记
  if (summary.source === 'qq' && summary.playable) return true;
  try {
    const resolved = await resolveMusicAudio(songId, {});
    return Boolean(resolved?.url);
  } catch {
    return false;
  }
}

function proxyHeaders(source: ExternalSource): Record<string, string> {
  if (source === 'netease') return { ...NET_HEADERS };
  return { 'User-Agent': NET_UA, Referer: PROVIDERS[source].referer };
}

async function getUpstreamUrl(summary: MusicSummary, force: boolean): Promise<string | null> {
  if (summary.source === 'netease') {
    try {
      return await resolveNeteaseStreamUrl(summary.sourceId, force);
    } catch {
      return null;
    }
  }
  try {
    const res = await getDirectAudio(summary, force);
    return res.url;
  } catch {
    return null;
  }
}

/** 服务端代理上游目标：依次尝试主音源、合并备选与动态补搜，返回可带 Range 请求的真实地址与请求头。 */
export async function resolveProxyUpstream(songId: string, force = false): Promise<ProxyUpstream | null> {
  const summary = getRememberedMusicSummary(songId);
  if (!summary) return null;
  const attemptList = async (list: MusicSummary[]): Promise<ProxyUpstream | null> => {
    for (const cand of list) {
      const url = await getUpstreamUrl(cand, force);
      if (url) return { url, headers: proxyHeaders(cand.source), source: cand.source, songId: cand.id };
    }
    return null;
  };
  const base = collectStaticCandidates(summary);
  let hit = await attemptList(base);
  if (hit) return hit;
  await ensureDynamicCandidates(summary);
  const baseIds = new Set(base.map((s) => s.id));
  const extra = collectStaticCandidates(summary).filter((s) => !baseIds.has(s.id));
  hit = await attemptList(extra);
  return hit;
}

export function buildMusicTrack(summary: MusicSummary, lyrics: SongLyricLine[]): SongDef {
  return {
    id: summary.id,
    source: summary.source,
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

/** 仅测试/诊断：当前内存中的曲目摘要数量。 */
export function musicSummaryCount(): number {
  return summaries.size;
}
