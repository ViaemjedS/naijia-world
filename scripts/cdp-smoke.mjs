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
  const message = JSON.parse(event.data);
  if (message.id) {
    const item = pending.get(message.id);
    if (!item) return;
    pending.delete(message.id);
    if (message.error) item.reject(new Error(message.error.message));
    else item.resolve(message.result);
    return;
  }
  if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.text || 'Runtime exception');
  if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') errors.push(message.params.args.map((a) => a.value || a.description).join(' '));
  if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') errors.push(`${message.params.entry.url || ''} ${message.params.entry.text}`.trim());
});

await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true });
  ws.addEventListener('error', reject, { once: true });
});
await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false, screenWidth: 1440, screenHeight: 960 });

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(expression, timeout = 9000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await evaluate(`Boolean(${expression})`)) return;
    await sleep(100);
  }
  throw new Error(`等待条件超时: ${expression}`);
}
async function click(selector) {
  const found = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; if (typeof el.click === 'function') el.click(); else el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })); return true; })()`);
  if (!found) throw new Error(`找不到可点击元素: ${selector}`);
  await sleep(160);
}
async function skipCg() {
  await waitFor(`(() => { const overlay = document.querySelector('#cgOverlay'); return !overlay || overlay.classList.contains('hidden') || overlay.dataset.ready === '1'; })()`, 8000);
  await evaluate(`(() => { const overlay = document.querySelector('#cgOverlay'); const button = document.querySelector('#cgSkipBtn'); if (overlay && !overlay.classList.contains('hidden') && button) button.click(); return true; })()`);
  await waitFor(`!document.querySelector('#cgOverlay') || document.querySelector('#cgOverlay').classList.contains('hidden')`, 6000);
  await sleep(260);
}
async function type(selector, value) {
  const found = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  if (!found) throw new Error(`找不到输入框: ${selector}`);
}
async function screenshot(name) {
  const result = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
  fs.writeFileSync(name, Buffer.from(result.data, 'base64'));
  console.log(`截图已保存: ${name}`);
}

await send('Page.navigate', { url: 'http://localhost:4173/game.html' });
await waitFor(`document.querySelector('#homeName')`);
await evaluate(`localStorage.clear(); sessionStorage.clear()`);
await send('Page.reload', { ignoreCache: true });
await waitFor(`document.querySelector('#homeName')`);
await skipCg();
await sleep(800);
errors.length = 0;

await type('#homeName', '布丁骑士');
await click('[data-action="quick-demo"]');
await waitFor(`document.querySelector('.lobby-shell')`);
await sleep(450);
await screenshot('lobby-check.png');

await click('[data-action="pick-faction"][data-faction="dragon"]');
await waitFor(`!document.querySelector('[data-action="start-game"]')?.disabled`);
await click('[data-action="start-game"]');
await waitFor(`!document.querySelector('#gameScreen').classList.contains('hidden') && document.querySelector('#mapSvg [data-node-id]')`);
await sleep(800);
await screenshot('game-start.png');

const gameState = await evaluate(`(() => ({
  round: document.querySelector('#roundPill')?.innerText,
  nodes: document.querySelectorAll('#mapSvg [data-node-id]').length,
  selected: document.querySelector('#mapSvg .node-group.selected')?.dataset.nodeId,
  actions: [...document.querySelectorAll('.action-btn')].map(b => ({ text: b.innerText.split('\\n')[0], disabled: b.disabled })),
  overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  mapRect: (() => { const r = document.querySelector('#mapSvg').getBoundingClientRect(); return {w: Math.round(r.width), h: Math.round(r.height)}; })()
}))()`);
console.log('首回合界面状态:', JSON.stringify(gameState));

// 接受 AI 在本回合派来的使者提议（如果存在）。
const hasProposalToggle = await evaluate(`Boolean(document.querySelector('[data-action="toggle-proposals"]'))`);
if (hasProposalToggle) await click('[data-action="toggle-proposals"]');
const accepted = await evaluate(`(() => { const b = document.querySelector('[data-action="respond-proposal"][data-accept="1"]'); if (!b) return false; b.click(); return true; })()`);
if (accepted) await sleep(350);

// 点击首都据点，展开部署抽屉并在首都招募 2 兵。
await click('#mapSvg [data-node-id="21"]');
await waitFor(`document.querySelector('#gameScreen').classList.contains('drawer-open')`);
await click('[data-action="add-recruit"][data-node="21"]');
await waitFor(`document.querySelector('.draft-summary-toggle')?.textContent.includes('已安排 1 项')`);

// 选择蜜泉村，派 3 兵占领西境粮仓（该方向没有 AI 会同时争夺）。
await click('[data-node-id="14"]');
await click('[data-action="begin-move"][data-node="14"]');
await waitFor(`document.querySelectorAll('#mapSvg .node-group.targetable').length > 0`);
await click('[data-node-id="12"]');
await waitFor(`!document.querySelector('#troopPicker').classList.contains('hidden')`);
await click('[data-action="confirm-move"]');
await waitFor(`document.querySelector('.draft-summary-toggle')?.textContent.includes('已安排 2 项')`);

// 选择霜叶村，建造奶站。
await click('[data-node-id="13"]');
await click('[data-action="add-build"][data-node="13"]');
await waitFor(`document.querySelector('.draft-summary-toggle')?.textContent.includes('已安排 3 项')`);
await click('[data-action="toggle-draft"]');
await waitFor(`document.querySelectorAll('.draft-item').length === 3`);
await screenshot('game-deploy.png');
await click('[data-action="toggle-draft"]');
await waitFor(`document.querySelectorAll('.draft-item').length === 0`);

// 派出使者界面检查。
await click('[data-action="open-envoy"]');
await waitFor(`document.querySelector('#envoyTarget')`);
await screenshot('envoy-modal.png');
await click('[data-action="close-modal"]');

await click('.dock-submit');
await waitFor(`document.querySelector('#roundPill')?.innerText.includes('第 2/')`);
if (await evaluate(`Boolean(document.querySelector('.round-summary-card'))`)) {
  await click('.round-summary-actions [data-action="close-modal"]');
  await waitFor(`!document.querySelector('.round-summary-card')`);
}
await sleep(900);
await screenshot('game-round2.png');

const round2 = await evaluate(`(() => ({
  round: document.querySelector('#roundPill')?.innerText,
  food: document.querySelector('.resource-hero .metric b')?.innerText,
  selected: document.querySelector('#mapSvg .node-group.selected')?.dataset.nodeId,
  ownedByYou: document.querySelectorAll('#mapSvg .node-group').length,
  logPreview: [...document.querySelectorAll('.log-entry')].slice(0, 3).map(x => x.innerText),
  draftItems: document.querySelectorAll('.draft-item').length
}))()`);
console.log('第二回合界面状态:', JSON.stringify(round2));
console.log('浏览器错误:', JSON.stringify(errors));

if (errors.length) process.exitCode = 1;
ws.close();
