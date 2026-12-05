import type { Env } from '../types';

export const AUTH_LOCK_POLICY = {
  maxConsecutiveFailures: 5,
  accountLockDurationSeconds: 15 * 60, // 15 minutes
  ipLoginWindowSeconds: 15 * 60,
  ipLoginMaxAttempts: 25,
  acctRateWindowSeconds: 15 * 60,
  acctRateMaxAttempts: 5,
  tokenWindowSeconds: 15 * 60,
  tokenMaxAttempts: 10,
} as const;

interface RateLimitRow {
  key: string;
  window_started_at: string;
  attempt_count: number;
  blocked_until: string | null;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export async function checkRateLimit(
  env: Env,
  key: string,
  windowSeconds: number,
  maxAttempts: number
): Promise<RateLimitCheckResult> {
  const nowMs = Date.now();
  const row = await env.DB.prepare(
    'SELECT key, window_started_at, attempt_count, blocked_until FROM auth_rate_limits WHERE key = ? LIMIT 1'
  )
    .bind(key)
    .first<RateLimitRow>();

  if (!row) {
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (row.blocked_until) {
    const blockedMs = Date.parse(row.blocked_until);
    if (Number.isFinite(blockedMs) && blockedMs > nowMs) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((blockedMs - nowMs) / 1000)),
      };
    }
  }

  const windowStartMs = Date.parse(row.window_started_at);
  if (!Number.isFinite(windowStartMs) || nowMs - windowStartMs >= windowSeconds * 1000) {
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (row.attempt_count >= maxAttempts) {
    const retryAfter = Math.max(
      1,
      Math.ceil((windowStartMs + windowSeconds * 1000 - nowMs) / 1000)
    );
    return { allowed: false, retryAfterSeconds: retryAfter };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export async function recordRateLimitHit(
  env: Env,
  key: string,
  windowSeconds: number,
  maxAttempts: number,
  lockDurationSeconds: number
): Promise<{ attemptCount: number; blockedUntil: string | null }> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const windowCutoffIso = new Date(nowMs - windowSeconds * 1000).toISOString();
  const lockUntilIso = new Date(nowMs + lockDurationSeconds * 1000).toISOString();
  const initialBlockedUntil = maxAttempts <= 1 ? lockUntilIso : null;

  const row = await env.DB.prepare(
    `INSERT INTO auth_rate_limits (key, window_started_at, attempt_count, blocked_until, updated_at)
     VALUES (?, ?, 1, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       window_started_at = CASE
         WHEN (
           julianday(auth_rate_limits.window_started_at) IS NULL
           OR julianday(auth_rate_limits.window_started_at) <= julianday(?)
         ) AND (
           auth_rate_limits.blocked_until IS NULL
           OR julianday(auth_rate_limits.blocked_until) IS NULL
           OR julianday(auth_rate_limits.blocked_until) <= julianday(?)
         )
         THEN excluded.window_started_at
         ELSE auth_rate_limits.window_started_at
       END,
       attempt_count = CASE
         WHEN (
           julianday(auth_rate_limits.window_started_at) IS NULL
           OR julianday(auth_rate_limits.window_started_at) <= julianday(?)
         ) AND (
           auth_rate_limits.blocked_until IS NULL
           OR julianday(auth_rate_limits.blocked_until) IS NULL
           OR julianday(auth_rate_limits.blocked_until) <= julianday(?)
         )
         THEN 1
         ELSE auth_rate_limits.attempt_count + 1
       END,
       blocked_until = CASE
         WHEN (
           julianday(auth_rate_limits.window_started_at) IS NULL
           OR julianday(auth_rate_limits.window_started_at) <= julianday(?)
         ) AND (
           auth_rate_limits.blocked_until IS NULL
           OR julianday(auth_rate_limits.blocked_until) IS NULL
           OR julianday(auth_rate_limits.blocked_until) <= julianday(?)
         )
         THEN excluded.blocked_until
         WHEN auth_rate_limits.attempt_count + 1 >= ? THEN ?
         WHEN auth_rate_limits.blocked_until IS NOT NULL
           AND julianday(auth_rate_limits.blocked_until) > julianday(?)
         THEN auth_rate_limits.blocked_until
         ELSE NULL
       END,
       updated_at = excluded.updated_at
     RETURNING attempt_count, blocked_until`
  )
    .bind(
      key,
      nowIso,
      initialBlockedUntil,
      nowIso,
      windowCutoffIso,
      nowIso,
      windowCutoffIso,
      nowIso,
      windowCutoffIso,
      nowIso,
      maxAttempts,
      lockUntilIso,
      nowIso
    )
    .first<{ attempt_count: number; blocked_until: string | null }>();

  return {
    attemptCount: Number(row?.attempt_count ?? 1),
    blockedUntil: row?.blocked_until ?? initialBlockedUntil,
  };
}

export async function clearRateLimit(env: Env, key: string): Promise<void> {
  await env.DB.prepare('DELETE FROM auth_rate_limits WHERE key = ?').bind(key).run();
}
