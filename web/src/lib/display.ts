export interface NamedUser {
  username: string;
  nickname?: string | null;
}

/** 对外展示名：优先昵称，没有昵称时回退为账号。 */
export function displayName(user: NamedUser | null | undefined, fallback = ''): string {
  if (!user) return fallback;
  const nickname = (user.nickname || '').trim();
  return nickname || (user.username || '').trim() || fallback;
}
