import { AuthUser } from '../types/abr1';

export interface ApiMeta {
  requestId: string;
  timestamp: string;
  environment?: string;
}

export interface ApiErrorPayload {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export type ApiResponse<T> =
  | { ok: true; status: number; data: T; meta?: ApiMeta }
  | { ok: false; status: number; code: string; message: string; details?: Record<string, unknown> };

let csrfTokenMemory: string | null = null;

export function setMemoryCsrfToken(token: string | null): void {
  csrfTokenMemory = token;
}

export function getMemoryCsrfToken(): string | null {
  return csrfTokenMemory;
}

export async function apiRequest<T>(
  path: string,
  init: RequestInit = {}
): Promise<ApiResponse<T>> {
  const method = (init.method ?? 'GET').toUpperCase();
  const headers = new Headers(init.headers ?? {});
  headers.set('Accept', 'application/json');

  if (
    init.body !== undefined &&
    !(init.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }

  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && csrfTokenMemory) {
    headers.set('X-CSRF-Token', csrfTokenMemory);
  }

  try {
    const response = await fetch(path, {
      ...init,
      method,
      headers,
      credentials: 'include',
    });

    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        status: response.status,
        code: 'NON_JSON_RESPONSE',
        message: 'API returned a non-JSON response.',
      };
    }

    const payload = (await response.json()) as {
      ok?: boolean;
      data?: T;
      error?: ApiErrorPayload;
      meta?: ApiMeta;
    };

    if (response.ok && payload.ok && payload.data !== undefined) {
      return {
        ok: true,
        status: response.status,
        data: payload.data,
        meta: payload.meta,
      };
    }

    return {
      ok: false,
      status: response.status,
      code: payload.error?.code ?? 'REQUEST_FAILED',
      message: payload.error?.message ?? 'Request failed.',
      details: payload.error?.details,
    };
  } catch {
    return {
      ok: false,
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'Unable to reach server.',
    };
  }
}

export interface SessionData {
  authenticated: boolean;
  user: AuthUser | null;
  csrfToken: string | null;
  expiresAt?: string;
}

export async function fetchAuthSession(): Promise<ApiResponse<SessionData>> {
  const res = await apiRequest<SessionData>('/api/v1/auth/session', { method: 'GET' });
  if (res.ok) {
    setMemoryCsrfToken(res.data.authenticated ? res.data.csrfToken : null);
  }
  return res;
}

export async function loginAccount(payload: {
  identifier: string;
  password: string;
  rememberMe: boolean;
}): Promise<ApiResponse<SessionData>> {
  const res = await apiRequest<SessionData>('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.ok && res.data.authenticated) {
    setMemoryCsrfToken(res.data.csrfToken);
  }
  return res;
}

export async function logoutAccount(): Promise<ApiResponse<{ loggedOut: boolean }>> {
  const res = await apiRequest<{ loggedOut: boolean }>('/api/v1/auth/logout', {
    method: 'POST',
    body: JSON.stringify({}),
  });
  setMemoryCsrfToken(null);
  return res;
}

export async function changeAccountPassword(payload: {
  currentPassword: string;
  newPassword: string;
}): Promise<
  ApiResponse<{
    passwordChanged: boolean;
    revokedSessionsCount: number;
    csrfToken: string;
    expiresAt: string;
  }>
> {
  const res = await apiRequest<{
    passwordChanged: boolean;
    revokedSessionsCount: number;
    csrfToken: string;
    expiresAt: string;
  }>('/api/v1/auth/change-password', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.ok) {
    setMemoryCsrfToken(res.data.csrfToken);
  }
  return res;
}

export async function activateAccount(payload: {
  identifier: string;
  token: string;
  newPassword: string;
}): Promise<
  ApiResponse<{
    activated: boolean;
    authenticated: boolean;
    user: AuthUser;
    csrfToken: string;
    expiresAt: string;
  }>
> {
  const res = await apiRequest<{
    activated: boolean;
    authenticated: boolean;
    user: AuthUser;
    csrfToken: string;
    expiresAt: string;
  }>('/api/v1/auth/activate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.ok && res.data.authenticated) {
    setMemoryCsrfToken(res.data.csrfToken);
  }
  return res;
}

export async function requestAccountRecovery(identifier: string): Promise<
  ApiResponse<{ accepted: boolean; managerMediated: boolean }>
> {
  return apiRequest<{ accepted: boolean; managerMediated: boolean }>('/api/v1/auth/recovery', {
    method: 'POST',
    body: JSON.stringify({ mode: 'request', identifier }),
  });
}

export async function completeAccountRecovery(payload: {
  identifier: string;
  token: string;
  newPassword: string;
}): Promise<ApiResponse<{ recovered: boolean; sessionsRevoked: boolean }>> {
  const res = await apiRequest<{ recovered: boolean; sessionsRevoked: boolean }>(
    '/api/v1/auth/recovery',
    {
      method: 'POST',
      body: JSON.stringify({ mode: 'complete', ...payload }),
    }
  );
  if (res.ok) {
    setMemoryCsrfToken(null);
  }
  return res;
}
