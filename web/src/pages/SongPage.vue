<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppAvatar from '../components/AppAvatar.vue';
import AppIcon from '../components/AppIcon.vue';
import SongCover from '../components/SongCover.vue';
import TabBar from '../components/TabBar.vue';
import { api } from '../api/http';
import { useToast } from '../composables/useToast';
import { useAuthStore } from '../stores/auth';
import '../styles/app.css';
import '../styles/song.css';

defineOptions({ name: 'SongPage' });

// ---------- 类型 ----------
type SongSource = 'builtin' | 'netease' | 'qq' | 'kugou' | 'kuwo';
interface LyricLine { t: number; text: string }
interface Palette { bg: string; accent: string; ink: string; soft: string }
interface TrackSummary {
  id: string;
  source: SongSource;
  title: string;
  artist: string;
  album: string;
  tags: string[];
  icon: string;
  palette: Palette;
  durationMs: number;
  audioUrl: string;
  coverUrl: string;
}
interface SongInfo extends TrackSummary {
  bpm: number;
  lyrics: LyricLine[];
}
interface QueueItem {
  itemId: string;
  songId: string;
  title: string;
  artist: string;
  durationMs: number;
  icon: string;
  palette: Palette | null;
  coverUrl: string;
  audioUrl?: string;
  source: SongSource;
  addedBy: { id: string; nickname: string };
  addedAt: number;
}
interface Member {
  id: string;
  nickname: string;
  avatar: string;
  isGuest: boolean;
  isHost: boolean;
  online: boolean;
}
interface CurrentView {
  songId: string;
  startedAt: number;
  durationMs: number;
  requestedBy: { id: string; nickname: string } | null;
  song: TrackSummary | null;
}
interface SkipVoteView {
  voterIds: string[];
  required: number;
  onlineCount: number;
}
interface RoomView {
  code: string;
  name: string;
  hostId: string;
  version: number;
  createdAt: number;
  onlineCount: number;
  members: Member[];
  queue: QueueItem[];
  current: CurrentView | null;
  skipVote: SkipVoteView | null;
}
interface ChatMessage {
  id: string;
  kind: 'user' | 'system';
  text: string;
  ts: number;
  sender?: { id: string; nickname: string; avatar: string };
  pending?: boolean;
  failed?: boolean;
  localId?: string;
}
interface InviteItem {
  id: string;
  code: string;
  roomName: string;
  from: { id: string; nickname: string; avatar: string };
  createdAt: number;
  expiresAt: number;
  memberCount: number;
  onlineCount: number;
}
interface SearchItem {
  id: string;
  source: SongSource;
  sourceId: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  coverUrl: string;
  palette: Palette;
  icon: string;
  tags: string[];
  playable: boolean;
}
interface FriendItem {
  id: string;
  nickname?: string;
  username?: string;
  avatar: string;
  signature?: string;
}
interface EnterResponse {
  code: string;
  room: RoomView;
  chat: ChatMessage[];
}

const SOURCE_LABELS: Record<string, string> = {
  builtin: '奶歌精选',
  netease: '网易云',
  qq: 'QQ音乐',
  kugou: '酷狗',
  kuwo: '酷我',
};

function sourceLabel(source?: string): string {
  return SOURCE_LABELS[source || ''] || '';
}

const HOT_TERMS = ['起风了', '晴天', '稻香', '告白气球', '海阔天空', '孤勇者', '兰亭序', '青花瓷'];
const DEFAULT_PALETTE: Palette = { bg: '#ffe3cf', accent: '#df7a4f', ink: '#522817', soft: '#fff4ec' };
const MAX_CHAT = 120;

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const { toast, notify } = useToast();

const me = computed(() => auth.user);
const meId = computed(() => auth.user?.id || '');

// ---------- 曲库与曲目缓存 ----------
const catalog = ref<SongInfo[]>([]);
const catalogMap = computed(() => new Map(catalog.value.map((song) => [song.id, song])));
const trackCache = reactive(new Map<string, SongInfo>());
const trackFetching = new Set<string>();

function trackById(songId: string): SongInfo | undefined {
  return catalogMap.value.get(songId) || trackCache.get(songId);
}

async function loadCatalog(): Promise<void> {
  try {
    const data = await api<{ songs: SongInfo[] }>('/api/songs/catalog');
    catalog.value = data.songs || [];
  } catch {
    /* 曲库失败不影响外部搜索与已进入的房间 */
  }
}

async function ensureTrack(songId: string): Promise<void> {
  if (catalogMap.value.has(songId) || trackCache.has(songId) || trackFetching.has(songId)) return;
  trackFetching.add(songId);
  if (current.value?.songId === songId) {
    lyricsLoading.value = true;
    lyricsFailed.value = false;
  }
  try {
    const data = await api<{ song: SongInfo }>(`/api/songs/track/${encodeURIComponent(songId)}`);
    trackCache.set(songId, data.song);
  } catch {
    if (current.value?.songId === songId) lyricsFailed.value = true;
  } finally {
    trackFetching.delete(songId);
    if (current.value?.songId === songId) lyricsLoading.value = false;
  }
}

// ---------- 页面状态 ----------
const isDesktop = ref(true);
const entryBusy = ref<'' | 'create' | 'join'>('');
const roomName = ref('');
const joinCode = ref('');
const savedRoomCode = ref('');
const invites = ref<InviteItem[]>([]);
const invitesNow = ref(Date.now());
const inviteBanner = ref<InviteItem | null>(null);
const sseConnected = ref(true);

const room = ref<RoomView | null>(null);
const chat = ref<ChatMessage[]>([]);
const chatIdSet = new Set<string>();
const chatBox = ref<HTMLElement | null>(null);
const lyricsBox = ref<HTMLElement | null>(null);
const unread = ref(0);
const sideTab = ref<'chat' | 'library' | 'queue'>('chat');
const sideOpen = ref(false);
const chatInput = ref('');
let chatTempSeq = 0;
const skipWait = ref(false);
const queueingId = ref('');
const removingItemId = ref('');
const libSource = ref<'online' | 'builtin'>('online');
const searchQuery = ref('');
const searchResults = ref<SearchItem[]>([]);
const searchDone = ref(false);
const searching = ref(false);
const searchError = ref('');
const inviteModalOpen = ref(false);
const friends = ref<FriendItem[]>([]);
const friendsLoaded = ref(false);
const friendsLoading = ref(false);
const selectedFriendIds = ref<string[]>([]);
const invitedIds = ref<string[]>([]);
const inviting = ref(false);

let searchTimer: number | undefined;
let searchSeq = 0;
let skipSearchWatch = false;
let jsonpCounter = 0;
const SEARCH_SOURCE_PRIORITY: Record<string, number> = { netease: 0, qq: 1, kugou: 2, kuwo: 3 };

// ---------- 浏览器端 JSONP（QQ 音乐搜索 / 取链） ----------
function jsonpRequest<T>(url: string, timeoutMs = 4200): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const callbackName = `__njJsonp${Date.now().toString(36)}${++jsonpCounter}`;
    const script = document.createElement('script');
    let done = false;
    const cleanup = () => {
      window.clearTimeout(timer);
      script.onload = null;
      script.onerror = null;
      script.remove();
      try {
        delete (window as unknown as Record<string, unknown>)[callbackName];
      } catch {
        /* ignore */
      }
    };
    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      cleanup();
      fn();
    };
    const timer = window.setTimeout(() => finish(() => reject(new Error('jsonp timeout'))), timeoutMs);
    (window as unknown as Record<string, unknown>)[callbackName] = (data: T) => finish(() => resolve(data));
    script.onerror = () => finish(() => reject(new Error('jsonp error')));
    script.async = true;
    script.src = `${url}${url.includes('?') ? '&' : '?'}callback=${callbackName}`;
    document.head.appendChild(script);
  });
}

interface QqRawSong {
  mid?: string;
  name?: string;
  title?: string;
  singer?: { name?: string }[];
  album?: { name?: string; mid?: string };
  interval?: number;
  pay?: { pay_play?: number };
}

/** 浏览器端直接检索 QQ 音乐（线上服务器在境外会被 QQ 限流返回 2001，用户本地网络可正常访问）。 */
async function searchQqInBrowser(query: string): Promise<SearchItem[]> {
  const data = {
    comm: { ct: 11, cv: 1003006, v: 1003006, os: 'android', uin: 0 },
    req: {
      module: 'music.search.SearchCgiService',
      method: 'DoSearchForQQMusicMobile',
      param: { search_type: 0, query, num_per_page: 20, page_num: 1, grp: 1 },
    },
  };
  const json = await jsonpRequest<any>(
    `https://u.y.qq.com/cgi-bin/musicu.fcg?format=jsonp&data=${encodeURIComponent(JSON.stringify(data))}`,
    4200,
  );
  if (Number(json?.req?.code ?? 0) !== 0) throw new Error('qq search failed');
  const rawMap = json?.req?.data?.body?.item_song;
  const rawList: QqRawSong[] = Array.isArray(rawMap) ? rawMap : rawMap && typeof rawMap === 'object' ? Object.values(rawMap) : [];
  const payload: Record<string, unknown>[] = [];
  for (const raw of rawList) {
    if (!raw || typeof raw !== 'object') continue;
    const mid = String(raw.mid || '');
    if (!/^[0-9A-Za-z]{8,24}$/.test(mid)) continue;
    const album = raw.album || {};
    const albumMid = /^[0-9A-Za-z]+$/.test(String(album.mid || '')) ? String(album.mid) : '';
    const artist = (Array.isArray(raw.singer) ? raw.singer : [])
      .map((s) => String(s?.name || '').trim())
      .filter(Boolean)
      .join(' / ');
    payload.push({
      source: 'qq',
      sourceId: mid,
      title: String(raw.name || raw.title || '').trim(),
      artist: artist || '未知歌手',
      album: String(album.name || '').trim(),
      durationMs: Number(raw.interval || 0) * 1000,
      coverUrl: albumMid ? `https://y.gtimg.cn/music/photo_new/T002R300x300M000${albumMid}.jpg` : '',
      playable: Number(raw.pay?.pay_play ?? 0) === 0,
    });
  }
  if (!payload.length) return [];
  // 回传服务端登记摘要（生成调色板/缓存元数据并让点歌、歌词接口认得这些曲目）
  const res = await api<{ results: SearchItem[] }>('/api/songs/summaries', { method: 'POST', body: { items: payload } });
  return res.results || [];
}

/** 浏览器端向 QQ 音乐换取播放直链（免费曲目才有 purl；VIP 曲目返回空）。 */
async function resolveQqDirectInBrowser(mid: string): Promise<string> {
  const data = {
    req_0: {
      module: 'vkey.GetVkeyServer',
      method: 'CgiGetVkey',
      param: { guid: '10000', songmid: [mid], songtype: [0], uin: '0', loginflag: 1, platform: '20' },
    },
    comm: { uin: 0, format: 'json', ct: 24, cv: 0 },
  };
  const json = await jsonpRequest<any>(
    `https://u.y.qq.com/cgi-bin/musicu.fcg?format=jsonp&data=${encodeURIComponent(JSON.stringify(data))}`,
    3500,
  );
  const info = (json?.req_0?.data?.midurlinfo || [])[0] || {};
  const purl = String(info.purl || '');
  if (!purl) throw new Error('qq no purl');
  const sipRaw =
    Array.isArray(json?.req_0?.data?.sip) && json.req_0.data.sip[0]
      ? String(json.req_0.data.sip[0])
      : 'https://ws.stream.qqmusic.qq.com/';
  const base = sipRaw.replace(/^http:\/\//, 'https://').replace(/\/?$/, '/');
  return `${base}${purl.replace(/^\//, '')}`;
}

// ---------- 搜索合并排序（与后端保持同一套规则，多源结果先到先显示） ----------
function normalizeSearchText(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[（）()[\]【】《》·'"`~!@#$%^&*+=|\\/:;,.?！？，。、\-_—]/g, '');
}

function primaryArtistKey(artist: string): string {
  return normalizeSearchText(String(artist || '').split(/\s*[/,，&、]\s*/)[0] || '');
}

function searchScore(item: SearchItem, query: string): number {
  const q = normalizeSearchText(query);
  const title = normalizeSearchText(item.title);
  const artist = normalizeSearchText(item.artist);
  let score = 6;
  if (title === q) score = 0;
  else if (title.startsWith(q)) score = 1;
  else if (title.includes(q)) score = 2;
  else if (artist.includes(q)) score = 3;
  const tokens = query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => normalizeSearchText(t))
    .filter(Boolean);
  if (tokens.length && !tokens.every((tok) => `${title}${artist}`.includes(tok))) score += 3;
  // 同名结果里优先展示能播的版本，避免满屏 VIP 把可播歌曲压到后面
  if (!item.playable) score += 0.8;
  return score + (SEARCH_SOURCE_PRIORITY[item.source] ?? 9) * 0.05;
}

function mergeSearchResults(raw: SearchItem[], query: string): SearchItem[] {
  const byId = new Map<string, SearchItem>();
  for (const item of raw) {
    const prev = byId.get(item.id);
    if (!prev || (item.playable && !prev.playable)) byId.set(item.id, item);
  }
  // 同名同歌手按「时长相近（≤15 秒）」分簇合并，避免把 1 分多钟的剪辑版和完整原曲混为一条
  const clusters = new Map<string, SearchItem[][]>();
  for (const item of byId.values()) {
    const key = `${normalizeSearchText(item.title)}::${primaryArtistKey(item.artist)}`;
    const bucket = clusters.get(key) || [];
    let target = bucket.find((group) => group.some((g) => Math.abs(g.durationMs - item.durationMs) <= 15000));
    if (!target) {
      target = [];
      bucket.push(target);
    }
    target.push(item);
    if (!clusters.has(key)) clusters.set(key, bucket);
  }
  const chosen: SearchItem[] = [];
  for (const bucket of clusters.values()) {
    for (const list of bucket) {
      const sorted = [...list].sort((a, b) => {
        if (a.playable !== b.playable) return a.playable ? -1 : 1;
        return (SEARCH_SOURCE_PRIORITY[a.source] ?? 9) - (SEARCH_SOURCE_PRIORITY[b.source] ?? 9);
      });
      chosen.push(sorted[0]);
    }
  }
  chosen.sort((a, b) => searchScore(a, query) - searchScore(b, query));
  return chosen.slice(0, 30);
}

const activeInvites = computed(() => invites.value.filter((inv) => inv.expiresAt > invitesNow.value));
const inviteLink = computed(() => (room.value ? `${location.origin}/song?room=${room.value.code}` : ''));

const current = computed(() => room.value?.current || null);
const currentMeta = computed<TrackSummary | null>(() => {
  const cur = current.value;
  if (!cur) return null;
  return trackById(cur.songId) || cur.song || null;
});
const currentLyrics = computed<LyricLine[]>(() => {
  const cur = current.value;
  if (!cur) return [];
  return trackById(cur.songId)?.lyrics || [];
});
const lyricsLoading = ref(false);
const lyricsFailed = ref(false);
const currentSongSource = computed(() => currentMeta.value?.source || '');
const theme = computed<Palette>(() => currentMeta.value?.palette || DEFAULT_PALETTE);
const roomThemeVars = computed<Record<string, string>>(() => ({
  '--ng-bg': theme.value.bg,
  '--ng-accent': theme.value.accent,
  '--ng-ink': theme.value.ink,
  '--ng-soft': theme.value.soft,
}));
const myVoted = computed(() => Boolean(meId.value && room.value?.skipVote?.voterIds.includes(meId.value)));
const skipRequired = computed(() => room.value?.skipVote?.required || Math.max(1, Math.ceil((room.value?.onlineCount || 1) / 2)));
const skipVotesCount = computed(() => room.value?.skipVote?.voterIds.length || 0);
const skipRemaining = computed(() => Math.max(0, skipRequired.value - skipVotesCount.value));
const isChatVisible = computed(() => sideTab.value === 'chat' && (isDesktop.value || sideOpen.value));

// ---------- 播放引擎 ----------
const audioEl = ref<HTMLAudioElement | null>(null);
const audioBlocked = ref(false);
const audioState = ref<'idle' | 'loading' | 'buffering' | 'playing' | 'paused' | 'error'>('idle');
const positionMs = ref(0);
const serverOffset = ref(0);
const activeLyricIndex = computed(() => {
  const lines = currentLyrics.value;
  if (!lines.length) return -1;
  const pos = positionMs.value + 60;
  let low = 0;
  let high = lines.length - 1;
  let ans = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lines[mid].t <= pos) {
      ans = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return ans;
});
const progressPercent = computed(() => {
  const dur = currentMeta.value?.durationMs || current.value?.durationMs || 0;
  if (!dur) return 0;
  return Math.max(0, Math.min(100, (positionMs.value / dur) * 100));
});

let rafId = 0;
let driftTimer = 0;
let clockTimer = 0;
let invitesTimer = 0;
let loadedSongId = '';
let retriedSongId = '';
let audioTriedSources: string[] = [];
let audioCurrentSource = '';
let audioProxyFallback = false;
let audioResolveSeq = 0;
let slowNoticeSongId = '';
let slowTimer = 0;
let lastSeekAt = 0;
let forceReload = false;
let pendingAlign = false;
let loadedStartedAt = 0;

const serverNow = (): number => Date.now() + serverOffset.value;

function targetSec(cur: CurrentView): number {
  return Math.max(0, Math.min(cur.durationMs / 1000, (serverNow() - cur.startedAt) / 1000));
}

/** 外部曲目（网易云 / QQ 音乐 / 酷狗 / 酷我）统一由服务端解析可播放直连地址，失败再走服务端代理。 */
function isExternalSong(songId: string, source?: string): boolean {
  if (source && source !== 'builtin') return true;
  return /^(ne|qq|kg|kw)_/.test(songId);
}

function proxyUrlOf(songId: string): string {
  return `/api/songs/stream/${encodeURIComponent(songId)}`;
}

function clearSlowNotice(): void {
  if (slowTimer) window.clearTimeout(slowTimer);
  slowTimer = 0;
}

/** 卡顿超过 3.8 秒时轻提示一次，避免页面显示“正在播放”却听不到声音时让人一头雾水。 */
function armSlowNotice(): void {
  const cur = current.value;
  if (!cur || slowNoticeSongId === cur.songId) return;
  clearSlowNotice();
  const songId = cur.songId;
  slowTimer = window.setTimeout(() => {
    slowTimer = 0;
    if (current.value?.songId === songId && audioState.value === 'buffering') {
      slowNoticeSongId = songId;
      notify('网络较慢，正在缓冲音频…', 2600);
    }
  }, 3800);
}

function stopAudio(): void {
  const audio = audioEl.value;
  audioResolveSeq += 1;
  audioCurrentSource = '';
  if (!audio) return;
  clearSlowNotice();
  try {
    audio.pause();
  } catch {
    /* ignore */
  }
  audio.removeAttribute('src');
  auditLoad(audio);
  audioBlocked.value = false;
  pendingAlign = false;
  loadedStartedAt = 0;
  audioState.value = 'idle';
}

function auditLoad(audio: HTMLAudioElement): void {
  try {
    audio.load();
  } catch {
    /* ignore */
  }
}

function attemptPlay(): void {
  const audio = audioEl.value;
  if (!audio || !current.value) return;
  let promise: Promise<void> | undefined;
  try {
    promise = audio.play();
  } catch {
    return;
  }
  if (!promise) return;
  promise.then(() => {
    audioBlocked.value = false;
    // play() 成功只表示被允许播放；还没数据时保持缓冲状态，等 playing 事件再标记为已同步
    if (current.value && audio.readyState >= 2 && !audio.paused && audioState.value !== 'playing') {
      audioState.value = 'playing';
    }
  }).catch((error: unknown) => {
    const name = (error as { name?: string })?.name || '';
    if (name === 'NotAllowedError') {
      audioBlocked.value = true;
      audioState.value = 'paused';
      clearSlowNotice();
    } else if (name === 'AbortError') {
      /* 切歌/重新加载导致的中断，忽略 */
    }
  });
}

function targetInsideBuffered(audio: HTMLAudioElement, target: number, margin = 0.4): boolean {
  try {
    for (let i = 0; i < audio.buffered.length; i += 1) {
      if (target >= audio.buffered.start(i) && target <= audio.buffered.end(i) - margin) return true;
    }
  } catch {
    /* ignore */
  }
  return false;
}

function seekToTarget(audio: HTMLAudioElement, target: number): void {
  try {
    audio.currentTime = Math.max(0, target);
    lastSeekAt = Date.now();
  } catch {
    /* ignore */
  }
}

function alignAudio(): void {
  const audio = audioEl.value;
  const cur = current.value;
  if (!audio || !cur || loadedSongId !== cur.songId) return;
  if (audio.paused && !audioBlocked.value) attemptPlay();
  if (audio.readyState < 1) return;
  const target = targetSec(cur);
  const drift = audio.currentTime - target;
  // 新加载的曲目（含中途进房 / 同曲重播）：先跳到房间当前进度，再从那里开始缓冲
  if (pendingAlign) {
    pendingAlign = false;
    if (Math.abs(drift) > 0.25 && !audio.seeking) seekToTarget(audio, target);
    return;
  }
  if (Math.abs(drift) <= 0.32) return;
  if (audio.seeking) return;
  // 目标已在缓冲区内：可以无缝小跳对齐
  if (targetInsideBuffered(audio, target)) {
    if (Date.now() - lastSeekAt > 900) seekToTarget(audio, target);
    return;
  }
  // 目标还没缓冲（慢网正在下载）：绝不能每隔一秒强跳——那会丢弃刚缓冲的数据、反复重发 Range 请求，
  // 结果进度条在走、页面写着“已同步”，却永远播不出声音。
  // 只有确实“正在稳定播放”且落后/超前太多时才追一次，且两次追进度至少间隔 8 秒。
  if (audioState.value !== 'playing' || audio.readyState < 3) return;
  if (Date.now() - lastSeekAt < 8000) return;
  if (drift > 10 || drift < -1.2) seekToTarget(audio, target);
}

function applyAudioSrc(url: string, cur: CurrentView): void {
  const audio = audioEl.value;
  if (!audio || !url) return;
  loadedSongId = cur.songId;
  loadedStartedAt = cur.startedAt;
  audioBlocked.value = false;
  audioState.value = 'loading';
  clearSlowNotice();
  const abs = new URL(url, location.href).href;
  if (audio.src !== abs || forceReload) {
    forceReload = false;
    pendingAlign = true;
    audio.src = url;
    audio.load();
  } else {
    alignAudio();
  }
}

/**
 * 切到新曲目时开始加载：
 * - 内置精选曲目直接用本站静态地址；
 * - 外部曲目先向服务端要一个可播放直连地址（各平台 CDN，国内速度快），解析失败或加载失败再回退服务端代理。
 */
async function resolveAndLoadAudio(cur: CurrentView): Promise<void> {
  const songId = cur.songId;
  const meta = currentMeta.value;
  const external = isExternalSong(songId, meta?.source);
  const seq = ++audioResolveSeq;
  loadedSongId = songId;
  loadedStartedAt = cur.startedAt;
  audioState.value = 'loading';
  clearSlowNotice();
  if (!external) {
    const url = meta?.audioUrl || trackById(songId)?.audioUrl || '';
    if (url) applyAudioSrc(url, cur);
    return;
  }
  if (audioProxyFallback) {
    applyAudioSrc(proxyUrlOf(songId), cur);
    return;
  }
  try {
    const isQqSong = songId.startsWith('qq_') || meta?.source === 'qq';
    if (isQqSong && !audioTriedSources.includes('qq')) {
      // 线上服务器在境外，QQ 取链接口会拒绝境外 IP；优先在浏览器端 JSONP 换取 vkey 直连 QQ CDN
      try {
        const directUrl = await resolveQqDirectInBrowser(songId.replace(/^qq_/, ''));
        if (seq !== audioResolveSeq || current.value?.songId !== songId) return;
        audioCurrentSource = 'qq';
        applyAudioSrc(directUrl, cur);
        return;
      } catch {
        if (seq !== audioResolveSeq || current.value?.songId !== songId) return;
        // 浏览器取链失败（VIP 无 purl / 境外网络）：继续走服务端尝试同名同歌手的其它音源版本
      }
    }
    const params = new URLSearchParams();
    if (audioTriedSources.length) params.set('exclude', audioTriedSources.join(','));
    const qs = params.toString();
    const res = await api<{ url: string | null; source?: string | null; kind?: string | null }>(
      `/api/songs/audio/${encodeURIComponent(songId)}${qs ? `?${qs}` : ''}`,
    );
    if (seq !== audioResolveSeq || current.value?.songId !== songId) return;
    if (res?.url) {
      audioCurrentSource = res.source || meta?.source || '';
      applyAudioSrc(res.url, cur);
    } else {
      audioProxyFallback = true;
      applyAudioSrc(proxyUrlOf(songId), cur);
    }
  } catch {
    if (seq !== audioResolveSeq || current.value?.songId !== songId) return;
    audioProxyFallback = true;
    applyAudioSrc(proxyUrlOf(songId), cur);
  }
}

function onAudioReady(): void {
  const audio = audioEl.value;
  const cur = current.value;
  if (!audio || !cur || loadedSongId !== cur.songId) return;
  if (pendingAlign && audio.readyState >= 1 && !audio.seeking) {
    pendingAlign = false;
    const target = targetSec(cur);
    if (Math.abs(audio.currentTime - target) > 0.3) seekToTarget(audio, target);
  }
  if (!audioBlocked.value) attemptPlay();
}

function onAudioPlay(): void {
  audioBlocked.value = false;
  if (!current.value) return;
  // 仅当已有数据时才认为在播；否则等 playing 事件，避免“已同步但没有声音”的假状态
  const audio = audioEl.value;
  if (audio && audio.readyState >= 2 && !audio.paused) audioState.value = 'playing';
}

function onAudioPlaying(): void {
  audioBlocked.value = false;
  clearSlowNotice();
  if (!current.value) return;
  audioState.value = 'playing';
  alignAudio();
}

function onAudioWaiting(): void {
  if (!current.value) return;
  if (audioState.value === 'playing' || audioState.value === 'loading') audioState.value = 'buffering';
  armSlowNotice();
}

function onAudioError(): void {
  const cur = current.value;
  if (!cur || loadedSongId !== cur.songId) return;
  clearSlowNotice();
  const external = isExternalSong(cur.songId, currentMeta.value?.source);
  // 外部曲目直连 CDN 加载失败（链接过期 / 版权限制 / 网络）：记下该音源，换下一个候选音源或回退服务端代理
  if (external && !audioProxyFallback) {
    if (audioCurrentSource && !audioTriedSources.includes(audioCurrentSource)) {
      audioTriedSources.push(audioCurrentSource);
    }
    audioCurrentSource = '';
    audioState.value = 'loading';
    if (audioTriedSources.length < 4) {
      loadedSongId = '';
      void resolveAndLoadAudio(cur);
      return;
    }
    audioProxyFallback = true;
    loadedSongId = '';
    forceReload = true;
    void resolveAndLoadAudio(cur);
    return;
  }
  if (retriedSongId !== cur.songId) {
    retriedSongId = cur.songId;
    audioState.value = 'loading';
    loadedSongId = '';
    window.setTimeout(() => {
      if (current.value?.songId === cur.songId && current.value) {
        forceReload = true;
        void resolveAndLoadAudio(current.value);
      }
    }, 900);
    return;
  }
  audioState.value = 'error';
  clearSlowNotice();
  notify('音频加载失败，可能受版权限制，可以点「切歌」换一首。', 3200);
}

function unlockAudio(): void {
  audioBlocked.value = false;
  // 被拦截期间缓冲停在开头，解锁时直接跳到房间当前进度
  pendingAlign = true;
  alignAudio();
  attemptPlay();
}

function ensureSyncedAudio(): void {
  if (document.hidden || !current.value) return;
  if (!audioBlocked.value) alignAudio();
}

async function syncClock(): Promise<void> {
  const samples: { offset: number; rtt: number }[] = [];
  for (let i = 0; i < 3; i += 1) {
    const t0 = Date.now();
    try {
      const res = await api<{ now: number }>('/api/songs/ping');
      const t1 = Date.now();
      samples.push({ offset: res.now + (t1 - t0) / 2 - t1, rtt: t1 - t0 });
    } catch {
      break;
    }
  }
  if (!samples.length) return;
  samples.sort((a, b) => a.rtt - b.rtt);
  serverOffset.value = samples[0].offset;
}

function tick(): void {
  const cur = current.value;
  if (cur) {
    positionMs.value = Math.max(0, Math.min(cur.durationMs, serverNow() - cur.startedAt));
  } else {
    positionMs.value = 0;
  }
  rafId = requestAnimationFrame(tick);
}

function scrollActiveLyric(smooth: boolean): void {
  const box = lyricsBox.value;
  if (!box) return;
  const active = box.querySelector<HTMLElement>('.ng-lyric-line.active');
  if (!active) return;
  const top = active.offsetTop - box.clientHeight * 0.38 + active.clientHeight / 2;
  box.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' });
}

watch(activeLyricIndex, () => {
  void nextTick(() => scrollActiveLyric(true));
});

// 用字符串 key 做变更检测：避免每次房间快照（room 对象被替换）都误触发重对齐
watch(
  () => `${room.value?.code || ''}|${current.value?.songId || ''}|${current.value?.startedAt || 0}`,
  () => {
    const code = room.value?.code || '';
    const cur = current.value;
    const songId = cur?.songId || '';
    if (!code) {
      loadedSongId = '';
      loadedStartedAt = 0;
      stopAudio();
      return;
    }
    updateDocumentTitle();
    if (!songId || !cur) {
      loadedSongId = '';
      loadedStartedAt = 0;
      stopAudio();
      audioState.value = 'idle';
      return;
    }
    lyricsFailed.value = false;
    void ensureTrack(songId);
    if (loadedSongId !== songId) {
      audioProxyFallback = false;
      audioTriedSources = [];
      audioCurrentSource = '';
      retriedSongId = '';
      slowNoticeSongId = '';
      lastSeekAt = 0;
      void resolveAndLoadAudio(cur);
    } else if (cur.startedAt !== loadedStartedAt) {
      // 同一首歌被重新开始（重播）：直接跳到新的房间进度
      loadedStartedAt = cur.startedAt;
      pendingAlign = true;
      alignAudio();
    } else {
      alignAudio();
    }
    const lines = currentLyrics.value;
    if (lines.length) {
      void nextTick(() => scrollActiveLyric(false));
    } else if (lyricsBox.value) {
      lyricsBox.value.scrollTop = 0;
    }
  },
  { flush: 'post' },
);

function updateDocumentTitle(): void {
  if (room.value) document.title = `${room.value.name} · 奶歌`;
}

// ---------- 房间与聊天状态工具 ----------
function setInvites(list: InviteItem[]): void {
  const now = Date.now();
  const map = new Map<string, InviteItem>();
  for (const inv of list) {
    if (!inv || !inv.id || inv.expiresAt <= now) continue;
    map.set(inv.id, inv);
  }
  invites.value = [...map.values()].sort((a, b) => b.createdAt - a.createdAt);
}

function mergeInvite(inv: InviteItem): void {
  if (!inv || inv.expiresAt <= Date.now()) return;
  const next = [inv, ...invites.value.filter((item) => item.id !== inv.id)];
  setInvites(next);
}

function setChat(messages: ChatMessage[]): void {
  // 保留尚未被服务端确认的乐观消息（发送中 / 失败待重发），避免快照覆盖正在发送的气泡
  const pendingLocal = chat.value.filter((m) => m.localId && (m.pending || m.failed));
  const list = (messages || []).slice(-MAX_CHAT);
  chat.value = [...list, ...pendingLocal.filter((p) => !list.some((m) => m.id === p.localId))];
  chatIdSet.clear();
  for (const msg of chat.value) chatIdSet.add(msg.id);
  void nextTick(() => scrollChatToBottom(false));
}

function appendChatMessage(msg: ChatMessage): void {
  if (!msg || !msg.id || chatIdSet.has(msg.id)) return;
  const box = chatBox.value;
  const atBottom = box ? box.scrollHeight - box.scrollTop - box.clientHeight < 90 : true;
  const mine = msg.kind === 'user' && msg.sender?.id === meId.value;
  // 自己刚发的消息经 SSE 回声：优先替换同文本的乐观气泡，避免重复
  if (mine) {
    const tempIdx = chat.value.findIndex((m) => m.localId && m.pending && m.text === msg.text);
    if (tempIdx >= 0) {
      chatIdSet.delete(chat.value[tempIdx].id);
      chat.value.splice(tempIdx, 1, { ...msg });
      chatIdSet.add(msg.id);
      void nextTick(() => scrollChatToBottom(true));
      return;
    }
  }
  chatIdSet.add(msg.id);
  chat.value.push(msg);
  if (chat.value.length > MAX_CHAT) {
    const removed = chat.value.splice(0, chat.value.length - MAX_CHAT);
    for (const old of removed) chatIdSet.delete(old.id);
  }
  if (!isChatVisible.value && msg.kind === 'user' && !mine) unread.value += 1;
  void nextTick(() => {
    if (atBottom || mine) scrollChatToBottom(true);
  });
}

/** 发送成功后用真实消息替换乐观气泡（与 SSE 回声去重；保留点击顺序） */
function reconcileChatMessage(tempId: string, msg: ChatMessage): void {
  const tempIdx = chat.value.findIndex((m) => m.localId === tempId || m.id === tempId);
  if (tempIdx < 0) {
    if (room.value && !chatIdSet.has(msg.id)) appendChatMessage(msg);
    return;
  }
  const existsIdx = chat.value.findIndex((m) => m.id === msg.id && m.localId !== tempId);
  if (existsIdx >= 0) {
    chatIdSet.delete(chat.value[tempIdx].id);
    chat.value.splice(tempIdx, 1);
    return;
  }
  chatIdSet.delete(chat.value[tempIdx].id);
  chat.value.splice(tempIdx, 1, { ...msg });
  chatIdSet.add(msg.id);
}

function scrollChatToBottom(smooth: boolean): void {
  const box = chatBox.value;
  if (!box) return;
  box.scrollTo({ top: box.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
}

function applyRoomSnapshot(next: RoomView | null | undefined): void {
  if (!next || !next.code) return;
  const existing = room.value;
  if (existing && existing.code === next.code && next.version < existing.version) return;
  room.value = next;
}

function resetRoomLocal(): void {
  room.value = null;
  chat.value = [];
  chatIdSet.clear();
  unread.value = 0;
  sideOpen.value = false;
  inviteBanner.value = null;
  chatInput.value = '';
  queueingId.value = '';
  removingItemId.value = '';
  skipWait.value = false;
  loadedSongId = '';
  stopAudio();
}

// ---------- 入口：创建 / 加入 / 邀请 ----------
function normalizeCode(raw: unknown): string {
  return String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

function onJoinCodeInput(event: Event): void {
  const input = event.target as HTMLInputElement;
  joinCode.value = normalizeCode(input.value).slice(0, 5);
  input.value = joinCode.value;
}

function formatDuration(ms: number | undefined): string {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function formatChatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
  } catch {
    return '';
  }
}

function formatCountdown(expiresAt: number): string {
  const remaining = Math.max(0, expiresAt - invitesNow.value);
  if (remaining <= 60000) return '即将失效';
  return `${Math.ceil(remaining / 60000)} 分钟内有效`;
}

async function enterRoom(res: EnterResponse): Promise<void> {
  room.value = res.room;
  savedRoomCode.value = res.code;
  try {
    localStorage.setItem('naige_last_room', res.code);
  } catch {
    /* ignore */
  }
  setChat(res.chat || []);
  sideOpen.value = false;
  unread.value = 0;
  invites.value = invites.value.filter((inv) => inv.code !== res.code);
  void router.replace({ path: '/song', query: { room: res.code } });
  void nextTick(() => scrollChatToBottom(false));
  void syncClock().then(() => {
    if (room.value) alignAudio();
  });
  updateDocumentTitle();
}

async function createRoom(): Promise<void> {
  if (entryBusy.value) return;
  entryBusy.value = 'create';
  try {
    const res = await api<EnterResponse>('/api/songs/rooms', { method: 'POST', body: { name: roomName.value.trim() } });
    await enterRoom(res);
    notify('房间已创建，把邀请码或链接发给朋友吧。');
  } catch (error) {
    notify(error instanceof Error ? error.message : '创建房间失败，请稍后再试。');
  } finally {
    entryBusy.value = '';
  }
}

async function joinRoom(rawCode: unknown, options: { silent?: boolean } = {}): Promise<boolean> {
  const code = normalizeCode(rawCode);
  if (code.length !== 5) {
    if (!options.silent) notify('请输入 5 位邀请码。');
    return false;
  }
  if (entryBusy.value) return false;
  entryBusy.value = 'join';
  try {
    const res = await api<EnterResponse>(`/api/songs/rooms/${encodeURIComponent(code)}/join`, { method: 'POST', body: {} });
    await enterRoom(res);
    if (!options.silent) notify(`已进入《${res.room.name}》`);
    return true;
  } catch (error) {
    if (!options.silent) notify(error instanceof Error ? error.message : '加入房间失败。');
    if (route.query.room) void router.replace({ path: '/song' });
    if (savedRoomCode.value === code) {
      savedRoomCode.value = '';
      try {
        localStorage.removeItem('naige_last_room');
      } catch {
        /* ignore */
      }
    }
    return false;
  } finally {
    entryBusy.value = '';
    joinCode.value = '';
  }
}

async function leaveRoom(): Promise<void> {
  const code = room.value?.code;
  if (!code) return;
  try {
    await api(`/api/songs/rooms/${encodeURIComponent(code)}/leave`, { method: 'POST', body: {} });
  } catch {
    /* 即使网络异常也先回到入口，房间会按闲置规则自动回收 */
  }
  resetRoomLocal();
  void router.replace({ path: '/song' });
  notify('已离开房间。');
}

async function dismissInvite(inviteId: string): Promise<void> {
  invites.value = invites.value.filter((inv) => inv.id !== inviteId);
  if (inviteBanner.value?.id === inviteId) inviteBanner.value = null;
  try {
    await api(`/api/songs/invites/${encodeURIComponent(inviteId)}/dismiss`, { method: 'POST', body: {} });
  } catch {
    /* ignore */
  }
}

async function acceptInviteBanner(): Promise<void> {
  const inv = inviteBanner.value;
  if (!inv) return;
  const ok = await joinRoom(inv.code);
  if (ok) inviteBanner.value = null;
}

async function loadInvites(): Promise<void> {
  try {
    const data = await api<{ invites: InviteItem[] }>('/api/songs/invites');
    setInvites(data.invites || []);
  } catch {
    /* ignore */
  }
}

async function copyText(text: string, successMessage: string): Promise<void> {
  if (!text) return;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      notify(successMessage);
      return;
    }
  } catch {
    /* 降级到 textarea 方式 */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    notify(ok ? successMessage : '复制失败，请手动复制。');
  } catch {
    notify('复制失败，请手动复制。');
  }
}

function copyRoomCode(): void {
  if (room.value) void copyText(room.value.code, `邀请码 ${room.value.code} 已复制。`);
}

function copyInviteLink(): void {
  void copyText(inviteLink.value, '邀请链接已复制，快发给朋友吧。');
}

// ---------- 房间操作 ----------
function isInQueue(songId: string): boolean {
  const data = room.value;
  if (!data) return false;
  return data.current?.songId === songId || data.queue.some((item) => item.songId === songId);
}

async function queueTrack(songId: string, title: string): Promise<void> {
  const code = room.value?.code;
  if (!code || queueingId.value) return;
  queueingId.value = songId;
  try {
    const res = await api<{ ok: boolean; started?: boolean; room: RoomView }>(`/api/songs/rooms/${encodeURIComponent(code)}/queue`, {
      method: 'POST',
      body: { songId },
    });
    applyRoomSnapshot(res.room);
    notify(res.started ? `开始播放《${title}》` : `已点歌《${title}》`);
  } catch (error) {
    notify(error instanceof Error ? error.message : '点歌失败，请稍后再试。');
  } finally {
    queueingId.value = '';
  }
}

async function removeQueueItem(item: QueueItem): Promise<void> {
  const code = room.value?.code;
  if (!code || removingItemId.value) return;
  removingItemId.value = item.itemId;
  try {
    const res = await api<{ room: RoomView }>(`/api/songs/rooms/${encodeURIComponent(code)}/queue/${encodeURIComponent(item.itemId)}/remove`, {
      method: 'POST',
      body: {},
    });
    applyRoomSnapshot(res.room);
    notify(item.addedBy.id === meId.value ? '已撤回点歌。' : '已将该曲移出队列。');
  } catch (error) {
    notify(error instanceof Error ? error.message : '撤回失败，请稍后再试。');
  } finally {
    removingItemId.value = '';
  }
}

async function voteSkip(): Promise<void> {
  const code = room.value?.code;
  if (!code || !current.value || skipWait.value) return;
  skipWait.value = true;
  try {
    const res = await api<{ voted: boolean; skipped: boolean; room: RoomView }>(`/api/songs/rooms/${encodeURIComponent(code)}/skip`, {
      method: 'POST',
      body: {},
    });
    applyRoomSnapshot(res.room);
    if (res.skipped) {
      notify('切歌通过，已切到下一首。');
    } else if (res.voted) {
      const data = res.room.skipVote;
      notify(`已同意切歌（${data ? data.voterIds.length : 0}/${data ? data.required : skipRequired.value}）`);
    } else {
      notify('已撤回切歌同意。');
    }
  } catch (error) {
    notify(error instanceof Error ? error.message : '切歌操作失败。');
  } finally {
    skipWait.value = false;
  }
}

function onChatKey(event: KeyboardEvent): void {
  if (event.key === 'Enter' && !event.isComposing) {
    event.preventDefault();
    sendChat();
  }
}

function dispatchSongChat(code: string, text: string, tempId: string): void {
  void api<{ message?: ChatMessage }>(`/api/songs/rooms/${encodeURIComponent(code)}/chat`, {
    method: 'POST',
    body: { text },
  }).then((res) => {
    if (res?.message) reconcileChatMessage(tempId, res.message);
  }).catch((error) => {
    const item = chat.value.find((m) => m.localId === tempId);
    if (item) {
      item.pending = false;
      item.failed = true;
    }
    notify(error instanceof Error ? error.message : '发送失败，请稍后再试。');
  });
}

/** 乐观发送：消息立刻上屏、输入框立刻清空，不被网络请求阻塞 */
function sendChat(): void {
  const text = chatInput.value.trim();
  const code = room.value?.code;
  if (!text || !code || !meId.value) return;
  chatInput.value = '';
  chatTempSeq += 1;
  const tempId = `local-${Date.now()}-${chatTempSeq}`;
  const member = room.value?.members.find((m) => m.id === meId.value);
  const temp: ChatMessage = {
    id: tempId,
    localId: tempId,
    kind: 'user',
    text,
    ts: Date.now(),
    sender: { id: meId.value, nickname: member?.nickname || me.value?.nickname || '我', avatar: member?.avatar || '' },
    pending: true,
  };
  chatIdSet.add(tempId);
  chat.value.push(temp);
  if (chat.value.length > MAX_CHAT) {
    const removed = chat.value.splice(0, chat.value.length - MAX_CHAT);
    for (const old of removed) chatIdSet.delete(old.id);
  }
  void nextTick(() => scrollChatToBottom(true));
  dispatchSongChat(code, text, tempId);
}

function retryChat(msg: ChatMessage): void {
  const code = room.value?.code;
  if (!code || !msg.localId || msg.pending) return;
  const item = chat.value.find((m) => m.localId === msg.localId);
  if (item) {
    item.pending = true;
    item.failed = false;
  }
  dispatchSongChat(code, msg.text, msg.localId);
}

// ---------- 侧栏 / 点歌搜索 ----------
function selectSideTab(tab: 'chat' | 'library' | 'queue'): void {
  sideTab.value = tab;
  if (!isDesktop.value) sideOpen.value = true;
  if (tab === 'chat') {
    unread.value = 0;
    void nextTick(() => scrollChatToBottom(false));
  }
}

function openSide(tab: 'chat' | 'library' | 'queue'): void {
  selectSideTab(tab);
}

function onChatScroll(): void {
  if (isChatVisible.value) unread.value = 0;
}

watch(isChatVisible, (visible) => {
  if (visible) {
    unread.value = 0;
    void nextTick(() => scrollChatToBottom(false));
  }
});

function clearSearch(): void {
  if (searchTimer) window.clearTimeout(searchTimer);
  searchTimer = undefined;
  searchSeq += 1;
  searchQuery.value = '';
  searchResults.value = [];
  searchDone.value = false;
  searching.value = false;
  searchError.value = '';
}

async function runSearch(raw: string): Promise<void> {
  const query = String(raw || '').trim();
  if (!query) return;
  if (searchTimer) window.clearTimeout(searchTimer);
  searchTimer = undefined;
  const seq = ++searchSeq;
  searching.value = true;
  searchDone.value = false;
  searchError.value = '';
  searchResults.value = [];
  let rawItems: SearchItem[] = [];
  let pending = 2;
  let received = false;
  let anySuccess = false;
  let firstError = '';
  const applyItems = (items: SearchItem[]) => {
    if (seq !== searchSeq || !items.length) return;
    received = true;
    rawItems = rawItems.concat(items);
    searchResults.value = mergeSearchResults(rawItems, query);
    searchDone.value = true;
  };
  const finish = () => {
    if (seq !== searchSeq) return;
    pending -= 1;
    if (pending > 0) return;
    searching.value = false;
    rawItems = [];
    if (!received) {
      searchDone.value = true;
      searchResults.value = [];
      searchError.value = anySuccess ? '' : firstError || '搜索失败，请稍后再试。';
    }
  };
  // 服务端聚合（网易云 / 酷狗 / 酷我 + QQ 兜底）与浏览器端 QQ JSONP 并行，谁先回来先展示谁
  void api<{ results: SearchItem[] }>(`/api/songs/search?q=${encodeURIComponent(query)}`)
    .then((res) => {
      if (seq !== searchSeq) return;
      anySuccess = true;
      applyItems(res.results || []);
    })
    .catch((error: unknown) => {
      if (!firstError) firstError = error instanceof Error ? error.message : '';
    })
    .finally(finish);
  void searchQqInBrowser(query)
    .then((items) => {
      if (seq !== searchSeq) return;
      anySuccess = true;
      applyItems(items);
    })
    .catch(() => {
      /* QQ 在境外或网络受限时静默跳过，其它平台结果仍可用 */
    })
    .finally(finish);
}

function quickSearch(term: string): void {
  if (searchQuery.value === term) {
    void runSearch(term);
    return;
  }
  skipSearchWatch = true;
  searchQuery.value = term;
  void runSearch(term);
}

watch(searchQuery, (value) => {
  if (skipSearchWatch) {
    skipSearchWatch = false;
    return;
  }
  if (searchTimer) window.clearTimeout(searchTimer);
  searchTimer = undefined;
  const query = value.trim();
  if (!query) {
    searchSeq += 1;
    searching.value = false;
    searchDone.value = false;
    searchError.value = '';
    searchResults.value = [];
    return;
  }
  searchTimer = window.setTimeout(() => {
    void runSearch(query);
  }, 300);
});

// ---------- 好友邀请 ----------
function friendState(friendId: string): 'inroom' | 'invited' | 'idle' {
  if (room.value?.members.some((member) => member.id === friendId)) return 'inroom';
  if (invitedIds.value.includes(friendId)) return 'invited';
  return 'idle';
}

function toggleFriend(friendId: string): void {
  if (friendState(friendId) !== 'idle') return;
  if (selectedFriendIds.value.includes(friendId)) {
    selectedFriendIds.value = selectedFriendIds.value.filter((id) => id !== friendId);
  } else {
    selectedFriendIds.value = [...selectedFriendIds.value, friendId];
  }
}

async function openInviteModal(): Promise<void> {
  inviteModalOpen.value = true;
  selectedFriendIds.value = [];
  if (friendsLoaded.value || friendsLoading.value) return;
  friendsLoading.value = true;
  try {
    const snap = await api<{ friends: FriendItem[] }>('/api/social/snapshot');
    friends.value = snap.friends || [];
    friendsLoaded.value = true;
  } catch (error) {
    notify(error instanceof Error ? error.message : '读取好友列表失败。');
  } finally {
    friendsLoading.value = false;
  }
}

async function sendInvites(): Promise<void> {
  const code = room.value?.code;
  const ids = selectedFriendIds.value.slice();
  if (!code || !ids.length || inviting.value) return;
  inviting.value = true;
  try {
    const res = await api<{ ok: boolean; invited: number; skipped: { id: string; reason: string }[] }>(`/api/songs/rooms/${encodeURIComponent(code)}/invite`, {
      method: 'POST',
      body: { friendIds: ids },
    });
    invitedIds.value = [...new Set([...invitedIds.value, ...ids])];
    selectedFriendIds.value = [];
    const failed = res.skipped?.length || 0;
    notify(failed ? `已向 ${res.invited} 位好友发出邀请，${failed} 位未能邀请。` : `已向 ${res.invited} 位好友发出邀请。`);
  } catch (error) {
    notify(error instanceof Error ? error.message : '邀请发送失败，请稍后再试。');
  } finally {
    inviting.value = false;
  }
}

// ---------- SSE 实时总线 ----------
let eventSource: EventSource | null = null;

function connectEvents(): void {
  if (eventSource) return;
  sseConnected.value = true;
  const source = new EventSource('/api/songs/events');
  eventSource = source;
  source.onopen = () => {
    sseConnected.value = true;
  };
  source.onerror = () => {
    sseConnected.value = false;
  };
  source.addEventListener('hello', (event) => {
    try {
      const data = JSON.parse((event as MessageEvent).data) as { invites?: InviteItem[] };
      sseConnected.value = true;
      if (Array.isArray(data.invites)) setInvites(data.invites);
    } catch {
      /* ignore malformed event */
    }
  });
  source.addEventListener('invite', (event) => {
    try {
      const data = JSON.parse((event as MessageEvent).data) as { invite: InviteItem };
      if (!data.invite) return;
      mergeInvite(data.invite);
      if (room.value && data.invite.code !== room.value.code) {
        inviteBanner.value = data.invite;
        notify(`${data.invite.from.nickname} 邀请你加入《${data.invite.roomName}》`, 3600);
      } else if (!room.value) {
        notify(`收到 ${data.invite.from.nickname} 的邀请：${data.invite.roomName}`);
      }
    } catch {
      /* ignore malformed event */
    }
  });
  source.addEventListener('state', (event) => {
    try {
      const data = JSON.parse((event as MessageEvent).data) as { code: string; room: RoomView; chat: ChatMessage[] };
      if (!room.value || data.room?.code !== room.value.code) return;
      applyRoomSnapshot(data.room);
      if (Array.isArray(data.chat)) setChat(data.chat);
    } catch {
      /* ignore malformed event */
    }
  });
  source.addEventListener('room', (event) => {
    try {
      const data = JSON.parse((event as MessageEvent).data) as { code: string; room: RoomView };
      if (!room.value || data.room?.code !== room.value.code) return;
      applyRoomSnapshot(data.room);
    } catch {
      /* ignore malformed event */
    }
  });
  source.addEventListener('chat', (event) => {
    try {
      const data = JSON.parse((event as MessageEvent).data) as { code: string; message: ChatMessage };
      if (!room.value || data.code !== room.value.code || !data.message) return;
      appendChatMessage(data.message);
    } catch {
      /* ignore malformed event */
    }
  });
  source.addEventListener('closed', (event) => {
    try {
      const data = JSON.parse((event as MessageEvent).data) as { code: string; reason?: string };
      if (!room.value || data.code !== room.value.code) return;
      const reason = data.reason || '房间已结束。';
      resetRoomLocal();
      try {
        localStorage.removeItem('naige_last_room');
      } catch {
        /* ignore */
      }
      savedRoomCode.value = '';
      void router.replace({ path: '/song' });
      notify(reason, 3200);
    } catch {
      /* ignore malformed event */
    }
  });
  source.onerror = () => {
    sseConnected.value = false;
  };
}

function onMediaChange(event: MediaQueryListEvent): void {
  isDesktop.value = event.matches;
  if (event.matches) sideOpen.value = false;
}

function onVisibilityChange(): void {
  if (!document.hidden) {
    invitesNow.value = Date.now();
    if (room.value) {
      void syncClock().then(() => alignAudio());
    }
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return;
  if (inviteModalOpen.value) {
    inviteModalOpen.value = false;
    return;
  }
  if (!isDesktop.value && sideOpen.value) sideOpen.value = false;
}

// ---------- 生命周期 ----------
let mediaQuery: MediaQueryList | null = null;

onMounted(async () => {
  mediaQuery = window.matchMedia('(min-width: 960px)');
  isDesktop.value = mediaQuery.matches;
  mediaQuery.addEventListener('change', onMediaChange);
  window.addEventListener('keydown', onKeydown);
  document.addEventListener('visibilitychange', onVisibilityChange);

  try {
    savedRoomCode.value = localStorage.getItem('naige_last_room') || '';
  } catch {
    savedRoomCode.value = '';
  }

  rafId = requestAnimationFrame(tick);
  driftTimer = window.setInterval(ensureSyncedAudio, 1100);
  clockTimer = window.setInterval(() => {
    if (room.value) void syncClock();
  }, 60000);
  invitesTimer = window.setInterval(() => {
    invitesNow.value = Date.now();
  }, 15000);

  connectEvents();
  void syncClock();
  void loadInvites();
  await loadCatalog();

  const queryRoomRaw = route.query.room;
  const queryRoom = normalizeCode(typeof queryRoomRaw === 'string' ? queryRoomRaw : Array.isArray(queryRoomRaw) ? queryRoomRaw[0] : '');
  if (queryRoom && queryRoom.length === 5) {
    void joinRoom(queryRoom, { silent: true });
  } else if (route.query.room) {
    void router.replace({ path: '/song' });
  }
});

onUnmounted(() => {
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
  cancelAnimationFrame(rafId);
  if (driftTimer) window.clearInterval(driftTimer);
  if (clockTimer) window.clearInterval(clockTimer);
  if (invitesTimer) window.clearInterval(invitesTimer);
  if (searchTimer) window.clearTimeout(searchTimer);
  localStorageFix();
  mediaQuery?.removeEventListener('change', onMediaChange);
  window.removeEventListener('keydown', onKeydown);
  document.removeEventListener('visibilitychange', onVisibilityChange);
  stopAudio();
});

function localStorageFix(): void {
  try {
    localStorage.setItem('naige_last_room', room.value?.code || savedRoomCode.value || '');
  } catch {
    /* ignore */
  }
}
</script>

<template>
  <div class="ng-page app-page" :class="{ 'ng-in-room': Boolean(room) }">
    <audio
      ref="audioEl"
      class="ng-audio"
      preload="auto"
      @loadedmetadata="onAudioReady"
      @canplay="onAudioReady"
      @play="onAudioPlay"
      @playing="onAudioPlaying"
      @waiting="onAudioWaiting"
      @stalled="onAudioWaiting"
      @error="onAudioError"
    ></audio>

    <!-- ======================= 入口：创建 / 邀请码 / 邀请 ======================= -->
    <template v-if="!room">
      <div class="app-main ng-entry-wrap">
        <header class="ng-entry-head">
          <div class="ng-brand">
            <span class="ng-brand-logo"><AppIcon name="music" :size="26" /></span>
            <div>
              <p class="ng-kicker">NAIGE · 一起听歌</p>
              <h1>奶歌</h1>
            </div>
          </div>
          <p class="ng-slogan">和喜欢的人，听同一首歌。</p>
        </header>

        <section class="ng-entry-hero" aria-label="奶歌特色">
          <div class="ng-hero-copy">
            <span class="ng-hero-tag">实时同步 · 零延迟歌词</span>
            <h2>开一个房间，<br>把耳机分给朋友一半。</h2>
            <p>全网多平台点歌（网易云 / QQ音乐 / 酷狗 / 酷我）+ 奶歌原创精选，全房间同步播放；切歌要过半数同意，歌词跟着旋律滚动，边听边聊。</p>
            <ul class="ng-hero-features">
              <li><AppIcon name="volume" :size="15" /> 全房间同步进度</li>
              <li><AppIcon name="lyrics" :size="15" /> 滚动歌词</li>
              <li><AppIcon name="skip" :size="15" /> 半数同意切歌</li>
              <li><AppIcon name="chat" :size="15" /> 边听边聊</li>
            </ul>
          </div>
          <div class="ng-hero-art" aria-hidden="true">
            <div class="ng-hero-vinyl"><span></span></div>
            <div class="ng-hero-disc"><AppIcon name="music" :size="34" /></div>
            <span class="ng-hero-note note-a"><AppIcon name="music" :size="20" /></span>
            <span class="ng-hero-note note-b"><AppIcon name="music" :size="14" /></span>
          </div>
        </section>

        <div class="ng-entry-grid">
          <article class="ng-card">
            <div class="ng-card-head">
              <span class="ng-card-ic"><AppIcon name="plus" :size="18" /></span>
              <div><h2>创建听歌房间</h2><p>生成专属邀请码，房间只在内存里运行，轻快不卡顿。</p></div>
            </div>
            <label class="ng-label" for="ngRoomName">房间名称（可选）</label>
            <input id="ngRoomName" v-model="roomName" class="nj-input" maxlength="24" placeholder="例如：周五夜听会" autocomplete="off" @keydown.enter.prevent="createRoom">
            <button type="button" class="nj-btn nj-btn-primary ng-block-btn" :disabled="entryBusy === 'create'" @click="createRoom">
              <AppIcon name="music" :size="17" />
              {{ entryBusy === 'create' ? '正在创建…' : '创建房间并开始' }}
            </button>
            <p class="ng-card-foot">当前身份：{{ me?.nickname || me?.username || '领主' }} · 最多 20 人</p>
          </article>

          <article class="ng-card">
            <div class="ng-card-head">
              <span class="ng-card-ic blue"><AppIcon name="link" :size="18" /></span>
              <div><h2>用邀请码加入</h2><p>输入朋友分享的 5 位邀请码，直接进入同一个听歌房间。</p></div>
            </div>
            <label class="ng-label" for="ngJoinCode">邀请码</label>
            <form class="ng-join-row" @submit.prevent="joinRoom(joinCode)">
              <input
                id="ngJoinCode"
                class="nj-input ng-code-input"
                :value="joinCode"
                maxlength="5"
                placeholder="ABC12"
                autocapitalize="characters"
                autocomplete="off"
                spellcheck="false"
                @input="onJoinCodeInput"
              >
              <button type="submit" class="nj-btn nj-btn-primary" :disabled="entryBusy === 'join'">
                {{ entryBusy === 'join' ? '加入中…' : '加入房间' }}
              </button>
            </form>
            <button v-if="savedRoomCode" type="button" class="ng-saved-chip" :disabled="entryBusy === 'join'" @click="joinRoom(savedRoomCode)">
              <AppIcon name="clock" :size="14" /> 继续上次的房间 <b>{{ savedRoomCode }}</b>
            </button>
          </article>
        </div>

        <section class="ng-invites-card" aria-label="收到的邀请">
          <header class="ng-invites-head">
            <h2><AppIcon name="inbox" :size="18" /> 收到的邀请</h2>
            <span v-if="activeInvites.length">{{ activeInvites.length }} 条待处理</span>
          </header>
          <div v-if="activeInvites.length" class="ng-invite-list">
            <div v-for="inv in activeInvites" :key="inv.id" class="ng-invite-item">
              <AppAvatar :name="inv.from.nickname" :avatar="inv.from.avatar" :seed="inv.from.id" :size="42" />
              <div class="ng-invite-info">
                <strong>{{ inv.from.nickname }} 邀请你去《{{ inv.roomName }}》</strong>
                <span>{{ inv.memberCount }} 人在房间 · {{ formatCountdown(inv.expiresAt) }}</span>
              </div>
              <button type="button" class="nj-btn nj-btn-primary ng-btn-sm" :disabled="entryBusy === 'join'" @click="joinRoom(inv.code)">加入</button>
              <button type="button" class="ng-icon-btn subtle" title="忽略邀请" @click="dismissInvite(inv.id)"><AppIcon name="close" :size="16" /></button>
            </div>
          </div>
          <p v-else class="ng-invite-empty">
            <AppIcon name="user-plus" :size="16" />
            <span>好友在房间里点「邀请好友」，邀请会实时出现在这里（10 分钟内有效）。</span>
          </p>
        </section>

        <footer class="app-foot">奶歌 · 奶家世界 · 一起听同一首歌</footer>
      </div>
      <TabBar />
    </template>

    <!-- ======================= 房间 ======================= -->
    <div v-else class="ng-room" :style="roomThemeVars">
      <div class="ng-room-bg" aria-hidden="true"></div>

      <header class="ng-room-head">
        <button type="button" class="ng-head-back" title="离开房间" aria-label="离开房间" @click="leaveRoom">
          <AppIcon name="back" :size="20" />
        </button>
        <div class="ng-room-title">
          <strong>{{ room.name }}</strong>
          <button type="button" class="ng-code-chip" title="点击复制邀请码" @click="copyRoomCode">
            <AppIcon name="copy" :size="12" /> {{ room.code }}
          </button>
        </div>
        <div class="ng-head-right">
          <div class="ng-members" :title="`${room.members.length} 位成员 · ${room.onlineCount} 人在线`">
            <div class="ng-member-stack">
              <span v-for="m in room.members.slice(0, 4)" :key="m.id" class="ng-member-avatar" :class="{ online: m.online }">
                <AppAvatar :name="m.nickname" :avatar="m.avatar" :seed="m.id" :size="28" />
              </span>
              <span v-if="room.members.length > 4" class="ng-member-more">+{{ room.members.length - 4 }}</span>
            </div>
            <span class="ng-online-count"><i></i>{{ room.onlineCount }} 在线</span>
          </div>
          <button type="button" class="nj-btn nj-btn-primary ng-invite-btn" @click="openInviteModal">
            <AppIcon name="user-plus" :size="16" /><span>邀请好友</span>
          </button>
        </div>
      </header>

      <div v-if="inviteBanner && inviteBanner.code !== room.code" class="ng-invite-banner">
        <AppAvatar :name="inviteBanner.from.nickname" :avatar="inviteBanner.from.avatar" :seed="inviteBanner.from.id" :size="28" />
        <span><b>{{ inviteBanner.from.nickname }}</b> 邀请你加入《{{ inviteBanner.roomName }}》</span>
        <button type="button" class="nj-btn nj-btn-primary ng-btn-sm" @click="acceptInviteBanner">去看看</button>
        <button type="button" class="ng-icon-btn subtle" aria-label="忽略" @click="inviteBanner = null"><AppIcon name="close" :size="15" /></button>
      </div>

      <div class="ng-room-body">
        <main class="ng-main">
          <section class="ng-stage" :style="roomThemeVars">
            <div class="ng-cover-wrap" :class="{ spinning: Boolean(current) && audioState !== 'error' }">
              <div class="ng-vinyl" aria-hidden="true"></div>
              <SongCover class="ng-stage-cover" :song="currentMeta" :eager="true" :size="210" show-title />
            </div>
            <div class="ng-now">
              <div class="ng-now-top">
                <span class="ng-now-label">
                  <i class="ng-eq" :class="{ on: Boolean(current) && !audioBlocked && audioState === 'playing' }"><i></i><i></i><i></i><i></i></i>
                  {{ current ? (audioBlocked ? '等待开启声音' : audioState === 'buffering' || audioState === 'loading' ? '缓冲中…' : audioState === 'error' ? '播放异常' : '正在播放') : '等待点歌' }}
                </span>
                <span v-if="currentSongSource" class="ng-src-tag" :class="currentSongSource === 'builtin' ? 'builtin' : currentSongSource">{{ sourceLabel(currentSongSource) }}</span>
                <span v-if="current && currentMeta" class="ng-now-badge" :class="audioState">{{ audioState === 'playing' ? '已同步' : audioState === 'buffering' || audioState === 'loading' ? '缓冲中' : audioState === 'error' ? '播放异常' : audioBlocked ? '待开启声音' : '同步中' }}</span>
              </div>
              <template v-if="currentMeta">
                <h2 class="ng-now-title">{{ currentMeta.title }}</h2>
                <p class="ng-now-artist">{{ currentMeta.artist }}<span v-if="currentMeta.album"> · {{ currentMeta.album }}</span></p>
                <p v-if="current?.requestedBy" class="ng-requested">由 {{ current.requestedBy.nickname }} 点播</p>
              </template>
              <template v-else>
                <h2 class="ng-now-title empty">还没有人在唱歌</h2>
                <p class="ng-now-artist">点一首歌，让整个房间一起听。</p>
              </template>

              <div class="ng-progress-wrap">
                <div class="ng-progress" role="progressbar" :aria-valuenow="Math.round(progressPercent)" aria-valuemin="0" aria-valuemax="100">
                  <div class="ng-progress-fill" :style="{ width: `${progressPercent}%` }"></div>
                </div>
                <div class="ng-times">
                  <span>{{ formatDuration(positionMs) }}</span>
                  <span>{{ formatDuration(currentMeta?.durationMs || current?.durationMs || 0) }}</span>
                </div>
              </div>

              <div class="ng-actions">
                <template v-if="current">
                  <button type="button" class="ng-skip-btn" :class="{ voted: myVoted, busy: skipWait }" :disabled="skipWait" @click="voteSkip">
                    <AppIcon name="skip" :size="18" />
                    <span>{{ myVoted ? '已同意切歌' : '切歌' }}</span>
                    <b>{{ skipVotesCount }}/{{ skipRequired }}</b>
                  </button>
                  <span class="ng-skip-hint">
                    {{ myVoted ? (skipRemaining > 0 ? `还差 ${skipRemaining} 人同意` : '即将切歌…') : `在线 ${room.onlineCount} 人 · 半数（${skipRequired} 人）同意即可切歌` }}
                  </span>
                </template>
                <template v-else>
                  <button type="button" class="nj-btn nj-btn-primary" @click="libSource = 'online'; openSide('library')">
                    <AppIcon name="music" :size="16" /> 去点歌
                  </button>
                  <span class="ng-skip-hint">点歌后自动开始播放，全房间同步。</span>
                </template>
                <button v-if="audioBlocked" type="button" class="ng-unlock-btn" @click="unlockAudio">
                  <AppIcon name="volume" :size="16" /> 点击开启声音
                </button>
                <span v-if="!sseConnected" class="ng-reconnecting">连接中断，正在重连…</span>
              </div>
            </div>
          </section>

          <section class="ng-lyrics-card">
            <header class="ng-lyrics-head">
              <h3><AppIcon name="lyrics" :size="16" /> 歌词</h3>
              <span v-if="currentMeta">{{ currentMeta.title }} · {{ currentMeta.artist }}</span>
            </header>
            <div ref="lyricsBox" class="ng-lyrics">
              <template v-if="currentMeta">
                <div v-if="lyricsLoading && !currentLyrics.length" class="ng-lyrics-empty small">歌词加载中…</div>
                <div v-else-if="lyricsFailed && !currentLyrics.length" class="ng-lyrics-empty small">歌词暂时加载失败，音乐不受影响。</div>
                <div v-else-if="!currentLyrics.length" class="ng-lyrics-empty small">♪ 纯音乐 / 暂无歌词，安静听一会儿吧。</div>
                <template v-else>
                  <p
                    v-for="(line, index) in currentLyrics"
                    :key="`${current?.songId || ''}:${index}`"
                    class="ng-lyric-line"
                    :class="{ active: index === activeLyricIndex, passed: index < activeLyricIndex }"
                  >{{ line.text }}</p>
                  <div class="ng-lyrics-tail" aria-hidden="true"></div>
                </template>
              </template>
              <div v-else class="ng-lyrics-empty">
                <span class="ng-lyrics-empty-ic"><AppIcon name="music" :size="26" /></span>
                <strong>歌词会跟着音乐一起走</strong>
                <p>点一首歌，这里会同步显示滚动歌词。</p>
              </div>
            </div>
          </section>
        </main>

        <div v-if="sideOpen" class="ng-side-backdrop" @click="sideOpen = false"></div>
        <aside class="ng-side" :class="{ open: sideOpen }">
          <div class="ng-side-head">
            <div class="ng-side-tabs" role="tablist">
              <button type="button" role="tab" :aria-selected="sideTab === 'chat'" :class="{ active: sideTab === 'chat' }" @click="selectSideTab('chat')">
                <AppIcon name="chat" :size="16" /> 聊天
                <i v-if="unread" class="ng-tab-badge">{{ unread > 99 ? '99+' : unread }}</i>
              </button>
              <button type="button" role="tab" :aria-selected="sideTab === 'library'" :class="{ active: sideTab === 'library' }" @click="selectSideTab('library')">
                <AppIcon name="music" :size="16" /> 点歌
              </button>
              <button type="button" role="tab" :aria-selected="sideTab === 'queue'" :class="{ active: sideTab === 'queue' }" @click="selectSideTab('queue')">
                <AppIcon name="queue" :size="16" /> 队列
                <i v-if="room.queue.length" class="ng-tab-count">{{ room.queue.length }}</i>
              </button>
            </div>
            <button type="button" class="ng-sheet-close" aria-label="收起面板" @click="sideOpen = false"><AppIcon name="close" :size="18" /></button>
          </div>

          <!-- 聊天 -->
          <div v-show="sideTab === 'chat'" class="ng-side-panel ng-chat-panel">
            <div ref="chatBox" class="ng-chat-list" @scroll.passive="onChatScroll">
              <div v-if="!chat.length" class="ng-panel-empty">
                <span class="ng-panel-empty-ic"><AppIcon name="chat" :size="22" /></span>
                <strong>房间里还没有人说话</strong>
                <p>打个招呼，或者聊聊正在听的这首歌。</p>
              </div>
              <template v-for="msg in chat" :key="msg.id">
                <div v-if="msg.kind === 'system'" class="ng-chat-system">{{ msg.text }}</div>
                <div v-else class="ng-chat-row" :class="{ me: msg.sender?.id === meId, pending: msg.pending, failed: msg.failed }">
                  <AppAvatar :name="msg.sender?.nickname || ''" :avatar="msg.sender?.avatar || ''" :seed="msg.sender?.id || ''" :size="28" />
                  <div class="ng-chat-col">
                    <div class="ng-chat-meta"><span>{{ msg.sender?.nickname }}</span><time>{{ formatChatTime(msg.ts) }}</time></div>
                    <div class="ng-chat-bubble" :class="{ pending: msg.pending, failed: msg.failed }">{{ msg.text }}</div>
                    <button v-if="msg.failed" type="button" class="ng-chat-retry" @click="retryChat(msg)">发送失败 · 点击重发</button>
                  </div>
                </div>
              </template>
            </div>
            <div class="ng-chat-composer">
              <input v-model="chatInput" type="text" maxlength="200" placeholder="聊点什么…" autocomplete="off" enterkeyhint="send" @keydown="onChatKey">
              <button type="button" class="ng-send-btn" :disabled="!chatInput.trim()" aria-label="发送消息" @click="sendChat">
                <AppIcon name="send" :size="18" />
              </button>
            </div>
            <p class="ng-chat-note">聊天只保留在当前房间内存中，房间结束后自动清空。</p>
          </div>

          <!-- 点歌 -->
          <div v-show="sideTab === 'library'" class="ng-side-panel ng-library-panel">
            <div class="ng-lib-tabs">
              <button type="button" :class="{ active: libSource === 'online' }" @click="libSource = 'online'">全网点歌</button>
              <button type="button" :class="{ active: libSource === 'builtin' }" @click="libSource = 'builtin'">奶歌精选</button>
            </div>
            <template v-if="libSource === 'online'">
              <form class="ng-search" @submit.prevent="runSearch(searchQuery)">
                <AppIcon name="search" :size="16" />
                <input v-model="searchQuery" type="search" maxlength="60" placeholder="搜歌名 / 歌手 / 专辑…" autocomplete="off" enterkeyhint="search">
                <button v-if="searchQuery" type="button" class="ng-search-clear" aria-label="清空搜索" @click="clearSearch"><AppIcon name="close" :size="13" /></button>
                <button type="submit" class="ng-search-btn" :disabled="searching || !searchQuery.trim()">{{ searching ? '…' : '搜索' }}</button>
              </form>
              <div v-if="searchResults.length" class="ng-song-list">
                <div v-for="item in searchResults" :key="item.id" class="ng-song-row">
                  <SongCover :song="item" :size="44" />
                  <div class="ng-song-meta">
                    <strong class="ng-song-title"><span>{{ item.title }}</span><i class="ng-src-chip" :class="item.source">{{ sourceLabel(item.source) }}</i><i v-if="!item.playable" class="ng-vip-chip">VIP</i></strong>
                    <span>{{ item.artist }}<em v-if="item.album"> · {{ item.album }}</em></span>
                  </div>
                  <span class="ng-song-dur">{{ formatDuration(item.durationMs) }}</span>
                  <button
                    type="button"
                    class="ng-add-btn"
                    :class="{ queued: isInQueue(item.id), disabled: !item.playable }"
                    :disabled="isInQueue(item.id) || queueingId === item.id"
                    :title="!item.playable ? '平台标注为 VIP，点歌会自动寻找同歌手可播放的完整版本' : ''"
                    @click="queueTrack(item.id, item.title)"
                  >{{ queueingId === item.id ? '…' : isInQueue(item.id) ? (current?.songId === item.id ? '播放中' : '已点') : '点歌' }}</button>
                </div>
                <div v-if="searching" class="ng-search-more">正在补充其他平台结果…</div>
              </div>
              <div v-else-if="searching" class="ng-panel-empty small">正在搜索网易云 / QQ音乐 / 酷狗 / 酷我曲库…</div>
              <div v-else-if="searchError" class="ng-panel-empty error">
                <p>{{ searchError }}</p>
                <button type="button" class="nj-btn nj-btn-soft ng-btn-sm" @click="runSearch(searchQuery)">重试</button>
              </div>
              <div v-else-if="searchDone" class="ng-panel-empty small">没有找到相关歌曲，换个关键词试试。</div>
              <div v-else class="ng-search-hints">
                <p>试试搜这些</p>
                <div class="ng-chip-row">
                  <button v-for="term in HOT_TERMS" :key="term" type="button" @click="quickSearch(term)">{{ term }}</button>
                </div>
                <p class="ng-lib-note">聚合网易云 / QQ音乐 / 酷狗 / 酷我四个平台搜索，仅供在线试听；标 VIP 的曲目点歌时会自动寻找同歌手可播放的完整版本。</p>
              </div>
            </template>
            <template v-else>
              <p class="ng-lib-note builtin">奶歌原创机内伴奏 · 本地加载秒开不卡顿，与在线曲目一样参与同步播放、歌词与切歌投票。</p>
              <div class="ng-song-list">
                <div v-for="song in catalog" :key="song.id" class="ng-song-row">
                  <SongCover :song="song" :size="44" />
                  <div class="ng-song-meta">
                    <strong>{{ song.title }}</strong>
                    <span>{{ song.artist }} · {{ song.album }}</span>
                  </div>
                  <span class="ng-song-dur">{{ formatDuration(song.durationMs) }}</span>
                  <button
                    type="button"
                    class="ng-add-btn"
                    :class="{ queued: isInQueue(song.id) }"
                    :disabled="isInQueue(song.id) || queueingId === song.id"
                    @click="queueTrack(song.id, song.title)"
                  >{{ queueingId === song.id ? '…' : isInQueue(song.id) ? (current?.songId === song.id ? '播放中' : '已点') : '点歌' }}</button>
                </div>
              </div>
            </template>
          </div>

          <!-- 队列 -->
          <div v-show="sideTab === 'queue'" class="ng-side-panel ng-queue-panel">
            <div v-if="currentMeta || room.queue.length" class="ng-queue-scroll">
              <div v-if="current && currentMeta" class="ng-now-mini">
                <span class="ng-now-mini-label">正在播放</span>
                <SongCover :song="currentMeta" :size="40" />
                <div class="ng-song-meta">
                  <strong>{{ currentMeta.title }}</strong>
                  <span>{{ currentMeta.artist }}</span>
                </div>
                <span class="ng-song-dur">{{ formatDuration(currentMeta.durationMs) }}</span>
              </div>
              <div v-if="room.queue.length" class="ng-queue-head"><strong>接下来播放</strong><span>{{ room.queue.length }} 首</span></div>
              <div v-if="!room.queue.length" class="ng-panel-empty small">
                队列空空的，去点首歌吧。
                <button type="button" class="nj-btn nj-btn-soft ng-btn-sm" @click="libSource = 'online'; selectSideTab('library')">去点歌</button>
              </div>
              <div v-else class="ng-queue-list">
                <div v-for="(item, index) in room.queue" :key="item.itemId" class="ng-queue-row">
                  <span class="ng-queue-index">{{ index + 1 }}</span>
                  <SongCover :song="item" :size="38" />
                  <div class="ng-song-meta">
                    <strong>{{ item.title }}</strong>
                    <span>{{ item.artist }} · {{ item.addedBy.nickname }} 点播</span>
                  </div>
                  <span class="ng-song-dur">{{ formatDuration(item.durationMs) }}</span>
                  <button
                    v-if="item.addedBy.id === meId || room.hostId === meId"
                    type="button"
                    class="ng-remove-btn"
                    title="撤回点歌"
                    :disabled="removingItemId === item.itemId"
                    @click="removeQueueItem(item)"
                  ><AppIcon name="trash" :size="15" /></button>
                </div>
              </div>
            </div>
            <div v-else class="ng-panel-empty">队列是空的，点一首歌开始今晚的听歌会吧。</div>
          </div>
        </aside>
      </div>

      <nav class="ng-mobile-dock" aria-label="房间面板">
        <button type="button" :class="{ active: !sideOpen }" @click="sideOpen = false">
          <AppIcon name="lyrics" :size="20" /><span>歌词</span>
        </button>
        <button type="button" :class="{ active: sideOpen && sideTab === 'chat' }" @click="openSide('chat')">
          <AppIcon name="chat" :size="20" /><span>聊天</span>
          <i v-if="unread" class="ng-dock-badge">{{ unread > 99 ? '99+' : unread }}</i>
        </button>
        <button type="button" :class="{ active: sideOpen && sideTab === 'library' }" @click="openSide('library')">
          <AppIcon name="music" :size="20" /><span>点歌</span>
        </button>
        <button type="button" :class="{ active: sideOpen && sideTab === 'queue' }" @click="openSide('queue')">
          <AppIcon name="queue" :size="20" /><span>队列</span>
          <i v-if="room.queue.length" class="ng-dock-count">{{ room.queue.length }}</i>
        </button>
      </nav>
    </div>

    <!-- 邀请好友弹层 -->
    <div v-if="room && inviteModalOpen" class="nj-sheet-mask" @click.self="inviteModalOpen = false">
      <div class="nj-sheet ng-invite-sheet" role="dialog" aria-modal="true" aria-label="邀请好友">
        <header class="nj-sheet-head">
          <div><h3>邀请好友来听歌</h3><p>好友会在「奶歌」页实时收到邀请，10 分钟内有效。</p></div>
          <button type="button" class="nj-sheet-close" aria-label="关闭" @click="inviteModalOpen = false"><AppIcon name="close" :size="18" /></button>
        </header>
        <div class="nj-sheet-body">
          <div class="ng-invite-box">
            <div class="ng-invite-line">
              <span>邀请码</span>
              <b class="ng-invite-code">{{ room.code }}</b>
              <button type="button" class="nj-btn nj-btn-soft ng-btn-sm" @click="copyRoomCode">复制</button>
            </div>
            <div class="ng-invite-line">
              <span>邀请链接</span>
              <b class="ng-invite-link">{{ inviteLink }}</b>
              <button type="button" class="nj-btn nj-btn-soft ng-btn-sm" @click="copyInviteLink">复制</button>
            </div>
          </div>

          <div class="ng-friends-head">
            <strong>好友列表</strong>
            <span v-if="friends.length">已选 {{ selectedFriendIds.length }} 人</span>
          </div>
          <div v-if="friendsLoading" class="ng-panel-empty small">正在读取好友…</div>
          <div v-else-if="!friends.length" class="ng-panel-empty small">
            还没有好友，可以直接复制上面的邀请码 / 链接发给朋友，或先去
            <RouterLink to="/chat" class="ng-text-link">聊天页</RouterLink> 添加好友。
          </div>
          <div v-else class="ng-friend-list">
            <button
              v-for="friend in friends"
              :key="friend.id"
              type="button"
              class="ng-friend-row"
              :class="{ selected: selectedFriendIds.includes(friend.id), done: friendState(friend.id) !== 'idle' }"
              :disabled="friendState(friend.id) !== 'idle'"
              @click="toggleFriend(friend.id)"
            >
              <AppAvatar :name="friend.nickname || friend.username || ''" :avatar="friend.avatar" :seed="friend.id" :size="36" />
              <span class="ng-friend-name">{{ friend.nickname || friend.username }}</span>
              <span class="ng-friend-state">
                {{ friendState(friend.id) === 'inroom' ? '已在房间' : friendState(friend.id) === 'invited' ? '已邀请' : selectedFriendIds.includes(friend.id) ? '已选择' : '邀请' }}
              </span>
              <span v-if="selectedFriendIds.includes(friend.id)" class="ng-friend-check"><AppIcon name="check" :size="14" :stroke="2.4" /></span>
            </button>
          </div>
        </div>
        <footer class="nj-sheet-foot">
          <button type="button" class="nj-btn nj-btn-ghost" @click="inviteModalOpen = false">关闭</button>
          <button type="button" class="nj-btn nj-btn-primary" :disabled="!selectedFriendIds.length || inviting" @click="sendInvites">
            {{ inviting ? '发送中…' : `发送邀请${selectedFriendIds.length ? `（${selectedFriendIds.length}）` : ''}` }}
          </button>
        </footer>
      </div>
    </div>

    <transition name="nj-toast-fade">
      <div v-if="toast" class="nj-toast">{{ toast }}</div>
    </transition>
  </div>
</template>
