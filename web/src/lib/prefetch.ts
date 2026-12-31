import { router } from '../router';

const warmed = new Set<string>();

function warmComponent(loader: unknown): void {
  if (typeof loader !== 'function') return;
  try {
    const result = (loader as () => unknown)();
    if (result && typeof (result as Promise<unknown>).then === 'function') {
      (result as Promise<unknown>).catch(() => undefined);
    }
  } catch {
    /* 预取失败不影响正常导航 */
  }
}

/** 提前加载某个站内路由对应的页面分包（JS + CSS），点击时即可立刻渲染。 */
export function prefetchPath(href: string): void {
  if (!href || typeof window === 'undefined') return;
  let resolved;
  try {
    resolved = router.resolve(href);
  } catch {
    return;
  }
  const key = resolved.path;
  if (!key || warmed.has(key)) return;
  if (resolved.matched.some((record) => record.meta?.admin)) return;
  warmed.add(key);
  for (const record of resolved.matched) {
    for (const component of Object.values(record.components || {})) warmComponent(component);
  }
}

let gameRuntimeWarmed = false;

/** 奶家争霸页挂载时才会动态加载 legacy/game.js（约 80KB）：提前预热，点「进入游戏」不必再等。 */
export function prefetchGameRuntime(): void {
  if (gameRuntimeWarmed || typeof window === 'undefined') return;
  gameRuntimeWarmed = true;
  void import('../legacy/game.js').catch(() => undefined);
}

/** 浏览器空闲时按顺序预取（错峰，避免和当前页面请求抢带宽）。 */
export function prefetchSoon(paths: string[], delay = 500): void {
  if (typeof window === 'undefined') return;
  const run = () => {
    paths.forEach((path, index) => {
      window.setTimeout(() => prefetchPath(path), index * 280);
    });
  };
  const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
  if (typeof idle === 'function') idle(run, { timeout: delay + 1500 });
  else window.setTimeout(run, delay);
}
