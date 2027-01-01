<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import AppAvatar from '../components/AppAvatar.vue';
import AppIcon from '../components/AppIcon.vue';
import TabBar from '../components/TabBar.vue';
import { api } from '../api/http';
import { displayName } from '../lib/display';
import { fileToAvatarDataUrl } from '../lib/avatar';
import { useToast } from '../composables/useToast';
import { useAuthStore } from '../stores/auth';
import { useChatStore } from '../stores/chat';
import '../styles/app.css';

defineOptions({ name: 'MePage' });

const auth = useAuthStore();
const chatStore = useChatStore();
const router = useRouter();
const { toast, notify } = useToast();

const me = computed(() => chatStore.me);
const username = computed(() => displayName(me.value || auth.user, '领主'));
const account = computed(() => me.value?.username || auth.user?.username || '');
const signature = computed(() => me.value?.signature || '');
const friendCode = computed(() => me.value?.code || '');
const avatar = computed(() => me.value?.avatar || '');
const isGuest = computed(() => Boolean(auth.user?.isGuest));
const friendCount = computed(() => chatStore.friends.length);
const groupCount = computed(() => chatStore.groups.length);

const fileInput = ref<HTMLInputElement | null>(null);
const uploading = ref(false);

const sigOpen = ref(false);
const sigDraft = ref('');
const sigBusy = ref(false);
const sigError = ref('');

const nickOpen = ref(false);
const nickDraft = ref('');
const nickBusy = ref(false);
const nickError = ref('');

const pwdOpen = ref(false);
const pwdCurrent = ref('');
const pwdNew = ref('');
const pwdConfirm = ref('');
const pwdBusy = ref(false);
const pwdError = ref('');

function pickAvatar(): void {
  if (isGuest.value) {
    notify('访客不能上传自己的头像');
    return;
  }
  if (uploading.value) return;
  fileInput.value?.click();
}

async function onAvatarChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file || isGuest.value) return;
  uploading.value = true;
  try {
    const dataUrl = await fileToAvatarDataUrl(file, 256);
    await api('/api/social/profile', { method: 'POST', body: { avatarData: dataUrl } });
    await chatStore.refresh();
    notify('头像已更新');
  } catch (error) {
    notify(error instanceof Error ? error.message : '头像更新失败');
  } finally {
    uploading.value = false;
  }
}

async function copyCode(): Promise<void> {
  const code = friendCode.value;
  if (!code) return;
  try {
    await navigator.clipboard.writeText(code);
  } catch {
    const area = document.createElement('textarea');
    area.value = code;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try { document.execCommand('copy'); } catch { /* ignore */ }
    area.remove();
  }
  notify('ID 码已复制');
}

function openNick(): void {
  nickDraft.value = username.value;
  nickError.value = '';
  nickOpen.value = true;
}

async function saveNick(): Promise<void> {
  if (nickBusy.value) return;
  const next = nickDraft.value.trim();
  const count = [...next].length;
  if (count < 1) { nickError.value = '昵称不能为空。'; return; }
  if (count > 16) { nickError.value = '昵称最多 16 个字。'; return; }
  nickBusy.value = true;
  nickError.value = '';
  try {
    await api('/api/social/profile', { method: 'POST', body: { nickname: next } });
    await Promise.all([chatStore.refresh(), auth.fetchMe(true)]);
    nickOpen.value = false;
    notify('昵称已修改');
  } catch (error) {
    nickError.value = error instanceof Error ? error.message : '保存失败';
  } finally {
    nickBusy.value = false;
  }
}

function openSig(): void {
  sigDraft.value = signature.value;
  sigError.value = '';
  sigOpen.value = true;
}

async function saveSig(): Promise<void> {
  if (sigBusy.value) return;
  sigBusy.value = true;
  sigError.value = '';
  try {
    await api('/api/social/profile', { method: 'POST', body: { signature: sigDraft.value } });
    await chatStore.refresh();
    sigOpen.value = false;
    notify('签名已保存');
  } catch (error) {
    sigError.value = error instanceof Error ? error.message : '保存失败';
  } finally {
    sigBusy.value = false;
  }
}

function openPwd(): void {
  if (isGuest.value) {
    notify('访客账号没有设置密码，注册正式账号后才能修改密码');
    return;
  }
  pwdCurrent.value = '';
  pwdNew.value = '';
  pwdConfirm.value = '';
  pwdError.value = '';
  pwdBusy.value = false;
  pwdOpen.value = true;
}

async function savePwd(): Promise<void> {
  if (pwdBusy.value) return;
  const current = pwdCurrent.value;
  const next = pwdNew.value;
  if (!current) { pwdError.value = '请输入当前密码。'; return; }
  if (next.length < 8 || next.length > 72) { pwdError.value = '新密码需为 8–72 位字符。'; return; }
  if (next !== pwdConfirm.value) { pwdError.value = '两次输入的新密码不一致。'; return; }
  if (next === current) { pwdError.value = '新密码不能和当前密码相同。'; return; }
  pwdBusy.value = true;
  pwdError.value = '';
  try {
    await api('/api/auth/change-password', { method: 'POST', body: { currentPassword: current, newPassword: next } });
    pwdOpen.value = false;
    pwdCurrent.value = '';
    pwdNew.value = '';
    pwdConfirm.value = '';
    notify('密码已修改，其他设备需要重新登录');
  } catch (error) {
    pwdError.value = error instanceof Error ? error.message : '修改失败';
  } finally {
    pwdBusy.value = false;
  }
}

async function logout(): Promise<void> {
  await auth.logout();
  chatStore.stop();
  await router.replace('/login');
}
</script>

<template>
  <div class="app-page me-page">
    <div class="app-main me-wrap">
      <header class="page-head me-head">
        <p class="page-kicker">PROFILE</p>
        <h1>我的</h1>
      </header>

      <section class="me-card">
        <div class="me-main">
          <button type="button" class="me-avatar-btn" :disabled="uploading || isGuest" :aria-label="isGuest ? '访客不能上传头像' : '更换头像'" @click="pickAvatar">
            <AppAvatar :name="username" :avatar="avatar" :size="72" />
            <span v-if="!isGuest" class="me-avatar-edit"><AppIcon name="camera" :size="14" /></span>
          </button>
          <div class="me-info">
            <h2>{{ username }}<span v-if="isGuest" class="me-guest-badge">访客</span></h2>
            <p v-if="account && !isGuest" class="me-account">账号：{{ account }}</p>
            <p v-if="isGuest" class="me-guest-tip">访客身份 · 不能上传自己的头像，数据仅临时保留</p>
            <p class="me-sign">{{ signature || '还没有个性签名，点下方「编辑签名」写一句吧。' }}</p>
          </div>
        </div>
        <div class="me-code-row">
          <span class="me-code-label">我的 ID 码</span>
          <button type="button" class="me-code-btn" :disabled="!friendCode" @click="copyCode">
            <b>{{ friendCode || '——' }}</b>
            <span class="me-code-copy"><AppIcon name="copy" :size="14" /> 复制</span>
          </button>
        </div>
        <div class="me-stats">
          <div><b>{{ friendCount }}</b><small>好友</small></div>
          <div><b>{{ groupCount }}</b><small>群聊</small></div>
          <div><b>{{ chatStore.totalUnread }}</b><small>未读消息</small></div>
        </div>
      </section>

      <section class="me-menu" aria-label="设置">
        <button type="button" class="me-menu-item" @click="openNick">
          <span class="me-menu-ic"><AppIcon name="user" :size="19" /></span>
          <span class="me-menu-text">修改昵称</span>
          <AppIcon name="right" :size="16" class="me-menu-arrow" />
        </button>
        <button type="button" class="me-menu-item" @click="openSig">
          <span class="me-menu-ic"><AppIcon name="edit" :size="19" /></span>
          <span class="me-menu-text">编辑个性签名</span>
          <AppIcon name="right" :size="16" class="me-menu-arrow" />
        </button>
        <button v-if="!isGuest" type="button" class="me-menu-item" :disabled="uploading" @click="pickAvatar">
          <span class="me-menu-ic"><AppIcon name="camera" :size="19" /></span>
          <span class="me-menu-text">{{ uploading ? '头像上传中…' : '更换头像' }}</span>
          <AppIcon name="right" :size="16" class="me-menu-arrow" />
        </button>
        <div v-else class="me-menu-item me-menu-item-static">
          <span class="me-menu-ic"><AppIcon name="camera" :size="19" /></span>
          <span class="me-menu-text">访客不能上传头像</span>
        </div>
        <button type="button" class="me-menu-item" @click="openPwd">
          <span class="me-menu-ic"><AppIcon name="lock" :size="19" /></span>
          <span class="me-menu-text">修改密码</span>
          <AppIcon name="right" :size="16" class="me-menu-arrow" />
        </button>
        <RouterLink to="/chat" class="me-menu-item">
          <span class="me-menu-ic"><AppIcon name="chat" :size="19" /></span>
          <span class="me-menu-text">好友与群聊</span>
          <AppIcon name="right" :size="16" class="me-menu-arrow" />
        </RouterLink>
        <RouterLink to="/fun" class="me-menu-item">
          <span class="me-menu-ic"><AppIcon name="fun" :size="19" /></span>
          <span class="me-menu-text">去趣物看看</span>
          <AppIcon name="right" :size="16" class="me-menu-arrow" />
        </RouterLink>
      </section>

      <button type="button" class="me-logout" @click="logout">
        <AppIcon name="logout" :size="18" /> 退出登录
      </button>

      <input v-if="!isGuest" ref="fileInput" type="file" accept="image/jpeg,image/png,image/webp" class="me-file" @change="onAvatarChange">
      <footer class="app-foot">奶家世界 · 本地版 0.3</footer>
    </div>
    <TabBar />

    <div v-if="nickOpen" class="nj-sheet-mask" @click.self="nickOpen = false">
      <div class="nj-sheet nj-sheet-sm" role="dialog" aria-modal="true" aria-label="修改昵称">
        <header class="nj-sheet-head">
          <h3>修改昵称</h3>
          <button type="button" class="nj-sheet-close" aria-label="关闭" @click="nickOpen = false"><AppIcon name="close" :size="18" /></button>
        </header>
        <div class="nj-sheet-body">
          <label class="nj-field">
            <span class="nj-label">昵称</span>
            <input v-model="nickDraft" class="nj-input" type="text" maxlength="16" placeholder="1–16 个字，展示给其他人" autocomplete="nickname">
          </label>
          <p class="nj-hint">已输入 {{ [...nickDraft.trim()].length }} / 16 · 账号「{{ account }}」仅用于登录，不会被修改。</p>
          <p v-if="nickError" class="nj-error">{{ nickError }}</p>
        </div>
        <footer class="nj-sheet-foot">
          <button type="button" class="nj-btn nj-btn-soft" @click="nickOpen = false">取消</button>
          <button type="button" class="nj-btn nj-btn-primary" :disabled="nickBusy" @click="saveNick">{{ nickBusy ? '保存中…' : '保存' }}</button>
        </footer>
      </div>
    </div>

    <div v-if="pwdOpen" class="nj-sheet-mask" @click.self="pwdOpen = false">
      <div class="nj-sheet nj-sheet-sm" role="dialog" aria-modal="true" aria-label="修改密码">
        <header class="nj-sheet-head">
          <h3>修改密码</h3>
          <button type="button" class="nj-sheet-close" aria-label="关闭" @click="pwdOpen = false"><AppIcon name="close" :size="18" /></button>
        </header>
        <div class="nj-sheet-body">
          <label class="nj-field">
            <span class="nj-label">当前密码</span>
            <input v-model="pwdCurrent" class="nj-input me-pwd-input" type="password" autocomplete="current-password" placeholder="输入正在使用的密码">
          </label>
          <label class="nj-field">
            <span class="nj-label">新密码</span>
            <input v-model="pwdNew" class="nj-input me-pwd-input" type="password" autocomplete="new-password" placeholder="8–72 位字符">
          </label>
          <label class="nj-field">
            <span class="nj-label">确认新密码</span>
            <input v-model="pwdConfirm" class="nj-input me-pwd-input" type="password" autocomplete="new-password" placeholder="再输入一次新密码">
          </label>
          <p class="nj-hint">修改成功后，其他设备上的登录会失效，需要用新密码重新登录。</p>
          <p v-if="pwdError" class="nj-error">{{ pwdError }}</p>
        </div>
        <footer class="nj-sheet-foot">
          <button type="button" class="nj-btn nj-btn-soft" @click="pwdOpen = false">取消</button>
          <button type="button" class="nj-btn nj-btn-primary" :disabled="pwdBusy" @click="savePwd">{{ pwdBusy ? '保存中…' : '确认修改' }}</button>
        </footer>
      </div>
    </div>

    <div v-if="sigOpen" class="nj-sheet-mask" @click.self="sigOpen = false">
      <div class="nj-sheet nj-sheet-sm" role="dialog" aria-modal="true" aria-label="编辑个性签名">
        <header class="nj-sheet-head">
          <h3>编辑个性签名</h3>
          <button type="button" class="nj-sheet-close" aria-label="关闭" @click="sigOpen = false"><AppIcon name="close" :size="18" /></button>
        </header>
        <div class="nj-sheet-body">
          <textarea v-model="sigDraft" class="nj-textarea" maxlength="80" rows="3" placeholder="写一句介绍自己的话（最多 80 字）"></textarea>
          <p class="nj-hint">已输入 {{ sigDraft.length }} / 80</p>
          <p v-if="sigError" class="nj-error">{{ sigError }}</p>
        </div>
        <footer class="nj-sheet-foot">
          <button type="button" class="nj-btn nj-btn-soft" @click="sigOpen = false">取消</button>
          <button type="button" class="nj-btn nj-btn-primary" :disabled="sigBusy" @click="saveSig">{{ sigBusy ? '保存中…' : '保存' }}</button>
        </footer>
      </div>
    </div>

    <Transition name="toast">
      <div v-if="toast" class="nj-toast" role="status">{{ toast }}</div>
    </Transition>
  </div>
</template>
