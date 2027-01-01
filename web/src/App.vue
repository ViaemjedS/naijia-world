<script setup lang="ts">
import { computed, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useAuthStore } from './stores/auth';
import { useChatStore } from './stores/chat';
import { prefetchSoon } from './lib/prefetch';

const route = useRoute();
const auth = useAuthStore();
const chat = useChatStore();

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

// 已登录即连接会客厅 SSE 与快照（在游戏页 / 奶歌 / 趣物里也算在线并能实时收消息）；
// 登录、注册、管理后台等独立页面不连接；退出登录后断开
const shouldConnect = computed(() => Boolean(auth.user?.id) && !isAuthPage.value && !isAdminPage.value);
watch(
  [() => auth.user?.id, shouldConnect] as const,
  ([userId, connect]) => {
    if (userId && connect) {
      void chat.init(userId);
      // 空闲时预取四个 Tab 页，切换底部导航不再等分包下载
      prefetchSoon(['/chat', '/fun', '/notifications', '/me', '/'], 700);
    } else if (!userId) chat.stop();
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
</template>
