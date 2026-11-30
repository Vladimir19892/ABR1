import { parseJsonBody } from '../http/request';
import { ApiHttpError, jsonSuccess } from '../http/response';
import {
  generateManagerActionToken,
  normalizeEmail,
  sha256Hex,
} from '../security/crypto';
import { requireAnyRole, requireAuth } from '../security/rbac';
import { revokeAllPersonSessions } from '../security/session';
import { writeAuditLog } from '../services/audit';
import {
  SYSTEM_ROLES,
  type ApartmentRelationshipType,
  type Env,
  type RequestContext,
  type SystemRole,
} from '../types';

const VALID_ROLES = new Set<string>(SYSTEM_ROLES);
const VALID_LANGUAGES = new Set(['ru', 'tr', 'en', 'uk', 'fa', 'bs']);
const VALID_RELATIONSHIPS = new Set<ApartmentRelationshipType>([
  'owner',
  'co_owner',
  'tenant',
  'family_member',
  'authorized_representative',
]);

function assertMethod(request: Request, allowed: string[]): void {
  if (!allowed.includes(request.method)) {
    throw new ApiHttpError(
      405,
      'METHOD_NOT_ALLOWED',
      `Method ${request.method} is not allowed.`,
      undefined,
      { allow: allowed.join(', ') }
    );
  }
}

async function requireManager(
  request: Request,
  env: Env,
  ctx: RequestContext
) {
  const actor = await requireAuth(request, env, ctx);
  requireAnyRole(actor, ['MANAGER']);
  return actor;
}

export async function handleAdminListPeople(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertMethod(request, ['GET']);
  await requireManager(request, env, ctx);

  const q = (ctx.url.searchParams.get('q') || '').trim().toLowerCase();
  const roleFilter = (ctx.url.searchParams.get('role') || '').trim();
  const statusFilter = (ctx.url.searchParams.get('status') || '').trim();

  if (roleFilter && !VALID_ROLES.has(roleFilter)) {
    throw new ApiHttpError(400, 'INVALID_ROLE_FILTER', 'Unknown role filter.');
  }

  const peopleRes = await env.DB.prepare(
    `SELECT id, email, phone, legal_original_name, preferred_language, status, created_at, updated_at
     FROM people
     ORDER BY created_at DESC`
  ).all<{
    id: string;
    email: string | null;
    phone: string | null;
    legal_original_name: string;
    preferred_language: string;
    status: string;
    created_at: string;
    updated_at: string;
  }>();

  const [rolesRes, aptsRes] = await Promise.all([
    env.DB.prepare(
      'SELECT person_id, role FROM person_roles WHERE is_active = 1 AND revoked_at IS NULL'
    ).all<{ person_id: string; role: SystemRole }>(),
    env.DB.prepare(
      `SELECT id, person_id, apartment_id, relationship_type, is_primary_contact, can_view_finances, valid_from, valid_to
       FROM person_apartments
       WHERE is_active = 1`
    ).all<{
      id: string;
      person_id: string;
      apartment_id: string;
      relationship_type: ApartmentRelationshipType;
      is_primary_contact: number;
      can_view_finances: number;
      valid_from: string;
      valid_to: string | null;
    }>(),
  ]);

  const rolesByPerson = new Map<string, SystemRole[]>();
  for (const row of rolesRes.results ?? []) {
    const arr = rolesByPerson.get(row.person_id) ?? [];
    arr.push(row.role);
    rolesByPerson.set(row.person_id, arr);
  }

  const aptsByPerson = new Map<
    string,
    Array<{
      relationshipId: string;
      apartmentId: string;
      relationshipType: ApartmentRelationshipType;
      isPrimaryContact: boolean;
      canViewFinances: boolean;
      validFrom: string;
      validTo: string | null;
    }>
  >();
  for (const row of aptsRes.results ?? []) {
    const arr = aptsByPerson.get(row.person_id) ?? [];
    arr.push({
      relationshipId: row.id,
      apartmentId: row.apartment_id,
      relationshipType: row.relationship_type,
      isPrimaryContact: row.is_primary_contact === 1,
      canViewFinances: row.can_view_finances === 1,
      validFrom: row.valid_from,
      validTo: row.valid_to,
    });
    aptsByPerson.set(row.person_id, arr);
  }

  const items = (peopleRes.results ?? [])
    .map((p) => ({
      personId: p.id,
      email: p.email,
      phone: p.phone,
      legalOriginalName: p.legal_original_name,
      preferredLanguage: p.preferred_language,
      status: p.status,
      roles: rolesByPerson.get(p.id) ?? [],
      apartments: aptsByPerson.get(p.id) ?? [],
      createdAt: p.created_at,
      updatedAt: p.updated_at,
    }))
    .filter((item) => {
      if (statusFilter && item.status !== statusFilter) return false;
      if (roleFilter && !item.roles.includes(roleFilter as SystemRole)) return false;
      if (q) {
        const hay = [
          item.legalOriginalName,
          item.email ?? '',
          item.phone ?? '',
          ...item.apartments.map((a) => a.apartmentId),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

  return jsonSuccess({ people: items }, env, ctx, 200);
}

export async function handleAdminCreatePerson(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertMethod(request, ['POST']);
  const manager = await requireManager(request, env, ctx);

  const body = await parseJsonBody<{
    legalOriginalName?: string;
    email?: string;
    phone?: string;
    preferredLanguage?: string;
    roles?: SystemRole[];
    apartments?: Array<{
      apartmentId: string;
      relationshipType: ApartmentRelationshipType;
      isPrimaryContact?: boolean;
      canViewFinances?: boolean;
    }>;
  }>(request);

  const legalOriginalName = (body.legalOriginalName || '').trim();
  const emailRaw = (body.email || '').trim();
  const emailNormalized = emailRaw ? normalizeEmail(emailRaw) : null;
  const phone = body.phone ? body.phone.trim() : null;
  const preferredLanguage = body.preferredLanguage || 'ru';
  const roles = Array.isArray(body.roles) ? Array.from(new Set(body.roles)) : [];

  if (!legalOriginalName || !emailNormalized) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'legalOriginalName and email are required.'
    );
  }

  if (!VALID_LANGUAGES.has(preferredLanguage)) {
    throw new ApiHttpError(400, 'INVALID_LANGUAGE', 'Unsupported preferredLanguage.');
  }

  if (roles.length === 0 || roles.some((r) => !VALID_ROLES.has(r))) {
    throw new ApiHttpError(400, 'INVALID_ROLES', 'At least one valid system role is required.');
  }

  const existing = await env.DB.prepare(
    'SELECT id FROM people WHERE email_normalized = ? LIMIT 1'
  )
    .bind(emailNormalized)
    .first<{ id: string }>();

  if (existing) {
    throw new ApiHttpError(409, 'EMAIL_ALREADY_EXISTS', 'A person with this email already exists.');
  }

  const personId = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  const statements: D1PreparedStatement[] = [
    env.DB.prepare(
      `INSERT INTO people (
         id, email, email_normalized, phone, legal_original_name,
         preferred_language, status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, 'invited', ?, ?)`
    ).bind(
      personId,
      emailNormalized,
      emailNormalized,
      phone,
      legalOriginalName,
      preferredLanguage,
      nowIso,
      nowIso
    ),
  ];

  for (const role of roles) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO person_roles (id, person_id, role, is_active, granted_by_person_id, granted_at)
         VALUES (?, ?, ?, 1, ?, ?)`
      ).bind(crypto.randomUUID(), personId, role, manager.personId, nowIso)
    );
  }

  if (Array.isArray(body.apartments)) {
    for (const aptLink of body.apartments) {
      if (!aptLink.apartmentId || !VALID_RELATIONSHIPS.has(aptLink.relationshipType)) {
        throw new ApiHttpError(400, 'INVALID_APARTMENT_LINK', 'Invalid apartment relationship input.');
      }
      const aptExists = await env.DB.prepare('SELECT id FROM apartments WHERE id = ? LIMIT 1')
        .bind(aptLink.apartmentId)
        .first<{ id: string }>();
      if (!aptExists) {
        throw new ApiHttpError(404, 'APARTMENT_NOT_FOUND', `Apartment ${aptLink.apartmentId} not found.`);
      }

      // Safe default: canViewFinances is strictly false (0) unless explicitly set to true by MANAGER
      const canViewFinances = aptLink.canViewFinances === true ? 1 : 0;
      statements.push(
        env.DB.prepare(
          `INSERT INTO person_apartments (
             id, person_id, apartment_id, relationship_type, is_primary_contact,
             can_view_finances, finance_access_granted_by, finance_access_granted_at,
             is_active, valid_from, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
        ).bind(
          crypto.randomUUID(),
          personId,
          aptLink.apartmentId,
          aptLink.relationshipType,
          aptLink.isPrimaryContact ? 1 : 0,
          canViewFinances,
          canViewFinances === 1 ? manager.personId : null,
          canViewFinances === 1 ? nowIso : null,
          nowIso,
          nowIso,
          nowIso
        )
      );
    }
  }

  await env.DB.batch(statements);
  await writeAuditLog(env, {
    actorPersonId: manager.personId,
    action: 'admin.person.created',
    targetKind: 'person',
    targetId: personId,
    metadata: { roles, apartmentCount: body.apartments?.length ?? 0 },
    requestId: ctx.requestId,
  });

  return jsonSuccess(
    {
      personId,
      email: emailNormalized,
      legalOriginalName,
      status: 'invited',
      roles,
    },
    env,
    ctx,
    201
  );
}

export async function handleAdminSetRoles(
  request: Request,
  env: Env,
  ctx: RequestContext,
  targetPersonId: string
): Promise<Response> {
  assertMethod(request, ['PUT']);
  const manager = await requireManager(request, env, ctx);

  const body = await parseJsonBody<{ roles?: SystemRole[] }>(request);
  const nextRoles = Array.isArray(body.roles) ? Array.from(new Set(body.roles)) : [];

  if (nextRoles.length === 0 || nextRoles.some((r) => !VALID_ROLES.has(r))) {
    throw new ApiHttpError(400, 'INVALID_ROLES', 'Provide at least one valid system role.');
  }

  const targetPerson = await env.DB.prepare(
    'SELECT id, email_normalized FROM people WHERE id = ? LIMIT 1'
  )
    .bind(targetPersonId)
    .first<{ id: string; email_normalized: string | null }>();
  if (!targetPerson) {
    throw new ApiHttpError(404, 'PERSON_NOT_FOUND', 'Person not found.');
  }

  if (targetPerson.email_normalized === 'bobgameak@gmail.com' && !nextRoles.includes('MANAGER')) {
    throw new ApiHttpError(
      409,
      'CANNOT_DEMOTE_PROTECTED_MASTER',
      'The primary ABR1 Master Account cannot be demoted from MANAGER.'
    );
  }

  if (targetPersonId === manager.personId && !nextRoles.includes('MANAGER')) {
    throw new ApiHttpError(
      409,
      'CANNOT_SELF_DEMOTE_MANAGER',
      'A manager cannot revoke their own MANAGER role.'
    );
  }

  if (!nextRoles.includes('MANAGER')) {
    const otherManagers = await env.DB.prepare(
      `SELECT COUNT(*) AS count
       FROM person_roles pr
       INNER JOIN people p ON p.id = pr.person_id
       WHERE pr.role = 'MANAGER' AND pr.is_active = 1 AND pr.revoked_at IS NULL
         AND p.status = 'active' AND pr.person_id != ?`
    )
      .bind(targetPersonId)
      .first<{ count: number }>();

    if (Number(otherManagers?.count ?? 0) < 1) {
      throw new ApiHttpError(
        409,
        'LAST_MANAGER_REQUIRED',
        'At least one active MANAGER account must remain in the complex.'
      );
    }
  }

  const nowIso = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [
    env.DB.prepare(
      'UPDATE person_roles SET is_active = 0, revoked_at = ? WHERE person_id = ? AND is_active = 1'
    ).bind(nowIso, targetPersonId),
  ];

  for (const role of nextRoles) {
    stmts.push(
      env.DB.prepare(
        `INSERT INTO person_roles (id, person_id, role, is_active, granted_by_person_id, granted_at, revoked_at)
         VALUES (?, ?, ?, 1, ?, ?, NULL)
         ON CONFLICT(person_id, role) DO UPDATE SET
           is_active = 1,
           granted_by_person_id = excluded.granted_by_person_id,
           granted_at = excluded.granted_at,
           revoked_at = NULL`
      ).bind(crypto.randomUUID(), targetPersonId, role, manager.personId, nowIso)
    );
  }

  await env.DB.batch(stmts);
  await writeAuditLog(env, {
    actorPersonId: manager.personId,
    action: 'admin.roles.updated',
    targetKind: 'person',
    targetId: targetPersonId,
    metadata: { roles: nextRoles },
    requestId: ctx.requestId,
  });

  return jsonSuccess({ personId: targetPersonId, roles: nextRoles }, env, ctx, 200);
}

export async function handleAdminUpsertApartmentLink(
  request: Request,
  env: Env,
  ctx: RequestContext,
  targetPersonId: string
): Promise<Response> {
  assertMethod(request, ['POST']);
  const manager = await requireManager(request, env, ctx);

  const body = await parseJsonBody<{
    apartmentId?: string;
    relationshipType?: ApartmentRelationshipType;
    isPrimaryContact?: boolean;
    canViewFinances?: boolean;
  }>(request);

  const apartmentId = (body.apartmentId || '').trim();
  const relationshipType = body.relationshipType;

  if (!apartmentId || !relationshipType || !VALID_RELATIONSHIPS.has(relationshipType)) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Valid apartmentId and relationshipType are required.');
  }

  const [personRow, aptRow] = await Promise.all([
    env.DB.prepare('SELECT id FROM people WHERE id = ? LIMIT 1').bind(targetPersonId).first<{ id: string }>(),
    env.DB.prepare('SELECT id FROM apartments WHERE id = ? LIMIT 1').bind(apartmentId).first<{ id: string }>(),
  ]);

  if (!personRow) throw new ApiHttpError(404, 'PERSON_NOT_FOUND', 'Person not found.');
  if (!aptRow) throw new ApiHttpError(404, 'APARTMENT_NOT_FOUND', 'Apartment not found.');

  // Default strictly to 0 (false) unless explicitly authorized true
  const canViewFinances = body.canViewFinances === true ? 1 : 0;
  const nowIso = new Date().toISOString();
  const relId = crypto.randomUUID();

  await env.DB.prepare(
    `INSERT INTO person_apartments (
       id, person_id, apartment_id, relationship_type, is_primary_contact,
       can_view_finances, finance_access_granted_by, finance_access_granted_at,
       is_active, valid_from, valid_to, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, NULL, ?, ?)
     ON CONFLICT(person_id, apartment_id, relationship_type) DO UPDATE SET
       is_primary_contact = excluded.is_primary_contact,
       can_view_finances = excluded.can_view_finances,
       finance_access_granted_by = excluded.finance_access_granted_by,
       finance_access_granted_at = excluded.finance_access_granted_at,
       is_active = 1,
       valid_to = NULL,
       updated_at = excluded.updated_at`
  )
    .bind(
      relId,
      targetPersonId,
      apartmentId,
      relationshipType,
      body.isPrimaryContact ? 1 : 0,
      canViewFinances,
      canViewFinances === 1 ? manager.personId : null,
      canViewFinances === 1 ? nowIso : null,
      nowIso,
      nowIso,
      nowIso
    )
    .run();

  await writeAuditLog(env, {
    actorPersonId: manager.personId,
    action: 'admin.apartment_relationship.upserted',
    targetKind: 'apartment',
    targetId: apartmentId,
    metadata: {
      personId: targetPersonId,
      relationshipType,
      canViewFinances: canViewFinances === 1,
    },
    requestId: ctx.requestId,
  });

  return jsonSuccess(
    {
      personId: targetPersonId,
      apartmentId,
      relationshipType,
      canViewFinances: canViewFinances === 1,
    },
    env,
    ctx,
    200
  );
}

export async function handleAdminRemoveApartmentLink(
  request: Request,
  env: Env,
  ctx: RequestContext,
  targetPersonId: string,
  relationshipId: string
): Promise<Response> {
  assertMethod(request, ['DELETE']);
  const manager = await requireManager(request, env, ctx);

  const nowIso = new Date().toISOString();
  const res = await env.DB.prepare(
    `UPDATE person_apartments
     SET is_active = 0, can_view_finances = 0, valid_to = ?, updated_at = ?
     WHERE id = ? AND person_id = ? AND is_active = 1`
  )
    .bind(nowIso, nowIso, relationshipId, targetPersonId)
    .run();

  if (Number(res.meta?.changes ?? 0) === 0) {
    throw new ApiHttpError(404, 'RELATIONSHIP_NOT_FOUND', 'Active apartment relationship not found.');
  }

  await writeAuditLog(env, {
    actorPersonId: manager.personId,
    action: 'admin.apartment_relationship.revoked',
    targetKind: 'person_apartment',
    targetId: relationshipId,
    metadata: { personId: targetPersonId },
    requestId: ctx.requestId,
  });

  return jsonSuccess({ revoked: true, relationshipId }, env, ctx, 200);
}

export async function handleAdminSetFinanceAccess(
  request: Request,
  env: Env,
  ctx: RequestContext,
  apartmentId: string,
  targetPersonId: string
): Promise<Response> {
  assertMethod(request, ['PATCH']);
  const manager = await requireManager(request, env, ctx);

  const body = await parseJsonBody<{ canViewFinances?: boolean }>(request);
  if (typeof body.canViewFinances !== 'boolean') {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Boolean canViewFinances is required.');
  }

  const nowIso = new Date().toISOString();
  const val = body.canViewFinances ? 1 : 0;

  const res = await env.DB.prepare(
    `UPDATE person_apartments
     SET can_view_finances = ?,
         finance_access_granted_by = ?,
         finance_access_granted_at = ?,
         updated_at = ?
     WHERE person_id = ? AND apartment_id = ? AND is_active = 1`
  )
    .bind(
      val,
      body.canViewFinances ? manager.personId : null,
      body.canViewFinances ? nowIso : null,
      nowIso,
      targetPersonId,
      apartmentId
    )
    .run();

  if (Number(res.meta?.changes ?? 0) === 0) {
    throw new ApiHttpError(
      404,
      'ACTIVE_RELATIONSHIP_NOT_FOUND',
      'No active apartment relationship found for this person and apartment.'
    );
  }

  await writeAuditLog(env, {
    actorPersonId: manager.personId,
    action: body.canViewFinances
      ? 'admin.finance_access.granted'
      : 'admin.finance_access.revoked',
    targetKind: 'apartment',
    targetId: apartmentId,
    metadata: { personId: targetPersonId, canViewFinances: body.canViewFinances },
    requestId: ctx.requestId,
  });

  return jsonSuccess(
    {
      apartmentId,
      personId: targetPersonId,
      canViewFinances: body.canViewFinances,
    },
    env,
    ctx,
    200
  );
}

export async function handleAdminIssueActionToken(
  request: Request,
  env: Env,
  ctx: RequestContext,
  targetPersonId: string
): Promise<Response> {
  assertMethod(request, ['POST']);
  const manager = await requireManager(request, env, ctx);

  const body = await parseJsonBody<{
    actionType?: 'activation' | 'recovery';
    ttlHours?: number;
  }>(request);

  const actionType = body.actionType;
  if (actionType !== 'activation' && actionType !== 'recovery') {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', "actionType must be 'activation' or 'recovery'.");
  }

  const person = await env.DB.prepare('SELECT id, status FROM people WHERE id = ? LIMIT 1')
    .bind(targetPersonId)
    .first<{ id: string; status: string }>();

  if (!person) {
    throw new ApiHttpError(404, 'PERSON_NOT_FOUND', 'Person not found.');
  }
  if (person.status === 'suspended') {
    throw new ApiHttpError(409, 'ACCOUNT_SUSPENDED', 'Cannot issue token for a suspended account.');
  }
  if (actionType === 'recovery' && person.status !== 'active') {
    throw new ApiHttpError(
      409,
      'ACCOUNT_NOT_ACTIVE',
      'Recovery tokens can only be issued for active accounts; use activation for invited accounts.'
    );
  }

  const defaultTtlHours = actionType === 'activation' ? 24 : 1;
  const ttlHours =
    typeof body.ttlHours === 'number' && Number.isFinite(body.ttlHours)
      ? Math.min(72, Math.max(0.25, body.ttlHours))
      : defaultTtlHours;

  const rawToken = generateManagerActionToken();
  const tokenHash = await sha256Hex(rawToken);
  const tokenId = crypto.randomUUID();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + ttlHours * 3600 * 1000).toISOString();

  await env.DB.batch([
    env.DB.prepare(
      `UPDATE auth_action_tokens
       SET revoked_at = ?, revoked_by_person_id = ?
       WHERE person_id = ? AND action_type = ? AND used_at IS NULL AND revoked_at IS NULL`
    ).bind(nowIso, manager.personId, targetPersonId, actionType),
    env.DB.prepare(
      `INSERT INTO auth_action_tokens (
         id, person_id, action_type, token_hash, issued_by_person_id, expires_at, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(tokenId, targetPersonId, actionType, tokenHash, manager.personId, expiresAt, nowIso),
  ]);

  await writeAuditLog(env, {
    actorPersonId: manager.personId,
    action: `admin.token.${actionType}_issued`,
    targetKind: 'auth_action_token',
    targetId: tokenId,
    metadata: { personId: targetPersonId, expiresAt },
    requestId: ctx.requestId,
  });

  // Raw token is returned ONCE to the issuing MANAGER and never persisted unhashed in D1 or audit logs.
  return jsonSuccess(
    {
      tokenId,
      personId: targetPersonId,
      actionType,
      token: rawToken,
      expiresAt,
    },
    env,
    ctx,
    201
  );
}

export async function handleAdminRevokeActionToken(
  request: Request,
  env: Env,
  ctx: RequestContext,
  tokenId: string
): Promise<Response> {
  assertMethod(request, ['DELETE']);
  const manager = await requireManager(request, env, ctx);

  const nowIso = new Date().toISOString();
  const res = await env.DB.prepare(
    `UPDATE auth_action_tokens
     SET revoked_at = ?, revoked_by_person_id = ?
     WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL`
  )
    .bind(nowIso, manager.personId, tokenId)
    .run();

  if (Number(res.meta?.changes ?? 0) === 0) {
    throw new ApiHttpError(404, 'TOKEN_NOT_FOUND', 'Active unused token not found.');
  }

  await writeAuditLog(env, {
    actorPersonId: manager.personId,
    action: 'admin.token.revoked',
    targetKind: 'auth_action_token',
    targetId: tokenId,
    requestId: ctx.requestId,
  });

  return jsonSuccess({ revoked: true, tokenId }, env, ctx, 200);
}

export async function handleAdminRevokePersonSessions(
  request: Request,
  env: Env,
  ctx: RequestContext,
  targetPersonId: string
): Promise<Response> {
  assertMethod(request, ['POST']);
  const manager = await requireManager(request, env, ctx);

  const count = await revokeAllPersonSessions(env, targetPersonId, 'admin_revoked');
  await writeAuditLog(env, {
    actorPersonId: manager.personId,
    action: 'admin.sessions.revoked',
    targetKind: 'person',
    targetId: targetPersonId,
    metadata: { revokedCount: count },
    requestId: ctx.requestId,
  });

  return jsonSuccess({ personId: targetPersonId, revokedCount: count }, env, ctx, 200);
}

export async function handleAdminAuditLog(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertMethod(request, ['GET']);
  await requireManager(request, env, ctx);

  const limitParam = Number.parseInt(ctx.url.searchParams.get('limit') || '50', 10);
  const limit = Number.isFinite(limitParam) ? Math.min(200, Math.max(1, limitParam)) : 50;

  const res = await env.DB.prepare(
    `SELECT id, actor_person_id, action, target_kind, target_id, metadata_json, request_id, created_at
     FROM audit_log
     ORDER BY created_at DESC
     LIMIT ?`
  )
    .bind(limit)
    .all<{
      id: string;
      actor_person_id: string | null;
      action: string;
      target_kind: string;
      target_id: string;
      metadata_json: string;
      request_id: string;
      created_at: string;
    }>();

  const entries = (res.results ?? []).map((row) => ({
    id: row.id,
    actorPersonId: row.actor_person_id,
    action: row.action,
    targetKind: row.target_kind,
    targetId: row.target_id,
    metadata: JSON.parse(row.metadata_json || '{}') as Record<string, unknown>,
    requestId: row.request_id,
    createdAt: row.created_at,
  }));

  return jsonSuccess({ entries }, env, ctx, 200);
}
