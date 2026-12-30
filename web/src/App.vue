<script setup lang="ts">
import { computed, watch } from 'vue';
import { useRoute } from 'vue-router';
import AuthBar from './components/AuthBar.vue';
import { useAuthStore } from './stores/auth';
import { useChatStore } from './stores/chat';

const route = useRoute();
const auth = useAuthStore();
const chat = useChatStore();

const showBar = computed(() => route.meta.authBar === true);
const isTabPage = computed(() => Boolean(route.meta.tab));
const isAuthPage = computed(() => route.meta.auth === true);
const isAdminPage = computed(() => route.meta.admin === true);
const isWhitePage = computed(() => isTabPage.value || isAdminPage.value);

// 四个 Tab 页与管理后台共用简洁白色主题的 body 样式；登录/注册页使用同风格的 auth-body；游戏页维持原风格
watch(
  () => isWhitePage.value,
  (white) => {
    document.body.classList.toggle('app-body', white);
  },
  { immediate: true },
);
watch(
  () => isAuthPage.value,
  (isAuth) => {
    document.body.classList.toggle('auth-body', isAuth);
  },
  { immediate: true },
);

// 进入 Tab 页且已登录时连接会客厅 SSE 与快照；退出登录后断开
watch(
  [() => auth.user?.id, isTabPage],
  ([userId, tab]) => {
    if (userId && tab) void chat.init(userId);
    else if (!userId) chat.stop();
  },
  { immediate: true },
);
</script>

<template>
  <RouterView v-slot="{ Component }">
    <KeepAlive :include="['GamePage']">
      <component :is="Component" />
    </KeepAlive>
  </RouterView>
  <AuthBar v-if="showBar" />
</template>
