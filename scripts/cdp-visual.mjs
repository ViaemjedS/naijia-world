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
async function waitFor(expression, timeout = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await evaluate(`Boolean(${expression})`)) return;
    await sleep(100);
  }
  throw new Error(`等待条件超时: ${expression}`);
}
async function click(selector) {
  const ok = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; if (typeof el.click === 'function') el.click(); else el.dispatchEvent(new MouseEvent('click', { bubbles: true, view: window })); return true; })()`);
  if (!ok) throw new Error(`找不到可点击元素: ${selector}`);
  await sleep(220);
}
async function type(selector, value) {
  await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
}
async function viewport(width, height, mobile = false) {
  await send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile,
    screenWidth: width, screenHeight: height,
  });
  await send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: mobile ? 5 : 1 });
  await sleep(350);
}
async function screenshot(name) {
  const result = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
  fs.mkdirSync('docs/screenshots', { recursive: true });
  fs.writeFileSync(`docs/screenshots/${name}`, Buffer.from(result.data, 'base64'));
  console.log(`截图已保存: docs/screenshots/${name}`);
}

await viewport(1440, 960, false);
await send('Page.navigate', { url: 'http://localhost:4173/' });
await waitFor(`document.querySelector('#homeName')`);
await evaluate(`localStorage.clear(); sessionStorage.clear()`);
await send('Page.reload', { ignoreCache: true });
await waitFor(`document.querySelector('#homeName')`);
await sleep(900);
errors.length = 0;
await screenshot('v2-home-desktop.png');

await viewport(390, 844, true);
await send('Page.reload', { ignoreCache: true });
await waitFor(`document.querySelector('#homeName')`);
await sleep(800);
await screenshot('v2-home-mobile.png');
const homeMetrics = await evaluate(`(() => ({
  overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  heroArt: (() => { const r = document.querySelector('.hero-visual-card').getBoundingClientRect(); return {w: Math.round(r.width), h: Math.round(r.height)}; })(),
  visualLoaded: document.querySelector('.hero-visual-img').complete && document.querySelector('.hero-visual-img').naturalWidth > 0
}))()`);
console.log('手机首页指标:', JSON.stringify(homeMetrics));

await type('#homeName', '布丁骑士');
await click('[data-action="quick-demo"]');
await waitFor(`document.querySelector('.lobby-shell')`);
await sleep(600);
await screenshot('v2-lobby-mobile.png');

await click('[data-action="pick-faction"][data-faction="dragon"]');
await waitFor(`!document.querySelector('[data-action="start-game"]')?.disabled`);
await click('[data-action="start-game"]');
await waitFor(`!document.querySelector('#gameScreen').classList.contains('hidden') && document.querySelector('#mapSvg [data-node-id]')`);
await sleep(3100);
await screenshot('v2-game-mobile.png');

const mobileGame = await evaluate(`(() => {
  const top = document.querySelector('.game-topbar').getBoundingClientRect();
  const map = document.querySelector('.map-panel').getBoundingClientRect();
  const panel = document.querySelector('.command-panel').getBoundingClientRect();
  const wrap = document.querySelector('#mapWrap');
  return {
    viewport: [innerWidth, innerHeight],
    overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    bodyOverflowY: document.documentElement.scrollHeight - innerHeight,
    topbar: {top: Math.round(top.top), bottom: Math.round(top.bottom)},
    map: {top: Math.round(map.top), bottom: Math.round(map.bottom), h: Math.round(map.height)},
    panel: {top: Math.round(panel.top), bottom: Math.round(panel.bottom), h: Math.round(panel.height)},
    mapScroll: {client: wrap.clientWidth, scroll: wrap.scrollWidth, left: Math.round(wrap.scrollLeft)},
    selected: document.querySelector('.node-group.selected')?.dataset.nodeId,
    actionsVisible: [...document.querySelectorAll('.action-btn')].filter(b => { const r = b.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; }).length,
    images: [...document.querySelectorAll('img')].map(i => ({src: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0})),
  };
})()`);
console.log('手机对局指标:', JSON.stringify(mobileGame));

await click('[data-action="open-rules"]');
await waitFor(`document.querySelector('.modal-card')`);
await sleep(350);
await screenshot('v2-rules-mobile.png');
await click('[data-action="close-modal"]');

await viewport(1440, 960, false);
await sleep(350);
await screenshot('v2-game-desktop.png');

const desktopGame = await evaluate(`(() => ({
  overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  map: (() => { const r = document.querySelector('#mapWrap').getBoundingClientRect(); return {w: Math.round(r.width), h: Math.round(r.height)}; })(),
  panel: (() => { const r = document.querySelector('.command-panel').getBoundingClientRect(); return {w: Math.round(r.width), h: Math.round(r.height)}; })()
}))()`);
console.log('桌面对局指标:', JSON.stringify(desktopGame));

await viewport(360, 800, true);
await sleep(350);
await screenshot('v2-game-mobile-360.png');
const smallGame = await evaluate(`(() => ({
  viewport: [innerWidth, innerHeight],
  overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  bodyOverflowY: document.documentElement.scrollHeight - innerHeight,
  brandCopyVisible: getComputedStyle(document.querySelector('.mini-brand .brand-copy')).display !== 'none',
  panel: (() => { const r = document.querySelector('.command-panel').getBoundingClientRect(); return {top: Math.round(r.top), bottom: Math.round(r.bottom)}; })(),
}))()`);
console.log('360px 小屏指标:', JSON.stringify(smallGame));
console.log('浏览器错误:', JSON.stringify(errors));
if (errors.length) process.exitCode = 1;
ws.close();
