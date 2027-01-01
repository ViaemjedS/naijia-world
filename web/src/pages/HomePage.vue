<script setup lang="ts">
import { computed } from 'vue';
import AppAvatar from '../components/AppAvatar.vue';
import AppIcon from '../components/AppIcon.vue';
import TabBar from '../components/TabBar.vue';
import { displayName } from '../lib/display';
import { useAuthStore } from '../stores/auth';
import { useChatStore } from '../stores/chat';
import '../styles/app.css';
// 与趣物页共用同一张内联挂毯（见 FunPage.vue 注释），首页重挂载也不再重复请求
import tapestryCover from '../assets/tapestry-cover.webp?inline';

defineOptions({ name: 'HomePage' });

const auth = useAuthStore();
const chat = useChatStore();

const me = computed(() => chat.me);
const username = computed(() => displayName(me.value || auth.user, '领主'));

const greeting = computed(() => {
  const hour = new Date().getHours();
  if (hour < 5) return '夜深了';
  if (hour < 11) return '早上好';
  if (hour < 13) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
});

const dateText = computed(() => {
  const d = new Date();
  const week = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 · 星期${week}`;
});

interface RecentItem {
  key: string;
  type: 'direct' | 'group';
  id: string;
  name: string;
  avatar: string;
  preview: string;
  ts: number;
  unread: number;
  online: boolean;
  to: { path: string; query: Record<string, string> };
}

const recent = computed<RecentItem[]>(() => {
  const snap = chat.snapshot;
  if (!snap) return [];
  const items: RecentItem[] = [];
  for (const friend of snap.friends) {
    if (!friend.lastMessage) continue;
    const mine = friend.lastMessage.from === snap.me.id;
    items.push({
      key: `d:${friend.id}`,
      type: 'direct',
      id: friend.id,
      name: displayName(friend),
      avatar: friend.avatar,
      preview: `${mine ? '我：' : ''}${friend.lastMessage.text}`,
      ts: friend.lastMessage.ts,
      unread: friend.unread,
      online: chat.isOnline(friend.id),
      to: { path: '/chat', query: { with: friend.id } },
    });
  }
  for (const group of snap.groups) {
    if (!group.lastMessage) continue;
    items.push({
      key: `g:${group.id}`,
      type: 'group',
      id: group.id,
      name: group.name,
      avatar: group.avatar,
      preview: `${group.lastMessage.name}：${group.lastMessage.text}`,
      ts: group.lastMessage.ts,
      unread: group.unread,
      online: false,
      to: { path: '/chat', query: { group: group.id } },
    });
  }
  return items.sort((a, b) => b.ts - a.ts).slice(0, 3);
});

const unread = computed(() => chat.totalUnread);
const pending = computed(() => chat.pendingCount);

function shortTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  if (d.toDateString() === now.toDateString()) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return `${d.getMonth() + 1}/${d.getDate()}`;
}
</script>

<template>
  <div class="app-page home-page">
    <div class="app-main home-wrap">
      <header class="home-top">
        <div class="home-hello">
          <small>{{ dateText }}</small>
          <h1>{{ greeting }}，{{ username }}</h1>
        </div>
        <RouterLink to="/me" class="home-avatar-link" aria-label="我的">
          <AppAvatar :name="username" :avatar="me?.avatar || ''" :size="42" />
        </RouterLink>
      </header>

      <section class="home-hero">
        <img class="home-hero-bg" :src="tapestryCover" alt="" decoding="async">
        <div class="home-hero-shade"></div>
        <div class="home-hero-content">
          <span class="home-pill">趣物 · 本期推荐</span>
          <h2>奶家争霸</h2>
          <p>四门并起，谁与争锋？2–4 人联机阵营策略，一局约 25 分钟。</p>
          <div class="home-hero-actions">
            <RouterLink to="/fun" class="nj-btn nj-btn-light">去看看</RouterLink>
            <RouterLink :to="{ path: '/game', query: { demo: '1' } }" class="nj-btn nj-btn-glass">立即试玩</RouterLink>
          </div>
        </div>
      </section>

      <section class="home-section">
        <div class="home-section-head">
          <h2>快捷入口</h2>
        </div>
        <div class="home-quick">
          <RouterLink to="/fun" class="home-quick-item">
            <span class="q-ic q-fun"><AppIcon name="fun" :size="21" /></span>
            <span>趣物</span>
          </RouterLink>
          <RouterLink to="/chat" class="home-quick-item">
            <span class="q-ic q-chat">
              <AppIcon name="chat" :size="21" />
              <i v-if="unread > 0" class="q-badge">{{ unread > 99 ? '99+' : unread }}</i>
            </span>
            <span>聊天</span>
          </RouterLink>
          <RouterLink to="/chat" class="home-quick-item">
            <span class="q-ic q-friends">
              <AppIcon name="users" :size="21" />
              <i v-if="pending > 0" class="q-badge">{{ pending > 99 ? '99+' : pending }}</i>
            </span>
            <span>好友</span>
          </RouterLink>
          <RouterLink to="/me" class="home-quick-item">
            <span class="q-ic q-me"><AppIcon name="user" :size="21" /></span>
            <span>我的</span>
          </RouterLink>
        </div>
      </section>

      <section class="home-section">
        <div class="home-section-head">
          <h2>最近消息</h2>
          <RouterLink to="/chat" class="home-more">全部 <AppIcon name="right" :size="14" /></RouterLink>
        </div>
        <div v-if="recent.length" class="home-recent">
          <RouterLink v-for="item in recent" :key="item.key" :to="item.to" class="home-recent-item">
            <AppAvatar :name="item.name" :avatar="item.avatar" :size="42" :group="item.type === 'group'" :seed="item.id" :online="item.online" />
            <div class="home-recent-body">
              <b>{{ item.name }}</b>
              <small>{{ item.preview }}</small>
            </div>
            <div class="home-recent-side">
              <time>{{ shortTime(item.ts) }}</time>
              <i v-if="item.unread" class="home-unread">{{ item.unread > 99 ? '99+' : item.unread }}</i>
            </div>
          </RouterLink>
        </div>
        <div v-else class="home-recent home-recent-empty">
          <span class="empty-ic"><AppIcon name="inbox" :size="22" /></span>
          <p>还没有消息，去「聊天」找朋友打个招呼吧。</p>
          <RouterLink to="/chat" class="nj-btn nj-btn-soft nj-btn-sm">打开聊天</RouterLink>
        </div>
      </section>

      <footer class="app-foot">奶家世界 · 小圈子里的趣物与游戏</footer>
    </div>
    <TabBar />
  </div>
</template>
