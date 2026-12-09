import type { Env } from '../types';
import { getClientIp, generateOpaqueToken, sha256Hex, timingSafeEqual } from './crypto';

const REMEMBER_ME_TTL_SECONDS = 14 * 24 * 60 * 60; // 14 days
const SHORT_SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 hours
const ACTIVITY_TOUCH_INTERVAL_MS = 60 * 1000;

const NATIVE_APK_ALLOWED_ORIGINS = new Set([
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
  'https://appassets.androidplatform.net',
]);

export interface ActiveSession {
  id: string;
  personId: string;
  csrfTokenHash: string;
  expiresAt: string;
  lastActivityAt: string;
}

export interface SessionResolution {
  session: ActiveSession | null;
  shouldClearCookie: boolean;
}

export function isSecureTransport(request: Request, env: Partial<Env>): boolean {
  const url = new URL(request.url);
  if (url.protocol === 'https:') return true;
  const fwdProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (fwdProto === 'https') return true;
  if (env.APP_ENV === 'local') {
    const origin = request.headers.get('origin')?.trim().toLowerCase();
    if (origin?.startsWith('https://')) return true;
  }
  return env.APP_ENV === 'staging' || env.APP_ENV === 'production';
}

export function getSessionCookieName(request: Request, env: Partial<Env>): string {
  return isSecureTransport(request, env) ? '__Host-abr1_session' : 'abr1_session';
}

export function parseSessionCookie(request: Request, env: Partial<Env>): string | null {
  const rawHeader = request.headers.get('cookie');
  if (!rawHeader) return null;

  const expectedName = getSessionCookieName(request, env);
  const parts = rawHeader.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const name = part.slice(0, eqIdx).trim();
    if (name === expectedName || name === '__Host-abr1_session' || name === 'abr1_session') {
      const val = part.slice(eqIdx + 1).trim();
      if (val) return decodeURIComponent(val);
    }
  }
  return null;
}

export function parseBearerSessionToken(request: Request): string | null {
  const authHeader = request.headers.get('authorization');
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  return token.length >= 16 ? token : null;
}

function getConfiguredAllowedOrigins(env?: Partial<Env>): Set<string> {
  const out = new Set<string>(NATIVE_APK_ALLOWED_ORIGINS);
  const raw = env?.ALLOWED_ORIGINS ?? '';
  for (const item of raw.split(',')) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    try {
      out.add(new URL(trimmed).origin);
    } catch {
      // Ignore malformed origin entries
    }
  }
  return out;
}

function isLocalLoopbackOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '10.0.2.2'
    );
  } catch {
    return false;
  }
}

export function isNativeWebViewOrigin(request: Request): boolean {
  const origin = request.headers.get('origin')?.trim() ?? '';
  if (NATIVE_APK_ALLOWED_ORIGINS.has(origin)) {
    return true;
  }
  const clientPlatform = request.headers.get('x-client-platform')?.trim().toLowerCase();
  if (clientPlatform === 'android-apk') {
    // Allow bearer handoff for native Android APK clients whether Origin is Capacitor localhost or absent.
    return !origin || NATIVE_APK_ALLOWED_ORIGINS.has(origin) || isLocalLoopbackOrigin(origin);
  }
  return false;
}

function getEffectiveRequestOrigins(request: Request, env?: Partial<Env>): Set<string> {
  const url = new URL(request.url);
  const origins = new Set<string>([url.origin]);

  for (const allowed of getConfiguredAllowedOrigins(env)) {
    origins.add(allowed);
  }

  if (env?.APP_ENV !== 'local') {
    return origins;
  }

  const host = request.headers.get('host')?.trim();
  const fwdHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();

  if (host) {
    origins.add(`http://${host}`);
    origins.add(`https://${host}`);
  }
  if (fwdHost) {
    origins.add(`http://${fwdHost}`);
    origins.add(`https://${fwdHost}`);
  }

  const secFetchSite = request.headers.get('sec-fetch-site')?.trim().toLowerCase();
  const originHeader = request.headers.get('origin')?.trim();
  if (secFetchSite === 'same-origin' && originHeader) {
    origins.add(originHeader);
  }
  if (originHeader && isLocalLoopbackOrigin(originHeader)) {
    origins.add(originHeader);
  }
  return origins;
}

export function getAllowedCorsOrigin(request: Request, env?: Partial<Env>): string | null {
  const origin = request.headers.get('origin')?.trim();
  if (!origin) return null;
  const allowedOrigins = getEffectiveRequestOrigins(request, env);
  return allowedOrigins.has(origin) ? origin : null;
}

function isCrossOriginAllowedClient(request: Request, env?: Partial<Env>): boolean {
  const origin = request.headers.get('origin')?.trim();
  if (!origin) return false;
  const url = new URL(request.url);
  if (origin === url.origin) return false;
  const allowed = getAllowedCorsOrigin(request, env);
  if (!allowed) return false;
  // Cross-origin Capacitor/APK/custom origins need SameSite=None over HTTPS.
  return NATIVE_APK_ALLOWED_ORIGINS.has(origin) || getConfiguredAllowedOrigins(env).has(origin);
}

export function buildSetSessionCookie(
  request: Request,
  env: Partial<Env>,
  rawToken: string,
  ttlSeconds: number
): string {
  const secure = isSecureTransport(request, env);
  const name = getSessionCookieName(request, env);
  const useSameSiteNone =
    secure && (env.APP_ENV === 'local' || isCrossOriginAllowedClient(request, env));
  const sameSite = useSameSiteNone ? 'SameSite=None' : 'SameSite=Lax';
  const attrs = [
    `${name}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    sameSite,
    `Max-Age=${ttlSeconds}`,
  ];
  if (secure) {
    attrs.push('Secure');
    if (useSameSiteNone) {
      attrs.push('Partitioned');
    }
  }
  return attrs.join('; ');
}

export function buildClearSessionCookie(request: Request, env: Partial<Env>): string {
  const secure = isSecureTransport(request, env);
  const name = getSessionCookieName(request, env);
  const useSameSiteNone =
    secure && (env.APP_ENV === 'local' || isCrossOriginAllowedClient(request, env));
  const sameSite = useSameSiteNone ? 'SameSite=None' : 'SameSite=Lax';
  const attrs = [
    `${name}=`,
    'Path=/',
    'HttpOnly',
    sameSite,
    'Max-Age=0',
  ];
  if (secure) {
    attrs.push('Secure');
    if (useSameSiteNone) {
      attrs.push('Partitioned');
    }
  }
  return attrs.join('; ');
}

export async function createSession(
  env: Env,
  request: Request,
  personId: string,
  rememberMe = true
): Promise<{
  sessionId: string;
  rawSessionToken: string;
  rawCsrfToken: string;
  ttlSeconds: number;
  expiresAt: string;
}> {
  const sessionId = crypto.randomUUID();
  const rawSessionToken = generateOpaqueToken(32);
  const rawCsrfToken = generateOpaqueToken(32);
  const [tokenHash, csrfTokenHash, ipHash] = await Promise.all([
    sha256Hex(rawSessionToken),
    sha256Hex(rawCsrfToken),
    sha256Hex(getClientIp(request)),
  ]);

  const ttlSeconds = rememberMe ? REMEMBER_ME_TTL_SECONDS : SHORT_SESSION_TTL_SECONDS;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + ttlSeconds * 1000).toISOString();
  const userAgent = (request.headers.get('user-agent') || '').slice(0, 256) || null;

  await env.DB.prepare(
    `INSERT INTO sessions (
       id, person_id, token_hash, csrf_token_hash, ip_hash, user_agent,
       remember_me, created_at, last_activity_at, expires_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      sessionId,
      personId,
      tokenHash,
      csrfTokenHash,
      ipHash,
      userAgent,
      rememberMe ? 1 : 0,
      nowIso,
      nowIso,
      expiresAt
    )
    .run();

  return {
    sessionId,
    rawSessionToken,
    rawCsrfToken,
    ttlSeconds,
    expiresAt,
  };
}

export async function resolveSession(request: Request, env: Env): Promise<SessionResolution> {
  const rawCookieToken = parseSessionCookie(request, env);
  const rawBearerToken = rawCookieToken ? null : parseBearerSessionToken(request);
  const rawToken = rawCookieToken ?? rawBearerToken;
  if (!rawToken) {
    return { session: null, shouldClearCookie: false };
  }

  const tokenHash = await sha256Hex(rawToken);
  const row = await env.DB.prepare(
    `SELECT s.id, s.person_id, s.csrf_token_hash, s.remember_me, s.expires_at, s.last_activity_at, s.revoked_at, p.status AS person_status
     FROM sessions s
     INNER JOIN people p ON p.id = s.person_id
     WHERE s.token_hash = ?
     LIMIT 1`
  )
    .bind(tokenHash)
    .first<{
      id: string;
      person_id: string;
      csrf_token_hash: string;
      remember_me: number;
      expires_at: string;
      last_activity_at: string;
      revoked_at: string | null;
      person_status: string;
    }>();

  if (!row) {
    return { session: null, shouldClearCookie: Boolean(rawCookieToken) };
  }

  const nowMs = Date.now();
  const expiresMs = Date.parse(row.expires_at);
  if (
    row.revoked_at !== null ||
    row.person_status !== 'active' ||
    !Number.isFinite(expiresMs) ||
    expiresMs <= nowMs
  ) {
    return { session: null, shouldClearCookie: Boolean(rawCookieToken) };
  }

  const lastActivityMs = Date.parse(row.last_activity_at);
  let lastActivityAt = row.last_activity_at;
  let expiresAt = row.expires_at;
  const remainingMs = expiresMs - nowMs;
  const slidingThresholdMs = Math.floor((REMEMBER_ME_TTL_SECONDS * 1000) / 2);
  const shouldExtend = row.remember_me === 1 && remainingMs < slidingThresholdMs;
  const shouldTouchActivity =
    !Number.isFinite(lastActivityMs) || nowMs - lastActivityMs >= ACTIVITY_TOUCH_INTERVAL_MS;

  if (shouldExtend || shouldTouchActivity) {
    lastActivityAt = new Date(nowMs).toISOString();
    if (shouldExtend) {
      expiresAt = new Date(nowMs + REMEMBER_ME_TTL_SECONDS * 1000).toISOString();
    }
    await env.DB.prepare('UPDATE sessions SET last_activity_at = ?, expires_at = ? WHERE id = ?')
      .bind(lastActivityAt, expiresAt, row.id)
      .run();
  }

  return {
    session: {
      id: row.id,
      personId: row.person_id,
      csrfTokenHash: row.csrf_token_hash,
      expiresAt,
      lastActivityAt,
    },
    shouldClearCookie: false,
  };
}

export async function revokeSessionById(
  env: Env,
  sessionId: string,
  reason: string
): Promise<void> {
  const nowIso = new Date().toISOString();
  await env.DB.prepare(
    'UPDATE sessions SET revoked_at = ?, revoked_reason = ? WHERE id = ? AND revoked_at IS NULL'
  )
    .bind(nowIso, reason, sessionId)
    .run();
}

export async function revokeAllPersonSessions(
  env: Env,
  personId: string,
  reason: string
): Promise<number> {
  const nowIso = new Date().toISOString();
  const res = await env.DB.prepare(
    'UPDATE sessions SET revoked_at = ?, revoked_reason = ? WHERE person_id = ? AND revoked_at IS NULL'
  )
    .bind(nowIso, reason, personId)
    .run();
  return Number(res.meta?.changes ?? 0);
}

export function isSameOriginAllowed(request: Request, env?: Partial<Env>): boolean {
  const allowedOrigins = getEffectiveRequestOrigins(request, env);
  const origin = request.headers.get('origin')?.trim();
  if (origin) {
    return allowedOrigins.has(origin);
  }
  const referer = request.headers.get('referer')?.trim();
  if (referer) {
    try {
      return allowedOrigins.has(new URL(referer).origin);
    } catch {
      return false;
    }
  }
  // Requests without Origin/Referer (e.g. direct API clients/CLI tests) are checked by CSRF token when authenticated.
  return true;
}

export async function verifyCsrfForSession(
  request: Request,
  session: ActiveSession,
  env?: Partial<Env>
): Promise<boolean> {
  if (!isSameOriginAllowed(request, env)) {
    return false;
  }
  const headerToken = request.headers.get('x-csrf-token');
  if (!headerToken || !headerToken.trim()) {
    return false;
  }
  const candidateHash = await sha256Hex(headerToken.trim());
  return timingSafeEqual(candidateHash, session.csrfTokenHash);
}
