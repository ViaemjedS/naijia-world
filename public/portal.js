const $ = (selector, root = document) => root.querySelector(selector);

// ---------- Opening CG ----------
const CG_VIDEOS = [
  { file: 'kling_20261229_作品__0_2秒_开场立势_4717_0.mp4', chapter: '序章 · 立势', title: '四门并起', subtitle: '王座空悬，四门各立旗号 · 古卷自此启封' },
  { file: 'kling_20261229_作品_开始梨_鼠_牛_奶龙_4668_0.mp4', chapter: '序章 · 聚首', title: '四门聚首', subtitle: '梨、鼠、牛、奶龙各怀雄心 · 共同入席' },
];

function initCgOverlay() {
  const overlay = $('#cgOverlay');
  const video = $('#cgVideo');
  const screen = $('#cgScreen');
  if (!overlay || !video || !screen) return;
  let closed = false;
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
      document.body.classList.remove('cg-open');
      try { video.removeAttribute('src'); video.load(); } catch { /* ignore */ }
    }, 480);
  };
  const setContent = (item) => {
    if (chapter) chapter.textContent = item.chapter;
    if (title) title.textContent = item.title;
    if (sub) sub.textContent = item.subtitle;
  };
  const pick = Math.floor(Math.random() * CG_VIDEOS.length);
  const entry = CG_VIDEOS[pick];
  overlay.dataset.videoIndex = String(pick);
  overlay.dataset.videoFile = entry.file;
  setContent(entry);
  overlay.classList.remove('hidden');
  document.body.classList.add('cg-open');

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
  const loadEntry = (index) => {
    const item = CG_VIDEOS[index];
    overlay.dataset.videoIndex = String(index);
    overlay.dataset.videoFile = item.file;
    setContent(item);
    video.src = `/assets/video/${encodeURIComponent(item.file)}`;
    video.load();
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
      loadEntry((pick + 1) % CG_VIDEOS.length);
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

  overlay.dataset.ready = '1';
  loadEntry(pick);
  syncSoundUI();
  fitScreen();
  tryPlay();
}

const initialRoom = new URLSearchParams(location.search).get('room');
if (initialRoom) {
  location.replace(`/game.html${location.search}${location.hash}`);
} else {
  initCgOverlay();
}
