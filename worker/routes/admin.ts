import { parseJsonBody } from '../http/request';
import { ApiHttpError, jsonSuccess } from '../http/response';
import {
  generateManagerActionToken,
  normalizeEmail,
  sha256Hex,
} from '../security/crypto';
import { requireAnyRole, requireAuth } from '../security/rbac';
import { isSameOriginAllowed, revokeAllPersonSessions } from '../security/session';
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

  if (targetPersonId === manager.personId && !nextRoles.includes('MANAGER')) {
    throw new ApiHttpError(
      409,
      'CANNOT_SELF_DEMOTE_MANAGER',
      'A manager cannot revoke their own MANAGER role.'
    );
  }

  if (!nextRoles.includes('MANAGER')) {
    const primaryManager = await env.DB.prepare(
      `SELECT pr.person_id
       FROM person_roles pr
       INNER JOIN people p ON p.id = pr.person_id
       WHERE pr.role = 'MANAGER' AND pr.is_active = 1 AND pr.revoked_at IS NULL
         AND p.status = 'active'
       ORDER BY CASE WHEN pr.granted_by_person_id IS NULL THEN 0 ELSE 1 END ASC,
                pr.granted_at ASC,
                p.created_at ASC,
                pr.person_id ASC
       LIMIT 1`
    ).first<{ person_id: string }>();

    if (primaryManager?.person_id === targetPerson.id) {
      throw new ApiHttpError(
        409,
        'CANNOT_DEMOTE_PROTECTED_MASTER',
        'The primary ABR1 Master Account cannot be demoted from MANAGER.'
      );
    }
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

interface ComplexSettingsDto {
  complexName: string;
  defaultAidat: number;
  bankRecipient: string;
  bankName: string;
  bankIban: string;
}

const DEFAULT_COMPLEX_SETTINGS: ComplexSettingsDto = {
  complexName: 'Alanya Beach Resort 1 (ABR1)',
  defaultAidat: 2400,
  bankRecipient: 'ABR1 Site Yönetimi',
  bankName: 'Ziraat Bankası · Alanya Mahmutlar Şubesi',
  bankIban: 'TR42 0001 0021 4800 0084 1250 01',
};

const SETTINGS_METADATA_KEYS = [
  'complex_name',
  'default_aidat',
  'bank_recipient',
  'bank_name',
  'bank_iban',
] as const;

function formatIbanGroups(compactIban: string): string {
  return compactIban.replace(/(.{4})(?=.)/g, '$1 ').trim();
}

async function readComplexSettingsFromD1(
  env: Env
): Promise<{ settings: ComplexSettingsDto; updatedAt: string | null }> {
  const res = await env.DB.prepare(
    `SELECT key, value, updated_at
     FROM system_metadata
     WHERE key IN ('complex_name', 'default_aidat', 'bank_recipient', 'bank_name', 'bank_iban')`
  ).all<{ key: string; value: string; updated_at: string }>();

  const map = new Map<string, string>();
  let latestUpdatedAt: string | null = null;
  for (const row of res.results ?? []) {
    map.set(row.key, row.value);
    if (row.updated_at && (!latestUpdatedAt || row.updated_at > latestUpdatedAt)) {
      latestUpdatedAt = row.updated_at;
    }
  }

  const rawAidat = Number(map.get('default_aidat'));
  const defaultAidat =
    Number.isFinite(rawAidat) && rawAidat > 0
      ? Math.round(rawAidat * 100) / 100
      : DEFAULT_COMPLEX_SETTINGS.defaultAidat;

  return {
    settings: {
      complexName: map.get('complex_name')?.trim() || DEFAULT_COMPLEX_SETTINGS.complexName,
      defaultAidat,
      bankRecipient: map.get('bank_recipient')?.trim() || DEFAULT_COMPLEX_SETTINGS.bankRecipient,
      bankName: map.get('bank_name')?.trim() || DEFAULT_COMPLEX_SETTINGS.bankName,
      bankIban: map.get('bank_iban')?.trim() || DEFAULT_COMPLEX_SETTINGS.bankIban,
    },
    updatedAt: latestUpdatedAt,
  };
}

export async function handleAdminGetSettings(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertMethod(request, ['GET']);
  await requireManager(request, env, ctx);

  const { settings, updatedAt } = await readComplexSettingsFromD1(env);
  return jsonSuccess({ settings, updatedAt }, env, ctx, 200);
}

export async function handleAdminUpdateSettings(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertMethod(request, ['PATCH']);

  if (!isSameOriginAllowed(request, env)) {
    throw new ApiHttpError(
      403,
      'ORIGIN_NOT_ALLOWED',
      'Cross-origin request denied for settings update.'
    );
  }

  const manager = await requireManager(request, env, ctx);

  const body = await parseJsonBody<{
    complexName?: unknown;
    defaultAidat?: unknown;
    bankRecipient?: unknown;
    bankName?: unknown;
    bankIban?: unknown;
  }>(request);

  const hasAnyField =
    body.complexName !== undefined ||
    body.defaultAidat !== undefined ||
    body.bankRecipient !== undefined ||
    body.bankName !== undefined ||
    body.bankIban !== undefined;

  if (!hasAnyField) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'Provide at least one settings field to update.'
    );
  }

  const errors: Record<string, string> = {};
  const updates: Partial<ComplexSettingsDto> = {};

  if (body.complexName !== undefined) {
    const val = typeof body.complexName === 'string' ? body.complexName.trim() : '';
    if (val.length < 2 || val.length > 120) {
      errors.complexName = 'complexName must be between 2 and 120 characters.';
    } else {
      updates.complexName = val;
    }
  }

  if (body.defaultAidat !== undefined) {
    const num = typeof body.defaultAidat === 'number' ? body.defaultAidat : Number.NaN;
    if (!Number.isFinite(num) || num <= 0 || num > 1_000_000) {
      errors.defaultAidat = 'defaultAidat must be a finite number greater than 0 and at most 1000000.';
    } else {
      updates.defaultAidat = Math.round(num * 100) / 100;
    }
  }

  if (body.bankRecipient !== undefined) {
    const val = typeof body.bankRecipient === 'string' ? body.bankRecipient.trim() : '';
    if (val.length < 2 || val.length > 160) {
      errors.bankRecipient = 'bankRecipient must be between 2 and 160 characters.';
    } else {
      updates.bankRecipient = val;
    }
  }

  if (body.bankName !== undefined) {
    const val = typeof body.bankName === 'string' ? body.bankName.trim() : '';
    if (val.length < 2 || val.length > 160) {
      errors.bankName = 'bankName must be between 2 and 160 characters.';
    } else {
      updates.bankName = val;
    }
  }

  if (body.bankIban !== undefined) {
    const raw = typeof body.bankIban === 'string' ? body.bankIban : '';
    const compact = raw.replace(/\s+/g, '').toUpperCase();
    const isValidGeneralIban = /^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(compact);
    const isValidTrLength = !compact.startsWith('TR') || compact.length === 26;
    if (!isValidGeneralIban || !isValidTrLength) {
      errors.bankIban = 'bankIban must be a valid IBAN (26 characters for TR IBANs).';
    } else {
      updates.bankIban = formatIbanGroups(compact);
    }
  }

  if (Object.keys(errors).length > 0) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'One or more settings fields failed validation.',
      errors
    );
  }

  const { settings: currentSettings } = await readComplexSettingsFromD1(env);
  const nextSettings: ComplexSettingsDto = {
    ...currentSettings,
    ...updates,
  };

  const nowIso = new Date().toISOString();
  const fieldToKey: Array<{
    field: keyof ComplexSettingsDto;
    metaKey: (typeof SETTINGS_METADATA_KEYS)[number];
  }> = [
    { field: 'complexName', metaKey: 'complex_name' },
    { field: 'defaultAidat', metaKey: 'default_aidat' },
    { field: 'bankRecipient', metaKey: 'bank_recipient' },
    { field: 'bankName', metaKey: 'bank_name' },
    { field: 'bankIban', metaKey: 'bank_iban' },
  ];

  const statements: D1PreparedStatement[] = [];
  const updatedKeys: string[] = [];
  const previousValues: Record<string, string | number> = {};
  const newValues: Record<string, string | number> = {};

  for (const item of fieldToKey) {
    if (updates[item.field] !== undefined) {
      updatedKeys.push(item.field);
      previousValues[item.field] = currentSettings[item.field];
      newValues[item.field] = nextSettings[item.field];
      statements.push(
        env.DB.prepare(
          `INSERT INTO system_metadata (key, value, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET
             value = excluded.value,
             updated_at = excluded.updated_at`
        ).bind(item.metaKey, String(nextSettings[item.field]), nowIso)
      );
    }
  }

  await env.DB.batch(statements);

  await writeAuditLog(env, {
    actorPersonId: manager.personId,
    action: 'admin.settings.updated',
    targetKind: 'system_metadata',
    targetId: 'abr1_settings',
    metadata: {
      updatedKeys,
      previousValues,
      newValues,
    },
    requestId: ctx.requestId,
  });

  return jsonSuccess({ settings: nextSettings, updatedAt: nowIso }, env, ctx, 200);
}

export async function handleAdminListApartments(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertMethod(request, ['GET']);
  await requireManager(request, env, ctx);

  const nowIso = new Date().toISOString();

  const [aptsRes, linksRes] = await Promise.all([
    env.DB.prepare(
      `SELECT id, block, unit_number, floor, layout
       FROM apartments
       ORDER BY block ASC, unit_number ASC`
    ).all<{
      id: string;
      block: 'A' | 'B';
      unit_number: number;
      floor: number | null;
      layout: string | null;
    }>(),
    env.DB.prepare(
      `SELECT
         pa.id AS relationship_id,
         pa.apartment_id,
         pa.person_id,
         pa.relationship_type,
         pa.is_primary_contact,
         pa.can_view_finances,
         pa.valid_from,
         pa.valid_to,
         p.legal_original_name,
         p.email,
         p.phone,
         p.status
       FROM person_apartments pa
       INNER JOIN people p ON p.id = pa.person_id
       WHERE pa.is_active = 1
       ORDER BY pa.is_primary_contact DESC,
                CASE pa.relationship_type
                  WHEN 'owner' THEN 0
                  WHEN 'co_owner' THEN 1
                  WHEN 'tenant' THEN 2
                  WHEN 'family_member' THEN 3
                  ELSE 4
                END ASC,
                p.legal_original_name ASC`
    ).all<{
      relationship_id: string;
      apartment_id: string;
      person_id: string;
      relationship_type: ApartmentRelationshipType;
      is_primary_contact: number;
      can_view_finances: number;
      valid_from: string;
      valid_to: string | null;
      legal_original_name: string;
      email: string | null;
      phone: string | null;
      status: 'invited' | 'active' | 'suspended';
    }>(),
  ]);

  const peopleByApartment = new Map<
    string,
    Array<{
      relationshipId: string;
      personId: string;
      legalOriginalName: string;
      email: string | null;
      phone: string | null;
      status: 'invited' | 'active' | 'suspended';
      relationshipType: ApartmentRelationshipType;
      isPrimaryContact: boolean;
      canViewFinances: boolean;
      validFrom: string;
      validTo: string | null;
    }>
  >();

  for (const row of linksRes.results ?? []) {
    if (row.valid_from > nowIso) continue;
    if (row.valid_to && row.valid_to <= nowIso) continue;
    const list = peopleByApartment.get(row.apartment_id) ?? [];
    list.push({
      relationshipId: row.relationship_id,
      personId: row.person_id,
      legalOriginalName: row.legal_original_name,
      email: row.email,
      phone: row.phone,
      status: row.status,
      relationshipType: row.relationship_type,
      isPrimaryContact: row.is_primary_contact === 1,
      canViewFinances: row.can_view_finances === 1,
      validFrom: row.valid_from,
      validTo: row.valid_to,
    });
    peopleByApartment.set(row.apartment_id, list);
  }

  const apartments = (aptsRes.results ?? []).map((row) => ({
    apartmentId: row.id,
    block: row.block,
    unitNumber: Number(row.unit_number),
    floor: row.floor !== null ? Number(row.floor) : null,
    layout: row.layout,
    people: peopleByApartment.get(row.id) ?? [],
  }));

  return jsonSuccess({ apartments }, env, ctx, 200);
}

export async function handleAdminSetPersonStatus(
  request: Request,
  env: Env,
  ctx: RequestContext,
  targetPersonId: string
): Promise<Response> {
  assertMethod(request, ['PATCH']);
  const manager = await requireManager(request, env, ctx);

  const body = await parseJsonBody<{ status?: 'active' | 'suspended' }>(request);
  const nextStatus = body.status;
  if (nextStatus !== 'active' && nextStatus !== 'suspended') {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      "status must be 'active' or 'suspended'."
    );
  }

  const targetPerson = await env.DB.prepare(
    'SELECT id, status, password_hash FROM people WHERE id = ? LIMIT 1'
  )
    .bind(targetPersonId)
    .first<{ id: string; status: 'invited' | 'active' | 'suspended'; password_hash: string | null }>();

  if (!targetPerson) {
    throw new ApiHttpError(404, 'PERSON_NOT_FOUND', 'Person not found.');
  }

  const nowIso = new Date().toISOString();

  if (nextStatus === 'suspended') {
    if (targetPersonId === manager.personId) {
      throw new ApiHttpError(
        409,
        'CANNOT_SELF_SUSPEND',
        'A manager cannot suspend their own account.'
      );
    }

    const primaryMaster = await env.DB.prepare(
      `SELECT pr.person_id
       FROM person_roles pr
       INNER JOIN people p ON p.id = pr.person_id
       WHERE pr.role = 'MANAGER'
         AND pr.is_active = 1
         AND pr.revoked_at IS NULL
         AND p.status = 'active'
         AND pr.granted_by_person_id IS NULL
       ORDER BY pr.granted_at ASC, p.created_at ASC, pr.person_id ASC
       LIMIT 1`
    ).first<{ person_id: string }>();

    if (primaryMaster?.person_id === targetPerson.id) {
      throw new ApiHttpError(
        409,
        'CANNOT_SUSPEND_PROTECTED_MASTER',
        'The primary ABR1 Master Account cannot be suspended.'
      );
    }

    const targetIsActiveManager = await env.DB.prepare(
      `SELECT 1 AS ok
       FROM person_roles
       WHERE person_id = ? AND role = 'MANAGER' AND is_active = 1 AND revoked_at IS NULL
       LIMIT 1`
    )
      .bind(targetPersonId)
      .first<{ ok: number }>();

    if (targetPerson.status === 'active' && targetIsActiveManager) {
      const otherManagers = await env.DB.prepare(
        `SELECT COUNT(*) AS count
         FROM person_roles pr
         INNER JOIN people p ON p.id = pr.person_id
         WHERE pr.role = 'MANAGER'
           AND pr.is_active = 1
           AND pr.revoked_at IS NULL
           AND p.status = 'active'
           AND pr.person_id != ?`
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

    if (targetPerson.status === 'suspended') {
      const cleanupBatch = await env.DB.batch([
        env.DB.prepare(
          `UPDATE sessions
           SET revoked_at = ?, revoked_reason = 'account_suspended'
           WHERE person_id = ? AND revoked_at IS NULL`
        ).bind(nowIso, targetPersonId),
        env.DB.prepare(
          `UPDATE auth_action_tokens
           SET revoked_at = ?, revoked_by_person_id = ?
           WHERE person_id = ? AND used_at IS NULL AND revoked_at IS NULL`
        ).bind(nowIso, manager.personId, targetPersonId),
      ]);
      const revokedSessionsCount = Number(cleanupBatch[0]?.meta?.changes ?? 0);
      return jsonSuccess(
        { personId: targetPersonId, status: 'suspended' as const, revokedSessionsCount },
        env,
        ctx,
        200
      );
    }

    const auditId = crypto.randomUUID();
    const batchResults = await env.DB.batch([
      env.DB.prepare(
        `UPDATE people
         SET status = 'suspended',
             updated_at = ?
         WHERE id = ?
           AND status != 'suspended'
           AND (
             status != 'active'
             OR NOT EXISTS (
               SELECT 1 FROM person_roles pr_target
               WHERE pr_target.person_id = people.id
                 AND pr_target.role = 'MANAGER'
                 AND pr_target.is_active = 1
                 AND pr_target.revoked_at IS NULL
             )
             OR EXISTS (
               SELECT 1 FROM person_roles pr_other
               INNER JOIN people p_other ON p_other.id = pr_other.person_id
               WHERE pr_other.role = 'MANAGER'
                 AND pr_other.is_active = 1
                 AND pr_other.revoked_at IS NULL
                 AND p_other.status = 'active'
                 AND pr_other.person_id != people.id
             )
           )`
      ).bind(nowIso, targetPersonId),
      env.DB.prepare(
        `UPDATE sessions
         SET revoked_at = ?,
             revoked_reason = 'account_suspended'
         WHERE person_id = ?
           AND revoked_at IS NULL
           AND EXISTS (SELECT 1 FROM people WHERE id = ? AND status = 'suspended')`
      ).bind(nowIso, targetPersonId, targetPersonId),
      env.DB.prepare(
        `UPDATE auth_action_tokens
         SET revoked_at = ?,
             revoked_by_person_id = ?
         WHERE person_id = ?
           AND used_at IS NULL
           AND revoked_at IS NULL
           AND EXISTS (SELECT 1 FROM people WHERE id = ? AND status = 'suspended')`
      ).bind(nowIso, manager.personId, targetPersonId, targetPersonId),
      env.DB.prepare(
        `INSERT INTO audit_log (
           id, actor_person_id, action, target_kind, target_id, metadata_json, request_id, created_at
         )
         SELECT
           ?, ?, 'admin.person.suspended', 'person', ?,
           json_object(
             'previousStatus', ?,
             'revokedSessionsCount', (
               SELECT COUNT(*) FROM sessions
               WHERE person_id = ? AND revoked_reason = 'account_suspended' AND revoked_at = ?
             )
           ),
           ?, ?
         WHERE EXISTS (
           SELECT 1 FROM people WHERE id = ? AND status = 'suspended' AND updated_at = ?
         ) AND NOT EXISTS (
           SELECT 1 FROM audit_log
           WHERE target_kind = 'person'
             AND target_id = ?
             AND action = 'admin.person.suspended'
             AND created_at = ?
         )`
      ).bind(
        auditId,
        manager.personId,
        targetPersonId,
        targetPerson.status,
        targetPersonId,
        nowIso,
        ctx.requestId,
        nowIso,
        targetPersonId,
        nowIso,
        targetPersonId,
        nowIso
      ),
    ]);

    const peopleChanged = Number(batchResults[0]?.meta?.changes ?? 0);
    const revokedSessionsCount = Number(batchResults[1]?.meta?.changes ?? 0);

    if (peopleChanged === 0) {
      const current = await env.DB.prepare('SELECT status FROM people WHERE id = ? LIMIT 1')
        .bind(targetPersonId)
        .first<{ status: string }>();
      if (!current) {
        throw new ApiHttpError(404, 'PERSON_NOT_FOUND', 'Person not found.');
      }
      if (current.status === 'active') {
        throw new ApiHttpError(
          409,
          'LAST_MANAGER_REQUIRED',
          'At least one active MANAGER account must remain in the complex.'
        );
      }
    }

    return jsonSuccess(
      {
        personId: targetPersonId,
        status: 'suspended' as const,
        revokedSessionsCount,
      },
      env,
      ctx,
      200
    );
  }

  // Reactivation ('active')
  if (!targetPerson.password_hash) {
    throw new ApiHttpError(
      409,
      'ACCOUNT_NOT_ACTIVATED',
      'Cannot activate an account without a password. Issue an activation token instead.'
    );
  }

  if (targetPerson.status === 'active') {
    return jsonSuccess(
      { personId: targetPersonId, status: 'active' as const, revokedSessionsCount: 0 },
      env,
      ctx,
      200
    );
  }

  const auditId = crypto.randomUUID();
  const metadataJson = JSON.stringify({ previousStatus: targetPerson.status });

  const batchResults = await env.DB.batch([
    env.DB.prepare(
      `UPDATE people
       SET status = 'active',
           failed_login_count = 0,
           locked_until = NULL,
           updated_at = ?
       WHERE id = ?
         AND status != 'active'
         AND password_hash IS NOT NULL`
    ).bind(nowIso, targetPersonId),
    env.DB.prepare(
      `INSERT INTO audit_log (
         id, actor_person_id, action, target_kind, target_id, metadata_json, request_id, created_at
       )
       SELECT ?, ?, 'admin.person.reactivated', 'person', ?, ?, ?, ?
       WHERE EXISTS (
         SELECT 1 FROM people WHERE id = ? AND status = 'active' AND updated_at = ?
       ) AND NOT EXISTS (
         SELECT 1 FROM audit_log
         WHERE target_kind = 'person'
           AND target_id = ?
           AND action = 'admin.person.reactivated'
           AND created_at = ?
       )`
    ).bind(
      auditId,
      manager.personId,
      targetPersonId,
      metadataJson,
      ctx.requestId,
      nowIso,
      targetPersonId,
      nowIso,
      targetPersonId,
      nowIso
    ),
  ]);

  if (Number(batchResults[0]?.meta?.changes ?? 0) === 0) {
    const current = await env.DB.prepare(
      'SELECT status, password_hash FROM people WHERE id = ? LIMIT 1'
    )
      .bind(targetPersonId)
      .first<{ status: string; password_hash: string | null }>();
    if (!current) {
      throw new ApiHttpError(404, 'PERSON_NOT_FOUND', 'Person not found.');
    }
    if (!current.password_hash) {
      throw new ApiHttpError(
        409,
        'ACCOUNT_NOT_ACTIVATED',
        'Cannot activate an account without a password. Issue an activation token instead.'
      );
    }
  }

  return jsonSuccess(
    {
      personId: targetPersonId,
      status: 'active' as const,
      revokedSessionsCount: 0,
    },
    env,
    ctx,
    200
  );
}

