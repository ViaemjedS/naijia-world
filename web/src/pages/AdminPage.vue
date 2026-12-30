<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import AppIcon from '../components/AppIcon.vue';
import { useToast } from '../composables/useToast';
import '../styles/app.css';
import '../styles/admin.css';

defineOptions({ name: 'AdminPage' });

interface AdminInfo { username: string }
interface Overview {
  users: { total: number; active: number; disabled: number };
  groups: number;
  messages: { direct: number; group: number; total: number };
  invites: { total: number; unused: number };
}
interface UserRow {
  id: string;
  username: string;
  nickname: string;
  isGuest: boolean;
  friendCode: string;
  signature: string;
  createdAt: string;
  lastLoginAt: string | null;
  disabledAt: string | null;
  friends: number;
  groups: number;
  messages: number;
}
type UserStatusFilter = 'all' | 'active' | 'disabled';
interface InviteRow {
  id: string;
  note: string;
  createdAt: string;
  expiresAt: string | null;
  usedAt: string | null;
  usedBy: string | null;
  revokedAt: string | null;
  status: 'unused' | 'used' | 'revoked' | 'expired';
}
interface CreatedInvite { code: string; id: string; note: string; expiresAt: string | null }
interface QuickCreatedAccount {
  id: string;
  username: string;
  nickname: string;
  friendCode: string;
  createdAt: string;
  password: string;
  generated: { username: boolean; password: boolean };
}
type InviteStatusFilter = 'all' | InviteRow['status'];
interface ConfirmState { title: string; message: string; confirmText: string; danger?: boolean; run: () => Promise<void> }

const { toast, notify } = useToast();

const me = ref<AdminInfo | null>(null);
const booting = ref(true);

// ---------- 请求封装 ----------
/** 管理接口返回的非 2xx 错误：保留状态码与响应体（含锁定倒计时、剩余尝试次数等字段）。 */
class AdminApiError extends Error {
  readonly status: number;
  readonly data: Record<string, unknown>;

  constructor(status: number, message: string, data: Record<string, unknown>) {
    super(message);
    this.name = 'AdminApiError';
    this.status = status;
    this.data = data;
  }
}

async function adminApi<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const { method = 'GET', body } = options;
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: {
        'x-admin-request': '1',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('无法连接服务器，请确认服务仍在运行。');
  }
  let data: Record<string, unknown> = {};
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    /* 空响应 */
  }
  if (response.status === 401 && path !== '/api/admin/login') {
    me.value = null;
  }
  if (!response.ok) {
    throw new AdminApiError(response.status, String(data.error || '操作失败，请稍后再试。'), data);
  }
  return data as T;
}

// ---------- 登录 ----------
const loginUsername = ref('');
const loginPassword = ref('');
const loginError = ref('');
const loginBusy = ref(false);
const showLoginPassword = ref(false);

// 登录锁定倒计时：服务端返回 429 或刷新页面时查询登录状态后开始倒计时
const lockUntil = ref(0);
const lockSecondsLeft = ref(0);
const lockScope = ref<'ip' | 'global' | null>(null);
let lockTimer: number | undefined;

const loginLocked = computed(() => lockSecondsLeft.value > 0);
const lockCountdown = computed(() => {
  const total = lockSecondsLeft.value;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
});
const lockHeadline = computed(() => {
  if (!loginLocked.value) return '';
  return lockScope.value === 'global' ? '系统检测到多次登录失败，已临时锁定' : '密码连续输错次数过多，已临时锁定';
});

// 登录失败后的输入诊断：只描述「本次提交的密码」形态（长度、异常字符类型、逐字符码点），方便定位肉眼看不见的差异
interface LoginDiag {
  len: number;
  flags: string[];
  codes: string;
}
const loginDiag = ref<LoginDiag | null>(null);
const diagCopied = ref(false);
let diagCopyTimer: number | undefined;

function describePassword(value: string): LoginDiag {
  const chars = [...value];
  const flags: string[] = [];
  if (value !== value.trim()) flags.push('首尾有空白字符');
  if (/[\u200B-\u200D\u2060\uFEFF]/.test(value)) flags.push('含零宽不可见字符');
  if (/[\u00A0\u3000]/.test(value)) flags.push('含全角/不换行空格');
  else if (value.trim().includes(' ')) flags.push('中间含普通空格');
  if (/[^\x00-\x7F]/.test(value)) flags.push('含非 ASCII 字符（全角字母/中文标点等）');
  if (chars.length !== 16) flags.push(`长度为 ${chars.length} 位（不是 16 位）`);
  return {
    len: chars.length,
    flags,
    codes: chars.map((ch) => (ch.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')).join(' '),
  };
}

async function copyLoginDiag(): Promise<void> {
  if (!loginDiag.value) return;
  const text = `len=${loginDiag.value.len} flags=${loginDiag.value.flags.join('/') || 'none'} codes=${loginDiag.value.codes}`;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const holder = document.createElement('textarea');
    holder.value = text;
    holder.style.position = 'fixed';
    holder.style.opacity = '0';
    document.body.appendChild(holder);
    holder.select();
    try { document.execCommand('copy'); } catch { /* 忽略降级复制失败 */ }
    holder.remove();
  }
  diagCopied.value = true;
  window.clearTimeout(diagCopyTimer);
  diagCopyTimer = window.setTimeout(() => { diagCopied.value = false; }, 1800);
}

function stopLockTimer(): void {
  if (lockTimer !== undefined) {
    window.clearInterval(lockTimer);
    lockTimer = undefined;
  }
}

function applyLockStatus(seconds: number, scope: 'ip' | 'global' | null): void {
  stopLockTimer();
  const total = Math.max(1, Math.ceil(seconds));
  lockScope.value = scope;
  lockUntil.value = Date.now() + total * 1000;
  lockSecondsLeft.value = total;
  loginError.value = '';
  lockTimer = window.setInterval(() => {
    const left = Math.max(0, Math.ceil((lockUntil.value - Date.now()) / 1000));
    lockSecondsLeft.value = left;
    if (left <= 0) {
      stopLockTimer();
      lockUntil.value = 0;
      lockScope.value = null;
      void syncLoginStatus();
    }
  }, 1000);
}

/** 查询当前 IP 的登录锁定状态（未锁定则什么都不做）。 */
async function syncLoginStatus(): Promise<void> {
  try {
    const response = await fetch('/api/admin/login-status', {
      credentials: 'same-origin',
      headers: { 'x-admin-request': '1' },
    });
    if (!response.ok) return;
    const data = (await response.json()) as {
      locked?: boolean;
      retryAfterSeconds?: number;
      lockedScope?: 'ip' | 'global' | null;
    };
    const seconds = Number(data.retryAfterSeconds ?? 0);
    if (data.locked && seconds > 0) {
      applyLockStatus(seconds, data.lockedScope ?? null);
    }
  } catch {
    /* 状态查询失败不影响手动登录 */
  }
}

function onLoginInput(): void {
  if (loginError.value) loginError.value = '';
  if (loginDiag.value) loginDiag.value = null;
}

async function submitLogin(): Promise<void> {
  if (loginBusy.value || loginLocked.value) return;
  const username = loginUsername.value.trim();
  const password = loginPassword.value;
  loginError.value = '';
  loginDiag.value = null;
  if (!username) { loginError.value = '请输入管理员账号。'; return; }
  if (!password) { loginError.value = '请输入密码。'; return; }
  loginBusy.value = true;
  try {
    const data = await adminApi<{ admin: AdminInfo }>('/api/admin/login', { method: 'POST', body: { username, password } });
    me.value = data.admin;
    loginPassword.value = '';
    showLoginPassword.value = false;
    loginError.value = '';
    loginDiag.value = null;
    await refreshAll();
  } catch (error) {
    // 被限速锁定：进入倒计时并展示专门的锁定提示
    if (error instanceof AdminApiError && error.status === 429) {
      const seconds = Number(error.data.retryAfterSeconds ?? 0);
      const scope = (error.data.lockedScope as 'ip' | 'global' | null) ?? null;
      if (seconds > 0) {
        loginDiag.value = null;
        applyLockStatus(seconds, scope);
        return;
      }
    }
    loginError.value = error instanceof Error ? error.message : '登录失败，请稍后再试。';
    // 密码校验失败时给出本次输入的形态诊断
    if (error instanceof AdminApiError && error.status === 401) {
      loginDiag.value = describePassword(password);
    }
  } finally {
    loginBusy.value = false;
  }
}

function logout(): void {
  void (async () => {
    try {
      await adminApi('/api/admin/logout', { method: 'POST', body: {} });
    } catch {
      /* 忽略退出接口失败 */
    }
    me.value = null;
    loginUsername.value = '';
    loginPassword.value = '';
    loginError.value = '';
    createdInvites.value = [];
    users.value = [];
    invites.value = [];
    tab.value = 'users';
    notify('已退出管理后台');
  })();
}

// ---------- 标签与统计 ----------
const tab = ref<'users' | 'invites'>('users');
const stats = ref<Overview | null>(null);

async function loadStats(): Promise<void> {
  try {
    stats.value = await adminApi<Overview>('/api/admin/overview');
  } catch (error) {
    notify(error instanceof Error ? error.message : '统计数据加载失败');
  }
}

// ---------- 站点开关：访客进入 ----------
const settings = ref<{ guestEnabled: boolean } | null>(null);
const settingsBusy = ref(false);

async function loadSettings(): Promise<void> {
  try {
    const data = await adminApi<{ guestEnabled: boolean }>('/api/admin/settings');
    settings.value = { guestEnabled: data.guestEnabled === true };
  } catch (error) {
    notify(error instanceof Error ? error.message : '站点设置加载失败');
  }
}

async function toggleGuestEntry(): Promise<void> {
  if (!settings.value || settingsBusy.value) return;
  const next = !settings.value.guestEnabled;
  settingsBusy.value = true;
  try {
    const data = await adminApi<{ guestEnabled: boolean; removedGuests: number }>('/api/admin/settings', {
      method: 'PUT',
      body: { guestEnabled: next },
    });
    settings.value = { guestEnabled: data.guestEnabled === true };
    notify(
      data.guestEnabled
        ? '已开启访客进入'
        : `已关闭访客进入${data.removedGuests > 0 ? `，已清理 ${data.removedGuests} 个访客账号` : ''}`,
    );
    void loadStats();
    if (tab.value === 'users') void loadUsers();
  } catch (error) {
    notify(error instanceof Error ? error.message : '设置保存失败');
  } finally {
    settingsBusy.value = false;
  }
}

// ---------- 用户管理 ----------
const userQuery = ref('');
const userStatus = ref<UserStatusFilter>('all');
const userPage = ref(1);
const userTotal = ref(0);
const users = ref<UserRow[]>([]);
const usersLoading = ref(false);
const userPageSize = 15;
const userPages = computed(() => Math.max(1, Math.ceil(userTotal.value / userPageSize)));

async function loadUsers(): Promise<void> {
  usersLoading.value = true;
  try {
    const params = new URLSearchParams({
      q: userQuery.value.trim(),
      status: userStatus.value,
      page: String(userPage.value),
      pageSize: String(userPageSize),
    });
    const data = await adminApi<{ rows: UserRow[]; total: number; page: number }>(`/api/admin/users?${params.toString()}`);
    users.value = data.rows;
    userTotal.value = data.total;
    if (data.page !== userPage.value) userPage.value = data.page;
  } catch (error) {
    notify(error instanceof Error ? error.message : '用户列表加载失败');
  } finally {
    usersLoading.value = false;
  }
}

let searchTimer: number | undefined;
watch(userQuery, () => {
  if (!me.value) return;
  window.clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => {
    userPage.value = 1;
    void loadUsers();
  }, 320);
});
onUnmounted(() => {
  window.clearTimeout(searchTimer);
  window.clearTimeout(diagCopyTimer);
  window.removeEventListener('keydown', onKeydown);
  stopLockTimer();
});

function submitUserSearch(): void {
  window.clearTimeout(searchTimer);
  userPage.value = 1;
  void loadUsers();
}

function setUserStatus(status: UserStatusFilter): void {
  if (userStatus.value === status) return;
  userStatus.value = status;
  userPage.value = 1;
  void loadUsers();
}

function gotoUserPage(page: number): void {
  if (page < 1 || page > userPages.value || usersLoading.value) return;
  userPage.value = page;
  void loadUsers();
}

// ---------- 确认弹窗（停用 / 删除 / 收回 / 清理共用） ----------
const confirmState = ref<ConfirmState | null>(null);
const confirmBusy = ref(false);

function askConfirm(state: ConfirmState): void {
  confirmState.value = state;
}

function closeConfirm(): void {
  if (confirmBusy.value) return;
  confirmState.value = null;
}

async function runConfirm(): Promise<void> {
  const state = confirmState.value;
  if (!state || confirmBusy.value) return;
  confirmBusy.value = true;
  try {
    await state.run();
    confirmState.value = null;
  } catch (error) {
    notify(error instanceof Error ? error.message : '操作失败');
  } finally {
    confirmBusy.value = false;
  }
}

/** 后台展示用户：昵称（账号）——昵称与账号相同时只显示一次。 */
function userLabel(user: { username: string; nickname?: string | null }): string {
  const nick = (user.nickname || '').trim();
  if (!nick || nick === user.username) return user.username;
  return `${nick}（账号 ${user.username}）`;
}

function askDisableUser(user: UserRow): void {
  askConfirm({
    title: '停用账号',
    message: `停用「${userLabel(user)}」后，对方会被立即强制下线并无法再登录；好友、群聊与消息数据都会保留，可随时恢复。`,
    confirmText: '停用',
    danger: true,
    run: async () => {
      await adminApi(`/api/admin/users/${user.id}/disable`, { method: 'POST', body: { disabled: true } });
      notify('账号已停用');
      await Promise.all([loadUsers(), loadStats()]);
    },
  });
}

async function restoreUser(user: UserRow): Promise<void> {
  try {
    await adminApi(`/api/admin/users/${user.id}/disable`, { method: 'POST', body: { disabled: false } });
    notify('账号已恢复');
    await Promise.all([loadUsers(), loadStats()]);
  } catch (error) {
    notify(error instanceof Error ? error.message : '操作失败');
  }
}

function askDeleteUser(user: UserRow): void {
  askConfirm({
    title: '永久删除账号',
    message: `确定永久删除「${userLabel(user)}」吗？对方的好友关系、私聊与群聊消息、所在群成员身份以及名下创建的群聊都会一并删除，无法恢复。`,
    confirmText: '永久删除',
    danger: true,
    run: async () => {
      await adminApi(`/api/admin/users/${user.id}`, { method: 'DELETE' });
      notify(`已删除账号「${userLabel(user)}」`);
      if (users.value.length === 1 && userPage.value > 1) userPage.value -= 1;
      await Promise.all([loadUsers(), loadStats()]);
    },
  });
}

// ---------- 重置用户口令 ----------
const pwTarget = ref<UserRow | null>(null);
const pwValue = ref('');
const pwError = ref('');
const pwBusy = ref(false);
const pwDone = ref(false);

function randomPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const buf = new Uint32Array(12);
  window.crypto.getRandomValues(buf);
  return Array.from(buf, (n) => alphabet[n % alphabet.length]).join('');
}

function openResetPw(user: UserRow): void {
  pwTarget.value = user;
  pwValue.value = randomPassword();
  pwError.value = '';
  pwDone.value = false;
}

function closeResetPw(): void {
  if (pwBusy.value) return;
  pwTarget.value = null;
  pwValue.value = '';
  pwError.value = '';
  pwDone.value = false;
}

function fillRandomPw(): void {
  pwValue.value = randomPassword();
  pwError.value = '';
}

async function submitResetPw(): Promise<void> {
  const target = pwTarget.value;
  if (!target || pwBusy.value) return;
  pwError.value = '';
  if (pwValue.value.length < 8 || pwValue.value.length > 72) {
    pwError.value = '新口令需为 8–72 位字符。';
    return;
  }
  pwBusy.value = true;
  try {
    await adminApi(`/api/admin/users/${target.id}/reset-password`, { method: 'POST', body: { password: pwValue.value } });
    pwDone.value = true;
    await Promise.all([loadUsers(), loadStats()]);
  } catch (error) {
    pwError.value = error instanceof Error ? error.message : '重置失败';
  } finally {
    pwBusy.value = false;
  }
}

// ---------- 快速创建账户 ----------
const qcOpen = ref(false);
const qcNickname = ref('');
const qcUsername = ref('');
const qcPassword = ref('');
const qcError = ref('');
const qcBusy = ref(false);
const qcDone = ref<QuickCreatedAccount | null>(null);

function openQuickCreate(): void {
  qcNickname.value = '';
  qcUsername.value = '';
  qcPassword.value = randomPassword();
  qcError.value = '';
  qcDone.value = null;
  qcOpen.value = true;
}

function closeQuickCreate(): void {
  if (qcBusy.value) return;
  qcOpen.value = false;
  qcNickname.value = '';
  qcUsername.value = '';
  qcPassword.value = '';
  qcError.value = '';
  qcDone.value = null;
}

function refillQuickPassword(): void {
  qcPassword.value = randomPassword();
  qcError.value = '';
}

async function submitQuickCreate(): Promise<void> {
  if (qcBusy.value) return;
  qcError.value = '';
  const username = qcUsername.value.trim();
  const nickname = qcNickname.value.trim();
  const password = qcPassword.value;
  if (username && !/^[\u4e00-\u9fa5A-Za-z0-9_-]{2,16}$/u.test(username)) {
    qcError.value = '账号需为 2–16 位中文、字母、数字、下划线或连字符。';
    return;
  }
  if (password && (password.length < 8 || password.length > 72)) {
    qcError.value = '登录口令需为 8–72 位字符（或留空自动生成）。';
    return;
  }
  qcBusy.value = true;
  try {
    const data = await adminApi<{ user: Omit<QuickCreatedAccount, 'generated'>; generated: QuickCreatedAccount['generated'] }>('/api/admin/users', {
      method: 'POST',
      body: {
        username: username || undefined,
        nickname: nickname || undefined,
        password: password || undefined,
      },
    });
    qcDone.value = { ...data.user, generated: data.generated };
    await Promise.all([loadUsers(), loadStats()]);
  } catch (error) {
    qcError.value = error instanceof Error ? error.message : '创建失败';
  } finally {
    qcBusy.value = false;
  }
}

function copyAccountInfo(): void {
  const info = qcDone.value;
  if (!info) return;
  void copyText(`账号：${info.username}\n登录口令：${info.password}\n昵称：${info.nickname}`, '账号信息已复制');
}

// ---------- 修改管理员密码 ----------
const cpOpen = ref(false);
const cpCur = ref('');
const cpNew = ref('');
const cpConfirm = ref('');
const cpError = ref('');
const cpBusy = ref(false);

function openChangePw(): void {
  cpCur.value = '';
  cpNew.value = '';
  cpConfirm.value = '';
  cpError.value = '';
  cpOpen.value = true;
}

function closeChangePw(): void {
  if (cpBusy.value) return;
  cpOpen.value = false;
}

async function submitChangePw(): Promise<void> {
  if (cpBusy.value) return;
  cpError.value = '';
  if (!cpCur.value) { cpError.value = '请输入当前密码。'; return; }
  if (cpNew.value.length < 8 || cpNew.value.length > 72) { cpError.value = '新密码需为 8–72 位字符。'; return; }
  if (cpNew.value !== cpConfirm.value) { cpError.value = '两次输入的新密码不一致。'; return; }
  cpBusy.value = true;
  try {
    await adminApi('/api/admin/password', { method: 'POST', body: { currentPassword: cpCur.value, newPassword: cpNew.value } });
    cpOpen.value = false;
    notify('管理员密码已修改，其他设备需重新登录');
  } catch (error) {
    cpError.value = error instanceof Error ? error.message : '修改失败';
  } finally {
    cpBusy.value = false;
  }
}

// ---------- 邀请口令 ----------
const invCount = ref(1);
const invNote = ref('');
const invDays = ref(7);
const invBusy = ref(false);
const createdInvites = ref<CreatedInvite[]>([]);
const invStatus = ref<InviteStatusFilter>('all');
const invPage = ref(1);
const invTotal = ref(0);
const invCounts = ref<Record<InviteStatusFilter, number>>({ all: 0, unused: 0, used: 0, revoked: 0, expired: 0 });
const invites = ref<InviteRow[]>([]);
const invLoading = ref(false);
const invPageSize = 20;
const invPages = computed(() => Math.max(1, Math.ceil(invTotal.value / invPageSize)));

const INVITE_STATUS: Record<InviteRow['status'], string> = {
  unused: '可用',
  used: '已使用',
  revoked: '已收回',
  expired: '已过期',
};

async function loadInvites(): Promise<void> {
  invLoading.value = true;
  try {
    const params = new URLSearchParams({ status: invStatus.value, page: String(invPage.value) });
    const data = await adminApi<{
      rows: InviteRow[];
      counts: Record<InviteStatusFilter, number>;
      total: number;
      page: number;
    }>(`/api/admin/invites?${params.toString()}`);
    invites.value = data.rows;
    invCounts.value = data.counts;
    invTotal.value = data.total;
    if (data.page !== invPage.value) invPage.value = data.page;
  } catch (error) {
    notify(error instanceof Error ? error.message : '口令列表加载失败');
  } finally {
    invLoading.value = false;
  }
}

function setInvStatus(status: InviteStatusFilter): void {
  if (invStatus.value === status) return;
  invStatus.value = status;
  invPage.value = 1;
  void loadInvites();
}

function gotoInvPage(page: number): void {
  if (page < 1 || page > invPages.value || invLoading.value) return;
  invPage.value = page;
  void loadInvites();
}

async function generateInvites(): Promise<void> {
  if (invBusy.value) return;
  const count = Number(invCount.value);
  const days = Number(invDays.value);
  if (!Number.isInteger(count) || count < 1 || count > 20) { notify('生成数量需为 1–20 之间的整数'); return; }
  if (!Number.isInteger(days) || days < 0 || days > 365) { notify('有效期需为 0–365 天'); return; }
  invBusy.value = true;
  try {
    const data = await adminApi<{ created: CreatedInvite[] }>('/api/admin/invites', {
      method: 'POST',
      body: { count, note: invNote.value.trim(), days },
    });
    createdInvites.value = data.created;
    invNote.value = '';
    invStatus.value = 'all';
    invPage.value = 1;
    notify(`已生成 ${data.created.length} 枚邀请口令`);
    await Promise.all([loadInvites(), loadStats()]);
  } catch (error) {
    notify(error instanceof Error ? error.message : '生成失败');
  } finally {
    invBusy.value = false;
  }
}

function askRevokeInvite(row: InviteRow): void {
  askConfirm({
    title: '收回邀请口令',
    message: `收回编号 #${row.id}${row.note ? `（${row.note}）` : ''} 后，这枚口令将无法再用于注册。`,
    confirmText: '收回',
    danger: true,
    run: async () => {
      const data = await adminApi<{ message?: string }>(`/api/admin/invites/${row.id}/revoke`, { method: 'POST', body: {} });
      notify(data.message || '口令已收回');
      await Promise.all([loadInvites(), loadStats()]);
    },
  });
}

function askPruneInvites(): void {
  askConfirm({
    title: '清理失效口令',
    message: '将删除已使用、已收回和已过期的口令记录，保留仍可用的口令。此操作不可恢复。',
    confirmText: '清理',
    danger: true,
    run: async () => {
      const data = await adminApi<{ message?: string; removed?: number }>('/api/admin/invites/prune', { method: 'POST', body: {} });
      notify(data.message || '已清理');
      if (invPage.value > 1 && data.removed) invPage.value = 1;
      await Promise.all([loadInvites(), loadStats()]);
    },
  });
}

// ---------- 工具 ----------
function fmtTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

async function copyText(text: string, okMessage = '已复制'): Promise<void> {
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
  notify(okMessage);
}

function copyAllCreated(): void {
  if (!createdInvites.value.length) return;
  void copyText(createdInvites.value.map((item) => item.code).join('\n'), `已复制 ${createdInvites.value.length} 枚口令`);
}

// ---------- 生命周期 ----------
async function refreshAll(): Promise<void> {
  await Promise.all([loadStats(), loadSettings(), tab.value === 'users' ? loadUsers() : loadInvites()]);
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return;
  if (confirmState.value) closeConfirm();
  else if (qcOpen.value) closeQuickCreate();
  else if (pwTarget.value) closeResetPw();
  else if (cpOpen.value) closeChangePw();
}

watch(tab, (value) => {
  if (!me.value) return;
  void loadStats();
  if (value === 'users') void loadUsers();
  else void loadInvites();
});

onMounted(async () => {
  window.addEventListener('keydown', onKeydown);
  void syncLoginStatus();
  try {
    const data = await adminApi<{ admin: AdminInfo | null }>('/api/admin/me');
    me.value = data.admin;
  } catch {
    me.value = null;
  } finally {
    booting.value = false;
  }
  if (me.value) await refreshAll();
});
</script>

<template>
  <div class="adm-page">
    <div v-if="booting" class="adm-boot">正在校验管理员身份…</div>

    <!-- 登录 -->
    <main v-else-if="!me" class="adm-login-wrap">
      <a class="adm-brand" href="/" aria-label="奶家世界">
        <span class="adm-seal">奶</span>
        <span class="adm-brand-copy"><strong>奶家世界</strong><small>NAIJIA WORLD · ADMIN</small></span>
      </a>
      <section class="adm-login-card">
        <p class="adm-kicker">后台管理</p>
        <h1>管理员登录</h1>
        <p class="adm-lead">仅限管理员使用。请用管理员账号与密码登录。</p>
        <form novalidate autocomplete="on" @submit.prevent="submitLogin">
          <div class="adm-field">
            <label for="admUsername">管理员账号</label>
            <input id="admUsername" v-model="loginUsername" class="adm-input" name="username" type="text" maxlength="32" autocomplete="username" autocapitalize="off" spellcheck="false" placeholder="管理员账号" required :disabled="loginLocked" @input="onLoginInput">
          </div>
          <div class="adm-field">
            <label for="admPassword">密码</label>
            <div class="adm-pw-wrap">
              <input id="admPassword" v-model="loginPassword" class="adm-input" name="password" :type="showLoginPassword ? 'text' : 'password'" maxlength="128" autocomplete="current-password" autocapitalize="off" spellcheck="false" placeholder="管理员密码" required :disabled="loginLocked" @input="onLoginInput">
              <button
                type="button"
                class="adm-pw-eye"
                tabindex="-1"
                :aria-label="showLoginPassword ? '隐藏密码' : '显示密码'"
                :aria-pressed="showLoginPassword ? 'true' : 'false'"
                @click="showLoginPassword = !showLoginPassword"
              >{{ showLoginPassword ? '隐藏' : '显示' }}</button>
            </div>
          </div>

          <div v-if="loginLocked" class="adm-lock" role="status" aria-live="polite">
            <div class="adm-lock-head">
              <span class="adm-lock-dot" aria-hidden="true"></span>
              <strong>{{ lockHeadline }}</strong>
            </div>
            <p>为防止密码被反复猜测，登录已暂停。<b class="adm-lock-time">{{ lockCountdown }}</b> 后自动解锁，倒计时结束即可重新登录；锁定期内输入正确密码也不会生效。</p>
          </div>
          <p v-else class="adm-error" role="alert" aria-live="polite">{{ loginError }}</p>

          <div v-if="loginDiag && !loginLocked" class="adm-diag">
            <div class="adm-diag-head">
              <span>本次提交的密码共 <b>{{ loginDiag.len }}</b> 位<template v-if="loginDiag.flags.length">：<b>{{ loginDiag.flags.join('、') }}</b></template><template v-else>，全部为普通半角字符</template></span>
              <button type="button" class="adm-diag-copy" @click="copyLoginDiag">{{ diagCopied ? '已复制' : '复制诊断' }}</button>
            </div>
            <code class="adm-diag-codes">{{ loginDiag.codes }}</code>
          </div>

          <button class="adm-submit" type="submit" :disabled="loginBusy || loginLocked">
            {{ loginLocked ? `已锁定 ${lockCountdown}` : loginBusy ? '登录中…' : '登录' }}
          </button>
        </form>
        <p class="adm-login-foot">
          连续输错 5 次密码会临时锁定 15 分钟（累计多次会延长）。<br>
          密码区分大小写与全半角，首尾空格也会导致校验失败；忘记密码可在终端运行 <code>npm run admin -- reset-password</code> 重新设置（输入时不回显）。
        </p>
      </section>
      <p class="adm-foot">仅限管理员访问 · 非公开页面</p>
    </main>

    <!-- 管理台 -->
    <div v-else class="adm-shell">
      <header class="adm-top">
        <div class="adm-top-brand">
          <span class="adm-seal">奶</span>
          <div><strong>管理后台</strong><small>奶家世界</small></div>
        </div>
        <div class="adm-top-actions">
          <span class="adm-who">管理员 {{ me.username }}</span>
          <button type="button" class="adm-top-btn" @click="refreshAll">刷新</button>
          <button type="button" class="adm-top-btn" @click="openChangePw">修改密码</button>
          <button type="button" class="adm-top-btn" @click="logout">退出</button>
        </div>
      </header>

      <main class="adm-main">
        <section class="adm-stats" aria-label="概览">
          <div class="adm-stat"><b>{{ stats?.users.total ?? '—' }}</b><small>注册账号</small></div>
          <div class="adm-stat"><b>{{ stats?.users.active ?? '—' }}</b><small>正常账号</small></div>
          <div class="adm-stat"><b>{{ stats?.users.disabled ?? '—' }}</b><small>已停用</small></div>
          <div class="adm-stat"><b>{{ stats?.invites.unused ?? '—' }}</b><small>可用邀请口令</small></div>
          <div class="adm-stat"><b>{{ stats?.groups ?? '—' }}</b><small>群聊</small></div>
          <div class="adm-stat"><b>{{ stats?.messages.total ?? '—' }}</b><small>消息总数</small></div>
        </section>

        <section class="adm-card adm-switch-card" data-setting="guest-entry" aria-label="访客进入开关">
          <div class="adm-switch-copy">
            <h2>允许访客进入</h2>
            <p class="adm-card-lead">开启后登录页显示「以访客身份进入」。关闭后登录页隐藏入口、访客接口直接拒绝、现有访客账号立即清理并下线，只能通过登录或注册进入。</p>
            <span class="adm-badge" :class="settings ? (settings.guestEnabled ? 'adm-badge-on' : 'adm-badge-off') : 'adm-badge-off'">
              {{ settings ? (settings.guestEnabled ? '当前：已开启' : '当前：已关闭') : '加载中…' }}
            </span>
          </div>
          <button
            type="button"
            role="switch"
            class="adm-switch"
            :class="{ on: !!settings?.guestEnabled }"
            :aria-checked="!!settings?.guestEnabled"
            :aria-label="settings?.guestEnabled ? '关闭访客进入' : '开启访客进入'"
            :disabled="!settings || settingsBusy"
            data-action="toggle-guest-entry"
            @click="toggleGuestEntry"
          >
            <span class="adm-switch-knob" aria-hidden="true"></span>
          </button>
        </section>

        <div class="adm-tabs" role="tablist" aria-label="管理分类">
          <button type="button" role="tab" :aria-selected="tab === 'users'" :class="{ on: tab === 'users' }" @click="tab = 'users'">用户账户</button>
          <button type="button" role="tab" :aria-selected="tab === 'invites'" :class="{ on: tab === 'invites' }" @click="tab = 'invites'">邀请口令</button>
        </div>

        <!-- 用户账户 -->
        <section v-if="tab === 'users'" class="adm-panel">
          <div class="adm-toolbar">
            <form class="adm-search" @submit.prevent="submitUserSearch">
              <input v-model="userQuery" type="search" maxlength="32" placeholder="搜索昵称、账号或 ID 码" aria-label="搜索用户">
              <button type="submit">搜索</button>
            </form>
            <div class="adm-seg" role="group" aria-label="账号状态筛选">
              <button type="button" :class="{ on: userStatus === 'all' }" @click="setUserStatus('all')">全部</button>
              <button type="button" :class="{ on: userStatus === 'active' }" @click="setUserStatus('active')">正常</button>
              <button type="button" :class="{ on: userStatus === 'disabled' }" @click="setUserStatus('disabled')">已停用</button>
            </div>
          </div>
          <div class="adm-list-head">
            <p class="adm-count">共 {{ userTotal }} 个账号{{ usersLoading ? ' · 加载中…' : '' }}</p>
            <button type="button" class="adm-btn adm-btn-primary adm-btn-sm" data-action="open-quick-create" @click="openQuickCreate">＋ 快速创建账户</button>
          </div>

          <div v-if="!users.length && !usersLoading" class="adm-empty">没有符合条件的账号</div>
          <div v-else class="adm-list">
            <article v-for="u in users" :key="u.id" class="adm-user" :class="{ off: !!u.disabledAt }" :data-user="u.username">
              <div class="adm-user-main">
                <div class="adm-user-avatar" aria-hidden="true">{{ (u.nickname || u.username).slice(0, 1) }}</div>
                <div class="adm-user-info">
                  <div class="adm-user-line">
                    <b>{{ u.nickname || u.username }}</b>
                    <span v-if="u.nickname && u.nickname !== u.username" class="adm-user-account">账号 {{ u.username }}</span>
                    <span v-if="u.isGuest" class="adm-badge adm-badge-guest">访客</span>
                    <span v-if="u.disabledAt" class="adm-badge adm-badge-off">已停用</span>
                    <span v-else class="adm-badge adm-badge-on">正常</span>
                  </div>
                  <div class="adm-user-sub">ID 码 {{ u.friendCode }} · UID {{ u.id.slice(0, 8) }}</div>
                  <div v-if="u.signature" class="adm-user-sub">签名：{{ u.signature }}</div>
                  <div class="adm-user-meta">注册 {{ fmtTime(u.createdAt) }} · 最近登录 {{ u.lastLoginAt ? fmtTime(u.lastLoginAt) : '从未登录' }}</div>
                  <div class="adm-user-stats">好友 {{ u.friends }} · 群聊 {{ u.groups }} · 发言 {{ u.messages }}</div>
                </div>
              </div>
              <div class="adm-user-actions">
                <button type="button" class="adm-btn adm-btn-soft adm-btn-sm" @click="openResetPw(u)">重置密码</button>
                <button v-if="!u.disabledAt" type="button" class="adm-btn adm-btn-warn adm-btn-sm" @click="askDisableUser(u)">停用</button>
                <button v-else type="button" class="adm-btn adm-btn-soft adm-btn-sm" @click="restoreUser(u)">恢复</button>
                <button type="button" class="adm-btn adm-btn-danger adm-btn-sm" @click="askDeleteUser(u)">删除</button>
              </div>
            </article>
          </div>

          <div v-if="userPages > 1" class="adm-pager">
            <button type="button" class="adm-btn adm-btn-soft adm-btn-sm" :disabled="userPage <= 1 || usersLoading" @click="gotoUserPage(userPage - 1)">上一页</button>
            <span>第 {{ userPage }} / {{ userPages }} 页</span>
            <button type="button" class="adm-btn adm-btn-soft adm-btn-sm" :disabled="userPage >= userPages || usersLoading" @click="gotoUserPage(userPage + 1)">下一页</button>
          </div>
        </section>

        <!-- 邀请口令 -->
        <section v-else class="adm-panel">
          <div class="adm-card">
            <h2>生成邀请口令</h2>
            <p class="adm-card-lead">每枚口令只能注册一个账号，密码箱只保存哈希；明文只在生成时显示一次，请立刻复制发给对方。</p>
            <form class="adm-gen" @submit.prevent="generateInvites">
              <label>
                数量
                <input v-model.number="invCount" type="number" min="1" max="20" step="1" inputmode="numeric" required>
              </label>
              <label>
                有效期
                <select v-model.number="invDays">
                  <option :value="1">1 天</option>
                  <option :value="3">3 天</option>
                  <option :value="7">7 天</option>
                  <option :value="14">14 天</option>
                  <option :value="30">30 天</option>
                  <option :value="0">永不过期</option>
                </select>
              </label>
              <label class="grow">
                备注（可选）
                <input v-model="invNote" type="text" maxlength="60" placeholder="例如：给某某">
              </label>
              <button type="submit" class="adm-btn adm-btn-primary" :disabled="invBusy">{{ invBusy ? '生成中…' : '生成口令' }}</button>
            </form>

            <div v-if="createdInvites.length" class="adm-created">
              <div class="adm-created-head">
                <b>新生成的 {{ createdInvites.length }} 枚口令</b>
                <button type="button" class="adm-btn adm-btn-soft adm-btn-sm" @click="copyAllCreated"><AppIcon name="copy" :size="13" /> 复制全部</button>
              </div>
              <div v-for="item in createdInvites" :key="item.id" class="adm-created-row">
                <code>{{ item.code }}</code>
                <button type="button" class="adm-btn adm-btn-soft adm-btn-sm" @click="copyText(item.code, '口令已复制')">复制</button>
                <span class="adm-created-meta">{{ item.expiresAt ? `有效期至 ${fmtTime(item.expiresAt)}` : '永不过期' }}</span>
              </div>
              <p class="adm-warn">关闭或刷新页面后将无法再次查看这些口令明文。</p>
            </div>
          </div>

          <div class="adm-card">
            <div class="adm-card-head">
              <div>
                <h2>口令记录</h2>
                <p class="adm-card-lead">共 {{ invCounts.all }} 条记录，其中可用 {{ invCounts.unused }} 枚。</p>
              </div>
              <button type="button" class="adm-btn adm-btn-soft adm-btn-sm" @click="askPruneInvites">清理失效记录</button>
            </div>
            <div class="adm-seg adm-seg-wrap" role="group" aria-label="口令状态筛选">
              <button type="button" :class="{ on: invStatus === 'all' }" @click="setInvStatus('all')">全部 {{ invCounts.all }}</button>
              <button type="button" :class="{ on: invStatus === 'unused' }" @click="setInvStatus('unused')">可用 {{ invCounts.unused }}</button>
              <button type="button" :class="{ on: invStatus === 'used' }" @click="setInvStatus('used')">已使用 {{ invCounts.used }}</button>
              <button type="button" :class="{ on: invStatus === 'revoked' }" @click="setInvStatus('revoked')">已收回 {{ invCounts.revoked }}</button>
              <button type="button" :class="{ on: invStatus === 'expired' }" @click="setInvStatus('expired')">已过期 {{ invCounts.expired }}</button>
            </div>

            <div v-if="!invites.length && !invLoading" class="adm-empty adm-empty-inline">没有符合条件的口令记录</div>
            <div v-else class="adm-invites">
              <article v-for="row in invites" :key="row.id" class="adm-invite" :data-invite="row.id">
                <div class="adm-invite-top">
                  <span class="adm-badge" :class="`adm-badge-${row.status}`">{{ INVITE_STATUS[row.status] }}</span>
                  <code class="adm-invite-id">#{{ row.id }}</code>
                  <span class="adm-invite-note">{{ row.note || '无备注' }}</span>
                  <button v-if="row.status === 'unused'" type="button" class="adm-btn adm-btn-danger adm-btn-sm adm-invite-revoke" @click="askRevokeInvite(row)">收回</button>
                </div>
                <div class="adm-invite-meta">
                  生成 {{ fmtTime(row.createdAt) }} · {{ row.expiresAt ? `有效期至 ${fmtTime(row.expiresAt)}` : '永不过期' }}
                  <template v-if="row.usedAt"> · {{ row.usedBy || '未知' }} 使用于 {{ fmtTime(row.usedAt) }}</template>
                  <template v-else-if="row.revokedAt"> · 收回于 {{ fmtTime(row.revokedAt) }}</template>
                </div>
              </article>
            </div>

            <div v-if="invPages > 1" class="adm-pager">
              <button type="button" class="adm-btn adm-btn-soft adm-btn-sm" :disabled="invPage <= 1 || invLoading" @click="gotoInvPage(invPage - 1)">上一页</button>
              <span>第 {{ invPage }} / {{ invPages }} 页</span>
              <button type="button" class="adm-btn adm-btn-soft adm-btn-sm" :disabled="invPage >= invPages || invLoading" @click="gotoInvPage(invPage + 1)">下一页</button>
            </div>
          </div>
        </section>

        <footer class="adm-foot">奶家世界 · 管理后台</footer>
      </main>
    </div>

    <!-- 确认弹窗 -->
    <div v-if="confirmState" class="adm-modal-mask" @click.self="closeConfirm">
      <div class="adm-modal" role="dialog" aria-modal="true" :aria-label="confirmState.title">
        <h3>{{ confirmState.title }}</h3>
        <p>{{ confirmState.message }}</p>
        <div class="adm-modal-foot">
          <button type="button" class="adm-btn adm-btn-soft" :disabled="confirmBusy" @click="closeConfirm">取消</button>
          <button type="button" class="adm-btn" :class="confirmState.danger ? 'adm-btn-danger-solid' : 'adm-btn-primary'" :disabled="confirmBusy" @click="runConfirm">{{ confirmBusy ? '处理中…' : confirmState.confirmText }}</button>
        </div>
      </div>
    </div>

    <!-- 重置用户口令 -->
    <div v-if="pwTarget" class="adm-modal-mask" @click.self="closeResetPw">
      <div class="adm-modal" role="dialog" aria-modal="true" aria-label="重置登录口令">
        <template v-if="!pwDone">
          <h3>重置登录口令</h3>
          <p>为用户「{{ userLabel(pwTarget) }}」设置新的登录口令。重置后对方会被强制下线，需用新口令重新登录。</p>
          <div class="adm-pw-row">
            <input v-model="pwValue" class="adm-input" type="text" maxlength="72" autocomplete="off" spellcheck="false" aria-label="新口令">
            <button type="button" class="adm-btn adm-btn-soft adm-btn-sm" @click="fillRandomPw">随机生成</button>
          </div>
          <p class="adm-hint">8–72 位字符。可以直接复制给用户，并提醒对方牢记。</p>
          <p v-if="pwError" class="adm-error">{{ pwError }}</p>
          <div class="adm-modal-foot">
            <button type="button" class="adm-btn adm-btn-soft" :disabled="pwBusy" @click="closeResetPw">取消</button>
            <button type="button" class="adm-btn adm-btn-primary" :disabled="pwBusy" @click="submitResetPw">{{ pwBusy ? '重置中…' : '确认重置' }}</button>
          </div>
        </template>
        <template v-else>
          <h3>口令已重置</h3>
          <p>请复制下方新口令发给「{{ userLabel(pwTarget) }}」，关闭后无法再次查看：</p>
          <div class="adm-result-code">
            <code>{{ pwValue }}</code>
            <button type="button" class="adm-btn adm-btn-soft adm-btn-sm" @click="copyText(pwValue, '新口令已复制')">复制</button>
          </div>
          <div class="adm-modal-foot">
            <button type="button" class="adm-btn adm-btn-primary" @click="closeResetPw">完成</button>
          </div>
        </template>
      </div>
    </div>

    <!-- 快速创建账户 -->
    <div v-if="qcOpen" class="adm-modal-mask" @click.self="closeQuickCreate">
      <div class="adm-modal" role="dialog" aria-modal="true" aria-label="快速创建账户">
        <template v-if="!qcDone">
          <h3>快速创建账户</h3>
          <p>无需生成邀请口令，直接创建一个可登录的账号。账号和登录口令留空会自动生成，创建后把信息发给对方即可。</p>
          <div class="adm-field">
            <label for="qcNickname">昵称（可选）</label>
            <input id="qcNickname" v-model="qcNickname" class="adm-input" type="text" maxlength="16" autocomplete="off" placeholder="留空则用账号作为昵称">
          </div>
          <div class="adm-field">
            <label for="qcUsername">账号（可选）</label>
            <input id="qcUsername" v-model="qcUsername" class="adm-input" type="text" maxlength="16" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="留空自动生成，如 nj8k3f2a">
          </div>
          <div class="adm-field">
            <label for="qcPassword">登录口令</label>
            <div class="adm-pw-row">
              <input id="qcPassword" v-model="qcPassword" class="adm-input" type="text" maxlength="72" autocomplete="off" spellcheck="false" placeholder="留空自动生成，8–72 位">
              <button type="button" class="adm-btn adm-btn-soft adm-btn-sm" @click="refillQuickPassword">随机生成</button>
            </div>
            <p class="adm-hint">账号仅用于登录；昵称是展示给其他领主的名字。</p>
          </div>
          <p v-if="qcError" class="adm-error">{{ qcError }}</p>
          <div class="adm-modal-foot">
            <button type="button" class="adm-btn adm-btn-soft" :disabled="qcBusy" @click="closeQuickCreate">取消</button>
            <button type="button" class="adm-btn adm-btn-primary" :disabled="qcBusy" @click="submitQuickCreate">{{ qcBusy ? '创建中…' : '创建账户' }}</button>
          </div>
        </template>
        <template v-else>
          <h3>账户已创建</h3>
          <p>请把下面的账号和登录口令发给「{{ qcDone.nickname }}」，关闭后无法再次查看口令：</p>
          <div class="adm-result-code">
            <span class="adm-result-label">账号</span>
            <code>{{ qcDone.username }}</code>
            <button type="button" class="adm-btn adm-btn-soft adm-btn-sm" @click="copyText(qcDone.username, '账号已复制')">复制</button>
          </div>
          <div class="adm-result-code">
            <span class="adm-result-label">口令</span>
            <code>{{ qcDone.password }}</code>
            <button type="button" class="adm-btn adm-btn-soft adm-btn-sm" @click="copyText(qcDone.password, '口令已复制')">复制</button>
          </div>
          <p class="adm-hint">好友 ID 码：{{ qcDone.friendCode }}<template v-if="qcDone.generated.username"> · 账号为自动生成</template><template v-if="qcDone.generated.password"> · 口令为自动生成</template></p>
          <div class="adm-modal-foot">
            <button type="button" class="adm-btn adm-btn-soft" @click="copyAccountInfo">复制全部</button>
            <button type="button" class="adm-btn adm-btn-primary" @click="closeQuickCreate">完成</button>
          </div>
        </template>
      </div>
    </div>

    <!-- 修改管理员密码 -->
    <div v-if="cpOpen" class="adm-modal-mask" @click.self="closeChangePw">
      <div class="adm-modal" role="dialog" aria-modal="true" aria-label="修改管理员密码">
        <h3>修改管理员密码</h3>
        <p>修改后其他设备上的管理登录会立即失效，当前设备保持登录。</p>
        <div class="adm-field">
          <label for="cpCur">当前密码</label>
          <input id="cpCur" v-model="cpCur" class="adm-input" type="password" maxlength="128" autocomplete="current-password">
        </div>
        <div class="adm-field">
          <label for="cpNew">新密码</label>
          <input id="cpNew" v-model="cpNew" class="adm-input" type="password" maxlength="72" autocomplete="new-password" placeholder="8–72 位字符">
        </div>
        <div class="adm-field">
          <label for="cpConfirm">确认新密码</label>
          <input id="cpConfirm" v-model="cpConfirm" class="adm-input" type="password" maxlength="72" autocomplete="new-password" placeholder="再输入一次">
        </div>
        <p v-if="cpError" class="adm-error">{{ cpError }}</p>
        <div class="adm-modal-foot">
          <button type="button" class="adm-btn adm-btn-soft" :disabled="cpBusy" @click="closeChangePw">取消</button>
          <button type="button" class="adm-btn adm-btn-primary" :disabled="cpBusy" @click="submitChangePw">{{ cpBusy ? '保存中…' : '保存' }}</button>
        </div>
      </div>
    </div>

    <Transition name="toast">
      <div v-if="toast" class="nj-toast" role="status">{{ toast }}</div>
    </Transition>
  </div>
</template>
