export class HttpError extends Error {
  readonly status: number;
  readonly code?: string;
  /** 随响应体一起返回的额外字段（与 { error } 合并），如锁定剩余秒数、剩余尝试次数。 */
  readonly details?: Record<string, unknown>;

  constructor(status: number, message: string, code?: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message: string) => new HttpError(400, message);
export const unauthorized = (message = '请先注册并登录。') => new HttpError(401, message);
export const forbidden = (message: string) => new HttpError(403, message);
export const notFound = (message: string) => new HttpError(404, message);
export const conflict = (message: string) => new HttpError(409, message);
export const tooMany = (message: string, details?: Record<string, unknown>) =>
  new HttpError(429, message, undefined, details);
