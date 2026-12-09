import { parseJsonBody } from '../http/request';
import { ApiHttpError, jsonSuccess } from '../http/response';
import {
  generateOpaqueToken,
  getClientIp,
  normalizeActionToken,
  normalizeEmail,
  sha256Hex,
} from '../security/crypto';
import {
  dummyPasswordVerify,
  hashPassword,
  needsPasswordRehash,
  validatePasswordStrength,
  verifyPassword,
} from '../security/password';
import {
  AUTH_LOCK_POLICY,
  checkRateLimit,
  clearRateLimit,
  recordRateLimitHit,
} from '../security/rateLimit';
import {
  loadActorByPersonId,
  requireApartmentAccess,
  requireAuth,
  type AuthenticatedActor,
} from '../security/rbac';
import {
  buildClearSessionCookie,
  buildSetSessionCookie,
  createSession,
  isNativeWebViewOrigin,
  isSameOriginAllowed,
  resolveSession,
  revokeAllPersonSessions,
  revokeSessionById,
} from '../security/session';
import { writeAuditLog } from '../services/audit';
import type { Env, RequestContext } from '../types';

function toPublicUser(actor: AuthenticatedActor) {
  return {
    personId: actor.personId,
    email: actor.email,
    phone: actor.phone,
    legalOriginalName: actor.legalOriginalName,
    preferredLanguage: actor.preferredLanguage,
    notificationPrefs: actor.notificationPrefs,
    status: actor.status,
    roles: actor.roles,
    apartments: actor.apartments,
  };
}

function assertAllowedMethod(request: Request, allowed: string[]): void {
  if (!allowed.includes(request.method)) {
    throw new ApiHttpError(
      405,
      'METHOD_NOT_ALLOWED',
      `Method ${request.method} is not allowed on ${new URL(request.url).pathname}.`,
      undefined,
      { allow: allowed.join(', ') }
    );
  }
}

export async function handleAuthLogin(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertAllowedMethod(request, ['POST']);
  if (!isSameOriginAllowed(request, env)) {
    throw new ApiHttpError(403, 'ORIGIN_NOT_ALLOWED', 'Cross-origin login requests are rejected.');
  }

  const body = await parseJsonBody<{
    identifier?: string;
    password?: string;
    rememberMe?: boolean;
  }>(request);

  const rawIdentifier = typeof body.identifier === 'string' ? body.identifier : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const emailNormalized = normalizeEmail(rawIdentifier);

  if (!emailNormalized || !password) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Email and password are required.');
  }

  const clientIp = getClientIp(request);
  const [ipHash, emailHash] = await Promise.all([
    sha256Hex(clientIp),
    sha256Hex(emailNormalized),
  ]);

  const ipLimitKey = `login:ip:${ipHash}`;
  const acctLimitKey = `login:acct:${emailHash}`;

  const [ipCheck, acctCheck] = await Promise.all([
    checkRateLimit(
      env,
      ipLimitKey,
      AUTH_LOCK_POLICY.ipLoginWindowSeconds,
      AUTH_LOCK_POLICY.ipLoginMaxAttempts
    ),
    checkRateLimit(
      env,
      acctLimitKey,
      AUTH_LOCK_POLICY.acctRateWindowSeconds,
      AUTH_LOCK_POLICY.acctRateMaxAttempts
    ),
  ]);

  if (!ipCheck.allowed || !acctCheck.allowed) {
    const retryAfter = Math.max(ipCheck.retryAfterSeconds, acctCheck.retryAfterSeconds);
    await writeAuditLog(env, {
      actorPersonId: null,
      action: 'auth.login.rate_limited',
      targetKind: 'auth_identifier',
      targetId: emailHash.slice(0, 16),
      metadata: { ipHashPrefix: ipHash.slice(0, 12), retryAfterSeconds: retryAfter },
      requestId: ctx.requestId,
    });
    throw new ApiHttpError(
      429,
      'TOO_MANY_LOGIN_ATTEMPTS',
      'Too many failed login attempts. Please try again later.',
      { retryAfterSeconds: retryAfter },
      { 'retry-after': String(retryAfter) }
    );
  }

  const person = await env.DB.prepare(
    `SELECT id, status, password_hash, password_algo_version, failed_login_count, locked_until
     FROM people
     WHERE email_normalized = ?
     LIMIT 1`
  )
    .bind(emailNormalized)
    .first<{
      id: string;
      status: string;
      password_hash: string | null;
      password_algo_version: string | null;
      failed_login_count: number;
      locked_until: string | null;
    }>();

  const nowMs = Date.now();

  if (!person || person.status !== 'active' || !person.password_hash) {
    await dummyPasswordVerify(password);
    await Promise.all([
      recordRateLimitHit(
        env,
        ipLimitKey,
        AUTH_LOCK_POLICY.ipLoginWindowSeconds,
        AUTH_LOCK_POLICY.ipLoginMaxAttempts,
        AUTH_LOCK_POLICY.accountLockDurationSeconds
      ),
      recordRateLimitHit(
        env,
        acctLimitKey,
        AUTH_LOCK_POLICY.acctRateWindowSeconds,
        AUTH_LOCK_POLICY.acctRateMaxAttempts,
        AUTH_LOCK_POLICY.accountLockDurationSeconds
      ),
      writeAuditLog(env, {
        actorPersonId: person?.id ?? null,
        action: 'auth.login.failed',
        targetKind: 'person',
        targetId: person?.id ?? `unknown:${emailHash.slice(0, 12)}`,
        metadata: { reason: person ? 'account_not_active' : 'invalid_credentials' },
        requestId: ctx.requestId,
      }),
    ]);
    throw new ApiHttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  if (person.locked_until) {
    const lockedUntilMs = Date.parse(person.locked_until);
    if (Number.isFinite(lockedUntilMs) && lockedUntilMs > nowMs) {
      await dummyPasswordVerify(password);
      const retryAfter = Math.max(1, Math.ceil((lockedUntilMs - nowMs) / 1000));
      await writeAuditLog(env, {
        actorPersonId: person.id,
        action: 'auth.login.locked_attempt',
        targetKind: 'person',
        targetId: person.id,
        metadata: { retryAfterSeconds: retryAfter },
        requestId: ctx.requestId,
      });
      throw new ApiHttpError(
        429,
        'TOO_MANY_LOGIN_ATTEMPTS',
        'Too many failed login attempts. Please try again later.',
        { retryAfterSeconds: retryAfter },
        { 'retry-after': String(retryAfter) }
      );
    }
  }

  const validPassword = await verifyPassword(password, person.password_hash);
  if (!validPassword) {
    const lockUntilIso = new Date(
      nowMs + AUTH_LOCK_POLICY.accountLockDurationSeconds * 1000
    ).toISOString();
    const failNowIso = new Date(nowMs).toISOString();

    const updatedPerson = await env.DB.prepare(
      `UPDATE people
       SET failed_login_count = failed_login_count + 1,
           locked_until = CASE
             WHEN failed_login_count + 1 >= ? THEN ?
             ELSE locked_until
           END,
           updated_at = ?
       WHERE id = ?
       RETURNING failed_login_count`
    )
      .bind(AUTH_LOCK_POLICY.maxConsecutiveFailures, lockUntilIso, failNowIso, person.id)
      .first<{ failed_login_count: number }>();

    const nextFailures = Number(updatedPerson?.failed_login_count ?? person.failed_login_count + 1);
    const shouldLock = nextFailures >= AUTH_LOCK_POLICY.maxConsecutiveFailures;

    await Promise.all([
      recordRateLimitHit(
        env,
        ipLimitKey,
        AUTH_LOCK_POLICY.ipLoginWindowSeconds,
        AUTH_LOCK_POLICY.ipLoginMaxAttempts,
        AUTH_LOCK_POLICY.accountLockDurationSeconds
      ),
      recordRateLimitHit(
        env,
        acctLimitKey,
        AUTH_LOCK_POLICY.acctRateWindowSeconds,
        AUTH_LOCK_POLICY.acctRateMaxAttempts,
        AUTH_LOCK_POLICY.accountLockDurationSeconds
      ),
      writeAuditLog(env, {
        actorPersonId: person.id,
        action: shouldLock ? 'auth.login.locked' : 'auth.login.failed',
        targetKind: 'person',
        targetId: person.id,
        metadata: { consecutiveFailures: nextFailures },
        requestId: ctx.requestId,
      }),
    ]);

    if (shouldLock) {
      throw new ApiHttpError(
        429,
        'TOO_MANY_LOGIN_ATTEMPTS',
        'Too many failed login attempts. Please try again later.',
        { retryAfterSeconds: AUTH_LOCK_POLICY.accountLockDurationSeconds },
        { 'retry-after': String(AUTH_LOCK_POLICY.accountLockDurationSeconds) }
      );
    }

    throw new ApiHttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  // Successful login: rehash if Argon2id policy changed, reset lockout counters, create session
  let rehashed = false;
  const nowIso = new Date(nowMs).toISOString();
  if (needsPasswordRehash(person.password_hash, person.password_algo_version)) {
    const upgraded = await hashPassword(password);
    await env.DB.prepare(
      `UPDATE people
       SET password_hash = ?, password_algo_version = ?, password_updated_at = ?,
           failed_login_count = 0, locked_until = NULL, updated_at = ?
       WHERE id = ?`
    )
      .bind(upgraded.hash, upgraded.algoVersion, nowIso, nowIso, person.id)
      .run();
    rehashed = true;
  } else if (person.failed_login_count > 0 || person.locked_until !== null) {
    await env.DB.prepare(
      'UPDATE people SET failed_login_count = 0, locked_until = NULL, updated_at = ? WHERE id = ?'
    )
      .bind(nowIso, person.id)
      .run();
  }

  await clearRateLimit(env, acctLimitKey);

  const rememberMe = body.rememberMe !== false;
  const createdSession = await createSession(env, request, person.id, rememberMe);
  const actor = await loadActorByPersonId(env, person.id, {
    id: createdSession.sessionId,
    personId: person.id,
    csrfTokenHash: '',
    expiresAt: createdSession.expiresAt,
    lastActivityAt: nowIso,
  });

  if (!actor) {
    throw new ApiHttpError(401, 'INVALID_CREDENTIALS', 'Account cannot be accessed.');
  }

  await writeAuditLog(env, {
    actorPersonId: actor.personId,
    action: 'auth.login.succeeded',
    targetKind: 'session',
    targetId: createdSession.sessionId,
    metadata: { rehashed, rememberMe },
    requestId: ctx.requestId,
  });

  const nativeShell = isNativeWebViewOrigin(request);

  return jsonSuccess(
    {
      authenticated: true,
      user: toPublicUser(actor),
      csrfToken: createdSession.rawCsrfToken,
      ...(nativeShell ? { sessionToken: createdSession.rawSessionToken } : {}),
      expiresAt: createdSession.expiresAt,
    },
    env,
    ctx,
    200,
    {
      'set-cookie': buildSetSessionCookie(
        request,
        env,
        createdSession.rawSessionToken,
        createdSession.ttlSeconds
      ),
    }
  );
}

export async function handleAuthSession(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertAllowedMethod(request, ['GET']);

  const resolution = await resolveSession(request, env);
  if (!resolution.session) {
    return jsonSuccess(
      {
        authenticated: false,
        user: null,
        csrfToken: null,
      },
      env,
      ctx,
      200,
      resolution.shouldClearCookie
        ? { 'set-cookie': buildClearSessionCookie(request, env) }
        : undefined
    );
  }

  const actor = await loadActorByPersonId(env, resolution.session.personId, resolution.session);
  if (!actor) {
    return jsonSuccess(
      {
        authenticated: false,
        user: null,
        csrfToken: null,
      },
      env,
      ctx,
      200,
      { 'set-cookie': buildClearSessionCookie(request, env) }
    );
  }

  const nextCsrfToken = generateOpaqueToken(32);
  const nextCsrfHash = await sha256Hex(nextCsrfToken);
  await env.DB.prepare('UPDATE sessions SET csrf_token_hash = ? WHERE id = ?')
    .bind(nextCsrfHash, resolution.session.id)
    .run();

  return jsonSuccess(
    {
      authenticated: true,
      user: toPublicUser(actor),
      csrfToken: nextCsrfToken,
      expiresAt: resolution.session.expiresAt,
    },
    env,
    ctx,
    200
  );
}

export async function handleAuthLogout(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertAllowedMethod(request, ['POST']);
  const actor = await requireAuth(request, env, ctx, { requireCsrf: true });

  await revokeSessionById(env, actor.session.id, 'logout');
  await writeAuditLog(env, {
    actorPersonId: actor.personId,
    action: 'auth.logout',
    targetKind: 'session',
    targetId: actor.session.id,
    requestId: ctx.requestId,
  });

  return jsonSuccess(
    { loggedOut: true },
    env,
    ctx,
    200,
    { 'set-cookie': buildClearSessionCookie(request, env) }
  );
}

const VALID_LANGUAGES = new Set(['ru', 'tr', 'en', 'uk', 'fa', 'bs']);

export async function handleGetMe(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertAllowedMethod(request, ['GET']);
  const actor = await requireAuth(request, env, ctx);
  return jsonSuccess(
    {
      user: toPublicUser(actor),
      session: {
        id: actor.session.id,
        expiresAt: actor.session.expiresAt,
        lastActivityAt: actor.session.lastActivityAt,
      },
    },
    env,
    ctx,
    200
  );
}

export async function handleUpdateMe(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertAllowedMethod(request, ['PATCH']);
  if (!isSameOriginAllowed(request, env)) {
    throw new ApiHttpError(403, 'ORIGIN_NOT_ALLOWED', 'Cross-origin request denied.');
  }
  const actor = await requireAuth(request, env, ctx, { requireCsrf: true });

  const body = await parseJsonBody<{
    legalOriginalName?: unknown;
    phone?: unknown;
    preferredLanguage?: unknown;
  }>(request);

  if (
    body.legalOriginalName === undefined &&
    body.phone === undefined &&
    body.preferredLanguage === undefined
  ) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'Provide at least one profile field (legalOriginalName, phone, preferredLanguage).'
    );
  }

  let nextName = actor.legalOriginalName;
  if (body.legalOriginalName !== undefined) {
    const trimmed = typeof body.legalOriginalName === 'string' ? body.legalOriginalName.trim() : '';
    if (trimmed.length < 2 || trimmed.length > 120) {
      throw new ApiHttpError(
        400,
        'VALIDATION_ERROR',
        'legalOriginalName must be between 2 and 120 characters.'
      );
    }
    nextName = trimmed;
  }

  let nextPhone = actor.phone;
  if (body.phone !== undefined) {
    if (body.phone === null || body.phone === '') {
      nextPhone = null;
    } else if (typeof body.phone === 'string') {
      const trimmedPhone = body.phone.trim();
      if (trimmedPhone.length > 40) {
        throw new ApiHttpError(400, 'VALIDATION_ERROR', 'phone cannot exceed 40 characters.');
      }
      nextPhone = trimmedPhone || null;
    } else {
      throw new ApiHttpError(400, 'VALIDATION_ERROR', 'phone must be a string or null.');
    }
  }

  let nextLang = actor.preferredLanguage;
  if (body.preferredLanguage !== undefined) {
    if (typeof body.preferredLanguage !== 'string' || !VALID_LANGUAGES.has(body.preferredLanguage)) {
      throw new ApiHttpError(400, 'INVALID_LANGUAGE', 'Unsupported preferredLanguage.');
    }
    nextLang = body.preferredLanguage;
  }

  const nowIso = new Date().toISOString();
  await env.DB.prepare(
    `UPDATE people
     SET legal_original_name = ?, phone = ?, preferred_language = ?, updated_at = ?
     WHERE id = ?`
  )
    .bind(nextName, nextPhone, nextLang, nowIso, actor.personId)
    .run();

  await writeAuditLog(env, {
    actorPersonId: actor.personId,
    action: 'me.profile.updated',
    targetKind: 'person',
    targetId: actor.personId,
    metadata: {
      previousName: actor.legalOriginalName,
      legalOriginalName: nextName,
      previousPhone: actor.phone,
      phone: nextPhone,
      preferredLanguage: nextLang,
    },
    requestId: ctx.requestId,
  });

  const updatedActor = await loadActorByPersonId(env, actor.personId, actor.session);
  return jsonSuccess(
    {
      user: toPublicUser(updatedActor ?? actor),
    },
    env,
    ctx,
    200
  );
}

export async function handleUpdateMyNotifications(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertAllowedMethod(request, ['PATCH']);
  if (!isSameOriginAllowed(request, env)) {
    throw new ApiHttpError(403, 'ORIGIN_NOT_ALLOWED', 'Cross-origin request denied.');
  }
  const actor = await requireAuth(request, env, ctx, { requireCsrf: true });

  const body = await parseJsonBody<Record<string, unknown>>(request);
  const nextPrefs = {
    charges: typeof body.charges === 'boolean' ? body.charges : actor.notificationPrefs.charges,
    payments: typeof body.payments === 'boolean' ? body.payments : actor.notificationPrefs.payments,
    requests: typeof body.requests === 'boolean' ? body.requests : actor.notificationPrefs.requests,
    announcements:
      typeof body.announcements === 'boolean'
        ? body.announcements
        : actor.notificationPrefs.announcements,
    documents:
      typeof body.documents === 'boolean' ? body.documents : actor.notificationPrefs.documents,
  };

  const nowIso = new Date().toISOString();
  await env.DB.prepare(
    'UPDATE people SET notification_prefs_json = ?, updated_at = ? WHERE id = ?'
  )
    .bind(JSON.stringify(nextPrefs), nowIso, actor.personId)
    .run();

  await writeAuditLog(env, {
    actorPersonId: actor.personId,
    action: 'me.notifications.updated',
    targetKind: 'person',
    targetId: actor.personId,
    metadata: {
      ...nextPrefs,
      previousPrefs: actor.notificationPrefs,
      newPrefs: nextPrefs,
    },
    requestId: ctx.requestId,
  });

  const updatedActor = await loadActorByPersonId(env, actor.personId, actor.session);
  return jsonSuccess(
    {
      notificationPrefs: nextPrefs,
      user: toPublicUser(updatedActor ?? actor),
    },
    env,
    ctx,
    200
  );
}

export async function handleChangePassword(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertAllowedMethod(request, ['POST']);
  const actor = await requireAuth(request, env, ctx, { requireCsrf: true });

  const body = await parseJsonBody<{
    currentPassword?: string;
    newPassword?: string;
  }>(request);

  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

  if (!currentPassword || !newPassword) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'Current password and new password are required.'
    );
  }

  const strengthErr = validatePasswordStrength(newPassword, actor.email);
  if (strengthErr) {
    throw new ApiHttpError(400, 'WEAK_PASSWORD', strengthErr);
  }

  if (currentPassword === newPassword) {
    throw new ApiHttpError(
      400,
      'PASSWORD_REUSE_FORBIDDEN',
      'New password must be different from the current password.'
    );
  }

  const personRow = await env.DB.prepare(
    'SELECT password_hash FROM people WHERE id = ? LIMIT 1'
  )
    .bind(actor.personId)
    .first<{ password_hash: string | null }>();

  if (!personRow?.password_hash) {
    throw new ApiHttpError(400, 'PASSWORD_NOT_SET', 'Account does not have a password configured.');
  }

  const currentValid = await verifyPassword(currentPassword, personRow.password_hash);
  if (!currentValid) {
    await writeAuditLog(env, {
      actorPersonId: actor.personId,
      action: 'auth.password.change_failed',
      targetKind: 'person',
      targetId: actor.personId,
      requestId: ctx.requestId,
    });
    throw new ApiHttpError(401, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect.');
  }

  const nextHash = await hashPassword(newPassword);
  const nowIso = new Date().toISOString();

  await env.DB.prepare(
    `UPDATE people
     SET password_hash = ?, password_algo_version = ?, password_updated_at = ?, updated_at = ?
     WHERE id = ?`
  )
    .bind(nextHash.hash, nextHash.algoVersion, nowIso, nowIso, actor.personId)
    .run();

  const revokedCount = await revokeAllPersonSessions(env, actor.personId, 'password_changed');
  const freshSession = await createSession(env, request, actor.personId, true);

  await writeAuditLog(env, {
    actorPersonId: actor.personId,
    action: 'auth.password.changed',
    targetKind: 'person',
    targetId: actor.personId,
    metadata: { revokedSessionsCount: revokedCount, rotatedSessionId: freshSession.sessionId },
    requestId: ctx.requestId,
  });

  const nativeShell = isNativeWebViewOrigin(request);

  return jsonSuccess(
    {
      passwordChanged: true,
      revokedSessionsCount: revokedCount,
      csrfToken: freshSession.rawCsrfToken,
      ...(nativeShell ? { sessionToken: freshSession.rawSessionToken } : {}),
      expiresAt: freshSession.expiresAt,
    },
    env,
    ctx,
    200,
    {
      'set-cookie': buildSetSessionCookie(
        request,
        env,
        freshSession.rawSessionToken,
        freshSession.ttlSeconds
      ),
    }
  );
}

export async function handleActivateAccount(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertAllowedMethod(request, ['POST']);
  if (!isSameOriginAllowed(request, env)) {
    throw new ApiHttpError(403, 'ORIGIN_NOT_ALLOWED', 'Cross-origin requests are rejected.');
  }

  const ipHash = await sha256Hex(getClientIp(request));
  const rateKey = `token:activate:${ipHash}`;
  const rateCheck = await checkRateLimit(
    env,
    rateKey,
    AUTH_LOCK_POLICY.tokenWindowSeconds,
    AUTH_LOCK_POLICY.tokenMaxAttempts
  );
  if (!rateCheck.allowed) {
    throw new ApiHttpError(
      429,
      'TOO_MANY_ATTEMPTS',
      'Too many activation attempts. Please wait and try again.',
      { retryAfterSeconds: rateCheck.retryAfterSeconds },
      { 'retry-after': String(rateCheck.retryAfterSeconds) }
    );
  }

  const body = await parseJsonBody<{
    identifier?: string;
    token?: string;
    newPassword?: string;
  }>(request);

  const emailNormalized = normalizeEmail(typeof body.identifier === 'string' ? body.identifier : '');
  const rawToken = normalizeActionToken(typeof body.token === 'string' ? body.token : '');
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

  if (!emailNormalized || !rawToken || !newPassword) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'Email, manager-issued activation token, and new password are required.'
    );
  }

  const strengthErr = validatePasswordStrength(newPassword, emailNormalized);
  if (strengthErr) {
    throw new ApiHttpError(400, 'WEAK_PASSWORD', strengthErr);
  }

  const tokenHash = await sha256Hex(rawToken);
  const nowIso = new Date().toISOString();

  const row = await env.DB.prepare(
    `SELECT
       t.id AS token_id,
       t.person_id,
       t.attempts,
       t.max_attempts,
       t.expires_at,
       t.used_at,
       t.revoked_at,
       p.email_normalized,
       p.status AS person_status
     FROM auth_action_tokens t
     INNER JOIN people p ON p.id = t.person_id
     WHERE t.token_hash = ? AND t.action_type = 'activation'
     LIMIT 1`
  )
    .bind(tokenHash)
    .first<{
      token_id: string;
      person_id: string;
      attempts: number;
      max_attempts: number;
      expires_at: string;
      used_at: string | null;
      revoked_at: string | null;
      email_normalized: string | null;
      person_status: string;
    }>();

  if (
    !row ||
    row.used_at !== null ||
    row.revoked_at !== null ||
    row.expires_at <= nowIso ||
    row.attempts >= row.max_attempts ||
    row.email_normalized !== emailNormalized ||
    row.person_status === 'suspended'
  ) {
    await recordRateLimitHit(
      env,
      rateKey,
      AUTH_LOCK_POLICY.tokenWindowSeconds,
      AUTH_LOCK_POLICY.tokenMaxAttempts,
      AUTH_LOCK_POLICY.accountLockDurationSeconds
    );
    if (row && row.used_at === null && row.revoked_at === null) {
      const nextAttempts = row.attempts + 1;
      const autoRevoke = nextAttempts >= row.max_attempts ? nowIso : null;
      await env.DB.prepare(
        'UPDATE auth_action_tokens SET attempts = ?, revoked_at = COALESCE(revoked_at, ?) WHERE id = ?'
      )
        .bind(nextAttempts, autoRevoke, row.token_id)
        .run();
    }
    await writeAuditLog(env, {
      actorPersonId: row?.person_id ?? null,
      action: 'auth.activation.failed',
      targetKind: 'auth_action_token',
      targetId: row?.token_id ?? 'unknown',
      requestId: ctx.requestId,
    });
    throw new ApiHttpError(
      400,
      'INVALID_OR_EXPIRED_TOKEN',
      'Activation token is invalid, expired, or already used.'
    );
  }

  const passwordRecord = await hashPassword(newPassword);

  await env.DB.batch([
    env.DB.prepare(
      `UPDATE people
       SET password_hash = ?, password_algo_version = ?, password_updated_at = ?,
           status = 'active', failed_login_count = 0, locked_until = NULL, updated_at = ?
       WHERE id = ?`
    ).bind(passwordRecord.hash, passwordRecord.algoVersion, nowIso, nowIso, row.person_id),
    env.DB.prepare('UPDATE auth_action_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL')
      .bind(nowIso, row.token_id),
    env.DB.prepare(
      `UPDATE auth_action_tokens
       SET revoked_at = ?
       WHERE person_id = ? AND action_type = 'activation' AND id != ? AND used_at IS NULL AND revoked_at IS NULL`
    ).bind(nowIso, row.person_id, row.token_id),
    env.DB.prepare(
      'UPDATE sessions SET revoked_at = ?, revoked_reason = ? WHERE person_id = ? AND revoked_at IS NULL'
    ).bind(nowIso, 'account_activated', row.person_id),
    env.DB.prepare('DELETE FROM auth_rate_limits WHERE key = ?').bind(
      `login:acct:${await sha256Hex(emailNormalized)}`
    ),
  ]);

  const session = await createSession(env, request, row.person_id, true);
  const actor = await loadActorByPersonId(env, row.person_id, {
    id: session.sessionId,
    personId: row.person_id,
    csrfTokenHash: '',
    expiresAt: session.expiresAt,
    lastActivityAt: nowIso,
  });

  if (!actor) {
    throw new ApiHttpError(500, 'ACTIVATION_LOAD_FAILED', 'Account activated but profile load failed.');
  }

  await writeAuditLog(env, {
    actorPersonId: actor.personId,
    action: 'auth.account.activated',
    targetKind: 'person',
    targetId: actor.personId,
    metadata: { tokenId: row.token_id },
    requestId: ctx.requestId,
  });

  const nativeShell = isNativeWebViewOrigin(request);

  return jsonSuccess(
    {
      activated: true,
      authenticated: true,
      user: toPublicUser(actor),
      csrfToken: session.rawCsrfToken,
      ...(nativeShell ? { sessionToken: session.rawSessionToken } : {}),
      expiresAt: session.expiresAt,
    },
    env,
    ctx,
    200,
    {
      'set-cookie': buildSetSessionCookie(
        request,
        env,
        session.rawSessionToken,
        session.ttlSeconds
      ),
    }
  );
}

export async function handleRecovery(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertAllowedMethod(request, ['POST']);
  if (!isSameOriginAllowed(request, env)) {
    throw new ApiHttpError(403, 'ORIGIN_NOT_ALLOWED', 'Cross-origin requests are rejected.');
  }

  const ipHash = await sha256Hex(getClientIp(request));
  const rateKey = `token:recovery:${ipHash}`;
  const rateCheck = await checkRateLimit(
    env,
    rateKey,
    AUTH_LOCK_POLICY.tokenWindowSeconds,
    AUTH_LOCK_POLICY.tokenMaxAttempts
  );
  if (!rateCheck.allowed) {
    throw new ApiHttpError(
      429,
      'TOO_MANY_ATTEMPTS',
      'Too many recovery attempts. Please wait and try again.',
      { retryAfterSeconds: rateCheck.retryAfterSeconds },
      { 'retry-after': String(rateCheck.retryAfterSeconds) }
    );
  }

  const body = await parseJsonBody<{
    mode?: 'request' | 'complete';
    identifier?: string;
    token?: string;
    newPassword?: string;
  }>(request);

  const emailNormalized = normalizeEmail(typeof body.identifier === 'string' ? body.identifier : '');
  if (!emailNormalized) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Email identifier is required.');
  }

  // Manager-mediated request notice: never generates tokens publicly and never leaks account existence.
  if (body.mode === 'request' || !body.token) {
    await recordRateLimitHit(
      env,
      rateKey,
      AUTH_LOCK_POLICY.tokenWindowSeconds,
      AUTH_LOCK_POLICY.tokenMaxAttempts,
      AUTH_LOCK_POLICY.accountLockDurationSeconds
    );
    const identifierHash = await sha256Hex(emailNormalized);
    await writeAuditLog(env, {
      actorPersonId: null,
      action: 'auth.recovery.requested',
      targetKind: 'auth_identifier',
      targetId: identifierHash.slice(0, 16),
      metadata: { managerMediated: true },
      requestId: ctx.requestId,
    });
    return jsonSuccess(
      {
        accepted: true,
        managerMediated: true,
      },
      env,
      ctx,
      200
    );
  }

  const rawToken = normalizeActionToken(body.token);
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
  if (!newPassword) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'New password is required.');
  }

  const strengthErr = validatePasswordStrength(newPassword, emailNormalized);
  if (strengthErr) {
    throw new ApiHttpError(400, 'WEAK_PASSWORD', strengthErr);
  }

  const tokenHash = await sha256Hex(rawToken);
  const nowIso = new Date().toISOString();

  const row = await env.DB.prepare(
    `SELECT
       t.id AS token_id,
       t.person_id,
       t.attempts,
       t.max_attempts,
       t.expires_at,
       t.used_at,
       t.revoked_at,
       p.email_normalized,
       p.status AS person_status
     FROM auth_action_tokens t
     INNER JOIN people p ON p.id = t.person_id
     WHERE t.token_hash = ? AND t.action_type = 'recovery'
     LIMIT 1`
  )
    .bind(tokenHash)
    .first<{
      token_id: string;
      person_id: string;
      attempts: number;
      max_attempts: number;
      expires_at: string;
      used_at: string | null;
      revoked_at: string | null;
      email_normalized: string | null;
      person_status: string;
    }>();

  if (
    !row ||
    row.used_at !== null ||
    row.revoked_at !== null ||
    row.expires_at <= nowIso ||
    row.attempts >= row.max_attempts ||
    row.email_normalized !== emailNormalized ||
    row.person_status !== 'active'
  ) {
    await recordRateLimitHit(
      env,
      rateKey,
      AUTH_LOCK_POLICY.tokenWindowSeconds,
      AUTH_LOCK_POLICY.tokenMaxAttempts,
      AUTH_LOCK_POLICY.accountLockDurationSeconds
    );
    if (row && row.used_at === null && row.revoked_at === null) {
      const nextAttempts = row.attempts + 1;
      const autoRevoke = nextAttempts >= row.max_attempts ? nowIso : null;
      await env.DB.prepare(
        'UPDATE auth_action_tokens SET attempts = ?, revoked_at = COALESCE(revoked_at, ?) WHERE id = ?'
      )
        .bind(nextAttempts, autoRevoke, row.token_id)
        .run();
    }
    await writeAuditLog(env, {
      actorPersonId: row?.person_id ?? null,
      action: 'auth.recovery.failed',
      targetKind: 'auth_action_token',
      targetId: row?.token_id ?? 'unknown',
      requestId: ctx.requestId,
    });
    throw new ApiHttpError(
      400,
      'INVALID_OR_EXPIRED_TOKEN',
      'Recovery token is invalid, expired, or already used.'
    );
  }

  const passwordRecord = await hashPassword(newPassword);

  await env.DB.batch([
    env.DB.prepare(
      `UPDATE people
       SET password_hash = ?, password_algo_version = ?, password_updated_at = ?,
           failed_login_count = 0, locked_until = NULL, updated_at = ?
       WHERE id = ?`
    ).bind(passwordRecord.hash, passwordRecord.algoVersion, nowIso, nowIso, row.person_id),
    env.DB.prepare('UPDATE auth_action_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL')
      .bind(nowIso, row.token_id),
    env.DB.prepare(
      `UPDATE auth_action_tokens
       SET revoked_at = ?
       WHERE person_id = ? AND action_type = 'recovery' AND id != ? AND used_at IS NULL AND revoked_at IS NULL`
    ).bind(nowIso, row.person_id, row.token_id),
    env.DB.prepare(
      'UPDATE sessions SET revoked_at = ?, revoked_reason = ? WHERE person_id = ? AND revoked_at IS NULL'
    ).bind(nowIso, 'password_recovery', row.person_id),
    env.DB.prepare('DELETE FROM auth_rate_limits WHERE key = ?').bind(
      `login:acct:${await sha256Hex(emailNormalized)}`
    ),
  ]);

  await writeAuditLog(env, {
    actorPersonId: row.person_id,
    action: 'auth.password.recovered',
    targetKind: 'person',
    targetId: row.person_id,
    metadata: { tokenId: row.token_id, sessionsRevoked: true },
    requestId: ctx.requestId,
  });

  return jsonSuccess(
    {
      recovered: true,
      sessionsRevoked: true,
    },
    env,
    ctx,
    200,
    { 'set-cookie': buildClearSessionCookie(request, env) }
  );
}

export async function handleApartmentAccessCheck(
  request: Request,
  env: Env,
  ctx: RequestContext,
  apartmentId: string,
  requireFinance: boolean
): Promise<Response> {
  assertAllowedMethod(request, ['GET']);
  const actor = await requireAuth(request, env, ctx);

  const apt = await env.DB.prepare(
    'SELECT id, block, unit_number, floor, layout FROM apartments WHERE id = ? LIMIT 1'
  )
    .bind(apartmentId)
    .first<{
      id: string;
      block: 'A' | 'B';
      unit_number: number;
      floor: number | null;
      layout: string | null;
    }>();

  if (!apt) {
    throw new ApiHttpError(404, 'APARTMENT_NOT_FOUND', `Apartment ${apartmentId} does not exist.`);
  }

  const access = requireApartmentAccess(actor, apartmentId, { requireFinance });

  return jsonSuccess(
    {
      apartment: {
        id: apt.id,
        block: apt.block,
        unitNumber: apt.unit_number,
        floor: apt.floor,
        layout: apt.layout,
      },
      access: {
        mode: access.mode,
        canViewFinances: access.canViewFinances,
        relationshipType: access.relationship?.relationshipType ?? null,
      },
    },
    env,
    ctx,
    200
  );
}
