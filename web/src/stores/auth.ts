import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { api } from '../api/http';

export interface AuthUser {
  id: string;
  username: string;
  nickname: string;
  isGuest: boolean;
}

export const useAuthStore = defineStore('auth', () => {
  const user = ref<AuthUser | null>(null);
  const ready = ref(false);
  let inflight: Promise<void> | null = null;

  const isLoggedIn = computed(() => Boolean(user.value));

  async function fetchMe(force = false): Promise<void> {
    if (ready.value && !force) return;
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        const data = await api<{ user: AuthUser | null }>('/api/auth/me');
        user.value = data.user ?? null;
      } catch {
        user.value = null;
      } finally {
        ready.value = true;
        inflight = null;
      }
    })();
    return inflight;
  }

  async function login(username: string, password: string): Promise<AuthUser> {
    const data = await api<{ user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: { username, password },
    });
    user.value = data.user;
    ready.value = true;
    return data.user;
  }

  async function register(payload: { username: string; nickname: string; password: string; inviteCode: string }): Promise<AuthUser> {
    const data = await api<{ user: AuthUser }>('/api/auth/register', {
      method: 'POST',
      body: payload,
    });
    user.value = data.user;
    ready.value = true;
    return data.user;
  }

  /** 以访客身份进入：无需注册，服务端创建临时账号并签发会话。 */
  async function guest(): Promise<AuthUser> {
    const data = await api<{ user: AuthUser }>('/api/auth/guest', {
      method: 'POST',
      body: {},
    });
    user.value = data.user;
    ready.value = true;
    return data.user;
  }

  async function logout(): Promise<void> {
    try {
      await api('/api/auth/logout', { method: 'POST', body: {} });
    } catch {
      /* 忽略退出接口失败，本地仍清空状态 */
    }
    user.value = null;
  }

  return { user, ready, isLoggedIn, fetchMe, login, register, guest, logout };
});
