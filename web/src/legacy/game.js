const ic = (name, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="/assets/icons.svg#i-${name}"></use></svg>`;

const FACTIONS = {
  dragon: { id: 'dragon', name: '奶龙', icon: ic('dragon-head'), energy: '奶力', building: '奶站', color: '#c08c2e', soft: '#f4e5c2', dark: '#6f4c12', motto: '连片成链，哺育万物', style: '扩张 · 恢复 · 滚雪球', passive: '奶链越完整，每回合获得的奶力与粮食越多。哺育可无伤占据相邻无主据点。' },
  bull: { id: 'bull', name: '牛门', icon: ic('bull-horns'), energy: '牛劲', building: '牛角堡', color: '#b4503c', soft: '#f2dcd0', dark: '#6e2a1e', motto: '深沟高垒，一冲定音', style: '工事 · 防守 · 反击', passive: '牛角堡提供额外防御与驻军容量。牛劲可在关键据点发动 +3 攻防的牛角冲阵。' },
  rat: { id: 'rat', name: '鼠门', icon: ic('rat'), energy: '机敏', building: '地道口', color: '#6d639e', soft: '#e5dff0', dark: '#403a66', motto: '地道所至，粮仓洞开', style: '机动 · 偷粮 · 骚扰', passive: '地道口彼此连通，可一回合换防；失守时守军沿地道撤退。搬运可窃取相邻敌人粮草。' },
  pear: { id: 'pear', name: '梨门', icon: ic('pear'), energy: '灵感', building: '梨园', color: '#5c8752', soft: '#e3ecd8', dark: '#33512c', motto: '一园百艺，合纵连横', style: '研究 · 贸易 · 外交', passive: '梨园提供粮食并产生额外灵感，可研究农桑、匠作、合纵三条流派。' },
};
const FACTION_ORDER = ['dragon', 'bull', 'rat', 'pear'];
const SCHOOLS = {
  farm: { name: '农桑', icon: ic('wheat'), desc: '每级每回合 +1 粮' },
  craft: { name: '匠作', icon: ic('flat-hammer'), desc: '1级建设 -1 粮；2级梨园 +1 防' },
  diplomacy: { name: '合纵', icon: ic('dove'), desc: '强化外交与同盟收益' },
};
const NODE_ICONS = { sanctuary: ic('star-altar'), granary: ic('wheat'), pass: ic('temple-gate'), village: ic('village'), capital: ic('castle'), camp: ic('camping-tent') };
const NODE_NAMES = { sanctuary: '圣所', granary: '粮仓', pass: '关隘', village: '村落', capital: '王城', camp: '遗落营地' };
const NODE_GLYPHS = { sanctuary: '圣', granary: '粮', pass: '关', village: '村', capital: '都', camp: '营' };
const FACTION_SEALS = { dragon: '奶', bull: '牛', rat: '鼠', pear: '梨' };
const NODE_TYPE_COLORS = { sanctuary: '#b97820', granary: '#a76828', pass: '#68736a', village: '#54805f', capital: '#a4523f', camp: '#796952' };
const NODE_TYPE_SOFT = { sanctuary: '#f8e5b7', granary: '#f3dcb9', pass: '#e0e4db', village: '#dcebdc', capital: '#f2d4c9', camp: '#e7decf' };
const TREATY_NAMES = { nap: '互不侵犯', trade: '贸易协定', alliance: '正式同盟' };
const NPC_ORDER = { nap: 6, alliance: 9 };
const TACTICS = {
  rat: { name: '子鼠·穿隙', icon: ic('rat'), desc: '本回合你发起的进攻忽略目标 1 点防御力。', tone: 'night' },
  ox: { name: '丑牛·镇岳', icon: ic('bull'), desc: '本回合你的所有据点防御力 +3。', tone: 'wall' },
  tiger: { name: '寅虎·破阵', icon: ic('tiger-head'), desc: '本回合你发起的每次进攻战力 +3。', tone: 'levy' },
  rabbit: { name: '卯兔·脱兔', icon: ic('rabbit-head'), desc: '本回合首次失去据点时，最多 2 名守军撤往相邻己方据点。', tone: 'mind' },
  dragon: { name: '辰龙·君临', icon: ic('dragon-head'), desc: '本回合首都与圣所防御 +2；控制至少 2 座圣所时改为 +4。', tone: 'gold' },
  snake: { name: '巳蛇·蜕皮', icon: ic('snake'), desc: '本回合首次失去据点时，立即获得 2 粮与 1 点阵营能量。', tone: 'mind' },
  horse: { name: '午马·奔袭', icon: ic('horse-head'), desc: '本回合从己方关隘或粮仓发起的进攻战力 +2。', tone: 'food' },
  goat: { name: '未羊·献祭', icon: ic('goat'), desc: '从兵力最多的己方据点移出 1 名守军，获得 2 粮与 2 点阵营能量。', tone: 'levy' },
  monkey: { name: '申猴·变化', icon: ic('monkey'), desc: '复制本局上一张其他生肖牌的效果；若还没有，则获得 1 粮与 1 点能量。', tone: 'wall' },
  rooster: { name: '酉鸡·司晨', icon: ic('rooster'), desc: '立即获得 1 粮，并额外抽 1 张生肖牌。', tone: 'gold' },
  dog: { name: '戌狗·守夜', icon: ic('sitting-dog'), desc: '本回合首都与关隘防御 +2；正式盟友的所有据点防御 +1。', tone: 'wall' },
  pig: { name: '亥猪·丰食', icon: ic('pig-face'), desc: '立即获得 4 粮，但本回合你发起的进攻战力 -1。', tone: 'food' },
};

const state = {
  clientId: '', name: '', homeCount: 3,
  viewerId: '', room: null, game: null,
  screen: 'home', activeTab: 'orders', selectedNode: null,
  targeting: null, pendingMove: null, draft: [],
  gameKey: null, lastRoundForSplash: null, resultDismissed: false,
  modalName: null, eventSource: null, eventSourceKey: '', netBusy: false, splashTimer: null,
  roomVersion: null, chatVersion: null, chatDraft: '', chatFocused: false, unreadChat: 0,
  lobbyChatDraft: '', lobbyChatFocused: false, leaving: false,
  drawerOpen: false,
  mapLabels: window.innerWidth > 860, showProposals: false, showDraft: false,
  invites: [], inviteModalOpen: false, inviteSelection: [], friends: [], friendsLoading: false,
};

const mapPan = {
  pointerId: null, startX: 0, startY: 0, startScrollX: 0, startScrollY: 0,
  lastX: 0, lastY: 0, lastTime: 0, velocityX: 0, velocityY: 0,
  dragging: false, moved: false, raf: 0, pendingX: null, pendingY: null, inertiaRaf: 0,
  threshold: 6,
};
// 拖动地图松手 / 触屏手动补点击后，浏览器紧跟的那一次 click 要吞掉。
// 窗口只设 140ms：足够覆盖 pointerup→click 的间隔，又不会误伤用户的下一次点击。
const CLICK_SUPPRESS_MS = 140;
let suppressMapClickUntil = 0;

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function storageGet(key) {
  try { return localStorage.getItem(key) || ''; } catch { return ''; }
}
function storageSet(key, value) {
  try { localStorage.setItem(key, value); } catch { /* private mode */ }
}
function storageRemove(key) {
  try { localStorage.removeItem(key); } catch { /* private mode */ }
}
function sessionGet(key) {
  try { return sessionStorage.getItem(key) || ''; } catch { return ''; }
}
function sessionSet(key, value) {
  try { sessionStorage.setItem(key, value); } catch { /* private mode */ }
}
function sessionRemove(key) {
  try { sessionStorage.removeItem(key); } catch { /* private mode */ }
}

async function loadNickname() {
  if (state.name) return;
  try {
    const response = await fetch('/api/auth/me');
    const data = await response.json();
    const name = data?.user?.nickname || data?.user?.username || '';
    if (name && !state.name) {
      state.name = String(name).slice(0, 12);
      const input = $('#homeName');
      if (input && !input.value.trim()) input.value = state.name;
    }
  } catch {
    /* 未登录或接口不可用时保持空，由玩家自行填写 */
  }
}

function initClientIdentity() {
  // Each tab gets its own seat identity, so two local tabs can join the same room as two players.
  // sessionStorage survives refresh and disconnects within that tab.
  let id = sessionGet('naijia_client_id');
  if (!id) {
    id = `u-${globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2)}`;
    sessionSet('naijia_client_id', id);
  }
  state.clientId = id;
  state.name = storageGet('naijia_name') || '';
  state.homeCount = Number(storageGet('naijia_home_count')) || 3;
}

async function api(path, body = null) {
  const options = { method: body ? 'POST' : 'GET', headers: {} };
  if (body) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(path, options);
  } catch {
    throw new Error('无法连接服务器，请确认服务仍在运行。');
  }
  let data = {};
  try { data = await response.json(); } catch { /* empty response */ }
  if (!response.ok) throw new Error(data.error || '请求失败，请稍后再试。');
  return data;
}

async function runApi(path, body, successMessage = '') {
  if (state.netBusy) return null;
  state.netBusy = true;
  document.body.style.cursor = 'progress';
  try {
    const data = await api(path, body);
    if (data?.room) applyServerState(data);
    if (successMessage) showToast(successMessage, 'success');
    return data;
  } catch (error) {
    showToast(error.message, 'error');
    return null;
  } finally {
    state.netBusy = false;
    document.body.style.cursor = '';
  }
}

function showToast(message, type = '') {
  const root = $('#toastRoot');
  const current = Array.from(root.children);
  const duplicate = current.find((node) => node.textContent === message);
  if (duplicate) duplicate.remove();
  while (root.children.length >= 3) root.firstElementChild.remove();
  const node = document.createElement('div');
  node.className = `toast ${type}`.trim();
  node.textContent = message;
  root.appendChild(node);
  setTimeout(() => node.classList.add('out'), 2700);
  setTimeout(() => node.remove(), 3000);
}

function setModal(html, name = 'generic') {
  $('#modalRoot').innerHTML = `<div class="modal-backdrop" data-action="modal-backdrop">${html}</div>`;
  state.modalName = name;
}

function closeModal({ fromButton = false } = {}) {
  if (state.modalName === 'result' && fromButton) state.resultDismissed = true;
  if (state.inviteModalOpen) {
    state.inviteModalOpen = false;
    state.inviteSelection = [];
  }
  $('#modalRoot').innerHTML = '';
  state.modalName = null;
}

function ensureFreshGameDraft(nextGame, previousGame) {
  if (!nextGame) return null;
  let roundSummary = null;
  const key = `${state.room.id}:${nextGame.round}:${nextGame.status}`;
  if (state.gameKey === key) {
    const viewer = nextGame.players.find((p) => p.id === state.viewerId);
    if (viewer?.submitted && state.draft.length) state.draft = [];
    return null;
  }
  const previousKey = state.gameKey;
  state.gameKey = key;
  state.draft = [];
  state.targeting = null;
  state.pendingMove = null;
  state.showProposals = false;
  state.showDraft = false;
  state.drawerOpen = false;
  state.resultDismissed = false;
  const viewer = nextGame.players.find((p) => p.id === state.viewerId);
  const owned = nextGame.nodes.filter((n) => n.owner === state.viewerId);
  const selectedStillOwned = owned.some((n) => n.id === state.selectedNode);
  if (!selectedStillOwned) {
    state.selectedNode = owned.find((n) => n.type === 'capital')?.id ?? owned[0]?.id ?? nextGame.nodes[0].id;
  }
  const sameMatch = previousGame && previousKey?.startsWith(`${state.room.id}:`);
  if (nextGame.status === 'playing' && sameMatch && nextGame.round > (previousGame.round || 0)) {
    roundSummary = { finishedRound: previousGame.round, nextRound: nextGame.round };
  }
  return roundSummary;
}

function applyServerState(data) {
  if (!data?.room) return;
  const previousRoom = state.room;
  const previousGame = state.game;
  const sameRoom = Boolean(previousRoom && previousRoom.id === data.room.id);
  const chat = data.room.chat || [];
  const versionUnchanged = sameRoom && data.room.version === previousRoom.version;
  const chatUnchanged = sameRoom && data.room.chatVersion === previousRoom.chatVersion && chat.length === (previousRoom.chat?.length || 0);
  if (versionUnchanged && chatUnchanged) return;

  // 仅聊天变化：走增量更新，避免整页/整局重绘
  if (versionUnchanged && sameRoom) {
    const previousChatCount = previousRoom.chat?.length || 0;
    state.room = data.room;
    state.roomVersion = data.room.version;
    state.chatVersion = data.room.chatVersion;
    if (state.screen === 'game') {
      if (state.activeTab === 'chat') {
        state.unreadChat = 0;
        updateChatMessagesOnly();
      } else if (chat.length > previousChatCount) {
        state.unreadChat += chat.slice(previousChatCount).filter((m) => m.from !== state.viewerId).length;
      }
      updateChatTabNotice();
      renderDock();
      return;
    }
    if (state.screen === 'lobby') {
      updateLobbyChatOnly();
      return;
    }
  }

  if (!sameRoom) {
    state.unreadChat = 0;
    state.chatDraft = '';
    state.chatFocused = false;
    state.lobbyChatDraft = '';
    state.lobbyChatFocused = false;
  }
  const wasScreen = state.screen;
  state.room = data.room;
  state.roomVersion = data.room.version;
  state.chatVersion = data.room.chatVersion;
  state.viewerId = data.viewerId || state.clientId;
  state.game = data.game;
  state.name = data.room.members?.find((m) => m.id === state.viewerId)?.name || state.name;
  connectEvents(state.room.id);
  if (state.modalName && state.modalName !== 'result' && state.modalName !== 'game-invite') closeModal();

  if (state.room.status === 'lobby' || !state.game) {
    if (wasScreen !== 'lobby') {
      state.lobbyChatDraft = '';
      state.lobbyChatFocused = false;
    }
    state.screen = 'lobby';
    state.gameKey = null;
    state.selectedNode = null;
    state.unreadChat = 0;
    state.chatDraft = '';
    state.chatFocused = false;
    renderLobby();
  } else {
    state.screen = 'game';
    if (state.activeTab === 'chat') state.unreadChat = 0;
    const roundSummary = ensureFreshGameDraft(state.game, previousGame);
    renderGame();
    if (state.game.status === 'finished' && !state.resultDismissed && state.modalName !== 'result' && !state.modalName) {
      openResultModal();
    } else if (roundSummary && !state.modalName) {
      openRoundSummaryModal(roundSummary.finishedRound, roundSummary.nextRound, state.game);
    }
  }
  switchScreen();
}

let lastScreenName = null;
// 滚动位置用被动监听缓存：switchScreen 里直接读 window.scrollY 会在刚渲染完
// 大量节点（如进对局的 #gameScreen）后触发强制同步布局，造成 100ms+ 长任务。
let cachedScrollY = 0;
window.addEventListener('scroll', () => { cachedScrollY = window.scrollY; }, { passive: true });
function switchScreen() {
  $('#homeScreen').classList.toggle('hidden', state.screen !== 'home');
  $('#lobbyScreen').classList.toggle('hidden', state.screen !== 'lobby');
  $('#gameScreen').classList.toggle('hidden', state.screen !== 'game');
  document.body.classList.toggle('gj-lobby', state.screen === 'lobby');
  // 只有真正切换屏幕且当前已滚动时才重置滚动（读缓存值，不触发强制布局；
  // scroll 被动监听已覆盖用户滚动与刷新后的滚动恢复，无需兜底读取）
  if (lastScreenName !== state.screen && cachedScrollY > 0) {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  lastScreenName = state.screen;
}

const DRAWER_TITLES = { orders: '领地部署', tactics: '生肖手牌', log: '战报纪事', realm: '诸国势力', chat: '营地闲谈' };
function openDrawer(tab = state.activeTab || 'orders') {
  if (tab) state.activeTab = tab;
  state.drawerOpen = true;
  updateDrawerUI();
  renderPanel();
}
function closeDrawer() {
  state.drawerOpen = false;
  updateDrawerUI();
  renderDock();
}
let mapCenterRaf = 0;
function centerMapOnSelected(force = false) {
  const selected = state.selectedNode !== null ? nodeById(state.selectedNode) : null;
  if (!selected) return;
  const key = `${selected.id}:${state.drawerOpen ? 1 : 0}:${window.innerWidth}x${window.innerHeight}`;
  if (!force && state.lastCenteredNode === key) return;
  state.lastCenteredNode = key;
  const wrap = $('#mapWrap');
  if (!wrap) return;
  const maxScrollX = Math.max(0, wrap.scrollWidth - wrap.clientWidth);
  const maxScrollY = Math.max(0, wrap.scrollHeight - wrap.clientHeight);
  const targetX = clamp((selected.x / MAP_W) * wrap.scrollWidth - wrap.clientWidth / 2, 0, maxScrollX);
  const targetY = clamp((selected.y / MAP_H) * wrap.scrollHeight - wrap.clientHeight / 2, 0, maxScrollY);
  wrap.scrollTo({ left: targetX, top: targetY, behavior: 'auto' });
}
function scheduleMapRecentering() {
  if (mapCenterRaf) return;
  mapCenterRaf = requestAnimationFrame(() => {
    mapCenterRaf = 0;
    if (state.screen === 'game' && state.game && !state.modalName) centerMapOnSelected(false);
  });
}
function updateDrawerUI() {
  const screen = $('#gameScreen');
  if (screen) screen.classList.toggle('drawer-open', Boolean(state.drawerOpen));
  const title = $('#drawerTitle');
  if (title) title.textContent = DRAWER_TITLES[state.activeTab] || '指挥';
  // 抽屉开合只改变可见区域，调度一次轻量居中；不重建整张 SVG 地图
  if (state.screen === 'game' && state.game && !state.modalName) scheduleMapRecentering();
}

function connectEvents(roomId) {
  if (appSuspended) return;
  const key = `${roomId}:${state.clientId}`;
  if (state.eventSourceKey === key && state.eventSource?.readyState !== 2) return;
  closeEvents();
  const source = new EventSource(`/api/rooms/${roomId}/events?clientId=${encodeURIComponent(state.clientId)}`);
  source.addEventListener('state', (event) => {
    try { applyServerState(JSON.parse(event.data)); } catch { /* ignore malformed event */ }
  });
  source.addEventListener('chat', (event) => {
    try { applyChatEvent(JSON.parse(event.data)); } catch { /* ignore malformed event */ }
  });
  source.addEventListener('closed', (event) => {
    let payload = {};
    try { payload = JSON.parse(event.data) || {}; } catch { /* ignore malformed event */ }
    handleRoomClosed(payload);
  });
  state.eventSource = source;
  state.eventSourceKey = key;
}

function applyChatEvent(data) {
  const message = data?.message;
  if (!state.room || !message || typeof message !== 'object') return;
  const version = Number(data.chatVersion) || 0;
  if (version && version <= (state.room.chatVersion || 0)) return;
  const list = state.room.chat || (state.room.chat = []);
  if (!list.some((m) => m.id === message.id)) list.push(message);
  if (list.length > 80) list.splice(0, list.length - 80);
  if (version) state.room.chatVersion = version;
  state.chatVersion = state.room.chatVersion;
  if (state.screen === 'game') {
    if (state.activeTab === 'chat' && $('#chatMessages')) {
      state.unreadChat = 0;
      appendChatMessageTo($('#chatMessages'), message);
      const count = $('#chatCount');
      if (count) count.textContent = `${list.length}/80 · 不保存`;
    } else if (message.from !== state.viewerId) {
      state.unreadChat += 1;
    }
    updateChatTabNotice();
    renderDock();
  } else if (state.screen === 'lobby') {
    const box = $('#lobbyChatMessages');
    if (box) {
      appendChatMessageTo(box, message);
      box.dataset.count = String(list.length);
      box.dataset.lastId = String(message.id ?? '');
      const count = $('#lobbyChatCount');
      if (count) count.textContent = `${list.length}/80`;
    }
  }
}

function handleRoomClosed(data) {
  if (!state.room || state.leaving) return;
  const reason = data?.reason;
  resetRoomLocal();
  renderHome();
  if (reason === 'empty') showToast('房间已解散，数据已销毁。');
  else showToast('房间已结束，房间数据已销毁。');
}

function closeEvents() {
  if (state.eventSource) state.eventSource.close();
  state.eventSource = null;
  state.eventSourceKey = '';
}

function saveActiveRoom(roomId) {
  if (roomId) sessionSet('naijia_active_room', roomId);
  else sessionRemove('naijia_active_room');
}

function renderHome() {
  state.screen = 'home';
  switchScreen();
  const cards = FACTION_ORDER.map((id) => {
    const f = FACTIONS[id];
    return `<div class="showcase-card f-${id}" style="--f-color:${f.color};--f-soft:${f.soft};--f-dark:${f.dark}">
      <span class="showcase-crest f-${id}">${f.icon}</span><div class="showcase-copy"><strong>${f.name}</strong><small>${f.style}</small></div>
    </div>`;
  }).join('');
  $('#factionShowcase').innerHTML = cards;
  $('#homeName').value = state.name;
  const queryRoom = new URLSearchParams(location.search).get('room');
  if (queryRoom) $('#joinCode').value = queryRoom.toUpperCase().slice(0, 5);
  updateHomeCountUI();
  renderHomeInvites();
  void loadGameInvites();
}

// ---------- 奶家世界好友邀请 ----------
function renderHomeInvites() {
  const box = $('#gameInvites');
  if (!box) return;
  const invites = state.invites || [];
  if (!invites.length) {
    box.innerHTML = '';
    return;
  }
  box.innerHTML = `<div class="gi-panel">
    <div class="gi-head"><strong>${ic('linked-rings')} 好友邀请</strong><span>${invites.length} 条 · 10 分钟内有效</span></div>
    <div class="gi-list">
      ${invites.map((inv) => `<div class="gi-item">
        <div class="gi-info"><b>${esc(inv.from?.nickname || '领主')}</b> 邀请你加入房间 <em>${esc(inv.code)}</em><small>${inv.memberCount}/${inv.maxPlayers} 人${inv.aiFill ? ' · 可 AI 补位' : ''}</small></div>
        <div class="gi-actions">
          <button type="button" class="primary-btn gi-btn" data-action="accept-game-invite" data-code="${esc(inv.code)}" data-id="${esc(inv.id)}">加入房间</button>
          <button type="button" class="ghost-btn gi-btn" data-action="dismiss-game-invite" data-id="${esc(inv.id)}">忽略</button>
        </div>
      </div>`).join('')}
    </div>
  </div>`;
}

async function loadGameInvites({ notify = true } = {}) {
  let data;
  try {
    data = await api('/api/rooms/invites');
  } catch {
    return;
  }
  const list = Array.isArray(data?.invites) ? data.invites : [];
  const known = new Set((state.invites || []).map((inv) => inv.id));
  const fresh = list.filter((inv) => !known.has(inv.id));
  state.invites = list;
  if (state.screen === 'home') renderHomeInvites();
  if (notify && fresh.length && state.screen !== 'home') {
    showToast(`${fresh[0].from?.nickname || '好友'} 邀请你加入奶家争霸房间 ${fresh[0].code}`, 'success');
  }
}

async function dismissGameInvite(id) {
  if (!id) return;
  try {
    await api(`/api/rooms/invites/${encodeURIComponent(id)}/dismiss`, {});
  } catch { /* 忽略失败，本地仍移除 */ }
  state.invites = (state.invites || []).filter((inv) => inv.id !== id);
  if (state.screen === 'home') renderHomeInvites();
}

async function loadFriendsForInvite() {
  if (state.friendsLoading) return;
  state.friendsLoading = true;
  renderInviteModal();
  try {
    const data = await api('/api/social/snapshot');
    state.friends = Array.isArray(data?.friends) ? data.friends : [];
  } catch (error) {
    showToast(error.message || '读取好友列表失败。', 'error');
  } finally {
    state.friendsLoading = false;
  }
  renderInviteModal();
}

async function openInviteModal() {
  if (!state.room || state.room.status !== 'lobby') {
    showToast('只有准备阶段的大厅可以邀请好友。', 'error');
    return;
  }
  state.inviteModalOpen = true;
  state.inviteSelection = [];
  renderInviteModal();
  if (!state.friends.length) await loadFriendsForInvite();
}

function renderInviteModal() {
  if (!state.inviteModalOpen || !state.room) return;
  const room = state.room;
  const friends = state.friends || [];
  const rows = state.friendsLoading
    ? '<div class="gi-empty">正在读取好友…</div>'
    : !friends.length
      ? '<div class="gi-empty">还没有好友。先去奶家世界聊天页加好友，或把房间码 / 邀请链接发给朋友。</div>'
      : friends.map((friend) => {
          const checked = state.inviteSelection.includes(friend.id);
          const name = friend.nickname || friend.username || '领主';
          const roomFull = room.members.length >= room.maxPlayers;
          return `<button type="button" class="gi-friend-row ${checked ? 'selected' : ''}" data-action="toggle-invite-friend" data-friend="${esc(friend.id)}" ${roomFull ? 'disabled' : ''}>
            <span class="gi-friend-avatar">${esc(String(name).slice(0, 1))}</span>
            <span class="gi-friend-name">${esc(name)}</span>
            <span class="gi-friend-state">${checked ? '已选择' : '选择'}</span>
          </button>`;
        }).join('');
  const roomFull = room.members.length >= room.maxPlayers;
  const selected = state.inviteSelection.length;
  setModal(`<div class="modal-card gi-modal" role="dialog" aria-modal="true" aria-label="邀请好友">
    <div class="modal-head"><div><h2>${ic('linked-rings')} 邀请好友进房</h2><p>好友会收到实时邀请，在奶家争霸首页一点就能加入房间 <b>${esc(room.id)}</b>；10 分钟内有效。</p></div><button class="modal-close" data-action="close-modal">×</button></div>
    <div class="modal-body">
      ${roomFull ? '<div class="gi-empty">房间已坐满，无法再邀请。可以先清出空位或等好友离开。</div>' : ''}
      <div class="gi-friend-list">${rows}</div>
      <div class="modal-actions">
        <button type="button" class="ghost-btn" data-action="close-modal">取消</button>
        <button type="button" class="primary-btn" data-action="send-room-invites" ${!selected || state.netBusy ? 'disabled' : ''}>发送邀请${selected ? `（${selected}）` : ''}</button>
      </div>
    </div>
  </div>`, 'game-invite');
}

function updateHomeCountUI() {
  $$('#playerCountPicker button').forEach((button) => button.classList.toggle('active', Number(button.dataset.count) === state.homeCount));
}

function readHomeName() {
  const name = $('#homeName').value.trim();
  if (!name) {
    showToast('先给自己取一个领主称号吧。', 'error');
    $('#homeName').focus();
    return '';
  }
  state.name = name.slice(0, 12);
  storageSet('naijia_name', state.name);
  return state.name;
}

async function createRoom(aiFill) {
  const name = readHomeName();
  if (!name) return;
  const data = await runApi('/api/rooms', {
    clientId: state.clientId, name, maxPlayers: state.homeCount, aiFill,
  });
  if (data?.room) {
    enterRoomState(data);
    showToast(aiFill ? '演示房间已创建，选择你的阵营。' : '联机房间已创建，把房间码发给朋友吧。', 'success');
  }
}

async function joinRoom(codeOverride = '') {
  const name = readHomeName();
  if (!name) return;
  const code = String(codeOverride || $('#joinCode').value || '').trim().toUpperCase();
  if (code.length < 5) {
    showToast('请输入 5 位房间码。', 'error');
    $('#joinCode').focus();
    return;
  }
  const data = await runApi(`/api/rooms/${encodeURIComponent(code)}/join`, { clientId: state.clientId, name });
  if (data?.room) {
    enterRoomState(data);
    showToast('已加入房间。', 'success');
  }
}

function enterRoomState(data) {
  saveActiveRoom(data.room.id);
  const url = new URL(location.href);
  url.searchParams.set('room', data.room.id);
  history.replaceState({}, '', url);
  applyServerState(data);
}

async function tryResumeRoom() {
  const urlRoom = String(new URLSearchParams(location.search).get('room') || '').trim().toUpperCase();
  const storedRoom = sessionGet('naijia_active_room');
  if (urlRoom && urlRoom !== storedRoom) return false;
  const roomId = urlRoom || storedRoom;
  if (!roomId) return false;
  try {
    const data = await api(`/api/rooms/${encodeURIComponent(roomId)}/state?clientId=${encodeURIComponent(state.clientId)}`);
    const isMember = data.room?.members?.some((m) => m.id === state.clientId) || data.game?.players?.some((p) => p.id === state.clientId);
    if (!isMember) {
      if (!urlRoom) saveActiveRoom('');
      return false;
    }
    enterRoomState(data);
    return true;
  } catch {
    if (!urlRoom) saveActiveRoom('');
    return false;
  }
}

async function leaveRoom() {
  const roomId = state.room?.id;
  state.leaving = true;
  // 先断开 SSE，避免服务器广播 closed 事件与主动离开的界面重置重复
  closeEvents();
  if (roomId) {
    try {
      await fetch(`/api/rooms/${roomId}/leave`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: state.clientId }),
      });
    } catch { /* local navigation still works */ }
  }
  resetRoomLocal();
  renderHome();
}

function resetRoomLocal() {
  saveActiveRoom('');
  closeEvents();
  closeModal();
  state.room = null; state.game = null; state.viewerId = ''; state.gameKey = null;
  state.roomVersion = null; state.chatVersion = null;
  state.draft = []; state.targeting = null; state.pendingMove = null; state.selectedNode = null;
  state.drawerOpen = false; state.unreadChat = 0;
  state.chatDraft = ''; state.chatFocused = false;
  state.lobbyChatDraft = ''; state.lobbyChatFocused = false;
  state.lobbyKey = null; state.lobbyChatVersion = null;
  state.leaving = false;
  const url = new URL(location.href);
  url.searchParams.delete('room');
  history.replaceState({}, '', url.pathname);
}

// ---------- Lobby ----------

function lobbySections() {
  const room = state.room;
  const viewer = room.members.find((m) => m.id === state.viewerId);
  const isHost = room.hostId === state.viewerId;
  const slots = [];
  for (let i = 0; i < room.maxPlayers; i += 1) {
    if (i < room.members.length) slots.push({ type: 'human', member: room.members[i] });
    else if (room.aiFill) slots.push({ type: 'ai' });
    else slots.push({ type: 'empty' });
  }

  const seatHtml = slots.map((slot, index) => {
    if (slot.type === 'ai') {
      return `<article class="seat-card ai">
        <span class="seat-number"><i>${index + 1}</i> AI 席位</span>
        <div class="seat-ai-art">${ic('camping-tent')}</div>
        <div class="seat-ai-copy"><strong>神秘军师</strong><small>开局时从剩余阵营中<br>自动补位</small></div>
      </article>`;
    }
    if (slot.type === 'empty') {
      return `<article class="seat-card empty">
        <div><div class="seat-empty-ic">${ic('person')}</div><strong>等待领主加入</strong><br><small>分享上方房间码</small></div>
      </article>`;
    }
    const m = slot.member;
    const isYou = m.id === state.viewerId;
    const isMemberHost = m.id === room.hostId;
    let body = '';
    if (isYou) {
      body = `<div class="faction-picker">${FACTION_ORDER.map((id) => {
        const f = FACTIONS[id];
        const takenByOther = room.members.some((x) => x.id !== m.id && x.faction === id);
        const selected = m.faction === id;
        return `<button type="button" class="faction-option f-${id} ${selected ? 'selected' : ''}" style="--f-color:${f.color};--f-soft:${f.soft};--f-dark:${f.dark}" data-action="pick-faction" data-faction="${id}" ${takenByOther ? 'disabled' : ''}>
          <span class="faction-option-crest f-${id}">${f.icon}</span><span>${f.name}${takenByOther ? '<br><small style="font-weight:500;opacity:.7">已选择</small>' : ''}</span>
        </button>`;
      }).join('')}</div>`;
    } else if (m.faction) {
      const f = FACTIONS[m.faction];
      body = `<div class="seat-faction-display f-${m.faction}" style="--f-color:${f.color};--f-soft:${f.soft};--f-dark:${f.dark}"><span class="seat-faction-crest f-${m.faction}">${f.icon}</span><div><strong style="font-family:var(--display);font-size:19px">${f.name}</strong><span>${f.style}</span></div></div>
        <div class="lobby-note">${f.passive}</div>`;
    } else {
      body = `<div class="seat-ai-copy"><b>${ic('hourglass')}</b><strong>正在挑选阵营</strong><small>对方选择后会自动显示在这里</small></div>`;
    }
    return `<article class="seat-card ${isYou ? 'you' : ''}">
      <span class="seat-number"><i>${index + 1}</i> 领主席位${isMemberHost ? '<span class="host-tag">房主</span>' : ''}${isYou ? '<span class="you-tag">你</span>' : ''}</span>
      <div class="seat-name"><strong>${esc(m.name)}</strong></div>
      ${body}
    </article>`;
  }).join('');

  const readyToStart = isHost && Boolean(viewer?.faction) && (room.aiFill ? room.members.length >= 1 : room.members.length === room.maxPlayers);
  let note;
  if (!viewer?.faction) note = '<strong>先选择一个阵营。</strong> 每个阵营只能由一位玩家选择，AI 会自动使用剩余阵营。';
  else if (!isHost) note = `<strong>等待房主开始。</strong> 房间码 <b>${room.id}</b>，策略想好后可以提前告诉盟友。`;
  else if (room.aiFill) note = `<strong>已开启 AI 补位。</strong> 你现在就可以开始，也可以继续等待朋友用房间码加入。`;
  else if (room.members.length < room.maxPlayers) note = `<strong>还差 ${room.maxPlayers - room.members.length} 位领主。</strong> 把房间码或邀请链接发给朋友。`;
  else note = '<strong>所有领主已经就位。</strong> 确认阵营后即可开始对局。';

  const actionsHtml = `<div class="lobby-note">${note}</div>
        <div class="lobby-actions">
          <button type="button" class="ghost-btn" data-action="open-invite-modal">${ic('linked-rings')} 邀请好友</button>
          <button type="button" class="ghost-btn" data-action="copy-invite-link">${ic('linked-rings')} 复制邀请链接</button>
          ${isHost ? `<button type="button" class="primary-btn" data-action="start-game" ${readyToStart ? '' : 'disabled'}>${ic('crossed-swords')} ${room.aiFill ? '开始对局' : '开始联机对局'}</button>` : '<button type="button" class="ghost-btn lobby-wait-btn" disabled>等待房主开始…</button>'}
        </div>`;

  return { seatHtml, actionsHtml };
}

function renderLobby() {
  const room = state.room;
  if (!room) return;
  const prevChatInput = $('#lobbyChatInput');
  let chatFocusedNow = false;
  if (prevChatInput) {
    state.lobbyChatDraft = prevChatInput.value;
    state.lobbyChatFocused = document.activeElement === prevChatInput;
    chatFocusedNow = state.lobbyChatFocused;
  }
  const { seatHtml, actionsHtml } = lobbySections();
  const key = `${room.id}:${room.maxPlayers}:${room.aiFill ? 1 : 0}`;
  const existing = $('#lobbyShell');
  // 房间结构未变时只更新席位与操作区，保留聊天 DOM、输入框焦点与滚动位置
  if (existing && state.lobbyKey === key) {
    const seats = $('#lobbySeats');
    if (seats) seats.innerHTML = seatHtml;
    const bottom = $('#lobbyBottom');
    if (bottom) bottom.innerHTML = actionsHtml;
    const codeEl = existing.querySelector('.code-box strong');
    if (codeEl) codeEl.textContent = room.id;
    if (state.lobbyChatVersion !== room.chatVersion) updateLobbyChatOnly();
    else {
      const count = $('#lobbyChatCount');
      if (count) count.textContent = `${(room.chat || []).length}/80`;
    }
    state.lobbyChatVersion = room.chatVersion;
    if (chatFocusedNow) {
      const input = $('#lobbyChatInput');
      if (input && document.activeElement !== input) {
        input.focus({ preventScroll: true });
        input.setSelectionRange(input.value.length, input.value.length);
      }
    }
    return;
  }

  $('#lobbyMain').innerHTML = `<div id="lobbyShell" class="lobby-shell">
    <div class="lobby-head">
      <div><span class="lobby-kicker">${room.aiFill ? '快速试玩房间' : '真人联机房间'} · ${room.maxPlayers} 人局</span><h1>选择阵营，准备落子</h1><p>前 3 回合不能互相进攻，这段时间用来扩张、发展专属建筑和派遣使者。</p></div>
      <button type="button" class="code-box" data-action="copy-room-code" title="点击复制房间码"><small>房间码 · 点击复制</small><strong>${room.id}</strong><span>邀请链接已写入当前地址</span></button>
    </div>
    <div class="lobby-body">
      <div id="lobbySeats" class="seats-grid" style="--seat-cols:${Math.min(room.maxPlayers, 4)}">${seatHtml}</div>
      <div id="lobbyBottom" class="lobby-bottom">
        ${actionsHtml}
      </div>
      <aside class="lobby-chat" aria-label="准备阶段聊天">
        <div class="lobby-chat-head"><strong>${ic('chat-bubble')} 备战闲谈</strong><span id="lobbyChatCount">${(room.chat || []).length}/80</span></div>
        <div class="lobby-chat-messages" id="lobbyChatMessages">${renderChatMessages(room.chat || [], LOBBY_CHAT_EMPTY)}</div>
        <div class="chat-composer">
          <input id="lobbyChatInput" type="text" maxlength="200" autocomplete="off" placeholder="说点什么…（最多 200 字）" value="${esc(state.lobbyChatDraft)}">
          <button type="button" class="primary-btn" data-action="send-lobby-chat">发送</button>
        </div>
        <div class="lobby-chat-tip">仅当前房间可见 · 对局结束即销毁</div>
      </aside>
    </div>
  </div>`;
  state.lobbyKey = key;
  state.lobbyChatVersion = room.chatVersion;
  const chatBox = $('#lobbyChatMessages');
  if (chatBox) {
    const messages = room.chat || [];
    chatBox.dataset.count = String(messages.length);
    chatBox.dataset.lastId = String(messages[messages.length - 1]?.id ?? '');
  }
  requestAnimationFrame(() => {
    const box = $('#lobbyChatMessages');
    if (box) box.scrollTop = box.scrollHeight;
    if (state.lobbyChatFocused) {
      const input = $('#lobbyChatInput');
      if (input) {
        input.focus({ preventScroll: true });
        input.setSelectionRange(input.value.length, input.value.length);
      }
    }
  });
}

async function copyText(text, okMessage) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(okMessage, 'success');
  } catch {
    const area = document.createElement('textarea');
    area.value = text; area.style.position = 'fixed'; area.style.opacity = '0';
    document.body.appendChild(area); area.select();
    try { document.execCommand('copy'); showToast(okMessage, 'success'); } catch { showToast(`请手动复制：${text}`); }
    area.remove();
  }
}

// ---------- Game rendering ----------

function viewerPlayer() {
  return state.game?.players.find((p) => p.id === state.viewerId) || null;
}
function playerById(id) {
  return state.game?.players.find((p) => p.id === id) || null;
}
function nodeById(id) {
  return state.game?.nodes.find((n) => n.id === Number(id)) || null;
}
function factionOfPlayer(player) {
  return player ? FACTIONS[player.faction] : null;
}
function ownedNodesOf(playerId) {
  return state.game?.nodes.filter((n) => n.owner === playerId) || [];
}
function sanctuaryCountOf(playerId) {
  return ownedNodesOf(playerId).filter((n) => n.type === 'sanctuary').length;
}
function isPeaceRound() {
  return state.game.round <= state.game.peaceRounds;
}
function activeTreatyBetween(type, a, b) {
  if (!state.game) return null;
  return state.game.treaties.find((t) => t.status === 'active' && t.type === type && ((t.a === a && t.b === b) || (t.a === b && t.b === a))) || null;
}
function hasNonAggression(a, b) {
  return Boolean(activeTreatyBetween('nap', a, b) || activeTreatyBetween('alliance', a, b));
}
function playerScore(playerId) {
  const nodes = ownedNodesOf(playerId);
  return nodes.reduce((sum, n) => sum + 1 + (n.type === 'sanctuary' ? 2 : 0) + (n.type === 'capital' ? 2 : 0), 0);
}
function nodeDefenseBonusClient(node) {
  if (!node.owner) return 0;
  const player = playerById(node.owner);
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
  return bonus;
}

function renderGame() {
  if (!state.room || !state.game) return;
  const game = state.game;
  const viewer = viewerPlayer();
  $('#roomMiniCode').textContent = `房间 ${state.room.id}`;
  const isPeace = game.status === 'playing' && isPeaceRound();
  let roundHtml;
  if (game.status === 'finished') roundHtml = `${ic('crown')}<span>对局结束</span>`;
  else roundHtml = isPeace ? `${ic('wheat')}<span>第 ${game.round}/${game.maxRounds} 回合</span><small>拓荒期</small>` : `${ic('crossed-swords')}<span>第 ${game.round}/${game.maxRounds} 回合</span><small>战争已解禁</small>`;
  const roundPill = $('#roundPill');
  roundPill.className = `round-pill ${isPeace ? 'peace' : 'war'}`;
  roundPill.innerHTML = roundHtml;

  $('#playerStrip').innerHTML = game.players.map((p) => {
    const f = FACTIONS[p.faction];
    const isYou = p.id === state.viewerId;
    const nodes = ownedNodesOf(p.id).length;
    const classes = ['player-chip', `f-${p.faction}`, isYou ? 'is-you' : '', p.eliminated ? 'eliminated' : '', p.submitted ? 'ready' : '', isYou && !p.submitted && game.status === 'playing' ? 'turn-you' : ''].filter(Boolean).join(' ');
    return `<div class="${classes}" style="--f-color:${f.color};--f-soft:${f.soft};--f-dark:${f.dark}" title="${esc(p.name)} · ${f.name} · ${p.isAI ? 'AI' : '玩家'}">
      <span class="chip-status"></span>
      <span class="chip-avatar">${f.icon}</span>
      <div class="chip-name"><span>${esc(p.name)}</span><span class="chip-tag">${isYou ? '你' : p.isAI ? 'AI' : '玩家'}</span></div>
      <div class="chip-res"><span title="粮草">${ic('wheat')}<b>${p.food}</b></span><span title="能量">${ic('sparkles')}<b>${p.energy}</b></span><span title="据点">${ic('castle')}<b>${nodes}</b></span></div>
    </div>`;
  }).join('');

  const envoyAlreadySent = game.proposals.some((p) => p.from === state.viewerId && p.round === game.round && p.envoy);
  const hasPending = game.status === 'playing' && game.proposals.some((p) => p.to === state.viewerId && p.status === 'pending');
  const envoyBtn = $('[data-action="open-envoy"]');
  if (envoyBtn) {
    envoyBtn.disabled = !viewer || viewer.eliminated || viewer.submitted || game.status !== 'playing' || envoyAlreadySent;
    envoyBtn.classList.toggle('has-pending', hasPending);
  }

  const banner = $('#phaseBanner');
  if (game.status === 'finished') {
    banner.className = 'phase-banner';
    banner.innerHTML = `<span class="phase-pill">${ic('crown')} 对局已结束</span><span>${esc(game.winReason || '终局结算')}</span>`;
  } else {
    banner.className = `phase-banner ${isPeace ? '' : 'war'}`;
    banner.innerHTML = isPeace
      ? `<span class="phase-pill">${ic('wheat')} 拓荒期</span><span>还有 ${game.peaceRounds - game.round + 1} 回合开放战争 · 可以发展与结盟</span>`
      : `<span class="phase-pill">${ic('crossed-swords')} 战争阶段</span><span>无条约保护的相邻玩家可以互相进攻</span>`;
  }

  renderMap();
  if (state.drawerOpen || state.pendingMove) renderPanel();
  else {
    renderDock();
    updateChatTabNotice();
  }
  if (state.pendingMove) renderTroopPicker();
  updateDrawerUI();
}

const MAP_W = 960;
const MAP_H = 680;

function patchMapState(selected, targetCandidates) {
  const svg = $('#mapSvg');
  if (!svg) return;
  svg.querySelectorAll('#mapNodes .node-group').forEach((g) => {
    const id = Number(g.dataset.nodeId);
    const node = nodeById(id);
    const targetable = targetCandidates.has(id);
    g.classList.toggle('selected', selected?.id === id);
    g.classList.toggle('targetable', targetable);
    g.classList.toggle('attack-target', Boolean(targetable && node?.owner && node.owner !== state.viewerId));
    g.classList.toggle('no-pointer', Boolean(state.targeting && !targetable));
  });
  svg.querySelectorAll('#mapEdges .map-edge').forEach((path) => {
    const a = Number(path.dataset.ea);
    const b = Number(path.dataset.eb);
    const na = nodeById(a);
    const nb = nodeById(b);
    let cls = 'map-edge';
    if (na && nb && na.owner && na.owner === nb.owner) cls += ` edge-owned-${playerById(na.owner)?.faction || ''}`;
    if (selected && (a === selected.id || b === selected.id)) cls += ' edge-active';
    if (selected && targetCandidates.size) {
      if (a === selected.id && targetCandidates.has(b)) cls += ' edge-target';
      if (b === selected.id && targetCandidates.has(a)) cls += ' edge-target';
    }
    path.setAttribute('class', cls);
  });
}

function updateMapHint() {
  const hint = $('#mapHint');
  if (!hint) return;
  if (state.targeting) {
    const labels = { move: '选择相邻据点行军或进攻', tunnel: '选择另一座地道口换防', nurture: '选择相邻无主据点进行哺育', steal: '选择相邻敌方据点发动搬运' };
    hint.textContent = labels[state.targeting.kind] || '请选择高亮据点';
    hint.classList.remove('hidden');
  } else {
    hint.classList.add('hidden');
  }
}

function renderMap() {
  const game = state.game;
  const svg = $('#mapSvg');
  if (!game || !svg) return;
  svg.setAttribute('viewBox', `0 0 ${MAP_W} ${MAP_H}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.classList.toggle('labels-hidden', !state.mapLabels);
  const labelButton = $('#mapLabelBtn');
  if (labelButton) {
    labelButton.classList.toggle('active', state.mapLabels);
    labelButton.innerHTML = `${ic('treasure-map')}<span>${state.mapLabels ? '地名' : '简图'}</span>`;
    labelButton.title = state.mapLabels ? '隐藏次要地名，简化地图' : '显示全部地名';
  }
  const selected = state.selectedNode !== null ? nodeById(state.selectedNode) : null;
  const targetCandidates = new Set(state.targeting?.candidates || []);
  // 地图结构只取决于据点数据、地名开关与纹理开关；仅选中/目标变化时只打补丁，不重写整张 SVG
  const narrow = window.matchMedia('(max-width: 860px)').matches;
  const mapSig = `${MAP_W}x${MAP_H}:${state.mapLabels ? 1 : 0}:${narrow ? 'n' : 'w'}:${game.nodes.map((n) => `${n.id},${n.owner || ''},${n.troops},${n.building || ''},${n.level || 0},${n.name}`).join(';')}`;
  if (state.mapSig === mapSig && svg.childElementCount) {
    patchMapState(selected, targetCandidates);
    updateMapHint();
    centerMapOnSelected(false);
    return;
  }
  state.mapSig = mapSig;

  const edgesHtml = game.nodes.flatMap((a) => a.edges.filter((b) => b > a.id).map((b) => {
    const n2 = game.nodes[b];
    let cls = 'map-edge';
    if (a.owner && a.owner === n2.owner) cls += ` edge-owned-${playerById(a.owner)?.faction || ''}`;
    if (selected && (a.id === selected.id || b === selected.id)) cls += ' edge-active';
    if (selected && targetCandidates.size) {
      if (a.id === selected.id && targetCandidates.has(b)) cls += ' edge-target';
      if (b === selected.id && targetCandidates.has(a)) cls += ' edge-target';
    }
    const dx = n2.x - a.x;
    const dy = n2.y - a.y;
    const bend = (((a.id * 17 + b * 31) % 7) - 3) * 0.014;
    const cx = (a.x + n2.x) / 2 - dy * bend;
    const cy = (a.y + n2.y) / 2 + dx * bend;
    const d = `M ${a.x} ${a.y} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${n2.x} ${n2.y}`;
    return `<path class="map-edge-ink" d="${d}" /><path class="${cls}" d="${d}" data-ea="${a.id}" data-eb="${b}" />`;
  })).join('');

  const shieldPath = 'M -23 -27 L 23 -27 L 23 4 Q 23 21 0 32 Q -23 21 -23 4 Z';
  const innerShield = 'M -17.5 -21.5 L 17.5 -21.5 L 17.5 3 Q 17.5 16 0 25 Q -17.5 16 -17.5 3 Z';

  const nodesHtml = game.nodes.map((node) => {
    const owner = playerById(node.owner);
    const faction = factionOfPlayer(owner);
    const color = faction?.color || NODE_TYPE_COLORS[node.type] || '#8b806b';
    const soft = faction?.soft || NODE_TYPE_SOFT[node.type] || '#e7decf';
    const selectedCls = selected?.id === node.id ? 'selected' : '';
    const targetable = targetCandidates.has(node.id);
    const attackTarget = targetable && node.owner && node.owner !== state.viewerId;
    const classes = ['node-group', `node-${node.type}`, selectedCls, targetable ? 'targetable' : '', attackTarget ? 'attack-target' : '', node.owner ? 'is-owned' : '', node.type === 'sanctuary' ? 'is-sanctuary' : '', state.targeting && !targetable ? 'no-pointer' : ''].filter(Boolean).join(' ');
    const ownerBadge = owner ? `<circle class="node-owner-badge-bg" cx="25" cy="-25" r="10" />
      <text class="node-owner-icon" x="25" y="-24.5">${FACTION_SEALS[owner.faction] || '领'}</text>` : '';
    const buildingBadge = node.building === 'faction' ? `<circle class="node-building-bg" cx="-26" cy="14" r="9.5" />
      <text class="node-building-text" x="-26" y="14.5">${{ dragon: '奶', bull: '堡', rat: '洞', pear: '梨' }[owner?.faction] || '建'}</text>` : '';
    const levelBadge = node.level > 0 ? `<circle class="node-level-bg" cx="-25" cy="-25" r="9" />
      <text class="node-level-text" x="-25" y="-24.5">★</text>` : '';
    return `<g class="${classes}" data-node-id="${node.id}" style="--node-color:${color};--node-soft:${soft}" transform="translate(${node.x} ${node.y})">
      <circle class="node-selected-ring" r="45" />
      <path class="node-shadow" d="${shieldPath}" transform="translate(0 5)" />
      <path class="node-halo" d="${shieldPath}" />
      <path class="node-core" d="${innerShield}" />
      <text class="node-icon" x="0" y="4">${NODE_GLYPHS[node.type] || '村'}</text>
      <rect class="node-label-bg" x="-30" y="37" width="60" height="17" rx="3" />
      <text class="node-label" x="0" y="49">${esc(node.name)}</text>
      ${ownerBadge}${buildingBadge}${levelBadge}
      <rect class="node-troops-bg" x="12" y="12" width="27" height="17" rx="8" />
      <text class="node-troops-text" x="25.5" y="20.5">⚔ ${node.troops}</text>
    </g>`;
  }).join('');

  svg.innerHTML = `<defs>
      <linearGradient id="parchmentMap" x1="0" y1="0" x2="0.55" y2="1"><stop offset="0" stop-color="#f2e5c1"/><stop offset="0.45" stop-color="#e7d5ab"/><stop offset="1" stop-color="#d6bf90"/></linearGradient>
      <radialGradient id="centerGlow"><stop offset="0" stop-color="#fff7de" stop-opacity="0.8"/><stop offset="1" stop-color="#fff7de" stop-opacity="0"/></radialGradient>
      <radialGradient id="mapVignette"><stop offset="0.45" stop-color="#3a2410" stop-opacity="0"/><stop offset="1" stop-color="#3a2410" stop-opacity="0.3"/></radialGradient>
      <pattern id="mapDots" width="26" height="26" patternUnits="userSpaceOnUse"><circle cx="4" cy="4" r="0.8" fill="#5a4325" opacity="0.09"/></pattern>
    </defs>
    <rect width="960" height="680" fill="url(#parchmentMap)" />
    ${narrow ? '' : '<image href="/assets/art/manuscript.webp" x="0" y="0" width="960" height="680" preserveAspectRatio="xMidYMid slice" opacity="0.07" style="mix-blend-mode:multiply" pointer-events="none" />'}
    <rect width="960" height="680" fill="url(#mapDots)" />
    <circle cx="170" cy="150" r="245" fill="#b78a34" opacity="0.1" />
    <circle cx="790" cy="150" r="245" fill="#a44a38" opacity="0.09" />
    <circle cx="790" cy="540" r="245" fill="#6a5c96" opacity="0.09" />
    <circle cx="170" cy="540" r="245" fill="#4f7a4a" opacity="0.09" />
    <circle cx="480" cy="340" r="300" fill="url(#centerGlow)" />
    <g class="map-forests">
      <path d="M186 640 l10 -20 l10 20 Z M200 640 l12 -26 l12 26 Z M220 640 l9 -17 l9 17 Z" />
      <path d="M726 44 l10 -20 l10 20 Z M742 44 l12 -26 l12 26 Z M762 44 l9 -17 l9 17 Z" />
    </g>
    <g class="map-mountains">
      <path d="M22 330 L36 302 L48 322 L60 296 L76 330 Z" />
      <path d="M884 330 L898 302 L910 322 L922 296 L938 330 Z" />
    </g>
    <circle class="map-decoration" cx="480" cy="340" r="238" />
    <circle class="map-decoration faint" cx="480" cy="340" r="150" />
    <g class="map-compass-large" transform="translate(52 632)"><circle r="33" /><circle r="25" /><path d="M0 -32 L7 -8 L31 0 L7 8 L0 32 L-7 8 L-31 0 L-7 -8 Z" /><path d="M-17 -17 L-4 -4 L17 -17 L4 -4 L17 17 L4 4 L-17 17 L-4 4 Z" class="compass-sub" /><text x="0" y="-40">北</text></g>
    <rect class="map-frame" x="12" y="12" width="936" height="656" rx="6" />
    <rect class="map-frame-inner" x="20" y="20" width="920" height="640" rx="4" />
    <g id="mapEdges">${edgesHtml}</g>
    <g id="mapNodes">${nodesHtml}</g>
    <g class="map-cartouche" transform="translate(480 36)" pointer-events="none">
      <path d="M -116 -15 H 116 L 104 0 L 116 15 H -116 L -104 0 Z" />
      <text x="0" y="1">奶 家 世 界</text>
    </g>
    <rect width="960" height="680" fill="url(#mapVignette)" pointer-events="none" />`;

  updateMapHint();
  centerMapOnSelected(false);
}

function showRoundSplash(text) {
  const splash = $('#mapRoundSplash');
  if (!splash) return;
  clearTimeout(state.splashTimer);
  splash.innerHTML = `<div>${esc(text)}</div>`;
  splash.classList.remove('hidden');
  // Restart the CSS animation even when two transitions happen quickly.
  splash.style.animation = 'none';
  void splash.offsetWidth;
  splash.style.animation = '';
  state.splashTimer = setTimeout(() => splash.classList.add('hidden'), 1350);
}

// ---------- Draft economics ----------

function researchCost(level) {
  return level === 0 ? 2 : level === 1 ? 4 : 99;
}
function buildCostFor(simPlayer, kind) {
  if (kind === 'upgrade') return 3;
  let cost = ({ dragon: 2, bull: 2, rat: 2, pear: 3 })[simPlayer.faction] || 3;
  if (simPlayer.faction === 'pear' && simPlayer.schools.craft >= 1) cost -= 1;
  return Math.max(1, cost);
}
function tacticResourceGainClient(player, order) {
  const card = player.hand?.find((item) => item.id === order.cardId);
  if (!card) return { food: 0, energy: 0 };
  let type = card.type;
  if (type === 'monkey') {
    if (!state.game?.roundStartTacticType) return { food: 1, energy: 1 };
    type = state.game.roundStartTacticType;
  }
  if (type === 'pig') return { food: 4, energy: 0 };
  if (type === 'rooster') return { food: 1, energy: 0 };
  if (type === 'goat') {
    return ownedNodesOf(player.id).some((node) => node.troops > 0) ? { food: 2, energy: 2 } : { food: 0, energy: 0 };
  }
  return { food: 0, energy: 0 };
}
function draftTotals(player, draft = state.draft) {
  const pivot = { ...player, schools: { ...player.schools } };
  let ap = 0, food = 0, energy = 0;
  for (const order of draft) {
    if (order.type === 'tactic') {
      const gain = tacticResourceGainClient(player, order);
      food -= gain.food;
      energy -= gain.energy;
    }
    else if (order.type === 'recruit') { ap += 1; food += 2; }
    else if (order.type === 'build') { ap += 1; food += buildCostFor(pivot, order.kind); }
    else if (order.type === 'move') { ap += 1; }
    else if (order.type === 'special') {
      ap += 1;
      if (player.faction === 'dragon') food += 2;
      else if (player.faction === 'bull') energy += 3;
      else if (player.faction === 'pear') {
        const level = pivot.schools[order.school] || 0;
        energy += researchCost(level);
        pivot.schools[order.school] = level + 1;
      }
    }
  }
  return { ap, food, energy, schools: pivot.schools };
}

function validateDraftAddition(order, player = viewerPlayer()) {
  if (!player || player.submitted) return '本回合已经锁定部署。';
  const draft = [...state.draft, order];
  const totals = draftTotals(player, draft);
  if (totals.ap > player.ap) return `行动点不足，本回合只有 ${player.ap} 点。`;
  if (totals.food > player.food) return `粮食不足，需要 ${totals.food}，当前只有 ${player.food}。`;
  if (totals.energy > player.energy) return `${FACTIONS[player.faction].energy}不足，需要 ${totals.energy}，当前只有 ${player.energy}。`;
  const game = state.game;

  if (order.type === 'tactic') {
    if (state.draft.some((item) => item.type === 'tactic')) return '每回合最多打出一张生肖牌。';
    if (!player.hand?.some((card) => card.id === order.cardId)) return '这张生肖牌不在你的手牌中。';
  } else if (order.type === 'recruit') {
    const node = nodeById(order.nodeId);
    if (!node || node.owner !== player.id) return '只能在自己的据点招募。';
    if (node.troops + 2 > node.capacity) return `${node.name} 的驻军容量不足。`;
  } else if (order.type === 'build') {
    const node = nodeById(order.nodeId);
    if (!node || node.owner !== player.id) return '只能在自己的据点建设。';
    if (state.draft.some((o) => o.type === 'build' && o.nodeId === node.id)) return '同一据点每回合只能建设一次。';
    if (order.kind === 'faction') {
      if (node.building) return `${node.name} 已有阵营建筑。`;
      const current = ownedNodesOf(player.id).filter((n) => n.building === 'faction').length + state.draft.filter((o) => o.type === 'build' && o.kind === 'faction').length;
      if ((player.faction === 'rat' || player.faction === 'pear') && current >= 3) return '该类建筑最多建造 3 座。';
    } else if (order.kind === 'upgrade' && node.level > 0) return `${node.name} 已经完成升级。`;
  } else if (order.type === 'move') {
    const source = nodeById(order.from);
    const target = nodeById(order.to);
    if (!source || source.owner !== player.id || !target) return '行军起点或目标无效。';
    const already = state.draft.filter((o) => o.type === 'move' && o.from === source.id).reduce((sum, o) => sum + o.troops, 0);
    if (already + order.troops > source.troops) return `${source.name} 可派出的兵力不足。`;
    if (target.owner && target.owner !== player.id) {
      if (game.round <= game.peaceRounds) return '拓荒期内不能进攻其他玩家。';
      if (hasNonAggression(player.id, target.owner)) return `你与 ${playerById(target.owner)?.name || '对方'} 有互不侵犯或同盟协议。`;
    }
  } else if (order.type === 'special') {
    if (player.faction === 'dragon') {
      if (state.draft.some((o) => o.type === 'special' && o.kind === 'nurture')) return '每回合只能哺育一次。';
      const source = nodeById(order.from), target = nodeById(order.to);
      if (!source || source.owner !== player.id || !target || target.owner || !source.edges.includes(target.id)) return '哺育必须选择相邻的无主据点。';
    } else if (player.faction === 'bull') {
      if (state.draft.some((o) => o.type === 'special' && o.kind === 'charge' && o.nodeId === order.nodeId)) return '该据点本回合已经准备冲阵。';
      if (player.energy < 3) return '牛劲不足，需要 3 点。';
    } else if (player.faction === 'rat') {
      const source = nodeById(order.from), target = nodeById(order.to);
      if (!source || source.owner !== player.id || !target || !target.owner || target.owner === player.id || !source.edges.includes(target.id)) return '搬运必须选择相邻的敌方据点。';
      if (game.round <= game.peaceRounds) return '拓荒期内不能进行敌对行动。';
      if (hasNonAggression(player.id, target.owner)) return '不能对签约方发动搬运。';
    } else if (player.faction === 'pear') {
      const level = totals.schools[order.school] || 0;
      if (level > 2) return '该流派已经达到最高等级。';
    }
  }
  return '';
}

function tryAddOrder(order, options = {}) {
  const error = validateDraftAddition(order);
  if (error) { showToast(error, 'error'); return false; }
  const hadTargeting = Boolean(state.targeting);
  state.draft.push(order);
  state.pendingMove = null;
  state.targeting = null;
  if (options.switchTab) state.activeTab = options.switchTab;
  if (options.closeDrawer) closeDrawer();
  if (options.refreshMap || hadTargeting) renderMap();
  renderPanel();
  return true;
}

function orderDescription(order) {
  const from = order.from !== undefined ? nodeById(order.from) : null;
  const to = order.to !== undefined ? nodeById(order.to) : null;
  const node = order.nodeId !== undefined ? nodeById(order.nodeId) : null;
  const player = viewerPlayer();
  if (order.type === 'tactic') {
    const card = player?.hand?.find((item) => item.id === order.cardId);
    const meta = TACTICS[card?.type];
    return { icon: meta?.icon || ic('card-play'), area: '生肖', text: `打出 <b>「${meta?.name || '生肖牌'}」</b>：${esc(meta?.desc || '')}` };
  }
  if (order.type === 'recruit') return { icon: ic('person'), area: '招募', text: `在 <b>${esc(node?.name)}</b> 招募 2 名兵力` };
  if (order.type === 'build') return order.kind === 'upgrade'
    ? { icon: ic('medieval-village-01'), area: '建设', text: `将 <b>${esc(node?.name)}</b> 升级为城镇` }
    : { icon: ic('flat-hammer'), area: '建设', text: `在 <b>${esc(node?.name)}</b> 建造${FACTIONS[player.faction].building}` };
  if (order.type === 'move') {
    const own = to?.owner === player.id;
    const neutral = !to?.owner;
    return { icon: own ? ic('shield') : neutral ? ic('compass') : ic('crossed-swords'), area: neutral ? '开拓' : own ? '调兵' : '进攻', text: `从 <b>${esc(from?.name)}</b> 派出 ${order.troops} 兵${own ? '增援' : neutral ? '占领' : '进攻'} <b>${esc(to?.name)}</b>` };
  }
  if (order.type === 'special') {
    if (order.kind === 'nurture') return { icon: ic('dragon-head'), area: '哺育', text: `消耗 2 粮哺育 <b>${esc(to?.name)}</b>` };
    if (order.kind === 'charge') return { icon: ic('charging-bull'), area: '冲阵', text: `在 <b>${esc(node?.name)}</b> 准备牛角冲阵（攻防 +3）` };
    if (order.kind === 'steal') return { icon: ic('rat'), area: '搬运', text: `从 <b>${esc(to?.name)}</b> 搬运粮草` };
    if (order.kind === 'research') return { icon: SCHOOLS[order.school].icon, area: '研习', text: `研究「<b>${SCHOOLS[order.school].name}</b>」至下一等级` };
  }
  return { icon: ic('scroll-unfurled'), area: '指令', text: '未知指令' };
}

// ---------- Command panel ----------

function renderDock() {
  const dock = $('#commandDock');
  if (!dock) return;
  const game = state.game;
  const viewer = viewerPlayer();
  if (!game || !viewer) { dock.innerHTML = ''; return; }
  const totals = draftTotals(viewer);
  const remainingAp = Math.max(0, viewer.ap - totals.ap);
  const f = FACTIONS[viewer.faction];
  const count = state.draft.length;
  const pending = game.proposals.filter((p) => p.to === viewer.id && p.status === 'pending').length;
  const locked = viewer.submitted || game.status !== 'playing' || viewer.eliminated;
  const pips = Array.from({ length: viewer.ap }, (_, i) => `<i class="dock-pip ${i < remainingAp ? 'on' : ''}"></i>`).join('');
  const tabBtn = (tab, iconName, label, badge, alert = false) => `<button type="button" class="dock-btn ${state.drawerOpen && state.activeTab === tab ? 'active' : ''}" data-action="switch-tab" data-tab="${tab}" title="${label}">${ic(iconName)}<span>${label}</span>${badge ? `<b class="dock-badge">${badge}</b>` : ''}${alert ? '<i class="dock-dot"></i>' : ''}</button>`;
  const submitLabel = viewer.submitted ? '已锁定' : count ? `${ic('padlock')}锁定部署` : `${ic('hourglass')}结束回合`;
  dock.innerHTML = `
    <div class="dock-stats" title="行动点随粮仓锁定：4 / 8 / 12 粮 → 3 / 4 / 5 点">
      <span class="dock-ap"><span class="dock-pips">${pips}</span><b>${remainingAp}<small>/${viewer.ap}</small></b><em>行动点</em></span>
      <span class="dock-res" title="粮草">${ic('wheat')}<b>${viewer.food}</b></span>
      <span class="dock-res" title="${f.energy}">${ic('sparkles')}<b>${viewer.energy}</b></span>
    </div>
    <div class="dock-actions">
      ${tabBtn('orders', 'scroll-unfurled', '部署', count, pending > 0)}
      ${tabBtn('tactics', 'card-play', '手牌', viewer.hand?.length || 0)}
      ${tabBtn('chat', 'chat-bubble', '聊天', state.unreadChat)}
      <button type="button" class="dock-submit" data-action="submit-orders" ${locked ? 'disabled' : ''}>${submitLabel}</button>
    </div>`;
}

function renderPanel() {
  renderDock();
  const game = state.game;
  const viewer = viewerPlayer();
  const panel = $('#panelContent');
  const previousChatInput = $('#chatInput');
  if (previousChatInput) {
    state.chatDraft = previousChatInput.value;
    state.chatFocused = document.activeElement === previousChatInput;
  }
  if (!viewer) {
    panel.classList.remove('chat-mode');
    panel.innerHTML = `<div class="empty-guide"><span class="guide-icon">${ic('shield')}</span><strong>观战席</strong><p>你正在观看这局对战，无法下达指令。</p></div>`;
    return;
  }
  const f = FACTIONS[viewer.faction];
  const totals = draftTotals(viewer);
  const remainingAp = Math.max(0, viewer.ap - totals.ap);
  const pendingForMe = game.proposals.filter((p) => p.to === viewer.id && p.status === 'pending');
  const style = `--f-color:${f.color};--f-soft:${f.soft};--f-dark:${f.dark}`;

  const statusStrip = `<div class="status-strip f-${viewer.faction}" style="${style}" title="行动点在每回合开始时按粮食总量锁定：0–3 粮=2 点，4–7 粮=3 点，8–11 粮=4 点，12 粮以上=5 点。">
    <div class="status-ap"><b>行动点</b><span>${remainingAp}/${viewer.ap}</span><div class="ap-pips">${Array.from({ length: viewer.ap }, (_, i) => `<i class="ap-pip ${i < remainingAp ? 'on' : !viewer.submitted && i < viewer.ap ? 'draft' : ''}"></i>`).join('')}</div></div>
    <small class="status-rule">粮仓阈值 4 / 8 / 12 → 3 / 4 / 5 点</small>
  </div>`;

  const proposalCards = pendingForMe.map((p) => {
    const from = playerById(p.from);
    const ff = from ? FACTIONS[from.faction] : null;
    const duration = p.duration ? `，有效期 ${p.duration} 回合（至第 ${p.round + p.duration - 1} 回合结束）` : '，持续至任一方发出解除通知';
    return `<div class="proposal-card"><strong>${ic('dove')} ${esc(from?.name)} 的使者求见</strong><p>对方提议签订「${TREATY_NAMES[p.type]}」${duration}。接受后立即生效。</p>
      <div class="proposal-actions"><button class="mini-btn accept" data-action="respond-proposal" data-proposal="${p.id}" data-accept="1">接受协议</button><button class="mini-btn reject" data-action="respond-proposal" data-proposal="${p.id}" data-accept="0">婉拒</button></div></div>`;
  }).join('');
  const proposalHtml = pendingForMe.length ? `<div class="proposal-compact">
    <button type="button" class="proposal-toggle" data-action="toggle-proposals"><span>${ic('dove')} ${pendingForMe.length} 项外交提议待回应</span><small>${state.showProposals ? '收起' : '查看回应'} ${state.showProposals ? '▴' : '▾'}</small></button>
    ${state.showProposals ? `<div class="proposal-stack">${proposalCards}</div>` : ''}
  </div>` : '';

  let body = '';
  if (state.activeTab === 'log') body = renderLogTab();
  else if (state.activeTab === 'realm') body = renderRealmTab(proposalHtml);
  else if (state.activeTab === 'tactics') body = renderTacticsTab(viewer);
  else if (state.activeTab === 'chat') {
    state.unreadChat = 0;
    body = renderChatTab();
  }
  else body = proposalHtml + renderOrdersTab(viewer, totals);
  panel.classList.toggle('chat-mode', state.activeTab === 'chat');
  panel.classList.toggle('tactics-mode', state.activeTab === 'tactics');
  panel.innerHTML = statusStrip + body;
  const tabs = $$('.command-tabs button');
  tabs.forEach((tab) => tab.classList.toggle('active', tab.dataset.tab === state.activeTab));
  const logTab = $('.command-tabs button[data-tab="log"]');
  if (logTab) logTab.classList.toggle('has-notice', pendingForMe.length > 0 && state.activeTab !== 'orders');
  const zodiacBadge = $('#zodiacBadge');
  if (zodiacBadge) {
    const count = viewer.hand?.length || 0;
    zodiacBadge.textContent = String(count);
    zodiacBadge.classList.toggle('hidden', count === 0);
  }
  updateChatTabNotice();
  if (state.activeTab === 'chat') {
    requestAnimationFrame(() => {
      scrollChatToBottom();
      if (state.chatFocused) {
        const input = $('#chatInput');
        if (input) {
          input.focus({ preventScroll: true });
          input.setSelectionRange(input.value.length, input.value.length);
        }
      }
    });
  }
}

function renderOrdersTab(viewer, totals) {
  const game = state.game;
  const f = FACTIONS[viewer.faction];
  const style = `--f-color:${f.color};--f-soft:${f.soft};--f-dark:${f.dark}`;
  if (game.status === 'finished') {
    return `<div class="wait-card"><b>${ic('crown')} 对局已经结束</b><p>${esc(game.winReason || '')} · ${esc(game.winDetail || '')}</p><button class="primary-btn" style="margin-top:11px" data-action="reopen-result">查看结算</button></div>`;
  }
  if (viewer.eliminated) {
    return `<div class="wait-card"><b>${ic('cancel')} 你已退出争夺</b><p>所有据点均已失守。你仍可以查看战报，等待终局结果。</p></div>`;
  }
  if (viewer.submitted) {
    const waiting = game.players.filter((p) => !p.isAI && !p.eliminated && !p.submitted).map((p) => p.name);
    return `<div class="wait-card"><b>${ic('padlock')} 部署已锁定</b><p>${waiting.length ? `正在等待 ${waiting.map(esc).join('、')} 完成部署。` : '正在统一结算本回合…'}</p></div>`;
  }

  const selected = state.selectedNode !== null ? nodeById(state.selectedNode) : null;
  const ownSelected = selected?.owner === viewer.id;
  let html = '';

  if (!selected) {
    html += `<div class="empty-guide"><span class="guide-icon">${ic('hand')}</span><strong>选择一座己方据点</strong><p>点击地图上的高亮据点，可招募、建设、行军或发动阵营专属能力。</p></div>`;
  } else {
    const owner = playerById(selected.owner);
    const of = factionOfPlayer(owner);
    const nodeStyle = owner ? `--node-color:${of.color};--node-soft:${of.soft}` : '--node-color:#a39a89;--node-soft:#ece6d8';
    const yieldValue = selected.owner ? 1 + ((selected.type === 'capital' || selected.type === 'granary') ? 1 : 0) + (selected.level > 0 ? 1 : 0) + (selected.building === 'faction' && owner?.faction === 'pear' ? 1 : 0) : 0;
    html += `<div class="node-card" style="${nodeStyle}">
      <div class="node-card-head"><span class="node-card-icon">${NODE_GLYPHS[selected.type] || '村'}</span><div><strong>${esc(selected.name)}</strong><small>${NODE_NAMES[selected.type]} · ${owner ? `${esc(owner.name)}（${of.name}）` : '无主之地'}</small></div></div>
      <div class="node-card-body">
        <div class="node-quick-stats"><span>${ic('crossed-swords')} ${selected.troops}/${selected.capacity}</span><span>${ic('wheat')} ${yieldValue}</span><span>${ic('shield')} ${selected.owner ? nodeDefenseBonusClient(selected) : 0}</span>${selected.building === 'faction' ? `<span>${ic('flat-hammer')} ${f.building}</span>` : ''}${selected.level > 0 ? `<span>${ic('medieval-village-01')} 城镇</span>` : ''}</div>
        ${ownSelected ? renderNodeActions(selected, viewer, totals) : `<div class="btn-note" style="margin:0;text-align:center">${selected.owner ? `这是 ${esc(owner?.name)} 的据点。进攻需要在拓荒期结束后派兵前往。` : '这是无主据点。点击相邻的己方据点，再使用「行军 / 进攻」派兵占领。'}</div>`}
      </div>
    </div>`;
  }

  if (viewer.faction === 'pear') html += renderResearchCards(viewer, totals);
  html += renderDraftBox(viewer, totals);
  return html;
}

function renderTacticsTab(viewer) {
  const hand = viewer.hand || [];
  const chosen = state.draft.find((order) => order.type === 'tactic');
  const cards = hand.map((card) => {
    const meta = TACTICS[card.type] || { name: '生肖牌', icon: ic('card-play'), desc: '', tone: 'mind' };
    const played = chosen?.cardId === card.id;
    const locked = Boolean(chosen);
    return `<button type="button" class="tactic-card tone-${meta.tone} ${played ? 'played' : ''}" data-action="play-tactic" data-card="${esc(card.id)}" ${locked ? 'disabled' : ''}>
      <span class="tactic-card-icon">${meta.icon}</span>
      <span class="tactic-card-copy"><strong>${meta.name}</strong><small>${esc(meta.desc)}</small></span>
      <span class="tactic-card-tag">${played ? '已打出' : '0 行动点'}</span>
    </button>`;
  }).join('');
  const copied = state.game?.roundStartTacticType ? TACTICS[state.game.roundStartTacticType] : null;
  return `<div class="tactics-page">
    <div class="tactics-overview">
      <div><strong>十二生肖手牌</strong><small>开局 2 张 · 每回合抽 1 张 · 最多留 3 张 · 每回合免费打出 1 张</small></div>
      <span class="tactics-count">${hand.length}/3</span>
    </div>
    ${chosen ? '<div class="tactics-chosen-note">已选择一张生肖牌，切回「部署」继续安排行动。</div>' : ''}
    ${copied && hand.some((card) => card.type === 'monkey') ? `<div class="tactics-monkey-note">${ic('monkey')} 本局上一张生肖牌是「${copied.name}」，申猴·变化会复制它。</div>` : ''}
    <div class="tactics-list">${cards || '<div class="no-tactic">手牌已用完，下回合会再抽一张。</div>'}</div>
    <div class="tactics-footnote">对手只能看到你的手牌数量。新回合开始时会自动补抽到最多 3 张。</div>
  </div>`;
}

function hasDragonNurtureTarget(node) {
  return node.edges.map(nodeById).filter((n) => n && !n.owner);
}
function validStealTargets(node, viewer) {
  if (isPeaceRound()) return [];
  return node.edges.map(nodeById).filter((n) => n && n.owner && n.owner !== viewer.id && !hasNonAggression(viewer.id, n.owner));
}
function draftOutgoing(nodeId) {
  return state.draft.filter((o) => o.type === 'move' && o.from === nodeId).reduce((sum, o) => sum + o.troops, 0);
}
function availableTroops(node) {
  return Math.max(0, node.troops - draftOutgoing(node.id));
}
function canAfford(player, totals, ap, food = 0, energy = 0) {
  return totals.ap + ap <= player.ap && totals.food + food <= player.food && totals.energy + energy <= player.energy;
}

function renderNodeActions(node, viewer, totals) {
  const f = FACTIONS[viewer.faction];
  const avail = availableTroops(node);
  const factionBuildCost = buildCostFor({ ...viewer, schools: totals.schools }, 'faction');
  const buildCount = ownedNodesOf(viewer.id).filter((n) => n.building === 'faction').length + state.draft.filter((o) => o.type === 'build' && o.kind === 'faction').length;
  const buildLimited = (viewer.faction === 'rat' || viewer.faction === 'pear') && buildCount >= 3;
  const buildDrafted = state.draft.some((o) => o.type === 'build' && o.nodeId === node.id);
  const recruitDisabled = node.troops + 2 > node.capacity || !canAfford(viewer, totals, 1, 2);
  const buildDisabled = Boolean(node.building) || buildLimited || buildDrafted || !canAfford(viewer, totals, 1, factionBuildCost);
  const upgradeDisabled = node.level > 0 || buildDrafted || !canAfford(viewer, totals, 1, 3);
  const moveDisabled = avail < 1 || !canAfford(viewer, totals, 1);
  const inMoveMode = state.targeting?.kind === 'move' && state.targeting.from === node.id;
  let specialBtn = '';

  if (viewer.faction === 'dragon') {
    const targets = hasDragonNurtureTarget(node);
    const used = state.draft.some((o) => o.type === 'special' && o.kind === 'nurture');
    if (targets.length && !used) {
      const disabled = !canAfford(viewer, totals, 1, 2);
      specialBtn = `<button class="action-btn special wide ${state.targeting?.kind === 'nurture' && state.targeting.from === node.id ? 'active-mode' : ''}" data-action="begin-nurture" data-node="${node.id}" ${disabled ? 'disabled' : ''}><span class="cost-tag">1 行动点 · 2 粮</span><strong>${ic('dragon-head')} 哺育新据点</strong><small>可选择：${targets.map((n) => n.name).join('、')}</small></button>`;
    }
  } else if (viewer.faction === 'bull') {
    const charged = state.draft.some((o) => o.type === 'special' && o.kind === 'charge' && o.nodeId === node.id);
    if (!charged && canAfford(viewer, totals, 1, 0, 3)) {
      specialBtn = `<button class="action-btn special wide" data-action="add-charge" data-node="${node.id}"><span class="cost-tag">1 行动点 · 3 牛劲</span><strong>${ic('charging-bull')} 牛角冲阵</strong><small>本回合此据点攻防 +3</small></button>`;
    }
  } else if (viewer.faction === 'rat') {
    const targets = validStealTargets(node, viewer);
    if (targets.length && canAfford(viewer, totals, 1)) {
      specialBtn = `<button class="action-btn special wide ${state.targeting?.kind === 'steal' && state.targeting.from === node.id ? 'active-mode' : ''}" data-action="begin-steal" data-node="${node.id}"><span class="cost-tag">1 行动点</span><strong>${ic('rat')} 搬运粮草</strong><small>可搬运：${targets.map((n) => n.name).join('、')}</small></button>`;
    }
  }

  return `<div class="action-grid">
    <button class="action-btn" data-action="add-recruit" data-node="${node.id}" ${recruitDisabled ? 'disabled' : ''}><span class="cost-tag">1 行动点 · 2 粮</span><strong>${ic('person')} 招募 2 兵</strong><small>${node.troops + 2 > node.capacity ? '驻军已达容量上限' : '新兵本回合只参与防守'}</small></button>
    ${!node.building && !buildLimited && !buildDrafted ? `<button class="action-btn" data-action="add-build" data-node="${node.id}" ${buildDisabled ? 'disabled' : ''}><span class="cost-tag">1 行动点 · ${factionBuildCost} 粮</span><strong>${ic('flat-hammer')} 建造${f.building}</strong><small>${f.building === '地道口' ? '连通其他地道口' : f.building === '梨园' ? '增加粮产与灵感' : f.building === '牛角堡' ? '+2 防御并增加容量' : '+1 防御并保护奶链'}</small></button>` : ''}
    ${node.level === 0 && !buildDrafted ? `<button class="action-btn" data-action="add-upgrade" data-node="${node.id}" ${upgradeDisabled ? 'disabled' : ''}><span class="cost-tag">1 行动点 · 3 粮</span><strong>${ic('medieval-village-01')} 升级城镇</strong><small>+1 粮产 · +2 驻军上限 · +1 防御</small></button>` : ''}
    <button class="action-btn ${inMoveMode ? 'active-mode' : ''}" data-action="begin-move" data-node="${node.id}" ${moveDisabled ? 'disabled' : ''}><span class="cost-tag">1 行动点</span><strong>${ic('crossed-swords')} 行军 / 进攻</strong><small>${avail < 1 ? '没有可派出的兵力' : inMoveMode ? '请在地图上选择高亮目标' : `可派出最多 ${avail} 兵`}</small></button>
    ${renderRatTunnelButton(node, viewer, totals)}
    ${specialBtn}
  </div>
  ${state.targeting ? `<div class="btn-note" style="color:var(--coral);font-weight:800">${ic('compass')} 目标选择中，请点击地图上的高亮据点。<button class="mini-btn plain" style="margin-left:6px" data-action="cancel-targeting">取消</button></div>` : ''}`;
}

function renderRatTunnelButton(node, viewer, totals) {
  if (viewer.faction !== 'rat') return '';
  const tunnels = ownedNodesOf(viewer.id).filter((n) => n.building === 'faction');
  if (node.building !== 'faction') return '';
  const destinations = tunnels.filter((n) => n.id !== node.id);
  if (!destinations.length) return '';
  const active = state.targeting?.kind === 'tunnel' && state.targeting.from === node.id;
  return `<button class="action-btn wide ${active ? 'active-mode' : ''}" data-action="begin-tunnel" data-node="${node.id}" ${availableTroops(node) < 1 || !canAfford(viewer, totals, 1) ? 'disabled' : ''}><span class="cost-tag">1 行动点</span><strong>${ic('swap-bag')} 地道换防</strong><small>可调往：${destinations.map((n) => n.name).join('、')}</small></button>`;
}

function renderResearchCards(viewer, totals) {
  const cards = Object.entries(SCHOOLS).map(([id, school]) => {
    const current = viewer.schools[id] || 0;
    const nextLevel = totals.schools[id] || current;
    const cost = researchCost(nextLevel);
    const maxed = nextLevel >= 2;
    const disabled = maxed || !canAfford(viewer, totals, 1, 0, cost);
    return `<button class="research-card" data-action="add-research" data-school="${id}" ${disabled ? 'disabled' : ''} title="${school.desc}">
      <b>${school.icon} ${school.name}</b>
      <div class="level-dots"><i class="${nextLevel >= 1 ? 'on' : ''}"></i><i class="${nextLevel >= 2 ? 'on' : ''}"></i></div>
      <small>${maxed ? '已满级' : `1 行动点 · ${cost} 灵感`}</small>
    </button>`;
  }).join('');
  return `<div class="panel-section"><div class="section-title"><h3>${ic('pear')} 流派研习</h3><small>每回合可研究多次</small></div><div class="research-grid">${cards}</div><p class="btn-note">农桑：每级每回合 +1 粮 · 匠作 1 级建设省 1 粮、2 级梨园 +1 防 · 合纵：强化外交效果</p></div>`;
}

function renderDraftBox(viewer, totals) {
  const orderItems = state.draft.map((order, index) => {
    const d = orderDescription(order);
    return `<div class="draft-item"><span class="order-icon">${d.icon}</span><span class="order-text"><b>${d.area}</b> · ${d.text}</span><button class="remove-order" title="移除指令" data-action="remove-order" data-index="${index}">×</button></div>`;
  }).join('');
  const count = state.draft.length;
  const open = Boolean(state.showDraft && count);
  return `<div class="draft-dock ${open ? 'open' : ''}">
    <div class="draft-summary-row">
      <button type="button" class="draft-summary-toggle" data-action="toggle-draft" ${count ? '' : 'disabled'}>
        <span>${ic('scroll-unfurled')} ${count ? `已安排 ${count} 项` : '尚未安排指令'}</span>
        <small><b>${totals.ap}</b> 行动点 · 粮 <b>${totals.food < 0 ? `+${-totals.food}` : totals.food}</b> · ${FACTIONS[viewer.faction].energy} <b>${totals.energy < 0 ? `+${-totals.energy}` : totals.energy}</b> ${count ? (open ? '▴' : '▾') : ''}</small>
      </button>
      <button class="primary-btn draft-submit-btn" data-action="submit-orders">${count ? `${ic('padlock')} 锁定部署` : '跳过回合'}</button>
    </div>
    ${open ? `<div class="draft-details"><div class="draft-list">${orderItems}</div></div>` : ''}
  </div>`;
}

function renderLogTab() {
  const logs = state.game.logs.slice().reverse();
  return `<div class="panel-section"><div class="section-title"><h3>${ic('scroll-quill')} 对局战报</h3><small>最近 ${Math.min(logs.length, 80)} 条</small></div>
    <div class="log-list">${logs.slice(0, 80).map((entry) => `<div class="log-entry ${entry.type}"><span class="log-round-tag">R${entry.round}</span>${esc(entry.text)}</div>`).join('') || '<div class="draft-empty">暂无战报</div>'}</div></div>`;
}

function formatChatTime(ts) {
  try {
    return new Date(ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
  } catch {
    return '';
  }
}

const LOBBY_CHAT_EMPTY = { title: '还没有人发言', text: '和未来的对手打个招呼，聊聊各自想选的阵营。' };

function renderChatMessage(message) {
  const self = message.from === state.viewerId;
  const faction = FACTIONS[message.faction] || null;
  const meta = faction ? `${faction.name} · ${formatChatTime(message.ts)}` : formatChatTime(message.ts);
  return `<div class="chat-message ${self ? 'self' : ''}" data-id="${esc(String(message.id ?? ''))}">
    <span class="chat-avatar ${faction ? `f-${message.faction}` : 'f-none'}">${(faction || FACTIONS.dragon).icon}</span>
    <div class="chat-bubble">
      <div class="chat-meta-line"><b>${self ? '你' : esc(message.name)}</b><small>${meta}</small></div>
      <p>${esc(message.text)}</p>
    </div>
  </div>`;
}

function renderChatMessages(messages, empty = null) {
  if (!messages.length) {
    const title = empty?.title || '还没有人说话';
    const text = empty?.text || '和盟友商量进攻，或者先礼貌地宣布“和平”。';
    return `<div class="chat-empty"><span>${ic('chat-bubble')}</span><strong>${esc(title)}</strong><p>${esc(text)}</p></div>`;
  }
  return messages.map(renderChatMessage).join('');
}

function appendChatMessageTo(box, message) {
  if (!box) return;
  const empty = box.querySelector('.chat-empty');
  if (empty) empty.remove();
  box.insertAdjacentHTML('beforeend', renderChatMessage(message));
  while (box.children.length > 80) box.firstElementChild.remove();
  box.scrollTop = box.scrollHeight;
}

function updateLobbyChatOnly() {
  const box = $('#lobbyChatMessages');
  if (!box) return;
  const messages = state.room?.chat || [];
  const rendered = Number(box.dataset.count || 0);
  const lastId = box.dataset.lastId || '';
  if (rendered > 0 && rendered < messages.length && lastId === String(messages[rendered - 1]?.id ?? '')) {
    for (const item of messages.slice(rendered)) appendChatMessageTo(box, item);
  } else if (!(rendered === messages.length && lastId === String(messages[messages.length - 1]?.id ?? ''))) {
    box.innerHTML = renderChatMessages(messages, LOBBY_CHAT_EMPTY);
  }
  box.dataset.count = String(messages.length);
  box.dataset.lastId = String(messages[messages.length - 1]?.id ?? '');
  const count = $('#lobbyChatCount');
  if (count) count.textContent = `${messages.length}/80`;
  box.scrollTop = box.scrollHeight;
}

function renderChatTab() {
  const messages = state.room?.chat || [];
  return `<div class="chat-shell">
    <div class="chat-head"><span>仅当前房间可见</span><span id="chatCount">${messages.length}/80 · 不保存</span></div>
    <div class="chat-messages" id="chatMessages">${renderChatMessages(messages)}</div>
    <div class="chat-composer">
      <input id="chatInput" type="text" maxlength="200" autocomplete="off" placeholder="说点什么…（最多 200 字）" value="${esc(state.chatDraft)}">
      <button type="button" class="primary-btn" data-action="send-chat">发送</button>
    </div>
    <div class="chat-disclaimer">聊天只存在当前房间内存中，对局结束或新开一局后自动销毁。</div>
  </div>`;
}

function scrollChatToBottom() {
  const box = $('#chatMessages');
  if (box) box.scrollTop = box.scrollHeight;
}

function updateChatMessagesOnly() {
  const box = $('#chatMessages');
  if (!box) return;
  const messages = state.room?.chat || [];
  box.innerHTML = renderChatMessages(messages);
  const count = $('#chatCount');
  if (count) count.textContent = `${messages.length}/80 · 不保存`;
  scrollChatToBottom();
}

function updateChatTabNotice() {
  const tab = $('.command-tabs button[data-tab="chat"]');
  if (tab) {
    tab.classList.toggle('has-notice', state.unreadChat > 0);
    tab.title = state.unreadChat > 0 ? `${state.unreadChat} 条未读消息` : '房间聊天';
  }
}

function renderRealmTab(pendingHtml = '') {
  const game = state.game;
  const viewer = viewerPlayer();
  const scoreCards = game.players.map((p) => {
    const f = FACTIONS[p.faction];
    const nodes = ownedNodesOf(p.id).length;
    return `<div class="score-card f-${p.faction} ${p.id === state.viewerId ? 'is-you' : ''}" style="--f-color:${f.color};--f-soft:${f.soft};--f-dark:${f.dark}">
      <div class="score-name"><span>${f.icon} ${esc(p.name)}</span><span>${p.eliminated ? '已出局' : `${sanctuaryCountOf(p.id)} 圣所`}</span></div>
      <div class="score-numbers"><span>据点 <b>${nodes}</b></span><span>分数 <b>${playerScore(p.id)}</b></span></div></div>`;
  }).join('');

  const activeTreaties = game.treaties.filter((t) => t.status === 'active');
  const treatyHtml = activeTreaties.length ? `<div class="treaty-list">${activeTreaties.map((t) => {
    const a = playerById(t.a), b = playerById(t.b);
    let extra = '';
    if (t.type === 'alliance') extra = t.breakAtRound ? `将在第 ${t.breakAtRound} 回合解除` : '包含贸易与共同胜利';
    else extra = `有效期至第 ${t.expiresRound - 1} 回合结束`;
    const canDissolve = t.type === 'alliance' && !t.breakAtRound && (t.a === state.viewerId || t.b === state.viewerId) && game.status === 'playing';
    const other = t.a === state.viewerId ? t.b : t.a === state.viewerId ? t.a : null;
    return `<div class="treaty-card"><div><strong>${t.type === 'alliance' ? ic('hand') : t.type === 'trade' ? ic('wheat') : ic('dove')} ${esc(a?.name)} — ${esc(b?.name)}</strong><small>${TREATY_NAMES[t.type]} · ${extra}</small></div>${canDissolve ? `<button class="mini-btn danger" data-action="dissolve-alliance" data-target="${other}">解除</button>` : ''}</div>`;
  }).join('')}</div>` : '<div class="no-treaty">当前没有任何有效协议。和平期很适合派出使者。</div>';

  const f = viewer ? FACTIONS[viewer.faction] : null;
  const manual = f ? `<div class="faction-manual f-${viewer.faction}" style="--f-color:${f.color};--f-soft:${f.soft};--f-dark:${f.dark}"><strong>${f.icon} ${f.name} · ${f.motto}</strong><p>${f.passive}</p></div>` : '';
  return pendingHtml + `<div class="panel-section"><div class="section-title"><h3>${ic('castle')} 势力态势</h3><small>圣所 ${game.soloThreshold} 座连胜 2 回合获胜</small></div><div class="score-grid">${scoreCards}</div></div>
    <div class="panel-section"><div class="section-title"><h3>${ic('scroll-unfurled')} 当前盟约</h3><small>${activeTreaties.length} 份生效中</small></div>${treatyHtml}</div>
    ${manual}
    <div class="panel-section"><div class="section-title"><h3>${ic('crown')} 胜利条件</h3></div><div class="rule-card"><p>单人连续 2 回合控制 ${game.soloThreshold} 座圣所；或正式同盟连续 2 回合合计控制 ${game.coalitionThreshold} 座圣所。第 ${game.maxRounds} 回合结束后按领地、圣所与首都总分结算。</p></div></div>`;
}

// ---------- Map interactions & troop picker ----------

function scheduleMapPan(wrap, clientX, clientY) {
  mapPan.pendingX = clientX;
  mapPan.pendingY = clientY;
  if (mapPan.raf) return;
  mapPan.raf = requestAnimationFrame(() => {
    mapPan.raf = 0;
    if (mapPan.pendingX === null || mapPan.pendingY === null) return;
    wrap.scrollLeft = mapPan.startScrollX - (mapPan.pendingX - mapPan.startX);
    wrap.scrollTop = mapPan.startScrollY - (mapPan.pendingY - mapPan.startY);
  });
}

function startMapInertia(wrap) {
  cancelAnimationFrame(mapPan.inertiaRaf);
  let velocityX = clamp(mapPan.velocityX, -3.2, 3.2);
  let velocityY = clamp(mapPan.velocityY, -3.2, 3.2);
  if (Math.abs(velocityX) < 0.04 && Math.abs(velocityY) < 0.04) return;
  let lastTime = performance.now();
  const step = (now) => {
    const dt = Math.min(32, now - lastTime);
    lastTime = now;
    const maxX = Math.max(0, wrap.scrollWidth - wrap.clientWidth);
    const maxY = Math.max(0, wrap.scrollHeight - wrap.clientHeight);
    const nextX = clamp(wrap.scrollLeft + velocityX * dt, 0, maxX);
    const nextY = clamp(wrap.scrollTop + velocityY * dt, 0, maxY);
    wrap.scrollLeft = nextX;
    wrap.scrollTop = nextY;
    if ((nextX <= 0 && velocityX < 0) || (nextX >= maxX && velocityX > 0)) velocityX = 0;
    if ((nextY <= 0 && velocityY < 0) || (nextY >= maxY && velocityY > 0)) velocityY = 0;
    const friction = Math.pow(0.93, dt / 16.67);
    velocityX *= friction;
    velocityY *= friction;
    if (Math.abs(velocityX) > 0.025 || Math.abs(velocityY) > 0.025) mapPan.inertiaRaf = requestAnimationFrame(step);
  };
  mapPan.inertiaRaf = requestAnimationFrame(step);
}

function initMapPan() {
  const wrap = $('#mapWrap');
  if (!wrap || wrap.dataset.panBound) return;
  wrap.dataset.panBound = '1';

  wrap.addEventListener('pointerdown', (event) => {
    if (event.target.closest('#troopPicker')) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (wrap.scrollWidth <= wrap.clientWidth + 1 && wrap.scrollHeight <= wrap.clientHeight + 1) return;
    cancelAnimationFrame(mapPan.raf);
    cancelAnimationFrame(mapPan.inertiaRaf);
    // Setting scroll positions to themselves cancels an in-progress smooth scroll.
    wrap.scrollLeft = wrap.scrollLeft;
    wrap.scrollTop = wrap.scrollTop;
    mapPan.pointerId = event.pointerId;
    // 手指点击时难免有抖动：触屏阈值放宽到 12px，否则轻微晃动会被当成拖动，点击被吞（点地图没反应）
    mapPan.threshold = event.pointerType === 'touch' ? 12 : event.pointerType === 'pen' ? 8 : 6;
    mapPan.startX = event.clientX;
    mapPan.startY = event.clientY;
    mapPan.lastX = event.clientX;
    mapPan.lastY = event.clientY;
    mapPan.startScrollX = wrap.scrollLeft;
    mapPan.startScrollY = wrap.scrollTop;
    mapPan.lastTime = performance.now();
    mapPan.velocityX = 0;
    mapPan.velocityY = 0;
    mapPan.dragging = false;
    mapPan.moved = false;
  }, { passive: true });

  wrap.addEventListener('pointermove', (event) => {
    if (mapPan.pointerId !== event.pointerId) return;
    const dx = event.clientX - mapPan.startX;
    const dy = event.clientY - mapPan.startY;
    if (!mapPan.moved) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < mapPan.threshold) return;
      mapPan.moved = true;
      mapPan.dragging = true;
      wrap.classList.add('is-dragging');
      try { wrap.setPointerCapture(event.pointerId); } catch { /* older browser */ }
    }
    if (!mapPan.dragging) return;
    event.preventDefault();
    const now = performance.now();
    const dt = now - mapPan.lastTime;
    if (dt > 0) {
      mapPan.velocityX = (mapPan.lastX - event.clientX) / dt;
      mapPan.velocityY = (mapPan.lastY - event.clientY) / dt;
      mapPan.lastX = event.clientX;
      mapPan.lastY = event.clientY;
      mapPan.lastTime = now;
    }
    scheduleMapPan(wrap, event.clientX, event.clientY);
  }, { passive: false });

  const finishPan = (event, allowInertia) => {
    if (mapPan.pointerId !== event.pointerId) return;
    const wasDragging = mapPan.dragging;
    const wasMoved = mapPan.moved;
    const startX = mapPan.startX;
    const startY = mapPan.startY;
    if (wasMoved) suppressMapClickUntil = performance.now() + CLICK_SUPPRESS_MS;
    wrap.classList.remove('is-dragging');
    if (wasDragging && allowInertia) {
      if (performance.now() - mapPan.lastTime > 90) { mapPan.velocityX = 0; mapPan.velocityY = 0; }
      startMapInertia(wrap);
    }
    mapPan.pointerId = null;
    mapPan.dragging = false;
    mapPan.moved = false;
    mapPan.pendingX = null;
    mapPan.pendingY = null;
    cancelAnimationFrame(mapPan.raf);
    mapPan.raf = 0;
    // 触屏轻点（位移未达阈值）时，部分手机 WebView 不会派发 click；
    // 这里按按下位置主动处理一次点击，随后浏览器若仍派发 click 会被 suppressMapClickUntil 拦下。
    if (!wasMoved && allowInertia && event.pointerType !== 'mouse') {
      const el = document.elementFromPoint(startX, startY);
      // 先清掉上一次抑制窗口，保证这一次轻点一定生效
      suppressMapClickUntil = 0;
      if (el) handleMapClick({ target: el });
      suppressMapClickUntil = performance.now() + CLICK_SUPPRESS_MS;
    }
  };
  wrap.addEventListener('pointerup', (event) => finishPan(event, true));
  wrap.addEventListener('pointercancel', (event) => finishPan(event, false));
}

function handleMapClick(event) {
  if (performance.now() < suppressMapClickUntil) return;
  const target = event.target.closest('[data-node-id]');
  if (!target) {
    if (state.drawerOpen && !state.targeting) closeDrawer();
    return;
  }
  if (state.game?.status !== 'playing') return;
  const nodeId = Number(target.dataset.nodeId);
  if (state.pendingMove) {
    state.pendingMove = null;
    const picker = $('#troopPicker');
    picker.classList.add('hidden'); picker.innerHTML = '';
  }
  if (state.targeting) {
    if (state.targeting.candidates.includes(nodeId)) {
      chooseTarget(nodeId);
      return;
    }
    const node = nodeById(nodeId);
    if (node?.owner === state.viewerId) {
      state.targeting = null;
      state.selectedNode = nodeId;
      renderMap(); renderPanel();
      return;
    }
    showToast('请点击地图上带红圈的高亮据点，或取消目标选择。');
    return;
  }
  state.selectedNode = nodeId;
  state.activeTab = 'orders';
  state.drawerOpen = true;
  updateDrawerUI();
  renderMap(); renderPanel();
}

function beginTargeting(kind, fromId, candidates) {
  const viewer = viewerPlayer();
  if (!viewer || viewer.submitted) return;
  if (state.targeting?.kind === kind && state.targeting.from === fromId) {
    state.targeting = null; renderMap(); renderPanel(); return;
  }
  if (!candidates.length) {
    showToast('当前没有符合条件的目标。', 'error');
    return;
  }
  state.targeting = { kind, from: fromId, candidates };
  state.pendingMove = null;
  state.activeTab = 'orders';
  renderMap(); renderPanel();
}

function chooseTarget(toId) {
  const mode = state.targeting;
  if (!mode) return;
  const source = nodeById(mode.from);
  const target = nodeById(toId);
  if (!source || !target) return;
  if (mode.kind === 'nurture') {
    tryAddOrder({ type: 'special', kind: 'nurture', from: source.id, to: target.id });
    return;
  }
  if (mode.kind === 'steal') {
    tryAddOrder({ type: 'special', kind: 'steal', from: source.id, to: target.id });
    return;
  }
  const viewer = viewerPlayer();
  const friendly = target.owner === viewer.id;
  const available = availableTroops(source);
  let max = available;
  if (friendly) max = Math.min(max, Math.max(0, target.capacity - target.troops));
  if (max < 1) {
    showToast(friendly ? `${target.name} 已经没有空余驻军容量。` : `${source.name} 没有可派出的兵力。`, 'error');
    return;
  }
  let defense = target.troops;
  let need = 1;
  let title = `派往 ${target.name}`;
  let subtitle = friendly ? `友方增援，可接收 ${max} 名兵力。` : `无主据点民兵 ${target.troops} 人。`;
  if (!friendly && target.owner) {
    defense += nodeDefenseBonusClient(target);
    const charged = viewer.faction === 'bull' && state.draft.some((o) => o.type === 'special' && o.kind === 'charge' && o.nodeId === source.id);
    if (charged) defense -= 3;
    need = Math.max(1, defense + 1);
    title = `进攻 ${target.name}`;
    const owner = playerById(target.owner);
    subtitle = `${owner?.name || '敌方'} 的防御力为 ${Math.max(0, defense)}，平局守方获胜，至少需要 ${need} 兵。`;
  } else if (!friendly) {
    need = target.troops + 1;
    subtitle = `中立民兵 ${target.troops} 人，至少需要 ${need} 兵才能占领。`;
  }
  const preferred = friendly ? Math.min(max, Math.max(1, Math.min(available, 2))) : Math.min(max, Math.max(need, Math.ceil(available * 0.7)));
  state.targeting = null;
  state.pendingMove = { kind: mode.kind, from: source.id, to: target.id, max, count: clamp(preferred, 1, max), need, friendly, title, subtitle };
  renderMap(); renderPanel(); renderTroopPicker();
}

function renderTroopPicker() {
  const picker = $('#troopPicker');
  const pm = state.pendingMove;
  if (!pm) { picker.classList.add('hidden'); picker.innerHTML = ''; return; }
  picker.classList.remove('hidden');
  const warning = !pm.friendly && pm.count < pm.need ? `当前兵力低于建议值，建议至少派出 ${pm.need} 兵。` : '';
  picker.innerHTML = `<div class="picker-head"><div><strong>${esc(pm.title)}</strong><small>${esc(pm.subtitle)}</small>${warning ? `<div class="picker-warning">${ic('shield')} ${esc(warning)}</div>` : ''}</div><button class="picker-close" data-action="cancel-move">×</button></div>
    <div class="picker-controls">
      <button type="button" data-action="picker-minus">−</button><div class="picker-count">${pm.count}</div><input id="troopRange" type="range" min="1" max="${pm.max}" value="${pm.count}" aria-label="派出兵力"><button type="button" data-action="picker-plus">+</button><button type="button" style="font-size:9px" data-action="picker-max">最大</button>
    </div>
    <div class="picker-actions"><span style="margin-right:auto;align-self:center;color:var(--ink-faint);font-size:9px">最多可派 ${pm.max} 兵</span><button class="ghost-btn" data-action="cancel-move">取消</button><button class="primary-btn" data-action="confirm-move">确认派出 ${pm.count} 兵</button></div>`;
}

function changePickerCount(delta, absolute = null) {
  if (!state.pendingMove) return;
  state.pendingMove.count = absolute !== null ? clamp(absolute, 1, state.pendingMove.max) : clamp(state.pendingMove.count + delta, 1, state.pendingMove.max);
  renderTroopPicker();
}

// ---------- Actions ----------

async function handleAction(action, el, event) {
  switch (action) {
    case 'set-home-count':
      state.homeCount = Number(el.dataset.count);
      storageSet('naijia_home_count', String(state.homeCount));
      updateHomeCountUI(); break;
    case 'quick-demo': await createRoom(true); break;
    case 'create-online-room': await createRoom(false); break;
    case 'join-room': await joinRoom(); break;
    case 'leave-room': await leaveRoom(); break;
    case 'copy-room-code': if (state.room) await copyText(state.room.id, '房间码已复制。'); break;
    case 'copy-invite-link': {
      const url = `${location.origin}/game?room=${state.room?.id || ''}`;
      await copyText(url, '邀请链接已复制，快发给朋友吧。'); break;
    }
    case 'open-invite-modal': await openInviteModal(); break;
    case 'toggle-invite-friend': {
      const friendId = el.dataset.friend;
      if (!friendId) break;
      state.inviteSelection = state.inviteSelection.includes(friendId)
        ? state.inviteSelection.filter((id) => id !== friendId)
        : [...state.inviteSelection, friendId];
      renderInviteModal();
      break;
    }
    case 'send-room-invites': {
      const room = state.room;
      if (!room || !state.inviteSelection.length || state.netBusy) break;
      state.netBusy = true;
      const friendIds = [...state.inviteSelection];
      try {
        const res = await api(`/api/rooms/${encodeURIComponent(room.id)}/invite`, { clientId: state.clientId, friendIds });
        const failed = res?.skipped?.length || 0;
        closeModal();
        showToast(failed ? `已向 ${res.invited} 位好友发出邀请，${failed} 位未能邀请。` : `已向 ${res.invited} 位好友发出邀请。`, 'success');
      } catch (error) {
        showToast(error.message || '邀请发送失败，请稍后再试。', 'error');
      } finally {
        state.netBusy = false;
      }
      break;
    }
    case 'accept-game-invite': {
      const code = String(el.dataset.code || '').trim().toUpperCase();
      const inviteId = el.dataset.id || '';
      if (!code || state.netBusy) break;
      const inviteName = readHomeName();
      if (!inviteName) break;
      await joinRoom(code);
      if (state.room?.id === code && inviteId) void dismissGameInvite(inviteId);
      break;
    }
    case 'dismiss-game-invite': await dismissGameInvite(el.dataset.id || ''); break;
    case 'pick-faction': {
      const faction = el.dataset.faction;
      if (!state.room) break;
      await runApi(`/api/rooms/${state.room.id}/faction`, { clientId: state.clientId, faction });
      break;
    }
    case 'start-game': {
      if (!state.room) break;
      await runApi(`/api/rooms/${state.room.id}/start`, { clientId: state.clientId }, '对局开始，前 3 回合为拓荒期。');
      break;
    }
    case 'open-rules': openRulesModal(); break;
    case 'modal-backdrop': closeModal({ fromButton: true }); break;
    case 'close-modal': closeModal({ fromButton: true }); break;
    case 'switch-tab': {
      const nextTab = el.dataset.tab;
      if (nextTab === 'chat') state.unreadChat = 0;
      if (state.drawerOpen && state.activeTab === nextTab && el.closest('.command-dock')) {
        closeDrawer(); renderPanel(); break;
      }
      state.activeTab = nextTab;
      state.drawerOpen = true;
      updateDrawerUI();
      renderPanel();
      break;
    }
    case 'close-drawer': closeDrawer(); break;
    case 'toggle-proposals': state.showProposals = !state.showProposals; renderPanel(); break;
    case 'toggle-draft': state.showDraft = !state.showDraft; renderPanel(); break;
    case 'toggle-labels': state.mapLabels = !state.mapLabels; renderMap(); break;
    case 'send-chat': {
      const input = $('#chatInput');
      const text = String(input?.value ?? state.chatDraft ?? '').trim();
      if (!text) { showToast('先输入聊天内容。'); break; }
      if (!state.room) break;
      state.chatFocused = true;
      const data = await runApi(`/api/rooms/${state.room.id}/chat`, { clientId: state.clientId, text });
      if (data?.room) {
        state.chatDraft = '';
        const currentInput = $('#chatInput');
        if (currentInput) {
          currentInput.value = '';
          currentInput.focus({ preventScroll: true });
        }
      }
      break;
    }
    case 'send-lobby-chat': {
      const input = $('#lobbyChatInput');
      const text = String(input?.value ?? state.lobbyChatDraft ?? '').trim();
      if (!text) { showToast('先输入聊天内容。'); break; }
      if (!state.room) break;
      state.lobbyChatFocused = true;
      const data = await runApi(`/api/rooms/${state.room.id}/chat`, { clientId: state.clientId, text });
      if (data?.room) {
        state.lobbyChatDraft = '';
        const currentInput = $('#lobbyChatInput');
        if (currentInput) {
          currentInput.value = '';
          currentInput.focus({ preventScroll: true });
        }
      }
      break;
    }
    case 'add-recruit': tryAddOrder({ type: 'recruit', nodeId: Number(el.dataset.node) }); break;
    case 'add-build': tryAddOrder({ type: 'build', nodeId: Number(el.dataset.node), kind: 'faction' }); break;
    case 'add-upgrade': tryAddOrder({ type: 'build', nodeId: Number(el.dataset.node), kind: 'upgrade' }); break;
    case 'add-charge': tryAddOrder({ type: 'special', kind: 'charge', nodeId: Number(el.dataset.node) }); break;
    case 'add-research': tryAddOrder({ type: 'special', kind: 'research', school: el.dataset.school }); break;
    case 'play-tactic': {
      tryAddOrder({ type: 'tactic', cardId: el.dataset.card }, { closeDrawer: true });
      break;
    }
    case 'quick-research': state.activeTab = 'orders'; showToast('请在「流派研习」区域选择要研究的流派。'); renderPanel(); break;
    case 'begin-move': {
      const node = nodeById(el.dataset.node);
      if (!node) break;
      beginTargeting('move', node.id, node.edges.slice());
      break;
    }
    case 'begin-tunnel': {
      const node = nodeById(el.dataset.node);
      const destinations = ownedNodesOf(state.viewerId).filter((n) => n.building === 'faction' && n.id !== node.id).map((n) => n.id);
      beginTargeting('tunnel', node.id, destinations);
      break;
    }
    case 'begin-nurture': {
      const node = nodeById(el.dataset.node);
      beginTargeting('nurture', node.id, hasDragonNurtureTarget(node).map((n) => n.id));
      break;
    }
    case 'begin-steal': {
      const node = nodeById(el.dataset.node);
      beginTargeting('steal', node.id, validStealTargets(node, viewerPlayer()).map((n) => n.id));
      break;
    }
    case 'cancel-targeting': state.targeting = null; renderMap(); renderPanel(); break;
    case 'picker-minus': changePickerCount(-1); break;
    case 'picker-plus': changePickerCount(1); break;
    case 'picker-max': if (state.pendingMove) changePickerCount(0, state.pendingMove.max); break;
    case 'cancel-move': state.pendingMove = null; state.targeting = null; renderTroopPicker(); renderMap(); renderPanel(); break;
    case 'confirm-move': {
      const pm = state.pendingMove;
      if (!pm) break;
      state.pendingMove = null; state.targeting = null; renderTroopPicker();
      tryAddOrder({ type: 'move', from: pm.from, to: pm.to, troops: pm.count }, { refreshMap: true });
      break;
    }
    case 'remove-order': {
      state.draft.splice(Number(el.dataset.index), 1);
      if (!state.draft.length) state.showDraft = false;
      renderPanel(); break;
    }
    case 'submit-orders': {
      if (!state.room || !viewerPlayer() || state.netBusy) break;
      const viewer = viewerPlayer();
      if (viewer.submitted || state.game?.status !== 'playing' || viewer.eliminated) break;
      openConfirmSubmitModal();
      break;
    }
    case 'confirm-submit-orders': {
      if (!state.room || !viewerPlayer() || state.netBusy) break;
      closeModal({ fromButton: true });
      state.targeting = null; state.pendingMove = null; renderTroopPicker();
      closeDrawer();
      const beforeRound = state.game?.round;
      const data = await runApi(`/api/rooms/${state.room.id}/submit`, { clientId: state.clientId, orders: state.draft });
      if (data?.game) {
        state.draft = [];
        showToast(data.game.round !== beforeRound || data.game.status === 'finished' ? '部署已结算。' : '部署已锁定，等待其他领主。', 'success');
      }
      break;
    }
    case 'open-envoy': openEnvoyModal(); break;
    case 'send-envoy': await sendEnvoyFromModal(); break;
    case 'respond-proposal': {
      const accept = el.dataset.accept === '1';
      await runApi(`/api/rooms/${state.room.id}/respondProposal/${el.dataset.proposal}`, { clientId: state.clientId, accept }, accept ? '协议已签署。' : '已婉拒提议。');
      break;
    }
    case 'dissolve-alliance': {
      await runApi(`/api/rooms/${state.room.id}/dissolve`, { clientId: state.clientId, targetId: el.dataset.target }, '解除通知已发出，同盟将在下一回合开始失效。');
      break;
    }
    case 'open-game-menu': openGameMenu(); break;
    case 'reopen-result': openResultModal(); break;
    case 'rematch': {
      await runApi(`/api/rooms/${state.room.id}/rematch`, { clientId: state.clientId }, '已回到房间大厅，可以再来一局。');
      closeModal(); break;
    }
    case 'destroy-room': openConfirmDestroyModal(); break;
    case 'confirm-destroy-room': {
      if (!state.room) break;
      state.leaving = true;
      const data = await runApi(`/api/rooms/${state.room.id}/destroy`, { clientId: state.clientId });
      if (data?.ok) {
        resetRoomLocal();
        showToast('房间已结束，数据已销毁。', 'success');
        renderHome();
      } else {
        state.leaving = false;
      }
      break;
    }
    case 'close-result': closeModal({ fromButton: true }); break;
    default: break;
  }
}

// ---------- Modals ----------

function openRulesModal() {
  const factionCards = FACTION_ORDER.map((id) => {
    const f = FACTIONS[id];
    return `<div class="rule-faction f-${id}" style="--f-color:${f.color};--f-soft:${f.soft};--f-dark:${f.dark}"><span class="rule-faction-crest f-${id}">${f.icon}</span><strong>${f.name}</strong><small>${f.style}</small></div>`;
  }).join('');
  const zodiacCards = Object.entries(TACTICS).map(([, meta]) => `<div class="rule-zodiac-card tone-${meta.tone}"><span>${meta.icon}</span><div><b>${meta.name}</b><small>${esc(meta.desc)}</small></div></div>`).join('');
  setModal(`<div class="modal-card wide">
    <div class="modal-head"><div><h2>玩法说明</h2><p>一局约 20–30 分钟。每回合同时秘密部署，随后统一结算。</p></div><button class="modal-close" data-action="close-modal">×</button></div>
    <div class="modal-body">
      <div class="rules-grid">
        <div class="rule-card"><b>${ic('wheat')} 前三回合：拓荒期</b><p>不能进攻玩家或发动搬运。利用这 3 回合占领无主据点、建设阵营建筑、积累能量，并派使者签协议。</p></div>
        <div class="rule-card"><b>${ic('scroll-unfurled')} 粮仓决定行动点</b><p>每回合开始时按粮食总量锁定行动点：0–3 粮 = 2 点，4–7 粮 = 3 点，8–11 粮 = 4 点，12 粮以上 = 5 点。行动点在当回合内固定，花粮会降低下一回合可用的行动点。</p></div>
        <div class="rule-card"><b>${ic('crossed-swords')} 战斗与占领</b><p>进攻方必须严格高于守方防御力，平局守方获胜。关隘、王城、圣所、建筑与升级都会增加防御。</p></div>
        <div class="rule-card"><b>${ic('dove')} 派遣使者</b><p>每回合可免费派 1 名使者。可提议互不侵犯（2–4 回合）、贸易（需先有互不侵犯）或正式同盟（每人限 1 位盟友）。</p></div>
        <div class="rule-card full"><b>${ic('card-play')} 十二生肖手牌</b><p>开局获得 2 张，每回合抽 1 张，最多保留 3 张；每回合可免费打出 1 张。十二张牌各一张，对手只能看到你的手牌数量。生肖设定取自群像生存博弈中的性格与能力意象，牌面数值为本作原创。</p><div class="zodiac-rule-grid">${zodiacCards}</div></div>
        <div class="rule-card full"><b>${ic('crown')} 如何获胜</b><p>单人连续 2 回合控制规定数量的圣所，即可取得霸权胜利。正式同盟连续 2 回合合计控制 ${state.game?.coalitionThreshold || 4} 座圣所，可共同获胜。若第 ${state.game?.maxRounds || 12} 回合结束仍无人获胜，则按据点、圣所和首都计分，同盟分数合并比较。</p></div>
        <div class="rule-card full"><b>四门各有所长</b><div class="rule-factions">${factionCards}</div></div>
      </div>
      <div class="modal-actions"><button class="primary-btn" data-action="close-modal">明白了</button></div>
    </div>
  </div>`);
}

function openEnvoyModal() {
  const game = state.game;
  const viewer = viewerPlayer();
  if (!game || !viewer || game.status !== 'playing') return;
  if (viewer.submitted) { showToast('本回合已经锁定部署，下回合再派使者吧。'); return; }
  const already = game.proposals.some((p) => p.from === viewer.id && p.round === game.round && p.envoy);
  if (already) { showToast('本回合的使者已经派出。'); return; }
  const candidates = game.players.filter((p) => p.id !== viewer.id && !p.eliminated);
  if (!candidates.length) { showToast('没有可派遣使者的对象。'); return; }
  const targetOptions = candidates.map((p) => `<option value="${esc(p.id)}">${FACTIONS[p.faction].name} · ${esc(p.name)}</option>`).join('');
  const noAlliance = game.playerCount > 2;
  setModal(`<div class="modal-card">
    <div class="modal-head"><div><h2>${ic('dove')} 派遣使者</h2><p>本回合可免费派遣一次。对方接受后协议立即生效；若对方已经锁定部署，则可能来不及回应。</p></div><button class="modal-close" data-action="close-modal">×</button></div>
    <div class="modal-body">
      <div class="form-grid">
        <div class="form-field"><label for="envoyTarget">出使对象</label><select id="envoyTarget">${targetOptions}</select></div>
        <div class="form-field"><label for="envoyDuration">互不侵犯期限</label><select id="envoyDuration"><option value="2">2 回合</option><option value="3" selected>3 回合</option><option value="4">4 回合</option></select></div>
      </div>
      <div class="modal-section" style="margin-top:14px"><h3>提议签订</h3>
        <div class="envoy-type-grid">
          <label class="envoy-type-option"><input type="radio" name="envoyType" value="nap" checked><span>${ic('dove')} 互不侵犯<small>期限内双方不能互相进攻</small></span></label>
          <label class="envoy-type-option"><input type="radio" name="envoyType" value="trade"><span>${ic('wheat')} 贸易协定<small>双方每回合各 +1 粮，需要已有互不侵犯</small></span></label>
          <label class="envoy-type-option"><input type="radio" name="envoyType" value="alliance" ${noAlliance ? '' : 'disabled'}><span>${ic('hand')} 正式同盟<small>${noAlliance ? '贸易、援军与共同胜利，每人限一位盟友' : '两人局不开放正式同盟'}</small></span></label>
        </div>
      </div>
      <div id="envoyNote" class="envoy-note">使者将在本回合结束前等待回应。正式同盟需要提前一回合发出解除通知，不能瞬间背刺。</div>
      <div class="modal-actions"><button class="ghost-btn" data-action="close-modal">取消</button><button class="primary-btn" data-action="send-envoy">${ic('dove')} 派出使者</button></div>
    </div>
  </div>`, 'envoy');
  updateEnvoyForm();
}

function updateEnvoyForm() {
  const targetId = $('#envoyTarget')?.value;
  const type = $('input[name="envoyType"]:checked')?.value;
  const duration = $('#envoyDuration');
  const note = $('#envoyNote');
  if (!targetId || !type || !note) return;
  duration.disabled = type !== 'nap';
  const nap = activeTreatyBetween('nap', state.viewerId, targetId);
  const alliance = activeTreatyBetween('alliance', state.viewerId, targetId);
  if (type === 'nap') {
    note.textContent = alliance ? '你们已经互为同盟，无需再签互不侵犯。' : nap ? `你们已有互不侵犯，条约将在第 ${nap.expiresRound - 1} 回合结束后到期。` : '互不侵犯期限内受到规则保护，任何一方都不能进攻或搬运对方。';
  } else if (type === 'trade') {
    note.textContent = nap ? `双方已有互不侵犯，贸易协定将随它一起持续到第 ${nap.expiresRound - 1} 回合结束。` : '对方目前与你没有互不侵犯，必须先签订互不侵犯才能提议贸易协定。';
  } else {
    note.textContent = state.game.playerCount === 2 ? '两人局只开放短期互不侵犯与贸易协定。' : '正式同盟包含贸易与共同胜利。同盟每回合各 +1 粮，且每人最多一位盟友。';
  }
}

async function sendEnvoyFromModal() {
  const targetId = $('#envoyTarget')?.value;
  const type = $('input[name="envoyType"]:checked')?.value;
  const duration = Number($('#envoyDuration')?.value || 3);
  if (!targetId || !type) return;
  const target = playerById(targetId);
  const data = await runApi(`/api/rooms/${state.room.id}/propose`, { clientId: state.clientId, targetId, type, duration });
  if (data) {
    closeModal();
    const recent = data.game?.logs?.slice(-3) || [];
    const responseLog = recent.find((l) => l.round === data.game?.round && (l.text.includes('正式签订') || l.text.includes('婉拒')) && l.text.includes(target?.name || ''));
    showToast(responseLog ? responseLog.text : `使者已出发，等待 ${target?.name || '对方'} 回应。`, 'success');
  }
}

function openGameMenu() {
  setModal(`<div class="modal-card">
    <div class="modal-head"><div><h2>对局菜单</h2><p>房间 ${state.room?.id || ''} · ${state.game?.playerCount || 0} 人局</p></div><button class="modal-close" data-action="close-modal">×</button></div>
    <div class="modal-body"><div class="menu-list">
      <button class="menu-item" data-action="close-modal"><span>↩️ 继续对局</span><span>→</span></button>
      <button class="menu-item" data-action="open-rules"><span>${ic('open-book')} 查看玩法说明</span><span>→</span></button>
      <button class="menu-item" data-action="copy-room-code"><span>${ic('scroll-unfurled')} 复制房间码 ${state.room?.id || ''}</span><span>复制</span></button>
      <button class="menu-item danger" data-action="leave-room"><span>${ic('cancel')} 返回首页</span><span>离开</span></button>
    </div></div>
  </div>`, 'menu');
}

function openRoundSummaryModal(finishedRound, nextRound, game) {
  const entries = game.logs.filter((entry) => entry.round === finishedRound && entry.type !== 'round' && !entry.text.includes('回合开始')).slice(-12);
  const eventsHtml = entries.length
    ? entries.map((entry) => `<div class="log-entry ${entry.type}"><span class="log-round-tag">R${entry.round}</span>${esc(entry.text)}</div>`).join('')
    : '<div class="summary-empty">本回合各方较为克制，没有发生战斗或建设。新回合收入已经到账。</div>';
  const playersHtml = game.players.map((player) => {
    const faction = FACTIONS[player.faction];
    const nodes = ownedNodesOf(player.id).length;
    const sanctuaries = sanctuaryCountOf(player.id);
    return `<div class="summary-player f-${player.faction} ${player.id === state.viewerId ? 'is-you' : ''} ${player.eliminated ? 'is-out' : ''}" style="--f-color:${faction.color};--f-soft:${faction.soft};--f-dark:${faction.dark}">
      <span class="summary-avatar f-${player.faction}">${faction.icon}</span>
      <div class="summary-player-main"><strong>${esc(player.name)}${player.id === state.viewerId ? ' · 你' : ''}</strong><small>${player.eliminated ? '已失去全部领地' : `${nodes} 据点 · ${sanctuaries} 圣所`}</small></div>
      <div class="summary-res"><span title="粮草">${ic('wheat')} <b>${player.food}</b></span><span title="能量">${ic('sparkles')} <b>${player.energy}</b></span><span title="新回合行动点">${ic('scroll-unfurled')} <b>${player.ap}</b></span></div>
    </div>`;
  }).join('');
  setModal(`<div class="modal-card round-summary-card">
    <div class="round-summary-banner">
      <div class="round-summary-stamp"><small>ROUND</small><strong>${finishedRound}</strong></div>
      <div><span class="result-kicker">部署公开 · 战斗结算完成</span><h2>第 ${finishedRound} 回合结束</h2><p>新的收入已经到账，请根据战报重新部署第 ${nextRound} 回合。</p></div>
    </div>
    <div class="round-summary-body">
      <div class="summary-players">${playersHtml}</div>
      <div class="summary-section-title"><span>本回合发生了什么</span><small>${entries.length} 条记录</small></div>
      <div class="round-summary-events">${eventsHtml}</div>
      <div class="round-summary-actions"><span>第 ${nextRound} 回合地图与手牌已刷新</span><button class="primary-btn" data-action="close-modal">进入第 ${nextRound} 回合 →</button></div>
    </div>
  </div>`, 'round-summary');
}

function openResultModal() {
  const game = state.game;
  if (!game) return;
  const winners = game.winnerIds.map(playerById).filter(Boolean);
  const winnerIds = new Set(game.winnerIds);
  const scores = game.finalScores?.length ? game.finalScores : game.players.filter((p) => !p.eliminated).map((p) => ({ ids: [p.id], names: p.name, score: playerScore(p.id), sanctuaries: sanctuaryCountOf(p.id), troops: ownedNodesOf(p.id).reduce((s, n) => s + n.troops, 0), alliance: false })).sort((a, b) => b.score - a.score);
  const names = winners.map((p) => p.name).join(' & ') || '无人胜出';
  const crown = winners.length === 1
    ? `<span class="winner-crest f-${winners[0].faction}">${FACTIONS[winners[0].faction].icon}</span>`
    : (winners.length > 1 ? ic('hand') : ic('crown'));
  const crownFaction = winners.length === 1 ? `f-${winners[0].faction}` : '';
  const rows = scores.map((row) => {
    const isWinner = row.ids.some((id) => winnerIds.has(id));
    return `<tr class="${isWinner ? 'winner-row' : ''}"><td><div class="team-name"><span>${isWinner ? ic('crown') : '•'}</span><span>${esc(row.names)}${row.alliance ? ' <small style="color:var(--ink-faint)">同盟</small>' : ''}</span></div></td><td><b>${row.score}</b></td><td>${row.sanctuaries}</td><td>${row.troops}</td></tr>`;
  }).join('');
  const isHost = state.room?.hostId === state.viewerId;
  setModal(`<div class="modal-card result-card">
    <div class="result-banner"><div class="winner-crown ${crownFaction}">${crown}</div>
      <div class="result-kicker">${esc(game.winReason || '终局结算')}</div><h2>${winners.length ? `${esc(names)} 获胜` : '无人胜出'}</h2><p>${esc(game.winDetail || '')}</p></div>
    <div class="result-body">
      <table class="score-table"><thead><tr><th>领主 / 同盟</th><th>总分</th><th>圣所</th><th>兵力</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="result-actions">
        ${isHost ? `<button class="primary-btn" data-action="rematch">${ic('linked-rings')} 再来一局</button>` : ''}
        <button class="secondary-btn" data-action="close-result">留在棋盘看看</button>
        ${isHost ? `<button class="secondary-btn" data-action="destroy-room">${ic('cancel')} 结束房间</button>` : ''}
        <button class="ghost-btn" data-action="leave-room">返回首页</button>
      </div>
    </div>
  </div>`, 'result');
}

function openConfirmSubmitModal() {
  const viewer = viewerPlayer();
  if (!viewer || viewer.submitted) return;
  const count = state.draft.length;
  const totals = draftTotals(viewer);
  const remainingAp = Math.max(0, viewer.ap - totals.ap);
  const title = count ? '锁定部署？' : '结束回合？';
  const desc = count
    ? `已安排 ${count} 项部署，消耗 ${totals.ap} 行动点${remainingAp > 0 ? `，剩余 ${remainingAp} 点将作废` : ''}。锁定后本回合不能再修改，将等待其他领主或立即结算。`
    : '你还没有安排任何部署。确认后将直接结束本回合，等待其他领主或立即结算，无法再下达指令。';
  setModal(`<div class="modal-card submit-confirm-card">
    <div class="modal-head"><div><h2>${ic(count ? 'padlock' : 'hourglass')} ${title}</h2><p>${desc}</p></div><button class="modal-close" data-action="close-modal">×</button></div>
    <div class="modal-body">
      <div class="modal-actions"><button class="ghost-btn" data-action="close-modal">取消</button><button class="primary-btn" data-action="confirm-submit-orders">${count ? '确认锁定部署' : '确认结束回合'}</button></div>
    </div>
  </div>`, 'confirm-submit');
}

function openConfirmDestroyModal() {
  setModal(`<div class="modal-card">
    <div class="modal-head"><div><h2>${ic('cancel')} 结束房间？</h2><p>所有成员会回到首页，房间与聊天数据立即销毁，无法恢复。</p></div><button class="modal-close" data-action="close-modal">×</button></div>
    <div class="modal-body">
      <div class="modal-actions"><button class="ghost-btn" data-action="close-modal">取消</button><button class="primary-btn" data-action="confirm-destroy-room">结束并销毁</button></div>
    </div>
  </div>`, 'confirm-end');
}

// ---------- Global listeners ----------

document.addEventListener('click', async (event) => {
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;
  if (action === 'modal-backdrop') {
    if (event.target === target) closeModal({ fromButton: true });
    return;
  }
  if (target.disabled) return;
  await handleAction(action, target, event);
});

$('#mapSvg')?.addEventListener('click', handleMapClick);

document.addEventListener('input', (event) => {
  if (event.target.id === 'troopRange' && state.pendingMove) {
    state.pendingMove.count = Number(event.target.value);
    const countEl = $('.picker-count');
    if (countEl) countEl.textContent = String(state.pendingMove.count);
    const confirm = $('[data-action="confirm-move"]');
    if (confirm) confirm.textContent = `确认派出 ${state.pendingMove.count} 兵`;
  }
  if (event.target.id === 'chatInput') state.chatDraft = event.target.value;
  if (event.target.id === 'lobbyChatInput') state.lobbyChatDraft = event.target.value;
});

document.addEventListener('change', (event) => {
  if (['envoyTarget', 'envoyDuration'].includes(event.target.id) || event.target.name === 'envoyType') updateEnvoyForm();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (state.modalName) closeModal({ fromButton: true });
    else if (state.pendingMove) { state.pendingMove = null; renderTroopPicker(); }
    else if (state.targeting) { state.targeting = null; renderMap(); renderPanel(); }
  }
  if (event.key === 'Enter' && state.screen === 'home') {
    const active = document.activeElement;
    if (active?.id === 'homeName' || active?.id === 'joinCode') {
      if ($('#joinCode').value.trim()) joinRoom(); else createRoom(true);
    }
  }
  if (event.key === 'Enter' && event.target?.id === 'chatInput' && !event.isComposing) {
    event.preventDefault();
    $('[data-action="send-chat"]')?.click();
  }
  if (event.key === 'Enter' && event.target?.id === 'lobbyChatInput' && !event.isComposing) {
    event.preventDefault();
    $('[data-action="send-lobby-chat"]')?.click();
  }
});


async function init() {
  initClientIdentity();
  initMapPan();
  renderHome();
  await loadNickname();
  const resumed = await tryResumeRoom();
  if (!resumed) {
    const params = new URLSearchParams(location.search);
    const autoDemo = params.get('demo') === '1';
    const inviteRoom = String(params.get('room') || '').trim().toUpperCase();
    if (autoDemo) {
      const input = $('#homeName');
      if (input && !input.value.trim()) input.value = state.name || '布丁骑士';
      await createRoom(true);
    } else {
      switchScreen();
      // 邀请链接 /game?room=CODE：域名已加载好领主称号后直接尝试进房
      if (inviteRoom) {
        const codeInput = $('#joinCode');
        if (codeInput) codeInput.value = inviteRoom;
        if (state.name) await joinRoom(inviteRoom);
      }
    }
  }
  window.addEventListener('nj-game-invite', () => {
    if (!appSuspended) void loadGameInvites({ notify: true });
  });
  window.addEventListener('resize', () => {
    if (appSuspended) return;
    if (state.screen !== 'game' || !state.game) return;
    const narrow = window.matchMedia('(max-width: 860px)').matches;
    if (state.mapNarrow !== narrow) { state.mapNarrow = narrow; renderMap(); }
    else scheduleMapRecentering();
  });
  startInviteTimer();
}

// ---------- 应用隔离：离开游戏页暂停，返回时恢复 ----------
let appSuspended = false;

function stopInviteTimer() {
  if (state.inviteTimer) {
    clearInterval(state.inviteTimer);
    state.inviteTimer = null;
  }
}

function startInviteTimer() {
  if (state.inviteTimer) return;
  state.inviteTimer = setInterval(() => {
    if (!appSuspended && document.visibilityState === 'visible' && state.screen === 'home') void loadGameInvites();
  }, 5000);
}

/** 离开奶家争霸页面：断开会客厅之外的房间 SSE、停掉轮询与动画帧，不再占用网络与主线程。 */
function suspend() {
  if (appSuspended) return;
  appSuspended = true;
  closeEvents();
  stopInviteTimer();
  if (mapCenterRaf) { cancelAnimationFrame(mapCenterRaf); mapCenterRaf = 0; }
  if (mapPan.raf) { cancelAnimationFrame(mapPan.raf); mapPan.raf = 0; }
  if (mapPan.inertiaRaf) { cancelAnimationFrame(mapPan.inertiaRaf); mapPan.inertiaRaf = 0; }
  if (state.splashTimer) { clearTimeout(state.splashTimer); state.splashTimer = null; }
  if (state.leaving) state.leaving = false;
}

async function enterRoomFromLink(code) {
  const target = String(code || '').trim().toUpperCase();
  if (!target || state.room?.id === target) return;
  if (state.room) {
    await leaveRoom();
  }
  const codeInput = $('#joinCode');
  if (codeInput) codeInput.value = target;
  await joinRoom(target);
}

/** 返回奶家争霸页面：若链接带有新房间码（如从「通知」同意邀请）先进入该房间，否则恢复房间 SSE 与首页邀请轮询。 */
async function resume() {
  if (!appSuspended) return;
  appSuspended = false;
  const urlRoom = String(new URLSearchParams(location.search).get('room') || '').trim().toUpperCase();
  if (urlRoom && state.room?.id !== urlRoom) {
    await enterRoomFromLink(urlRoom);
    startInviteTimer();
    return;
  }
  if (state.room) connectEvents(state.room.id);
  startInviteTimer();
  if (state.screen === 'home') void loadGameInvites();
  else if (state.screen === 'game') scheduleMapRecentering();
}

export { init, suspend, resume };
