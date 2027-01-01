<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import AppAvatar from '../components/AppAvatar.vue';
import AppIcon from '../components/AppIcon.vue';
import TabBar from '../components/TabBar.vue';
import { useChatStore } from '../stores/chat';
import type { GameRoomInviteItem, SongRoomInviteItem } from '../stores/chat';
import '../styles/app.css';

defineOptions({ name: 'NotificationsPage' });

const router = useRouter();
const chat = useChatStore();

const now = ref(Date.now());
let clockTimer = 0;

const gameInvites = computed(() => chat.gameInvites.filter((inv) => inv.expiresAt > now.value));
const songInvites = computed(() => chat.songInvites.filter((inv) => inv.expiresAt > now.value));
const hasAny = computed(() => gameInvites.value.length > 0 || songInvites.value.length > 0);

function countdown(expiresAt: number): string {
  const remaining = Math.max(0, expiresAt - now.value);
  if (remaining <= 60000) return '即将失效';
  // 邀请有效期固定 10 分钟；客户端时钟可能比服务端略慢，向上取整后限制在 10 分钟内
  return `${Math.min(10, Math.max(1, Math.ceil(remaining / 60000)))} 分钟内有效`;
}

function acceptGame(inv: GameRoomInviteItem): void {
  void chat.dismissGameInvite(inv.id);
  void router.push({ path: '/game', query: { room: inv.code } });
}

function acceptSong(inv: SongRoomInviteItem): void {
  chat.removeSongInviteByCode(inv.code);
  void router.push({ path: '/song', query: { room: inv.code } });
}

function dismissGame(inv: GameRoomInviteItem): void {
  void chat.dismissGameInvite(inv.id);
}

function dismissSong(inv: SongRoomInviteItem): void {
  void chat.dismissSongInvite(inv.id);
}

onMounted(() => {
  now.value = Date.now();
  void chat.loadInvites();
  clockTimer = window.setInterval(() => {
    now.value = Date.now();
  }, 15000);
});

onUnmounted(() => {
  if (clockTimer) window.clearInterval(clockTimer);
});
</script>

<template>
  <div class="app-page notify-page">
    <div class="app-main notify-wrap">
      <header class="page-head">
        <p class="page-kicker">INBOX</p>
        <h1>通知</h1>
        <p class="page-sub">好友在趣物里发来的房间邀请会出现在这里，点「同意」直接进房。</p>
      </header>

      <template v-if="hasAny">
        <section v-if="gameInvites.length" class="notify-section" aria-label="奶家争霸邀请">
          <h2 class="notify-section-title">
            <span class="notify-section-ic game"><AppIcon name="sword" :size="17" /></span>
            奶家争霸
            <em>{{ gameInvites.length }}</em>
          </h2>
          <article v-for="inv in gameInvites" :key="inv.id" class="notify-card">
            <div class="notify-main">
              <AppAvatar :name="inv.from.nickname || '领主'" :avatar="inv.from.avatar" :seed="inv.from.id" :size="44" />
              <div class="notify-body">
                <b>{{ inv.from.nickname || '领主' }} 邀请你加入房间</b>
                <span>房间 <em>{{ inv.code }}</em> · {{ inv.memberCount }}/{{ inv.maxPlayers }} 人<template v-if="inv.aiFill"> · 可 AI 补位</template></span>
                <small>奶家争霸 · {{ countdown(inv.expiresAt) }}</small>
              </div>
            </div>
            <div class="notify-actions">
              <button type="button" class="nj-btn nj-btn-soft notify-btn" @click="dismissGame(inv)">忽略</button>
              <button type="button" class="nj-btn nj-btn-primary notify-btn" @click="acceptGame(inv)"><AppIcon name="check" :size="16" /> 同意</button>
            </div>
          </article>
        </section>

        <section v-if="songInvites.length" class="notify-section" aria-label="奶歌邀请">
          <h2 class="notify-section-title">
            <span class="notify-section-ic song"><AppIcon name="music" :size="17" /></span>
            奶歌
            <em>{{ songInvites.length }}</em>
          </h2>
          <article v-for="inv in songInvites" :key="inv.id" class="notify-card">
            <div class="notify-main">
              <AppAvatar :name="inv.from.nickname || '领主'" :avatar="inv.from.avatar" :seed="inv.from.id" :size="44" />
              <div class="notify-body">
                <b>{{ inv.from.nickname || '领主' }} 邀请你去《{{ inv.roomName }}》</b>
                <span>房间 <em>{{ inv.code }}</em> · {{ inv.memberCount }} 人在房间</span>
                <small>奶歌 · {{ countdown(inv.expiresAt) }}</small>
              </div>
            </div>
            <div class="notify-actions">
              <button type="button" class="nj-btn nj-btn-soft notify-btn" @click="dismissSong(inv)">忽略</button>
              <button type="button" class="nj-btn nj-btn-primary notify-btn" @click="acceptSong(inv)"><AppIcon name="check" :size="16" /> 同意</button>
            </div>
          </article>
        </section>
      </template>

      <div v-else class="notify-empty">
        <span class="notify-empty-ic"><AppIcon name="bell" :size="28" /></span>
        <strong>暂时没有新通知</strong>
        <p>好友在奶家争霸或奶歌里点「邀请好友」后，邀请会实时出现在这里，点「同意」就能直接进房间。</p>
        <RouterLink to="/fun" class="nj-btn nj-btn-soft notify-empty-btn">去趣物看看</RouterLink>
      </div>

      <footer class="app-foot">通知 · 奶家世界</footer>
    </div>
    <TabBar />
  </div>
</template>
