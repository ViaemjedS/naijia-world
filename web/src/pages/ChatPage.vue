<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppAvatar from '../components/AppAvatar.vue';
import AppIcon from '../components/AppIcon.vue';
import TabBar from '../components/TabBar.vue';
import { api, ApiError } from '../api/http';
import { displayName } from '../lib/display';
import { fileToAvatarDataUrl } from '../lib/avatar';
import { useToast } from '../composables/useToast';
import { useAuthStore } from '../stores/auth';
import { useChatStore } from '../stores/chat';
import type { ChatMessage, ChatProfile, GroupMember, TypingUser } from '../stores/chat';
import '../styles/app.css';

defineOptions({ name: 'ChatPage' });

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const chatStore = useChatStore();
const { toast, notify } = useToast();

type ActiveConv = { type: 'direct'; id: string } | { type: 'group'; id: string };
type ModalName = '' | 'actions' | 'addFriend' | 'createGroup' | 'joinGroup' | 'groupInfo' | 'contact' | 'member';

const active = ref<ActiveConv | null>(null);
const filter = ref<'all' | 'direct' | 'group'>('all');
const modal = ref<ModalName>('');

const snap = computed(() => chatStore.snapshot);
const me = computed(() => chatStore.me);
const meId = computed(() => me.value?.id || '');

const activeFriend = computed(() => (active.value?.type === 'direct'
  ? chatStore.friends.find((f) => f.id === active.value!.id) || null
  : null));
const activeGroup = computed(() => (active.value?.type === 'group'
  ? chatStore.groups.find((g) => g.id === active.value!.id) || null
  : null));

// ---------- 会话路由同步 ----------
function convKey(conv: ActiveConv | null): string {
  return conv ? `${conv.type}:${conv.id}` : '';
}

function readQueryConv(): ActiveConv | null {
  const withId = typeof route.query.with === 'string' ? route.query.with : '';
  const groupId = typeof route.query.group === 'string' ? route.query.group : '';
  if (groupId) return { type: 'group', id: groupId };
  if (withId) return { type: 'direct', id: withId };
  return null;
}

const activeKey = computed(() => convKey(active.value));

function directKeyOf(a: string, b: string): string {
  return 'd:' + (a < b ? `${a}:${b}` : `${b}:${a}`);
}

/** 服务端会话 key：私聊 d:<小id>:<大id>，群聊 g:<群id>（与 SSE / 已读游标一致） */
const convServerKey = computed(() => {
  const conv = active.value;
  if (!conv || !meId.value) return '';
  return conv.type === 'direct' ? directKeyOf(meId.value, conv.id) : `g:${conv.id}`;
});

function setActive(conv: ActiveConv | null): void {
  active.value = conv;
  const query: Record<string, string> = {};
  if (conv?.type === 'direct') query.with = conv.id;
  if (conv?.type === 'group') query.group = conv.id;
  if (route.query.with !== query.with || route.query.group !== query.group) {
    void router.replace({ path: '/chat', query });
  }
}

active.value = readQueryConv();
watch(() => [route.query.with, route.query.group], () => {
  const next = readQueryConv();
  if (convKey(next) !== convKey(active.value)) active.value = next;
});

function openConversation(conv: { type: 'direct' | 'group'; id: string }): void {
  setActive({ type: conv.type, id: conv.id });
}

// ---------- 会话列表 ----------
interface ConvItem {
  key: string;
  type: 'direct' | 'group';
  id: string;
  name: string;
  avatar: string;
  preview: string;
  ts: number;
  unread: number;
}

const conversations = computed<ConvItem[]>(() => {
  const data = snap.value;
  if (!data) return [];
  const list: ConvItem[] = [];
  if (filter.value !== 'group') {
    for (const friend of data.friends) {
      const mine = friend.lastMessage?.from === data.me.id;
      list.push({
        key: `d:${friend.id}`,
        type: 'direct',
        id: friend.id,
        name: displayName(friend),
        avatar: friend.avatar,
        preview: friend.lastMessage
          ? `${mine ? '我：' : ''}${friend.lastMessage.text}`
          : (friend.signature || '还没有消息，打个招呼吧'),
        ts: friend.lastMessage?.ts || 0,
        unread: friend.unread,
      });
    }
  }
  if (filter.value !== 'direct') {
    for (const group of data.groups) {
      list.push({
        key: `g:${group.id}`,
        type: 'group',
        id: group.id,
        name: group.name,
        avatar: group.avatar,
        preview: group.lastMessage
          ? `${group.lastMessage.name}：${group.lastMessage.text}`
          : '群聊已就绪，来说第一句话吧',
        ts: group.lastMessage?.ts || group.createdAt,
        unread: group.unread,
      });
    }
  }
  return list.sort((a, b) => b.ts - a.ts || a.name.localeCompare(b.name, 'zh'));
});

const incomingRequests = computed(() => chatStore.snapshot?.friendRequests.incoming || []);
const groupInvites = computed(() => chatStore.snapshot?.groupInvites || []);

async function respondFriend(id: string, accept: boolean): Promise<void> {
  try {
    await api('/api/social/friends/respond', { method: 'POST', body: { id, accept } });
    await chatStore.refresh();
    notify(accept ? '已同意好友请求' : '已拒绝好友请求');
  } catch (error) {
    notify(error instanceof Error ? error.message : '操作失败');
  }
}

async function respondGroupInvite(id: string, accept: boolean): Promise<void> {
  try {
    const res = await api<{ id?: string }>('/api/social/groups/invite-respond', { method: 'POST', body: { id, accept } });
    await chatStore.refresh();
    notify(accept ? '已加入群聊' : '已拒绝群邀请');
    if (accept && res.id) setActive({ type: 'group', id: res.id });
  } catch (error) {
    notify(error instanceof Error ? error.message : '操作失败');
  }
}

// ---------- 消息窗口 ----------
interface UiMessage extends ChatMessage {
  pending?: boolean;
  failed?: boolean;
  localId?: string;
}

interface CachedThread {
  messages: UiMessage[];
  partner: ChatProfile | null;
  group: { id: string; name: string; avatar: string } | null;
}

const messages = ref<UiMessage[]>([]);
const messagesLoading = ref(false);
const messagesError = ref('');
const partner = ref<ChatProfile | null>(null);
const groupMeta = ref<{ id: string; name: string; avatar: string } | null>(null);
const msgListEl = ref<HTMLElement | null>(null);
const draft = ref('');
const textareaEl = ref<HTMLTextAreaElement | null>(null);
let lastTypingKey = '';
let lastTypingAt = 0;
// 每个会话最近一次消息缓存：切换会话时先显示缓存再静默刷新，避免空白等待
const threadCache = new Map<string, CachedThread>();
let tempSeq = 0;

function makeTempId(): string {
  tempSeq += 1;
  return `local-${Date.now()}-${tempSeq}`;
}

const headerName = computed(() => {
  if (active.value?.type === 'direct') return displayName(activeFriend.value || partner.value, '私聊');
  return activeGroup.value?.name || groupMeta.value?.name || '群聊';
});

const headerAvatar = computed(() => {
  if (active.value?.type === 'direct') return activeFriend.value?.avatar || partner.value?.avatar || '';
  return activeGroup.value?.avatar || groupMeta.value?.avatar || '';
});

const activeFriendId = computed(() => {
  if (active.value?.type !== 'direct') return '';
  return activeFriend.value?.id || partner.value?.id || active.value.id;
});

const isDirectOnline = computed(() => active.value?.type === 'direct' && chatStore.isOnline(activeFriendId.value));

const headerSub = computed(() => {
  if (active.value?.type === 'direct') {
    const sig = activeFriend.value?.signature || partner.value?.signature || '';
    if (isDirectOnline.value) return sig ? `在线 · ${sig}` : '在线';
    return sig ? `离线 · ${sig}` : '离线';
  }
  const g = activeGroup.value;
  if (!g) return groupMeta.value ? '群聊' : '';
  const roleText = g.role === 'owner' ? ' · 群主' : g.role === 'admin' ? ' · 管理员' : '';
  const onlineCount = g.members.filter((m) => chatStore.isOnline(m.id)).length;
  return `${g.members.length} 人 · ${onlineCount} 人在线${roleText}`;
});

const muted = computed(() => {
  if (active.value?.type !== 'group') return false;
  const g = activeGroup.value;
  if (!g) return false;
  return Boolean(g.members.find((m) => m.id === meId.value)?.muted);
});

function scrollToBottom(): void {
  const el = msgListEl.value;
  if (!el) return;
  el.scrollTop = el.scrollHeight;
}

async function scrollBottomSoon(): Promise<void> {
  await nextTick();
  scrollToBottom();
}

function isNearBottom(): boolean {
  const el = msgListEl.value;
  if (!el) return true;
  return el.scrollHeight - el.scrollTop - el.clientHeight < 140;
}

function normalizeReal(real: ChatMessage): UiMessage {
  const mine = real.from === meId.value;
  return {
    ...real,
    read: active.value?.type === 'group' ? false : (mine ? Boolean(real.read) : true),
  };
}

let loadSeq = 0;

async function loadMessages(options: { silent?: boolean; forceScroll?: boolean } = {}): Promise<void> {
  const conv = active.value;
  if (!conv || !meId.value) {
    messages.value = [];
    messagesLoading.value = false;
    return;
  }
  const convId = convKey(conv);
  const seq = ++loadSeq;
  if (!options.silent) {
    messagesLoading.value = true;
    messagesError.value = '';
  }
  try {
    const query = conv.type === 'direct' ? `?with=${encodeURIComponent(conv.id)}` : `?group=${encodeURIComponent(conv.id)}`;
    const data = await api<{
      key: string;
      messages: ChatMessage[];
      partner: ChatProfile | null;
      group: { id: string; name: string; avatar: string } | null;
    }>(`/api/social/messages${query}`);
    if (seq !== loadSeq) return;
    const el = msgListEl.value;
    const nearBottom = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 140;
    const prevLastId = messages.value.length ? messages.value[messages.value.length - 1].id : '';
    const nextLastId = data.messages.length ? data.messages[data.messages.length - 1].id : '';
    let next: UiMessage[] = data.messages.map((m) => normalizeReal(m));
    if (options.silent) {
      // 保留尚未被服务端确认的本地乐观消息（发送中 / 失败待重发）
      const pendingLocal = messages.value.filter((m) => (m.pending || m.failed) && m.localId);
      if (pendingLocal.length) {
        const known = new Set(next.map((m) => m.id));
        next = [...next, ...pendingLocal.filter((m) => !known.has(m.localId!))];
      }
    }
    messages.value = next;
    partner.value = data.partner;
    groupMeta.value = data.group;
    messagesError.value = '';
    threadCache.set(convId, { messages: next.map((m) => ({ ...m })), partner: data.partner, group: data.group });
    // 拉取消息时服务端已推进已读游标，这里只需同步清掉本地未读角标
    if (data.messages.length || convServerKey.value) chatStore.clearUnreadByKey(convServerKey.value);
    if (options.forceScroll || nearBottom || prevLastId !== nextLastId) {
      await nextTick();
      scrollToBottom();
    }
  } catch (error) {
    if (seq !== loadSeq) return;
    if (error instanceof ApiError && error.status === 401) {
      void redirectToLogin();
      return;
    }
    if (!options.silent) {
      messagesError.value = error instanceof Error ? error.message : '加载消息失败';
    }
  } finally {
    if (seq === loadSeq) messagesLoading.value = false;
  }
}

async function redirectToLogin(): Promise<void> {
  await auth.fetchMe(true).catch(() => undefined);
  await router.replace({ path: '/login', query: { next: route.fullPath } });
}

function resetForConversation(key: string): void {
  // 切换到别的会话 / 返回列表前，把刚读过的会话已读游标立刻补发
  chatStore.flushReads();
  const cached = key ? threadCache.get(key) : null;
  messages.value = cached ? cached.messages.map((m) => ({ ...m })) : [];
  partner.value = cached?.partner ?? null;
  groupMeta.value = cached?.group ?? null;
  messagesError.value = '';
  messagesLoading.value = false;
  draft.value = '';
  lastTypingKey = '';
  lastTypingAt = 0;
  chatStore.setViewing(key ? convServerKey.value : '');
  if (key && meId.value) {
    if (cached) {
      // 先展示缓存，后台静默刷新并校正滚动位置
      void loadMessages({ silent: true, forceScroll: true });
    } else {
      messagesLoading.value = true;
      void loadMessages({ forceScroll: true });
    }
  }
}

watch(activeKey, (key, prev) => {
  if (key === prev) return;
  resetForConversation(key);
}, { immediate: true });

watch(meId, (id, prev) => {
  if (id && !prev && active.value) {
    chatStore.setViewing(convServerKey.value);
    if (!messages.value.length) messagesLoading.value = true;
    void loadMessages({ forceScroll: true, silent: messages.value.length > 0 });
  }
});

// ---------- 实时事件：新消息 / 已读 / 重连 ----------
function markOwnRead(lastRead: number): void {
  if (!(lastRead > 0)) return;
  let changed = false;
  const next = messages.value.map((m) => {
    if (m.from === meId.value && !m.pending && !m.failed && !m.read && m.ts <= lastRead) {
      changed = true;
      return { ...m, read: true };
    }
    return m;
  });
  if (changed) messages.value = next;
}

function mergeIncoming(msg: ChatMessage): void {
  const list = messages.value;
  if (list.some((m) => m.id === msg.id)) return;
  const nearBottom = isNearBottom();
  if (msg.from === meId.value) {
    // 自己的消息经 SSE 回声：优先替换同文本的待确认乐观消息，避免重复气泡
    const idx = list.findIndex((m) => m.pending && m.localId && m.text === msg.text);
    if (idx >= 0) {
      const next = [...list];
      next[idx] = normalizeReal(msg);
      messages.value = next;
      if (nearBottom) void scrollBottomSoon();
      return;
    }
  }
  const next = [...list, normalizeReal(msg)];
  messages.value = next;
  if (nearBottom) void scrollBottomSoon();
  if (msg.from !== meId.value && active.value) {
    chatStore.markRead({ type: active.value.type, id: active.value.id }, msg.ts);
  }
}

const offMessage = chatStore.onMessage((key, msg) => {
  if (!active.value || key !== convServerKey.value) return;
  mergeIncoming(msg);
});

const offRead = chatStore.onRead((payload) => {
  if (!active.value || payload.key !== convServerKey.value) return;
  if (payload.readerId === meId.value) return;
  markOwnRead(payload.lastRead);
});

let seenReconnect = chatStore.reconnectSeq;
watch(() => chatStore.reconnectSeq, (seq) => {
  if (seq === seenReconnect) return;
  seenReconnect = seq;
  // 断线重连后静默补齐消息（首次连接已有 loadMessages 负责）
  if (seq > 1 && active.value) void loadMessages({ silent: true });
});

// ---------- 正在输入 ----------
const viewportWidth = ref(typeof window !== 'undefined' ? window.innerWidth : 1024);
const typingUsers = computed<TypingUser[]>(() => {
  const key = convServerKey.value;
  if (!key) return [];
  return (chatStore.typing[key] || []).filter((u) => u.id !== meId.value);
});

let measureCtx: CanvasRenderingContext2D | null = null;
function measureText(text: string): number {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * 13;
  measureCtx.font = '500 13px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
  return measureCtx.measureText(text).width;
}

function buildGroupTyping(names: string[], maxWidth: number): string {
  const full = `${names.join('，')}正在输入...`;
  if (names.length <= 1 || measureText(full) <= maxWidth) return full;
  for (let count = names.length - 1; count >= 1; count -= 1) {
    const candidate = `${names.slice(0, count).join('，')}等正在输入...`;
    if (measureText(candidate) <= maxWidth || count === 1) return candidate;
  }
  return `${names[0]}等正在输入...`;
}

const typingText = computed(() => {
  const conv = active.value;
  if (!conv) return '';
  const users = typingUsers.value;
  if (!users.length) return '';
  if (conv.type === 'direct') return '对方正在输入...';
  const names = [...new Set(users.map((u) => u.name).filter(Boolean))];
  if (!names.length) return '';
  const maxWidth = viewportWidth.value >= 900 ? 360 : Math.max(150, Math.min(260, viewportWidth.value - 140));
  return buildGroupTyping(names, maxWidth);
});

function notifyTyping(): void {
  const conv = active.value;
  if (!conv || !draft.value.trim()) return;
  const now = Date.now();
  const key = `${conv.type}:${conv.id}`;
  if (key === lastTypingKey && now - lastTypingAt < 2200) return;
  lastTypingKey = key;
  lastTypingAt = now;
  void api('/api/social/typing', {
    method: 'POST',
    body: conv.type === 'direct' ? { with: conv.id } : { groupId: conv.id },
  }).catch(() => undefined);
}

function autoGrow(): void {
  const el = textareaEl.value;
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(96, Math.max(40, el.scrollHeight))}px`;
}

function onInput(): void {
  autoGrow();
  notifyTyping();
}

function serverKeyOf(conv: ActiveConv): string {
  if (conv.type === 'direct') return meId.value ? directKeyOf(meId.value, conv.id) : '';
  return `g:${conv.id}`;
}

function patchTemp(tempId: string, patch: Partial<UiMessage>, convId?: string): void {
  const next = messages.value.map((m) => (m.localId === tempId ? { ...m, ...patch } : m));
  messages.value = next;
  const targetId = convId || (active.value ? convKey(active.value) : '');
  const cached = targetId ? threadCache.get(targetId) : null;
  if (cached) cached.messages = next.map((m) => ({ ...m }));
}

/** 服务端确认消息到达：用真实消息就地替换乐观气泡（保留点击顺序），并去重 */
function reconcileMessage(tempId: string, real: ChatMessage, convId: string, conv?: ActiveConv): void {
  const sameConv = active.value ? convKey(active.value) === convId : false;
  const normalized: UiMessage = sameConv && conv
    ? { ...real, read: conv.type === 'group' ? false : (real.from === meId.value ? Boolean(real.read) : true) }
    : { ...real, read: false };
  const list = messages.value;
  const tempIndex = list.findIndex((m) => m.localId === tempId || m.id === tempId);
  const realIndex = list.findIndex((m) => m.id === real.id);
  let next: UiMessage[];
  if (tempIndex >= 0) {
    next = [...list];
    next[tempIndex] = normalized;
    if (realIndex >= 0 && realIndex !== tempIndex) next.splice(realIndex, 1);
  } else if (realIndex < 0 && sameConv) {
    next = [...list, normalized];
  } else {
    if (sameConv) messages.value = list.filter((m) => m.localId !== tempId);
    return;
  }
  messages.value = next;
  const cached = threadCache.get(convId);
  if (cached) cached.messages = next.map((m) => ({ ...m }));
}

function dispatchSend(conv: ActiveConv, text: string, tempId: string): void {
  const convId = convKey(conv);
  void api<{ message?: ChatMessage }>('/api/social/message', {
    method: 'POST',
    body: conv.type === 'direct' ? { to: conv.id, text } : { groupId: conv.id, text },
  }).then((res) => {
    if (!res?.message) return;
    reconcileMessage(tempId, res.message, convId, conv);
    chatStore.noteMessage(serverKeyOf(conv), res.message);
    if (!chatStore.connected) void chatStore.refresh();
  }).catch((error: unknown) => {
    patchTemp(tempId, { pending: false, failed: true }, convId);
    if (error instanceof ApiError && error.status === 401) {
      void redirectToLogin();
      return;
    }
    notify(error instanceof Error ? error.message : '发送失败，点击消息可重发');
  });
}

/** 乐观发送：消息立刻上屏、输入框立刻清空，不被网络请求阻塞，可连续发送多条 */
function sendMessage(): void {
  const conv = active.value;
  if (!conv) return;
  if (conv.type === 'group' && muted.value) {
    notify('你已被禁言，暂时无法在群里发言');
    return;
  }
  const text = draft.value.trim();
  if (!text) return;
  const me = chatStore.me;
  const tempId = makeTempId();
  draft.value = '';
  lastTypingKey = '';
  lastTypingAt = 0;
  const convId = convKey(conv);
  const temp: UiMessage = {
    id: tempId,
    localId: tempId,
    from: me?.id || meId.value,
    text,
    ts: Date.now(),
    name: me ? displayName(me) : '',
    avatar: me?.avatar || '',
    read: false,
    pending: true,
  };
  messages.value = [...messages.value, temp];
  const cached = threadCache.get(convId);
  if (cached) cached.messages = messages.value.map((m) => ({ ...m }));
  void scrollBottomSoon();
  textareaEl.value?.focus();
  void nextTick(() => autoGrow());
  dispatchSend(conv, text, tempId);
}

function retrySend(msg: UiMessage): void {
  const conv = active.value;
  if (!conv || !msg.localId || msg.pending) return;
  patchTemp(msg.localId, { pending: true, failed: false });
  dispatchSend(conv, msg.text, msg.localId);
}

function onComposerKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    sendMessage();
  }
}

// ---------- 时间格式 ----------
function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function formatFullTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (sameDay(d, now)) return hm;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, yesterday)) return `昨天 ${hm}`;
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
}

function showTime(index: number): boolean {
  if (index === 0) return true;
  const current = messages.value[index];
  const previous = messages.value[index - 1];
  return !previous || current.ts - previous.ts > 5 * 60 * 1000;
}

function listTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  if (sameDay(d, now)) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, yesterday)) return '昨天';
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}/${d.getDate()}`;
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

// ---------- 弹窗表单状态 ----------
const friendCode = ref('');
const friendNote = ref('');
const friendError = ref('');
const friendBusy = ref(false);

const PRESET_KEYS = ['dragon', 'bull', 'rat', 'pear', 'castle', 'crown', 'dove', 'scroll-quill', 'shield', 'crossed-swords', 'treasure-map', 'temple-gate'];
const newGroupName = ref('');
const newGroupIntro = ref('');
const newGroupAvatar = ref('castle');
const newGroupAvatarData = ref('');
const groupError = ref('');
const groupBusy = ref(false);

const joinCode = ref('');
const joinError = ref('');
const joinBusy = ref(false);

const editName = ref('');
const editIntro = ref('');
const invitedIds = ref<string[]>([]);

function openAddFriend(): void {
  friendCode.value = '';
  friendNote.value = '';
  friendError.value = '';
  friendBusy.value = false;
  modal.value = 'addFriend';
}

function openCreateGroup(): void {
  newGroupName.value = '';
  newGroupIntro.value = '';
  newGroupAvatar.value = 'castle';
  newGroupAvatarData.value = '';
  groupError.value = '';
  groupBusy.value = false;
  modal.value = 'createGroup';
}

function openJoinGroup(): void {
  joinCode.value = '';
  joinError.value = '';
  joinBusy.value = false;
  modal.value = 'joinGroup';
}

function openGroupInfo(): void {
  invitedIds.value = [];
  editName.value = activeGroup.value?.name || '';
  editIntro.value = activeGroup.value?.intro || '';
  modal.value = 'groupInfo';
}

function openHeadInfo(): void {
  if (active.value?.type === 'group') openGroupInfo();
  else modal.value = 'contact';
}

// ---------- 群聊个人资料卡：点群聊头像查看签名并加好友 ----------
type ProfileRelation = 'self' | 'friend' | 'outgoing' | 'incoming' | 'none' | '';
const profileTarget = ref<ChatProfile | null>(null);
const profileRelation = ref<ProfileRelation>('');
const profileOnline = ref(false);
const profileBusy = ref(false);
const profileError = ref('');

function findProfileInSnap(userId: string): ChatProfile | null {
  const data = snap.value;
  if (!data) return null;
  for (const friend of data.friends) if (friend.id === userId) return friend;
  for (const group of data.groups) {
    const member = group.members.find((m) => m.id === userId);
    if (member) return member;
  }
  return null;
}

async function openMemberProfile(userId: string): Promise<void> {
  if (!userId) return;
  const known = findProfileInSnap(userId);
  profileTarget.value = known
    ? { id: known.id, username: known.username || '', nickname: known.nickname || '', avatar: known.avatar || '', signature: known.signature || '' }
    : { id: userId, username: '', nickname: '', avatar: '', signature: '' };
  profileOnline.value = chatStore.isOnline(userId);
  profileRelation.value = userId === meId.value ? 'self' : '';
  profileBusy.value = false;
  profileError.value = '';
  modal.value = 'member';
  try {
    const data = await api<ChatProfile & { online: boolean; relation: ProfileRelation }>(`/api/social/users/${encodeURIComponent(userId)}`);
    if (modal.value !== 'member' || profileTarget.value?.id !== userId) return;
    profileTarget.value = { id: data.id, username: data.username || '', nickname: data.nickname || '', avatar: data.avatar || '', signature: data.signature || '' };
    profileRelation.value = data.relation || 'none';
    profileOnline.value = Boolean(data.online);
  } catch (error) {
    if (modal.value !== 'member' || profileTarget.value?.id !== userId) return;
    profileError.value = error instanceof Error ? error.message : '读取资料失败';
  }
}

async function addProfileFriend(): Promise<void> {
  const target = profileTarget.value;
  if (!target || profileBusy.value) return;
  profileBusy.value = true;
  profileError.value = '';
  try {
    const res = await api<{ autoAccepted?: boolean }>('/api/social/friends/request', { method: 'POST', body: { userId: target.id } });
    profileRelation.value = res.autoAccepted ? 'friend' : 'outgoing';
    await chatStore.refresh();
    notify(res.autoAccepted ? '对方也向你发出了请求，已自动成为好友' : '好友请求已发送');
  } catch (error) {
    profileError.value = error instanceof Error ? error.message : '发送失败';
  } finally {
    profileBusy.value = false;
  }
}

async function acceptProfileFriend(): Promise<void> {
  const target = profileTarget.value;
  if (!target || profileBusy.value) return;
  const req = (snap.value?.friendRequests.incoming || []).find((item) => item.from.id === target.id);
  if (!req) {
    profileError.value = '这条好友请求已经失效了。';
    return;
  }
  profileBusy.value = true;
  profileError.value = '';
  try {
    await api('/api/social/friends/respond', { method: 'POST', body: { id: req.id, accept: true } });
    profileRelation.value = 'friend';
    await chatStore.refresh();
    notify('已同意好友请求');
  } catch (error) {
    profileError.value = error instanceof Error ? error.message : '操作失败';
  } finally {
    profileBusy.value = false;
  }
}

function messageProfile(): void {
  const target = profileTarget.value;
  if (!target) return;
  if (!chatStore.friends.some((f) => f.id === target.id)) {
    notify('对方当前不在好友列表中');
    return;
  }
  modal.value = '';
  setActive({ type: 'direct', id: target.id });
  void router.replace({ path: '/chat', query: { with: target.id } });
}

function choosePreset(key: string): void {
  newGroupAvatar.value = key;
  newGroupAvatarData.value = '';
}

function closeModal(): void {
  modal.value = '';
}

async function submitFriend(): Promise<void> {
  const code = friendCode.value.trim();
  if (!code) {
    friendError.value = '请输入对方的 ID 码。';
    return;
  }
  if (friendBusy.value) return;
  friendBusy.value = true;
  friendError.value = '';
  try {
    const res = await api<{ autoAccepted?: boolean }>('/api/social/friends/request', {
      method: 'POST',
      body: { code, note: friendNote.value.trim() },
    });
    await chatStore.refresh();
    closeModal();
    notify(res.autoAccepted ? '对方也向你发出了请求，已自动成为好友' : '好友请求已发送');
  } catch (error) {
    friendError.value = error instanceof Error ? error.message : '发送失败';
  } finally {
    friendBusy.value = false;
  }
}

const groupAvatarPreview = computed(() => newGroupAvatarData.value || `preset:${newGroupAvatar.value}`);

async function onGroupAvatarChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    newGroupAvatarData.value = await fileToAvatarDataUrl(file, 256);
    groupError.value = '';
  } catch (error) {
    groupError.value = error instanceof Error ? error.message : '图片处理失败';
  }
}

async function submitCreateGroup(): Promise<void> {
  const name = newGroupName.value.trim();
  if (!name) {
    groupError.value = '请填写群聊名称（1–20 字）。';
    return;
  }
  if (groupBusy.value) return;
  groupBusy.value = true;
  groupError.value = '';
  try {
    const body: Record<string, unknown> = { name, intro: newGroupIntro.value.trim() };
    if (newGroupAvatarData.value) body.avatarData = newGroupAvatarData.value;
    else body.avatar = `preset:${newGroupAvatar.value}`;
    const res = await api<{ id: string; code: string }>('/api/social/groups/create', { method: 'POST', body });
    await chatStore.refresh();
    modal.value = '';
    setActive({ type: 'group', id: res.id });
    notify(`群聊「${name}」已创建`);
  } catch (error) {
    groupError.value = error instanceof Error ? error.message : '创建失败';
  } finally {
    groupBusy.value = false;
  }
}

async function submitJoinGroup(): Promise<void> {
  const code = joinCode.value.trim().toUpperCase();
  if (!code) {
    joinError.value = '请输入 6 位群号。';
    return;
  }
  if (joinBusy.value) return;
  joinBusy.value = true;
  joinError.value = '';
  try {
    const res = await api<{ id: string }>('/api/social/groups/join', { method: 'POST', body: { code } });
    await chatStore.refresh();
    modal.value = '';
    setActive({ type: 'group', id: res.id });
    notify('已加入群聊');
  } catch (error) {
    joinError.value = error instanceof Error ? error.message : '加入失败';
  } finally {
    joinBusy.value = false;
  }
}

// ---------- 群资料与成员管理 ----------
const infoGroup = computed(() => activeGroup.value);
const myGroupRole = computed(() => infoGroup.value?.role || 'member');
const canManageGroup = computed(() => myGroupRole.value === 'owner' || myGroupRole.value === 'admin');

const sortedMembers = computed<GroupMember[]>(() => {
  const g = infoGroup.value;
  if (!g) return [];
  const rank = { owner: 0, admin: 1, member: 2 } as const;
  return [...g.members].sort((a, b) => rank[a.role] - rank[b.role] || a.joinedAt - b.joinedAt);
});

const invitableFriends = computed(() => {
  const g = infoGroup.value;
  if (!g) return [];
  return chatStore.friends.filter((f) => !g.members.some((m) => m.id === f.id));
});

function canManageMember(member: GroupMember): boolean {
  if (member.id === meId.value || member.role === 'owner') return false;
  if (myGroupRole.value === 'owner') return true;
  if (myGroupRole.value === 'admin') return member.role === 'member';
  return false;
}

function currentGroupId(): string {
  return active.value?.type === 'group' ? active.value.id : '';
}

async function groupAction(path: string, body: Record<string, unknown>, successMessage: string, after?: () => void): Promise<void> {
  try {
    await api(path, { method: 'POST', body });
    await chatStore.refresh();
    notify(successMessage);
    after?.();
  } catch (error) {
    notify(error instanceof Error ? error.message : '操作失败');
  }
}

function toggleMute(member: GroupMember): void {
  void groupAction('/api/social/groups/mute', { id: currentGroupId(), userId: member.id, muted: !member.muted }, member.muted ? '已取消禁言' : '已禁言');
}

function toggleAdmin(member: GroupMember): void {
  const makeAdmin = member.role !== 'admin';
  void groupAction('/api/social/groups/admin', { id: currentGroupId(), userId: member.id, admin: makeAdmin }, makeAdmin ? '已设为管理员' : '已撤销管理员');
}

function kickMember(member: GroupMember): void {
  if (!window.confirm(`确定把「${displayName(member)}」移出群聊吗？`)) return;
  void groupAction('/api/social/groups/kick', { id: currentGroupId(), userId: member.id }, '已移出群聊');
}

function leaveCurrentGroup(): void {
  if (!window.confirm('确定退出这个群聊吗？')) return;
  void groupAction('/api/social/groups/leave', { id: currentGroupId() }, '已退出群聊', () => {
    modal.value = '';
    setActive(null);
  });
}

function dissolveCurrentGroup(): void {
  if (!window.confirm('确定解散这个群聊吗？解散后无法恢复。')) return;
  void groupAction('/api/social/groups/dissolve', { id: currentGroupId() }, '群聊已解散', () => {
    modal.value = '';
    setActive(null);
  });
}

function inviteFriend(friend: ChatProfile): void {
  void groupAction('/api/social/groups/invite', { id: currentGroupId(), userId: friend.id }, `已邀请 ${displayName(friend)}`, () => {
    invitedIds.value = [...invitedIds.value, friend.id];
  });
}

async function saveGroupInfo(): Promise<void> {
  const name = editName.value.trim();
  if (!name) {
    notify('群聊名称不能为空');
    return;
  }
  try {
    await api('/api/social/groups/update', {
      method: 'POST',
      body: { id: currentGroupId(), name, intro: editIntro.value.trim() },
    });
    await chatStore.refresh();
    notify('群资料已更新');
  } catch (error) {
    notify(error instanceof Error ? error.message : '保存失败');
  }
}

// ---------- 好友资料与解除好友 ----------
const contactFriend = computed(() => activeFriend.value);

function removeFriend(): void {
  const friend = activeFriend.value;
  if (!friend) return;
  if (!window.confirm(`确定解除与「${displayName(friend)}」的好友关系吗？`)) return;
  void (async () => {
    try {
      await api('/api/social/friends/remove', { method: 'POST', body: { id: friend.id } });
      await chatStore.refresh();
      modal.value = '';
      setActive(null);
      notify('已解除好友关系');
    } catch (error) {
      notify(error instanceof Error ? error.message : '操作失败');
    }
  })();
}

async function copyText(text: string, message: string): Promise<void> {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try { document.execCommand('copy'); } catch { /* ignore */ }
    area.remove();
  }
  notify(message);
}

// ---------- 全局监听 ----------
function onResize(): void {
  viewportWidth.value = window.innerWidth;
}

function onWindowKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && modal.value) modal.value = '';
}

let lastResumeSync = 0;
function onVisibilityChange(): void {
  if (document.visibilityState !== 'visible') return;
  const now = Date.now();
  if (now - lastResumeSync < 4000) return;
  lastResumeSync = now;
  // 手机端切回前台时 SSE 可能被系统挂起：静默补齐消息与状态
  if (active.value) void loadMessages({ silent: true });
  if (!chatStore.connected) void chatStore.refresh();
}

onMounted(() => {
  window.addEventListener('resize', onResize);
  window.addEventListener('keydown', onWindowKeydown);
  document.addEventListener('visibilitychange', onVisibilityChange);
});

onUnmounted(() => {
  window.removeEventListener('resize', onResize);
  window.removeEventListener('keydown', onWindowKeydown);
  document.removeEventListener('visibilitychange', onVisibilityChange);
  offMessage();
  offRead();
  chatStore.flushReads();
  chatStore.setViewing('');
});
</script>

<template>
  <div class="app-page chat-page" :class="{ 'chat-has-active': !!active }">
    <div class="app-main chat-main">
      <div class="chat-layout">
        <aside class="chat-list-pane" :class="{ 'is-hidden-mobile': !!active }" aria-label="会话列表">
          <header class="chat-list-head">
            <h1>聊天</h1>
            <button type="button" class="chat-new-btn" aria-label="发起聊天" @click="modal = 'actions'">
              <AppIcon name="plus" :size="20" />
            </button>
          </header>

          <div class="chat-filter" role="tablist" aria-label="会话筛选">
            <button type="button" role="tab" :aria-selected="filter === 'all'" :class="{ active: filter === 'all' }" @click="filter = 'all'">全部</button>
            <button type="button" role="tab" :aria-selected="filter === 'direct'" :class="{ active: filter === 'direct' }" @click="filter = 'direct'">私聊</button>
            <button type="button" role="tab" :aria-selected="filter === 'group'" :class="{ active: filter === 'group' }" @click="filter = 'group'">群聊</button>
          </div>

          <div class="chat-list-scroll">
            <div v-for="req in incomingRequests" :key="'fr' + req.id" class="chat-notice">
              <AppAvatar :name="displayName(req.from)" :avatar="req.from.avatar" :size="38" :seed="req.from.id" />
              <div class="chat-notice-body">
                <b>{{ displayName(req.from) }}</b>
                <small>请求加你为好友{{ req.note ? '：' + req.note : '' }}</small>
              </div>
              <div class="chat-notice-actions">
                <button type="button" class="nj-btn nj-btn-primary nj-btn-xs" @click="respondFriend(req.id, true)">同意</button>
                <button type="button" class="nj-btn nj-btn-soft nj-btn-xs" @click="respondFriend(req.id, false)">拒绝</button>
              </div>
            </div>

            <div v-for="inv in groupInvites" :key="'gi' + inv.id" class="chat-notice">
              <AppAvatar :name="inv.group.name" :avatar="inv.group.avatar" :size="38" group :seed="inv.group.id" />
              <div class="chat-notice-body">
                <b>{{ displayName(inv.from) }} 邀请你加入「{{ inv.group.name }}」</b>
                <small>{{ inv.group.memberCount }} 人 · 群主 {{ inv.group.ownerName }}</small>
              </div>
              <div class="chat-notice-actions">
                <button type="button" class="nj-btn nj-btn-primary nj-btn-xs" @click="respondGroupInvite(inv.id, true)">加入</button>
                <button type="button" class="nj-btn nj-btn-soft nj-btn-xs" @click="respondGroupInvite(inv.id, false)">拒绝</button>
              </div>
            </div>

            <button
              v-for="conv in conversations"
              :key="conv.key"
              type="button"
              class="chat-conv-item"
              :class="{ active: active && active.type === conv.type && active.id === conv.id }"
              :data-conv="`${conv.type}:${conv.id}`"
              @click="openConversation(conv)"
            >
              <AppAvatar :name="conv.name" :avatar="conv.avatar" :size="46" :group="conv.type === 'group'" :seed="conv.id" :online="conv.type === 'direct' && chatStore.isOnline(conv.id)" />
              <span class="chat-conv-body">
                <b class="chat-conv-name">{{ conv.name }}</b>
                <small class="chat-conv-preview">{{ conv.preview }}</small>
              </span>
              <span class="chat-conv-side">
                <time>{{ conv.ts ? listTime(conv.ts) : '' }}</time>
                <i v-if="conv.unread" class="chat-conv-unread">{{ conv.unread > 99 ? '99+' : conv.unread }}</i>
              </span>
            </button>

            <div v-if="chatStore.loading && !snap" class="chat-list-empty">
              <p>正在加载会话…</p>
            </div>
            <div v-else-if="!conversations.length && !incomingRequests.length && !groupInvites.length" class="chat-list-empty">
              <span class="empty-ic"><AppIcon name="chat" :size="24" /></span>
              <p>{{ filter === 'group' ? '还没有群聊' : filter === 'direct' ? '还没有好友私聊' : '还没有聊天' }}</p>
              <div class="chat-list-empty-actions">
                <button type="button" class="nj-btn nj-btn-primary nj-btn-sm" @click="openAddFriend">加好友</button>
                <button type="button" class="nj-btn nj-btn-soft nj-btn-sm" @click="openCreateGroup">创建群聊</button>
              </div>
            </div>
          </div>
        </aside>

        <section class="chat-conv-pane" :class="{ 'is-hidden-mobile': !active }" aria-label="对话窗口">
          <template v-if="active">
            <header class="chat-conv-head">
              <button type="button" class="chat-back" aria-label="返回会话列表" @click="setActive(null)">
                <AppIcon name="back" :size="22" />
              </button>
              <button type="button" class="chat-head-main" @click="openHeadInfo">
                <AppAvatar :name="headerName" :avatar="headerAvatar" :size="38" :group="active.type === 'group'" :seed="active.id" :online="active.type === 'direct' && isDirectOnline" />
                <span class="chat-head-text">
                  <b>{{ headerName }}</b>
                  <small :class="{ 'is-online': active.type === 'direct' && isDirectOnline }">{{ headerSub }}</small>
                </span>
              </button>
              <button
                type="button"
                class="chat-head-action"
                :aria-label="active.type === 'group' ? '群资料' : '好友资料'"
                @click="openHeadInfo"
              >
                <AppIcon name="more" :size="20" />
              </button>
            </header>

            <div ref="msgListEl" class="chat-msgs" aria-live="polite">
              <div v-if="messagesLoading && !messages.length" class="chat-msgs-state">正在加载消息…</div>
              <div v-else-if="messagesError && !messages.length" class="chat-msgs-state is-error">
                <p>{{ messagesError }}</p>
                <button type="button" class="nj-btn nj-btn-soft nj-btn-sm" @click="setActive(null)">返回会话列表</button>
              </div>
              <div v-else-if="!messages.length" class="chat-msgs-state">
                <span class="empty-ic"><AppIcon name="smile" :size="24" /></span>
                <p>{{ active.type === 'group' ? '群里还没有消息，来说第一句话吧。' : '还没有消息，向对方打个招呼吧。' }}</p>
              </div>
              <template v-for="(msg, index) in messages" :key="msg.id">
                <div v-if="showTime(index)" class="chat-time">{{ formatFullTime(msg.ts) }}</div>
                <div class="chat-row" :class="[msg.from === meId ? 'mine' : 'theirs', { 'is-pending': msg.pending, 'is-failed': msg.failed }]" :data-msg-id="msg.id">
                  <button
                    v-if="msg.from !== meId && active.type === 'group'"
                    type="button"
                    class="chat-avatar-btn"
                    aria-label="查看领主资料"
                    @click="openMemberProfile(msg.from)"
                  >
                    <AppAvatar :name="msg.name" :avatar="msg.avatar" :size="34" :seed="msg.from" />
                  </button>
                  <AppAvatar v-else-if="msg.from !== meId" :name="msg.name" :avatar="msg.avatar" :size="34" :seed="msg.from" />
                  <div class="chat-bubble-col">
                    <span v-if="active.type === 'group' && msg.from !== meId" class="chat-sender">{{ msg.name }}</span>
                    <div class="chat-bubble" :class="{ pending: msg.pending, failed: msg.failed }">{{ msg.text }}</div>
                    <div v-if="msg.from === meId && (active.type === 'direct' || msg.failed)" class="chat-meta">
                      <template v-if="active.type === 'direct'">
                        <button v-if="msg.failed" type="button" class="chat-retry" @click="retrySend(msg)">发送失败 · 点击重发</button>
                        <span v-else class="chat-read" :class="{ read: msg.read, pending: msg.pending }">{{ msg.read ? '已读' : '未读' }}</span>
                      </template>
                      <button v-else type="button" class="chat-retry" @click="retrySend(msg)">发送失败 · 点击重发</button>
                    </div>
                  </div>
                </div>
              </template>
            </div>

            <div class="chat-typing" :class="{ show: !!typingText }" aria-live="polite">
              <span v-if="typingText" class="chat-typing-text">{{ typingText }}</span>
            </div>

            <footer class="chat-composer">
              <textarea
                ref="textareaEl"
                v-model="draft"
                class="chat-input"
                rows="1"
                maxlength="500"
                :disabled="muted"
                :placeholder="muted ? '你已被禁言，暂时无法发言' : (active.type === 'group' ? '发消息到群里…' : '发消息…')"
                @input="onInput"
                @keydown="onComposerKeydown"
              ></textarea>
              <button type="button" class="chat-send" :disabled="!draft.trim() || muted" aria-label="发送" @click="sendMessage">
                <AppIcon name="send" :size="19" />
              </button>
            </footer>
          </template>

          <div v-else class="chat-welcome">
            <span class="chat-welcome-ic"><AppIcon name="chat" :size="28" /></span>
            <h2>选择一个会话开始聊天</h2>
            <p>好友私聊支持已读回执；群聊里能看到谁正在输入。</p>
            <div class="chat-welcome-actions">
              <button type="button" class="nj-btn nj-btn-primary nj-btn-sm" @click="openAddFriend">加好友</button>
              <button type="button" class="nj-btn nj-btn-soft nj-btn-sm" @click="openCreateGroup">创建群聊</button>
            </div>
          </div>
        </section>
      </div>
      <TabBar />
    </div>

    <!-- 发起聊天 -->
    <div v-if="modal === 'actions'" class="nj-sheet-mask" @click.self="closeModal">
      <div class="nj-sheet nj-sheet-sm" role="dialog" aria-modal="true" aria-label="发起聊天">
        <header class="nj-sheet-head">
          <h3>发起聊天</h3>
          <button type="button" class="nj-sheet-close" aria-label="关闭" @click="closeModal"><AppIcon name="close" :size="18" /></button>
        </header>
        <div class="nj-sheet-body nj-sheet-actions">
          <button type="button" class="nj-action" @click="openAddFriend">
            <span class="nj-action-ic"><AppIcon name="user" :size="19" /></span>
            <span><b>加好友</b><small>用对方的 ID 码发送好友请求</small></span>
            <AppIcon name="right" :size="16" />
          </button>
          <button type="button" class="nj-action" @click="openCreateGroup">
            <span class="nj-action-ic"><AppIcon name="users" :size="19" /></span>
            <span><b>创建群聊</b><small>选头像、写简介，再邀请好友加入</small></span>
            <AppIcon name="right" :size="16" />
          </button>
          <button type="button" class="nj-action" @click="openJoinGroup">
            <span class="nj-action-ic"><AppIcon name="plus" :size="19" /></span>
            <span><b>凭群号加入</b><small>输入 6 位群号加入已有群聊</small></span>
            <AppIcon name="right" :size="16" />
          </button>
        </div>
      </div>
    </div>

    <!-- 加好友 -->
    <div v-if="modal === 'addFriend'" class="nj-sheet-mask" @click.self="closeModal">
      <form class="nj-sheet nj-sheet-sm" role="dialog" aria-modal="true" aria-label="加好友" @submit.prevent="submitFriend">
        <header class="nj-sheet-head">
          <h3>加好友</h3>
          <button type="button" class="nj-sheet-close" aria-label="关闭" @click="closeModal"><AppIcon name="close" :size="18" /></button>
        </header>
        <div class="nj-sheet-body">
          <label class="nj-field">
            <span class="nj-label">对方的 ID 码</span>
            <input v-model="friendCode" class="nj-input" type="text" maxlength="12" placeholder="如 ABCD-EFGH" autocomplete="off" spellcheck="false">
          </label>
          <label class="nj-field">
            <span class="nj-label">验证消息（可选）</span>
            <input v-model="friendNote" class="nj-input" type="text" maxlength="40" placeholder="告诉对方你是谁" autocomplete="off">
          </label>
          <p v-if="friendError" class="nj-error">{{ friendError }}</p>
        </div>
        <footer class="nj-sheet-foot">
          <button type="button" class="nj-btn nj-btn-soft" @click="closeModal">取消</button>
          <button type="submit" class="nj-btn nj-btn-primary" :disabled="friendBusy">{{ friendBusy ? '发送中…' : '发送请求' }}</button>
        </footer>
      </form>
    </div>

    <!-- 创建群聊 -->
    <div v-if="modal === 'createGroup'" class="nj-sheet-mask" @click.self="closeModal">
      <form class="nj-sheet" role="dialog" aria-modal="true" aria-label="创建群聊" @submit.prevent="submitCreateGroup">
        <header class="nj-sheet-head">
          <h3>创建群聊</h3>
          <button type="button" class="nj-sheet-close" aria-label="关闭" @click="closeModal"><AppIcon name="close" :size="18" /></button>
        </header>
        <div class="nj-sheet-body">
          <div class="nj-avatar-edit-row">
            <AppAvatar :name="newGroupName || '群'" :avatar="groupAvatarPreview" :size="58" group :seed="newGroupName || 'new-group'" />
            <label class="nj-btn nj-btn-soft nj-btn-sm nj-upload-btn">
              <AppIcon name="image" :size="15" /> 上传头像
              <input type="file" accept="image/jpeg,image/png,image/webp" class="me-file" @change="onGroupAvatarChange">
            </label>
            <span class="nj-hint">或从右侧挑选一个纹章</span>
          </div>
          <div class="nj-preset-grid" role="group" aria-label="选择群头像">
            <button
              v-for="key in PRESET_KEYS"
              :key="key"
              type="button"
              class="nj-preset-item"
              :class="{ active: !newGroupAvatarData && newGroupAvatar === key }"
              :aria-label="`群头像 ${key}`"
              @click="choosePreset(key)"
            >
              <AppAvatar name="" :avatar="`preset:${key}`" :size="36" group :seed="key" />
            </button>
          </div>
          <label class="nj-field">
            <span class="nj-label">群聊名称</span>
            <input v-model="newGroupName" class="nj-input" type="text" maxlength="20" placeholder="1–20 个字" autocomplete="off">
          </label>
          <label class="nj-field">
            <span class="nj-label">群聊简介（可选）</span>
            <textarea v-model="newGroupIntro" class="nj-textarea" rows="2" maxlength="120" placeholder="一句话介绍这个群"></textarea>
          </label>
          <p v-if="groupError" class="nj-error">{{ groupError }}</p>
        </div>
        <footer class="nj-sheet-foot">
          <button type="button" class="nj-btn nj-btn-soft" @click="closeModal">取消</button>
          <button type="submit" class="nj-btn nj-btn-primary" :disabled="groupBusy">{{ groupBusy ? '创建中…' : '创建群聊' }}</button>
        </footer>
      </form>
    </div>

    <!-- 凭群号加入 -->
    <div v-if="modal === 'joinGroup'" class="nj-sheet-mask" @click.self="closeModal">
      <form class="nj-sheet nj-sheet-sm" role="dialog" aria-modal="true" aria-label="凭群号加入" @submit.prevent="submitJoinGroup">
        <header class="nj-sheet-head">
          <h3>凭群号加入</h3>
          <button type="button" class="nj-sheet-close" aria-label="关闭" @click="closeModal"><AppIcon name="close" :size="18" /></button>
        </header>
        <div class="nj-sheet-body">
          <label class="nj-field">
            <span class="nj-label">6 位群号</span>
            <input v-model="joinCode" class="nj-input nj-input-code" type="text" maxlength="6" placeholder="如 K7M2QX" autocomplete="off" autocapitalize="characters" spellcheck="false">
          </label>
          <p v-if="joinError" class="nj-error">{{ joinError }}</p>
        </div>
        <footer class="nj-sheet-foot">
          <button type="button" class="nj-btn nj-btn-soft" @click="closeModal">取消</button>
          <button type="submit" class="nj-btn nj-btn-primary" :disabled="joinBusy">{{ joinBusy ? '加入中…' : '加入群聊' }}</button>
        </footer>
      </form>
    </div>

    <!-- 群资料 -->
    <div v-if="modal === 'groupInfo'" class="nj-sheet-mask" @click.self="closeModal">
      <div class="nj-sheet nj-sheet-lg" role="dialog" aria-modal="true" aria-label="群资料">
        <header class="nj-sheet-head">
          <h3>群资料</h3>
          <button type="button" class="nj-sheet-close" aria-label="关闭" @click="closeModal"><AppIcon name="close" :size="18" /></button>
        </header>
        <div v-if="infoGroup" class="nj-sheet-body">
          <div class="group-info-top">
            <AppAvatar :name="infoGroup.name" :avatar="infoGroup.avatar" :size="58" group :seed="infoGroup.id" />
            <div class="group-info-title">
              <b>{{ infoGroup.name }}</b>
              <span>{{ infoGroup.members.length }} 人 · {{ infoGroup.intro || '这个群还没有简介' }}</span>
              <button type="button" class="group-code-btn" @click="copyText(infoGroup.code, '群号已复制')">
                群号 {{ infoGroup.code }} <AppIcon name="copy" :size="13" />
              </button>
            </div>
          </div>

          <section v-if="canManageGroup" class="group-section">
            <h4>群资料设置</h4>
            <div class="group-edit-row">
              <input v-model="editName" class="nj-input" type="text" maxlength="20" placeholder="群聊名称">
              <button type="button" class="nj-btn nj-btn-primary nj-btn-sm" @click="saveGroupInfo">保存</button>
            </div>
            <textarea v-model="editIntro" class="nj-textarea" rows="2" maxlength="120" placeholder="群聊简介"></textarea>
          </section>

          <section class="group-section">
            <h4>成员（{{ infoGroup.members.length }}）</h4>
            <div class="member-list">
              <div v-for="member in sortedMembers" :key="member.id" class="member-row">
                <button
                  v-if="member.id !== meId"
                  type="button"
                  class="member-avatar-btn"
                  aria-label="查看领主资料"
                  @click="openMemberProfile(member.id)"
                >
                  <AppAvatar :name="displayName(member)" :avatar="member.avatar" :size="36" :seed="member.id" :online="chatStore.isOnline(member.id)" />
                </button>
                <AppAvatar v-else :name="displayName(member)" :avatar="member.avatar" :size="36" :seed="member.id" :online="chatStore.isOnline(member.id)" />
                <div class="member-main">
                  <b>{{ displayName(member) }}<em v-if="member.id === meId" class="member-me">我</em></b>
                  <small>
                    <span v-if="member.role === 'owner'" class="role-tag owner">群主</span>
                    <span v-else-if="member.role === 'admin'" class="role-tag admin">管理员</span>
                    <span v-if="member.muted" class="role-tag muted">已禁言</span>
                  </small>
                </div>
                <div v-if="canManageMember(member)" class="member-actions">
                  <button v-if="myGroupRole === 'owner'" type="button" class="member-act" @click="toggleAdmin(member)">{{ member.role === 'admin' ? '撤管' : '设管' }}</button>
                  <button type="button" class="member-act" @click="toggleMute(member)">{{ member.muted ? '解禁' : '禁言' }}</button>
                  <button type="button" class="member-act danger" @click="kickMember(member)">移出</button>
                </div>
              </div>
            </div>
          </section>

          <section class="group-section">
            <h4>邀请好友</h4>
            <div v-if="invitableFriends.length" class="invite-list">
              <div v-for="friend in invitableFriends" :key="friend.id" class="member-row">
                <AppAvatar :name="displayName(friend)" :avatar="friend.avatar" :size="36" :seed="friend.id" :online="chatStore.isOnline(friend.id)" />
                <div class="member-main"><b>{{ displayName(friend) }}</b></div>
                <button
                  type="button"
                  class="nj-btn nj-btn-soft nj-btn-xs"
                  :disabled="invitedIds.includes(friend.id)"
                  @click="inviteFriend(friend)"
                >{{ invitedIds.includes(friend.id) ? '已邀请' : '邀请' }}</button>
              </div>
            </div>
            <p v-else class="group-hint">你的好友都已经在群里，或还没有可邀请的好友。</p>
          </section>
        </div>
        <div v-else class="nj-sheet-body">
          <p class="group-hint">正在加载群资料…</p>
        </div>
        <footer v-if="infoGroup" class="nj-sheet-foot nj-sheet-foot-split">
          <button v-if="infoGroup.role === 'owner'" type="button" class="nj-btn nj-btn-danger-ghost" @click="dissolveCurrentGroup">解散群聊</button>
          <button v-else type="button" class="nj-btn nj-btn-danger-ghost" @click="leaveCurrentGroup">退出群聊</button>
          <button type="button" class="nj-btn nj-btn-soft" @click="closeModal">关闭</button>
        </footer>
      </div>
    </div>

    <!-- 好友资料 -->
    <div v-if="modal === 'contact'" class="nj-sheet-mask" @click.self="closeModal">
      <div class="nj-sheet nj-sheet-sm" role="dialog" aria-modal="true" aria-label="好友资料">
        <header class="nj-sheet-head">
          <h3>好友资料</h3>
          <button type="button" class="nj-sheet-close" aria-label="关闭" @click="closeModal"><AppIcon name="close" :size="18" /></button>
        </header>
        <div class="nj-sheet-body">
          <div v-if="contactFriend" class="contact-card">
            <AppAvatar :name="displayName(contactFriend)" :avatar="contactFriend.avatar" :size="64" :seed="contactFriend.id" :online="chatStore.isOnline(contactFriend.id)" />
            <b>{{ displayName(contactFriend) }}</b>
            <span class="contact-status" :class="{ online: chatStore.isOnline(contactFriend.id) }">{{ chatStore.isOnline(contactFriend.id) ? '在线' : '离线' }}</span>
            <p>{{ contactFriend.signature || '这位领主还没有留下签名。' }}</p>
          </div>
          <p v-else class="group-hint">该好友已不在你的好友列表中。</p>
        </div>
        <footer class="nj-sheet-foot nj-sheet-foot-split">
          <button v-if="contactFriend" type="button" class="nj-btn nj-btn-danger-ghost" @click="removeFriend">解除好友</button>
          <button type="button" class="nj-btn nj-btn-soft" @click="closeModal">关闭</button>
        </footer>
      </div>
    </div>

    <!-- 领主资料（群聊点头像） -->
    <div v-if="modal === 'member'" class="nj-sheet-mask" @click.self="closeModal">
      <div class="nj-sheet nj-sheet-sm" role="dialog" aria-modal="true" aria-label="领主资料">
        <header class="nj-sheet-head">
          <h3>领主资料</h3>
          <button type="button" class="nj-sheet-close" aria-label="关闭" @click="closeModal"><AppIcon name="close" :size="18" /></button>
        </header>
        <div class="nj-sheet-body">
          <div v-if="profileTarget" class="contact-card">
            <AppAvatar :name="displayName(profileTarget)" :avatar="profileTarget.avatar" :size="64" :seed="profileTarget.id" :online="profileOnline" />
            <b>{{ displayName(profileTarget, '领主') }}</b>
            <span class="contact-status" :class="{ online: profileOnline }">{{ profileOnline ? '在线' : '离线' }}</span>
            <p>{{ profileTarget.signature || '这位领主还没有留下签名。' }}</p>
          </div>
          <p v-if="profileError" class="nj-error">{{ profileError }}</p>
        </div>
        <footer class="nj-sheet-foot">
          <button type="button" class="nj-btn nj-btn-soft" @click="closeModal">关闭</button>
          <button v-if="profileRelation === 'none'" type="button" class="nj-btn nj-btn-primary" :disabled="profileBusy" @click="addProfileFriend">
            <AppIcon name="user-plus" :size="16" /> {{ profileBusy ? '发送中…' : '加好友' }}
          </button>
          <button v-else-if="profileRelation === 'outgoing'" type="button" class="nj-btn nj-btn-primary" disabled>已发送好友请求</button>
          <button v-else-if="profileRelation === 'incoming'" type="button" class="nj-btn nj-btn-primary" :disabled="profileBusy" @click="acceptProfileFriend">
            {{ profileBusy ? '处理中…' : '同意好友请求' }}
          </button>
          <button v-else-if="profileRelation === 'friend'" type="button" class="nj-btn nj-btn-primary" @click="messageProfile">
            <AppIcon name="chat" :size="16" /> 发消息
          </button>
          <span v-else-if="profileRelation === 'self'" class="profile-self-tag">这是你自己</span>
        </footer>
      </div>
    </div>

    <Transition name="toast">
      <div v-if="toast" class="nj-toast" role="status">{{ toast }}</div>
    </Transition>
  </div>
</template>
