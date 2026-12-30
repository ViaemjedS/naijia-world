import { prisma } from '../prisma.js';
import { badRequest } from '../lib/errors.js';

const GUEST_ENABLED_KEY = 'guest_entry_enabled';

export interface SiteSettings {
  /** 是否允许访客身份进入（登录页显示入口 + 接口接受创建访客）。 */
  guestEnabled: boolean;
}

let cache: SiteSettings | null = null;
let loading: Promise<SiteSettings> | null = null;

async function loadSettings(): Promise<SiteSettings> {
  const row = await prisma.appSetting.findUnique({ where: { key: GUEST_ENABLED_KEY } });
  // 没有配置记录时默认允许访客进入，保持升级前后的行为一致
  const guestEnabled = row ? row.value !== 'false' : true;
  cache = { guestEnabled };
  return cache;
}

/** 读取站点开关；首次访问查库，之后走内存缓存（管理后台修改后立即更新缓存）。 */
export async function getSiteSettings(): Promise<SiteSettings> {
  if (cache) return cache;
  if (!loading) {
    loading = loadSettings().finally(() => {
      loading = null;
    });
  }
  return loading;
}

export async function isGuestEntryEnabled(): Promise<boolean> {
  return (await getSiteSettings()).guestEnabled;
}

/** 仅更新开关本身并刷新缓存；关闭时的访客账号清理由调用方（adminService）负责。 */
export async function saveGuestEntryEnabled(enabled: boolean): Promise<SiteSettings> {
  if (typeof enabled !== 'boolean') throw badRequest('开关参数不正确。');
  const value = enabled ? 'true' : 'false';
  await prisma.appSetting.upsert({
    where: { key: GUEST_ENABLED_KEY },
    update: { value },
    create: { key: GUEST_ENABLED_KEY, value },
  });
  cache = { guestEnabled: enabled };
  return cache;
}

/** 清除内存缓存（测试或异常恢复用；下次读取会重新查库）。 */
export function invalidateSettingsCache(): void {
  cache = null;
}
