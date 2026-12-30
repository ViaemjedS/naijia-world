const $ = (selector, root = document) => root.querySelector(selector);

// ---------- Opening CG（按需加载：未点击前不下载视频与样式） ----------
const CG_VIDEOS = [
  { file: 'kling_20261229_作品__0_2秒_开场立势_4717_0.mp4', chapter: '序章 · 立势', title: '四门并起', subtitle: '王座空悬，四门各立旗号 · 古卷自此启封' },
  { file: 'kling_20261229_作品_开始梨_鼠_牛_奶龙_4668_0.mp4', chapter: '序章 · 聚首', title: '四门聚首', subtitle: '梨、鼠、牛、奶龙各怀雄心 · 共同入席' },
];

let cgCssPromise = null;
function loadCgCss() {
  if (cgCssPromise) return cgCssPromise;
  cgCssPromise = new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/cg.css';
    link.onload = resolve;
    link.onerror = resolve;
    document.head.appendChild(link);
  });
  return cgCssPromise;
}

function setupCg() {
  const overlay = $('#cgOverlay');
  const video = $('#cgVideo');
  const screen = $('#cgScreen');
  if (!overlay || !video || !screen) return null;
  let closed = true;
  let fallbackTried = false;
  const soundBtn = $('#cgSoundBtn');
  const soundLabel = $('#cgSoundLabel');
  const progress = $('#cgProgress');
  const loading = $('#cgLoading');
  const tapPlay = $('#cgTapPlay');
  const chapter = $('#cgChapter');
  const title = $('#cgTitle');
  const sub = $('#cgSubheading');

  const fitScreen = () => {
    const ratio = video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 16 / 9;
    const narrow = window.innerWidth <= 860;
    const maxW = Math.min(window.innerWidth - (narrow ? 28 : 96), 1120);
    const maxH = narrow ? Math.max(200, Math.min(window.innerHeight * 0.5, 460)) : Math.min(window.innerHeight * 0.58, 600);
    let w = maxW;
    let h = w / ratio;
    if (h > maxH) { h = maxH; w = h * ratio; }
    screen.style.width = `${Math.round(w)}px`;
    screen.style.height = `${Math.round(h)}px`;
  };
  const syncSoundUI = () => {
    if (!soundBtn) return;
    soundBtn.classList.toggle('is-muted', video.muted);
    soundBtn.setAttribute('aria-pressed', String(!video.muted));
    if (soundLabel) soundLabel.textContent = video.muted ? '开启声音' : '静音';
  };
  const showTapPlay = () => {
    loading?.classList.add('hidden');
    tapPlay?.classList.remove('hidden');
  };
  const closeCg = (reason = 'skip') => {
    if (closed) return;
    closed = true;
    overlay.dataset.closedBy = reason;
    overlay.classList.add('is-leaving');
    try { video.pause(); } catch { /* ignore */ }
    setTimeout(() => {
      overlay.classList.add('hidden');
      overlay.classList.remove('is-leaving');
      document.body.classList.remove('cg-open');
      try { video.removeAttribute('src'); video.load(); } catch { /* ignore */ }
    }, 480);
  };
  const setContent = (item) => {
    if (chapter) chapter.textContent = item.chapter;
    if (title) title.textContent = item.title;
    if (sub) sub.textContent = item.subtitle;
  };
  const loadEntry = (index) => {
    const item = CG_VIDEOS[index];
    overlay.dataset.videoIndex = String(index);
    overlay.dataset.videoFile = item.file;
    setContent(item);
    video.src = `/assets/video/${encodeURIComponent(item.file)}`;
    video.load();
  };
  const tryPlay = async () => {
    try {
      await video.play();
    } catch (error) {
      if (error?.name === 'AbortError') return;
      if (!video.muted) {
        video.muted = true;
        syncSoundUI();
        try { await video.play(); } catch { showTapPlay(); }
      } else {
        showTapPlay();
      }
    }
  };

  video.addEventListener('loadedmetadata', fitScreen);
  video.addEventListener('playing', () => {
    loading?.classList.add('hidden');
    tapPlay?.classList.add('hidden');
    overlay.classList.add('is-playing');
  });
  video.addEventListener('timeupdate', () => {
    if (progress && Number.isFinite(video.duration) && video.duration > 0) {
      progress.style.width = `${Math.min(100, Math.max(0, (video.currentTime / video.duration) * 100))}%`;
    }
  });
  video.addEventListener('ended', () => closeCg('ended'));
  video.addEventListener('error', () => {
    if (closed) return;
    if (!fallbackTried) {
      fallbackTried = true;
      const current = Number(overlay.dataset.videoIndex || 0);
      loadEntry((current + 1) % CG_VIDEOS.length);
      tryPlay();
      return;
    }
    closeCg('error');
  });

  soundBtn?.addEventListener('click', () => {
    video.muted = !video.muted;
    syncSoundUI();
    if (video.paused && !closed) video.play().catch(showTapPlay);
  });
  $('#cgSkipBtn')?.addEventListener('click', () => closeCg('skip'));
  tapPlay?.addEventListener('click', () => {
    video.muted = false;
    syncSoundUI();
    video.play().catch(() => {
      video.muted = true;
      syncSoundUI();
      video.play().catch(() => {});
    });
  });
  window.addEventListener('keydown', (event) => {
    if (!closed && event.key === 'Escape') closeCg('skip');
  });
  window.addEventListener('resize', fitScreen);
  document.addEventListener('visibilitychange', () => {
    if (closed) return;
    if (document.hidden) {
      try { video.pause(); } catch { /* ignore */ }
    } else if (video.paused) {
      tryPlay();
    }
  });

  const open = () => {
    if (!closed) return;
    closed = false;
    fallbackTried = false;
    overlay.dataset.ready = '1';
    overlay.classList.remove('hidden', 'is-leaving', 'is-playing');
    document.body.classList.add('cg-open');
    if (progress) progress.style.width = '0%';
    loading?.classList.remove('hidden');
    tapPlay?.classList.add('hidden');
    const pick = Math.floor(Math.random() * CG_VIDEOS.length);
    loadEntry(pick);
    syncSoundUI();
    fitScreen();
    tryPlay();
  };
  return { open };
}

const initialRoom = new URLSearchParams(location.search).get('room');
if (initialRoom) {
  location.replace(`/game.html${location.search}${location.hash}`);
} else {
  const openBtn = $('#cgOpenBtn');
  let controller = null;
  let opening = false;
  const openCg = async () => {
    if (opening) return;
    opening = true;
    try {
      if (!controller) {
        await loadCgCss();
        controller = setupCg();
      }
      controller?.open();
    } finally {
      opening = false;
    }
  };
  if (openBtn) {
    openBtn.addEventListener('click', openCg);
    // 鼠标悬停/聚焦时只预取 8KB 样式，不加载视频
    const warm = () => { loadCgCss(); };
    openBtn.addEventListener('pointerenter', warm, { once: true });
    openBtn.addEventListener('focus', warm, { once: true });
    openBtn.addEventListener('touchstart', warm, { once: true, passive: true });
  }
  window.__openPortalCg = openCg;
}
