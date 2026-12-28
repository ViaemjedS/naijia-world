export const FACTIONS = {
  dragon: {
    id: 'dragon', name: '奶龙', icon: '🐉', energy: '奶力', building: '奶站',
    color: '#f2a93b', soft: '#fff1c7', dark: '#8d5511',
    motto: '连片成链，哺育万物', style: '扩张 · 恢复 · 滚雪球',
    passive: '奶链越完整，每回合获得的奶力与粮食越多。',
  },
  bull: {
    id: 'bull', name: '牛门', icon: '🐮', energy: '牛劲', building: '牛角堡',
    color: '#e96958', soft: '#ffe0da', dark: '#8e2e24',
    motto: '深沟高垒，一冲定音', style: '工事 · 防守 · 反击',
    passive: '牛角堡更便宜，守城与筑堡会积攒牛劲。',
  },
  rat: {
    id: 'rat', name: '鼠门', icon: '🐭', energy: '机敏', building: '地道口',
    color: '#7d70cf', soft: '#ebe6ff', dark: '#453887',
    motto: '地道所至，粮仓洞开', style: '机动 · 偷粮 · 骚扰',
    passive: '地道口彼此连通，失守时还能沿地道撤军。',
  },
  pear: {
    id: 'pear', name: '梨门', icon: '🍐', energy: '灵感', building: '梨园',
    color: '#4da875', soft: '#ddf4e5', dark: '#245f3d',
    motto: '一园百艺，合纵连横', style: '研究 · 贸易 · 外交',
    passive: '梨园产生灵感，可研究农桑、匠作、合纵三条流派。',
  },
};

export const FACTION_ORDER = ['dragon', 'bull', 'rat', 'pear'];
export const PEACE_ROUNDS = 3;

const BUILD_COST = { dragon: 2, bull: 2, rat: 2, pear: 3 };
const SCHOOL_NAMES = { farm: '农桑', craft: '匠作', diplomacy: '合纵' };
const TREATY_NAMES = { nap: '互不侵犯', trade: '贸易协定', alliance: '正式同盟' };

export const TACTICS = {
  rat: { name: '子鼠·穿隙', icon: '🐭', desc: '本回合你发起的进攻忽略目标 1 点防御力。' },
  ox: { name: '丑牛·镇岳', icon: '🐮', desc: '本回合你的所有据点防御力 +3。' },
  tiger: { name: '寅虎·破阵', icon: '🐯', desc: '本回合你发起的每次进攻战力 +3。' },
  rabbit: { name: '卯兔·脱兔', icon: '🐰', desc: '本回合首次失去据点时，最多 2 名守军撤往相邻己方据点。' },
  dragon: { name: '辰龙·君临', icon: '🐲', desc: '本回合首都与圣所防御 +2；控制至少 2 座圣所时改为 +4。' },
  snake: { name: '巳蛇·蜕皮', icon: '🐍', desc: '本回合首次失去据点时，立即获得 2 粮与 1 点阵营能量。' },
  horse: { name: '午马·奔袭', icon: '🐴', desc: '本回合从己方关隘或粮仓发起的进攻战力 +2。' },
  goat: { name: '未羊·献祭', icon: '🐐', desc: '从兵力最多的己方据点移出 1 名守军，获得 2 粮与 2 点阵营能量。' },
  monkey: { name: '申猴·变化', icon: '🐵', desc: '复制本局上一张其他生肖牌的效果；若还没有，则获得 1 粮与 1 点能量。' },
  rooster: { name: '酉鸡·司晨', icon: '🐔', desc: '立即获得 1 粮，并额外抽 1 张生肖牌。' },
  dog: { name: '戌狗·守夜', icon: '🐶', desc: '本回合首都与关隘防御 +2；正式盟友的所有据点防御 +1。' },
  pig: { name: '亥猪·丰食', icon: '🐷', desc: '立即获得 4 粮，但本回合你发起的进攻战力 -1。' },
};
const TACTIC_TYPES = Object.keys(TACTICS);

const NODE_META = [
  ['center', '万象圣所', 'sanctuary'],
  ['n_sanct', '晨星圣所', 'sanctuary'],
  ['e_sanct', '潮音圣所', 'sanctuary'],
  ['s_sanct', '暖炉圣所', 'sanctuary'],
  ['w_sanct', '晚霞圣所', 'sanctuary'],
  ['ne_pass', '桂影关', 'pass'],
  ['se_pass', '稻香关', 'pass'],
  ['sw_pass', '雾隐关', 'pass'],
  ['nw_pass', '云岭关', 'pass'],
  ['n_granary', '北境粮仓', 'granary'],
  ['e_granary', '东境粮仓', 'granary'],
  ['s_granary', '南境粮仓', 'granary'],
  ['w_granary', '西境粮仓', 'granary'],
  ['nw_top', '霜叶村', 'village'],
  ['nw_left', '蜜泉村', 'village'],
  ['ne_top', '风铃村', 'village'],
  ['ne_right', '麦浪村', 'village'],
  ['se_right', '珊瑚村', 'village'],
  ['se_bottom', '萤火村', 'village'],
  ['sw_bottom', '青苔村', 'village'],
  ['sw_left', '梨香村', 'village'],
  ['nw_capital', '云顶王城', 'capital'],
  ['ne_capital', '晨光王城', 'capital'],
  ['se_capital', '潮汐王城', 'capital'],
  ['sw_capital', '花庭王城', 'capital'],
];

const EDGE_PAIRS = [
  [0, 1], [0, 2], [0, 3], [0, 4],
  [1, 5], [1, 8], [1, 9],
  [2, 5], [2, 6], [2, 10],
  [3, 6], [3, 7], [3, 11],
  [4, 7], [4, 8], [4, 12],
  [5, 9], [5, 10], [6, 10], [6, 11],
  [7, 11], [7, 12], [8, 12], [8, 9],
  [9, 13], [9, 15], [10, 16], [10, 17],
  [11, 18], [11, 19], [12, 20], [12, 14],
  [21, 13], [21, 14], [22, 15], [22, 16],
  [23, 17], [23, 18], [24, 19], [24, 20],
];

const NODE_COORDS = [
  [450, 330], [450, 260], [520, 330], [450, 400], [380, 330],
  [560, 252], [560, 408], [340, 408], [340, 252],
  [450, 165], [690, 330], [450, 495], [210, 330],
  [327, 127], [160, 244], [573, 127], [740, 244],
  [740, 416], [573, 533], [327, 533], [160, 416],
  [174, 139], [726, 139], [726, 521], [174, 521],
];

const CAPITAL_GROUPS = {
  21: [13, 14],
  22: [15, 16],
  23: [17, 18],
  24: [19, 20],
};

const START_CORNERS = {
  2: [21, 23],
  3: [21, 22, 23],
  4: [21, 22, 23, 24],
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function createNodes(playerCount) {
  return NODE_META.map(([key, name, initialType], id) => {
    const [x, y] = NODE_COORDS[id];
    let type = initialType;
    if ((id === 2 || id === 4) && playerCount === 2) type = 'village';
    const capacity = type === 'capital' ? 8 : type === 'granary' || type === 'pass' ? 7 : 6;
    let troops = 1;
    if (type === 'granary' || type === 'pass' || type === 'sanctuary') troops = 2;
    if (type === 'capital') troops = 2;
    return {
      id, key, name, type, x, y, capacity, troops,
      militia: troops, owner: null, originalOwner: null,
      building: null, level: 0, edges: [],
    };
  });
}

function buildMap(playerCount, seats) {
  const nodes = createNodes(playerCount);
  for (const [a, b] of EDGE_PAIRS) {
    nodes[a].edges.push(b);
    nodes[b].edges.push(a);
  }

  const corners = START_CORNERS[playerCount];
  const activeCorners = new Set(corners);
  for (const corner of [21, 22, 23, 24]) {
    if (!activeCorners.has(corner)) {
      const node = nodes[corner];
      node.type = 'camp';
      node.name = node.name.replace('王城', '营地');
      node.capacity = 6;
      node.troops = 2;
      node.militia = 2;
    }
  }

  seats.forEach((seat, index) => {
    const corner = corners[index];
    const capital = nodes[corner];
    capital.owner = seat.id;
    capital.originalOwner = seat.id;
    capital.troops = 5;
    capital.capacity = 8;
    for (const id of CAPITAL_GROUPS[corner]) {
      const village = nodes[id];
      village.owner = seat.id;
      village.originalOwner = seat.id;
      village.troops = 3;
    }
  });
  return nodes;
}

function makePlayer(seat) {
  return {
    id: seat.id,
    name: seat.name,
    faction: seat.faction,
    isAI: Boolean(seat.isAI),
    food: 1,
    energy: 0,
    ap: 3,
    eliminated: false,
    submitted: false,
    schools: { farm: 0, craft: 0, diplomacy: 0 },
    sanctuaryStreak: 0,
    stats: { stolen: 0, defended: 0, captured: 0, built: 0 },
    aiProposalsMade: 0,
    hand: [],
  };
}

function nextRandom(game) {
  game.rngState = (Math.imul(game.rngState || 0x9e3779b9, 1664525) + 1013904223) >>> 0;
  return game.rngState / 4294967296;
}

function shuffleCards(game, cards) {
  for (let i = cards.length - 1; i > 0; i -= 1) {
    const j = Math.floor(nextRandom(game) * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

function drawTacticCards(game, player, count) {
  player.hand ||= [];
  for (let draw = 0; draw < count && player.hand.length < 3; draw += 1) {
    if (!game.tacticDeck?.length) {
      if (!game.tacticDiscard?.length) return;
      game.tacticDeck = shuffleCards(game, game.tacticDiscard.splice(0));
    }
    const card = game.tacticDeck.pop();
    if (card) player.hand.push(card);
  }
}

export function createGame(seats) {
  const playerCount = seats.length;
  const game = {
    round: 1,
    maxRounds: playerCount === 2 ? 10 : 12,
    peaceRounds: PEACE_ROUNDS,
    playerCount,
    soloThreshold: playerCount === 2 ? 2 : 3,
    coalitionThreshold: 4,
    nodes: buildMap(playerCount, seats),
    players: seats.map(makePlayer),
    treaties: [],
    proposals: [],
    proposalSeq: 1,
    logs: [],
    roundEvents: [],
    winnerIds: [],
    winReason: null,
    finalScores: null,
    status: 'playing',
    roundBuffs: {},
    aiProposalRound: 0,
    lastTacticType: null,
    roundStartTacticType: null,
    tacticDeck: [],
    tacticDiscard: [],
    cardSeq: 0,
    rngState: (Date.now() ^ 0x9e3779b9) >>> 0,
  };
  game.tacticDeck = [];
  for (const type of TACTIC_TYPES) {
    game.tacticDeck.push({ id: `card-${++game.cardSeq}`, type });
  }
  shuffleCards(game, game.tacticDeck);
  addLog(game, 'system', `第 1 回合开始。前 ${PEACE_ROUNDS} 回合为拓荒期，不能进攻其他玩家。`);
  startRound(game, true);
  generateAIDiplomacy(game);
  return game;
}

export function getFaction(id) {
  return FACTIONS[id];
}

export function getPlayer(game, id) {
  return game.players.find((p) => p.id === id) || null;
}

export function getNode(game, id) {
  return game.nodes[Number(id)] || null;
}

export function ownedNodes(game, playerId) {
  return game.nodes.filter((n) => n.owner === playerId);
}

export function activePlayers(game) {
  return game.players.filter((p) => !p.eliminated);
}

export function addLog(game, type, text) {
  const entry = { round: game.round, type, text, ts: Date.now() + game.logs.length };
  game.logs.push(entry);
  game.roundEvents.push(entry);
  if (game.logs.length > 120) game.logs.splice(0, game.logs.length - 120);
}

function ownedChainLength(game, playerId) {
  const owned = new Set(ownedNodes(game, playerId).map((n) => n.id));
  if (!owned.size) return 0;
  const roots = game.nodes.filter((n) => owned.has(n.id) && n.type === 'capital');
  if (!roots.length) roots.push(game.nodes.find((n) => owned.has(n.id)));
  const seen = new Set();
  const queue = roots.filter(Boolean).map((n) => n.id);
  while (queue.length) {
    const id = queue.shift();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const next of game.nodes[id].edges) {
      if (owned.has(next) && !seen.has(next)) queue.push(next);
    }
  }
  return seen.size;
}

export function getTunnelNodes(game, playerId) {
  return game.nodes.filter((n) => n.owner === playerId && n.building === 'faction');
}

export function getOrchardCount(game, playerId) {
  return game.nodes.filter((n) => n.owner === playerId && n.building === 'faction').length;
}

export function canRatTunnelLink(game, playerId, source, target) {
  const player = getPlayer(game, playerId);
  return Boolean(
    player?.faction === 'rat' && source && target && source.id !== target.id &&
    source.owner === playerId && target.owner === playerId &&
    source.building === 'faction' && target.building === 'faction'
  );
}

export function nodeYield(game, node) {
  if (!node.owner) return 0;
  const player = getPlayer(game, node.owner);
  let value = 1;
  if (node.type === 'capital' || node.type === 'granary') value += 1;
  if (node.level > 0) value += 1;
  if (node.building === 'faction' && player?.faction === 'pear') value += 1;
  return value;
}

export function nodeDefenseBonus(game, node) {
  if (!node.owner) return 0;
  const player = getPlayer(game, node.owner);
  let bonus = 0;
  if (node.type === 'capital') bonus += 2;
  if (node.type === 'pass') bonus += 2;
  if (node.type === 'sanctuary') bonus += 1;
  if (node.level > 0) bonus += 1;
  if (node.building === 'faction') {
    if (player?.faction === 'bull') bonus += 2;
    else if (player?.faction === 'dragon') bonus += 1;
  }
  if (player?.faction === 'pear' && player.schools.craft >= 2 && node.building === 'faction') bonus += 1;
  if (game.roundBuffs?.[`bull:${node.id}`]) bonus += 3;
  return bonus;
}

export function activeTreaty(game, a, b, type = null) {
  return game.treaties.find((t) => {
    if (t.status !== 'active') return false;
    if (type && t.type !== type) return false;
    return (t.a === a && t.b === b) || (t.a === b && t.b === a);
  }) || null;
}

export function hasNonAggression(game, a, b) {
  return Boolean(activeTreaty(game, a, b, 'nap') || activeTreaty(game, a, b, 'alliance'));
}

function activeAlliance(game, a, b) {
  return activeTreaty(game, a, b, 'alliance');
}

export function actionPointsForFood(food) {
  if (food >= 12) return 5;
  if (food >= 8) return 4;
  if (food >= 4) return 3;
  return 2;
}

function startRound(game, initial = false) {
  if (!initial) {
    game.round += 1;
    game.roundEvents = [];
  }
  game.roundBuffs = {};
  game.roundStartTacticType = game.lastTacticType || null;
  for (const node of game.nodes) delete node.newGuard;

  for (const treaty of game.treaties) {
    if (treaty.type === 'nap' && game.round >= treaty.expiresRound) treaty.status = 'expired';
    if (treaty.type === 'trade' && game.round >= treaty.expiresRound) treaty.status = 'expired';
    if (treaty.type === 'alliance' && treaty.breakAtRound && game.round >= treaty.breakAtRound) {
      treaty.status = 'dissolved';
      addLog(game, 'diplomacy', `🤝 ${playerName(game, treaty.a)} 与 ${playerName(game, treaty.b)} 的同盟已解除。`);
    }
  }
  game.proposals = game.proposals.filter((p) => p.status === 'pending' && p.round >= game.round - 1);

  for (const player of game.players) {
    if (player.eliminated) continue;
    const nodes = ownedNodes(game, player.id);
    let foodGain = nodes.reduce((sum, n) => sum + nodeYield(game, n), 0);
    for (const treaty of game.treaties) {
      if (treaty.status === 'active' && treaty.type === 'trade' && (treaty.a === player.id || treaty.b === player.id)) foodGain += 1;
      if (treaty.status === 'active' && treaty.type === 'alliance' && (treaty.a === player.id || treaty.b === player.id)) foodGain += 1;
    }
    if (player.faction === 'pear') foodGain += player.schools.farm;

    let energyGain = 1;
    if (player.faction === 'dragon') {
      const chain = ownedChainLength(game, player.id);
      energyGain = Math.max(1, Math.floor(chain / 3));
    } else if (player.faction === 'bull') {
      energyGain = 1 + Math.floor(nodes.filter((n) => n.building === 'faction').length / 2);
    } else if (player.faction === 'rat') {
      energyGain = 1 + Math.floor(nodes.filter((n) => n.building === 'faction').length / 2);
    } else if (player.faction === 'pear') {
      energyGain = 1 + nodes.filter((n) => n.building === 'faction').length;
    }
    player.food = clamp(player.food + foodGain, 0, 20);
    player.energy = clamp(player.energy + energyGain, 0, 10);
    player.ap = actionPointsForFood(player.food);
    player.submitted = false;
    if (player.isAI) player.submitted = true;
  }

  for (const player of activePlayers(game)) drawTacticCards(game, player, initial ? 2 : 1);

  if (!initial) addLog(game, 'round', `第 ${game.round} 回合开始，新的收入已经到账。`);
}

function playerName(game, id) {
  return getPlayer(game, id)?.name || '未知领主';
}

function factionOf(game, id) {
  const player = getPlayer(game, id);
  return player ? FACTIONS[player.faction] : null;
}

export function researchCost(level) {
  return level === 0 ? 2 : level === 1 ? 4 : 99;
}

export function buildCost(player, kind) {
  if (kind === 'upgrade') return 3;
  let cost = BUILD_COST[player.faction];
  if (player.faction === 'pear' && player.schools.craft >= 1) cost -= 1;
  if (player.faction === 'bull') cost = Math.max(1, cost);
  return Math.max(1, cost);
}

function orderCost(player, order) {
  if (order.type === 'tactic') return { ap: 0, food: 0, energy: 0 };
  if (order.type === 'recruit') return { ap: 1, food: 2, energy: 0 };
  if (order.type === 'build') return { ap: 1, food: buildCost(player, order.kind), energy: 0 };
  if (order.type === 'move') return { ap: 1, food: 0, energy: 0 };
  if (order.type === 'special') {
    if (player.faction === 'dragon') return { ap: 1, food: 2, energy: 0 };
    if (player.faction === 'bull') return { ap: 1, food: 0, energy: 3 };
    if (player.faction === 'rat') return { ap: 1, food: 0, energy: 0 };
    if (player.faction === 'pear') return { ap: 1, food: 0, energy: researchCost(player.schools[order.school] ?? 0) };
  }
  return { ap: 99, food: 99, energy: 99 };
}

function applyTacticCard(game, player, card) {
  const meta = TACTICS[card.type];
  if (!meta) return;
  if (card.type === 'monkey') {
    const copied = game.roundStartTacticType && game.roundStartTacticType !== 'monkey' ? game.roundStartTacticType : null;
    if (copied && TACTICS[copied]) {
      addLog(game, 'faction', `🐵 ${player.name} 打出「申猴·变化」，模仿上一张生肖牌「${TACTICS[copied].name}」。`);
      applyTacticCard(game, player, { ...card, type: copied });
    } else {
      player.food = clamp(player.food + 1, 0, 20);
      player.energy = clamp(player.energy + 1, 0, 10);
      addLog(game, 'faction', `🐵 ${player.name} 打出「申猴·变化」，获得 1 粮与 1 点${FACTIONS[player.faction].energy}。`);
    }
    return;
  }
  const key = `tactic:${card.type}:${player.id}`;
  if (card.type === 'rat') {
    game.roundBuffs[key] = true;
    addLog(game, 'faction', `🐭 ${player.name} 打出「子鼠·穿隙」，本回合进攻忽略目标 1 点防御。`);
  } else if (card.type === 'ox') {
    game.roundBuffs[key] = true;
    addLog(game, 'faction', `🐮 ${player.name} 打出「丑牛·镇岳」，本回合全部据点防御 +3。`);
  } else if (card.type === 'tiger') {
    game.roundBuffs[key] = true;
    addLog(game, 'faction', `🐯 ${player.name} 打出「寅虎·破阵」，本回合进攻战力 +3。`);
  } else if (card.type === 'rabbit') {
    game.roundBuffs[key] = true;
    addLog(game, 'faction', `🐰 ${player.name} 打出「卯兔·脱兔」，首次失守时最多撤出 2 名守军。`);
  } else if (card.type === 'dragon') {
    game.roundBuffs[key] = true;
    addLog(game, 'faction', `🐲 ${player.name} 打出「辰龙·君临」，首都与圣所获得额外防御。`);
  } else if (card.type === 'snake') {
    game.roundBuffs[key] = true;
    addLog(game, 'faction', `🐍 ${player.name} 打出「巳蛇·蜕皮」，首次失守时将获得资源补偿。`);
  } else if (card.type === 'horse') {
    game.roundBuffs[key] = true;
    addLog(game, 'faction', `🐴 ${player.name} 打出「午马·奔袭」，从关隘或粮仓发起的进攻 +2。`);
  } else if (card.type === 'goat') {
    const source = ownedNodes(game, player.id).filter((node) => node.troops > 0).sort((a, b) => b.troops - a.troops || a.id - b.id)[0];
    if (source) source.troops -= 1;
    player.food = clamp(player.food + 2, 0, 20);
    player.energy = clamp(player.energy + 2, 0, 10);
    addLog(game, 'faction', `🐐 ${player.name} 打出「未羊·献祭」，${source ? `从 ${source.name} 献出 1 名守军，` : ''}获得 2 粮与 2 点${FACTIONS[player.faction].energy}。`);
  } else if (card.type === 'rooster') {
    player.food = clamp(player.food + 1, 0, 20);
    drawTacticCards(game, player, 1);
    addLog(game, 'faction', `🐔 ${player.name} 打出「酉鸡·司晨」，获得 1 粮并额外抽 1 张生肖牌。`);
  } else if (card.type === 'dog') {
    game.roundBuffs[key] = true;
    addLog(game, 'faction', `🐶 ${player.name} 打出「戌狗·守夜」，首都与关隘防御 +2，并为正式盟友提供守护。`);
  } else if (card.type === 'pig') {
    player.food = clamp(player.food + 4, 0, 20);
    game.roundBuffs[key] = true;
    addLog(game, 'faction', `🐷 ${player.name} 打出「亥猪·丰食」，获得 4 粮，但本回合进攻战力 -1。`);
  }
  game.lastTacticType = card.type;
}

function tacticResourceGain(game, player, card) {
  if (!card) return { food: 0, energy: 0 };
  let type = card.type;
  if (type === 'monkey') {
    if (!game.roundStartTacticType) return { food: 1, energy: 1 };
    type = game.roundStartTacticType;
  }
  if (type === 'pig') return { food: 4, energy: 0 };
  if (type === 'rooster') return { food: 1, energy: 0 };
  if (type === 'goat') {
    const hasTroops = ownedNodes(game, player.id).some((node) => node.troops > 0);
    return hasTroops ? { food: 2, energy: 2 } : { food: 0, energy: 0 };
  }
  return { food: 0, energy: 0 };
}

export function validateOrders(game, playerId, rawOrders) {
  const player = getPlayer(game, playerId);
  if (!player) return { ok: false, error: '玩家不存在。' };
  if (player.eliminated) return { ok: false, error: '你已经没有可指挥的领地。' };
  if (player.submitted) return { ok: false, error: '本回合已经锁定部署。' };
  if (!Array.isArray(rawOrders)) return { ok: false, error: '指令格式不正确。' };
  if (rawOrders.length > 12) return { ok: false, error: '指令数量过多。' };

  let apUsed = 0;
  let foodUsed = 0;
  let energyUsed = 0;
  let foodGained = 0;
  let energyGained = 0;
  const outbound = new Map();
  const buildsOnNode = new Set();
  const virtualTroops = new Map(game.nodes.map((node) => [node.id, node.troops]));
  const virtualCapacity = new Map(game.nodes.map((node) => [node.id, node.capacity]));
  let nurtureCount = 0;
  let tacticCount = 0;
  const pivot = { ...player, schools: { ...player.schools } };

  for (const raw of rawOrders) {
    const order = raw || {};
    const from = order.from !== undefined ? Number(order.from) : null;
    const to = order.to !== undefined ? Number(order.to) : null;
    const nodeId = order.nodeId !== undefined ? Number(order.nodeId) : null;
    const cost = orderCost(pivot, order);
    apUsed += cost.ap;
    foodUsed += cost.food;
    energyUsed += cost.energy;

    if (order.type === 'tactic') {
      tacticCount += 1;
      if (tacticCount > 1) return { ok: false, error: '每回合最多打出一张生肖牌。' };
      const card = player.hand?.find((item) => item.id === order.cardId);
      if (!card) return { ok: false, error: '这张生肖牌不在你的手牌中。' };
      const gain = tacticResourceGain(game, player, card);
      foodGained += gain.food;
      energyGained += gain.energy;
    } else if (order.type === 'recruit') {
      const node = getNode(game, nodeId);
      if (!node || node.owner !== playerId) return { ok: false, error: '只能在己方据点招募。' };
      const nextTroops = (virtualTroops.get(nodeId) || 0) + 2;
      if (nextTroops > (virtualCapacity.get(nodeId) || node.capacity)) return { ok: false, error: `${node.name} 的驻军容量不足。` };
      virtualTroops.set(nodeId, nextTroops);
    } else if (order.type === 'build') {
      const node = getNode(game, nodeId);
      if (!node || node.owner !== playerId) return { ok: false, error: '只能在己方据点建设。' };
      if (buildsOnNode.has(nodeId)) return { ok: false, error: '同一据点每回合只能执行一次建设。' };
      buildsOnNode.add(nodeId);
      if (order.kind === 'faction') {
        if (node.building) return { ok: false, error: `${node.name} 已经有阵营建筑。` };
        const count = ownedNodes(game, playerId).filter((n) => n.building === 'faction').length;
        if ((player.faction === 'rat' || player.faction === 'pear') && count >= 3) return { ok: false, error: '该类建筑最多建造 3 座。' };
        if (player.faction === 'bull') {
          virtualCapacity.set(nodeId, (virtualCapacity.get(nodeId) || node.capacity) + 1);
          energyGained += 1;
        }
      } else if (order.kind === 'upgrade') {
        if (node.level > 0) return { ok: false, error: `${node.name} 已经完成升级。` };
        virtualCapacity.set(nodeId, (virtualCapacity.get(nodeId) || node.capacity) + 2);
      } else {
        return { ok: false, error: '未知的建设类型。' };
      }
    } else if (order.type === 'move') {
      const source = getNode(game, from);
      const target = getNode(game, to);
      const troops = Number(order.troops);
      if (!source || !target) return { ok: false, error: '行军目标不存在。' };
      if (source.owner !== playerId) return { ok: false, error: '只能从己方据点派兵。' };
      if (!source.edges.includes(target.id) && !canRatTunnelLink(game, playerId, source, target)) return { ok: false, error: '行军目标必须与出发据点相邻，或由地道口相连。' };
      if (!Number.isInteger(troops) || troops < 1) return { ok: false, error: '至少需要派出 1 名兵力。' };
      outbound.set(from, (outbound.get(from) || 0) + troops);
      if (outbound.get(from) > source.troops) return { ok: false, error: `${source.name} 可派出的兵力不足。` };
      if (target.owner && target.owner !== playerId) {
        if (game.round <= game.peaceRounds) return { ok: false, error: `拓荒期内不能进攻其他玩家（第 ${game.peaceRounds + 1} 回合开战）。` };
        if (hasNonAggression(game, playerId, target.owner)) return { ok: false, error: `你与 ${playerName(game, target.owner)} 有互不侵犯或同盟协议。` };
      }
    } else if (order.type === 'special') {
      if (player.faction === 'dragon') {
        if (order.kind !== 'nurture') return { ok: false, error: '奶龙只能发动哺育。' };
        const source = getNode(game, from);
        const target = getNode(game, to);
        if (!source || !target || source.owner !== playerId || !source.edges.includes(target.id) || target.owner) return { ok: false, error: '哺育必须选择相邻的无主据点。' };
        nurtureCount += 1;
        if (nurtureCount > 1) return { ok: false, error: '每回合只能哺育一次。' };
      } else if (player.faction === 'bull') {
        if (order.kind !== 'charge') return { ok: false, error: '牛门只能发动牛角冲阵。' };
        const node = getNode(game, nodeId);
        if (!node || node.owner !== playerId) return { ok: false, error: '冲阵目标必须是己方据点。' };
      } else if (player.faction === 'rat') {
        if (order.kind !== 'steal') return { ok: false, error: '鼠门只能发动搬运。' };
        const source = getNode(game, from);
        const target = getNode(game, to);
        if (!source || !target || source.owner !== playerId || !source.edges.includes(target.id)) return { ok: false, error: '搬运必须选择相邻的敌方据点。' };
        if (!target.owner || target.owner === playerId) return { ok: false, error: '搬运目标必须是其他玩家。' };
        if (game.round <= game.peaceRounds) return { ok: false, error: `拓荒期内不能进行敌对行动（第 ${game.peaceRounds + 1} 回合开战）。` };
        if (hasNonAggression(game, playerId, target.owner)) return { ok: false, error: '不能对签约方发动搬运。' };
      } else if (player.faction === 'pear') {
        if (order.kind !== 'research') return { ok: false, error: '梨门只能进行研究。' };
        if (!['farm', 'craft', 'diplomacy'].includes(order.school)) return { ok: false, error: '未知的梨门流派。' };
        const level = pivot.schools[order.school] || 0;
        if (level >= 2) return { ok: false, error: `${SCHOOL_NAMES[order.school]}已经达到最高等级。` };
      }
    } else {
      return { ok: false, error: '包含未知指令。' };
    }

    if (order.type === 'special' && player.faction === 'pear') {
      pivot.schools[order.school] = (pivot.schools[order.school] || 0) + 1;
    }
  }

  if (apUsed > player.ap) return { ok: false, error: `行动点不足：需要 ${apUsed}，只有 ${player.ap}。` };
  if (foodUsed > player.food + foodGained) return { ok: false, error: `粮食不足：需要 ${foodUsed}，只有 ${player.food + foodGained}。` };
  if (energyUsed > player.energy + energyGained) return { ok: false, error: `${FACTIONS[player.faction].energy}不足：需要 ${energyUsed}，只有 ${player.energy + energyGained}。` };
  return { ok: true };
}

export function submitHumanOrders(game, playerId, orders) {
  const result = validateOrders(game, playerId, orders);
  if (!result.ok) return result;
  return { ok: true, orders: orders.map((o) => ({ ...o })) };
}

function findOwnerAt(game, nodeId) {
  return game.nodes[nodeId]?.owner || null;
}

function retreatThroughTunnel(game, player, node, troops) {
  if (player.faction !== 'rat' || troops <= 0) return 0;
  const entrances = game.nodes.filter((n) => n.owner === player.id && n.building === 'faction' && n.id !== node.id);
  if (!entrances.length) return 0;
  const target = entrances.sort((a, b) => (b.capacity - b.troops) - (a.capacity - a.troops))[0];
  const room = Math.max(0, target.capacity - target.troops);
  const saved = Math.min(room, Math.ceil(troops / 2));
  if (saved > 0) {
    target.troops += saved;
    addLog(game, 'battle', `🐭 ${player.name} 的 ${saved} 名守军沿地道撤往 ${target.name}。`);
  }
  return saved;
}

function captureNode(game, node, newOwner, troops) {
  const oldOwner = node.owner;
  node.owner = newOwner;
  node.troops = troops;
  node.building = null;
  node.level = 0;
  node.capacity = node.type === 'capital' ? 8 : node.type === 'granary' || node.type === 'pass' ? 7 : 6;
  delete node.newGuard;
  if (newOwner) {
    const player = getPlayer(game, newOwner);
    if (player) player.stats.captured += 1;
  }
  return oldOwner;
}

function retreatWithRabbit(game, defender, node) {
  const key = `tactic:rabbit:${defender.id}`;
  const usedKey = `tactic:rabbit-used:${defender.id}`;
  if (!game.roundBuffs?.[key] || game.roundBuffs?.[usedKey] || node.troops <= 0) return 0;
  const destinations = node.edges.map((id) => game.nodes[id]).filter((target) => target.owner === defender.id && target.troops < target.capacity);
  let remaining = Math.min(2, node.troops);
  let saved = 0;
  for (const target of destinations) {
    if (remaining <= 0) break;
    const room = target.capacity - target.troops;
    const moved = Math.min(remaining, room);
    if (moved > 0) {
      target.troops += moved;
      remaining -= moved;
      saved += moved;
    }
  }
  if (saved > 0) {
    game.roundBuffs[usedKey] = true;
    addLog(game, 'battle', `🐰 ${defender.name} 触发「卯兔·脱兔」，${saved} 名守军从 ${node.name} 撤往相邻据点。`);
  }
  return saved;
}

function resolveAttack(game, targetId, attacks) {
  const node = game.nodes[targetId];
  const defenderId = node.owner;
  const defender = defenderId ? getPlayer(game, defenderId) : null;
  let defenderTroops = node.troops;
  let defenderBonus = nodeDefenseBonus(game, node);
  if (defender) {
    if (game.roundBuffs?.[`tactic:ox:${defender.id}`]) defenderBonus += 3;
    if (game.roundBuffs?.[`tactic:dragon:${defender.id}`] && (node.type === 'capital' || node.type === 'sanctuary')) {
      defenderBonus += sanctuaryCount(game, [defender.id]) >= 2 ? 4 : 2;
    }
    if (game.roundBuffs?.[`tactic:dog:${defender.id}`] && (node.type === 'capital' || node.type === 'pass')) defenderBonus += 2;
    const alliance = game.treaties.find((treaty) => treaty.status === 'active' && treaty.type === 'alliance' && (treaty.a === defender.id || treaty.b === defender.id));
    if (alliance) {
      const allyId = alliance.a === defender.id ? alliance.b : alliance.a;
      if (game.roundBuffs?.[`tactic:dog:${allyId}`]) defenderBonus += 1;
    }
  }
  const ratCount = new Set(attacks.filter((attack) => game.roundBuffs?.[`tactic:rat:${attack.playerId}`]).map((attack) => attack.playerId)).size;
  defenderBonus = Math.max(0, defenderBonus - ratCount);

  let totalAttackTroops = attacks.reduce((sum, a) => sum + a.troops, 0);
  let attackerPower = totalAttackTroops;
  for (const attack of attacks) {
    if (game.roundBuffs?.[`bull:${attack.from}`] && getPlayer(game, attack.playerId)?.faction === 'bull') attackerPower += 3;
    if (game.roundBuffs?.[`tactic:horse:${attack.playerId}`] && ['pass', 'granary'].includes(game.nodes[attack.from].type)) attackerPower += 2;
  }
  const tigerCount = new Set(attacks.filter((attack) => game.roundBuffs?.[`tactic:tiger:${attack.playerId}`]).map((attack) => attack.playerId)).size;
  const pigCount = new Set(attacks.filter((attack) => game.roundBuffs?.[`tactic:pig:${attack.playerId}`]).map((attack) => attack.playerId)).size;
  attackerPower = Math.max(0, attackerPower + tigerCount * 3 - pigCount);
  const defenderPower = defenderTroops + defenderBonus;

  const defenderLabel = defender ? `${defender.name}（${FACTIONS[defender.faction].name}）` : '中立守军';
  addLog(game, 'battle', `⚔️ ${attacks.map((a) => `${playerName(game, a.playerId)} 投入 ${a.troops} 兵`).join('、')} 进攻 ${node.name}（${defenderLabel}，防御力 ${defenderPower}）。`);

  if (attackerPower > defenderPower) {
    const loss = defenderPower > 0 ? Math.max(1, Math.floor(defenderPower / 2)) : 0;
    const surviving = totalAttackTroops - Math.min(totalAttackTroops, loss);
    const main = attacks.slice().sort((a, b) => b.troops - a.troops || String(a.playerId).localeCompare(String(b.playerId)))[0];
    const mainShare = Math.max(1, Math.round(surviving * (main.troops / totalAttackTroops)));
    // Surviving allied troops return home except for the main attacker, who occupies the node.
    for (const attack of attacks) {
      if (attack === main) continue;
      const back = Math.max(0, attack.troops - Math.ceil(loss * (attack.troops / totalAttackTroops)));
      const origin = game.nodes[attack.from];
      if (origin.owner === attack.playerId) origin.troops = Math.min(origin.capacity, origin.troops + back);
    }
    const occupying = Math.min(node.capacity, Math.max(1, mainShare));
    if (defender) retreatWithRabbit(game, defender, node);
    const oldOwner = captureNode(game, node, main.playerId, occupying);
    if (oldOwner && oldOwner !== main.playerId) {
      addLog(game, 'battle', `🏴 ${playerName(game, main.playerId)} 攻占了 ${node.name}，${playerName(game, oldOwner)} 失去该据点。`);
      if (defender) defender.sanctuaryStreak = 0;
      const snakeKey = `tactic:snake:${oldOwner}`;
      const snakeUsedKey = `tactic:snake-used:${oldOwner}`;
      if (defender && game.roundBuffs?.[snakeKey] && !game.roundBuffs?.[snakeUsedKey]) {
        game.roundBuffs[snakeUsedKey] = true;
        defender.food = clamp(defender.food + 2, 0, 20);
        defender.energy = clamp(defender.energy + 1, 0, 10);
        addLog(game, 'faction', `🐍 ${defender.name} 触发「巳蛇·蜕皮」，失去 ${node.name} 后获得 2 粮与 1 点${FACTIONS[defender.faction].energy}。`);
      }
    } else {
      addLog(game, 'battle', `🏴 ${playerName(game, main.playerId)} 占领了中立据点 ${node.name}。`);
    }
    return { targetId, captured: true, by: main.playerId, oldOwner };
  }

  const loss = Math.max(1, Math.ceil(attackerPower / 2));
  const remaining = Math.max(0, defenderTroops - loss);
  let saved = 0;
  if (defender && remaining > 0) saved = retreatThroughTunnel(game, defender, node, remaining);
  node.troops = Math.max(0, remaining - saved);
  addLog(game, 'battle', `🛡 ${defenderLabel} 守住了 ${node.name}，剩余 ${node.troops} 名守军；进攻方损失惨重。`);
  if (defender) {
    defender.stats.defended += 1;
    if (defender.faction === 'dragon' || defender.faction === 'bull') {
      defender.energy = clamp(defender.energy + 1, 0, 10);
      addLog(game, 'battle', `✨ ${defender.name} 因成功守城获得 1 点${FACTIONS[defender.faction].energy}。`);
    }
  }
  return { targetId, captured: false, by: null, oldOwner: defenderId };
}

export function resolveRound(game, ordersByPlayer) {
  if (game.status !== 'playing') return;
  game.roundEvents = [];
  for (const proposal of game.proposals) {
    if (proposal.status === 'pending') proposal.status = 'expired';
  }
  const activeIds = new Set(activePlayers(game).map((p) => p.id));
  const actions = [];
  for (const [playerId, orders] of Object.entries(ordersByPlayer || {})) {
    if (!activeIds.has(playerId) || !Array.isArray(orders)) continue;
    for (const order of orders) actions.push({ ...order, playerId });
  }
  // Resolve zodiac cards first so immediate resource gains are available to other orders.
  actions.sort((a, b) => (b.type === 'tactic' ? 1 : 0) - (a.type === 'tactic' ? 1 : 0));

  // 1. Recruitment, construction, faction development and non-move orders.
  const moveOrders = [];
  for (const order of actions) {
    const player = getPlayer(game, order.playerId);
    if (!player || player.eliminated) continue;
    const cost = orderCost(player, order);
    if (player.ap < cost.ap || player.food < cost.food || player.energy < cost.energy) continue;

    if (order.type === 'tactic') {
      const marker = `tactic-used:${player.id}`;
      if (game.roundBuffs[marker]) continue;
      const cardIndex = player.hand?.findIndex((card) => card.id === order.cardId) ?? -1;
      if (cardIndex < 0) continue;
      const [card] = player.hand.splice(cardIndex, 1);
      game.roundBuffs[marker] = true;
      game.tacticDiscard ||= [];
      game.tacticDiscard.push(card);
      applyTacticCard(game, player, card);
    } else if (order.type === 'recruit') {
      const node = game.nodes[order.nodeId];
      if (!node || node.owner !== player.id || node.troops + 2 > node.capacity) continue;
      player.ap -= cost.ap; player.food -= cost.food;
      node.troops += 2;
      node.newGuard = (node.newGuard || 0) + 2;
    } else if (order.type === 'build') {
      const node = game.nodes[order.nodeId];
      if (!node || node.owner !== player.id) continue;
      if (order.kind === 'faction') {
        if (node.building) continue;
        const count = ownedNodes(game, player.id).filter((n) => n.building === 'faction').length;
        if ((player.faction === 'rat' || player.faction === 'pear') && count >= 3) continue;
        player.ap -= cost.ap; player.food -= cost.food;
        node.building = 'faction';
        if (player.faction === 'bull') {
          node.capacity += 1;
          player.energy = clamp(player.energy + 1, 0, 10);
        }
        player.stats.built += 1;
        addLog(game, 'build', `🏗 ${player.name} 在 ${node.name} 建成了${FACTIONS[player.faction].building}。`);
      } else if (order.kind === 'upgrade') {
        if (node.level > 0) continue;
        player.ap -= cost.ap; player.food -= cost.food;
        node.level = 1;
        node.capacity += 2;
        player.stats.built += 1;
        addLog(game, 'build', `🏘 ${player.name} 将 ${node.name} 升级为城镇，粮食产量与驻军上限提高。`);
      }
    } else if (order.type === 'special') {
      if (player.faction === 'dragon' && order.kind === 'nurture') {
        const source = game.nodes[order.from];
        const target = game.nodes[order.to];
        if (!source || source.owner !== player.id || !target || target.owner || !source.edges.includes(target.id)) continue;
        player.ap -= cost.ap; player.food -= cost.food;
        target.owner = player.id;
        target.troops = 1;
        target.building = null;
        target.level = 0;
        target.newGuard = 1;
        player.stats.captured += 1;
        addLog(game, 'faction', `🐉 ${player.name} 哺育了 ${target.name}，一名幼龙民兵在此扎根。`);
      } else if (player.faction === 'bull' && order.kind === 'charge') {
        const node = game.nodes[order.nodeId];
        if (!node || node.owner !== player.id) continue;
        player.ap -= cost.ap; player.energy -= cost.energy;
        game.roundBuffs[`bull:${node.id}`] = true;
        addLog(game, 'faction', `🐮 ${player.name} 在 ${node.name} 吹响牛角，本回合该据点的攻防获得 +3。`);
      } else if (player.faction === 'rat' && order.kind === 'steal') {
        const source = game.nodes[order.from];
        const target = game.nodes[order.to];
        if (!source || source.owner !== player.id || !target || !target.owner || target.owner === player.id || !source.edges.includes(target.id)) continue;
        const victim = getPlayer(game, target.owner);
        if (!victim) continue;
        if (game.round <= game.peaceRounds || hasNonAggression(game, player.id, victim.id)) continue;
        player.ap -= cost.ap;
        const bonus = target.building === 'faction' ? 1 : 0;
        const stolen = Math.min(victim.food, 2 + bonus);
        if (stolen > 0) {
          victim.food -= stolen;
          player.food = clamp(player.food + stolen, 0, 20);
          player.energy = clamp(player.energy + 1, 0, 10);
          player.stats.stolen += stolen;
          addLog(game, 'faction', `🐭 ${player.name} 从 ${target.name} 搬走了 ${victim.name} 的 ${stolen} 份粮食，并获得 1 点机敏。`);
        } else {
          addLog(game, 'faction', `🐭 ${player.name} 潜入 ${target.name}，但对方粮仓空空如也。`);
        }
      } else if (player.faction === 'pear' && order.kind === 'research') {
        const level = player.schools[order.school] ?? 0;
        if (level >= 2) continue;
        player.ap -= cost.ap; player.energy -= cost.energy;
        player.schools[order.school] = level + 1;
        addLog(game, 'faction', `🍐 ${player.name} 将「${SCHOOL_NAMES[order.school]}」研究至 ${level + 1} 级。`);
      }
    } else if (order.type === 'move') {
      player.ap -= cost.ap;
      moveOrders.push(order);
    }
  }

  // 2. Deduct and route all movement. Friendly moves settle first; hostile moves become attacks.
  const friendlyMoves = [];
  const hostileMoves = [];
  const outgoingBySource = new Map();
  for (const order of moveOrders) {
    const player = getPlayer(game, order.playerId);
    const source = game.nodes[order.from];
    const target = game.nodes[order.to];
    const troops = Number(order.troops);
    if (!player || player.eliminated || !source || source.owner !== player.id || !target) continue;
    if (!source.edges.includes(target.id) && !canRatTunnelLink(game, player.id, source, target)) continue;
    if (!Number.isInteger(troops) || troops < 1) continue;
    const key = `${order.playerId}:${order.from}`;
    const already = outgoingBySource.get(key) || 0;
    // Newly recruited troops cannot march in the same round.
    const available = source.troops - (source.newGuard || 0) - already;
    if (available < troops) continue;
    outgoingBySource.set(key, already + troops);
    source.troops -= troops;
    if (target.owner === player.id) {
      friendlyMoves.push({ ...order, troops });
    } else if (target.owner && (game.round <= game.peaceRounds || hasNonAggression(game, player.id, target.owner))) {
      source.troops += troops;
    } else {
      hostileMoves.push({ ...order, troops });
    }
  }

  for (const move of friendlyMoves) {
    const target = game.nodes[move.to];
    const room = Math.max(0, target.capacity - target.troops);
    const arriving = Math.min(room, move.troops);
    target.troops += arriving;
    if (arriving < move.troops) {
      const source = game.nodes[move.from];
      source.troops = Math.min(source.capacity, source.troops + move.troops - arriving);
    }
  }

  const attackGroups = new Map();
  for (const move of hostileMoves) {
    if (!attackGroups.has(move.to)) attackGroups.set(move.to, []);
    attackGroups.get(move.to).push(move);
  }
  for (const [targetId, rawAttacks] of attackGroups) {
    const node = game.nodes[Number(targetId)];
    let attacks = rawAttacks;
    const attackingPlayers = [...new Set(rawAttacks.map((a) => a.playerId))];
    if (attackingPlayers.length > 1) {
      const coalitions = new Map();
      for (const attack of rawAttacks) {
        let allyId = null;
        for (const otherId of attackingPlayers) {
          if (otherId !== attack.playerId && activeAlliance(game, attack.playerId, otherId)) allyId = otherId;
        }
        const key = [attack.playerId, allyId].filter(Boolean).sort().join('|');
        if (!coalitions.has(key)) coalitions.set(key, []);
        coalitions.get(key).push(attack);
      }
      const ranked = [...coalitions.values()].sort((a, b) => b.reduce((s, x) => s + x.troops, 0) - a.reduce((s, x) => s + x.troops, 0));
      const best = ranked[0].reduce((s, x) => s + x.troops, 0);
      const tied = ranked.filter((group) => group.reduce((s, x) => s + x.troops, 0) === best);
      if (tied.length > 1) {
        for (const attack of rawAttacks) {
          const origin = game.nodes[attack.from];
          if (origin.owner === attack.playerId) origin.troops = Math.min(origin.capacity, origin.troops + attack.troops);
        }
        addLog(game, 'battle', `🛑 多支互不统属的军队同时争夺 ${node.name}，兵力相当、互不相让，本轮均撤回原据点。`);
        continue;
      }
      const chosen = new Set(ranked[0]);
      for (const attack of rawAttacks) {
        if (chosen.has(attack)) continue;
        const origin = game.nodes[attack.from];
        if (origin.owner === attack.playerId) origin.troops = Math.min(origin.capacity, origin.troops + attack.troops);
      }
      if (chosen.size !== rawAttacks.length) addLog(game, 'battle', `↩️ 多支军队同时进攻 ${node.name}，只有投入兵力最多的一方继续进攻，其余军队撤回。`);
      attacks = rawAttacks.filter((attack) => chosen.has(attack));
    }
    resolveAttack(game, Number(targetId), attacks);
  }

  // 3. Remove eliminated players and broken treaties.
  for (const player of game.players) {
    if (player.eliminated) continue;
    if (ownedNodes(game, player.id).length === 0) {
      player.eliminated = true;
      player.submitted = true;
      game.treaties.forEach((t) => {
        if (t.status === 'active' && (t.a === player.id || t.b === player.id)) t.status = 'broken';
      });
      addLog(game, 'system', `💀 ${player.name} 失去了所有据点，退出这场争夺。`);
    }
  }

  for (const player of game.players) player.submitted = true;
  checkRoundEnd(game);
}

function sanctuaryCount(game, playerIds) {
  const ids = new Set(playerIds);
  return game.nodes.filter((n) => n.type === 'sanctuary' && ids.has(n.owner)).length;
}

function checkRoundEnd(game) {
  if (game.status !== 'playing') return;
  const alive = activePlayers(game);
  const aliveIds = new Set(alive.map((p) => p.id));

  // Coalition streak check. The alliance must have existed before the first counted round.
  const alliances = game.treaties.filter((t) => t.type === 'alliance' && t.status === 'active' && aliveIds.has(t.a) && aliveIds.has(t.b));
  for (const alliance of alliances) {
    const count = sanctuaryCount(game, [alliance.a, alliance.b]);
    if (count >= game.coalitionThreshold && alliance.createdRound < game.round) {
      alliance.streak = (alliance.streak || 0) + 1;
      addLog(game, 'system', `🤝 ${playerName(game, alliance.a)} 与 ${playerName(game, alliance.b)} 合计控制 ${count} 座圣所（${alliance.streak}/2）。`);
      if (alliance.streak >= 2) {
        finishGame(game, [alliance.a, alliance.b], '共治胜利', `同盟连续两回合控制 ${game.coalitionThreshold} 座圣所。`);
        return;
      }
    } else {
      alliance.streak = 0;
    }
  }

  for (const player of alive) {
    const count = sanctuaryCount(game, [player.id]);
    if (count >= game.soloThreshold) {
      player.sanctuaryStreak += 1;
      addLog(game, 'system', `🏛 ${player.name} 控制 ${count} 座圣所（${player.sanctuaryStreak}/2）。`);
      if (player.sanctuaryStreak >= 2) {
        finishGame(game, [player.id], '霸权胜利', `连续两回合控制至少 ${game.soloThreshold} 座圣所。`);
        return;
      }
    } else {
      player.sanctuaryStreak = 0;
    }
  }

  if (game.round >= game.maxRounds) {
    finishByScore(game);
    return;
  }
  startRound(game);
  generateAIDiplomacy(game);
}

function playerScore(game, playerId) {
  const nodes = ownedNodes(game, playerId);
  let score = nodes.length;
  for (const node of nodes) {
    if (node.type === 'sanctuary') score += 2;
    if (node.type === 'capital') score += 2;
  }
  return score;
}

function finishByScore(game) {
  const alive = activePlayers(game);
  const used = new Set();
  const groups = [];
  for (const alliance of game.treaties.filter((t) => t.type === 'alliance' && t.status === 'active' && !t.breakAtRound)) {
    const a = getPlayer(game, alliance.a);
    const b = getPlayer(game, alliance.b);
    if (!a || !b || a.eliminated || b.eliminated || used.has(a.id) || used.has(b.id)) continue;
    used.add(a.id); used.add(b.id);
    groups.push({
      ids: [a.id, b.id], names: `${a.name} & ${b.name}`,
      score: playerScore(game, a.id) + playerScore(game, b.id),
      sanctuaries: sanctuaryCount(game, [a.id, b.id]),
      troops: ownedNodes(game, a.id).concat(ownedNodes(game, b.id)).reduce((s, n) => s + n.troops, 0),
      alliance: true,
    });
  }
  for (const player of alive) {
    if (used.has(player.id)) continue;
    groups.push({
      ids: [player.id], names: player.name,
      score: playerScore(game, player.id),
      sanctuaries: sanctuaryCount(game, [player.id]),
      troops: ownedNodes(game, player.id).reduce((s, n) => s + n.troops, 0),
      alliance: false,
    });
  }
  groups.sort((a, b) => b.score - a.score || b.sanctuaries - a.sanctuaries || b.troops - a.troops);
  game.finalScores = groups;
  if (!groups.length) {
    finishGame(game, [], '无人胜出', '所有领主都失去了领地。');
    return;
  }
  const winners = groups[0];
  finishGame(game, winners.ids, winners.alliance ? '同盟胜出' : '终局胜出', `第 ${game.maxRounds} 回合结束，按领地、圣所与首都结算胜出。`);
}

function finishGame(game, winnerIds, reason, detail) {
  game.status = 'finished';
  game.winnerIds = winnerIds;
  game.winReason = reason;
  game.winDetail = detail;
  if (!game.finalScores) game.finalScores = buildFinalScoreTable(game);
  const names = winnerIds.map((id) => playerName(game, id)).join('、') || '无人';
  addLog(game, 'system', `🏆 ${names} 获胜：${reason}。${detail}`);
}

function buildFinalScoreTable(game) {
  return activePlayers(game).map((p) => ({
    ids: [p.id], names: p.name, score: playerScore(game, p.id),
    sanctuaries: sanctuaryCount(game, [p.id]),
    troops: ownedNodes(game, p.id).reduce((s, n) => s + n.troops, 0), alliance: false,
  })).sort((a, b) => b.score - a.score || b.sanctuaries - a.sanctuaries || b.troops - a.troops);
}

// ---------- Diplomacy ----------

export function createProposal(game, fromId, targetId, type, duration = 3) {
  if (game.status !== 'playing') return { ok: false, error: '对局已经结束。' };
  const from = getPlayer(game, fromId);
  const target = getPlayer(game, targetId);
  if (!from || !target || fromId === targetId) return { ok: false, error: '请选择另一位领主作为使者目的地。' };
  if (from.eliminated || target.eliminated) return { ok: false, error: '对方已经退出对局。' };
  if (!['nap', 'trade', 'alliance'].includes(type)) return { ok: false, error: '未知的协议类型。' };
  const existing = game.proposals.find((p) => p.status === 'pending' && p.from === fromId && p.to === targetId && p.type === type);
  if (existing) return { ok: false, error: '你已向对方发出相同提议，请等待回应。' };
  if (game.proposals.some((p) => p.from === fromId && p.round === game.round && p.envoy) && !game.__bypassEnvoyLimit) {
    return { ok: false, error: '本回合的使者已经派出，请在下一回合再派遣。' };
  }

  if (type === 'nap' || type === 'trade') {
    const activeSame = activeTreaty(game, fromId, targetId, type);
    if (activeSame) return { ok: false, error: `双方已经存在有效的${TREATY_NAMES[type]}。` };
  }
  if (type === 'trade' && !activeTreaty(game, fromId, targetId, 'nap')) {
    return { ok: false, error: '签订贸易协定前，必须先与对方建立互不侵犯条约。' };
  }
  if (type === 'alliance') {
    if (activeTreaty(game, fromId, targetId, 'alliance')) return { ok: false, error: '双方已经互为同盟。' };
    const fromAllied = game.treaties.some((t) => t.type === 'alliance' && t.status === 'active' && (t.a === fromId || t.b === fromId));
    const targetAllied = game.treaties.some((t) => t.type === 'alliance' && t.status === 'active' && (t.a === targetId || t.b === targetId));
    if (fromAllied || targetAllied) return { ok: false, error: '正式同盟每人最多只能有一个，需先解除现有同盟。' };
  }

  const safeDuration = clamp(Number(duration) || 3, 2, 4);
  const proposal = {
    id: `p${game.proposalSeq++}`, from: fromId, to: targetId, type,
    duration: type === 'alliance' ? null : safeDuration,
    round: game.round, status: 'pending', envoy: true, createdRound: game.round,
  };
  game.proposals.push(proposal);
  addLog(game, 'diplomacy', `🕊 ${from.name} 向 ${target.name} 派出使者，提议签订「${TREATY_NAMES[type]}」。`);
  return { ok: true, proposal };
}

export function respondToProposal(game, proposalId, responderId, accept) {
  const proposal = game.proposals.find((p) => p.id === proposalId);
  if (!proposal || proposal.status !== 'pending') return { ok: false, error: '这份提议已经失效。' };
  if (proposal.to !== responderId) return { ok: false, error: '只有收到提议的领主可以回应。' };
  const from = getPlayer(game, proposal.from);
  const to = getPlayer(game, proposal.to);
  if (!accept) {
    proposal.status = 'rejected';
    addLog(game, 'diplomacy', `✉️ ${to.name} 婉拒了 ${from.name} 的「${TREATY_NAMES[proposal.type]}」提议。`);
    return { ok: true };
  }
  if (from.eliminated || to.eliminated) {
    proposal.status = 'rejected';
    return { ok: false, error: '其中一方已经退出对局。' };
  }
  if (proposal.type === 'alliance') {
    const busy = game.treaties.some((t) => t.type === 'alliance' && t.status === 'active' && (t.a === from.id || t.b === from.id || t.a === to.id || t.b === to.id));
    if (busy) {
      proposal.status = 'rejected';
      return { ok: false, error: '其中一方已经拥有正式同盟。' };
    }
  }
  if (proposal.type === 'trade' && !activeTreaty(game, from.id, to.id, 'nap')) {
    proposal.status = 'rejected';
    return { ok: false, error: '互不侵犯条约已失效，无法签订贸易协定。' };
  }

  proposal.status = 'accepted';
  const existingNap = proposal.type === 'trade' ? activeTreaty(game, from.id, to.id, 'nap') : null;
  const expiresRound = proposal.type === 'alliance' ? null : existingNap ? existingNap.expiresRound : game.round + proposal.duration;
  if (proposal.type === 'alliance') {
    game.treaties.forEach((t) => {
      if (t.status === 'active' && ['nap', 'trade'].includes(t.type) && ((t.a === from.id && t.b === to.id) || (t.a === to.id && t.b === from.id))) {
        t.status = 'superseded';
      }
    });
  }
  const treaty = {
    id: `t${Date.now()}_${game.treaties.length}`,
    type: proposal.type, a: from.id, b: to.id, status: 'active',
    createdRound: game.round, expiresRound, breakAtRound: null,
  };
  if (proposal.type === 'alliance' && game.playerCount === 2) {
    proposal.status = 'rejected';
    return { ok: false, error: '两人对局不开放正式同盟。' };
  }
  game.treaties.push(treaty);
  const until = expiresRound ? `，有效期至第 ${expiresRound - 1} 回合结束` : '';
  addLog(game, 'diplomacy', `🤝 ${from.name} 与 ${to.name} 正式签订「${TREATY_NAMES[proposal.type]}」${until}。`);
  if (proposal.type === 'nap' && game.playerCount > 2) {
    // no automatic messages
  }
  return { ok: true, treaty };
}

export function dissolveAlliance(game, playerId, targetId) {
  const treaty = activeTreaty(game, playerId, targetId, 'alliance');
  if (!treaty) return { ok: false, error: '双方没有有效的正式同盟。' };
  if (treaty.breakAtRound) return { ok: false, error: '解除同盟的通知已经发出。' };
  treaty.breakAtRound = game.round + 1;
  treaty.streak = 0;
  addLog(game, 'diplomacy', `📜 ${playerName(game, playerId)} 向 ${playerName(game, targetId)} 发出解除同盟通知，同盟将在下一回合开始时失效。`);
  return { ok: true };
}

function evaluateAIProposal(game, proposal) {
  const ai = getPlayer(game, proposal.to);
  const proposer = getPlayer(game, proposal.from);
  if (!ai || !proposer) return false;
  const nodesOf = (pid) => ownedNodes(game, pid).length;
  const leader = activePlayers(game).slice().sort((a, b) => nodeYieldTotal(game, b.id) - nodeYieldTotal(game, a.id))[0];
  if (proposal.type === 'nap') return proposal.duration <= 3 && proposer.id !== leader?.id;
  if (proposal.type === 'trade') return Boolean(activeTreaty(game, ai.id, proposer.id, 'nap'));
  if (proposal.type === 'alliance') {
    if (game.playerCount === 2) return false;
    return game.round <= 3 && proposer.id !== leader?.id && nodesOf(ai.id) <= nodesOf(proposer.id) + 2;
  }
  return false;
}

function nodeYieldTotal(game, playerId) {
  return ownedNodes(game, playerId).reduce((sum, node) => sum + nodeYield(game, node), 0);
}

export function aiRespondToProposal(game, proposal) {
  const target = getPlayer(game, proposal.to);
  if (!target?.isAI) return null;
  const accept = evaluateAIProposal(game, proposal);
  respondToProposal(game, proposal.id, target.id, accept);
  return accept;
}

export function generateAIDiplomacy(game) {
  if (game.status !== 'playing') return;
  if (game.aiProposalRound === game.round) return;
  if (game.round > 2) return;
  const ais = activePlayers(game).filter((p) => p.isAI && p.aiProposalsMade === 0);
  if (!ais.length) return;
  const ai = ais[0];
  if (game.treaties.some((t) => t.status === 'active' && (t.a === ai.id || t.b === ai.id))) return;
  const candidates = activePlayers(game).filter((p) => p.id !== ai.id);
  if (!candidates.length) return;
  // Prefer a human target in demo games so diplomacy is visible.
  const target = candidates.find((p) => !p.isAI) || candidates[0];
  game.aiProposalRound = game.round;
  ai.aiProposalsMade += 1;
  game.__bypassEnvoyLimit = true;
  const result = createProposal(game, ai.id, target.id, 'nap', 2);
  delete game.__bypassEnvoyLimit;
  if (!result.ok) return;
  if (target.isAI) {
    aiRespondToProposal(game, result.proposal);
  } else if (!ai.isAI) {
    aiRespondToProposal(game, result.proposal);
  }
}

export function respondToProposalForAI(game, proposalId, accept) {
  return respondToProposal(game, proposalId, getPlayer(game, proposalId)?.id, accept);
}

export function resolveAIProposal(game, proposal) {
  const target = getPlayer(game, proposal.to);
  if (!target?.isAI) return proposal;
  const accept = evaluateAIProposal(game, proposal);
  respondToProposal(game, proposal.id, target.id, accept);
  return proposal;
}

// ---------- AI Orders ----------

function frontierScore(game, node) {
  return node.edges.filter((id) => game.nodes[id].owner !== node.owner).length;
}

function treatyBlocks(game, a, b) {
  return hasNonAggression(game, a, b);
}

function generateAIOrdersMutable(game, playerId) {
  const player = getPlayer(game, playerId);
  if (!player || player.eliminated) return [];
  let ap = player.ap;
  let food = player.food;
  let energy = player.energy;
  const orders = [];
  const reservedOut = new Map();
  const freshGuards = new Map();
  const freshlyNurtured = new Set();
  const builtThisRound = new Set();
  const virtualTroops = new Map(game.nodes.map((n) => [n.id, n.troops]));
  const virtualEnergy = new Map();
  let nurtured = false;
  const owned = () => game.nodes.filter((n) => n.owner === playerId);

  const canSpend = (cAp, cFood, cEnergy = 0) => ap >= cAp && food >= cFood && energy >= cEnergy;
  const spend = (cAp, cFood, cEnergy = 0) => { ap -= cAp; food -= cFood; energy -= cEnergy; };
  const addRecruit = (node) => {
    if (!canSpend(1, 2)) return false;
    if (node.troops + 2 > node.capacity) return false;
    spend(1, 2); node.troops += 2; freshGuards.set(node.id, (freshGuards.get(node.id) || 0) + 2);
    orders.push({ type: 'recruit', nodeId: node.id });
    return true;
  };
  const addBuild = (node, kind) => {
    const cost = buildCost(player, kind);
    if (!canSpend(1, cost) || builtThisRound.has(node.id)) return false;
    if (kind === 'faction') {
      if (node.building) return false;
      const count = owned().filter((n) => n.building === 'faction').length;
      if ((player.faction === 'rat' || player.faction === 'pear') && count >= 3) return false;
      spend(1, cost); builtThisRound.add(node.id); node.building = 'faction';
      if (player.faction === 'bull') { node.capacity += 1; energy = clamp(energy + 1, 0, 10); }
      orders.push({ type: 'build', nodeId: node.id, kind });
      return true;
    }
    if (node.level > 0) return false;
    spend(1, cost); builtThisRound.add(node.id); node.level = 1; node.capacity += 2;
    orders.push({ type: 'build', nodeId: node.id, kind });
    return true;
  };
  const addMove = (source, target, troops) => {
    const already = reservedOut.get(source.id) || 0;
    const fresh = freshGuards.get(source.id) || 0;
    if (ap < 1 || source.troops - already - fresh < troops || troops < 1) return false;
    ap -= 1; reservedOut.set(source.id, already + troops);
    source.troops -= troops;
    orders.push({ type: 'move', from: source.id, to: target.id, troops });
    return true;
  };

  if (player.hand?.length) {
    const hostileNeighbour = owned().some((node) => node.edges.some((id) => {
      const target = game.nodes[id];
      return target.owner && target.owner !== playerId && game.round > game.peaceRounds && !treatyBlocks(game, playerId, target.owner);
    }));
    const scores = {
      rat: hostileNeighbour ? 5 : 2,
      ox: hostileNeighbour ? 5 : 2,
      tiger: hostileNeighbour ? 7 : 1,
      rabbit: hostileNeighbour ? 4 : 1,
      dragon: ownedNodes(game, player.id).filter((n) => n.type === 'sanctuary').length >= 2 ? 7 : 3,
      snake: hostileNeighbour ? 4 : 1,
      horse: hostileNeighbour && owned().some((n) => ['pass', 'granary'].includes(n.type)) ? 6 : 2,
      goat: energy < 5 ? 5 : 2,
      monkey: game.roundStartTacticType ? 5 : 1,
      rooster: player.hand.length <= 2 ? 5 : 3,
      dog: hostileNeighbour ? 4 : 2,
      pig: food < 8 ? 7 : 1,
    };
    const card = player.hand.slice().sort((a, b) => (scores[b.type] || 0) - (scores[a.type] || 0))[0];
    if (card && (scores[card.type] || 0) >= 4) {
      player.hand = player.hand.filter((item) => item.id !== card.id);
      orders.push({ type: 'tactic', cardId: card.id });
      const effectiveType = card.type === 'monkey' ? (game.roundStartTacticType || null) : card.type;
      if (card.type === 'monkey' && !effectiveType) {
        food = clamp(food + 1, 0, 20);
        energy = clamp(energy + 1, 0, 10);
      } else if (effectiveType === 'pig') food = clamp(food + 4, 0, 20);
      else if (effectiveType === 'rooster') food = clamp(food + 1, 0, 20);
      else if (effectiveType === 'goat') { food = clamp(food + 2, 0, 20); energy = clamp(energy + 2, 0, 10); }
    }
  }

  // Special faction development first, so each AI has a recognizable style.
  if (player.faction === 'dragon') {
    if (canSpend(1, 2) && !nurtured) {
      const choice = owned().flatMap((source) => source.edges.map((id) => ({ source, target: game.nodes[id] })))
        .find(({ target }) => !target.owner);
      if (choice) {
        spend(1, 2); nurtured = true;
        choice.target.owner = playerId; choice.target.troops = 1; choice.target.building = null; choice.target.level = 0;
        freshlyNurtured.add(choice.target.id);
        orders.push({ type: 'special', kind: 'nurture', from: choice.source.id, to: choice.target.id });
      }
    }
    const buildingNode = owned().filter((n) => !freshlyNurtured.has(n.id)).sort((a, b) => frontierScore(game, b) - frontierScore(game, a)).find((n) => !n.building);
    if (buildingNode && canSpend(1, buildCost(player, 'faction'))) {
      addBuild(buildingNode, 'faction');
      // Energy changes immediately for validation in dragon's case only food/ap change.
    }
  } else if (player.faction === 'bull') {
    const frontier = owned().filter((n) => n.building !== 'faction').sort((a, b) => frontierScore(game, b) - frontierScore(game, a))[0];
    if (frontier) addBuild(frontier, 'faction');
    if (ap >= 1 && energy >= 3) {
      const chargeNode = owned().sort((a, b) => frontierScore(game, b) - frontierScore(game, a))[0];
      if (chargeNode) {
        ap -= 1; energy -= 3;
        orders.push({ type: 'special', kind: 'charge', nodeId: chargeNode.id });
        virtualEnergy.set(chargeNode.id, true);
      }
    }
  } else if (player.faction === 'rat') {
    const tunnelNodes = owned().filter((n) => n.building === 'faction');
    if (tunnelNodes.length < 2) {
      const candidate = owned().filter((n) => !n.building).sort((a, b) => frontierScore(game, b) - frontierScore(game, a))[0];
      if (candidate) addBuild(candidate, 'faction');
    }
    if (game.round > game.peaceRounds && ap >= 1) {
      const stealPair = owned().flatMap((source) => source.edges.map((id) => ({ source, target: game.nodes[id] })))
        .find(({ target }) => target.owner && target.owner !== playerId && !treatyBlocks(game, playerId, target.owner) && getPlayer(game, target.owner)?.food > 0);
      if (stealPair) {
        ap -= 1;
        const victim = getPlayer(game, stealPair.target.owner);
        const amount = Math.min(victim.food, stealPair.target.building === 'faction' ? 3 : 2);
        victim.food -= amount; food = clamp(food + amount, 0, 20); energy = clamp(energy + 1, 0, 10);
        orders.push({ type: 'special', kind: 'steal', from: stealPair.source.id, to: stealPair.target.id });
      }
    }
  } else if (player.faction === 'pear') {
    const orchardCount = owned().filter((n) => n.building === 'faction').length;
    const orchardSite = owned().filter((n) => !n.building).sort((a, b) => nodeYield(game, b) - nodeYield(game, a) || frontierScore(game, a) - frontierScore(game, b))[0];
    if (orchardCount < 3 && orchardSite) addBuild(orchardSite, 'faction');
    const schoolOrder = ['craft', 'farm', 'diplomacy'];
    schoolOrder.sort((a, b) => player.schools[a] - player.schools[b]);
    for (const school of schoolOrder) {
      if (ap < 1) break;
      const level = player.schools[school] || 0;
      const cost = researchCost(level);
      if (level < 2 && energy >= cost) {
        ap -= 1; energy -= cost; player.schools[school] = level + 1;
        orders.push({ type: 'special', kind: 'research', school });
      }
    }
  }

  // Build or recruit before expansion.
  while (ap >= 1 && food >= 2) {
    const recruitNode = owned().filter((n) => !freshlyNurtured.has(n.id) && n.troops + 2 <= n.capacity && !reservedOut.has(n.id))
      .sort((a, b) => (frontierScore(game, b) * 2 + (b.type === 'capital' ? 1 : 0)) - (frontierScore(game, a) * 2 + (a.type === 'capital' ? 1 : 0)))[0];
    if (!recruitNode) break;
    if (!addRecruit(recruitNode)) break;
    if (ap <= 0) break;
    if (food < 2) break;
  }

  // Expand into neutral nodes and, after the peace period, attack weaker neighbours.
  let guard = 0;
  while (ap >= 1 && guard < 8) {
    guard += 1;
    const moves = [];
    for (const source of owned()) {
      const committed = reservedOut.get(source.id) || 0;
      const fresh = freshGuards.get(source.id) || 0;
      const available = Math.max(0, source.troops - committed - fresh);
      if (available < 1) continue;
      for (const targetId of source.edges) {
        const target = game.nodes[targetId];
        if (target.owner === playerId) continue;
        let required = 1;
        let kind = 'neutral';
        if (!target.owner) {
          required = target.troops + 1;
        } else {
          kind = 'enemy';
          if (game.round <= game.peaceRounds || treatyBlocks(game, playerId, target.owner)) continue;
          let attackBonus = virtualEnergy.get(source.id) && player.faction === 'bull' ? 3 : 0;
          required = target.troops + nodeDefenseBonus(game, target) - attackBonus + 1;
          const occupant = getPlayer(game, target.owner);
          if (occupant?.faction === 'bull' && target.building === 'faction') required += 0;
        }
        if (available >= required && available >= 2) {
          // Leave one defender at home unless this is the capital with spare troops.
          const send = Math.min(available, Math.max(required, Math.ceil(available * 0.65)));
          const keep = available - send;
          if (keep >= 1 || available >= required) {
            const value = (target.type === 'sanctuary' ? 8 : target.type === 'capital' ? 7 : target.type === 'granary' ? 5 : kind === 'enemy' ? 3 : 2) + send / 10;
            moves.push({ source, target, troops: send, kind, value, required });
          }
        }
      }
    }
    if (!moves.length) break;
    moves.sort((a, b) => b.value - a.value);
    const chosen = moves[0];
    if (!addMove(chosen.source, chosen.target, chosen.troops)) break;
  }

  return orders;
}

export function generateAIOrders(game, playerId) {
  // AI planning runs against a structured clone so candidate actions never mutate the real game.
  const simulation = structuredClone(game);
  return generateAIOrdersMutable(simulation, playerId);
}

export function generateAllAIOrders(game) {
  const all = {};
  for (const player of activePlayers(game)) {
    if (player.isAI) all[player.id] = generateAIOrders(game, player.id);
  }
  return all;
}

export function sanitizeOrdersForPublic(roomOrders) {
  return {};
}

export function countryLabel(faction) {
  return FACTIONS[faction]?.name || faction;
}

export function getNodeYield(game, node) {
  return nodeYield(game, node);
}

export function getTotalYield(game, playerId) {
  return ownedNodes(game, playerId).reduce((sum, node) => sum + nodeYield(game, node), 0);
}

export function getResearchCost(level) {
  return researchCost(level);
}
