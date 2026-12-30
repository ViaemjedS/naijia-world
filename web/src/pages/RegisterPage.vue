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
const nickname = ref('');
const password = ref('');
const confirm = ref('');
const inviteCode = ref('');
const error = ref('');
const ok = ref(false);
const submitting = ref(false);

const next = computed(() => safeNext(route.query.next));
const switchTarget = computed(() => ({
  path: '/login',
  query: route.query.next !== undefined ? { next: next.value } : {},
}));

onMounted(async () => {
  await auth.fetchMe(true);
  if (auth.user) await router.replace(next.value);
});

async function submit(): Promise<void> {
  if (submitting.value) return;
  error.value = '';
  ok.value = false;
  const name = username.value.trim();
  const nick = nickname.value.trim();
  const pass = password.value;
  const code = inviteCode.value.trim();
  if (!name) { error.value = '请填写账号。'; return; }
  if (!nick) { error.value = '请填写昵称。'; return; }
  if ([...nick].length > 16) { error.value = '昵称最多 16 个字。'; return; }
  if (pass.length < 8) { error.value = '登录口令至少需要 8 位。'; return; }
  if (pass !== confirm.value) { error.value = '两次输入的登录口令不一致。'; return; }
  if (!code) { error.value = '请填写邀请口令。'; return; }
  submitting.value = true;
  try {
    await auth.register({ username: name, nickname: nick, password: pass, inviteCode: code });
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
      <p class="auth-kicker">新领主登记</p>
      <h1>登记领主名册</h1>
      <p class="auth-lead">奶家世界仅向受邀领主开放。请凭主人发来的<strong>一次性邀请口令</strong>注册：账号用于登录，昵称展示给其他人。</p>

      <form novalidate autocomplete="on" @submit.prevent="submit">
        <div class="auth-field">
          <label for="regUsername">账号</label>
          <input id="regUsername" v-model="username" class="auth-input" name="username" type="text" maxlength="16" autocomplete="username" placeholder="2–16 位中文、字母或数字，用于登录" required>
          <p class="auth-hint">仅用于登录，不会展示给其他人，注册后不可修改。</p>
        </div>
        <div class="auth-field">
          <label for="regNickname">昵称</label>
          <input id="regNickname" v-model="nickname" class="auth-input" name="nickname" type="text" maxlength="16" autocomplete="nickname" placeholder="1–16 个字，展示给其他人" required>
          <p class="auth-hint">在聊天、好友与群聊里展示的名称，之后可在「我的」里修改。</p>
        </div>
        <div class="auth-field">
          <label for="regPassword">登录口令</label>
          <input id="regPassword" v-model="password" class="auth-input" name="password" type="password" maxlength="72" autocomplete="new-password" placeholder="至少 8 位，请自行牢记" required>
        </div>
        <div class="auth-field">
          <label for="regConfirm">确认登录口令</label>
          <input id="regConfirm" v-model="confirm" class="auth-input" name="confirm" type="password" maxlength="72" autocomplete="new-password" placeholder="再输入一次" required>
        </div>
        <div class="auth-field">
          <label for="regInvite">邀请口令</label>
          <input id="regInvite" v-model="inviteCode" class="auth-input code" name="inviteCode" type="text" maxlength="128" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="粘贴主人发来的一次性口令" required>
          <p class="auth-hint">每枚口令只能用一次，用后即失效；区分大小写，可直接整段粘贴。</p>
        </div>

        <p class="auth-error" :class="{ ok }" role="alert" aria-live="polite">{{ error }}</p>
        <button class="auth-submit" type="submit" :disabled="submitting">{{ submitting ? '注册中…' : '注册' }}</button>
      </form>

      <p class="auth-switch">已经注册过？<RouterLink :to="switchTarget">直接登录</RouterLink></p>
    </section>

    <p class="auth-foot">仅限受邀领主小范围使用 · 非公开站点</p>
  </main>
</template>
