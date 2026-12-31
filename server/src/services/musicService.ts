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
const SEARCH_TTL_MS = 30 * 60 * 1000;
/** 过期后仍可立即返回旧结果并在后台刷新（stale-while-revalidate），避免用户等待上游 */
const SEARCH_STALE_MS = 6 * 60 * 60 * 1000;
const LYRIC_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_SUMMARIES = 1500;
const MAX_SEARCH_CACHE = 400;
const MAX_LYRIC_CACHE = 400;
const SEARCH_FETCH_LIMIT = 100;
const SEARCH_RESULT_LIMIT = 30;

/** 首屏预热的常见搜索词（与前端 HOT_TERMS 对齐，另加一批高频歌手/歌名，冷启动后后台串行预热）。 */
export const HOT_SEARCH_TERMS = [
  '起风了', '海阔天空', '后来', '光年之外', '小美满', '孤勇者', '周深', '林俊杰',
  '晴天', '稻香', '告白气球', '演员', '成都', '戒烟', '夜曲', '七里香',
  '青花瓷', '兰亭序', '十年', '富士山下', '周杰伦', '陈奕迅', '邓紫棋', '五月天',
];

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
  /** 版本标签：原唱 / 翻唱 / Live / 伴奏 / 纯音乐 / DJ / 片段（网易云 originCoverType + 标题关键词推断） */
  versionTag?: string;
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
const searchInFlight = new Map<string, Promise<MusicSummary[]>>();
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

/** 归一化搜索文本：小写、全角转半角、去掉空白与常见标点（保留汉字 / 字母 / 数字）。 */
function normalizeMatchText(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/[\uff01-\uff5e]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[\s\-—_·.,，。、!！?？'"“”‘’【】\[\]「」『』《》<>:：;；/\\]/g, '');
}

/** 去掉标题里的括号补充说明（如「(Live)」「（伴奏）」「(DJ版)」），用于判断歌名是否精确命中。 */
function coreTitleText(value: string): string {
  return normalizeMatchText(
    String(value || '')
      .replace(/[（(\[【][^）)\]】]*[）)\]】]/g, ' ')
      .trim(),
  );
}

interface VersionInfo {
  tag: string;
  penalty: number;
  /** 标题 / 专辑 / 歌手名里出现了版本关键词（伴奏、Live、XX版、DJ 等） */
  hasVersionMarker: boolean;
}

/** 根据网易云 originCoverType 与标题 / 专辑 / 歌手名中的版本关键词判断版本，并给出排序惩罚分。 */
function detectVersionInfo(title: string, album: string, artist: string, originCoverType?: number): VersionInfo {
  const text = `${title} ${album}`;
  const artistText = String(artist || '');
  const brackets = (title.match(/[（(\[【][^）)\]】]*[）)\]】]/g) || []).join(' ');
  let tag = '';
  let penalty = 0;
  let hasVersionMarker = false;

  const apply = (hit: boolean, ruleTag: string, rulePenalty: number) => {
    if (!hit) return;
    hasVersionMarker = true;
    penalty += rulePenalty;
    if (!tag) tag = ruleTag;
  };
  apply(/伴奏|伴唱|消音|karaoke|instrumental/i.test(text), '伴奏', 50);
  apply(/纯音乐|钢琴|吉他|小提琴|弦乐|指弹|口琴|八音盒|尤克里里|演奏|piano|guitar|ukulele|music\s*box/i.test(text), '纯音乐', 45);
  apply(/dj|remix|电音|串烧|蹦迪|舞曲|慢摇/i.test(text) || /dj|remix/i.test(artistText), 'DJ', 45);
  apply(/片段|铃声|试听|间奏|前奏|高潮|副歌|裁剪/i.test(text), '片段', 65);
  apply(
    /翻唱|cover|翻自|改编|重制|合唱版|女生版|女声版|男声版|童声版|烟嗓版|蓝调|温柔版|释怀版|深情版|加速版|降调版|升调版|0\.8x|1\.2x|8d/i.test(text) ||
      /翻唱|cover/i.test(artistText),
    '翻唱',
    40,
  );
  apply(/live|现场|演唱会|音乐会/i.test(text), 'Live', 20);
  apply(/acoustic|unplugged/i.test(text), '改编', 15);
  // 括号里带「版 / 语种 / version」等改编说明（如 卓玛藏语版、赤旗版、小朋友版、粤语），但「原版 / 原唱版 / 正式版 / 完整版」不算翻唱
  if (
    brackets &&
    /(?:版|ver\.?|version|粤语|闽南语|国语|方言|改编)/i.test(brackets) &&
    !/原版|原唱版|正式版|完整版|标准版|原曲/i.test(brackets)
  ) {
    apply(true, '翻唱', 25);
  }

  const coverType = Number(originCoverType);
  if (!tag) {
    if (coverType === 1) tag = '原唱';
    else if (coverType === 2 || coverType === 3) tag = '翻唱';
  }
  return { tag, penalty, hasVersionMarker };
}

/**
 * 对官方搜索结果重排（原版优先、可播优先）：
 * 1. 过滤歌名 / 歌手 / 专辑都不含搜索词的结果（官方结果常夹带无关歌）；
 * 2. 可播放的排前面，同组内原唱（originCoverType=1 且无版本后缀）最前，叠加大标题 / 歌手精确命中、完整时长的加分；
 * 3. 伴奏 / 纯音乐 / DJ / Live / 翻唱 / 片段等版本词和过短时长扣分，排到后面；
 * 4. 同名同歌手同版本类型只保留分数最高的一条（避免同一原唱被多张精选集刷屏），同分保持官方原始顺序。
 */
function rankOfficialSearch(query: string, items: { record: OfficialSongRecord; item: MusicSummary }[]): { record: OfficialSongRecord; item: MusicSummary }[] {
  const normQuery = normalizeMatchText(query);
  const tokens = query.split(/\s+/).map(normalizeMatchText).filter(Boolean);
  if (!normQuery) return items;

  const scored: { record: OfficialSongRecord; item: MusicSummary; score: number; index: number }[] = [];
  items.forEach((entry, index) => {
    const { record, item } = entry;
    const title = item.title;
    const album = item.album;
    const normTitle = normalizeMatchText(title);
    const core = coreTitleText(title);
    const artists = item.artist
      .split('/')
      .map((name) => normalizeMatchText(name))
      .filter(Boolean);
    const normAlbum = normalizeMatchText(album);
    const hit = (token: string) =>
      normTitle.includes(token) || core.includes(token) || artists.some((name) => name.includes(token)) || normAlbum.includes(token);

    if (tokens.length && !tokens.some(hit)) return;

    let score = 0;
    if (core === normQuery) score += 60;
    else if (normTitle.includes(normQuery) || core.includes(normQuery)) score += 40;
    if (tokens.length) {
      const matched = tokens.filter(hit).length;
      if (matched === tokens.length) score += 25;
      else if (matched > 0) score += 10;
    }
    // 搜歌手名、或「歌手 歌名」时，让该歌手自己的版本排前面（2 字词只认歌手名完全相等，避免「成都」命中「成都集团」）
    const artistMatched = artists.some(
      (name) => name && (name === normQuery || normQuery.includes(name) || (normQuery.length >= 3 && name.includes(normQuery))),
    );
    if (artistMatched) score += 50;

    const version = detectVersionInfo(title, album, item.artist, record.originCoverType);
    const coverType = Number(record.originCoverType);
    if (!item.playable) {
      // 网易云标注为不可播（无版权 / 需要会员且无试听）：只保留官方靠前的原唱条目作为提示，其余无音源翻唱不进列表；
      // 搜「歌手 歌名」时该歌手的原唱条目不受官方名次限制（如周杰伦《晴天》这类灰歌占位条目）。
      if (coverType !== 1 || version.hasVersionMarker || (index > 8 && !artistMatched)) return;
    }
    if (coverType === 1 && !version.hasVersionMarker) score += 100;
    else if (coverType === 1) score += 20; // 带 Live / 伴奏 / XX版 后缀的「原唱」不算正版原唱
    else score -= 25; // 未知（0）与翻唱（2/3）：没有原唱标记，交给官方原始顺序与版本分决定
    if (coverType === 3) score -= 15;
    score -= version.penalty;

    if (item.playable) score += 10;
    else score -= 15;

    const seconds = item.durationMs / 1000;
    if (seconds < 45) return; // 试听 / 铃声 / 片段，不进列表
    if (seconds >= 120) score += 10;
    else if (seconds >= 60) score -= 15;
    else score -= 45;

    // 官方原始排序本身带热度权重：同条件下官方靠前的优先（原唱 / 热门版本通常在官方前几名）
    score -= Math.min(index, 80) * 1.5;

    scored.push({ ...entry, score, index });
  });

  scored.sort((a, b) => b.score - a.score || a.index - b.index);

  const seen = new Set<string>();
  const ranked: { record: OfficialSongRecord; item: MusicSummary }[] = [];
  for (const entry of scored) {
    const { item } = entry;
    const artistKey = normalizeMatchText(item.artist.split('/')[0] || item.artist);
    const dedupeKey = `${coreTitleText(item.title)}|${artistKey}|${item.versionTag || ''}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    ranked.push({ record: entry.record, item: entry.item });
  }
  return ranked;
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
  const version = detectVersionInfo(title, album, artist, record.originCoverType);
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
    versionTag: version.tag || undefined,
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

/** 搜索网易云音乐官方曲库（单源直查，带 30 分钟结果缓存 + 并发去重 + 过期后台刷新）。 */
export async function searchAllSongs(rawQuery: unknown): Promise<MusicSummary[]> {
  const query = String(rawQuery ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!query) throw new HttpError(400, '请输入歌名、歌手或专辑。');
  const cacheKey = query.toLowerCase();
  const cached = searchCache.get(cacheKey);
  const now = Date.now();
  if (cached && now - cached.ts < SEARCH_TTL_MS) return cached.items;
  if (cached && now - cached.ts < SEARCH_STALE_MS) {
    // 先返回旧结果，后台刷新（失败也保留旧结果）
    void fetchSearchFresh(cacheKey, query).catch(() => {});
    return cached.items;
  }
  return fetchSearchFresh(cacheKey, query).catch((error) => {
    const stale = searchCache.get(cacheKey);
    if (stale && Date.now() - stale.ts < SEARCH_STALE_MS) return stale.items;
    throw toHttpError(error);
  });
}

/** 同一关键词并发请求合并成一次上游调用。 */
function fetchSearchFresh(cacheKey: string, query: string): Promise<MusicSummary[]> {
  const pending = searchInFlight.get(cacheKey);
  if (pending) return pending;
  const task = (async (): Promise<MusicSummary[]> => {
    // 多取一些候选再本地重排（原唱 / 完整版优先，翻唱与片段靠后），避免官方默认排序把翻唱堆在最前面
    const { records } = await fetchOfficialSearch(query, SEARCH_FETCH_LIMIT, 0);
    const mapped: { record: OfficialSongRecord; item: MusicSummary }[] = [];
    for (const record of records) {
      const item = mapOfficialRecord(record);
      if (item) mapped.push({ record, item });
    }
    const items = rankOfficialSearch(query, mapped)
      .slice(0, SEARCH_RESULT_LIMIT)
      .map(({ item }) => item);
    for (const item of items) rememberSummary(item);
    searchCache.delete(cacheKey);
    searchCache.set(cacheKey, { ts: Date.now(), items });
    if (searchCache.size > MAX_SEARCH_CACHE) {
      for (const [key, entry] of searchCache) {
        if (searchCache.size <= MAX_SEARCH_CACHE) break;
        if (Date.now() - entry.ts > SEARCH_STALE_MS || searchCache.size > MAX_SEARCH_CACHE) searchCache.delete(key);
      }
    }
    return items;
  })();
  searchInFlight.set(cacheKey, task);
  void task.finally(() => {
    if (searchInFlight.get(cacheKey) === task) searchInFlight.delete(cacheKey);
  }).catch(() => {});
  return task;
}

let prewarmRunning = false;

/**
 * 后台预热常见搜索词（冷启动 / 每次间隔调用时只补过期或缺失的词）。
 * 串行 + 间隔 100ms，避免触发上游频控；预热完成后这些词的搜索直接命中服务端缓存（毫秒级）。
 */
export async function prewarmSongSearch(): Promise<void> {
  if (prewarmRunning) return;
  prewarmRunning = true;
  try {
    for (const term of HOT_SEARCH_TERMS) {
      const cached = searchCache.get(term.toLowerCase());
      if (cached && Date.now() - cached.ts < SEARCH_TTL_MS - 60_000) continue;
      try {
        await searchAllSongs(term);
      } catch {
        /* 单个词失败不影响其余；等下一轮或用户搜索时再补 */
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  } finally {
    prewarmRunning = false;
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
