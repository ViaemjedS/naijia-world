// 会客厅（资料 / 好友 / 私聊 / 群聊）端到端冒烟测试
// 运行：node scripts/social-smoke.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInviteStore } from '../src/invites.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4198;
const BASE = `http://127.0.0.1:${PORT}`;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'nj-social-'));
const PNG_1PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

let server = null;
let passed = 0;

function ok(label) {
  passed += 1;
  console.log(`  ✓ ${label}`);
}

async function startServer() {
  server = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: TMP },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', () => {});
  server.stderr.on('data', (chunk) => process.stderr.write(chunk));
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch { /* not ready */ }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error('服务启动超时');
}

async function stopServer() {
  if (!server) return;
  const child = server;
  server = null;
  await new Promise((resolve) => {
    child.once('exit', resolve);
    child.kill();
    setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* ignore */ } resolve(); }, 2000);
  });
}

function makeClient() {
  const client = {
    cookie: '',
    async req(method, route, body, { raw = false, headers = {} } = {}) {
      const res = await fetch(`${BASE}${route}`, {
        method,
        redirect: 'manual',
        headers: {
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(client.cookie ? { Cookie: client.cookie } : {}),
          ...headers,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
      for (const item of setCookies) {
        const pair = item.split(';')[0];
        if (pair.startsWith('nj_session=')) client.cookie = pair;
      }
      if (raw) return res;
      let data = {};
      try { data = await res.json(); } catch { /* empty */ }
      return { status: res.status, data };
    },
    get(route) { return client.req('GET', route); },
    post(route, body) { return client.req('POST', route, body); },
  };
  return client;
}

async function register(client, username, password, inviteCode) {
  const result = await client.post('/api/auth/register', { username, password, inviteCode });
  assert.equal(result.status, 201, `注册 ${username} 失败: ${JSON.stringify(result.data)}`);
  return result.data.user;
}

async function main() {
  console.log(`临时数据目录: ${TMP}`);
  const invites = createInviteStore({ dataDir: TMP });
  const codes = invites.create({ count: 4, note: 'smoke', ttlDays: 1 }).map((c) => c.code);
  await startServer();
  const A = makeClient();
  const B = makeClient();
  const C = makeClient();
  const D = makeClient();
  const userA = await register(A, '甲领主', 'password123', codes[0]);
  const userB = await register(B, '乙领主', 'password123', codes[1]);
  const userC = await register(C, '丙领主', 'password123', codes[2]);
  const userD = await register(D, '丁领主', 'password123', codes[3]);
  ok('4 位领主通过一次性口令注册');

  // ---- 画面与门禁 ----
  const anon = makeClient();
  assert.equal((await anon.get('/api/social/snapshot')).status, 401);
  const page = await anon.req('GET', '/social.html', undefined, { raw: true });
  assert.equal(page.status, 302);
  const socialPage = await A.req('GET', '/social.html', undefined, { raw: true });
  assert.equal(socialPage.status, 200);
  ok('未登录访问会客厅被拦截，登录后可打开');

  // ---- 资料与头像 ----
  let snapA = (await A.get('/api/social/snapshot')).data;
  let snapB = null;
  let snapC = null;
  assert.match(snapA.me.code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  const codeA = snapA.me.code;
  let res = await A.post('/api/social/profile', { signature: '慢慢来，比较快。' });
  assert.equal(res.status, 200);
  res = await A.post('/api/social/profile', { avatarData: PNG_1PX });
  assert.equal(res.status, 200);
  const avatarUrl = res.data.avatar;
  assert.match(avatarUrl, /^\/api\/social\/avatars\/u-[a-f0-9]+\.png$/);
  const avatarRes = await A.req('GET', avatarUrl, undefined, { raw: true });
  assert.equal(avatarRes.status, 200);
  assert.equal(avatarRes.headers.get('content-type'), 'image/png');
  const avatarAnon = await anon.req('GET', avatarUrl, undefined, { raw: true });
  assert.equal(avatarAnon.status, 401);
  res = await A.post('/api/social/profile', { avatarData: 'data:image/png;base64,AAAA' });
  assert.equal(res.status, 400);
  ok('个人签名与头像上传、鉴权读取、非法图片拒绝');

  // ---- 好友 ----
  res = await A.post('/api/social/friends/request', { code: codeA, note: '自己' });
  assert.equal(res.status, 400);
  res = await A.post('/api/social/friends/request', { code: 'ZZZZ-ZZZZ' });
  assert.equal(res.status, 404);
  res = await A.post('/api/social/friends/request', { code: snapA.me.code.replace('-', '').toLowerCase(), note: '自己' });
  assert.equal(res.status, 400);
  const codeB = (await B.get('/api/social/snapshot')).data.me.code;
  const codeC = (await C.get('/api/social/snapshot')).data.me.code;
  res = await A.post('/api/social/friends/request', { code: codeB, note: '一起玩' });
  assert.equal(res.status, 200);
  assert.equal(res.data.autoAccepted, false);
  res = await A.post('/api/social/friends/request', { code: codeB, note: '再来一次' });
  assert.equal(res.status, 409);
  snapB = (await B.get('/api/social/snapshot')).data;
  assert.equal(snapB.friendRequests.incoming.length, 1);
  const reqId = snapB.friendRequests.incoming[0].id;
  // C 不能替 B 同意
  res = await C.post('/api/social/friends/respond', { id: reqId, accept: true });
  assert.equal(res.status, 404);
  res = await B.post('/api/social/friends/respond', { id: reqId, accept: true });
  assert.equal(res.status, 200);
  snapA = (await A.get('/api/social/snapshot')).data;
  snapB = (await B.get('/api/social/snapshot')).data;
  assert.equal(snapA.friends.length, 1);
  assert.equal(snapB.friends.length, 1);
  assert.equal(snapA.friends[0].signature, '');
  // 反向申请自动成为好友
  res = await C.post('/api/social/friends/request', { code: codeA });
  assert.equal(res.status, 200);
  res = await A.post('/api/social/friends/request', { code: codeC });
  assert.equal(res.status, 200);
  assert.equal(res.data.autoAccepted, true);
  ok('按 ID 码加好友、重复/错误码/自我添加、反向申请自动通过');

  // ---- 私聊 ----
  res = await D.post('/api/social/friends/request', { code: codeB, note: '丁' });
  assert.equal(res.status, 200);
  snapB = (await B.get('/api/social/snapshot')).data;
  await B.post('/api/social/friends/respond', { id: snapB.friendRequests.incoming[0].id, accept: true });

  res = await A.post('/api/social/message', { to: userD.id, text: '我们还不是好友' });
  assert.equal(res.status, 403);
  res = await A.post('/api/social/message', { to: userB.id, text: '你好乙，今晚开一局？' });
  assert.equal(res.status, 200);
  snapB = (await B.get('/api/social/snapshot')).data;
  assert.equal(snapB.friends.find((f) => f.id === userA.id).unread, 1);
  let msgs = (await B.get(`/api/social/messages?with=${userA.id}`)).data;
  assert.equal(msgs.messages.length, 1);
  assert.equal(msgs.messages[0].text, '你好乙，今晚开一局？');
  assert.equal(msgs.messages[0].name, '甲领主');
  snapB = (await B.get('/api/social/snapshot')).data;
  assert.equal(snapB.friends.find((f) => f.id === userA.id).unread, 0);
  res = await B.post('/api/social/message', { to: userA.id, text: '好，八点见。' });
  assert.equal(res.status, 200);
  ok('好友私聊、非好友被拒、未读计数与已读清零');

  // ---- 群聊 ----
  res = await A.post('/api/social/groups/create', { name: '', intro: 'x' });
  assert.equal(res.status, 400);
  res = await A.post('/api/social/groups/create', { name: '议事厅', intro: '晚上八点开黑的小群', avatar: 'preset:dove' });
  assert.equal(res.status, 200);
  const groupId = res.data.id;
  const groupCode = res.data.code;
  assert.match(groupCode, /^[A-Z2-9]{6}$/);
  await A.post('/api/social/message', { groupId, text: '欢迎大家' });
  // 非成员
  res = await B.post('/api/social/message', { groupId, text: '偷偷说话' });
  assert.equal(res.status, 403);
  res = await B.get(`/api/social/messages?group=${groupId}`);
  assert.equal(res.status, 403);
  // 邀请
  res = await A.post('/api/social/groups/invite', { id: groupId, userId: userD.id });
  assert.equal(res.status, 403);
  res = await A.post('/api/social/groups/invite', { id: groupId, userId: userB.id });
  assert.equal(res.status, 200);
  res = await A.post('/api/social/groups/invite', { id: groupId, userId: userB.id });
  assert.equal(res.status, 409);
  snapB = (await B.get('/api/social/snapshot')).data;
  assert.equal(snapB.groupInvites.length, 1);
  res = await B.post('/api/social/groups/invite-respond', { id: snapB.groupInvites[0].id, accept: true });
  assert.equal(res.status, 200);
  // 群号加入
  res = await C.post('/api/social/groups/join', { code: groupCode.toLowerCase() });
  assert.equal(res.status, 200);
  res = await C.post('/api/social/groups/join', { code: groupCode });
  assert.equal(res.status, 409);
  // 非好友不能邀请
  res = await C.post('/api/social/groups/invite', { id: groupId, userId: userD.id });
  assert.equal(res.status, 403);
  ok('建群、好友邀请入群、群号加入、非成员发言/查看被拒');

  // ---- 权限：普通成员不能管理 ----
  res = await C.post('/api/social/groups/kick', { id: groupId, userId: userB.id });
  assert.equal(res.status, 403);
  res = await C.post('/api/social/groups/mute', { id: groupId, userId: userB.id, muted: true });
  assert.equal(res.status, 403);
  res = await C.post('/api/social/groups/admin', { id: groupId, userId: userC.id, admin: true });
  assert.equal(res.status, 403);
  res = await C.post('/api/social/groups/update', { id: groupId, name: '篡改' });
  assert.equal(res.status, 403);
  // 管理员：禁言普通成员、不能动群主和其他管理员
  res = await A.post('/api/social/groups/admin', { id: groupId, userId: userB.id, admin: true });
  assert.equal(res.status, 200);
  res = await B.post('/api/social/groups/mute', { id: groupId, userId: userA.id, muted: true });
  assert.equal(res.status, 403);
  res = await B.post('/api/social/groups/mute', { id: groupId, userId: userC.id, muted: true });
  assert.equal(res.status, 200);
  res = await C.post('/api/social/message', { groupId, text: '我被禁言了吗' });
  assert.equal(res.status, 403);
  res = await B.post('/api/social/groups/mute', { id: groupId, userId: userC.id, muted: false });
  assert.equal(res.status, 200);
  res = await C.post('/api/social/message', { groupId, text: '解禁了' });
  assert.equal(res.status, 200);
  // 管理员互踢 / 踢群主 被拒
  res = await A.post('/api/social/groups/admin', { id: groupId, userId: userC.id, admin: true });
  assert.equal(res.status, 200);
  res = await B.post('/api/social/groups/kick', { id: groupId, userId: userC.id });
  assert.equal(res.status, 403);
  res = await B.post('/api/social/groups/kick', { id: groupId, userId: userA.id });
  assert.equal(res.status, 403);
  res = await B.post('/api/social/groups/admin', { id: groupId, userId: userC.id, admin: false });
  assert.equal(res.status, 403);
  // 群主撤管理员后，管理员可踢普通成员；群主可直接踢管理员
  res = await A.post('/api/social/groups/admin', { id: groupId, userId: userC.id, admin: false });
  assert.equal(res.status, 200);
  res = await B.post('/api/social/groups/kick', { id: groupId, userId: userC.id });
  assert.equal(res.status, 200);
  snapC = (await C.get('/api/social/snapshot')).data;
  assert.equal(snapC.groups.length, 0);
  res = await C.post('/api/social/message', { groupId, text: '还在吗' });
  assert.equal(res.status, 403);
  res = await A.post('/api/social/groups/kick', { id: groupId, userId: userB.id });
  assert.equal(res.status, 200);
  snapB = (await B.get('/api/social/snapshot')).data;
  assert.equal(snapB.groups.length, 0);
  ok('成员/管理员/群主权限矩阵：禁言、解禁、任命、踢人边界全部符合规则');

  // ---- 群资料 / 群头像 / 加入开关 / 群主退群 ----
  res = await C.post('/api/social/groups/join', { code: groupCode });
  assert.equal(res.status, 200);
  res = await A.post('/api/social/profile', { avatarData: PNG_1PX });
  // 用群主上传的图片给群设置头像（复用上传接口再更新群）
  res = await A.post('/api/social/groups/update', { id: groupId, name: '夜间议事厅', intro: '改过的简介' });
  assert.equal(res.status, 200);
  res = await A.post('/api/social/groups/update', { id: groupId, avatarData: PNG_1PX });
  assert.equal(res.status, 200);
  let snapA2 = (await A.get('/api/social/snapshot')).data;
  let group = snapA2.groups.find((g) => g.id === groupId);
  assert.equal(group.name, '夜间议事厅');
  assert.equal(group.intro, '改过的简介');
  assert.match(group.avatar, /^\/api\/social\/avatars\/g-[a-f0-9]+\.png$/);
  assert.equal(group.role, 'owner');
  res = await A.post('/api/social/groups/update', { id: groupId, joinOpen: false });
  assert.equal(res.status, 200);
  res = await A.post('/api/social/groups/leave', { id: groupId });
  assert.equal(res.status, 400);
  res = await C.post('/api/social/groups/leave', { id: groupId });
  assert.equal(res.status, 200);
  res = await C.post('/api/social/groups/join', { code: groupCode });
  assert.equal(res.status, 403);
  res = await A.post('/api/social/groups/update', { id: groupId, joinOpen: true });
  assert.equal(res.status, 200);
  res = await C.post('/api/social/groups/join', { code: groupCode });
  assert.equal(res.status, 200);
  ok('群资料修改、群头像上传、关闭群号加入、群主不可退群');

  // ---- 解散 ----
  res = await C.post('/api/social/groups/dissolve', { id: groupId });
  assert.equal(res.status, 403);
  res = await A.post('/api/social/groups/dissolve', { id: groupId });
  assert.equal(res.status, 200);
  snapC = (await C.get('/api/social/snapshot')).data;
  assert.equal(snapC.groups.length, 0);
  res = await A.get(`/api/social/messages?group=${groupId}`);
  assert.equal(res.status, 404);
  ok('仅群主可解散群聊，解散后成员列表与会话一并清除');

  // ---- SSE ----
  const sseAbort = new AbortController();
  const sseRes = await fetch(`${BASE}/api/social/events`, { headers: { Cookie: A.cookie }, signal: sseAbort.signal });
  assert.equal(sseRes.status, 200);
  const reader = sseRes.body.getReader();
  const first = await reader.read();
  const decoder = new TextDecoder();
  assert.match(decoder.decode(first.value), /event: update/);
  sseAbort.abort();
  ok('会客厅 SSE 实时推送可连接并收到更新事件');

  // ---- 重启后的持久化 ----
  await A.post('/api/social/message', { to: userB.id, text: '重启后这句话还要在' });
  await stopServer();
  await startServer();
  const snapAfter = (await A.get('/api/social/snapshot')).data;
  assert.equal(snapAfter.me.signature, '慢慢来，比较快。');
  assert.match(snapAfter.me.avatar, /^\/api\/social\/avatars\/u-/);
  assert.equal(snapAfter.friends.length, 2);
  const msgsAfter = (await A.get(`/api/social/messages?with=${userB.id}`)).data;
  assert.ok(msgsAfter.messages.some((m) => m.text === '重启后这句话还要在'));
  assert.ok(fs.existsSync(path.join(TMP, 'social.json')));
  ok('服务重启后资料、好友、私聊记录完整保留');

  console.log(`\n全部通过：${passed} 组断言`);
}

main()
  .catch((error) => {
    console.error('\n测试失败:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await stopServer();
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* ignore */ }
  });
