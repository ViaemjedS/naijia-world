import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';
import { useAuthStore } from './stores/auth';
import { safeNext } from './api/http';

const routes: RouteRecordRaw[] = [
  {
    path: '/',
    name: 'home',
    component: () => import('./pages/HomePage.vue'),
    meta: { tab: 'home', title: '首页 · 奶家世界' },
  },
  {
    path: '/fun',
    name: 'fun',
    component: () => import('./pages/FunPage.vue'),
    meta: { tab: 'fun', title: '趣物 · 奶家世界' },
  },
  {
    path: '/song',
    name: 'song',
    component: () => import('./pages/SongPage.vue'),
    meta: { tab: 'fun', title: '奶歌 · 奶家世界' },
  },
  {
    path: '/chat',
    name: 'chat',
    component: () => import('./pages/ChatPage.vue'),
    meta: { tab: 'chat', title: '聊天 · 奶家世界' },
  },
  {
    path: '/notifications',
    name: 'notifications',
    component: () => import('./pages/NotificationsPage.vue'),
    meta: { tab: 'notify', title: '通知 · 奶家世界' },
  },
  {
    path: '/me',
    name: 'me',
    component: () => import('./pages/MePage.vue'),
    meta: { tab: 'me', title: '我的 · 奶家世界' },
  },
  {
    path: '/game',
    name: 'game',
    component: () => import('./pages/GamePage.vue'),
    meta: { title: '奶家争霸 · 奶家世界' },
  },
  {
    path: '/login',
    name: 'login',
    component: () => import('./pages/LoginPage.vue'),
    meta: { public: true, auth: true, title: '领主登录 · 奶家世界' },
  },
  {
    path: '/register',
    name: 'register',
    component: () => import('./pages/RegisterPage.vue'),
    meta: { public: true, auth: true, title: '领主登记 · 奶家世界' },
  },
  {
    path: '/admin',
    name: 'admin',
    component: () => import('./pages/AdminPage.vue'),
    meta: { public: true, admin: true, title: '管理后台 · 奶家世界' },
  },
  // 兼容旧版地址
  { path: '/index.html', redirect: (to) => ({ path: '/', query: to.query, hash: to.hash }) },
  { path: '/game.html', redirect: (to) => ({ path: '/game', query: to.query, hash: to.hash }) },
  { path: '/song.html', redirect: (to) => ({ path: '/song', query: to.query, hash: to.hash }) },
  { path: '/social', redirect: (to) => ({ path: '/chat', query: to.query, hash: to.hash }) },
  { path: '/social.html', redirect: (to) => ({ path: '/chat', query: to.query, hash: to.hash }) },
  { path: '/login.html', redirect: (to) => ({ path: '/login', query: to.query, hash: to.hash }) },
  { path: '/register.html', redirect: (to) => ({ path: '/register', query: to.query, hash: to.hash }) },
  { path: '/admin.html', redirect: (to) => ({ path: '/admin', query: to.query, hash: to.hash }) },
  { path: '/:pathMatch(.*)*', redirect: '/' },
];

export const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior(to, _from, saved) {
    if (saved) return saved;
    if (to.hash) return { el: to.hash, behavior: 'smooth' };
    return { top: 0 };
  },
});

router.beforeEach(async (to) => {
  // 旧门户邀请链接：/?room=XXXXX 直接进游戏页
  if (to.path === '/' && to.query.room) {
    return { path: '/game', query: to.query, hash: to.hash };
  }
  // 管理后台使用独立的管理员会话，不依赖普通用户登录态
  if (to.meta.admin) return true;
  const auth = useAuthStore();
  if (to.meta.public) {
    await auth.fetchMe();
    if (auth.user) return safeNext(to.query.next);
    return true;
  }
  await auth.fetchMe();
  if (!auth.user) {
    return { path: '/login', query: { next: to.fullPath } };
  }
  return true;
});

router.afterEach((to) => {
  if (typeof to.meta.title === 'string') document.title = to.meta.title;
});
