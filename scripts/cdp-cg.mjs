import fs from 'node:fs';

const targets = await (await fetch('http://127.0.0.1:9222/json')).json();
const target = targets.find((item) => item.type === 'page' && item.url.startsWith('http://localhost:4173'));
if (!target) throw new Error('没有找到游戏页面调试目标');
const ws = new WebSocket(target.webSocketDebuggerUrl);
const pending = new Map();
const errors = [];
let seq = 0;
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id) {
    const item = pending.get(msg.id);
    if (!item) return;
    pending.delete(msg.id);
    msg.error ? item.reject(new Error(msg.error.message)) : item.resolve(msg.result);
    return;
  }
  if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.text || 'Runtime exception');
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(msg.params.args.map((a) => a.value || a.description).join(' '));
  if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') errors.push(`${msg.params.entry.url || ''} ${msg.params.entry.text}`.trim());
});
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true });
  ws.addEventListener('error', reject, { once: true });
});
await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(expression, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await evaluate(`Boolean(${expression})`)) return;
    await sleep(120);
  }
  throw new Error(`等待条件超时: ${expression}`);
}
async function click(selector) {
  const ok = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`);
  if (!ok) throw new Error(`找不到可点击元素: ${selector}`);
  await sleep(160);
}
async function viewport(width, height, mobile = false) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile, screenWidth: width, screenHeight: height });
  await send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: mobile ? 5 : 1 });
  await sleep(300);
}
async function screenshot(name) {
  const result = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
  fs.mkdirSync('docs/screenshots', { recursive: true });
  fs.writeFileSync(`docs/screenshots/${name}`, Buffer.from(result.data, 'base64'));
  console.log(`截图已保存: docs/screenshots/${name}`);
}

const playingExpr = `(() => { const o = document.querySelector('#cgOverlay'); const v = document.querySelector('#cgVideo'); return o && !o.classList.contains('hidden') && !o.classList.contains('is-leaving') && !v.paused && v.readyState >= 2 && v.currentTime > 0.05; })()`;

await viewport(1440, 960, false);
await send('Page.navigate', { url: 'http://localhost:4173/' });
await waitFor(`document.querySelector('#cgOverlay') && document.querySelector('#cgVideo')`);
await waitFor(playingExpr, 20000);
await sleep(700);
errors.length = 0;
await screenshot('cg-desktop.png');

const cgState = await evaluate(`(() => {
  const o = document.querySelector('#cgOverlay');
  const v = document.querySelector('#cgVideo');
  const s = document.querySelector('#cgScreen').getBoundingClientRect();
  const skip = document.querySelector('#cgSkipBtn').getBoundingClientRect();
  return {
    index: Number(o.dataset.videoIndex),
    file: o.dataset.videoFile,
    src: decodeURIComponent(v.currentSrc.split('/').pop()),
    playing: !v.paused,
    muted: v.muted,
    currentTime: Number(v.currentTime.toFixed(2)),
    duration: Number(v.duration.toFixed(2)),
    size: [v.videoWidth, v.videoHeight],
    screen: [Math.round(s.width), Math.round(s.height)],
    skipInView: skip.top >= 0 && skip.bottom <= innerHeight && skip.left >= 0 && skip.right <= innerWidth,
    bodyLocked: document.body.classList.contains('cg-open'),
    overlayOverflow: document.documentElement.scrollWidth - innerWidth,
  };
})()`);
console.log('CG 自动播放状态:', JSON.stringify(cgState));
if (!cgState.playing || cgState.currentTime <= 0 || cgState.duration < 5) throw new Error('CG 没有自动播放');
if (![0, 1].includes(cgState.index) || !cgState.skipInView || !cgState.bodyLocked) throw new Error('CG 布局或随机选片状态异常');

const rangeCheck = await evaluate(`(async () => {
  const files = ['kling_20261229_作品__0_2秒_开场立势_4717_0.mp4', 'kling_20261229_作品_开始梨_鼠_牛_奶龙_4668_0.mp4'];
  const out = [];
  for (const file of files) {
    const res = await fetch('/assets/video/' + encodeURIComponent(file), { headers: { Range: 'bytes=0-1023' } });
    out.push({ file, status: res.status, range: res.headers.get('content-range'), type: res.headers.get('content-type'), bytes: (await res.arrayBuffer()).byteLength });
  }
  return out;
})()`);
console.log('视频分段响应:', JSON.stringify(rangeCheck));
if (rangeCheck.some((item) => item.status !== 206 || item.bytes !== 1024 || item.type !== 'video/mp4')) throw new Error('视频 Range 响应异常');

const otherIndex = 1 - cgState.index;
const otherMeta = await evaluate(`new Promise((resolve) => {
  const files = ['kling_20261229_作品__0_2秒_开场立势_4717_0.mp4', 'kling_20261229_作品_开始梨_鼠_牛_奶龙_4668_0.mp4'];
  const v = document.createElement('video');
  v.muted = true; v.preload = 'metadata';
  v.src = '/assets/video/' + encodeURIComponent(files[${otherIndex}]);
  const done = (value) => { try { v.removeAttribute('src'); v.load(); } catch {} resolve(value); };
  v.addEventListener('loadedmetadata', () => done({ ok: true, size: [v.videoWidth, v.videoHeight], duration: Number(v.duration.toFixed(2)) }), { once: true });
  v.addEventListener('error', () => done({ ok: false }), { once: true });
  setTimeout(() => done({ ok: false, timeout: true }), 12000);
})`);
console.log('另一段视频元数据:', JSON.stringify(otherMeta));
if (!otherMeta.ok) throw new Error('两段视频中存在无法加载的文件');

// 测试跳过按钮
await click('#cgSkipBtn');
await waitFor(`document.querySelector('#cgOverlay').classList.contains('hidden')`, 4000);
const skipped = await evaluate(`(() => ({ hidden: document.querySelector('#cgOverlay').classList.contains('hidden'), leaving: document.querySelector('#cgOverlay').classList.contains('is-leaving'), closedBy: document.querySelector('#cgOverlay').dataset.closedBy, videoPaused: document.querySelector('#cgVideo').paused, bodyLocked: document.body.classList.contains('cg-open'), homeVisible: !document.querySelector('#homeScreen').classList.contains('hidden') }))()`);
console.log('跳过 CG 后状态:', JSON.stringify(skipped));
if (!skipped.hidden || !skipped.videoPaused || skipped.bodyLocked) throw new Error('跳过 CG 后未正确收起或未暂停视频');

// 测试播放结束自动关闭 + 再次随机选片
await send('Page.reload', { ignoreCache: true });
await waitFor(playingExpr, 20000);
const secondPick = await evaluate(`Number(document.querySelector('#cgOverlay').dataset.videoIndex)`);
console.log('二次打开随机索引:', secondPick);
if (![0, 1].includes(secondPick)) throw new Error('随机选片异常');
await evaluate(`(() => { const v = document.querySelector('#cgVideo'); v.currentTime = Math.max(0, v.duration - 0.35); })()`);
await waitFor(`document.querySelector('#cgOverlay').classList.contains('hidden')`, 8000);
const endedState = await evaluate(`document.querySelector('#cgOverlay').dataset.closedBy`);
console.log('播放自然结束关闭方式:', endedState);
if (endedState !== 'ended') throw new Error('视频结束后没有自动关闭 CG');

// 多次重载记录随机结果
const picks = [secondPick];
for (let i = 0; i < 4; i += 1) {
  await send('Page.reload', { ignoreCache: true });
  await waitFor(`document.querySelector('#cgOverlay') && document.querySelector('#cgVideo') && document.querySelector('#cgOverlay').dataset.videoIndex !== undefined`, 10000);
  picks.push(await evaluate(`Number(document.querySelector('#cgOverlay').dataset.videoIndex)`));
  await click('#cgSkipBtn');
  await waitFor(`document.querySelector('#cgOverlay').classList.contains('hidden')`, 4000);
}
console.log('连续打开随机索引序列:', JSON.stringify(picks));
if (picks.some((n) => ![0, 1].includes(n))) throw new Error('随机索引越界');

// 手机端 CG 适配
await viewport(390, 844, true);
await send('Page.reload', { ignoreCache: true });
await waitFor(playingExpr, 20000);
await sleep(600);
await screenshot('cg-mobile.png');
const mobileState = await evaluate(`(() => {
  const s = document.querySelector('#cgScreen').getBoundingClientRect();
  const skip = document.querySelector('#cgSkipBtn').getBoundingClientRect();
  const sound = document.querySelector('#cgSoundBtn').getBoundingClientRect();
  const overlay = document.querySelector('#cgOverlay');
  return {
    viewport: [innerWidth, innerHeight],
    screen: { x: Math.round(s.left), y: Math.round(s.top), w: Math.round(s.width), h: Math.round(s.height) },
    skipInView: skip.top >= 0 && skip.bottom <= innerHeight + 1 && skip.left >= 0 && skip.right <= innerWidth + 1,
    soundInView: sound.top >= 0 && sound.bottom <= innerHeight + 1 && sound.left >= 0 && sound.right <= innerWidth + 1,
    overflowX: document.documentElement.scrollWidth - innerWidth,
    playing: !document.querySelector('#cgVideo').paused,
  };
})()`);
console.log('手机端 CG 指标:', JSON.stringify(mobileState));
if (!mobileState.skipInView || !mobileState.soundInView || mobileState.overflowX !== 0 || !mobileState.playing) throw new Error('手机端 CG 适配异常');
if (mobileState.screen.x < 0 || mobileState.screen.x + mobileState.screen.w > mobileState.viewport[0] + 1) throw new Error('手机端 CG 画面超出屏幕');
await click('#cgSkipBtn');
await waitFor(`document.querySelector('#cgOverlay').classList.contains('hidden')`, 4000);

console.log('浏览器错误:', JSON.stringify(errors));
if (errors.length) process.exitCode = 1;
ws.close();