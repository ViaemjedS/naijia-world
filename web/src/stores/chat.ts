import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { api, ApiError } from '../api/http';

export interface ChatProfile {
  id: string;
  username: string;
  nickname: string;
  avatar: string;
  signature: string;
}

export interface LastMessage {
  id?: string;
  text: string;
  ts: number;
  from: string;
  name?: string;
}

export interface Friend extends ChatProfile {
  lastMessage: LastMessage | null;
  unread: number;
  online?: boolean;
}

export interface GroupMember extends ChatProfile {
  role: 'owner' | 'admin' | 'member';
  muted: boolean;
  joinedAt: number;
  online?: boolean;
}

export interface ChatGroup {
  id: string;
  code: string;
  name: string;
  intro: string;
  avatar: string;
  ownerId: string;
  role: 'owner' | 'admin' | 'member';
  joinOpen: boolean;
  createdAt: number;
  members: GroupMember[];
  lastMessage: (LastMessage & { name: string }) | null;
  unread: number;
}

export interface FriendRequestItem {
  id: string;
  note: string;
  ts: number;
  from: ChatProfile;
  to?: ChatProfile;
}

export interface GroupInviteItem {
  id: string;
  ts: number;
  from: ChatProfile;
  group: { id: string; name: string; avatar: string; intro: string; memberCount: number; ownerName: string };
}

export interface GameRoomInviteItem {
  id: string;
  code: string;
  from: { id: string; nickname: string; avatar: string };
  memberCount: number;
  maxPlayers: number;
  aiFill: boolean;
  hostName: string;
  createdAt: number;
  expiresAt: number;
}

export interface SongRoomInviteItem {
  id: string;
  code: string;
  roomName: string;
  from: { id: string; nickname: string; avatar: string };
  createdAt: number;
  expiresAt: number;
  memberCount: number;
  onlineCount: number;
}

export interface SocialSnapshot {
  me: ChatProfile & { code: string };
  friends: Friend[];
  friendRequests: { incoming: FriendRequestItem[]; outgoing: FriendRequestItem[] };
  groups: ChatGroup[];
  groupInvites: GroupInviteItem[];
  presets: string[];
}

export interface ChatMessage {
  id: string;
  from: string;
  text: string;
  ts: number;
  name: string;
  avatar: string;
  read?: boolean;
}

export interface TypingUser {
  id: string;
  name: string;
}

export interface ReadEventPayload {
  key: string;
  readerId: string;
  lastRead: number;
}

export type MessageHandler = (key: string, message: ChatMessage) => void;
export type ReadHandler = (payload: ReadEventPayload) => void;

const CACHE_PREFIX = 'nj:social:snapshot:';

function directKeyOf(a: string, b: string): string {
  return 'd:' + (a < b ? `${a}:${b}` : `${b}:${a}`);
}

export const useChatStore = defineStore('chat', () => {
  const snapshot = ref<SocialSnapshot | null>(null);
  const loading = ref(false);
  const ready = ref(false);
  const error = ref('');
  const connected = ref(false);
  /** 当前正在查看的会话 key（d:a:b / g:id），用于判断新消息是否要计未读 */
  const viewingKey = ref('');
  /** 在线用户集合（有会客厅 SSE 连接即在线），由 snapshot + presence 事件维护 */
  const onlineIds = ref<Set<string>>(new Set());
  const typing = ref<Record<string, TypingUser[]>>({});
  /** 每次收到 SSE update 自增（结构性变更） */
  const version = ref(0);
  /** 每次 SSE 连接（含断线重连）自增，聊天窗口据此静默补齐消息 */
  const reconnectSeq = ref(0);
  /** 趣物应用（奶家争霸 / 奶歌）发来的房间邀请，供导航栏「通知」实时展示 */
  const gameInvites = ref<GameRoomInviteItem[]>([]);
  const songInvites = ref<SongRoomInviteItem[]>([]);

  let activeUserId = '';
  let source: EventSource | null = null;
  let refreshTimer: number | null = null;
  let refreshInflight: Promise<void> | null = null;
  let lastSnapshotAt = 0;
  const typingTimers = new Map<string, number>();
  const readTimers = new Map<string, number>();
  const pendingReads = new Map<string, { conv: { type: 'direct' | 'group'; id: string }; ts: number }>();
  const messageHandlers = new Set<MessageHandler>();
  const readHandlers = new Set<ReadHandler>();
  // presence 事件与快照请求并发时的乱序保护
  let presenceSeq = 0;
  const presenceLog: { seq: number; userId: string; online: boolean }[] = [];

  const me = computed(() => snapshot.value?.me ?? null);
  const friends = computed(() => snapshot.value?.friends ?? []);
  const groups = computed(() => snapshot.value?.groups ?? []);
  const totalUnread = computed(() =>
    friends.value.reduce((sum, f) => sum + (f.unread || 0), 0) + groups.value.reduce((sum, g) => sum + (g.unread || 0), 0));
  const pendingCount = computed(() =>
    (snapshot.value?.friendRequests.incoming.length || 0) + (snapshot.value?.groupInvites.length || 0));
  const badgeCount = computed(() => totalUnread.value + pendingCount.value);
  const inviteCount = computed(() =>
    gameInvites.value.filter((inv) => inv.expiresAt > Date.now()).length +
    songInvites.value.filter((inv) => inv.expiresAt > Date.now()).length);

  function isOnline(id: string): boolean {
    return Boolean(id) && onlineIds.value.has(id);
  }

  function setOnline(userId: string, online: boolean): void {
    const has = onlineIds.value.has(userId);
    if (online === has) return;
    const next = new Set(onlineIds.value);
    if (online) next.add(userId);
    else next.delete(userId);
    onlineIds.value = next;
  }

  function cacheSnapshot(data: SocialSnapshot): void {
    if (!activeUserId) return;
    try {
      window.sessionStorage.setItem(CACHE_PREFIX + activeUserId, JSON.stringify(data));
    } catch {
      /* 隐私模式 / 超出配额时忽略缓存 */
    }
  }

  function hydrateCache(userId: string): boolean {
    try {
      const raw = window.sessionStorage.getItem(CACHE_PREFIX + userId);
      if (!raw) return false;
      const data = JSON.parse(raw) as SocialSnapshot;
      if (!data || !data.me || data.me.id !== userId) return false;
      snapshot.value = data;
      ready.value = true;
      const ids = new Set<string>();
      for (const f of data.friends || []) if (f.online) ids.add(f.id);
      for (const g of data.groups || []) for (const m of g.members || []) if (m.online) ids.add(m.id);
      onlineIds.value = ids;
      return true;
    } catch {
      return false;
    }
  }

  /** 拉取两个趣物应用的待处理房间邀请（用于通知页与导航角标）。 */
  async function loadInvites(): Promise<void> {
    if (!activeUserId) return;
    try {
      const [gameRes, songRes] = await Promise.all([
        api<{ invites?: GameRoomInviteItem[] }>('/api/rooms/invites').catch(() => ({ invites: [] as GameRoomInviteItem[] })),
        api<{ invites?: SongRoomInviteItem[] }>('/api/songs/invites').catch(() => ({ invites: [] as SongRoomInviteItem[] })),
      ]);
      if (!activeUserId) return;
      gameInvites.value = Array.isArray(gameRes?.invites) ? gameRes.invites : [];
      songInvites.value = Array.isArray(songRes?.invites) ? songRes.invites : [];
    } catch {
      /* 网络异常时保留已有列表，等待 SSE / 下次刷新 */
    }
  }

  function upsertGameInvite(invite: GameRoomInviteItem): void {
    if (!invite?.id) return;
    const rest = gameInvites.value.filter((item) => item.id !== invite.id && item.code !== invite.code);
    gameInvites.value = [invite, ...rest].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }

  function upsertSongInvite(invite: SongRoomInviteItem): void {
    if (!invite?.id) return;
    const rest = songInvites.value.filter((item) => item.id !== invite.id);
    songInvites.value = [invite, ...rest].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }

  async function dismissGameInvite(inviteId: string): Promise<void> {
    const id = String(inviteId || '');
    if (!id) return;
    gameInvites.value = gameInvites.value.filter((item) => item.id !== id);
    try {
      await api(`/api/rooms/invites/${encodeURIComponent(id)}/dismiss`, { method: 'POST', body: {} });
    } catch {
      /* 邀请可能已过期或房间已关闭，忽略失败 */
    }
  }

  async function dismissSongInvite(inviteId: string): Promise<void> {
    const id = String(inviteId || '');
    if (!id) return;
    songInvites.value = songInvites.value.filter((item) => item.id !== id);
    try {
      await api(`/api/songs/invites/${encodeURIComponent(id)}/dismiss`, { method: 'POST', body: {} });
    } catch {
      /* 忽略失败 */
    }
  }

  function removeGameInviteByCode(code: string): void {
    gameInvites.value = gameInvites.value.filter((item) => item.code !== code);
  }

  function removeSongInviteByCode(code: string): void {
    songInvites.value = songInvites.value.filter((item) => item.code !== code);
  }

  async function loadSnapshot(): Promise<void> {
    if (!activeUserId) return;
    if (refreshInflight) return refreshInflight;
    loading.value = !ready.value;
    const seqAtStart = presenceSeq;
    refreshInflight = (async () => {
      try {
        const data = await api<SocialSnapshot>('/api/social/snapshot');
        if (!activeUserId) return;
        snapshot.value = data;
        error.value = '';
        ready.value = true;
        lastSnapshotAt = Date.now();
        const ids = new Set<string>();
        for (const f of data.friends) if (f.online) ids.add(f.id);
        for (const g of data.groups) for (const m of g.members) if (m.online) ids.add(m.id);
        for (const ev of presenceLog) {
          if (ev.seq <= seqAtStart) continue;
          if (ev.online) ids.add(ev.userId);
          else ids.delete(ev.userId);
        }
        onlineIds.value = ids;
        cacheSnapshot(data);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          stop();
          return;
        }
        error.value = err instanceof Error ? err.message : '加载会话失败';
      } finally {
        loading.value = false;
        refreshInflight = null;
      }
    })();
    return refreshInflight;
  }

  function scheduleRefresh(delay = 90): void {
    if (refreshTimer !== null) return;
    refreshTimer = window.setTimeout(() => {
      refreshTimer = null;
      void loadSnapshot();
    }, delay);
  }

  function applyTyping(key: string, users: TypingUser[]): void {
    const existing = typingTimers.get(key);
    if (existing) window.clearTimeout(existing);
    if (!users.length) {
      if (key in typing.value) {
        const next = { ...typing.value };
        delete next[key];
        typing.value = next;
      }
      typingTimers.delete(key);
      return;
    }
    typing.value = { ...typing.value, [key]: users };
    const timer = window.setTimeout(() => {
      const next = { ...typing.value };
      delete next[key];
      typing.value = next;
      typingTimers.delete(key);
    }, 5200);
    typingTimers.set(key, timer);
  }

  function onTypingEvent(raw: Event): void {
    try {
      const data = JSON.parse((raw as MessageEvent).data) as { key?: string; users?: TypingUser[] };
      if (data?.key && Array.isArray(data.users)) applyTyping(data.key, data.users);
    } catch {
      /* 忽略格式异常的心跳 */
    }
  }

  function onPresenceEvent(raw: Event): void {
    try {
      const data = JSON.parse((raw as MessageEvent).data) as { userId?: string; online?: boolean };
      if (!data?.userId) return;
      const online = Boolean(data.online);
      presenceSeq += 1;
      presenceLog.push({ seq: presenceSeq, userId: data.userId, online });
      if (presenceLog.length > 300) presenceLog.splice(0, presenceLog.length - 300);
      setOnline(data.userId, online);
    } catch {
      /* ignore */
    }
  }

  /** 本地更新会话预览与未读数（消息经 SSE 或发送成功后调用，幂等） */
  function noteMessage(key: string, message: ChatMessage): void {
    const data = snapshot.value;
    if (!data || !key || !message?.id) return;
    const fromMe = message.from === data.me.id;
    if (key.startsWith('d:')) {
      const rest = key.slice(2).split(':');
      const friendId = rest.find((id) => id !== data.me.id) || '';
      const index = data.friends.findIndex((f) => f.id === friendId);
      if (index < 0) return;
      const friend = data.friends[index];
      if (friend.lastMessage?.id === message.id) return;
      const unread = fromMe ? friend.unread : (viewingKey.value === key ? friend.unread : (friend.unread || 0) + 1);
      const friends = [...data.friends];
      friends[index] = {
        ...friend,
        unread,
        lastMessage: { id: message.id, text: message.text, ts: message.ts, from: message.from },
      };
      snapshot.value = { ...data, friends };
      return;
    }
    if (key.startsWith('g:')) {
      const groupId = key.slice(2);
      const index = data.groups.findIndex((g) => g.id === groupId);
      if (index < 0) return;
      const group = data.groups[index];
      if (group.lastMessage?.id === message.id) return;
      const unread = fromMe ? group.unread : (viewingKey.value === key ? group.unread : (group.unread || 0) + 1);
      const groups = [...data.groups];
      groups[index] = {
        ...group,
        unread,
        lastMessage: { id: message.id, text: message.text, ts: message.ts, from: message.from, name: message.name || '群成员' },
      };
      snapshot.value = { ...data, groups };
    }
  }

  function clearUnreadByKey(key: string): void {
    const data = snapshot.value;
    if (!data || !key) return;
    if (key.startsWith('d:')) {
      const rest = key.slice(2).split(':');
      const friendId = rest.find((id) => id !== data.me.id) || '';
      const index = data.friends.findIndex((f) => f.id === friendId);
      if (index < 0 || !data.friends[index].unread) return;
      const friends = [...data.friends];
      friends[index] = { ...friends[index], unread: 0 };
      snapshot.value = { ...data, friends };
      return;
    }
    if (key.startsWith('g:')) {
      const groupId = key.slice(2);
      const index = data.groups.findIndex((g) => g.id === groupId);
      if (index < 0 || !data.groups[index].unread) return;
      const groups = [...data.groups];
      groups[index] = { ...groups[index], unread: 0 };
      snapshot.value = { ...data, groups };
    }
  }

  /** 立即把某个会话待发送的已读游标发出去（keepalive：切页 / 关闭页面也不丢） */
  function flushRead(key: string): void {
    const pending = pendingReads.get(key);
    if (!pending) return;
    pendingReads.delete(key);
    const timer = readTimers.get(key);
    if (timer) {
      window.clearTimeout(timer);
      readTimers.delete(key);
    }
    const body = pending.conv.type === 'direct'
      ? { with: pending.conv.id, ts: pending.ts }
      : { groupId: pending.conv.id, ts: pending.ts };
    try {
      void fetch('/api/social/read', {
        method: 'POST',
        credentials: 'same-origin',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }).catch(() => undefined);
    } catch {
      /* ignore */
    }
  }

  function flushAllReads(): void {
    for (const key of [...pendingReads.keys()]) flushRead(key);
  }

  /** 清掉某会话未读并节流上报已读游标（新消息到达时调用） */
  function markRead(conv: { type: 'direct' | 'group'; id: string }, ts: number): void {
    const data = snapshot.value;
    if (!data) return;
    const key = conv.type === 'direct' ? directKeyOf(data.me.id, conv.id) : `g:${conv.id}`;
    clearUnreadByKey(key);
    if (!(ts > 0)) return;
    const prev = pendingReads.get(key);
    pendingReads.set(key, { conv, ts: Math.max(prev?.ts || 0, ts) });
    if (readTimers.has(key)) return;
    const timer = window.setTimeout(() => flushRead(key), 160);
    readTimers.set(key, timer);
  }

  // 页面隐藏 / 离开时把尚未发出的已读回执立即补发
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', flushAllReads);
    window.addEventListener('beforeunload', flushAllReads);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushAllReads();
    });
  }

  function onMessageEvent(raw: Event): void {
    try {
      const data = JSON.parse((raw as MessageEvent).data) as { key?: string; message?: ChatMessage };
      if (!data?.key || !data?.message) return;
      // 对方发来消息后，本端该会话的“正在输入”立即消失
      if (data.message.from !== snapshot.value?.me.id) applyTyping(data.key, []);
      noteMessage(data.key, data.message);
      for (const handler of messageHandlers) handler(data.key, data.message);
    } catch {
      /* ignore */
    }
  }

  function onReadEvent(raw: Event): void {
    try {
      const data = JSON.parse((raw as MessageEvent).data) as ReadEventPayload;
      if (!data?.key || !data?.readerId) return;
      if (data.readerId === snapshot.value?.me.id) clearUnreadByKey(data.key);
      for (const handler of readHandlers) handler(data);
    } catch {
      /* ignore */
    }
  }

  function connect(): void {
    if (source || !activeUserId || typeof EventSource === 'undefined') return;
    source = new EventSource('/api/social/events');
    source.addEventListener('open', () => {
      connected.value = true;
      reconnectSeq.value += 1;
      scheduleRefresh(0);
      void loadInvites();
    });
    source.addEventListener('error', () => {
      connected.value = false;
    });
    source.addEventListener('update', () => {
      version.value += 1;
      scheduleRefresh(120);
    });
    source.addEventListener('typing', onTypingEvent as EventListener);
    source.addEventListener('presence', onPresenceEvent as EventListener);
    source.addEventListener('message', onMessageEvent as EventListener);
    source.addEventListener('read', onReadEvent as EventListener);
    source.addEventListener('game-invite', (raw: Event) => {
      // 奶家争霸房间邀请：写入通知列表，并转交给游戏页（首页会显示「加入房间」并弹提示）
      try {
        const detail = JSON.parse((raw as MessageEvent).data) as { invite?: GameRoomInviteItem };
        if (detail?.invite) upsertGameInvite(detail.invite);
        window.dispatchEvent(new CustomEvent('nj-game-invite', { detail }));
      } catch {
        /* ignore malformed payload */
      }
    });
    source.addEventListener('song-invite', (raw: Event) => {
      // 奶歌房间邀请：即使用户不在奶歌页，导航栏「通知」也能实时收到
      try {
        const detail = JSON.parse((raw as MessageEvent).data) as { invite?: SongRoomInviteItem };
        if (detail?.invite) upsertSongInvite(detail.invite);
        window.dispatchEvent(new CustomEvent('nj-song-invite', { detail }));
      } catch {
        /* ignore malformed payload */
      }
    });
  }

  async function init(userId: string): Promise<void> {
    if (activeUserId === userId && source) {
      // 已连接：仅在快照过旧或尚未就绪时补拉，切页不再重复请求
      if (!ready.value || Date.now() - lastSnapshotAt > 8000) scheduleRefresh(0);
      return;
    }
    stop(false);
    activeUserId = userId;
    ready.value = false;
    snapshot.value = null;
    error.value = '';
    typing.value = {};
    onlineIds.value = new Set();
    viewingKey.value = '';
    gameInvites.value = [];
    songInvites.value = [];
    hydrateCache(userId);
    connect();
    // 邀请列表由会客厅 SSE 的 open 事件统一拉取（连接建立即触发，断线重连也会刷新），这里不再重复请求
    if (!ready.value) await loadSnapshot();
    else void loadSnapshot();
  }

  function stop(resetUser = true): void {
    if (refreshTimer !== null) {
      window.clearTimeout(refreshTimer);
      refreshTimer = null;
    }
    for (const timer of typingTimers.values()) window.clearTimeout(timer);
    typingTimers.clear();
    flushAllReads();
    for (const timer of readTimers.values()) window.clearTimeout(timer);
    readTimers.clear();
    pendingReads.clear();
    if (source) {
      source.close();
      source = null;
    }
    connected.value = false;
    typing.value = {};
    if (resetUser) {
      if (activeUserId) {
        try {
          window.sessionStorage.removeItem(CACHE_PREFIX + activeUserId);
        } catch {
          /* ignore */
        }
      }
      activeUserId = '';
      snapshot.value = null;
      ready.value = false;
      loading.value = false;
      error.value = '';
      viewingKey.value = '';
      onlineIds.value = new Set();
      gameInvites.value = [];
      songInvites.value = [];
      lastSnapshotAt = 0;
    }
  }

  function setViewing(key: string): void {
    viewingKey.value = key;
  }

  function onMessage(handler: MessageHandler): () => void {
    messageHandlers.add(handler);
    return () => messageHandlers.delete(handler);
  }

  function onRead(handler: ReadHandler): () => void {
    readHandlers.add(handler);
    return () => readHandlers.delete(handler);
  }

  return {
    snapshot, loading, ready, error, connected, typing, version, reconnectSeq,
    onlineIds, viewingKey,
    me, friends, groups, totalUnread, pendingCount, badgeCount, inviteCount,
    gameInvites, songInvites,
    init, stop, refresh: loadSnapshot, loadInvites,
    dismissGameInvite, dismissSongInvite, removeGameInviteByCode, removeSongInviteByCode,
    isOnline, setViewing, noteMessage, markRead, flushReads: flushAllReads, clearUnreadByKey, onMessage, onRead,
  };
});
