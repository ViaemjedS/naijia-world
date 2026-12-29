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
  const ok = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; if (typeof el.click === 'function') el.click(); else el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })); return true; })()`);
  if (!ok) throw new Error(`找不到可点击元素: ${selector}`);
  await sleep(240);
}
async function skipCg() {
  await waitFor(`(() => { const overlay = document.querySelector('#cgOverlay'); return !overlay || overlay.classList.contains('hidden') || overlay.dataset.ready === '1'; })()`, 8000);
  await evaluate(`(() => { const overlay = document.querySelector('#cgOverlay'); const button = document.querySelector('#cgSkipBtn'); if (overlay && !overlay.classList.contains('hidden') && button) button.click(); return true; })()`);
  await waitFor(`!document.querySelector('#cgOverlay') || document.querySelector('#cgOverlay').classList.contains('hidden')`, 6000);
  await sleep(260);
}
async function type(selector, value) {
  await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
}
async function viewport(width, height, mobile = false) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile, screenWidth: width, screenHeight: height });
  await send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: mobile ? 5 : 1 });
  await sleep(420);
}
async function screenshot(name) {
  const result = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
  fs.mkdirSync('docs/screenshots', { recursive: true });
  fs.writeFileSync(`docs/screenshots/${name}`, Buffer.from(result.data, 'base64'));
  console.log(`截图已保存: docs/screenshots/${name}`);
}

// ---------- 桌面首页 ----------
await viewport(1440, 960, false);
await send('Page.navigate', { url: 'http://localhost:4173/game.html' });
await waitFor(`document.querySelector('#homeName')`);
await evaluate(`localStorage.clear(); sessionStorage.clear()`);
await send('Page.reload', { ignoreCache: true });
await waitFor(`document.querySelector('#homeName')`);
await skipCg();
await waitFor(`document.fonts.status === 'loaded'`, 6000).catch(() => {});
await sleep(1100);
errors.length = 0;
await screenshot('v2-home-desktop.png');
const homeDesktop = await evaluate(`(() => ({ overflowX: document.documentElement.scrollWidth - innerWidth, overflowY: document.documentElement.scrollHeight - innerHeight, crests: document.querySelectorAll('.showcase-crest .ic').length, engr: (() => { const i = document.querySelector('.hero-visual-img'); return { src: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0, w: Math.round(i.getBoundingClientRect().width) }; })() }))()`);
console.log('桌面首页指标:', JSON.stringify(homeDesktop));

// ---------- 手机首页 ----------
await viewport(390, 844, true);
await send('Page.reload', { ignoreCache: true });
await waitFor(`document.querySelector('#homeName')`);
await skipCg();
await sleep(900);
await screenshot('v2-home-mobile.png');
const homeMobile = await evaluate(`(() => ({ overflowX: document.documentElement.scrollWidth - innerWidth, h1Font: getComputedStyle(document.querySelector('.hero-copy h1')).fontFamily.split(',')[0], crests: document.querySelectorAll('.showcase-crest .ic').length }))()`);
console.log('手机首页指标:', JSON.stringify(homeMobile));
if (homeMobile.overflowX !== 0 || homeMobile.crests !== 4) throw new Error('手机首页布局或纹章异常');

// ---------- 大厅 ----------
await type('#homeName', '布丁骑士');
await click('[data-action="quick-demo"]');
await waitFor(`document.querySelector('.lobby-shell')`);
await sleep(650);
await screenshot('v2-lobby-mobile.png');
const lobbyState = await evaluate(`(() => ({ crests: document.querySelectorAll('.faction-option-crest .ic').length, seats: document.querySelectorAll('.seat-card').length, overflowX: document.documentElement.scrollWidth - innerWidth }))()`);
console.log('大厅指标:', JSON.stringify(lobbyState));

// ---------- 手机对局（默认纯地图） ----------
await click('[data-action="pick-faction"][data-faction="dragon"]');
await waitFor(`!document.querySelector('[data-action="start-game"]')?.disabled`);
await click('[data-action="start-game"]');
await waitFor(`!document.querySelector('#gameScreen').classList.contains('hidden') && document.querySelector('#mapSvg [data-node-id]')`);
await sleep(2600);
await screenshot('v2-game-mobile.png');
const mobileGame = await evaluate(`(() => {
  const top = document.querySelector('.game-topbar').getBoundingClientRect();
  const map = document.querySelector('.map-panel').getBoundingClientRect();
  const wrap = document.querySelector('#mapWrap');
  const dock = document.querySelector('#commandDock').getBoundingClientRect();
  const panel = document.querySelector('.command-panel').getBoundingClientRect();
  return {
    viewport: [innerWidth, innerHeight],
    overflowX: document.documentElement.scrollWidth - innerWidth,
    overflowY: document.documentElement.scrollHeight - innerHeight,
    topbarH: Math.round(top.height),
    map: { h: Math.round(map.height) },
    dockH: Math.round(dock.height),
    drawerClosed: !document.querySelector('#gameScreen').classList.contains('drawer-open') && (panel.top >= innerHeight - 4 || panel.left >= innerWidth - 4),
    mapScroll: { clientW: wrap.clientWidth, scrollW: wrap.scrollWidth, clientH: wrap.clientHeight, scrollH: wrap.scrollHeight },
    deployBtnsVisible: [...document.querySelectorAll('.panel-content .action-btn')].filter(b => { const r = b.getBoundingClientRect(); return r.width > 0 && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight; }).length,
    crests: document.querySelectorAll('.player-chip .chip-avatar .ic').length,
    dockFits: dock.left >= 0 && dock.right <= innerWidth + 1,
  };
})()`);
console.log('手机对局指标:', JSON.stringify(mobileGame));
if (mobileGame.overflowX !== 0 || mobileGame.overflowY !== 0) throw new Error('手机对局存在页面溢出');
if (!mobileGame.drawerClosed || mobileGame.deployBtnsVisible !== 0) throw new Error('初始状态应仅显示地图，部署面板需点击据点后出现');
if (mobileGame.topbarH > 92 || mobileGame.dockH > 60) throw new Error('手机顶栏或底栏仍偏厚');
if (!mobileGame.dockFits) throw new Error('手机底栏超出屏幕宽度');

// ---------- 点击据点展开部署 ----------
await click('#mapSvg [data-node-id="21"]');
await waitFor(`document.querySelector('#gameScreen').classList.contains('drawer-open')`);
await sleep(450);
await screenshot('v2-game-mobile-drawer.png');
const drawerState = await evaluate(`(() => {
  const panel = document.querySelector('.command-panel').getBoundingClientRect();
  return {
    top: Math.round(panel.top), h: Math.round(panel.height),
    within: panel.top >= 0 && panel.bottom <= innerHeight + 1,
    title: document.querySelector('#drawerTitle')?.textContent,
    actions: [...document.querySelectorAll('.panel-content .action-btn')].filter(b => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top < innerHeight && r.bottom > 0; }).length,
    tabs: document.querySelectorAll('.command-tabs button').length,
  };
})()`);
console.log('手机部署抽屉:', JSON.stringify(drawerState));
if (!drawerState.within || drawerState.actions < 3) throw new Error('手机部署抽屉异常');
await click('[data-action="close-drawer"]');
await waitFor(`!document.querySelector('#gameScreen').classList.contains('drawer-open')`);

// ---------- 底栏打开手牌 ----------
await click('.command-dock [data-action="switch-tab"][data-tab="tactics"]');
await waitFor(`document.querySelectorAll('.tactics-list .tactic-card').length === 2`);
await sleep(450);
await screenshot('v2-game-mobile-tactics.png');
const tacticsState = await evaluate(`(() => ({ cards: document.querySelectorAll('.tactics-list .tactic-card').length, icons: [...document.querySelectorAll('.tactic-card-icon .ic')].filter(i => i.getBoundingClientRect().width > 8).length }))()`);
console.log('手机手牌页:', JSON.stringify(tacticsState));
await click('[data-action="close-drawer"]');
await waitFor(`!document.querySelector('#gameScreen').classList.contains('drawer-open')`);

// ---------- 规则弹窗 ----------
await click('[data-action="open-rules"]');
await waitFor(`document.querySelector('.modal-card')`);
await sleep(420);
await screenshot('v2-rules-mobile.png');
const rulesState = await evaluate(`(() => ({ crests: document.querySelectorAll('.rule-faction-crest .ic').length, zodiac: document.querySelectorAll('.rule-zodiac-card').length, overflowX: document.documentElement.scrollWidth - innerWidth }))()`);
console.log('规则弹窗:', JSON.stringify(rulesState));
await click('[data-action="close-modal"]');
await waitFor(`!document.querySelector('.modal-card')`);

// ---------- 桌面对局 ----------
await viewport(1440, 960, false);
await sleep(600);
await screenshot('v2-game-desktop.png');
const desktopGame = await evaluate(`(() => {
  const wrap = document.querySelector('#mapWrap').getBoundingClientRect();
  const panel = document.querySelector('.command-panel').getBoundingClientRect();
  return { overflowX: document.documentElement.scrollWidth - innerWidth, map: { w: Math.round(wrap.width), h: Math.round(wrap.height) }, drawerClosed: panel.left >= innerWidth - 4, dockH: Math.round(document.querySelector('#commandDock').getBoundingClientRect().height) };
})()`);
console.log('桌面对局指标:', JSON.stringify(desktopGame));
if (desktopGame.overflowX !== 0 || !desktopGame.drawerClosed || desktopGame.map.w < 1000 || desktopGame.map.h < 650) throw new Error('桌面对局布局异常');
await click('#mapSvg [data-node-id="21"]');
await waitFor(`document.querySelector('#gameScreen').classList.contains('drawer-open')`);
await sleep(450);
await screenshot('v2-game-desktop-drawer.png');
await click('[data-action="close-drawer"]');
await waitFor(`!document.querySelector('#gameScreen').classList.contains('drawer-open')`);

// ---------- 360 小屏 ----------
await viewport(360, 800, true);
await sleep(500);
await screenshot('v2-game-mobile-360.png');
const smallGame = await evaluate(`(() => {
  const dock = document.querySelector('#commandDock').getBoundingClientRect();
  const buttons = [...document.querySelectorAll('.command-dock button')].map(b => b.getBoundingClientRect());
  return { overflowX: document.documentElement.scrollWidth - innerWidth, overflowY: document.documentElement.scrollHeight - innerHeight, dockFits: dock.right <= innerWidth + 1 && buttons.every(b => b.right <= innerWidth + 1 && b.width > 20), dockH: Math.round(dock.height) };
})()`);
console.log('360px 小屏指标:', JSON.stringify(smallGame));
if (smallGame.overflowX !== 0 || smallGame.overflowY !== 0 || !smallGame.dockFits) throw new Error('360px 小屏布局异常');

console.log('浏览器错误:', JSON.stringify(errors));
if (errors.length) process.exitCode = 1;
ws.close();