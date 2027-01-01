<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import AppIcon from './AppIcon.vue';
import { useChatStore } from '../stores/chat';

const route = useRoute();
const chat = useChatStore();

const active = computed(() => String(route.meta.tab || 'home'));

const TABS = [
  { key: 'home', label: '首页', icon: 'home', to: '/' },
  { key: 'fun', label: '趣物', icon: 'fun', to: '/fun' },
  { key: 'chat', label: '聊天', icon: 'chat', to: '/chat' },
  { key: 'notify', label: '通知', icon: 'bell', to: '/notifications' },
  { key: 'me', label: '我的', icon: 'user', to: '/me' },
] as const;

const badge = computed(() => chat.badgeCount);
const notifyBadge = computed(() => chat.inviteCount);
</script>

<template>
  <nav class="tb" aria-label="主导航">
    <RouterLink class="tb-brand" to="/" aria-label="奶家世界首页">
      <span class="tb-brand-mark">奶</span>
      <span class="tb-brand-copy"><b>奶家世界</b><small>NAIJIA WORLD</small></span>
    </RouterLink>

    <div class="tb-items">
      <RouterLink
        v-for="tab in TABS"
        :key="tab.key"
        :to="tab.to"
        class="tb-item"
        :class="{ active: active === tab.key }"
        :aria-current="active === tab.key ? 'page' : undefined"
      >
        <span class="tb-ic">
          <AppIcon :name="tab.icon" :size="22" />
          <i v-if="tab.key === 'chat' && badge > 0" class="tb-badge">{{ badge > 99 ? '99+' : badge }}</i>
          <i v-else-if="tab.key === 'notify' && notifyBadge > 0" class="tb-badge">{{ notifyBadge > 99 ? '99+' : notifyBadge }}</i>
        </span>
        <span class="tb-label">{{ tab.label }}</span>
      </RouterLink>
    </div>
  </nav>
</template>

<style>
.tb {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 40;
  display: flex;
  flex-direction: column;
  background: rgba(255, 255, 255, 0.94);
  border-top: 1px solid #ecece8;
  padding: 6px 10px calc(6px + env(safe-area-inset-bottom));
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
}
.tb-brand { display: none; }
.tb-items { display: flex; align-items: stretch; justify-content: space-around; }
.tb-item {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  padding: 5px 0 4px;
  color: #9a9a95;
  text-decoration: none;
  font-size: 11px;
  line-height: 1.2;
  letter-spacing: 0.02em;
  transition: color 0.16s ease;
}
.tb-item.active { color: #b4622d; }
.tb-ic { position: relative; display: grid; place-items: center; width: 26px; height: 24px; }
.tb-label { font-weight: 500; }
.tb-item.active .tb-label { font-weight: 650; }
.tb-badge {
  position: absolute;
  top: -4px;
  left: 15px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 999px;
  background: #e5484d;
  color: #fff;
  font-style: normal;
  font-size: 10px;
  font-weight: 600;
  line-height: 16px;
  text-align: center;
  box-shadow: 0 0 0 2px #fff;
}

@media (min-width: 900px) {
  .tb {
    top: 0;
    right: auto;
    width: 218px;
    padding: 26px 14px;
    border-top: 0;
    border-right: 1px solid #ecece8;
    background: #fff;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    flex-direction: column;
    gap: 26px;
  }
  .tb-brand {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 8px;
    color: #1c1c1c;
    text-decoration: none;
  }
  .tb-brand-mark {
    width: 36px;
    height: 36px;
    display: grid;
    place-items: center;
    border-radius: 12px;
    background: #b4622d;
    color: #fff;
    font-size: 18px;
    font-weight: 700;
    letter-spacing: 0;
  }
  .tb-brand-copy { display: flex; flex-direction: column; line-height: 1.15; }
  .tb-brand-copy b { font-size: 16px; font-weight: 700; letter-spacing: 0.02em; }
  .tb-brand-copy small { margin-top: 3px; font-size: 9px; letter-spacing: 0.18em; color: #a3a39e; }
  .tb-items { flex-direction: column; gap: 6px; }
  .tb-item {
    flex: none;
    flex-direction: row;
    justify-content: flex-start;
    gap: 11px;
    padding: 11px 12px;
    border-radius: 12px;
    font-size: 14px;
    color: #6f6f6a;
    transition: background 0.16s ease, color 0.16s ease;
  }
  .tb-item:hover { background: #f6f6f3; color: #2a2a27; }
  .tb-item.active { background: #f8efe8; color: #a9551f; }
  .tb-ic { width: 24px; height: 24px; }
  .tb-badge { left: 14px; top: -6px; }
}
</style>
