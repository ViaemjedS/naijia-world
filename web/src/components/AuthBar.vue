<script setup lang="ts">
import { useRouter } from 'vue-router';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();
const router = useRouter();

async function logout(): Promise<void> {
  await auth.logout();
  await router.replace('/login');
}
</script>

<template>
  <div v-if="auth.user" class="nj-authbar">
    <i>{{ auth.user.username.slice(0, 1) }}</i>
    <span :title="auth.user.username">{{ auth.user.username }}</span>
    <RouterLink class="nj-authbar-link" to="/social">会客厅</RouterLink>
    <button type="button" @click="logout">退出</button>
  </div>
</template>

<style>
.nj-authbar {
  position: fixed;
  right: 12px;
  bottom: 12px;
  z-index: 60;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 6px 5px 5px;
  border-radius: 999px;
  border: 1px solid rgba(184, 147, 76, 0.55);
  background: rgba(24, 15, 8, 0.86);
  color: #ecd6a3;
  font: 12px/1 "ZCOOL XiaoWei", "Noto Serif SC", serif;
  letter-spacing: 0.06em;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(4px);
  opacity: 0.92;
}
.nj-authbar:hover { opacity: 1; }
.nj-authbar i {
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  font-style: normal;
  font-family: "Ma Shan Zheng", "STKaiti", serif;
  font-size: 14px;
  color: #f0d596;
  background: radial-gradient(circle at 35% 28%, #9a4234, #6b271f 68%, #40130e);
  border: 1px solid #d9b971;
}
.nj-authbar span {
  max-width: 96px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.nj-authbar button {
  border: 0;
  cursor: pointer;
  padding: 5px 9px;
  border-radius: 999px;
  color: #f4e3be;
  font: 11px/1 "ZCOOL XiaoWei", "Noto Serif SC", serif;
  letter-spacing: 0.1em;
  background: linear-gradient(180deg, rgba(125, 47, 39, 0.9), rgba(87, 30, 24, 0.95));
  border: 1px solid rgba(184, 147, 76, 0.4);
}
.nj-authbar button:hover { filter: brightness(1.15); }
.nj-authbar a.nj-authbar-link {
  text-decoration: none;
  padding: 5px 9px;
  border-radius: 999px;
  color: #f4e3be;
  font: 11px/1 "ZCOOL XiaoWei", "Noto Serif SC", serif;
  letter-spacing: 0.1em;
  background: rgba(184, 147, 76, 0.16);
  border: 1px solid rgba(184, 147, 76, 0.45);
}
.nj-authbar a.nj-authbar-link:hover { background: rgba(184, 147, 76, 0.28); }
@media (max-width: 600px) {
  .nj-authbar { bottom: 58px; right: 8px; }
}
</style>
