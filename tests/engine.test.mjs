import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, validateOrders, resolveRound, generateAllAIOrders, createProposal,
  respondToProposal, getNode, ownedNodes, activeTreaty, submitHumanOrders,
  dissolveAlliance, FACTIONS,
  actionPointsForFood,
} from '../src/engine.mjs';

function seats(factions, allAI = false) {
  return factions.map((faction, index) => ({
    id: `p${index}`, name: `玩家${index + 1}`, faction, isAI: allAI,
  }));
}

test('创建对局时分配均衡起点与初始收入', () => {
  const game = createGame(seats(['dragon', 'bull', 'rat']));
  assert.equal(game.nodes.length, 25);
  assert.equal(game.players.length, 3);
  assert.equal(ownedNodes(game, 'p0').length, 3);
  assert.equal(ownedNodes(game, 'p1').length, 3);
  assert.equal(ownedNodes(game, 'p2').length, 3);
  assert.equal(new Set(game.nodes.filter((n) => n.owner).map((n) => n.owner)).size, 3);
  assert.equal(game.soloThreshold, 3);
  assert.equal(game.players.every((p) => p.ap === 3), true);
  assert.equal(game.players.every((p) => p.food === 5), true);
});

test('拓荒期禁止进攻玩家，但允许向无主据点派兵', () => {
  const game = createGame(seats(['dragon', 'bull']));
  const p0Village = ownedNodes(game, 'p0').find((n) => n.type === 'village');
  const p1 = ownedNodes(game, 'p1').find((n) => n.type === 'capital');
  assert.equal(validateOrders(game, 'p0', [{ type: 'move', from: p0Village.id, to: p1.id, troops: 1 }]).ok, false);

  const target = p0Village.edges.map((id) => getNode(game, id)).find((n) => !n.owner);
  p0Village.troops = target.troops + 1;
  const neutralMove = validateOrders(game, 'p0', [{ type: 'move', from: p0Village.id, to: target.id, troops: p0Village.troops }]);
  assert.equal(neutralMove.ok, true);
});

test('进攻结算要求严格高于防御力，胜利后占领并清空旧建筑', () => {
  const game = createGame(seats(['dragon', 'bull']));
  game.round = 4;
  game.players.forEach((p) => { p.submitted = false; });
  const p0Village = ownedNodes(game, 'p0').find((n) => n.type === 'village');
  const target = p0Village.edges.map((id) => getNode(game, id)).find((n) => !n.owner);
  target.building = 'faction';
  const originalMilitia = target.troops;
  p0Village.troops = originalMilitia + 2;
  resolveRound(game, { p0: [{ type: 'move', from: p0Village.id, to: target.id, troops: p0Village.troops }] });
  assert.equal(target.owner, 'p0');
  assert.ok(target.troops >= 1);
  assert.equal(target.building, null);
});

test('奶龙哺育可以直接占据相邻无主据点', () => {
  const game = createGame(seats(['dragon', 'bull', 'rat']));
  const source = ownedNodes(game, 'p0').find((n) => n.type === 'village');
  const target = source.edges.map((id) => getNode(game, id)).find((n) => !n.owner);
  game.players[0].submitted = false;
  const orders = [{ type: 'special', kind: 'nurture', from: source.id, to: target.id }];
  assert.equal(validateOrders(game, 'p0', orders).ok, true);
  resolveRound(game, { p0: orders });
  assert.equal(target.owner, 'p0');
  assert.equal(target.troops, 1);
});

test('互不结盟的玩家以相同兵力争夺同一中立据点时均撤回', () => {
  const game = createGame(seats(['dragon', 'bull']));
  game.round = 4;
  game.players.forEach((p) => { p.submitted = false; });
  const target = getNode(game, 9);
  const p0Source = getNode(game, 13);
  const p1Source = getNode(game, 15);
  p1Source.owner = 'p1';
  assert.ok(p0Source.edges.includes(target.id));
  assert.ok(p1Source.edges.includes(target.id));
  p0Source.troops = 3; p1Source.troops = 3;
  resolveRound(game, {
    p0: [{ type: 'move', from: p0Source.id, to: target.id, troops: 3 }],
    p1: [{ type: 'move', from: p1Source.id, to: target.id, troops: 3 }],
  });
  assert.equal(target.owner, null);
  assert.equal(target.troops, 2);
  assert.equal(p0Source.troops, 3);
  assert.equal(p1Source.troops, 3);
  assert.ok(game.logs.some((entry) => entry.text.includes('均撤回原据点')));
});

test('互不侵犯与贸易协定生效并在期限后失效', () => {
  const game = createGame(seats(['dragon', 'bull']));
  const proposal = createProposal(game, 'p0', 'p1', 'nap', 2);
  assert.equal(proposal.ok, true);
  assert.equal(respondToProposal(game, proposal.proposal.id, 'p1', true).ok, true);
  const nap = activeTreaty(game, 'p0', 'p1', 'nap');
  assert.ok(nap);
  assert.equal(nap.expiresRound, 3);
  assert.equal(hasAttackBlocked(game), true);

  game.proposals = game.proposals.filter((p) => p.status === 'pending');
  game.players.forEach((p) => { p.submitted = true; });
  const beforeFood0 = game.players[0].food;
  resolveRound(game, {});
  assert.equal(game.round, 2);
  assert.ok(game.players[0].food > beforeFood0);
  game.players.forEach((p) => { p.submitted = true; });
  resolveRound(game, {});
  assert.equal(game.round, 3);
  assert.equal(activeTreaty(game, 'p0', 'p1', 'nap'), null);
});

function hasAttackBlocked(game) {
  const clone = structuredClone(game);
  clone.round = 4;
  clone.players.forEach((p) => { p.submitted = false; });
  const p0 = ownedNodes(clone, 'p0').find((n) => n.type === 'village');
  const p1Capital = ownedNodes(clone, 'p1').find((n) => n.type === 'capital');
  p0.edges.push(p1Capital.id);
  const result = validateOrders(clone, 'p0', [{ type: 'move', from: p0.id, to: p1Capital.id, troops: 1 }]);
  return !result.ok && result.error.includes('互不侵犯');
}

test('正式同盟可以通知解除，并在下一回合开始失效', () => {
  const game = createGame(seats(['dragon', 'bull', 'rat']));
  const proposal = createProposal(game, 'p0', 'p1', 'alliance', null);
  assert.equal(proposal.ok, true);
  assert.equal(respondToProposal(game, proposal.proposal.id, 'p1', true).ok, true);
  assert.ok(activeTreaty(game, 'p0', 'p1', 'alliance'));
  assert.equal(dissolveAlliance(game, 'p0', 'p1').ok, true);
  assert.ok(activeTreaty(game, 'p0', 'p1', 'alliance'));
  game.players.forEach((p) => { p.submitted = true; });
  resolveRound(game, {});
  assert.equal(activeTreaty(game, 'p0', 'p1', 'alliance'), null);
});

test('AI 能生成合法指令并自动跑完一整局', () => {
  const game = createGame(seats(['dragon', 'bull', 'rat', 'pear'], true));
  let steps = 0;
  while (game.status === 'playing' && steps < 20) {
    const orders = generateAllAIOrders(game);
    for (const [playerId, playerOrders] of Object.entries(orders)) {
      const check = structuredClone(game);
      const ai = check.players.find((p) => p.id === playerId);
      ai.submitted = false;
      const result = validateOrders(check, playerId, playerOrders);
      assert.equal(result.ok, true, `${playerId} 第 ${game.round} 回合指令不合法: ${result.error}; ${JSON.stringify(playerOrders)}`);
    }
    resolveRound(game, orders);
    steps += 1;
  }
  assert.equal(game.status, 'finished');
  assert.ok(steps <= 12);
  assert.ok(game.winnerIds.length >= 1);
  assert.ok(game.finalScores.length >= 1);
});

test('终局计分时由最高分玩家获胜', () => {
  const game = createGame(seats(['dragon', 'bull'], false));
  game.round = game.maxRounds;
  game.players.forEach((p) => { p.submitted = true; });
  // Give player 1 one extra owned node so the score result is unambiguous.
  const neutral = game.nodes.find((n) => !n.owner);
  neutral.owner = 'p1';
  resolveRound(game, {});
  assert.equal(game.status, 'finished');
  assert.equal(game.winReason, '终局胜出');
  assert.deepEqual(game.winnerIds, ['p1']);
  assert.equal(game.finalScores[0].ids[0], 'p1');
});

test('提交人类指令会检查资源与和平期规则', () => {
  const game = createGame(seats(['dragon', 'bull', 'rat']));
  const p0 = ownedNodes(game, 'p0').find((n) => n.type === 'capital');
  const overBudget = submitHumanOrders(game, 'p0', [
    { type: 'recruit', nodeId: p0.id }, { type: 'recruit', nodeId: p0.id },
    { type: 'build', nodeId: p0.id, kind: 'faction' }, { type: 'recruit', nodeId: p0.id },
  ]);
  assert.equal(overBudget.ok, false);
});

test('四阵营元数据完整', () => {
  for (const id of Object.keys(FACTIONS)) {
    const f = FACTIONS[id];
    assert.ok(f.name && f.icon && f.building && f.energy && f.passive);
  }
});

test('玩家开局获得两张隐藏战术手牌且每回合最多打出一张', () => {
  const game = createGame(seats(['dragon', 'bull', 'rat']));
  assert.equal(game.players.every((p) => p.hand.length === 2), true);
  const ids = game.players.flatMap((p) => p.hand.map((card) => card.id));
  assert.equal(new Set(ids).size, 6);
  const [first, second] = game.players[0].hand;
  const result = validateOrders(game, 'p0', [
    { type: 'tactic', cardId: first.id },
    { type: 'tactic', cardId: second.id },
  ]);
  assert.equal(result.ok, false);
  assert.match(result.error, /最多打出一张/);
});

test('寅虎生肖牌提供进攻加成并帮助以少胜多', () => {
  const game = createGame(seats(['dragon', 'bull']));
  game.round = 4;
  const source = getNode(game, 13);
  const target = getNode(game, 9);
  const card = { id: 'test-tiger', type: 'tiger' };
  game.players[0].hand = [card];
  source.troops = 2;
  const orders = [{ type: 'tactic', cardId: card.id }, { type: 'move', from: source.id, to: target.id, troops: 2 }];
  assert.equal(validateOrders(game, 'p0', orders).ok, true);
  resolveRound(game, { p0: orders });
  assert.equal(target.owner, 'p0');
  assert.ok(game.logs.some((entry) => entry.text.includes('寅虎·破阵')));
});

test('亥猪生肖牌立即获得四份粮食', () => {
  const game = createGame(seats(['dragon', 'bull']));
  game.round = game.maxRounds;
  game.players[0].hand = [{ id: 'test-pig', type: 'pig' }];
  game.players[0].food = 2;
  resolveRound(game, { p0: [{ type: 'tactic', cardId: 'test-pig' }] });
  assert.equal(game.players[0].food, 6);
  assert.equal(game.players[0].hand.length, 0);
  assert.equal(game.tacticDiscard.some((card) => card.id === 'test-pig'), true);
});

test('粮食数量按档位决定行动点', () => {
  assert.equal(actionPointsForFood(0), 2);
  assert.equal(actionPointsForFood(3), 2);
  assert.equal(actionPointsForFood(4), 3);
  assert.equal(actionPointsForFood(7), 3);
  assert.equal(actionPointsForFood(8), 4);
  assert.equal(actionPointsForFood(11), 4);
  assert.equal(actionPointsForFood(12), 5);
  assert.equal(actionPointsForFood(20), 5);
});

test('申猴生肖牌可以复制本局上一张生肖牌效果', () => {
  const game = createGame(seats(['dragon', 'bull']));
  game.round = game.maxRounds;
  game.lastTacticType = 'pig';
  game.roundStartTacticType = 'pig';
  game.players[0].hand = [{ id: 'test-monkey', type: 'monkey' }];
  game.players[0].food = 2;
  resolveRound(game, { p0: [{ type: 'tactic', cardId: 'test-monkey' }] });
  assert.equal(game.players[0].food, 6);
  assert.ok(game.logs.some((entry) => entry.text.includes('模仿上一张生肖牌')));
});

test('卯兔生肖牌在首次失守时撤出两名守军', () => {
  const game = createGame(seats(['dragon', 'bull']));
  game.round = 4;
  const source = getNode(game, 13);
  const target = getNode(game, 9);
  const retreatTarget = getNode(game, 15);
  retreatTarget.owner = 'p1';
  retreatTarget.troops = 1;
  retreatTarget.capacity = 6;
  target.owner = 'p1';
  target.troops = 2;
  source.troops = 3;
  const card = { id: 'test-rabbit', type: 'rabbit' };
  game.players[1].hand = [card];
  const p1Orders = [{ type: 'tactic', cardId: card.id }];
  assert.equal(validateOrders(game, 'p1', p1Orders).ok, true);
  resolveRound(game, {
    p0: [{ type: 'move', from: source.id, to: target.id, troops: 3 }],
    p1: p1Orders,
  });
  assert.equal(target.owner, 'p0');
  assert.equal(retreatTarget.troops, 3);
  assert.ok(game.logs.some((entry) => entry.text.includes('卯兔·脱兔')));
});
