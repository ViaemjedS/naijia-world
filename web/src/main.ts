import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import { router } from './router';
import { prefetchGameRuntime, prefetchPath } from './lib/prefetch';

createApp(App).use(createPinia()).use(router).mount('#app');

// 指针移到 / 触摸站内链接时立刻预取目标页面分包，让「点一下」零等待
function handleIntent(event: Event): void {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const anchor = target.closest('a[href]');
  if (!(anchor instanceof HTMLAnchorElement)) return;
  if (anchor.target && anchor.target !== '_self') return;
  const url = new URL(anchor.href, window.location.href);
  if (url.origin !== window.location.origin) return;
  prefetchPath(url.pathname);
  if (url.pathname === '/game') prefetchGameRuntime();
}
window.addEventListener('pointerover', handleIntent, { passive: true });
window.addEventListener('touchstart', handleIntent, { passive: true });
window.addEventListener('pointerdown', handleIntent, { passive: true });
