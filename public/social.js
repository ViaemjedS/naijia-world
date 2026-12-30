/* 奶家世界 · 会客厅（个人资料 / 好友 / 私聊 / 群聊） */
(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const ICONS = {
    dragon: 'dragon-head', bull: 'bull-horns', rat: 'rat', pear: 'pear', castle: 'castle', crown: 'crown',
    dove: 'dove', 'scroll-quill': 'scroll-quill', shield: 'shield', 'crossed-swords': 'crossed-swords',
    'treasure-map': 'treasure-map', 'temple-gate': 'temple-gate',
  };
  const PRESET_LABELS = {
    dragon: '龙首', bull: '牛角', rat: '鼠', pear: '梨', castle: '城堡', crown: '王冠',
    dove: '白鸽', 'scroll-quill': '卷轴', shield: '盾牌', 'crossed-swords': '双剑', 'treasure-map': '藏宝图', 'temple-gate': '神殿',
  };
  const ROLE_TEXT = { owner: '群主', admin: '管理员', member: '成员' };

  const state = {
    snapshot: null,
    tab: 'chats',
    view: { type: 'welcome' },
    mountedKey: '',
    messages: [],
    lastLoadedTs: 0,
    loadingMessages: false,
    pendingMsgLoad: false,
    modal: null,
    groupDraft: null,
    signatureDirty: false,
  };

  const mainPane = $('#mainPane');
  const sideList = $('#sideList');
  const modalRoot = $('#modalRoot');

  // ---------- 通用工具 ----------
  async function api(path, options = {}) {
    const { method = 'GET', body } = options;
    const res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    let data = {};
    try { data = await res.json(); } catch { /* ignore */ }
    if (res.status === 401) {
      location.replace('/login.html?next=' + encodeURIComponent(location.pathname + location.search));
      const error = new Error('登录已过期');
      error.status = 401;
      throw error;
    }
    if (!res.ok) {
      const error = new Error(data.error || '操作失败，请稍后重试。');
      error.status = res.status;
      throw error;
    }
    return data;
  }

  function toast(message, type = '') {
    const root = $('#toastRoot');
    if (!root) return;
    const node = document.createElement('div');
    node.className = `sc-toast ${type}`;
    node.textContent = message;
    root.appendChild(node);
    setTimeout(() => {
      node.classList.add('out');
      setTimeout(() => node.remove(), 280);
    }, 2800);
  }

  async function copyText(text) {
    const value = String(text ?? '');
    if (!value) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        throw new Error('no clipboard api');
      }
      toast('已复制到手剪贴板');
    } catch {
      try {
        const area = document.createElement('textarea');
        area.value = value;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        area.remove();
        toast('已复制');
      } catch {
        toast('复制失败，请手动选择复制。', 'error');
      }
    }
  }

  function fmtTime(ts) {
    if (!ts) return '';
    const date = new Date(ts);
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    if (date.toDateString() === now.toDateString()) return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (date.toDateString() === yesterday.toDateString()) return `昨天 ${pad(date.getHours())}:${pad(date.getMinutes())}`;
    if (date.getFullYear() === now.getFullYear()) return `${date.getMonth() + 1}月${date.getDate()}日`;
    return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
  }

  function avatar(profile, extra = '') {
    if (profile?.avatar) {
      return `<span class="sc-avatar ${extra}"><img src="${esc(profile.avatar)}" alt="" loading="lazy" decoding="async"></span>`;
    }
    const initial = esc(String(profile?.username || '?').trim().slice(0, 1) || '?');
    return `<span class="sc-avatar ${extra}">${initial}</span>`;
  }

  function hueOf(id) {
    let hash = 0;
    for (const ch of String(id || 'group')) hash = (hash * 31 + ch.charCodeAt(0)) % 997;
    return hash % 6;
  }

  function groupAvatar(group, extra = '') {
    const raw = String(group?.avatar || '');
    if (raw.startsWith('preset:')) {
      const key = raw.slice(7);
      const icon = ICONS[key] || 'castle';
      return `<span class="sc-avatar sc-gavatar hue-${hueOf(group?.id || group?.name)} ${extra}" title="${esc(PRESET_LABELS[key] || '纹章')}"><svg aria-hidden="true"><use href="/assets/icons.svg#i-${icon}"></use></svg></span>`;
    }
    if (raw) return `<span class="sc-avatar ${extra}"><img src="${esc(raw)}" alt="" loading="lazy" decoding="async"></span>`;
    return `<span class="sc-avatar ${extra}">群</span>`;
  }

  function presetSvg(key) {
    const icon = ICONS[key] || 'castle';
    return `<svg aria-hidden="true"><use href="/assets/icons.svg#i-${icon}"></use></svg>`;
  }

  function findFriend(id) {
    return state.snapshot?.friends.find((f) => f.id === id) || null;
  }
  function findGroup(id) {
    return state.snapshot?.groups.find((g) => g.id === id) || null;
  }

  async function fileToAvatarDataUrl(file, size = 256) {
    if (!file || !/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('请选择 JPG / PNG / WebP 图片。');
    if (file.size > 15 * 1024 * 1024) throw new Error('图片太大（超过 15MB），请换一张。');
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      throw new Error('无法读取这张图片，请换一张。');
    }
    const width = bitmap.width || 1;
    const height = bitmap.height || 1;
    const scale = Math.min(1, size / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const isPng = file.type === 'image/png';
    if (!isPng) { ctx.fillStyle = '#f8efdb'; ctx.fillRect(0, 0, w, h); }
    ctx.drawImage(bitmap, 0, 0, w, h);
    if (typeof bitmap.close === 'function') bitmap.close();
    let dataUrl = canvas.toDataURL(isPng ? 'image/png' : 'image/jpeg', 0.86);
    if (dataUrl.length > 480 * 1024) dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    if (dataUrl.length > 520 * 1024) throw new Error('图片压缩后仍然太大，请换一张。');
    return dataUrl;
  }

  // ---------- 快照刷新 ----------
  let refreshTimer = null;
  let refreshing = false;
  let pendingRefresh = false;

  function scheduleRefresh(delay = 120) {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => { refreshSnapshot(); }, delay);
  }

  async function refreshSnapshot() {
    if (refreshing) { pendingRefresh = true; return; }
    refreshing = true;
    try {
      const snap = await api('/api/social/snapshot');
      state.snapshot = snap;
      applySnapshot();
    } catch (error) {
      if (error.status !== 401) console.warn('刷新会客厅失败：', error);
    } finally {
      refreshing = false;
      if (pendingRefresh) { pendingRefresh = false; scheduleRefresh(40); }
    }
  }

  function applySnapshot() {
    if (!state.snapshot) return;
    renderMe();
    renderSide();
    syncMain();
    updateTitle();
    refreshOpenModal();
  }

  function updateTitle() {
    const snap = state.snapshot;
    if (!snap) return;
    const unread = snap.friends.reduce((sum, f) => sum + (f.unread || 0), 0)
      + snap.groups.reduce((sum, g) => sum + (g.unread || 0), 0);
    document.title = unread > 0 ? `(${unread}) 会客厅 · 奶家世界` : '会客厅 · 奶家世界';
  }

  // ---------- 侧栏 ----------
  function renderMe() {
    const card = $('#meCard');
    const me = state.snapshot.me;
    if (!card) return;
    card.innerHTML = `${avatar(me, 'md')}<span class="sc-me-main"><b>${esc(me.username)}</b><small>${esc(me.signature || '点击整理个人资料')}</small></span><span class="sc-me-arrow" aria-hidden="true">›</span>`;
  }

  function setBadge(selector, count) {
    const el = $(selector);
    if (!el) return;
    const n = Number(count) || 0;
    el.hidden = n <= 0;
    el.textContent = n > 99 ? '99+' : String(n);
  }

  function renderSide() {
    const snap = state.snapshot;
    if (!snap) return;
    $$('.sc-tabs [data-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === state.tab);
      btn.setAttribute('aria-selected', String(btn.dataset.tab === state.tab));
    });
    const unreadChats = snap.friends.reduce((sum, f) => sum + (f.unread || 0), 0);
    const unreadGroups = snap.groups.reduce((sum, g) => sum + (g.unread || 0), 0);
    setBadge('#badgeChats', unreadChats);
    setBadge('#badgeGroups', unreadGroups + snap.groupInvites.length);
    setBadge('#badgeFriends', snap.friendRequests.incoming.length);

    $('#friendAddForm')?.classList.toggle('hidden', state.tab !== 'friends');
    $('#groupTools')?.classList.toggle('hidden', state.tab !== 'groups');

    const top = sideList.scrollTop;
    sideList.innerHTML = buildSideList();
    sideList.scrollTop = top;
  }

  function buildSideList() {
    const snap = state.snapshot;
    const tab = state.tab;
    const me = snap.me;

    if (tab === 'chats') {
      if (!snap.friends.length) {
        return `<div class="sc-empty"><strong>还没有好友</strong><p>去「好友」页，用对方的 ID 码发送好友请求；成为好友后即可互递密信。</p><button type="button" class="sc-btn sm" data-action="switch-tab" data-tab="friends">去加好友</button></div>`;
      }
      return snap.friends.map((f) => {
        const active = state.view.type === 'direct' && state.view.withId === f.id;
        const preview = f.lastMessage
          ? esc((f.lastMessage.from === me.id ? '我：' : '') + f.lastMessage.text)
          : esc(f.signature || '打个招呼吧');
        return `<div class="sc-item ${active ? 'active' : ''}" role="button" tabindex="0" data-action="open-direct" data-id="${esc(f.id)}">
          ${avatar(f, 'md')}
          <span class="sc-item-main">
            <span class="sc-item-top"><b>${esc(f.username)}</b><time>${f.lastMessage ? fmtTime(f.lastMessage.ts) : ''}</time></span>
            <span class="sc-item-sub">${preview}</span>
          </span>
          ${f.unread ? `<i class="sc-dot">${f.unread > 99 ? '99+' : f.unread}</i>` : ''}
        </div>`;
      }).join('');
    }

    if (tab === 'groups') {
      let html = '';
      if (snap.groupInvites.length) {
        html += `<div class="sc-side-label">群聊邀请</div>`;
        html += snap.groupInvites.map((inv) => `<div class="sc-invite">
          <div class="sc-invite-head">
            ${groupAvatar(inv.group, 'md')}
            <div class="sc-invite-main"><b>${esc(inv.from.username)}</b> 邀请你加入「${esc(inv.group.name)}」<small>${esc(inv.group.intro || '暂无简介')} · ${inv.group.memberCount} 人</small></div>
          </div>
          <div class="sc-invite-actions">
            <button type="button" class="sc-btn primary sm" data-action="invite-accept" data-id="${esc(inv.id)}">接受</button>
            <button type="button" class="sc-btn sm" data-action="invite-decline" data-id="${esc(inv.id)}">拒绝</button>
          </div>
        </div>`).join('');
      }
      if (!snap.groups.length) {
        html += `<div class="sc-empty"><strong>还没有群聊</strong><p>建一个议事群，设好头像和简介，再邀请好友进来；也可以凭群号加入别人的群。</p></div>`;
      } else {
        if (snap.groupInvites.length) html += `<div class="sc-side-label">我的群聊 ${snap.groups.length}</div>`;
        html += snap.groups.map((g) => {
          const active = state.view.type === 'group' && state.view.groupId === g.id;
          const preview = g.lastMessage
            ? esc((g.lastMessage.from === me.id ? '我：' : `${g.lastMessage.name}：`) + g.lastMessage.text)
            : esc(g.intro || '还没有消息');
          const roleTag = g.role === 'owner' ? '<em class="sc-role">群主</em>' : g.role === 'admin' ? '<em class="sc-role admin">管理员</em>' : '';
          return `<div class="sc-item ${active ? 'active' : ''}" role="button" tabindex="0" data-action="open-group" data-id="${esc(g.id)}">
            ${groupAvatar(g, 'md')}
            <span class="sc-item-main">
              <span class="sc-item-top"><b>${esc(g.name)}</b>${roleTag}<time>${g.lastMessage ? fmtTime(g.lastMessage.ts) : ''}</time></span>
              <span class="sc-item-sub">${preview}</span>
            </span>
            ${g.unread ? `<i class="sc-dot">${g.unread > 99 ? '99+' : g.unread}</i>` : ''}
          </div>`;
        }).join('');
      }
      return html;
    }

    if (tab === 'friends') {
      let html = '';
      const incoming = snap.friendRequests.incoming;
      if (incoming.length) {
        html += `<div class="sc-side-label">新的好友请求 ${incoming.length}</div>`;
        html += incoming.map((r) => `<div class="sc-request">
          ${avatar(r.from, 'md')}
          <div class="sc-request-main"><b>${esc(r.from.username)}</b><small>${esc(r.note || '想加你为好友')}</small></div>
          <div class="sc-request-actions">
            <button type="button" class="sc-btn primary sm" data-action="accept-friend" data-id="${esc(r.id)}">同意</button>
            <button type="button" class="sc-btn sm" data-action="decline-friend" data-id="${esc(r.id)}">拒绝</button>
          </div>
        </div>`).join('');
      }
      const outgoing = snap.friendRequests.outgoing;
      if (outgoing.length) {
        html += `<div class="sc-side-label">等待回应</div>` + outgoing.map((r) => `<div class="sc-outgoing"><span>已向 <b>${esc(r.to.username)}</b> 发出好友请求</span><small>${fmtTime(r.ts)}</small></div>`).join('');
      }
      if (snap.friends.length) {
        html += `<div class="sc-side-label">我的好友 ${snap.friends.length}</div>`;
        html += snap.friends.map((f) => `<div class="sc-friend">
          ${avatar(f, 'md')}
          <div class="sc-friend-main"><b>${esc(f.username)}</b><small>${esc(f.signature || '这位领主还没有留下签名')}</small></div>
          <div class="sc-friend-actions">
            <button type="button" class="sc-btn sm" data-action="friend-chat" data-id="${esc(f.id)}">私聊</button>
            <button type="button" class="sc-btn ghost sm" data-action="remove-friend" data-id="${esc(f.id)}">移除</button>
          </div>
        </div>`).join('');
      } else if (!incoming.length) {
        html += `<div class="sc-empty"><strong>好友列表空空的</strong><p>在上方输入对方的 ID 码，发出第一份好友请求。</p></div>`;
      }
      return html;
    }

    return `<div class="sc-empty"><p>这里可以整理头像、签名与 ID 码。<br>点击上方自己的名片也能打开。</p></div>`;
  }

  // ---------- 主区路由 ----------
  function syncMain() {
    const view = state.view;
    if (view.type === 'profile') { ensureProfileView(); syncProfileView(); return; }
    if (view.type === 'direct' || view.type === 'group') { syncConversationView(); return; }
    ensureWelcomeView();
  }

  function ensureWelcomeView() {
    if (state.mountedKey === 'welcome') return;
    state.mountedKey = 'welcome';
    mainPane.innerHTML = `<div class="sc-welcome">
      <span class="sc-welcome-seal" aria-hidden="true"><svg><use href="/assets/icons.svg#i-scroll-unfurled"></use></svg></span>
      <p class="sc-kicker">会客厅 · 私聊与群聊</p>
      <h2>纸上相逢，密语相传</h2>
      <p>在这里与好友互递密信，或组建议事群。群主可任命管理员、禁言、移出成员、解散群聊；管理员可禁言并移出普通成员。</p>
      <div class="sc-welcome-grid">
        <button type="button" class="sc-guide" data-action="switch-tab" data-tab="friends"><b>加好友</b><span>用对方的 ID 码发送好友请求，对方同意后即可私聊</span></button>
        <button type="button" class="sc-guide" data-action="switch-tab" data-tab="groups"><b>建个群</b><span>挑选纹章或上传群头像、写简介，邀请好友或凭群号加入</span></button>
        <button type="button" class="sc-guide" data-action="switch-tab" data-tab="profile"><b>整理仪容</b><span>上传头像、写一句个人签名，把 ID 码分享给朋友</span></button>
      </div>
    </div>`;
  }

  function syncConversationView() {
    const snap = state.snapshot;
    const view = state.view;
    let target;
    if (view.type === 'direct') {
      target = findFriend(view.withId);
      if (!target) {
        toast('你们已不是好友，私聊已关闭。', 'error');
        closeView();
        return;
      }
    } else {
      target = findGroup(view.groupId);
      if (!target) {
        toast('这个群聊已解散，或你已被移出。', 'error');
        closeView();
        return;
      }
    }
    const key = view.type === 'direct' ? `d:${view.withId}` : `g:${view.groupId}`;
    if (state.mountedKey !== key) {
      state.mountedKey = key;
      state.messages = [];
      state.lastLoadedTs = 0;
      buildChatShell(view);
      updateChatHeader();
      renderMessages();
      syncComposer();
      loadMessages(true);
      return;
    }
    updateChatHeader();
    syncComposer();
    const lastTs = target.lastMessage?.ts || 0;
    if (lastTs > state.lastLoadedTs) loadMessages(false);
  }

  function buildChatShell(view) {
    mainPane.innerHTML = `<div class="sc-chat">
      <header class="sc-chat-head" id="chatHead"></header>
      <div class="sc-messages" id="msgList" role="log" aria-live="polite"></div>
      <form class="sc-composer" id="composer" autocomplete="off">
        <textarea id="msgInput" rows="1" maxlength="500" placeholder="写点什么…" aria-label="消息内容"></textarea>
        <button type="submit" class="sc-send" id="sendBtn">发送</button>
        <p class="sc-composer-hint" id="composerHint" hidden></p>
      </form>
    </div>`;
    void view;
  }

  function updateChatHeader() {
    const head = $('#chatHead');
    if (!head) return;
    const snap = state.snapshot;
    const view = state.view;
    if (view.type === 'direct') {
      const friend = findFriend(view.withId);
      if (!friend) return;
      head.innerHTML = `<button type="button" class="sc-back" data-action="back-to-list" aria-label="返回列表">‹</button>${avatar(friend, 'md')}<div class="sc-chat-title"><b>${esc(friend.username)}</b><small>${esc(friend.signature || '这位领主还没有留下签名')}</small></div>`;
    } else if (view.type === 'group') {
      const group = findGroup(view.groupId);
      if (!group) return;
      const roleLabel = group.role === 'owner' ? ' · 群主' : group.role === 'admin' ? ' · 管理员' : '';
      head.innerHTML = `<button type="button" class="sc-back" data-action="back-to-list" aria-label="返回列表">‹</button>${groupAvatar(group, 'md')}<div class="sc-chat-title"><b>${esc(group.name)}</b><small>${group.members.length} 人${roleLabel} · 群号 ${esc(group.code)}</small></div><button type="button" class="sc-btn sm" data-action="open-group-info" data-id="${esc(group.id)}">群资料</button>`;
    }
    void snap;
  }

  function syncComposer() {
    const composer = $('#composer');
    const input = $('#msgInput');
    const hint = $('#composerHint');
    const sendBtn = $('#sendBtn');
    if (!composer || !input || !hint || !sendBtn) return;
    const view = state.view;
    let muted = false;
    if (view.type === 'group') {
      const group = findGroup(view.groupId);
      const meMember = group?.members.find((m) => m.id === state.snapshot.me.id);
      muted = Boolean(meMember?.muted);
    }
    input.disabled = muted;
    sendBtn.disabled = muted;
    input.placeholder = muted ? '已被禁言' : (view.type === 'group' ? '对群里说点什么…' : '写一封密信…');
    hint.hidden = !muted;
    hint.textContent = muted ? '你已被禁言，暂时无法在群里发言。' : '';
    composer.classList.toggle('has-hint', muted);
  }

  function renderMessages(forceBottom = false) {
    const list = $('#msgList');
    if (!list) return;
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 100;
    const me = state.snapshot.me;
    const isGroup = state.view.type === 'group';
    const messages = state.messages;
    if (!messages.length) {
      list.innerHTML = `<div class="sc-chat-empty"><span class="sc-empty-seal" aria-hidden="true">✉</span><strong>还没有消息</strong><p>${isGroup ? '在群里说第一句话吧。' : '向对方打个招呼吧。'}</p></div>`;
      return;
    }
    let html = '';
    let lastTs = 0;
    for (const message of messages) {
      const self = message.from === me.id;
      if (message.ts - lastTs > 5 * 60 * 1000) {
        html += `<div class="sc-time-sep"><span>${esc(fmtTime(message.ts))}</span></div>`;
      }
      lastTs = message.ts;
      html += `<div class="sc-msg ${self ? 'self' : ''}">
        ${self ? '' : avatar({ username: message.name, avatar: message.avatar }, 'sm')}
        <div class="sc-msg-body">
          ${!self && isGroup ? `<span class="sc-msg-name">${esc(message.name)}</span>` : ''}
          <div class="sc-bubble">${esc(message.text).replace(/\n/g, '<br>')}</div>
        </div>
      </div>`;
    }
    list.innerHTML = html;
    if (nearBottom || forceBottom) list.scrollTop = list.scrollHeight;
  }

  async function loadMessages(forceBottom = false) {
    const view = state.view;
    if (!view || (view.type !== 'direct' && view.type !== 'group')) return;
    if (state.loadingMessages) { state.pendingMsgLoad = true; return; }
    state.loadingMessages = true;
    try {
      const query = view.type === 'direct' ? `?with=${encodeURIComponent(view.withId)}` : `?group=${encodeURIComponent(view.groupId)}`;
      const data = await api(`/api/social/messages${query}`);
      if (state.view !== view) return;
      state.messages = data.messages || [];
      state.lastLoadedTs = state.messages.length ? state.messages[state.messages.length - 1].ts : 0;
      renderMessages(forceBottom);
      updateChatHeader();
    } catch (error) {
      if (state.view !== view) return;
      if (error.status === 403 || error.status === 404) {
        toast(error.message || '会话不可用。', 'error');
        closeView();
        scheduleRefresh(40);
      } else {
        toast(error.message || '加载消息失败。', 'error');
      }
    } finally {
      state.loadingMessages = false;
      if (state.pendingMsgLoad) {
        state.pendingMsgLoad = false;
        scheduleRefresh(30);
      }
    }
  }

  async function sendMessage() {
    const input = $('#msgInput');
    if (!input || input.disabled) return;
    const text = input.value.trim();
    if (!text) return;
    const view = state.view;
    const sendBtn = $('#sendBtn');
    if (sendBtn) sendBtn.disabled = true;
    try {
      if (view.type === 'direct') await api('/api/social/message', { method: 'POST', body: { to: view.withId, text } });
      else await api('/api/social/message', { method: 'POST', body: { groupId: view.groupId, text } });
      input.value = '';
      autoGrow(input);
      await loadMessages(true);
      scheduleRefresh(0);
    } catch (error) {
      toast(error.message || '发送失败。', 'error');
      scheduleRefresh(0);
    } finally {
      if (sendBtn) sendBtn.disabled = false;
      if (input) input.focus();
      syncComposer();
    }
  }

  function autoGrow(el) {
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }

  function closeView() {
    state.view = { type: 'welcome' };
    state.mountedKey = '';
    state.messages = [];
    state.lastLoadedTs = 0;
    document.body.classList.remove('mobile-main');
    renderSide();
    syncMain();
  }

  function openDirect(friendId) {
    state.tab = 'chats';
    state.view = { type: 'direct', withId: friendId };
    state.mountedKey = '';
    document.body.classList.add('mobile-main');
    renderSide();
    syncMain();
  }

  function openGroup(groupId) {
    state.tab = 'groups';
    state.view = { type: 'group', groupId };
    state.mountedKey = '';
    document.body.classList.add('mobile-main');
    renderSide();
    syncMain();
  }

  function switchTab(tab) {
    state.tab = tab;
    if (tab === 'profile') {
      openProfile();
      return;
    }
    if (state.view.type === 'profile') {
      state.view = { type: 'welcome' };
      state.mountedKey = '';
    }
    document.body.classList.remove('mobile-main');
    renderSide();
    syncMain();
  }

  function openProfile() {
    state.tab = 'profile';
    state.view = { type: 'profile' };
    state.mountedKey = '';
    document.body.classList.add('mobile-main');
    renderSide();
    syncMain();
  }

  // ---------- 我的资料 ----------
  function ensureProfileView() {
    if (state.mountedKey === 'profile') return;
    state.mountedKey = 'profile';
    state.signatureDirty = false;
    mainPane.innerHTML = `<div class="sc-profile">
      <header class="sc-panel-head"><h2>我的资料</h2><span>领主名册 · 私人印鉴</span></header>
      <div class="sc-profile-body">
        <section class="sc-profile-avatar">
          <div id="profileAvatarWrap"></div>
          <button type="button" class="sc-btn" id="avatarPickBtn">更换头像</button>
          <input type="file" id="avatarFile" accept="image/png,image/jpeg,image/webp" hidden>
          <p class="sc-hint">支持 JPG / PNG / WebP，自动收成 256×256 方图。</p>
        </section>
        <section class="sc-profile-main">
          <div class="sc-field"><span class="sc-label">领主名</span><div class="sc-static" id="profileName"></div></div>
          <div class="sc-field">
            <span class="sc-label">我的 ID 码（加好友用）</span>
            <div class="sc-code-row"><code id="profileCode"></code><button type="button" class="sc-btn sm" data-action="copy-code" data-target="profileCode">复制</button></div>
            <p class="sc-hint">把 ID 码告诉朋友，对方在「好友」页输入即可加你。</p>
          </div>
          <form class="sc-field" id="signatureForm" autocomplete="off">
            <label for="signatureInput">个人签名</label>
            <textarea id="signatureInput" maxlength="80" rows="2" placeholder="一句话介绍自己（最多 80 字）"></textarea>
            <div class="sc-field-foot"><span class="sc-hint" id="signatureCount">0 / 80</span><button type="submit" class="sc-btn primary sm">保存签名</button></div>
          </form>
        </section>
      </div>
    </div>`;
  }

  function syncProfileView() {
    const me = state.snapshot.me;
    const wrap = $('#profileAvatarWrap');
    if (wrap) wrap.innerHTML = avatar(me, 'xl');
    const nameEl = $('#profileName');
    if (nameEl) nameEl.textContent = me.username;
    const codeEl = $('#profileCode');
    if (codeEl) codeEl.textContent = me.code;
    const sig = $('#signatureInput');
    if (sig && !state.signatureDirty && document.activeElement !== sig) sig.value = me.signature || '';
    updateSignatureCount();
  }

  function updateSignatureCount() {
    const sig = $('#signatureInput');
    const count = $('#signatureCount');
    if (sig && count) count.textContent = `${sig.value.length} / 80`;
  }

  async function uploadProfileAvatar(file) {
    const btn = $('#avatarPickBtn');
    if (btn) { btn.disabled = true; btn.textContent = '上传中…'; }
    try {
      const dataUrl = await fileToAvatarDataUrl(file);
      await api('/api/social/profile', { method: 'POST', body: { avatarData: dataUrl } });
      toast('头像已更新');
      await refreshSnapshot();
    } catch (error) {
      toast(error.message || '头像上传失败。', 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '更换头像'; }
    }
  }

  // ---------- 弹窗 ----------
  function openModal(modal) {
    state.modal = modal;
    renderModal();
  }

  function closeModal() {
    state.modal = null;
    state.groupDraft = null;
    if (modalRoot) modalRoot.innerHTML = '';
  }

  function refreshOpenModal() {
    const modal = state.modal;
    if (!modal) return;
    if (modal.type === 'groupInfo' || modal.type === 'groupInvite') renderModal();
  }

  function renderModal() {
    if (!modalRoot) return;
    const modal = state.modal;
    if (!modal) { modalRoot.innerHTML = ''; return; }
    const prevBody = modalRoot.querySelector('.sc-modal-body');
    const prevScroll = prevBody ? prevBody.scrollTop : 0;
    let inner = '';
    if (modal.type === 'groupCreate' || modal.type === 'groupEdit') inner = groupFormModalHtml(modal);
    else if (modal.type === 'groupJoin') inner = groupJoinModalHtml();
    else if (modal.type === 'groupInfo') {
      const group = findGroup(modal.groupId);
      if (!group) { closeModal(); return; }
      inner = groupInfoModalHtml(group);
    } else if (modal.type === 'groupInvite') {
      const group = findGroup(modal.groupId);
      if (!group) { closeModal(); return; }
      inner = groupInviteModalHtml(group);
    } else if (modal.type === 'confirm') inner = confirmModalHtml(modal);
    modalRoot.innerHTML = `<div class="sc-mask" data-action="mask-close"><div class="sc-modal" role="dialog" aria-modal="true">${inner}</div></div>`;
    const body = modalRoot.querySelector('.sc-modal-body');
    if (body && prevScroll) body.scrollTop = prevScroll;
    const focusEl = modalRoot.querySelector('[data-autofocus]');
    if (focusEl) focusEl.focus();
  }

  function groupFormModalHtml(modal) {
    const isEdit = modal.type === 'groupEdit';
    const presets = state.snapshot.presets.map((key) => `<button type="button" class="sc-preset" data-action="pick-preset" data-key="${esc(key)}" title="${esc(PRESET_LABELS[key] || key)}" aria-label="${esc(PRESET_LABELS[key] || key)}">${presetSvg(key)}</button>`).join('');
    return `<header class="sc-modal-head"><h3>${isEdit ? '编辑群资料' : '创建群聊'}</h3><button type="button" class="sc-x" data-action="close-modal" aria-label="关闭">×</button></header>
      <form class="sc-modal-body sc-form" id="groupForm" data-mode="${isEdit ? 'edit' : 'create'}" novalidate autocomplete="off">
        <div class="sc-field">
          <span class="sc-label">群聊头像</span>
          <div class="sc-avatar-picker">
            <div class="sc-avatar-preview" id="groupAvatarPreview"></div>
            <div class="sc-avatar-actions">
              <button type="button" class="sc-btn sm" data-action="pick-group-avatar">上传图片</button>
              <input type="file" id="groupAvatarFile" accept="image/png,image/jpeg,image/webp" hidden>
              <span class="sc-hint">或从下面选一枚纹章</span>
            </div>
          </div>
          <div class="sc-preset-grid" id="presetGrid">${presets}</div>
        </div>
        <div class="sc-field"><label for="groupNameInput">群聊名称</label><input id="groupNameInput" type="text" maxlength="20" placeholder="例如：夜间议事厅" ${isEdit ? '' : 'data-autofocus'}></div>
        <div class="sc-field"><label for="groupIntroInput">群聊简介</label><textarea id="groupIntroInput" maxlength="120" rows="3" placeholder="介绍一下这个群聊（最多 120 字）"></textarea></div>
        <p class="sc-form-error" id="groupFormError" role="alert" aria-live="polite"></p>
        <div class="sc-modal-foot"><button type="button" class="sc-btn" data-action="close-modal">取消</button><button type="submit" class="sc-btn primary">${isEdit ? '保存修改' : '创建群聊'}</button></div>
      </form>`;
  }

  function groupJoinModalHtml() {
    return `<header class="sc-modal-head"><h3>凭群号加入群聊</h3><button type="button" class="sc-x" data-action="close-modal" aria-label="关闭">×</button></header>
      <form class="sc-modal-body sc-form" id="groupJoinForm" novalidate autocomplete="off">
        <div class="sc-field"><label for="groupCodeInput">群号</label><input id="groupCodeInput" class="sc-code-input" type="text" maxlength="6" placeholder="6 位群号，如 K7M2QX" spellcheck="false" data-autofocus></div>
        <p class="sc-hint">群号可在群聊资料里找到，向群主或群成员索取即可。</p>
        <p class="sc-form-error" id="groupFormError" role="alert" aria-live="polite"></p>
        <div class="sc-modal-foot"><button type="button" class="sc-btn" data-action="close-modal">取消</button><button type="submit" class="sc-btn primary">加入群聊</button></div>
      </form>`;
  }

  function groupInfoModalHtml(group) {
    const me = state.snapshot.me;
    const myRole = group.role;
    const members = group.members.map((member) => {
      const isSelf = member.id === me.id;
      const canAdmin = myRole === 'owner' && !isSelf;
      const canMute = !isSelf && member.role !== 'owner' && !(myRole === 'admin' && member.role === 'admin');
      const canKick = canMute;
      const actions = [];
      if (canAdmin) {
        actions.push(member.role === 'admin'
          ? `<button type="button" class="sc-mini-btn" data-action="member-unadmin" data-id="${esc(group.id)}" data-user="${esc(member.id)}">取消管理员</button>`
          : `<button type="button" class="sc-mini-btn" data-action="member-admin" data-id="${esc(group.id)}" data-user="${esc(member.id)}">设为管理员</button>`);
      }
      if (canMute) {
        actions.push(member.muted
          ? `<button type="button" class="sc-mini-btn" data-action="member-unmute" data-id="${esc(group.id)}" data-user="${esc(member.id)}">解除禁言</button>`
          : `<button type="button" class="sc-mini-btn" data-action="member-mute" data-id="${esc(group.id)}" data-user="${esc(member.id)}">禁言</button>`);
      }
      if (canKick) {
        actions.push(`<button type="button" class="sc-mini-btn danger" data-action="member-kick" data-id="${esc(group.id)}" data-user="${esc(member.id)}" data-name="${esc(member.username)}">移出</button>`);
      }
      const roleText = ROLE_TEXT[member.role] || '成员';
      const meta = `${roleText}${member.muted ? ' · <span class="sc-muted-tag">已禁言</span>' : ''}${member.signature ? ` · ${esc(member.signature)}` : ''}`;
      return `<li class="sc-member">
        ${avatar(member, 'sm')}
        <div class="sc-member-main"><b>${esc(member.username)}${isSelf ? '<em>我</em>' : ''}</b><small>${meta}</small></div>
        <div class="sc-member-actions">${actions.join('')}</div>
      </li>`;
    }).join('');

    return `<header class="sc-modal-head"><h3>群资料</h3><button type="button" class="sc-x" data-action="close-modal" aria-label="关闭">×</button></header>
      <div class="sc-modal-body">
        <div class="sc-group-hero">
          ${groupAvatar(group, 'lg')}
          <div>
            <b>${esc(group.name)}</b>
            <p>${esc(group.intro || '群主还没有写简介。')}</p>
            <div class="sc-code-row"><span>群号 <code>${esc(group.code)}</code></span><button type="button" class="sc-btn sm" data-action="copy-text" data-text="${esc(group.code)}">复制</button></div>
          </div>
        </div>
        ${myRole === 'owner'
          ? `<label class="sc-switch"><input type="checkbox" id="joinOpenToggle" ${group.joinOpen ? 'checked' : ''}><span>允许任何人凭群号加入</span></label>`
          : `<p class="sc-hint">${group.joinOpen ? '这个群允许任何人凭群号加入。' : '这个群已关闭凭群号加入，只能由成员邀请。'}</p>`}
        <div class="sc-modal-actions">
          <button type="button" class="sc-btn primary sm" data-action="open-group-invite" data-id="${esc(group.id)}">邀请好友</button>
          ${(myRole === 'owner' || myRole === 'admin') ? `<button type="button" class="sc-btn sm" data-action="open-group-edit" data-id="${esc(group.id)}">编辑资料</button>` : ''}
        </div>
        <div class="sc-section-head"><span>成员 ${group.members.length} 人</span><small>你是${ROLE_TEXT[myRole] || '成员'}</small></div>
        <ul class="sc-member-list">${members}</ul>
        <div class="sc-modal-foot" style="margin-top:14px">
          ${myRole === 'owner'
            ? `<button type="button" class="sc-btn danger" data-action="group-dissolve" data-id="${esc(group.id)}">解散群聊</button>`
            : `<button type="button" class="sc-btn danger" data-action="group-leave" data-id="${esc(group.id)}">退出群聊</button>`}
        </div>
      </div>`;
  }

  function groupInviteModalHtml(group) {
    const snap = state.snapshot;
    const memberIds = new Set(group.members.map((m) => m.id));
    const candidates = snap.friends.filter((f) => !memberIds.has(f.id));
    const rows = candidates.map((f) => `<li class="sc-invite-row">
      ${avatar(f, 'md')}
      <div class="sc-invite-main"><b>${esc(f.username)}</b><small>${esc(f.signature || '这位领主还没有留下签名')}</small></div>
      <button type="button" class="sc-btn primary sm" data-action="invite-to-group" data-group="${esc(group.id)}" data-user="${esc(f.id)}">邀请</button>
    </li>`).join('');
    return `<header class="sc-modal-head"><h3>邀请好友加入「${esc(group.name)}」</h3><button type="button" class="sc-x" data-action="close-modal" aria-label="关闭">×</button></header>
      <div class="sc-modal-body">
        ${candidates.length
          ? `<ul class="sc-invite-list">${rows}</ul>`
          : `<div class="sc-empty"><strong>没有可邀请的好友</strong><p>${snap.friends.length ? '你的好友都已经在这个群里了。' : '先去「好友」页用 ID 码添加好友吧。'}</p></div>`}
        <div class="sc-modal-foot" style="margin-top:12px"><button type="button" class="sc-btn" data-action="close-modal">关闭</button></div>
      </div>`;
  }

  function confirmModalHtml(modal) {
    return `<header class="sc-modal-head"><h3>${esc(modal.title)}</h3><button type="button" class="sc-x" data-action="close-modal" aria-label="关闭">×</button></header>
      <div class="sc-modal-body">
        <p class="sc-confirm-text">${esc(modal.message)}</p>
        <div class="sc-modal-foot"><button type="button" class="sc-btn" data-action="close-modal">取消</button><button type="button" class="sc-btn danger" data-action="confirm-yes">${esc(modal.confirmLabel || '确认')}</button></div>
      </div>`;
  }

  function confirmAction(options) {
    openModal({ type: 'confirm', ...options });
  }

  function renderGroupDraft() {
    const draft = state.groupDraft;
    if (!draft) return;
    const preview = $('#groupAvatarPreview');
    if (preview) {
      preview.innerHTML = draft.uploaded
        ? `<span class="sc-avatar"><img src="${esc(draft.uploaded)}" alt="群头像预览"></span>`
        : groupAvatar({ avatar: `preset:${draft.preset || 'castle'}`, id: 'draft-preview' });
    }
    $$('#presetGrid .sc-preset').forEach((btn) => {
      btn.classList.toggle('active', !draft.uploaded && btn.dataset.key === draft.preset);
    });
  }

  function openCreateGroup() {
    state.groupDraft = { preset: 'castle', uploaded: '' };
    openModal({ type: 'groupCreate' });
    renderGroupDraft();
  }

  function openEditGroup(groupId) {
    const group = findGroup(groupId);
    if (!group) return;
    const isPreset = group.avatar.startsWith('preset:');
    state.groupDraft = { preset: isPreset ? group.avatar.slice(7) : 'castle', uploaded: isPreset ? '' : group.avatar };
    openModal({ type: 'groupEdit', groupId });
    renderGroupDraft();
    const nameInput = $('#groupNameInput');
    if (nameInput) nameInput.value = group.name;
    const introInput = $('#groupIntroInput');
    if (introInput) introInput.value = group.intro || '';
  }

  async function submitGroupForm(form) {
    const draft = state.groupDraft;
    if (!draft) return;
    const errorEl = $('#groupFormError');
    const mode = form.dataset.mode;
    const name = ($('#groupNameInput')?.value || '').trim();
    const intro = ($('#groupIntroInput')?.value || '').trim();
    if (!name) { if (errorEl) errorEl.textContent = '请填写群聊名称。'; return; }
    const body = { name, intro };
    if (draft.uploaded) {
      if (draft.uploaded.startsWith('data:')) body.avatarData = draft.uploaded;
      else body.avatar = draft.uploaded;
    } else {
      body.avatar = `preset:${draft.preset || 'castle'}`;
    }
    try {
      if (mode === 'create') {
        const result = await api('/api/social/groups/create', { method: 'POST', body });
        toast('群聊已创建');
        closeModal();
        await refreshSnapshot();
        if (result?.id) openGroup(result.id);
      } else {
        body.id = state.modal?.groupId;
        await api('/api/social/groups/update', { method: 'POST', body });
        toast('群资料已更新');
        closeModal();
        await refreshSnapshot();
      }
    } catch (error) {
      if (errorEl) errorEl.textContent = error.message || '操作失败，请稍后重试。';
    }
  }

  // ---------- 事件处理 ----------
  async function handleAction(action, el, event) {
    switch (action) {
      case 'mask-close':
        if (event.target === el) closeModal();
        break;
      case 'close-modal':
        closeModal();
        break;
      case 'switch-tab':
        switchTab(el.dataset.tab);
        break;
      case 'open-profile':
        openProfile();
        break;
      case 'back-to-list':
        document.body.classList.remove('mobile-main');
        break;
      case 'copy-code': {
        const target = document.getElementById(el.dataset.target || '');
        if (target) await copyText(target.textContent);
        break;
      }
      case 'copy-text':
        await copyText(el.dataset.text || '');
        break;
      case 'open-direct':
        openDirect(el.dataset.id);
        break;
      case 'open-group':
        openGroup(el.dataset.id);
        break;
      case 'friend-chat':
        document.body.classList.remove('mobile-main');
        openDirect(el.dataset.id);
        break;
      case 'remove-friend': {
        const friend = findFriend(el.dataset.id);
        if (!friend) break;
        const friendId = friend.id;
        confirmAction({
          title: '移出好友',
          message: `确定把「${friend.username}」从好友列表移除吗？移除后双方不能再发私聊，聊天记录会保留。`,
          confirmLabel: '移出',
          onConfirm: async () => {
            await api('/api/social/friends/remove', { method: 'POST', body: { id: friendId } });
            toast('已移出好友');
            if (state.view.type === 'direct' && state.view.withId === friendId) {
              state.view = { type: 'welcome' };
              state.mountedKey = '';
            }
            await refreshSnapshot();
          },
        });
        break;
      }
      case 'accept-friend':
      case 'decline-friend': {
        const accept = action === 'accept-friend';
        const result = await api('/api/social/friends/respond', { method: 'POST', body: { id: el.dataset.id, accept } });
        toast(accept ? `你和「${result.user?.username || '对方'}」已成为好友` : '已婉拒这条好友请求');
        await refreshSnapshot();
        break;
      }
      case 'invite-accept':
      case 'invite-decline': {
        const accept = action === 'invite-accept';
        const result = await api('/api/social/groups/invite-respond', { method: 'POST', body: { id: el.dataset.id, accept } });
        toast(accept ? '已加入群聊' : '已拒绝群聊邀请');
        await refreshSnapshot();
        if (accept && result?.id) openGroup(result.id);
        break;
      }
      case 'open-create-group':
        openCreateGroup();
        break;
      case 'open-join-group':
        openModal({ type: 'groupJoin' });
        break;
      case 'pick-group-avatar':
        $('#groupAvatarFile')?.click();
        break;
      case 'pick-preset':
        if (state.groupDraft) {
          state.groupDraft.preset = el.dataset.key;
          state.groupDraft.uploaded = '';
          renderGroupDraft();
        }
        break;
      case 'open-group-info':
        openModal({ type: 'groupInfo', groupId: el.dataset.id });
        break;
      case 'open-group-edit':
        openEditGroup(el.dataset.id);
        break;
      case 'open-group-invite':
        openModal({ type: 'groupInvite', groupId: el.dataset.id });
        break;
      case 'invite-to-group': {
        const groupId = el.dataset.group;
        const userId = el.dataset.user;
        el.disabled = true;
        try {
          await api('/api/social/groups/invite', { method: 'POST', body: { id: groupId, userId } });
          el.textContent = '已邀请';
          toast('邀请已发出，等对方接受');
        } catch (error) {
          el.disabled = false;
          toast(error.message || '邀请失败。', 'error');
        }
        break;
      }
      case 'member-admin':
      case 'member-unadmin': {
        const admin = action === 'member-admin';
        await api('/api/social/groups/admin', { method: 'POST', body: { id: el.dataset.id, userId: el.dataset.user, admin } });
        toast(admin ? '已任命为管理员' : '已取消管理员');
        await refreshSnapshot();
        break;
      }
      case 'member-mute':
      case 'member-unmute': {
        const muted = action === 'member-mute';
        await api('/api/social/groups/mute', { method: 'POST', body: { id: el.dataset.id, userId: el.dataset.user, muted } });
        toast(muted ? '已禁言该成员' : '已解除禁言');
        await refreshSnapshot();
        break;
      }
      case 'member-kick': {
        const groupId = el.dataset.id;
        const userId = el.dataset.user;
        const name = el.dataset.name || '该成员';
        confirmAction({
          title: '移出群聊',
          message: `确定把「${name}」移出群聊吗？对方可以再次凭群号或邀请加入。`,
          confirmLabel: '移出',
          onConfirm: async () => {
            await api('/api/social/groups/kick', { method: 'POST', body: { id: groupId, userId } });
            toast('已移出群聊');
            await refreshSnapshot();
          },
        });
        break;
      }
      case 'group-leave': {
        const groupId = el.dataset.id;
        confirmAction({
          title: '退出群聊',
          message: '确定退出这个群聊吗？退出后需要重新邀请或凭群号才能加入。',
          confirmLabel: '退出',
          onConfirm: async () => {
            await api('/api/social/groups/leave', { method: 'POST', body: { id: groupId } });
            closeModal();
            toast('已退出群聊');
            if (state.view.type === 'group' && state.view.groupId === groupId) {
              state.view = { type: 'welcome' };
              state.mountedKey = '';
            }
            await refreshSnapshot();
          },
        });
        break;
      }
      case 'group-dissolve': {
        const groupId = el.dataset.id;
        const group = findGroup(groupId);
        confirmAction({
          title: '解散群聊',
          message: `确定解散「${group?.name || '这个群聊'}」吗？群聊、群内消息与所有邀请都会一并删除，无法恢复。`,
          confirmLabel: '解散群聊',
          onConfirm: async () => {
            await api('/api/social/groups/dissolve', { method: 'POST', body: { id: groupId } });
            closeModal();
            toast('群聊已解散');
            if (state.view.type === 'group' && state.view.groupId === groupId) {
              state.view = { type: 'welcome' };
              state.mountedKey = '';
            }
            await refreshSnapshot();
          },
        });
        break;
      }
      case 'confirm-yes': {
        const handler = state.modal?.onConfirm;
        closeModal();
        if (handler) await handler();
        break;
      }
      default:
        break;
    }
  }

  document.addEventListener('click', (event) => {
    const el = event.target.closest('[data-action]');
    if (!el || el.disabled) return;
    const action = el.dataset.action;
    if (action === 'open-direct' || action === 'open-group') event.preventDefault();
    Promise.resolve(handleAction(action, el, event)).catch((error) => {
      if (error?.status !== 401) toast(error?.message || '操作失败，请稍后重试。', 'error');
    });
  });

  document.addEventListener('change', async (event) => {
    const input = event.target;
    if (!(input instanceof HTMLElement)) return;
    if (input.id === 'avatarFile') {
      const file = input.files && input.files[0];
      input.value = '';
      if (file) await uploadProfileAvatar(file);
      return;
    }
    if (input.id === 'groupAvatarFile') {
      const file = input.files && input.files[0];
      input.value = '';
      if (!file || !state.groupDraft) return;
      try {
        const dataUrl = await fileToAvatarDataUrl(file);
        state.groupDraft.uploaded = dataUrl;
        state.groupDraft.preset = '';
        renderGroupDraft();
      } catch (error) {
        toast(error.message || '读取图片失败。', 'error');
      }
      return;
    }
    if (input.id === 'joinOpenToggle' && state.modal?.type === 'groupInfo') {
      const groupId = state.modal.groupId;
      try {
        await api('/api/social/groups/update', { method: 'POST', body: { id: groupId, joinOpen: input.checked } });
        toast(input.checked ? '已允许凭群号加入' : '已关闭凭群号加入');
        await refreshSnapshot();
      } catch (error) {
        toast(error.message || '修改失败。', 'error');
        await refreshSnapshot();
      }
    }
  });

  document.addEventListener('submit', async (event) => {
    const form = event.target;
    if (form.id === 'friendAddForm') {
      event.preventDefault();
      const codeInput = $('#friendCode');
      const noteInput = $('#friendNote');
      const code = String(codeInput?.value || '').trim();
      if (!code) { toast('请输入对方的 ID 码。', 'error'); codeInput?.focus(); return; }
      const submitBtn = form.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;
      try {
        const result = await api('/api/social/friends/request', { method: 'POST', body: { code, note: String(noteInput?.value || '').trim() } });
        toast(result.autoAccepted ? `你和「${result.user?.username || '对方'}」已成为好友` : '好友请求已发出，等对方回应');
        form.reset();
        await refreshSnapshot();
      } catch (error) {
        toast(error.message || '发送好友请求失败。', 'error');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
      return;
    }
    if (form.id === 'signatureForm') {
      event.preventDefault();
      const sig = $('#signatureInput');
      try {
        await api('/api/social/profile', { method: 'POST', body: { signature: sig?.value || '' } });
        state.signatureDirty = false;
        toast('签名已保存');
        await refreshSnapshot();
      } catch (error) {
        toast(error.message || '保存失败。', 'error');
      }
      return;
    }
    if (form.id === 'composer') {
      event.preventDefault();
      await sendMessage();
      return;
    }
    if (form.id === 'groupForm') {
      event.preventDefault();
      await submitGroupForm(form);
      return;
    }
    if (form.id === 'groupJoinForm') {
      event.preventDefault();
      const errorEl = $('#groupFormError');
      const code = String($('#groupCodeInput')?.value || '').trim().toUpperCase();
      if (code.length !== 6) { if (errorEl) errorEl.textContent = '请输入 6 位群号。'; return; }
      const submitBtn = form.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;
      try {
        const result = await api('/api/social/groups/join', { method: 'POST', body: { code } });
        toast('已加入群聊');
        closeModal();
        await refreshSnapshot();
        if (result?.id) openGroup(result.id);
      } catch (error) {
        if (errorEl) errorEl.textContent = error.message || '加入失败。';
        if (submitBtn) submitBtn.disabled = false;
      }
    }
  });

  mainPane.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.id === 'msgInput') autoGrow(target);
    if (target.id === 'signatureInput') {
      state.signatureDirty = true;
      updateSignatureCount();
    }
  });

  mainPane.addEventListener('keydown', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.id === 'msgInput' && event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      sendMessage();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.modal && !event.isComposing) closeModal();
  });

  // 键盘可达：列表项回车打开
  sideList.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const item = event.target instanceof HTMLElement ? event.target.closest('.sc-item') : null;
    if (!item) return;
    event.preventDefault();
    Promise.resolve(handleAction(item.dataset.action, item, event)).catch((error) => {
      if (error?.status !== 401) toast(error?.message || '操作失败。', 'error');
    });
  });

  $('#logoutBtn')?.addEventListener('click', async () => {
    try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }); } catch { /* ignore */ }
    location.replace('/login.html');
  });

  // ---------- 实时更新 ----------
  function connectEvents() {
    if (!('EventSource' in window)) return;
    let skipFirst = true;
    const source = new EventSource('/api/social/events');
    source.addEventListener('update', () => {
      if (skipFirst) { skipFirst = false; return; }
      scheduleRefresh(120);
    });
    source.addEventListener('error', () => { /* EventSource 会自动重连 */ });
  }

  async function init() {
    await refreshSnapshot();
    connectEvents();
    setInterval(() => { if (!document.hidden) scheduleRefresh(0); }, 30000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) scheduleRefresh(0);
    });
  }

  init();
})();
