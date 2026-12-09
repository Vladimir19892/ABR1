import { AuthUser, BackendNotificationPrefs, LanguageCode } from '../types/abr1';

let csrfTokenMemory: string | null = null;
let nativeSessionTokenMemory: string | null = null;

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

export function setMemoryCsrfToken(token: string | null): void {
  csrfTokenMemory = token;
}

export function getMemoryCsrfToken(): string | null {
  return csrfTokenMemory;
}

export function setMemorySessionToken(token: string | null): void {
  nativeSessionTokenMemory = token;
}

export function clearMemoryAuthTokens(): void {
  csrfTokenMemory = null;
  nativeSessionTokenMemory = null;
}

export function isNativeApkShell(): boolean {
  if (typeof window === 'undefined') return false;
  const origin = window.location?.origin ?? '';
  const protocol = window.location?.protocol ?? '';
  if (
    protocol === 'capacitor:' ||
    protocol === 'file:' ||
    origin === 'https://localhost' ||
    origin === 'http://localhost' ||
    origin === 'capacitor://localhost' ||
    origin === 'https://appassets.androidplatform.net'
  ) {
    return true;
  }
  const win = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean };
  };
  return Boolean(win.Capacitor?.isNativePlatform?.());
}

export function resolveApiUrl(path: string, baseOverride?: string): string {
  const rawBase =
    baseOverride ??
    ((import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL ??
      '/api/v1');
  const trimmedBase = rawBase.trim().replace(/\/+$/, '') || '/api/v1';

  if (/^https?:\/\//i.test(path)) {
    return path;
  }

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;

  if (trimmedBase === '/api/v1') {
    return normalizedPath;
  }

  if (trimmedBase.endsWith('/api/v1')) {
    const suffix = normalizedPath.startsWith('/api/v1')
      ? normalizedPath.slice('/api/v1'.length)
      : normalizedPath;
    return `${trimmedBase}${suffix}`;
  }

  return `${trimmedBase}${normalizedPath}`;
}

export function getNativeApkAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  if (isNativeApkShell()) {
    headers['X-Client-Platform'] = 'android-apk';
    if (nativeSessionTokenMemory) {
      headers.Authorization = `Bearer ${nativeSessionTokenMemory}`;
    }
  }
  return headers;
}

export async function apiRequest<T>(
  path: string,
  init: RequestInit = {}
): Promise<ApiResponse<T>> {
  const method = (init.method ?? 'GET').toUpperCase();
  const headers = new Headers(init.headers ?? {});
  headers.set('Accept', 'application/json');

  const apkHeaders = getNativeApkAuthHeaders();
  for (const [k, v] of Object.entries(apkHeaders)) {
    if (!headers.has(k)) headers.set(k, v);
  }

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
    const response = await fetch(resolveApiUrl(path), {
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
  sessionToken?: string | null;
  expiresAt?: string;
}

export async function fetchAuthSession(): Promise<ApiResponse<SessionData>> {
  const res = await apiRequest<SessionData>('/api/v1/auth/session', { method: 'GET' });
  if (res.ok) {
    setMemoryCsrfToken(res.data.authenticated ? res.data.csrfToken : null);
    if (!res.data.authenticated) {
      setMemorySessionToken(null);
    }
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
    if (res.data.sessionToken && isNativeApkShell()) {
      setMemorySessionToken(res.data.sessionToken);
    }
  }
  return res;
}

export async function logoutAccount(): Promise<ApiResponse<{ loggedOut: boolean }>> {
  const res = await apiRequest<{ loggedOut: boolean }>('/api/v1/auth/logout', {
    method: 'POST',
    body: JSON.stringify({}),
  });
  clearMemoryAuthTokens();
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
    sessionToken?: string;
    expiresAt: string;
  }>
> {
  const res = await apiRequest<{
    passwordChanged: boolean;
    revokedSessionsCount: number;
    csrfToken: string;
    sessionToken?: string;
    expiresAt: string;
  }>('/api/v1/auth/change-password', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.ok) {
    setMemoryCsrfToken(res.data.csrfToken);
    if (res.data.sessionToken && isNativeApkShell()) {
      setMemorySessionToken(res.data.sessionToken);
    }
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
    sessionToken?: string;
    expiresAt: string;
  }>
> {
  const res = await apiRequest<{
    activated: boolean;
    authenticated: boolean;
    user: AuthUser;
    csrfToken: string;
    sessionToken?: string;
    expiresAt: string;
  }>('/api/v1/auth/activate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.ok && res.data.authenticated) {
    setMemoryCsrfToken(res.data.csrfToken);
    if (res.data.sessionToken && isNativeApkShell()) {
      setMemorySessionToken(res.data.sessionToken);
    }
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
    clearMemoryAuthTokens();
  }
  return res;
}

export async function updateMyProfile(payload: {
  legalOriginalName?: string;
  phone?: string | null;
  preferredLanguage?: LanguageCode;
}): Promise<ApiResponse<{ user: AuthUser }>> {
  return apiRequest<{ user: AuthUser }>('/api/v1/me', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function updateMyNotificationPrefs(
  payload: Partial<BackendNotificationPrefs>
): Promise<ApiResponse<{ notificationPrefs: BackendNotificationPrefs; user: AuthUser }>> {
  return apiRequest<{ notificationPrefs: BackendNotificationPrefs; user: AuthUser }>(
    '/api/v1/me/notifications',
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}
