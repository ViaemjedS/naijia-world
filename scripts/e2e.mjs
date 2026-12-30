// 端到端验收：简洁白色主题（首页 / 趣物 / 聊天 / 我的）+ 正在输入 + 已读回执
// 用法：E2E_BASE=http://127.0.0.1:4180 E2E_TOKENS_FILE=.runtime/invites.txt node scripts/e2e.mjs
//      也可用 E2E_TOKENS="口令1,口令2,口令3,口令4,口令5" 直接传入 5 枚一次性邀请口令
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const base = process.env.E2E_BASE || 'http://127.0.0.1:4180';
const chromePath = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const shotDir = 'docs/screenshots';
const password = 'TestPass!2026';
const suffix = String(Date.now()).slice(-4);
const userA = `测试甲${suffix}`;
const userB = `测试乙${suffix}`;
const userC = `测试丙${suffix}`;
const userD = `测试丁${suffix}`;
const userE = `测试戊${suffix}`;

function loadTokens() {
  if (process.env.E2E_TOKENS) return process.env.E2E_TOKENS.split(',').map((s) => s.trim()).filter(Boolean);
  const file = process.env.E2E_TOKENS_FILE || '.runtime/invites.txt';
  if (!fs.existsSync(file)) return [];
  const text = fs.readFileSync(file, 'utf8');
  return [...text.matchAll(/口令：([A-Za-z0-9-]+)/g)].map((m) => m[1]);
}

const tokens = loadTokens();
if (tokens.length < 5) {
  console.error(`缺少一次性邀请口令（需要 5 枚，当前 ${tokens.length} 枚）：先运行 npm run invite -w server -- new --count 5 > .runtime/invites.txt`);
  process.exit(2);
}

fs.mkdirSync(shotDir, { recursive: true });
const shot = (name) => path.join(shotDir, name);

const failures = [];
const consoleErrors = [];
const badRequests = [];

function check(cond, label, extra = '') {
  if (cond) {
    console.log(`  ✅ ${label}`);
  } else {
    console.log(`  ❌ ${label}${extra ? ` — ${extra}` : ''}`);
    failures.push(label);
  }
}

function watchPage(page, tag) {
  page.on('pageerror', (err) => consoleErrors.push(`[${tag}] pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(`[${tag}] console: ${msg.text()}`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400) badRequests.push(`[${tag}] ${res.status()} ${res.url()}`);
  });
}

async function apiRegister(username, inviteCode) {
  const res = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password, inviteCode }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`接口注册失败 ${res.status}：${data.error || ''}`);
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  return { cookie, user: data.user };
}

async function apiPost(cookie, apiPath, body) {
  const res = await fetch(`${base}${apiPath}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`接口 ${apiPath} 失败 ${res.status}：${data.error || ''}`);
  return data;
}

async function uiRegister(page, username, invite) {
  await page.goto(`${base}/register`, { waitUntil: 'domcontentloaded' });
  await page.fill('#regUsername', username);
  if (await page.locator('#regNickname').count()) await page.fill('#regNickname', username);
  await page.fill('#regPassword', password);
  await page.fill('#regConfirm', password);
  await page.fill('#regInvite', invite);
  await Promise.all([
    page.waitForURL((u) => u.pathname === '/', { timeout: 15000 }),
    page.click('.auth-submit'),
  ]);
  await page.waitForSelector('.home-hello h1', { timeout: 10000 });
}

const browser = await chromium.launch({
  executablePath: chromePath,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'],
});

try {
  const contextA = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'zh-CN',
  });
  const pageA = await contextA.newPage();
  watchPage(pageA, 'A');

  const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const pageB = await contextB.newPage();
  watchPage(pageB, 'B');

  // ------------------------------------------------------------------
  console.log('1. 未登录重定向到登录页');
  await pageA.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await pageA.waitForURL(/\/login/, { timeout: 10000 });
  check(new URL(pageA.url()).pathname === '/login', '未登录访问首页重定向到 /login', pageA.url());
  check((await pageA.locator('h1').first().innerText()).includes('凭名册入席'), '登录页标题正确');
  await pageA.screenshot({ path: shot('e2e-login.png') });

  // ------------------------------------------------------------------
  console.log('2. 手机端注册 → 简洁白色首页 + 底部四个导航');
  await uiRegister(pageA, userA, tokens[0]);
  await pageA.waitForTimeout(700);
  const hello = (await pageA.locator('.home-hello h1').innerText()).replace(/\s+/g, ' ');
  check(hello.includes(userA), `首页问候语包含用户名：${hello}`);
  const tabLabels = (await pageA.locator('.tb-item .tb-label').allInnerTexts()).map((s) => s.trim());
  check(tabLabels.join('/') === '首页/趣物/聊天/我的', '底部导航依次为 首页/趣物/聊天/我的', tabLabels.join('/'));
  check(await pageA.evaluate(() => document.body.classList.contains('app-body')), '首页启用简洁白色主题（body.app-body）');
  const bodyBg = await pageA.evaluate(() => getComputedStyle(document.body).backgroundColor);
  check(bodyBg === 'rgb(245, 245, 242)', `首页背景为简洁浅白：${bodyBg}`);
  const tbBox = await pageA.locator('.tb').boundingBox();
  check(!!tbBox && Math.abs(tbBox.y + tbBox.height - 844) < 2, '手机端导航固定在视口底部', JSON.stringify(tbBox));
  check(await pageA.locator('.home-hero').isVisible(), '首页主推卡（奶家争霸）可见');
  const heroBtnColor = await pageA.locator('.home-hero-actions .nj-btn-light').evaluate((el) => getComputedStyle(el).color);
  check(heroBtnColor === 'rgb(28, 28, 28)', `主推卡白底按钮文字颜色可读：${heroBtnColor}`);
  check((await pageA.locator('.home-quick-item').count()) === 4, '快捷入口 4 项');
  await pageA.screenshot({ path: shot('e2e-home-mobile.png'), fullPage: true });

  // ------------------------------------------------------------------
  console.log('3. 趣物页：奶家争霸入口与序章懒加载');
  const mediaRequests = [];
  pageA.on('request', (r) => { if (/\.(mp4|webm|mov)(\?|$)/i.test(r.url())) mediaRequests.push(r.url()); });
  await pageA.locator('.tb-item', { hasText: '趣物' }).click();
  await pageA.waitForURL((u) => u.pathname === '/fun', { timeout: 8000 });
  await pageA.waitForSelector('.fun-card', { timeout: 8000 });
  check((await pageA.locator('.fun-card h2').innerText()).includes('奶家争霸'), '趣物页展示奶家争霸');
  check(await pageA.locator('.fun-actions a', { hasText: '进入游戏' }).isVisible(), '有「进入游戏」入口');
  check(await pageA.locator('.fun-actions a', { hasText: '立即试玩' }).isVisible(), '有「立即试玩」入口');
  await pageA.waitForTimeout(500);
  check(mediaRequests.length === 0, '进入趣物页不会自动加载序章视频', mediaRequests.join(', '));
  await pageA.screenshot({ path: shot('e2e-fun-mobile.png'), fullPage: true });
  await pageA.locator('.fun-actions button', { hasText: '观看序章' }).click();
  await pageA.waitForSelector('#cgOverlay:not(.hidden)', { timeout: 8000 });
  await pageA.waitForTimeout(900);
  check(mediaRequests.length > 0, '点击「观看序章」后才加载视频', `requests=${mediaRequests.length}`);
  check(await pageA.locator('#cgOverlay').isVisible(), '序章覆盖层可见');
  await pageA.keyboard.press('Escape');
  await pageA.waitForFunction(() => document.querySelector('#cgOverlay')?.classList.contains('hidden'), null, { timeout: 6000 });
  check(true, 'Esc 跳过序章并关闭覆盖层');

  // ------------------------------------------------------------------
  console.log('4. 从趣物进入游戏、建房并验证 KeepAlive 保留房间状态');
  await pageA.locator('.fun-actions a', { hasText: '进入游戏' }).click();
  await pageA.waitForURL((u) => u.pathname === '/game', { timeout: 8000 });
  await pageA.waitForSelector('#homeScreen:not(.hidden)', { timeout: 10000 });
  await pageA.waitForFunction(() => document.querySelectorAll('#factionShowcase > *').length > 0, null, { timeout: 8000 });
  check(true, '奶家争霸首页由 legacy game.js 初始化（阵营展示已渲染）');
  const nameInput = pageA.locator('#homeName');
  if (await nameInput.isVisible().catch(() => false)) await nameInput.fill('测试领主');
  await pageA.click('[data-action="create-online-room"]');
  await pageA.waitForSelector('#lobbyScreen:not(.hidden)', { timeout: 12000 });
  await pageA.waitForFunction(() => (document.querySelector('#lobbyMain')?.innerText || '').trim().length > 0, null, { timeout: 8000 });
  check(true, '创建真人联机房间并进入大厅');
  await pageA.screenshot({ path: shot('e2e-game-lobby.png') });

  const backHome = pageA.locator('#lobbyScreen a[href="/"]').first();
  if (await backHome.isVisible()) await backHome.click();
  else await backHome.evaluate((el) => el.click());
  await pageA.waitForURL((u) => u.pathname === '/', { timeout: 8000 });
  await pageA.waitForSelector('.home-hello');
  await pageA.locator('.tb-item', { hasText: '趣物' }).click();
  await pageA.waitForURL((u) => u.pathname === '/fun', { timeout: 8000 });
  await pageA.locator('.fun-actions a', { hasText: '进入游戏' }).click();
  await pageA.waitForURL((u) => u.pathname === '/game', { timeout: 8000 });
  await pageA.waitForTimeout(900);
  const restoredScreen = await pageA.evaluate(() => document.querySelector('.screen:not(.hidden)')?.id || '');
  check(restoredScreen === 'lobbyScreen', `返回游戏后仍停留在房间大厅（KeepAlive）：${restoredScreen}`);
  check((await pageA.locator('.tb').isVisible()) === false, '游戏页不显示底部导航');
  const backHome2 = pageA.locator('#lobbyScreen a[href="/"]').first();
  if (await backHome2.isVisible()) await backHome2.click();
  else await backHome2.evaluate((el) => el.click());
  await pageA.waitForURL((u) => u.pathname === '/', { timeout: 8000 });

  // ------------------------------------------------------------------
  console.log('5. 桌面端注册 B：左侧导航 + 白色主题');
  await uiRegister(pageB, userB, tokens[1]);
  await pageB.waitForTimeout(700);
  check(await pageB.locator('.tb-brand').isVisible(), '桌面端左侧显示品牌区');
  const tbItemBox = await pageB.locator('.tb-item').first().boundingBox();
  check(!!tbItemBox && tbItemBox.x < 60, '桌面端导航位于左侧栏', JSON.stringify(tbItemBox));
  const mainPadLeft = await pageB.locator('.home-page').evaluate((el) => getComputedStyle(el).paddingLeft);
  check(mainPadLeft === '218px', `桌面端页面为左侧导航让位：padding-left=${mainPadLeft}`);
  const heroBoxB = await pageB.locator('.home-hero').boundingBox();
  check(!!heroBoxB && heroBoxB.x >= 218, `桌面端内容不遮挡左侧导航（主推卡 x=${heroBoxB ? Math.round(heroBoxB.x) : '?'}）`);
  check((await pageB.locator('.tb-item .tb-label').allInnerTexts()).map((s) => s.trim()).join('/') === '首页/趣物/聊天/我的', '桌面端导航同样为四项');
  await pageB.screenshot({ path: shot('e2e-home-desktop.png') });

  // ------------------------------------------------------------------
  console.log('6. 我的页：ID 码与个性签名');
  await pageB.locator('.tb-item', { hasText: '我的' }).click();
  await pageB.waitForURL((u) => u.pathname === '/me', { timeout: 8000 });
  await pageB.waitForSelector('.me-code-btn b', { timeout: 8000 });
  const codeB = (await pageB.locator('.me-code-btn b').innerText()).trim();
  check(/^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$/.test(codeB), `我的页显示 ID 码：${codeB}`);
  await pageB.locator('.me-menu-item', { hasText: '编辑个性签名' }).click();
  await pageB.waitForSelector('.nj-sheet textarea', { timeout: 5000 });
  await pageB.fill('.nj-sheet textarea', '来自测试的签名');
  await pageB.locator('.nj-sheet .nj-btn-primary', { hasText: '保存' }).click();
  await pageB.waitForFunction(() => (document.querySelector('.me-sign')?.innerText || '').includes('来自测试的签名'), null, { timeout: 8000 });
  check(true, '个性签名已保存并显示');
  await pageB.screenshot({ path: shot('e2e-me-desktop.png') });

  // ------------------------------------------------------------------
  console.log('7. 加好友：A 发送请求，B 同意，双方实时同步会话');
  await pageA.locator('.tb-item', { hasText: '聊天' }).click();
  await pageA.waitForURL((u) => u.pathname === '/chat', { timeout: 8000 });
  await pageA.waitForSelector('.chat-list-head h1', { timeout: 8000 });
  await pageA.waitForSelector('.chat-list-empty', { timeout: 8000 });
  check((await pageA.locator('.chat-list-empty').innerText()).includes('还没有聊天'), 'A 聊天页空态正确');
  await pageA.locator('.chat-list-empty-actions button', { hasText: '加好友' }).click();
  await pageA.waitForSelector('.nj-sheet', { timeout: 5000 });
  await pageA.locator('.nj-sheet input').first().fill(codeB);
  await pageA.locator('.nj-sheet input').nth(1).fill('我是测试甲');
  await pageA.locator('.nj-sheet button[type="submit"]').click();
  await pageA.waitForFunction(() => !document.querySelector('.nj-sheet'), null, { timeout: 8000 });
  check(true, 'A 已发送好友请求');

  await pageB.locator('.tb-item', { hasText: '聊天' }).click();
  await pageB.waitForURL((u) => u.pathname === '/chat', { timeout: 8000 });
  await pageB.waitForSelector('.chat-notice', { timeout: 8000 });
  const noticeText = (await pageB.locator('.chat-notice').first().innerText()).replace(/\s+/g, ' ');
  check(noticeText.includes(userA) && noticeText.includes('请求加你为好友'), `B 收到好友请求通知：${noticeText.slice(0, 46)}`);
  await pageB.locator('.chat-notice button', { hasText: '同意' }).click();
  await pageB.waitForSelector(`.chat-conv-item:has-text("${userA}")`, { timeout: 8000 });
  check(true, 'B 同意后出现与 A 的会话');
  await pageA.waitForSelector(`.chat-conv-item:has-text("${userB}")`, { timeout: 8000 });
  check(true, 'A 通过实时推送看到新会话');

  // ------------------------------------------------------------------
  console.log('8. 私聊：未读→已读、对方正在输入...');
  await pageA.locator('.chat-conv-item', { hasText: userB }).click();
  await pageA.waitForSelector('.chat-conv-head', { timeout: 8000 });
  await pageA.waitForFunction(() => location.search.includes('with='), null, { timeout: 5000 }).catch(() => undefined);
  const withId = new URL(pageA.url()).searchParams.get('with') || '';
  check(!!withId, '私聊会话写入路由 ?with=', withId);
  check(!(await pageA.locator('.tb').isVisible()), '手机端进入对话后隐藏底部导航');
  check(await pageA.locator('.chat-back').isVisible(), '手机端对话显示返回按钮');

  await pageA.fill('.chat-input', '你好，这是第一条测试消息');
  await pageA.press('.chat-input', 'Enter');
  await pageA.waitForSelector('.chat-row.mine .chat-bubble', { timeout: 8000 });
  check((await pageA.locator('.chat-row.mine .chat-bubble').last().innerText()).trim() === '你好，这是第一条测试消息', 'A 的消息已上屏');
  const readBefore = (await pageA.locator('.chat-row.mine .chat-read').last().innerText()).trim();
  check(readBefore === '未读', 'B 未读时 A 的消息显示「未读」', readBefore);

  await pageB.locator('.chat-conv-item', { hasText: userA }).click();
  await pageB.waitForSelector('.chat-row.theirs .chat-bubble', { timeout: 8000 });
  check((await pageB.locator('.chat-row.theirs .chat-bubble').last().innerText()).trim() === '你好，这是第一条测试消息', 'B 打开会话看到消息');
  await pageA.waitForFunction(() => {
    const nodes = [...document.querySelectorAll('.chat-row.mine .chat-read')];
    return nodes.length > 0 && nodes.every((n) => n.classList.contains('read') && n.textContent.trim() === '已读');
  }, null, { timeout: 8000 });
  check(true, 'B 打开会话后 A 的消息实时变为「已读」');
  await pageA.screenshot({ path: shot('e2e-chat-direct-read-mobile.png') });

  await pageB.locator('.chat-input').click();
  await pageB.locator('.chat-input').pressSequentially('我正在打字', { delay: 40 });
  await pageA.waitForFunction(() => {
    const el = document.querySelector('.chat-typing');
    return !!el && el.classList.contains('show') && (el.textContent || '').includes('对方正在输入...');
  }, null, { timeout: 6000 });
  check(true, '私聊中对方输入时显示「对方正在输入...」');
  await pageB.screenshot({ path: shot('e2e-chat-desktop.png') });
  await pageB.press('.chat-input', 'Enter');
  await pageA.waitForFunction(() => [...document.querySelectorAll('.chat-row.theirs .chat-bubble')].some((n) => n.textContent.includes('我正在打字')), null, { timeout: 8000 });
  check(true, 'A 收到 B 的回复');
  await pageA.waitForFunction(() => !document.querySelector('.chat-typing')?.classList.contains('show'), null, { timeout: 6000 });
  check(true, 'B 发出消息后「正在输入」提示消失');

  // ------------------------------------------------------------------
  console.log('9. 建群、邀请好友、群号加入');
  const groupName = `测试群${suffix}`;
  await pageA.locator('.chat-back').click();
  await pageA.waitForFunction(() => !document.querySelector('.chat-page')?.classList.contains('chat-has-active'), null, { timeout: 5000 });
  await pageA.locator('.chat-new-btn').click();
  await pageA.waitForSelector('.nj-sheet-actions', { timeout: 5000 });
  await pageA.locator('.nj-action', { hasText: '创建群聊' }).click();
  await pageA.waitForSelector('.nj-sheet input[placeholder="1–20 个字"]', { timeout: 5000 });
  await pageA.fill('.nj-sheet input[placeholder="1–20 个字"]', groupName);
  await pageA.locator('.nj-sheet button[type="submit"]').click();
  await pageA.waitForFunction(() => !document.querySelector('.nj-sheet'), null, { timeout: 8000 });
  await pageA.waitForSelector('.chat-conv-head', { timeout: 8000 });
  check((await pageA.locator('.chat-head-text b').innerText()).trim() === groupName, '建群后自动进入新群');
  const groupId = new URL(pageA.url()).searchParams.get('group') || '';
  check(!!groupId, '群聊会话写入路由 ?group=', groupId);

  await pageA.locator('.chat-head-action').click();
  await pageA.waitForSelector('.group-info-top', { timeout: 8000 });
  const codeText = (await pageA.locator('.group-code-btn').innerText()).replace(/\s+/g, ' ');
  const groupCode = (codeText.match(/[A-Z0-9]{6}/) || [''])[0];
  check(groupCode.length === 6, `群资料显示 6 位群号：${groupCode}`);
  const inviteRow = pageA.locator('.invite-list .member-row', { hasText: userB });
  await inviteRow.locator('button', { hasText: '邀请' }).click();
  await pageA.waitForFunction((name) => {
    const row = [...document.querySelectorAll('.invite-list .member-row')].find((el) => el.textContent.includes(name));
    return !!row && (row.querySelector('button')?.textContent || '').includes('已邀请');
  }, userB, { timeout: 8000 });
  check(true, 'A 在群资料里邀请好友 B');
  await pageA.locator('.nj-sheet-foot button', { hasText: '关闭' }).click();
  await pageA.waitForFunction(() => !document.querySelector('.nj-sheet'), null, { timeout: 5000 });

  await pageB.waitForSelector(`.chat-notice:has-text("${groupName}")`, { timeout: 8000 });
  const inviteNotice = (await pageB.locator('.chat-notice').first().innerText()).replace(/\s+/g, ' ');
  check(inviteNotice.includes(groupName), 'B 收到群邀请通知');
  await pageB.locator('.chat-notice', { hasText: groupName }).locator('button', { hasText: '加入' }).click();
  await pageB.waitForFunction((name) => (document.querySelector('.chat-head-text b')?.textContent || '').trim() === name, groupName, { timeout: 8000 });
  check(true, 'B 接受邀请并进入群聊');

  const extra = [];
  for (const [name, invite] of [[userC, tokens[2]], [userD, tokens[3]], [userE, tokens[4]]]) {
    const acc = await apiRegister(name, invite);
    await apiPost(acc.cookie, '/api/social/groups/join', { code: groupCode });
    extra.push({ name, cookie: acc.cookie });
  }
  check(extra.length === 3, '接口注册 C/D/E 并凭群号加入群聊');
  await pageA.waitForFunction(() => (document.querySelector('.chat-head-text small')?.textContent || '').includes('5 人'), null, { timeout: 8000 });
  check(true, 'A 的群聊人数实时更新为 5 人');

  // ------------------------------------------------------------------
  console.log('10. 群聊：消息、无已读回执、名称正在输入与多人截断');
  await pageA.fill('.chat-input', '群里的第一条消息');
  await pageA.press('.chat-input', 'Enter');
  await pageB.waitForFunction(() => [...document.querySelectorAll('.chat-row.theirs .chat-bubble')].some((n) => n.textContent.includes('群里的第一条消息')), null, { timeout: 8000 });
  const senderShown = (await pageB.locator('.chat-row.theirs .chat-sender').last().innerText()).trim();
  check(senderShown === userA, `群聊消息显示发言者名称：${senderShown}`);
  check((await pageA.locator('.chat-meta, .chat-read').count()) === 0, '群聊不显示已读回执（群主侧）');
  check((await pageB.locator('.chat-meta, .chat-read').count()) === 0, '群聊不显示已读回执（成员侧）');

  // 单人输入
  await pageB.locator('.chat-input').click();
  await pageB.locator('.chat-input').pressSequentially('我', { delay: 30 });
  await pageA.waitForFunction((name) => {
    const el = document.querySelector('.chat-typing');
    return !!el && el.classList.contains('show') && (el.textContent || '').includes(`${name}正在输入...`);
  }, userB, { timeout: 6000 });
  check(true, '群聊中有人输入时显示「名称正在输入...」');
  await pageB.press('.chat-input', 'Enter');
  await pageA.waitForFunction(() => [...document.querySelectorAll('.chat-row.theirs .chat-bubble')].some((n) => n.textContent.trim() === '我'), null, { timeout: 8000 });
  await pageA.waitForFunction(() => !document.querySelector('.chat-typing')?.classList.contains('show'), null, { timeout: 6000 });
  check(true, '群成员发出消息后输入提示消失');

  // 多人同时输入 → 超宽截断
  await pageB.locator('.chat-input').pressSequentially('再打', { delay: 30 });
  await pageA.waitForFunction((name) => {
    const el = document.querySelector('.chat-typing');
    return !!el && el.classList.contains('show') && (el.textContent || '').includes(`${name}正在输入...`);
  }, userB, { timeout: 6000 });
  for (const acc of extra) await apiPost(acc.cookie, '/api/social/typing', { groupId });
  await pageA.waitForFunction((names) => {
    const el = document.querySelector('.chat-typing');
    const text = (el?.textContent || '').trim();
    return !!el && el.classList.contains('show') && text.endsWith('等正在输入...') && text.includes(names[0]) && text.includes(names[1]);
  }, [userB, userC, userD], { timeout: 6000 });
  const typingNow = (await pageA.locator('.chat-typing').innerText()).trim();
  check(typingNow.endsWith('等正在输入...'), `多人输入超宽时截断为「名称，名称等正在输入...」：${typingNow}`);
  check(!typingNow.includes(userD) && !typingNow.includes(userE), '截断后不再逐个列出后面的输入者');
  await pageA.screenshot({ path: shot('e2e-group-typing-mobile.png') });
  await pageA.waitForFunction(() => !document.querySelector('.chat-typing')?.classList.contains('show'), null, { timeout: 9000 });
  check(true, '多人输入停止后提示自动消失');

  // ------------------------------------------------------------------
  console.log('11. 群管理：禁言与解除禁言实时生效');
  await pageB.press('.chat-input', 'Enter');
  await pageA.locator('.chat-head-action').click();
  await pageA.waitForSelector('.group-info-top', { timeout: 8000 });
  const bRow = pageA.locator('.member-list .member-row', { hasText: userB });
  await bRow.locator('button', { hasText: '禁言' }).click();
  await pageA.waitForFunction((name) => {
    const row = [...document.querySelectorAll('.member-list .member-row')].find((el) => el.textContent.includes(name));
    return !!row && row.textContent.includes('已禁言');
  }, userB, { timeout: 8000 });
  check(true, 'A 在群资料中禁言 B');
  await pageB.waitForFunction(() => document.querySelector('.chat-input')?.getAttribute('placeholder') === '你已被禁言，暂时无法发言', null, { timeout: 8000 });
  check(true, 'B 的输入框实时变为禁言状态');
  await bRow.locator('button', { hasText: '解禁' }).click();
  await pageA.waitForFunction((name) => {
    const row = [...document.querySelectorAll('.member-list .member-row')].find((el) => el.textContent.includes(name));
    return !!row && !row.textContent.includes('已禁言');
  }, userB, { timeout: 8000 });
  await pageB.waitForFunction(() => document.querySelector('.chat-input')?.getAttribute('placeholder') === '发消息到群里…', null, { timeout: 8000 });
  check(true, '解除禁言后 B 恢复正常发言');
  await pageA.locator('.nj-sheet-foot button', { hasText: '关闭' }).click();
  await pageA.waitForFunction(() => !document.querySelector('.nj-sheet'), null, { timeout: 5000 });

  // ------------------------------------------------------------------
  console.log('12. 我的页、退出登录与重新登录');
  await pageA.locator('.chat-back').click();
  await pageA.waitForFunction(() => !document.querySelector('.chat-page')?.classList.contains('chat-has-active'), null, { timeout: 5000 });
  check(await pageA.locator('.tb').isVisible(), '手机端返回会话列表后底部导航恢复');
  await pageA.locator('.tb-item', { hasText: '我的' }).click();
  await pageA.waitForURL((u) => u.pathname === '/me', { timeout: 8000 });
  await pageA.waitForSelector('.me-code-btn b', { timeout: 8000 });
  const codeA = (await pageA.locator('.me-code-btn b').innerText()).trim();
  check(/^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$/.test(codeA), `A 的我的页显示 ID 码：${codeA}`);
  await pageA.locator('.me-code-btn').click();
  await pageA.waitForSelector('.nj-toast', { timeout: 5000 });
  check((await pageA.locator('.nj-toast').innerText()).includes('ID 码已复制'), '点击 ID 码可复制并提示');
  await pageA.screenshot({ path: shot('e2e-me-mobile.png'), fullPage: true });

  await Promise.all([
    pageA.waitForURL((u) => u.pathname === '/login', { timeout: 10000 }),
    pageA.locator('.me-logout').click(),
  ]);
  check(true, '退出登录回到登录页');
  await pageA.fill('#loginUsername', userA);
  await pageA.fill('#loginPassword', password);
  await Promise.all([
    pageA.waitForURL((u) => u.pathname === '/', { timeout: 15000 }),
    pageA.click('.auth-submit'),
  ]);
  await pageA.waitForSelector('.home-hello h1', { timeout: 10000 });
  check((await pageA.locator('.home-hello h1').innerText()).includes(userA), '重新登录成功回到首页');

  // ------------------------------------------------------------------
  console.log('13. 旧路径兼容与桌面端聊天两栏布局');
  await pageA.goto(`${base}/social`, { waitUntil: 'domcontentloaded' });
  await pageA.waitForURL((u) => u.pathname === '/chat', { timeout: 8000 });
  check(true, '/social 重定向到 /chat');
  await pageA.goto(`${base}/social.html`, { waitUntil: 'domcontentloaded' });
  await pageA.waitForURL((u) => u.pathname === '/chat', { timeout: 8000 });
  check(true, '/social.html 重定向到 /chat');
  await pageA.goto(`${base}/game.html?room=ABC12`, { waitUntil: 'domcontentloaded' });
  await pageA.waitForURL((u) => u.pathname === '/game' && u.searchParams.get('room') === 'ABC12', { timeout: 8000 });
  check(true, '/game.html?room= 跳转到 /game?room=');

  check(await pageB.locator('.chat-list-pane').isVisible(), '桌面端聊天会话列可见');
  check(await pageB.locator('.chat-conv-pane').isVisible(), '桌面端聊天的对话窗同时可见（两栏）');
  check(await pageB.locator('.tb').isVisible(), '桌面端有具体对话时左侧导航保持显示');
  await pageB.screenshot({ path: shot('e2e-chat-group-desktop.png') });

  // ------------------------------------------------------------------
  console.log('\n=== 汇总 ===');
  console.log('账号：', [userA, userB, userC, userD, userE].join(' / '));
  const realBad = [...new Set(badRequests)].filter((b) => !/faction-(dragon|bull|rat|pear)\.jpg|hero-mascots\.jpg/.test(b));
  if (realBad.length) console.log('失败请求：\n  ' + realBad.join('\n  '));
  if (consoleErrors.length) console.log('控制台错误：\n  ' + [...new Set(consoleErrors)].join('\n  '));
  if (realBad.length) failures.push(...realBad.map((b) => `请求失败 ${b}`));
  if (consoleErrors.length) failures.push(...[...new Set(consoleErrors)].map((e) => `控制台错误 ${e}`));
  console.log(failures.length ? `结果：${failures.length} 项未通过` : '结果：全部通过');
  process.exitCode = failures.length ? 1 : 0;
} catch (err) {
  console.error('E2E 异常中断：', err);
  process.exitCode = 1;
} finally {
  await browser.close();
}
