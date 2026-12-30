export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

interface ApiOptions {
  method?: string;
  body?: unknown;
}

/** 统一的 JSON 请求封装：同源 Cookie、错误信息提取、状态码保留。 */
export async function api<T = unknown>(path: string, options: ApiOptions = {}): Promise<T> {
  const { method = 'GET', body } = options;
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, '无法连接服务器，请确认服务仍在运行。');
  }
  let data: Record<string, unknown> = {};
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    /* 空响应 */
  }
  if (!response.ok) {
    throw new ApiError(response.status, String(data.error || '操作失败，请稍后重试。'));
  }
  return data as T;
}

/** 校验登录后的回跳地址，只接受站内相对路径。 */
export function safeNext(raw: unknown, fallback = '/'): string {
  const value = typeof raw === 'string' ? raw : '';
  if (!value || !value.startsWith('/') || value.startsWith('//')) return fallback;
  if (value.startsWith('/login') || value.startsWith('/register')) return fallback;
  return value;
}
