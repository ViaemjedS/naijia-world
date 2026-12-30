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
  text: string;
  ts: number;
  from: string;
  name?: string;
}

export interface Friend extends ChatProfile {
  lastMessage: LastMessage | null;
  unread: number;
}

export interface GroupMember extends ChatProfile {
  role: 'owner' | 'admin' | 'member';
  muted: boolean;
  joinedAt: number;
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

export const useChatStore = defineStore('chat', () => {
  const snapshot = ref<SocialSnapshot | null>(null);
  const loading = ref(false);
  const ready = ref(false);
  const error = ref('');
  const connected = ref(false);
  const typing = ref<Record<string, TypingUser[]>>({});
  /** 每次收到 SSE update 自增，供聊天窗口静默刷新消息/已读状态 */
  const version = ref(0);

  let activeUserId = '';
  let source: EventSource | null = null;
  let refreshTimer: number | null = null;
  let refreshInflight: Promise<void> | null = null;
  const typingTimers = new Map<string, number>();

  const me = computed(() => snapshot.value?.me ?? null);
  const friends = computed(() => snapshot.value?.friends ?? []);
  const groups = computed(() => snapshot.value?.groups ?? []);
  const totalUnread = computed(() =>
    friends.value.reduce((sum, f) => sum + (f.unread || 0), 0) + groups.value.reduce((sum, g) => sum + (g.unread || 0), 0));
  const pendingCount = computed(() =>
    (snapshot.value?.friendRequests.incoming.length || 0) + (snapshot.value?.groupInvites.length || 0));
  const badgeCount = computed(() => totalUnread.value + pendingCount.value);

  async function loadSnapshot(): Promise<void> {
    if (!activeUserId) return;
    if (refreshInflight) return refreshInflight;
    loading.value = !ready.value;
    refreshInflight = (async () => {
      try {
        const data = await api<SocialSnapshot>('/api/social/snapshot');
        if (!activeUserId) return;
        snapshot.value = data;
        error.value = '';
        ready.value = true;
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

  function connect(): void {
    if (source || !activeUserId || typeof EventSource === 'undefined') return;
    source = new EventSource('/api/social/events');
    source.addEventListener('open', () => {
      connected.value = true;
      scheduleRefresh(0);
    });
    source.addEventListener('error', () => {
      connected.value = false;
    });
    source.addEventListener('update', () => {
      version.value += 1;
      scheduleRefresh(90);
    });
    source.addEventListener('typing', onTypingEvent as EventListener);
  }

  async function init(userId: string): Promise<void> {
    if (activeUserId === userId && source) {
      scheduleRefresh(0);
      return;
    }
    stop(false);
    activeUserId = userId;
    ready.value = false;
    snapshot.value = null;
    error.value = '';
    typing.value = {};
    connect();
    await loadSnapshot();
  }

  function stop(resetUser = true): void {
    if (refreshTimer !== null) {
      window.clearTimeout(refreshTimer);
      refreshTimer = null;
    }
    for (const timer of typingTimers.values()) window.clearTimeout(timer);
    typingTimers.clear();
    if (source) {
      source.close();
      source = null;
    }
    connected.value = false;
    typing.value = {};
    if (resetUser) {
      activeUserId = '';
      snapshot.value = null;
      ready.value = false;
      loading.value = false;
      error.value = '';
    }
  }

  return {
    snapshot, loading, ready, error, connected, typing, version,
    me, friends, groups, totalUnread, pendingCount, badgeCount,
    init, stop, refresh: loadSnapshot,
  };
});
