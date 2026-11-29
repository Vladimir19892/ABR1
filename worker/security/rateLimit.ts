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

  const existing = await env.DB.prepare(
    'SELECT key, window_started_at, attempt_count, blocked_until FROM auth_rate_limits WHERE key = ? LIMIT 1'
  )
    .bind(key)
    .first<RateLimitRow>();

  const windowExpired =
    !existing ||
    !Number.isFinite(Date.parse(existing.window_started_at)) ||
    nowMs - Date.parse(existing.window_started_at) >= windowSeconds * 1000;

  const nextCount = windowExpired ? 1 : existing.attempt_count + 1;
  const nextWindowStart = windowExpired ? nowIso : existing.window_started_at;
  const blockedUntil =
    nextCount >= maxAttempts
      ? new Date(nowMs + lockDurationSeconds * 1000).toISOString()
      : null;

  await env.DB.prepare(
    `INSERT INTO auth_rate_limits (key, window_started_at, attempt_count, blocked_until, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       window_started_at = excluded.window_started_at,
       attempt_count = excluded.attempt_count,
       blocked_until = excluded.blocked_until,
       updated_at = excluded.updated_at`
  )
    .bind(key, nextWindowStart, nextCount, blockedUntil, nowIso)
    .run();

  return { attemptCount: nextCount, blockedUntil };
}

export async function clearRateLimit(env: Env, key: string): Promise<void> {
  await env.DB.prepare('DELETE FROM auth_rate_limits WHERE key = ?').bind(key).run();
}
