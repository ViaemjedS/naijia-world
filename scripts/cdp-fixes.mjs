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
async function touchDrag(fromX, fromY, toX, toY, steps = 10) {
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: fromX, y: fromY, id: 1, radiusX: 1, radiusY: 1, force: 1 }] });
  for (let i = 1; i <= steps; i += 1) {
    const x = fromX + (toX - fromX) * (i / steps);
    const y = fromY + (toY - fromY) * (i / steps);
    await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y, id: 1, radiusX: 1, radiusY: 1, force: 1 }] });
    await sleep(16);
  }
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
async function mouseDrag(fromX, fromY, toX, toY, steps = 10) {
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: fromX, y: fromY, button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i <= steps; i += 1) {
    const x = fromX + (toX - fromX) * (i / steps);
    const y = fromY + (toY - fromY) * (i / steps);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 });
    await sleep(16);
  }
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: toX, y: toY, button: 'left', buttons: 0, clickCount: 1 });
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
    scrollLeft: wrap.scrollLeft, scrollTop: wrap.scrollTop,
    clientWidth: wrap.clientWidth, scrollWidth: wrap.scrollWidth,
    clientHeight: wrap.clientHeight, scrollHeight: wrap.scrollHeight,
    rect: {x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height)},
    touchAction: getComputedStyle(wrap).touchAction,
    panTipVisible: getComputedStyle(document.querySelector('.map-pan-tip')).display !== 'none',
  };
})()`);
console.log('拖拽前地图状态:', JSON.stringify(beforePan));
if (beforePan.scrollWidth <= beforePan.clientWidth) throw new Error('手机地图没有形成可滚动宽度');
if (beforePan.scrollHeight <= beforePan.clientHeight) throw new Error('手机地图没有形成可滚动高度');

const labelBefore = await evaluate(`({ hidden: document.querySelector('#mapSvg').classList.contains('labels-hidden'), active: document.querySelector('#mapLabelBtn').classList.contains('active') })`);
await click('[data-action="toggle-labels"]');
await waitFor(`!document.querySelector('#mapSvg').classList.contains('labels-hidden')`);
const labelShown = await evaluate(`document.querySelector('#mapLabelBtn').classList.contains('active')`);
await click('[data-action="toggle-labels"]');
await waitFor(`document.querySelector('#mapSvg').classList.contains('labels-hidden')`);
console.log('地图地名显隐:', JSON.stringify({ before: labelBefore, shown: labelShown }));
if (!labelBefore.hidden || labelBefore.active || !labelShown) throw new Error('地图地名简洁模式开关不正确');

const proposalBefore = await evaluate(`({ toggle: Boolean(document.querySelector('.proposal-toggle')), cards: document.querySelectorAll('.proposal-card').length })`);
if (proposalBefore.toggle) {
  await click('[data-action="toggle-proposals"]');
  await waitFor(`document.querySelectorAll('.proposal-card').length > 0`);
  await click('[data-action="toggle-proposals"]');
  await waitFor(`document.querySelectorAll('.proposal-card').length === 0`);
  console.log('外交提议折叠:', JSON.stringify({ before: proposalBefore, expanded: true }));
}

await click('[data-action="toggle-panel"]');
await waitFor(`document.querySelector('#gameScreen').classList.contains('panel-collapsed')`);
const collapsedState = await evaluate(`(() => ({ panelHidden: getComputedStyle(document.querySelector('.command-panel')).display === 'none', mapWidth: Math.round(document.querySelector('#mapWrap').getBoundingClientRect().width), mapHeight: Math.round(document.querySelector('#mapWrap').getBoundingClientRect().height) }))()`);
await click('[data-action="toggle-panel"]');
await waitFor(`!document.querySelector('#gameScreen').classList.contains('panel-collapsed')`);
console.log('专注地图模式:', JSON.stringify(collapsedState));
if (!collapsedState.panelHidden || collapsedState.mapHeight <= beforePan.rect.h) throw new Error('收起指挥台后地图没有获得更大观察空间');

const y = beforePan.rect.y + Math.round(beforePan.rect.h / 2);
await touchDrag(330, y, 55, y, 12);
await sleep(650);
const afterPan = await evaluate(`document.querySelector('#mapWrap').scrollLeft`);
console.log(`触控拖拽后 scrollLeft: ${beforePan.scrollLeft} -> ${Math.round(afterPan)}`);
if (afterPan < beforePan.scrollLeft + 80) throw new Error('触控拖拽没有有效移动地图');

await touchDrag(200, beforePan.rect.y + beforePan.rect.h - 45, 200, beforePan.rect.y + 30, 12);
await sleep(650);
const afterVerticalPan = await evaluate(`document.querySelector('#mapWrap').scrollTop`);
console.log(`触控拖拽后 scrollTop: ${beforePan.scrollTop} -> ${Math.round(afterVerticalPan)}`);
if (afterVerticalPan < beforePan.scrollTop + 70) throw new Error('触控拖拽没有有效上下移动地图');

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

await click('[data-action="switch-tab"][data-tab="tactics"]');
await waitFor(`document.querySelectorAll('.tactics-list .tactic-card').length === 2`);
await click('.tactics-list .tactic-card');
await waitFor(`document.querySelector('.draft-summary-toggle')?.textContent.includes('已安排 1 项')`);
const collapsedDraftItems = await evaluate(`document.querySelectorAll('.draft-item').length`);
await click('[data-action="toggle-draft"]');
await waitFor(`document.querySelectorAll('.draft-item').length === 1 && document.querySelector('.draft-item')?.textContent.includes('生肖')`);
console.log('部署清单折叠:', JSON.stringify({ collapsedItems: collapsedDraftItems, expanded: true }));
if (collapsedDraftItems !== 0) throw new Error('部署清单默认没有保持折叠');
await click('[data-action="switch-tab"][data-tab="tactics"]');
await waitFor(`document.querySelector('.tactics-list .tactic-card.played')`);
const tacticState = await evaluate(`(() => ({ played: Boolean(document.querySelector('.tactic-card.played')), allLocked: [...document.querySelectorAll('.tactic-card')].every(card => card.disabled) }))()`);
console.log('战术手牌状态:', JSON.stringify(tacticState));
if (!tacticState.played || !tacticState.allLocked) throw new Error('战术牌打出状态不正确');
await screenshot('game-tactics-mobile.png');
await click('[data-action="switch-tab"][data-tab="orders"]');

await click('[data-action="submit-orders"]');
await waitFor(`document.querySelector('.round-summary-card')`, 10000);
await sleep(350);
const summaryState = await evaluate(`(() => ({
  title: document.querySelector('.round-summary-banner h2')?.textContent,
  events: document.querySelectorAll('.round-summary-events .log-entry').length,
  players: document.querySelectorAll('.summary-player').length,
  action: document.querySelector('.round-summary-actions .primary-btn')?.textContent,
}))()`);
console.log('回合结算面板:', JSON.stringify(summaryState));
if (summaryState.title !== '第 1 回合结束' || summaryState.players !== 3 || !summaryState.action.includes('进入第 2 回合')) throw new Error('回合结算面板内容不正确');
await screenshot('round-summary-mobile.png');

await click('.round-summary-actions [data-action="close-modal"]');
await waitFor(`!document.querySelector('.round-summary-card')`);
await click('[data-action="switch-tab"][data-tab="tactics"]');
await waitFor(`document.querySelectorAll('.tactic-card').length >= 2`);
const nextRound = await evaluate(`({ round: document.querySelector('#roundPill')?.innerText, hand: document.querySelectorAll('.tactic-card').length })`);
console.log('进入下一回合:', JSON.stringify(nextRound));

await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false, screenWidth: 1440, screenHeight: 960 });
await send('Emulation.setTouchEmulationEnabled', { enabled: false, maxTouchPoints: 1 });
await sleep(450);
const desktopBefore = await evaluate(`(() => {
  const wrap = document.querySelector('#mapWrap');
  wrap.scrollLeft = 0; wrap.scrollTop = 0;
  const r = wrap.getBoundingClientRect();
  return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), scrollWidth: wrap.scrollWidth, scrollHeight: wrap.scrollHeight, clientWidth: wrap.clientWidth, clientHeight: wrap.clientHeight };
})()`);
const desktopX = desktopBefore.x + Math.round(desktopBefore.w * 0.72);
const desktopY = desktopBefore.y + Math.round(desktopBefore.h * 0.68);
await mouseDrag(desktopX, desktopY, desktopX - 210, desktopY - 100, 12);
await sleep(650);
const desktopAfter = await evaluate(`(() => { const wrap = document.querySelector('#mapWrap'); return { left: Math.round(wrap.scrollLeft), top: Math.round(wrap.scrollTop) }; })()`);
console.log('电脑端鼠标拖拽:', JSON.stringify({ before: desktopBefore, after: desktopAfter }));
if (desktopBefore.scrollWidth <= desktopBefore.clientWidth || desktopBefore.scrollHeight <= desktopBefore.clientHeight) throw new Error('电脑端地图没有形成二维可移动范围');
if (desktopAfter.left < 80 || desktopAfter.top < 35) throw new Error('电脑端鼠标拖拽没有同时移动横纵方向');
await screenshot('game-desktop-zodiac.png');
console.log('浏览器错误:', JSON.stringify(errors));
if (errors.length) process.exitCode = 1;
ws.close();
