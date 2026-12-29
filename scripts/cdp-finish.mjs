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
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false, screenWidth: 1440, screenHeight: 960 });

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
  await sleep(180);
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
async function screenshot(name) {
  const result = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  fs.writeFileSync(name, Buffer.from(result.data, 'base64'));
  console.log(`截图已保存: ${name}`);
}

await send('Page.navigate', { url: 'http://localhost:4173/game.html' });
await waitFor(`document.querySelector('#homeName')`);
await evaluate(`localStorage.clear(); sessionStorage.clear()`);
await send('Page.reload', { ignoreCache: true });
await waitFor(`document.querySelector('#homeName')`);
await skipCg();
await sleep(750);
errors.length = 0;
await type('#homeName', '观战领主');
await click('[data-action="set-home-count"][data-count="2"]');
await click('[data-action="quick-demo"]');
await waitFor(`document.querySelector('.lobby-shell')`);
await click('[data-action="pick-faction"][data-faction="dragon"]');
await waitFor(`!document.querySelector('[data-action="start-game"]')?.disabled`);
await click('[data-action="start-game"]');
await waitFor(`!document.querySelector('#gameScreen').classList.contains('hidden')`);
await sleep(650);

let guard = 0;
while (guard < 18) {
  guard += 1;
  if (await evaluate(`Boolean(document.querySelector('.result-card'))`)) break;
  const before = await evaluate(`document.querySelector('#roundPill')?.innerText || ''`);
  const canSkip = await evaluate(`(() => { const b = document.querySelector('.dock-submit'); if (!b || b.disabled) return false; b.click(); return true; })()`);
  if (!canSkip) {
    await sleep(500);
    continue;
  }
  const start = Date.now();
  while (Date.now() - start < 8000) {
    const done = await evaluate(`Boolean(document.querySelector('.result-card')) || (document.querySelector('#roundPill')?.innerText || '') !== ${JSON.stringify(before)}`);
    if (done) break;
    await sleep(100);
  }
  await sleep(250);
}

await waitFor(`document.querySelector('.result-card')`, 6000);
await sleep(350);
await screenshot('game-result.png');
const resultState = await evaluate(`(() => ({
  title: document.querySelector('.result-banner h2')?.innerText,
  reason: document.querySelector('.result-kicker')?.innerText,
  rows: document.querySelectorAll('.score-table tbody tr').length,
  hasRematch: Boolean(document.querySelector('[data-action="rematch"]')),
  hasClose: Boolean(document.querySelector('[data-action="close-result"]'))
}))()`);
console.log('结算界面状态:', JSON.stringify(resultState));

await click('[data-action="close-result"]');
await waitFor(`!document.querySelector('.result-card')`);
await waitFor(`document.querySelector('[data-action="reopen-result"]')`);
await click('[data-action="reopen-result"]');
await waitFor(`document.querySelector('[data-action="rematch"]')`);
await click('[data-action="rematch"]');
await waitFor(`document.querySelector('.lobby-shell')`);
console.log('结算弹窗、重新打开与“再来一局”流程通过。');
console.log('浏览器错误:', JSON.stringify(errors));
if (errors.length) process.exitCode = 1;
ws.close();
