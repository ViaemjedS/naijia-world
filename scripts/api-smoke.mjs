const base = process.env.BASE_URL || 'http://localhost:4173';
const suffix = Math.random().toString(36).slice(2, 9);
const a = `api-a-${suffix}`;
const b = `api-b-${suffix}`;

async function call(path, body, method = 'POST') {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(`${path}: ${data.error || response.status}`);
  return data;
}

const created = await call('/api/rooms', { clientId: a, name: '甲领主', maxPlayers: 2, aiFill: false });
const code = created.room.id;
const joined = await call(`/api/rooms/${code}/join`, { clientId: b, name: '乙领主' });
if (joined.room.members.length !== 2) throw new Error('第二位玩家没有正确加入房间');

await call(`/api/rooms/${code}/faction`, { clientId: a, faction: 'dragon' });
await call(`/api/rooms/${code}/faction`, { clientId: b, faction: 'bull' });
const started = await call(`/api/rooms/${code}/start`, { clientId: a });
if (started.room.status !== 'playing' || started.game.players.length !== 2) throw new Error('两人联机对局未能开始');
if (started.game.players.find((p) => p.id === a)?.hand.length !== 2) throw new Error('当前玩家没有收到开局战术手牌');
if (started.game.players.find((p) => p.id === b)?.hand.length !== 0) throw new Error('其他玩家的手牌没有被隐藏');

const chatted = await call(`/api/rooms/${code}/chat`, { clientId: a, text: '联机聊天验收' });
if (chatted.room.chat.length !== 1 || chatted.room.chat[0].text !== '联机聊天验收') throw new Error('聊天消息未进入房间内存');
const chatStateForB = await call(`/api/rooms/${code}/state?clientId=${encodeURIComponent(b)}`, null, 'GET');
if (chatStateForB.room.chat[0]?.name !== '甲领主') throw new Error('其他玩家无法通过房间状态收到聊天消息');
if (chatStateForB.game.players.find((p) => p.id === b)?.hand.length !== 2) throw new Error('第二位玩家没有收到自己的战术手牌');
if (chatStateForB.game.players.find((p) => p.id === a)?.hand.length !== 0) throw new Error('第一位玩家的手牌向对手泄露');

const proposed = await call(`/api/rooms/${code}/propose`, { clientId: a, targetId: b, type: 'nap', duration: 2 });
const proposal = proposed.game.proposals.find((p) => p.from === a && p.to === b && p.status === 'pending');
if (!proposal) throw new Error('使者提议未进入等待回应状态');
const accepted = await call(`/api/rooms/${code}/respondProposal/${proposal.id}`, { clientId: b, accept: true });
if (!accepted.game.treaties.some((t) => t.type === 'nap' && t.status === 'active')) throw new Error('互不侵犯协议未生效');

const waiting = await call(`/api/rooms/${code}/submit`, { clientId: a, orders: [] });
if (waiting.game.round !== 1 || waiting.game.players.find((p) => p.id === a).submitted !== true) throw new Error('第一位玩家提交后应等待另一位玩家');
const resolved = await call(`/api/rooms/${code}/submit`, { clientId: b, orders: [] });
if (resolved.game.round !== 2) throw new Error('两位玩家都提交后没有进入下一回合');

const rematched = await call(`/api/rooms/${code}/rematch`, { clientId: a });
if (rematched.room.chat.length !== 0) throw new Error('新开一局时聊天记录没有清空');

console.log(`联机 API 验收通过：房间 ${code} 完成加入、选阵营、聊天、结盟、双人提交、回合结算与临时聊天清理。`);
