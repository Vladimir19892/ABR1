// TEMPORARY_DEV_ONLY_REMOVE_BEFORE_RELEASE
// Isolated development-only emergency recovery access for the Master Account.
// This entire file and its route registration MUST be removed before production release.

import { parseJsonBody } from '../http/request';
import { ApiHttpError, jsonSuccess } from '../http/response';
import { getClientIp, normalizeEmail, sha256Hex, timingSafeEqual } from './crypto';
import {
  AUTH_LOCK_POLICY,
  checkRateLimit,
  recordRateLimitHit,
} from './rateLimit';
import { loadActorByPersonId } from './rbac';
import {
  buildSetSessionCookie,
  createSession,
  isNativeWebViewOrigin,
  isSameOriginAllowed,
} from './session';
import { writeAuditLog } from '../services/audit';
import type { Env, RequestContext } from '../types';

// TEMPORARY_DEV_ONLY_REMOVE_BEFORE_RELEASE
const MASTER_ACCOUNT_EMAIL = 'bobgameak@gmail.com';

// TEMPORARY_DEV_ONLY_REMOVE_BEFORE_RELEASE
export async function handleDevMasterEmergencyAccess(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  if (env.APP_ENV !== 'local') {
    throw new ApiHttpError(
      404,
      'ENDPOINT_DISABLED',
      'Development emergency access is disabled outside local development.'
    );
  }

  if (request.method !== 'POST') {
    throw new ApiHttpError(
      405,
      'METHOD_NOT_ALLOWED',
      `Method ${request.method} is not allowed.`,
      undefined,
      { allow: 'POST' }
    );
  }

  if (!isSameOriginAllowed(request, env)) {
    throw new ApiHttpError(403, 'ORIGIN_NOT_ALLOWED', 'Cross-origin requests are rejected.');
  }

  const configuredKey = (env.DEV_MASTER_EMERGENCY_KEY ?? '').trim();
  if (configuredKey.length < 16) {
    throw new ApiHttpError(
      503,
      'DEV_EMERGENCY_NOT_CONFIGURED',
      'Local development emergency key is not configured in Worker secrets.'
    );
  }

  const ipHash = await sha256Hex(getClientIp(request));
  const rateKey = `dev_emergency:ip:${ipHash}`;
  const rateCheck = await checkRateLimit(
    env,
    rateKey,
    AUTH_LOCK_POLICY.ipLoginWindowSeconds,
    AUTH_LOCK_POLICY.ipLoginMaxAttempts
  );
  if (!rateCheck.allowed) {
    throw new ApiHttpError(
      429,
      'TOO_MANY_LOGIN_ATTEMPTS',
      'Too many failed attempts. Please try again later.',
      { retryAfterSeconds: rateCheck.retryAfterSeconds },
      { 'retry-after': String(rateCheck.retryAfterSeconds) }
    );
  }

  const body = await parseJsonBody<{
    identifier?: string;
    emergencyKey?: string;
    rememberMe?: boolean;
  }>(request);

  const emailNormalized = normalizeEmail(typeof body.identifier === 'string' ? body.identifier : '');
  const emergencyKey = typeof body.emergencyKey === 'string' ? body.emergencyKey.trim() : '';

  const [providedDigest, expectedDigest] = await Promise.all([
    sha256Hex(emergencyKey || 'invalid-empty'),
    sha256Hex(configuredKey),
  ]);

  const isMasterIdentifier = emailNormalized === MASTER_ACCOUNT_EMAIL;
  const isValidKey = emergencyKey.length >= 16 && timingSafeEqual(providedDigest, expectedDigest);

  if (!isMasterIdentifier || !isValidKey) {
    await Promise.all([
      recordRateLimitHit(
        env,
        rateKey,
        AUTH_LOCK_POLICY.ipLoginWindowSeconds,
        AUTH_LOCK_POLICY.ipLoginMaxAttempts,
        AUTH_LOCK_POLICY.accountLockDurationSeconds
      ),
      writeAuditLog(env, {
        actorPersonId: null,
        action: 'auth.dev_master_emergency.denied',
        targetKind: 'auth_identifier',
        targetId: isMasterIdentifier ? 'master_account' : 'non_master_rejected',
        metadata: { masterOnly: true },
        requestId: ctx.requestId,
      }),
    ]);
    throw new ApiHttpError(
      403,
      'DEV_EMERGENCY_DENIED',
      'Development emergency access denied.'
    );
  }

  const person = await env.DB.prepare(
    `SELECT p.id, p.status
     FROM people p
     INNER JOIN person_roles pr
       ON pr.person_id = p.id
      AND pr.role = 'MANAGER'
      AND pr.is_active = 1
      AND pr.revoked_at IS NULL
     WHERE p.email_normalized = ?
     LIMIT 1`
  )
    .bind(MASTER_ACCOUNT_EMAIL)
    .first<{ id: string; status: string }>();

  if (!person || person.status !== 'active') {
    throw new ApiHttpError(
      403,
      'DEV_EMERGENCY_DENIED',
      'Active Master Account with MANAGER role not found.'
    );
  }

  const rememberMe = body.rememberMe !== false;
  const createdSession = await createSession(env, request, person.id, rememberMe);
  const nowIso = new Date().toISOString();
  const actor = await loadActorByPersonId(env, person.id, {
    id: createdSession.sessionId,
    personId: person.id,
    csrfTokenHash: '',
    expiresAt: createdSession.expiresAt,
    lastActivityAt: nowIso,
  });

  if (!actor || !actor.roles.includes('MANAGER')) {
    throw new ApiHttpError(403, 'DEV_EMERGENCY_DENIED', 'Master Account verification failed.');
  }

  await writeAuditLog(env, {
    actorPersonId: actor.personId,
    action: 'auth.dev_master_emergency.succeeded',
    targetKind: 'person',
    targetId: actor.personId,
    metadata: { temporaryDevOnly: true },
    requestId: ctx.requestId,
  });

  const nativeShell = isNativeWebViewOrigin(request);

  return jsonSuccess(
    {
      authenticated: true,
      user: {
        personId: actor.personId,
        email: actor.email,
        legalOriginalName: actor.legalOriginalName,
        preferredLanguage: actor.preferredLanguage,
        status: actor.status,
        roles: actor.roles,
        apartments: actor.apartments,
      },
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
