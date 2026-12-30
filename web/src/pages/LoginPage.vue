<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import '../styles/auth.css';
import { safeNext } from '../api/http';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();

const username = ref('');
const password = ref('');
const error = ref('');
const ok = ref(false);
const submitting = ref(false);
const guestBusy = ref(false);
/** 访客入口是否开放：由管理员后台开关控制，关闭时不渲染入口（默认关闭，避免闪现）。 */
const guestEnabled = ref(false);

async function loadGuestConfig(): Promise<void> {
  try {
    const response = await fetch('/api/auth/config', { cache: 'no-store', credentials: 'same-origin' });
    if (!response.ok) return;
    const data = (await response.json()) as { guestEnabled?: boolean };
    guestEnabled.value = data.guestEnabled === true;
  } catch {
    guestEnabled.value = false;
  }
}

const next = computed(() => safeNext(route.query.next));
const switchTarget = computed(() => ({
  path: '/register',
  query: route.query.next !== undefined ? { next: next.value } : {},
}));

onMounted(async () => {
  void loadGuestConfig();
  await auth.fetchMe(true);
  if (auth.user) await router.replace(next.value);
});

async function enterAsGuest(): Promise<void> {
  if (guestBusy.value || submitting.value) return;
  error.value = '';
  ok.value = false;
  guestBusy.value = true;
  try {
    await auth.guest();
    ok.value = true;
    await router.replace(next.value);
  } catch (err) {
    error.value = err instanceof Error ? err.message : '访客进入失败，请稍后重试。';
    guestBusy.value = false;
    void loadGuestConfig();
  }
}

async function submit(): Promise<void> {
  if (submitting.value) return;
  error.value = '';
  ok.value = false;
  const name = username.value.trim();
  const pass = password.value;
  if (!name) { error.value = '请填写账号。'; return; }
  if (!pass) { error.value = '请填写登录口令。'; return; }
  submitting.value = true;
  try {
    await auth.login(name, pass);
    ok.value = true;
    await router.replace(next.value);
  } catch (err) {
    error.value = err instanceof Error ? err.message : '操作失败，请稍后重试。';
    submitting.value = false;
  }
}
</script>

<template>
  <main class="auth-wrap">
    <a class="auth-brand" href="/" aria-label="奶家世界">
      <span class="auth-seal">奶</span>
      <span class="auth-brand-copy"><strong>奶家世界</strong><small>NAIJIA WORLD</small></span>
    </a>

    <section class="auth-card">
      <p class="auth-kicker">欢迎回来</p>
      <h1>凭名册入席</h1>
      <p class="auth-lead">只有登记在册的领主才能进入奶家世界，请用<strong>账号</strong>与登录口令登录（昵称不能用于登录）。</p>

      <form novalidate autocomplete="on" @submit.prevent="submit">
        <div class="auth-field">
          <label for="loginUsername">账号</label>
          <input id="loginUsername" v-model="username" class="auth-input" name="username" type="text" maxlength="16" autocomplete="username" placeholder="你登记时的账号" required>
        </div>
        <div class="auth-field">
          <label for="loginPassword">登录口令</label>
          <input id="loginPassword" v-model="password" class="auth-input" name="password" type="password" maxlength="72" autocomplete="current-password" placeholder="你的登录口令" required>
        </div>

        <p class="auth-error" :class="{ ok }" role="alert" aria-live="polite">{{ error }}</p>
        <button class="auth-submit" type="submit" :disabled="submitting">{{ submitting ? '登录中…' : '登录' }}</button>
      </form>

      <p class="auth-switch">还没有账号？<RouterLink :to="switchTarget">用邀请口令注册</RouterLink></p>

      <div v-if="guestEnabled" class="auth-guest-row" data-guest-entry>
        <span class="auth-divider"><i>或</i></span>
        <button type="button" class="auth-guest" data-action="guest-enter" :disabled="guestBusy" @click="enterAsGuest">{{ guestBusy ? '正在进入…' : '以访客身份进入' }}</button>
        <p class="auth-guest-hint">无需注册，先逛逛看看；访客不能上传自己的头像，数据仅临时保留。</p>
      </div>
    </section>

    <p class="auth-foot">仅限受邀领主小范围使用 · 非公开站点</p>
  </main>
</template>
