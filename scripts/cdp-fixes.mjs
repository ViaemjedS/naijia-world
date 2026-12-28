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
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true, screenWidth: 390, screenHeight: 844 });
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });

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
async function type(selector, value) {
  await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
}
async function screenshot(name) {
  const result = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
  fs.writeFileSync(name, Buffer.from(result.data, 'base64'));
  console.log(`截图已保存: ${name}`);
}
async function touchDrag(fromX, y, toX, steps = 10) {
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: fromX, y, id: 1, radiusX: 1, radiusY: 1, force: 1 }] });
  for (let i = 1; i <= steps; i += 1) {
    const x = fromX + (toX - fromX) * (i / steps);
    await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y, id: 1, radiusX: 1, radiusY: 1, force: 1 }] });
    await sleep(16);
  }
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

await send('Page.navigate', { url: 'http://localhost:4173/' });
await waitFor(`document.querySelector('#homeName')`);
await evaluate(`localStorage.clear(); sessionStorage.clear()`);
await send('Page.reload', { ignoreCache: true });
await waitFor(`document.querySelector('#homeName')`);
await sleep(500);
errors.length = 0;
await type('#homeName', '拖拽验收');
await click('[data-action="quick-demo"]');
await waitFor(`document.querySelector('.lobby-shell')`);
await click('[data-action="pick-faction"][data-faction="dragon"]');
await waitFor(`!document.querySelector('[data-action="start-game"]')?.disabled`);
await click('[data-action="start-game"]');
await waitFor(`!document.querySelector('#gameScreen').classList.contains('hidden') && document.querySelector('#mapSvg [data-node-id]')`);
await sleep(2600);

const beforePan = await evaluate(`(() => {
  const wrap = document.querySelector('#mapWrap');
  const rect = wrap.getBoundingClientRect();
  return {
    scrollLeft: wrap.scrollLeft, clientWidth: wrap.clientWidth, scrollWidth: wrap.scrollWidth,
    rect: {x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height)},
    touchAction: getComputedStyle(wrap).touchAction,
    panTipVisible: getComputedStyle(document.querySelector('.map-pan-tip')).display !== 'none',
  };
})()`);
console.log('拖拽前地图状态:', JSON.stringify(beforePan));
if (beforePan.scrollWidth <= beforePan.clientWidth) throw new Error('手机地图没有形成可滚动宽度');

const y = beforePan.rect.y + Math.round(beforePan.rect.h / 2);
await touchDrag(330, y, 55, 12);
await sleep(650);
const afterPan = await evaluate(`document.querySelector('#mapWrap').scrollLeft`);
console.log(`触控拖拽后 scrollLeft: ${beforePan.scrollLeft} -> ${Math.round(afterPan)}`);
if (afterPan < beforePan.scrollLeft + 80) throw new Error('触控拖拽没有有效移动地图');

const styles = await evaluate(`(() => ({
  ringAnimation: getComputedStyle(document.querySelector('.node-selected-ring')).animationName,
  bodyOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
}))()`);
console.log('动效/溢出检查:', JSON.stringify(styles));
if (styles.ringAnimation !== 'none' || styles.bodyOverflow !== 0) throw new Error('性能或布局检查失败');

await click('[data-action="switch-tab"][data-tab="chat"]');
await waitFor(`document.querySelector('#chatInput')`);
await evaluate(`document.querySelector('#mapSvg [data-node-id]').dataset.renderMarker = 'keep'`);
await type('#chatInput', '大家好，我们先结盟发展！');
await click('[data-action="send-chat"]');
await waitFor(`document.querySelectorAll('.chat-message').length === 1 && document.querySelector('.chat-message p')?.textContent.includes('结盟')`);
await sleep(350);
const chatState = await evaluate(`(() => ({
  text: document.querySelector('.chat-message p')?.textContent,
  inputCleared: document.querySelector('#chatInput')?.value === '',
  mapNotRebuilt: document.querySelector('#mapSvg [data-node-id]')?.dataset.renderMarker === 'keep',
  chatOverflow: document.querySelector('#chatMessages').scrollHeight - document.querySelector('#chatMessages').clientHeight,
  composerVisible: (() => { const r = document.querySelector('.chat-composer').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })(),
  disclaimer: document.querySelector('.chat-disclaimer')?.textContent.includes('内存'),
  countUpdated: document.querySelector('#chatCount')?.textContent.startsWith('1/80'),
}))()`);
console.log('聊天状态:', JSON.stringify(chatState));
if (!chatState.inputCleared || !chatState.mapNotRebuilt || !chatState.composerVisible || !chatState.disclaimer || !chatState.countUpdated) throw new Error('聊天交互或局部更新检查失败');

await screenshot('game-chat-mobile.png');
console.log('浏览器错误:', JSON.stringify(errors));
if (errors.length) process.exitCode = 1;
ws.close();
