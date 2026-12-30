import fs from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';

const BASE = process.env.PERF_BASE || 'http://127.0.0.1:4199';
const PORT = Number(process.env.PERF_PORT || 9223);
const COOKIE_FILE = process.env.PERF_COOKIE || '/tmp/nj-perf-cookies.txt';
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PAGES = (process.env.PERF_PAGES || '/,/game.html,/social.html,/login.html').split(',');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nj-perf-chrome-'));

const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--window-size=1440,960', 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitJson(url, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { const r = await fetch(url); if (r.ok) return await r.json(); } catch { /* retry */ }
    await sleep(200);
  }
  throw new Error('Chrome 调试端口未就绪');
}

function cookieValue() {
  try {
    const text = fs.readFileSync(COOKIE_FILE, 'utf8');
    const row = text.split(/\r?\n/).find((l) => l.includes('nj_session'));
    return row ? row.trim().split(/\t/).pop() : '';
  } catch { return ''; }
}

let send;
let seq = 0;
const pending = new Map();
const listeners = new Map();
function on(method, fn) { if (!listeners.has(method)) listeners.set(method, []); listeners.get(method).push(fn); }

try {
  const version = await waitJson(`http://127.0.0.1:${PORT}/json/version`);
  const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq; pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id) {
      const item = pending.get(msg.id); if (!item) return; pending.delete(msg.id);
      msg.error ? item.reject(new Error(msg.error.message)) : item.resolve(msg.result);
      return;
    }
    for (const fn of listeners.get(msg.method) || []) fn(msg.params);
  });

  await send('Page.enable');
  await send('Network.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
  const value = cookieValue();
  if (value) {
    const setResult = await send('Network.setCookie', { name: 'nj_session', value: value.replace(/\r$/, ''), url: BASE, httpOnly: true, path: '/' });
    console.error('[cookie]', JSON.stringify(setResult));
  }

  async function measure(pagePath, { disableCache = true, waitMs = 1800 } = {}) {
    const requests = new Map();
    let loaded = false;
    const handlers = [];
    const off = (m, fn) => { const arr = listeners.get(m) || []; const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1); };
    const onReq = (p) => { requests.set(p.requestId, { url: p.request.url, type: p.type, status: 0, bytes: 0 }); };
    const onResp = (p) => { const r = requests.get(p.requestId); if (r) { r.status = p.response.status; r.type = r.type || p.type; } };
    const onDone = (p) => { const r = requests.get(p.requestId); if (r) r.bytes = p.encodedDataLength; };
    const onLoad = () => { loaded = true; };
    on('Network.requestWillBeSent', onReq); on('Network.responseReceived', onResp); on('Network.loadingFinished', onDone); on('Page.loadEventFired', onLoad);
    await send('Network.setCacheDisabled', { cacheDisabled: disableCache });
    if (disableCache) await send('Network.clearBrowserCache');
    const t0 = Date.now();
    const nav = await send('Page.navigate', { url: BASE + pagePath });
    if (nav.errorText) console.error('[nav error]', pagePath, nav.errorText);
    while (!loaded && Date.now() - t0 < 20000) await sleep(50);
    const loadMs = Date.now() - t0;
    const finalHref = await send('Runtime.evaluate', { expression: 'location.href', returnByValue: true }).then((r) => r.result.value);
    if (!finalHref.endsWith(pagePath) && !(pagePath === '/' && finalHref.endsWith('/'))) console.error('[redirected]', pagePath, '->', finalHref);
    await sleep(waitMs);
    const paint = await send('Runtime.evaluate', { expression: `JSON.stringify({fcp: (performance.getEntriesByName('first-contentful-paint')[0]||{}).startTime||0, dcl: (performance.getEntriesByType('navigation')[0]||{}).domContentLoadedEventEnd||0, load: (performance.getEntriesByType('navigation')[0]||{}).loadEventEnd||0})`, returnByValue: true }).then((r) => JSON.parse(r.result.value));
    off('Network.requestWillBeSent', onReq); off('Network.responseReceived', onResp); off('Network.loadingFinished', onDone); off('Page.loadEventFired', onLoad);
    const list = [...requests.values()];
    const totalBytes = list.reduce((s, r) => s + r.bytes, 0);
    return { pagePath, disableCache, requestCount: list.length, totalBytes, loadMs, paint, items: list.sort((a, b) => b.bytes - a.bytes) };
  }

  function fmt(bytes) { return bytes > 1024 * 1024 ? `${(bytes / 1048576).toFixed(2)} MB` : `${(bytes / 1024).toFixed(1)} KB`; }
  const results = [];
  for (const pagePath of PAGES) {
    const isPublicOnly = pagePath === '/login.html' || pagePath === '/register.html';
    if (isPublicOnly) await send('Network.deleteCookies', { name: 'nj_session', url: BASE });
    else if (value) await send('Network.setCookie', { name: 'nj_session', value: value.replace(/\r$/, ''), url: BASE, httpOnly: true, path: '/' });
    const cold = await measure(pagePath, { disableCache: true });
    if (isPublicOnly && value) await send('Network.setCookie', { name: 'nj_session', value: value.replace(/\r$/, ''), url: BASE, httpOnly: true, path: '/' });
    results.push(cold);
    console.log(`\n=== ${pagePath}  [冷启动 / 无缓存] ===`);
    console.log(`请求数: ${cold.requestCount}   总传输: ${fmt(cold.totalBytes)}   加载事件: ${cold.loadMs}ms   FCP: ${Math.round(cold.paint.fcp)}ms`);
    for (const r of cold.items.slice(0, 8)) console.log(`  ${fmt(r.bytes).padStart(9)}  ${r.status} ${r.type.padEnd(10)} ${r.url.replace(BASE, '').slice(0, 110)}`);
    if (isPublicOnly) await send('Network.deleteCookies', { name: 'nj_session', url: BASE });
    const warm = await measure(pagePath, { disableCache: false, waitMs: 900 });
    if (isPublicOnly && value) await send('Network.setCookie', { name: 'nj_session', value: value.replace(/\r$/, ''), url: BASE, httpOnly: true, path: '/' });
    console.log(`  [再次访问 / 有缓存] 请求数 ${warm.requestCount}  传输 ${fmt(warm.totalBytes)}  加载 ${warm.loadMs}ms`);
  }
  fs.writeFileSync('scripts/_perf-result.json', JSON.stringify(results, null, 2));
} finally {
  try { chrome.kill(); } catch { /* ignore */ }
  await sleep(300);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
}
