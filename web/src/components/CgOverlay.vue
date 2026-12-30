<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import '../styles/fonts-portal.css';
import '../styles/cg.css';

interface CgEntry {
  file: string;
  chapter: string;
  title: string;
  subtitle: string;
}

const CG_VIDEOS: CgEntry[] = [
  { file: 'kling_20261229_作品__0_2秒_开场立势_4717_0.mp4', chapter: '序章 · 立势', title: '四门并起', subtitle: '王座空悬，四门各立旗号 · 古卷自此启封' },
  { file: 'kling_20261229_作品_开始梨_鼠_牛_奶龙_4668_0.mp4', chapter: '序章 · 聚首', title: '四门聚首', subtitle: '梨、鼠、牛、奶龙各怀雄心 · 共同入席' },
];

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ (e: 'close'): void }>();

const cgLeaving = ref(false);
const cgPlaying = ref(false);
const cgLoading = ref(true);
const cgShowTap = ref(false);
const cgMuted = ref(false);
const cgProgress = ref(0);
const cgIndex = ref(0);
const videoEl = ref<HTMLVideoElement | null>(null);
const screenEl = ref<HTMLElement | null>(null);

const current = computed(() => CG_VIDEOS[cgIndex.value] || CG_VIDEOS[0]);

let opening = false;
let fallbackTried = false;
let closeTimer: number | undefined;

function fitScreen(): void {
  const video = videoEl.value;
  const screen = screenEl.value;
  if (!video || !screen) return;
  const ratio = video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 16 / 9;
  const narrow = window.innerWidth <= 860;
  const maxW = Math.min(window.innerWidth - (narrow ? 28 : 96), 1120);
  const maxH = narrow ? Math.max(200, Math.min(window.innerHeight * 0.5, 460)) : Math.min(window.innerHeight * 0.58, 600);
  let w = maxW;
  let h = w / ratio;
  if (h > maxH) { h = maxH; w = h * ratio; }
  screen.style.width = `${Math.round(w)}px`;
  screen.style.height = `${Math.round(h)}px`;
}

function showTapPlay(): void {
  cgLoading.value = false;
  cgShowTap.value = true;
}

async function tryPlay(): Promise<void> {
  const video = videoEl.value;
  if (!video) return;
  try {
    await video.play();
  } catch (error) {
    if ((error as { name?: string })?.name === 'AbortError') return;
    if (!video.muted) {
      video.muted = true;
      cgMuted.value = true;
      try {
        await video.play();
      } catch {
        showTapPlay();
      }
    } else {
      showTapPlay();
    }
  }
}

function loadEntry(index: number): void {
  cgIndex.value = index;
  const video = videoEl.value;
  if (!video) return;
  video.src = `/assets/video/${encodeURIComponent(CG_VIDEOS[index].file)}`;
  video.load();
}

function cleanupVideo(): void {
  const el = videoEl.value;
  if (!el) return;
  try { el.pause(); } catch { /* ignore */ }
  try {
    el.removeAttribute('src');
    el.load();
  } catch { /* ignore */ }
}

function closeCg(): void {
  if (!props.open || cgLeaving.value) return;
  cgLeaving.value = true;
  const video = videoEl.value;
  try { video?.pause(); } catch { /* ignore */ }
  window.clearTimeout(closeTimer);
  closeTimer = window.setTimeout(() => {
    cgLeaving.value = false;
    cgPlaying.value = false;
    document.body.classList.remove('cg-open');
    cleanupVideo();
    emit('close');
  }, 480);
}

async function start(): Promise<void> {
  if (opening) return;
  opening = true;
  try {
    fallbackTried = false;
    cgLeaving.value = false;
    cgPlaying.value = false;
    cgLoading.value = true;
    cgShowTap.value = false;
    cgProgress.value = 0;
    document.body.classList.add('cg-open');
    await nextTick();
    loadEntry(Math.floor(Math.random() * CG_VIDEOS.length));
    fitScreen();
    await tryPlay();
  } finally {
    opening = false;
  }
}

watch(() => props.open, (open) => {
  if (open) {
    void start();
    return;
  }
  window.clearTimeout(closeTimer);
  cgLeaving.value = false;
  cgPlaying.value = false;
  document.body.classList.remove('cg-open');
  cleanupVideo();
});

function onPlaying(): void {
  cgLoading.value = false;
  cgShowTap.value = false;
  cgPlaying.value = true;
}

function onTimeUpdate(): void {
  const video = videoEl.value;
  if (!video) return;
  if (Number.isFinite(video.duration) && video.duration > 0) {
    cgProgress.value = Math.min(100, Math.max(0, (video.currentTime / video.duration) * 100));
  }
}

function onVideoError(): void {
  if (!props.open) return;
  if (!fallbackTried) {
    fallbackTried = true;
    loadEntry((cgIndex.value + 1) % CG_VIDEOS.length);
    void tryPlay();
    return;
  }
  closeCg();
}

function toggleSound(): void {
  const video = videoEl.value;
  if (!video) return;
  video.muted = !video.muted;
  cgMuted.value = video.muted;
  if (video.paused && props.open) video.play().catch(showTapPlay);
}

function tapPlay(): void {
  const video = videoEl.value;
  if (!video) return;
  video.muted = false;
  cgMuted.value = false;
  video.play().catch(() => {
    video.muted = true;
    cgMuted.value = true;
    video.play().catch(() => undefined);
  });
}

function onKeydown(event: KeyboardEvent): void {
  if (props.open && event.key === 'Escape') closeCg();
}

function onResize(): void {
  fitScreen();
}

function onVisibilityChange(): void {
  if (!props.open) return;
  const video = videoEl.value;
  if (!video) return;
  if (document.hidden) {
    try { video.pause(); } catch { /* ignore */ }
  } else if (video.paused) {
    void tryPlay();
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown);
  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', onVisibilityChange);
  if (props.open) void start();
});

onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown);
  window.removeEventListener('resize', onResize);
  document.removeEventListener('visibilitychange', onVisibilityChange);
  window.clearTimeout(closeTimer);
  document.body.classList.remove('cg-open');
  cleanupVideo();
});
</script>

<template>
  <div class="cg-theme">
    <div
      id="cgOverlay"
      class="cg-overlay"
      :class="{ hidden: !open, 'is-leaving': cgLeaving, 'is-playing': cgPlaying }"
      role="dialog"
      aria-modal="true"
      aria-label="开场序章"
    >
      <div class="cg-stage">
        <header class="cg-head">
          <span class="cg-seal" aria-hidden="true"><svg class="ic"><use href="/assets/portal-icons.svg#i-dragon-head" /></svg></span>
          <span class="cg-kicker">奶家世界 · 序章</span>
          <h2 class="cg-heading">古卷启封</h2>
          <p class="cg-subheading">{{ current.subtitle }}</p>
        </header>
        <div ref="screenEl" class="cg-screen">
          <video
            ref="videoEl"
            class="cg-video"
            playsinline
            preload="none"
            poster="/assets/art/venice-1500.webp"
            @loadedmetadata="fitScreen"
            @playing="onPlaying"
            @timeupdate="onTimeUpdate"
            @ended="closeCg"
            @error="onVideoError"
          ></video>
          <div class="cg-vignette" aria-hidden="true"></div>
          <div class="cg-loading" :class="{ hidden: !cgLoading }"><span></span>古卷展开中…</div>
          <div class="cg-caption" aria-hidden="true">
            <span>{{ current.chapter }}</span>
            <strong>{{ current.title }}</strong>
          </div>
          <button type="button" class="cg-tap-play" :class="{ hidden: !cgShowTap }" @click="tapPlay">点击播放序章</button>
        </div>
        <footer class="cg-foot">
          <div class="cg-progress" aria-hidden="true"><i :style="{ width: `${cgProgress}%` }"></i></div>
          <div class="cg-actions">
            <button type="button" class="cg-btn cg-sound" :class="{ 'is-muted': cgMuted }" :aria-pressed="!cgMuted ? 'true' : 'false'" @click="toggleSound">
              <svg class="ic cg-ic-on" aria-hidden="true" viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4zm11.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zm-2.5-8v2.1a6.5 6.5 0 0 1 0 11.8V20a8.5 8.5 0 0 0 0-16z" /></svg>
              <svg class="ic cg-ic-off" aria-hidden="true" viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4zm11.4 3 2.6-2.6-1.4-1.4-2.6 2.6-2.6-2.6-1.4 1.4 2.6 2.6-2.6 2.6 1.4 1.4 2.6-2.6 2.6 2.6 1.4-1.4-2.6-2.6z" /></svg>
              <span>{{ cgMuted ? '开启声音' : '静音' }}</span>
            </button>
            <span class="cg-hint">按 Esc 也可跳过</span>
            <button type="button" class="cg-btn cg-skip" @click="closeCg">跳过序章 <span aria-hidden="true">›</span></button>
          </div>
        </footer>
      </div>
    </div>
  </div>
</template>

<style>
.cg-theme {
  --grain: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='140'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='140' height='140' filter='url(%23n)' opacity='0.55'/%3E%3C/svg%3E");
  --display: "ZCOOL XiaoWei", "Noto Serif SC", "Songti SC", "STSong", "SimSun", serif;
  --brush: "Ma Shan Zheng", "ZCOOL XiaoWei", "STKaiti", "KaiTi", serif;
}
</style>
