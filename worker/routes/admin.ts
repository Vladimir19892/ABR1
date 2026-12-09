import { parseJsonBody } from '../http/request';
import { ApiHttpError, jsonSuccess } from '../http/response';
import {
  generateManagerActionToken,
  normalizeEmail,
  sha256Hex,
} from '../security/crypto';
import { requireAnyRole, requireAuth } from '../security/rbac';
import { isSameOriginAllowed, revokeAllPersonSessions } from '../security/session';
import { prepareAuditLogStatement, writeAuditLog } from '../services/audit';
import {
  APARTMENT_OCCUPANCY_STATUSES,
  SYSTEM_ROLES,
  type ApartmentOccupancyStatus,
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
const VALID_OCCUPANCY_STATUSES = new Set<string>(APARTMENT_OCCUPANCY_STATUSES);

function formatApartmentCode(block: string, unitNumber: number): string {
  return `${block}-${String(unitNumber).padStart(2, '0')}`;
}

function normalizeIsoTimestamp(raw: unknown, fieldName: string): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', `${fieldName} must be a non-empty ISO date string.`);
  }
  const trimmed = raw.trim();
  const normalizedInput = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T00:00:00.000Z` : trimmed;
  const parsed = new Date(normalizedInput);
  if (Number.isNaN(parsed.getTime())) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', `${fieldName} is not a valid ISO date.`);
  }
  return parsed.toISOString();
}

function periodsOverlap(
  startA: string,
  endA: string | null,
  startB: string,
  endB: string | null
): boolean {
  return (endA === null || startB < endA) && (endB === null || startA < endB);
}

function parseBlockInput(raw: unknown): 'A' | 'B' {
  if (raw !== 'A' && raw !== 'B') {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', "block must be 'A' or 'B'.");
  }
  return raw;
}

function parseUnitNumberInput(raw: unknown): number {
  const num = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() ? Number(raw) : Number.NaN;
  if (!Number.isInteger(num) || num < 1 || num > 999) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'unitNumber must be an integer between 1 and 999.');
  }
  return num;
}

function parseFloorInput(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isInteger(num) || num < -5 || num > 100) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'floor must be an integer between -5 and 100.');
  }
  return num;
}

function parseLayoutInput(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'layout must be a string.');
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > 40) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'layout cannot exceed 40 characters.');
  }
  return trimmed;
}

function parseOccupancyInput(raw: unknown): ApartmentOccupancyStatus {
  if (typeof raw !== 'string' || !VALID_OCCUPANCY_STATUSES.has(raw)) {
    throw new ApiHttpError(400, 'INVALID_OCCUPANCY_STATUS', 'Unsupported occupancyStatus.');
  }
  return raw as ApartmentOccupancyStatus;
}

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
      `SELECT pa.id, pa.person_id, pa.apartment_id, a.block, a.unit_number,
              pa.relationship_type, pa.is_primary_contact, pa.can_view_finances,
              pa.is_active, pa.valid_from, pa.valid_to, pa.created_at, pa.updated_at
       FROM person_apartments pa
       INNER JOIN apartments a ON a.id = pa.apartment_id
       ORDER BY pa.is_active DESC, COALESCE(pa.valid_to, pa.updated_at) DESC, pa.valid_from DESC`
    ).all<{
      id: string;
      person_id: string;
      apartment_id: string;
      block: 'A' | 'B';
      unit_number: number;
      relationship_type: ApartmentRelationshipType;
      is_primary_contact: number;
      can_view_finances: number;
      is_active: number;
      valid_from: string;
      valid_to: string | null;
      created_at: string;
      updated_at: string;
    }>(),
  ]);

  const rolesByPerson = new Map<string, SystemRole[]>();
  for (const row of rolesRes.results ?? []) {
    const arr = rolesByPerson.get(row.person_id) ?? [];
    arr.push(row.role);
    rolesByPerson.set(row.person_id, arr);
  }

  interface PersonAptDto {
    relationshipId: string;
    apartmentId: string;
    block: 'A' | 'B';
    unitNumber: number;
    relationshipType: ApartmentRelationshipType;
    isPrimaryContact: boolean;
    canViewFinances: boolean;
    isActive: boolean;
    validFrom: string;
    validTo: string | null;
  }

  const nowIso = new Date().toISOString();
  const activeAptsByPerson = new Map<string, PersonAptDto[]>();
  const historyAptsByPerson = new Map<string, PersonAptDto[]>();

  for (const row of aptsRes.results ?? []) {
    const dto: PersonAptDto = {
      relationshipId: row.id,
      apartmentId: row.apartment_id,
      block: row.block,
      unitNumber: Number(row.unit_number),
      relationshipType: row.relationship_type,
      isPrimaryContact: row.is_primary_contact === 1,
      canViewFinances: row.can_view_finances === 1,
      isActive: row.is_active === 1,
      validFrom: row.valid_from,
      validTo: row.valid_to,
    };

    const isCurrentlyActive =
      row.is_active === 1 && row.valid_from <= nowIso && (!row.valid_to || row.valid_to > nowIso);

    if (isCurrentlyActive) {
      const arr = activeAptsByPerson.get(row.person_id) ?? [];
      arr.push(dto);
      activeAptsByPerson.set(row.person_id, arr);
    } else if (row.is_active === 0 || (row.valid_to !== null && row.valid_to <= nowIso)) {
      const arr = historyAptsByPerson.get(row.person_id) ?? [];
      arr.push(dto);
      historyAptsByPerson.set(row.person_id, arr);
    }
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
      apartments: activeAptsByPerson.get(p.id) ?? [],
      apartmentHistory: historyAptsByPerson.get(p.id) ?? [],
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
          ...item.apartments.flatMap((a) => [
            a.apartmentId,
            formatApartmentCode(a.block, a.unitNumber),
          ]),
          ...item.apartmentHistory.flatMap((a) => [
            a.apartmentId,
            formatApartmentCode(a.block, a.unitNumber),
          ]),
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
    const seenPairs = new Set<string>();
    for (const aptLink of body.apartments) {
      if (!aptLink.apartmentId || !VALID_RELATIONSHIPS.has(aptLink.relationshipType)) {
        throw new ApiHttpError(400, 'INVALID_APARTMENT_LINK', 'Invalid apartment relationship input.');
      }
      const pairKey = `${aptLink.apartmentId}::${aptLink.relationshipType}`;
      if (seenPairs.has(pairKey)) {
        throw new ApiHttpError(
          409,
          'ACTIVE_RELATIONSHIP_EXISTS',
          `Duplicate active ${aptLink.relationshipType} link for apartment ${aptLink.apartmentId}.`
        );
      }
      seenPairs.add(pairKey);

      const aptExists = await env.DB.prepare('SELECT id FROM apartments WHERE id = ? LIMIT 1')
        .bind(aptLink.apartmentId)
        .first<{ id: string }>();
      if (!aptExists) {
        throw new ApiHttpError(404, 'APARTMENT_NOT_FOUND', `Apartment ${aptLink.apartmentId} not found.`);
      }

      const relId = crypto.randomUUID();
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
          relId,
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
        ),
        prepareAuditLogStatement(env, {
          actorPersonId: manager.personId,
          action: 'admin.apartment_relationship.created',
          targetKind: 'person_apartment',
          targetId: relId,
          metadata: {
            personId,
            apartmentId: aptLink.apartmentId,
            relationshipType: aptLink.relationshipType,
            isPrimaryContact: Boolean(aptLink.isPrimaryContact),
            canViewFinances: canViewFinances === 1,
            validFrom: nowIso,
            validTo: null,
          },
          requestId: ctx.requestId,
          createdAt: nowIso,
        })
      );
    }
  }

  statements.push(
    prepareAuditLogStatement(env, {
      actorPersonId: manager.personId,
      action: 'admin.person.created',
      targetKind: 'person',
      targetId: personId,
      metadata: { roles, apartmentCount: body.apartments?.length ?? 0 },
      requestId: ctx.requestId,
      createdAt: nowIso,
    })
  );

  await env.DB.batch(statements);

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
    validFrom?: string;
    validTo?: string | null;
  }>(request);

  const apartmentId = (body.apartmentId || '').trim();
  const relationshipType = body.relationshipType;

  if (!apartmentId || !relationshipType || !VALID_RELATIONSHIPS.has(relationshipType)) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Valid apartmentId and relationshipType are required.');
  }

  const [personRow, aptRow] = await Promise.all([
    env.DB.prepare('SELECT id FROM people WHERE id = ? LIMIT 1').bind(targetPersonId).first<{ id: string }>(),
    env.DB.prepare('SELECT id, block, unit_number FROM apartments WHERE id = ? LIMIT 1')
      .bind(apartmentId)
      .first<{ id: string; block: 'A' | 'B'; unit_number: number }>(),
  ]);

  if (!personRow) throw new ApiHttpError(404, 'PERSON_NOT_FOUND', 'Person not found.');
  if (!aptRow) throw new ApiHttpError(404, 'APARTMENT_NOT_FOUND', 'Apartment not found.');

  const nowIso = new Date().toISOString();
  const validFromIso = body.validFrom ? normalizeIsoTimestamp(body.validFrom, 'validFrom') : nowIso;
  const validToIso =
    body.validTo !== undefined && body.validTo !== null && body.validTo !== ''
      ? normalizeIsoTimestamp(body.validTo, 'validTo')
      : null;

  if (validToIso !== null && validToIso < validFromIso) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'validTo cannot be earlier than validFrom.');
  }

  const existingSameType = await env.DB.prepare(
    `SELECT id, is_active, valid_from, valid_to
     FROM person_apartments
     WHERE person_id = ? AND apartment_id = ? AND relationship_type = ?`
  )
    .bind(targetPersonId, apartmentId, relationshipType)
    .all<{
      id: string;
      is_active: number;
      valid_from: string;
      valid_to: string | null;
    }>();

  for (const row of existingSameType.results ?? []) {
    if (row.is_active === 1) {
      throw new ApiHttpError(
        409,
        'ACTIVE_RELATIONSHIP_EXISTS',
        'An active relationship of this type already exists for this person and apartment.'
      );
    }
    if (periodsOverlap(validFromIso, validToIso, row.valid_from, row.valid_to)) {
      throw new ApiHttpError(
        409,
        'RELATIONSHIP_PERIOD_OVERLAP',
        'The specified relationship period overlaps with an existing historical period.'
      );
    }
  }

  // Default strictly to 0 (false) unless explicitly authorized true
  const canViewFinances = body.canViewFinances === true ? 1 : 0;
  const isPrimaryContact = body.isPrimaryContact === true ? 1 : 0;
  const relId = crypto.randomUUID();

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO person_apartments (
         id, person_id, apartment_id, relationship_type, is_primary_contact,
         can_view_finances, finance_access_granted_by, finance_access_granted_at,
         is_active, valid_from, valid_to, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`
    ).bind(
      relId,
      targetPersonId,
      apartmentId,
      relationshipType,
      isPrimaryContact,
      canViewFinances,
      canViewFinances === 1 ? manager.personId : null,
      canViewFinances === 1 ? nowIso : null,
      validFromIso,
      validToIso,
      nowIso,
      nowIso
    ),
    prepareAuditLogStatement(env, {
      actorPersonId: manager.personId,
      action: 'admin.apartment_relationship.created',
      targetKind: 'apartment',
      targetId: apartmentId,
      metadata: {
        relationshipId: relId,
        apartmentId,
        personId: targetPersonId,
        relationshipType,
        isPrimaryContact: isPrimaryContact === 1,
        canViewFinances: canViewFinances === 1,
        validFrom: validFromIso,
        validTo: validToIso,
      },
      requestId: ctx.requestId,
      createdAt: nowIso,
    }),
  ]);

  return jsonSuccess(
    {
      relationshipId: relId,
      personId: targetPersonId,
      apartmentId,
      block: aptRow.block,
      unitNumber: Number(aptRow.unit_number),
      relationshipType,
      isPrimaryContact: isPrimaryContact === 1,
      canViewFinances: canViewFinances === 1,
      validFrom: validFromIso,
      validTo: validToIso,
    },
    env,
    ctx,
    200
  );
}

export async function handleAdminUpdateApartmentLink(
  request: Request,
  env: Env,
  ctx: RequestContext,
  targetPersonId: string,
  relationshipId: string
): Promise<Response> {
  assertMethod(request, ['PATCH']);
  if (!isSameOriginAllowed(request, env)) {
    throw new ApiHttpError(403, 'ORIGIN_NOT_ALLOWED', 'Cross-origin request denied.');
  }
  const manager = await requireManager(request, env, ctx);

  const body = await parseJsonBody<{
    relationshipType?: ApartmentRelationshipType;
    isPrimaryContact?: boolean;
    canViewFinances?: boolean;
    validFrom?: string;
    validTo?: string | null;
  }>(request);

  if (
    body.relationshipType === undefined &&
    body.isPrimaryContact === undefined &&
    body.canViewFinances === undefined &&
    body.validFrom === undefined &&
    body.validTo === undefined
  ) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Provide at least one relationship field to update.');
  }

  const existing = await env.DB.prepare(
    `SELECT pa.id, pa.person_id, pa.apartment_id, pa.relationship_type, pa.is_primary_contact,
            pa.can_view_finances, pa.finance_access_granted_by, pa.finance_access_granted_at,
            pa.is_active, pa.valid_from, pa.valid_to, a.block, a.unit_number
     FROM person_apartments pa
     INNER JOIN apartments a ON a.id = pa.apartment_id
     WHERE pa.id = ? AND pa.person_id = ?
     LIMIT 1`
  )
    .bind(relationshipId, targetPersonId)
    .first<{
      id: string;
      person_id: string;
      apartment_id: string;
      relationship_type: ApartmentRelationshipType;
      is_primary_contact: number;
      can_view_finances: number;
      finance_access_granted_by: string | null;
      finance_access_granted_at: string | null;
      is_active: number;
      valid_from: string;
      valid_to: string | null;
      block: 'A' | 'B';
      unit_number: number;
    }>();

  if (!existing) {
    throw new ApiHttpError(404, 'RELATIONSHIP_NOT_FOUND', 'Apartment relationship not found.');
  }
  if (existing.is_active !== 1) {
    throw new ApiHttpError(
      409,
      'RELATIONSHIP_NOT_ACTIVE',
      'Historical terminated relationships cannot be edited; create a new relationship period instead.'
    );
  }

  const nextType = body.relationshipType ?? existing.relationship_type;
  if (!VALID_RELATIONSHIPS.has(nextType)) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Unsupported relationshipType.');
  }

  const nextPrimary =
    body.isPrimaryContact !== undefined
      ? Boolean(body.isPrimaryContact)
      : existing.is_primary_contact === 1;
  const nextFinance =
    body.canViewFinances !== undefined
      ? Boolean(body.canViewFinances)
      : existing.can_view_finances === 1;

  const nowIso = new Date().toISOString();
  const nextValidFrom =
    body.validFrom !== undefined
      ? normalizeIsoTimestamp(body.validFrom, 'validFrom')
      : existing.valid_from;
  const nextValidTo =
    body.validTo !== undefined
      ? body.validTo === null || body.validTo === ''
        ? null
        : normalizeIsoTimestamp(body.validTo, 'validTo')
      : existing.valid_to;

  if (nextValidTo !== null && nextValidTo < nextValidFrom) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'validTo cannot be earlier than validFrom.');
  }

  const existingSameTargetType = await env.DB.prepare(
    `SELECT id, is_active, valid_from, valid_to
     FROM person_apartments
     WHERE person_id = ? AND apartment_id = ? AND relationship_type = ? AND id != ?`
  )
    .bind(targetPersonId, existing.apartment_id, nextType, existing.id)
    .all<{
      id: string;
      is_active: number;
      valid_from: string;
      valid_to: string | null;
    }>();

  // If relationshipType changes, terminate the old active row and insert a new active row so full history is preserved.
  if (nextType !== existing.relationship_type) {
    const transitionFrom = body.validFrom !== undefined ? nextValidFrom : nowIso;
    const oldEnd = transitionFrom >= existing.valid_from ? transitionFrom : nowIso;
    if (nextValidTo !== null && nextValidTo < transitionFrom) {
      throw new ApiHttpError(400, 'VALIDATION_ERROR', 'validTo cannot be earlier than validFrom.');
    }

    for (const row of existingSameTargetType.results ?? []) {
      if (row.is_active === 1) {
        throw new ApiHttpError(
          409,
          'ACTIVE_RELATIONSHIP_EXISTS',
          'An active relationship of the target type already exists for this person and apartment.'
        );
      }
      if (periodsOverlap(transitionFrom, nextValidTo, row.valid_from, row.valid_to)) {
        throw new ApiHttpError(
          409,
          'RELATIONSHIP_PERIOD_OVERLAP',
          'The target relationship period overlaps with an existing historical period.'
        );
      }
    }

    const newRelationshipId = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE person_apartments
         SET is_active = 0, can_view_finances = 0, valid_to = ?, updated_at = ?
         WHERE id = ? AND person_id = ? AND is_active = 1`
      ).bind(oldEnd, nowIso, existing.id, targetPersonId),
      env.DB.prepare(
        `INSERT INTO person_apartments (
           id, person_id, apartment_id, relationship_type, is_primary_contact,
           can_view_finances, finance_access_granted_by, finance_access_granted_at,
           is_active, valid_from, valid_to, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`
      ).bind(
        newRelationshipId,
        targetPersonId,
        existing.apartment_id,
        nextType,
        nextPrimary ? 1 : 0,
        nextFinance ? 1 : 0,
        nextFinance ? manager.personId : null,
        nextFinance ? nowIso : null,
        transitionFrom,
        nextValidTo,
        nowIso,
        nowIso
      ),
      prepareAuditLogStatement(env, {
        actorPersonId: manager.personId,
        action: 'admin.apartment_relationship.updated',
        targetKind: 'apartment',
        targetId: existing.apartment_id,
        metadata: {
          apartmentId: existing.apartment_id,
          personId: targetPersonId,
          previousRelationshipId: existing.id,
          relationshipId: newRelationshipId,
          historyPreserved: true,
          previous: {
            relationshipType: existing.relationship_type,
            isPrimaryContact: existing.is_primary_contact === 1,
            canViewFinances: existing.can_view_finances === 1,
            validFrom: existing.valid_from,
            validTo: existing.valid_to,
          },
          next: {
            relationshipType: nextType,
            isPrimaryContact: nextPrimary,
            canViewFinances: nextFinance,
            validFrom: transitionFrom,
            validTo: nextValidTo,
          },
        },
        requestId: ctx.requestId,
        createdAt: nowIso,
      }),
    ]);

    return jsonSuccess(
      {
        relationshipId: newRelationshipId,
        previousRelationshipId: existing.id,
        personId: targetPersonId,
        apartmentId: existing.apartment_id,
        block: existing.block,
        unitNumber: Number(existing.unit_number),
        relationshipType: nextType,
        isPrimaryContact: nextPrimary,
        canViewFinances: nextFinance,
        validFrom: transitionFrom,
        validTo: nextValidTo,
      },
      env,
      ctx,
      200
    );
  }

  // Same relationshipType: validate no overlap with historical periods, update in place with atomic audit log.
  for (const row of existingSameTargetType.results ?? []) {
    if (periodsOverlap(nextValidFrom, nextValidTo, row.valid_from, row.valid_to)) {
      throw new ApiHttpError(
        409,
        'RELATIONSHIP_PERIOD_OVERLAP',
        'The updated relationship period overlaps with an existing record.'
      );
    }
  }

  const financeChanged = nextFinance !== (existing.can_view_finances === 1);
  const nextGrantedBy = financeChanged
    ? nextFinance
      ? manager.personId
      : null
    : existing.finance_access_granted_by;
  const nextGrantedAt = financeChanged
    ? nextFinance
      ? nowIso
      : null
    : existing.finance_access_granted_at;

  await env.DB.batch([
    env.DB.prepare(
      `UPDATE person_apartments
       SET is_primary_contact = ?,
           can_view_finances = ?,
           finance_access_granted_by = ?,
           finance_access_granted_at = ?,
           valid_from = ?,
           valid_to = ?,
           updated_at = ?
       WHERE id = ? AND person_id = ? AND is_active = 1`
    ).bind(
      nextPrimary ? 1 : 0,
      nextFinance ? 1 : 0,
      nextGrantedBy,
      nextGrantedAt,
      nextValidFrom,
      nextValidTo,
      nowIso,
      existing.id,
      targetPersonId
    ),
    prepareAuditLogStatement(env, {
      actorPersonId: manager.personId,
      action: 'admin.apartment_relationship.updated',
      targetKind: 'apartment',
      targetId: existing.apartment_id,
      metadata: {
        apartmentId: existing.apartment_id,
        personId: targetPersonId,
        relationshipId: existing.id,
        historyPreserved: false,
        previous: {
          relationshipType: existing.relationship_type,
          isPrimaryContact: existing.is_primary_contact === 1,
          canViewFinances: existing.can_view_finances === 1,
          validFrom: existing.valid_from,
          validTo: existing.valid_to,
        },
        next: {
          relationshipType: nextType,
          isPrimaryContact: nextPrimary,
          canViewFinances: nextFinance,
          validFrom: nextValidFrom,
          validTo: nextValidTo,
        },
      },
      requestId: ctx.requestId,
      createdAt: nowIso,
    }),
  ]);

  return jsonSuccess(
    {
      relationshipId: existing.id,
      personId: targetPersonId,
      apartmentId: existing.apartment_id,
      block: existing.block,
      unitNumber: Number(existing.unit_number),
      relationshipType: nextType,
      isPrimaryContact: nextPrimary,
      canViewFinances: nextFinance,
      validFrom: nextValidFrom,
      validTo: nextValidTo,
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

  const existing = await env.DB.prepare(
    `SELECT id, apartment_id, relationship_type, valid_from, can_view_finances
     FROM person_apartments
     WHERE id = ? AND person_id = ? AND is_active = 1
     LIMIT 1`
  )
    .bind(relationshipId, targetPersonId)
    .first<{
      id: string;
      apartment_id: string;
      relationship_type: ApartmentRelationshipType;
      valid_from: string;
      can_view_finances: number;
    }>();

  if (!existing) {
    throw new ApiHttpError(404, 'RELATIONSHIP_NOT_FOUND', 'Active apartment relationship not found.');
  }

  const nowIso = new Date().toISOString();
  const validToParam = ctx.url.searchParams.get('validTo');
  const terminationIso = validToParam ? normalizeIsoTimestamp(validToParam, 'validTo') : nowIso;
  if (terminationIso < existing.valid_from) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Termination date cannot be earlier than validFrom.');
  }

  const resBatch = await env.DB.batch([
    env.DB.prepare(
      `UPDATE person_apartments
       SET is_active = 0, can_view_finances = 0, valid_to = ?, updated_at = ?
       WHERE id = ? AND person_id = ? AND is_active = 1`
    ).bind(terminationIso, nowIso, relationshipId, targetPersonId),
    prepareAuditLogStatement(env, {
      actorPersonId: manager.personId,
      action: 'admin.apartment_relationship.ended',
      targetKind: 'apartment',
      targetId: existing.apartment_id,
      metadata: {
        relationshipId,
        apartmentId: existing.apartment_id,
        personId: targetPersonId,
        relationshipType: existing.relationship_type,
        validFrom: existing.valid_from,
        validTo: terminationIso,
        previousCanViewFinances: existing.can_view_finances === 1,
      },
      requestId: ctx.requestId,
      createdAt: nowIso,
    }),
  ]);

  if (Number(resBatch[0]?.meta?.changes ?? 0) === 0) {
    throw new ApiHttpError(404, 'RELATIONSHIP_NOT_FOUND', 'Active apartment relationship not found.');
  }

  return jsonSuccess(
    {
      revoked: true,
      relationshipId,
      apartmentId: existing.apartment_id,
      validTo: terminationIso,
    },
    env,
    ctx,
    200
  );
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

  const body = await parseJsonBody<{ canViewFinances?: boolean; relationshipId?: string }>(request);
  if (typeof body.canViewFinances !== 'boolean') {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Boolean canViewFinances is required.');
  }

  const activeLinksRes = body.relationshipId
    ? await env.DB.prepare(
        `SELECT id, relationship_type, can_view_finances
         FROM person_apartments
         WHERE id = ? AND person_id = ? AND apartment_id = ? AND is_active = 1`
      )
        .bind(body.relationshipId, targetPersonId, apartmentId)
        .all<{ id: string; relationship_type: string; can_view_finances: number }>()
    : await env.DB.prepare(
        `SELECT id, relationship_type, can_view_finances
         FROM person_apartments
         WHERE person_id = ? AND apartment_id = ? AND is_active = 1`
      )
        .bind(targetPersonId, apartmentId)
        .all<{ id: string; relationship_type: string; can_view_finances: number }>();

  const activeLinks = activeLinksRes.results ?? [];
  if (activeLinks.length === 0) {
    throw new ApiHttpError(
      404,
      'ACTIVE_RELATIONSHIP_NOT_FOUND',
      'No active apartment relationship found for this person and apartment.'
    );
  }

  const nowIso = new Date().toISOString();
  const val = body.canViewFinances ? 1 : 0;
  const previousCanViewFinances = activeLinks.some((l) => l.can_view_finances === 1);

  const updateStmt = body.relationshipId
    ? env.DB.prepare(
        `UPDATE person_apartments
         SET can_view_finances = ?,
             finance_access_granted_by = ?,
             finance_access_granted_at = ?,
             updated_at = ?
         WHERE id = ? AND person_id = ? AND apartment_id = ? AND is_active = 1`
      ).bind(
        val,
        body.canViewFinances ? manager.personId : null,
        body.canViewFinances ? nowIso : null,
        nowIso,
        body.relationshipId,
        targetPersonId,
        apartmentId
      )
    : env.DB.prepare(
        `UPDATE person_apartments
         SET can_view_finances = ?,
             finance_access_granted_by = ?,
             finance_access_granted_at = ?,
             updated_at = ?
         WHERE person_id = ? AND apartment_id = ? AND is_active = 1`
      ).bind(
        val,
        body.canViewFinances ? manager.personId : null,
        body.canViewFinances ? nowIso : null,
        nowIso,
        targetPersonId,
        apartmentId
      );

  await env.DB.batch([
    updateStmt,
    prepareAuditLogStatement(env, {
      actorPersonId: manager.personId,
      action: body.canViewFinances
        ? 'admin.finance_access.granted'
        : 'admin.finance_access.revoked',
      targetKind: 'apartment',
      targetId: apartmentId,
      metadata: {
        apartmentId,
        personId: targetPersonId,
        relationshipIds: activeLinks.map((l) => l.id),
        previousCanViewFinances,
        canViewFinances: body.canViewFinances,
      },
      requestId: ctx.requestId,
      createdAt: nowIso,
    }),
  ]);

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

  const blockFilter = (ctx.url.searchParams.get('block') || '').trim();
  const occupancyFilter = (ctx.url.searchParams.get('occupancyStatus') || '').trim();
  const q = (ctx.url.searchParams.get('q') || '').trim().toLowerCase();

  if (blockFilter && blockFilter !== 'A' && blockFilter !== 'B') {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', "block filter must be 'A' or 'B'.");
  }
  if (occupancyFilter && !VALID_OCCUPANCY_STATUSES.has(occupancyFilter)) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Unsupported occupancyStatus filter.');
  }

  const nowIso = new Date().toISOString();

  const [aptsRes, linksRes] = await Promise.all([
    env.DB.prepare(
      `SELECT id, block, unit_number, floor, layout, occupancy_status, created_at, updated_at
       FROM apartments
       ORDER BY block ASC, unit_number ASC`
    ).all<{
      id: string;
      block: 'A' | 'B';
      unit_number: number;
      floor: number | null;
      layout: string | null;
      occupancy_status: ApartmentOccupancyStatus;
      created_at: string;
      updated_at: string;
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

  const apartments = (aptsRes.results ?? [])
    .map((row) => ({
      apartmentId: row.id,
      block: row.block,
      unitNumber: Number(row.unit_number),
      floor: row.floor !== null ? Number(row.floor) : null,
      layout: row.layout,
      occupancyStatus: row.occupancy_status ?? 'unknown',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      people: peopleByApartment.get(row.id) ?? [],
    }))
    .filter((apt) => {
      if (blockFilter && apt.block !== blockFilter) return false;
      if (occupancyFilter && apt.occupancyStatus !== occupancyFilter) return false;
      if (q) {
        const hay = [
          apt.apartmentId,
          formatApartmentCode(apt.block, apt.unitNumber),
          apt.layout ?? '',
          ...apt.people.flatMap((p) => [p.legalOriginalName, p.email ?? '', p.phone ?? '']),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

  return jsonSuccess({ apartments }, env, ctx, 200);
}

export async function handleAdminCreateApartment(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertMethod(request, ['POST']);
  if (!isSameOriginAllowed(request, env)) {
    throw new ApiHttpError(403, 'ORIGIN_NOT_ALLOWED', 'Cross-origin request denied.');
  }
  const manager = await requireManager(request, env, ctx);

  const body = await parseJsonBody<{
    block?: unknown;
    unitNumber?: unknown;
    floor?: unknown;
    layout?: unknown;
    occupancyStatus?: unknown;
  }>(request);

  const block = parseBlockInput(body.block);
  const unitNumber = parseUnitNumberInput(body.unitNumber);
  const floor = parseFloorInput(body.floor);
  const layout = parseLayoutInput(body.layout);
  const occupancyStatus: ApartmentOccupancyStatus =
    body.occupancyStatus !== undefined ? parseOccupancyInput(body.occupancyStatus) : 'unknown';

  const unitConflict = await env.DB.prepare(
    'SELECT id FROM apartments WHERE block = ? AND unit_number = ? LIMIT 1'
  )
    .bind(block, unitNumber)
    .first<{ id: string }>();

  if (unitConflict) {
    throw new ApiHttpError(
      409,
      'APARTMENT_UNIT_CONFLICT',
      `Apartment ${formatApartmentCode(block, unitNumber)} already exists.`
    );
  }

  const preferredId = `${block}-${unitNumber}`;
  const idTaken = await env.DB.prepare('SELECT id FROM apartments WHERE id = ? LIMIT 1')
    .bind(preferredId)
    .first<{ id: string }>();
  const newId = idTaken ? `apt_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}` : preferredId;
  const nowIso = new Date().toISOString();

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO apartments (
         id, block, unit_number, floor, layout, occupancy_status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(newId, block, unitNumber, floor, layout, occupancyStatus, nowIso, nowIso),
    prepareAuditLogStatement(env, {
      actorPersonId: manager.personId,
      action: 'admin.apartment.created',
      targetKind: 'apartment',
      targetId: newId,
      metadata: {
        apartmentId: newId,
        block,
        unitNumber,
        formattedCode: formatApartmentCode(block, unitNumber),
        floor,
        layout,
        occupancyStatus,
      },
      requestId: ctx.requestId,
      createdAt: nowIso,
    }),
  ]);

  return jsonSuccess(
    {
      apartment: {
        apartmentId: newId,
        block,
        unitNumber,
        floor,
        layout,
        occupancyStatus,
        createdAt: nowIso,
        updatedAt: nowIso,
        people: [],
      },
    },
    env,
    ctx,
    201
  );
}

export async function handleAdminGetApartmentDetail(
  request: Request,
  env: Env,
  ctx: RequestContext,
  apartmentId: string
): Promise<Response> {
  assertMethod(request, ['GET']);
  await requireManager(request, env, ctx);

  const apt = await env.DB.prepare(
    `SELECT id, block, unit_number, floor, layout, occupancy_status, created_at, updated_at
     FROM apartments
     WHERE id = ?
     LIMIT 1`
  )
    .bind(apartmentId)
    .first<{
      id: string;
      block: 'A' | 'B';
      unit_number: number;
      floor: number | null;
      layout: string | null;
      occupancy_status: ApartmentOccupancyStatus;
      created_at: string;
      updated_at: string;
    }>();

  if (!apt) {
    throw new ApiHttpError(404, 'APARTMENT_NOT_FOUND', `Apartment ${apartmentId} not found.`);
  }

  const [linksRes, auditRes, chargesCountRow, paymentsCountRow, requestsCountRow] = await Promise.all([
    env.DB.prepare(
      `SELECT
         pa.id AS relationship_id,
         pa.apartment_id,
         pa.person_id,
         pa.relationship_type,
         pa.is_primary_contact,
         pa.can_view_finances,
         pa.is_active,
         pa.valid_from,
         pa.valid_to,
         pa.created_at,
         pa.updated_at,
         p.legal_original_name,
         p.email,
         p.phone,
         p.status
       FROM person_apartments pa
       INNER JOIN people p ON p.id = pa.person_id
       WHERE pa.apartment_id = ?
       ORDER BY pa.is_active DESC,
                pa.is_primary_contact DESC,
                CASE pa.relationship_type
                  WHEN 'owner' THEN 0
                  WHEN 'co_owner' THEN 1
                  WHEN 'tenant' THEN 2
                  WHEN 'family_member' THEN 3
                  ELSE 4
                END ASC,
                COALESCE(pa.valid_to, pa.updated_at) DESC,
                pa.valid_from DESC`
    )
      .bind(apartmentId)
      .all<{
        relationship_id: string;
        apartment_id: string;
        person_id: string;
        relationship_type: ApartmentRelationshipType;
        is_primary_contact: number;
        can_view_finances: number;
        is_active: number;
        valid_from: string;
        valid_to: string | null;
        created_at: string;
        updated_at: string;
        legal_original_name: string;
        email: string | null;
        phone: string | null;
        status: 'invited' | 'active' | 'suspended';
      }>(),
    env.DB.prepare(
      `SELECT al.id, al.actor_person_id, p.legal_original_name AS actor_name,
              al.action, al.target_kind, al.target_id, al.metadata_json, al.request_id, al.created_at
       FROM audit_log al
       LEFT JOIN people p ON p.id = al.actor_person_id
       WHERE (al.target_kind = 'apartment' AND al.target_id = ?)
          OR json_extract(al.metadata_json, '$.apartmentId') = ?
          OR json_extract(al.metadata_json, '$.sourceApartmentId') = ?
       ORDER BY al.created_at DESC
       LIMIT 100`
    )
      .bind(apartmentId, apartmentId, apartmentId)
      .all<{
        id: string;
        actor_person_id: string | null;
        actor_name: string | null;
        action: string;
        target_kind: string;
        target_id: string;
        metadata_json: string;
        request_id: string;
        created_at: string;
      }>(),
    env.DB.prepare('SELECT COUNT(*) AS count FROM charges WHERE apartment_id = ?')
      .bind(apartmentId)
      .first<{ count: number }>(),
    env.DB.prepare('SELECT COUNT(*) AS count FROM payments WHERE apartment_id = ?')
      .bind(apartmentId)
      .first<{ count: number }>(),
    env.DB.prepare('SELECT COUNT(*) AS count FROM requests WHERE apartment_id = ?')
      .bind(apartmentId)
      .first<{ count: number }>(),
  ]);

  const nowIso = new Date().toISOString();
  const activeRelationships: Array<{
    relationshipId: string;
    personId: string;
    legalOriginalName: string;
    email: string | null;
    phone: string | null;
    status: 'invited' | 'active' | 'suspended';
    relationshipType: ApartmentRelationshipType;
    isPrimaryContact: boolean;
    canViewFinances: boolean;
    isActive: boolean;
    validFrom: string;
    validTo: string | null;
    createdAt: string;
    updatedAt: string;
  }> = [];
  const historicalRelationships: typeof activeRelationships = [];

  for (const row of linksRes.results ?? []) {
    const dto = {
      relationshipId: row.relationship_id,
      personId: row.person_id,
      legalOriginalName: row.legal_original_name,
      email: row.email,
      phone: row.phone,
      status: row.status,
      relationshipType: row.relationship_type,
      isPrimaryContact: row.is_primary_contact === 1,
      canViewFinances: row.can_view_finances === 1,
      isActive: row.is_active === 1,
      validFrom: row.valid_from,
      validTo: row.valid_to,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };

    const isCurrentlyActive =
      row.is_active === 1 && row.valid_from <= nowIso && (!row.valid_to || row.valid_to > nowIso);

    if (isCurrentlyActive) {
      activeRelationships.push(dto);
    } else if (row.is_active === 0 || (row.valid_to !== null && row.valid_to <= nowIso)) {
      historicalRelationships.push(dto);
    }
  }

  const auditHistory = (auditRes.results ?? []).map((row) => ({
    id: row.id,
    actorPersonId: row.actor_person_id,
    actorName: row.actor_name,
    action: row.action,
    targetKind: row.target_kind,
    targetId: row.target_id,
    metadata: JSON.parse(row.metadata_json || '{}') as Record<string, unknown>,
    requestId: row.request_id,
    createdAt: row.created_at,
  }));

  return jsonSuccess(
    {
      apartment: {
        apartmentId: apt.id,
        block: apt.block,
        unitNumber: Number(apt.unit_number),
        floor: apt.floor !== null ? Number(apt.floor) : null,
        layout: apt.layout,
        occupancyStatus: apt.occupancy_status ?? 'unknown',
        createdAt: apt.created_at,
        updatedAt: apt.updated_at,
      },
      activeRelationships,
      historicalRelationships,
      auditHistory,
      dependencies: {
        activeRelationshipsCount: activeRelationships.length,
        financeRecordsCount:
          Number(chargesCountRow?.count ?? 0) + Number(paymentsCountRow?.count ?? 0),
        serviceDeskRequestsCount: Number(requestsCountRow?.count ?? 0),
      },
    },
    env,
    ctx,
    200
  );
}

export async function handleAdminUpdateApartment(
  request: Request,
  env: Env,
  ctx: RequestContext,
  apartmentId: string
): Promise<Response> {
  assertMethod(request, ['PATCH']);
  if (!isSameOriginAllowed(request, env)) {
    throw new ApiHttpError(403, 'ORIGIN_NOT_ALLOWED', 'Cross-origin request denied.');
  }
  const manager = await requireManager(request, env, ctx);

  const body = await parseJsonBody<{
    floor?: unknown;
    layout?: unknown;
    occupancyStatus?: unknown;
    block?: unknown;
    unitNumber?: unknown;
  }>(request);

  if (body.block !== undefined || body.unitNumber !== undefined) {
    throw new ApiHttpError(
      400,
      'USE_PROTECTED_UNIT_ENDPOINT',
      'Changing block or unitNumber requires the protected /unit endpoint.'
    );
  }

  if (
    body.floor === undefined &&
    body.layout === undefined &&
    body.occupancyStatus === undefined
  ) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'Provide at least one field (floor, layout, occupancyStatus) to update.'
    );
  }

  const current = await env.DB.prepare(
    `SELECT id, block, unit_number, floor, layout, occupancy_status, created_at, updated_at
     FROM apartments WHERE id = ? LIMIT 1`
  )
    .bind(apartmentId)
    .first<{
      id: string;
      block: 'A' | 'B';
      unit_number: number;
      floor: number | null;
      layout: string | null;
      occupancy_status: ApartmentOccupancyStatus;
      created_at: string;
      updated_at: string;
    }>();

  if (!current) {
    throw new ApiHttpError(404, 'APARTMENT_NOT_FOUND', `Apartment ${apartmentId} not found.`);
  }

  const nextFloor = body.floor !== undefined ? parseFloorInput(body.floor) : current.floor;
  const nextLayout = body.layout !== undefined ? parseLayoutInput(body.layout) : current.layout;
  const nextOccupancy =
    body.occupancyStatus !== undefined
      ? parseOccupancyInput(body.occupancyStatus)
      : current.occupancy_status;

  const paramsChanged = nextFloor !== current.floor || nextLayout !== current.layout;
  const occupancyChanged = nextOccupancy !== current.occupancy_status;

  if (!paramsChanged && !occupancyChanged) {
    return jsonSuccess(
      {
        apartment: {
          apartmentId: current.id,
          block: current.block,
          unitNumber: Number(current.unit_number),
          floor: current.floor !== null ? Number(current.floor) : null,
          layout: current.layout,
          occupancyStatus: current.occupancy_status,
          createdAt: current.created_at,
          updatedAt: current.updated_at,
        },
      },
      env,
      ctx,
      200
    );
  }

  const nowIso = new Date().toISOString();
  const statements: D1PreparedStatement[] = [
    env.DB.prepare(
      `UPDATE apartments
       SET floor = ?, layout = ?, occupancy_status = ?, updated_at = ?
       WHERE id = ?`
    ).bind(nextFloor, nextLayout, nextOccupancy, nowIso, apartmentId),
  ];

  if (paramsChanged) {
    statements.push(
      prepareAuditLogStatement(env, {
        actorPersonId: manager.personId,
        action: 'admin.apartment.updated',
        targetKind: 'apartment',
        targetId: apartmentId,
        metadata: {
          apartmentId,
          previousValues: { floor: current.floor, layout: current.layout },
          newValues: { floor: nextFloor, layout: nextLayout },
        },
        requestId: ctx.requestId,
        createdAt: nowIso,
      })
    );
  }

  if (occupancyChanged) {
    statements.push(
      prepareAuditLogStatement(env, {
        actorPersonId: manager.personId,
        action: 'admin.apartment.occupancy_updated',
        targetKind: 'apartment',
        targetId: apartmentId,
        metadata: {
          apartmentId,
          previousOccupancyStatus: current.occupancy_status,
          occupancyStatus: nextOccupancy,
        },
        requestId: ctx.requestId,
        createdAt: nowIso,
      })
    );
  }

  await env.DB.batch(statements);

  return jsonSuccess(
    {
      apartment: {
        apartmentId: current.id,
        block: current.block,
        unitNumber: Number(current.unit_number),
        floor: nextFloor,
        layout: nextLayout,
        occupancyStatus: nextOccupancy,
        createdAt: current.created_at,
        updatedAt: nowIso,
      },
    },
    env,
    ctx,
    200
  );
}

export async function handleAdminUpdateApartmentOccupancy(
  request: Request,
  env: Env,
  ctx: RequestContext,
  apartmentId: string
): Promise<Response> {
  assertMethod(request, ['PATCH']);
  if (!isSameOriginAllowed(request, env)) {
    throw new ApiHttpError(403, 'ORIGIN_NOT_ALLOWED', 'Cross-origin request denied.');
  }
  const manager = await requireManager(request, env, ctx);

  const body = await parseJsonBody<{ occupancyStatus?: unknown }>(request);
  const nextOccupancy = parseOccupancyInput(body.occupancyStatus);

  const current = await env.DB.prepare(
    `SELECT id, block, unit_number, floor, layout, occupancy_status, created_at, updated_at
     FROM apartments WHERE id = ? LIMIT 1`
  )
    .bind(apartmentId)
    .first<{
      id: string;
      block: 'A' | 'B';
      unit_number: number;
      floor: number | null;
      layout: string | null;
      occupancy_status: ApartmentOccupancyStatus;
      created_at: string;
      updated_at: string;
    }>();

  if (!current) {
    throw new ApiHttpError(404, 'APARTMENT_NOT_FOUND', `Apartment ${apartmentId} not found.`);
  }

  if (nextOccupancy === current.occupancy_status) {
    return jsonSuccess(
      {
        apartment: {
          apartmentId: current.id,
          block: current.block,
          unitNumber: Number(current.unit_number),
          floor: current.floor !== null ? Number(current.floor) : null,
          layout: current.layout,
          occupancyStatus: current.occupancy_status,
          createdAt: current.created_at,
          updatedAt: current.updated_at,
        },
      },
      env,
      ctx,
      200
    );
  }

  const nowIso = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare(
      'UPDATE apartments SET occupancy_status = ?, updated_at = ? WHERE id = ?'
    ).bind(nextOccupancy, nowIso, apartmentId),
    prepareAuditLogStatement(env, {
      actorPersonId: manager.personId,
      action: 'admin.apartment.occupancy_updated',
      targetKind: 'apartment',
      targetId: apartmentId,
      metadata: {
        apartmentId,
        previousOccupancyStatus: current.occupancy_status,
        occupancyStatus: nextOccupancy,
      },
      requestId: ctx.requestId,
      createdAt: nowIso,
    }),
  ]);

  return jsonSuccess(
    {
      apartment: {
        apartmentId: current.id,
        block: current.block,
        unitNumber: Number(current.unit_number),
        floor: current.floor !== null ? Number(current.floor) : null,
        layout: current.layout,
        occupancyStatus: nextOccupancy,
        createdAt: current.created_at,
        updatedAt: nowIso,
      },
    },
    env,
    ctx,
    200
  );
}

export async function handleAdminUpdateApartmentUnit(
  request: Request,
  env: Env,
  ctx: RequestContext,
  apartmentId: string
): Promise<Response> {
  assertMethod(request, ['PATCH']);
  if (!isSameOriginAllowed(request, env)) {
    throw new ApiHttpError(403, 'ORIGIN_NOT_ALLOWED', 'Cross-origin request denied.');
  }
  const manager = await requireManager(request, env, ctx);

  const body = await parseJsonBody<{
    block?: unknown;
    unitNumber?: unknown;
    reason?: unknown;
  }>(request);

  const nextBlock = parseBlockInput(body.block);
  const nextUnitNumber = parseUnitNumberInput(body.unitNumber);
  const reason = typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim().slice(0, 240) : null;

  const current = await env.DB.prepare(
    `SELECT id, block, unit_number, floor, layout, occupancy_status, created_at, updated_at
     FROM apartments WHERE id = ? LIMIT 1`
  )
    .bind(apartmentId)
    .first<{
      id: string;
      block: 'A' | 'B';
      unit_number: number;
      floor: number | null;
      layout: string | null;
      occupancy_status: ApartmentOccupancyStatus;
      created_at: string;
      updated_at: string;
    }>();

  if (!current) {
    throw new ApiHttpError(404, 'APARTMENT_NOT_FOUND', `Apartment ${apartmentId} not found.`);
  }

  const conflict = await env.DB.prepare(
    'SELECT id FROM apartments WHERE block = ? AND unit_number = ? AND id != ? LIMIT 1'
  )
    .bind(nextBlock, nextUnitNumber, apartmentId)
    .first<{ id: string }>();

  if (conflict) {
    throw new ApiHttpError(
      409,
      'APARTMENT_UNIT_CONFLICT',
      `Apartment ${formatApartmentCode(nextBlock, nextUnitNumber)} already exists.`
    );
  }

  if (current.block === nextBlock && Number(current.unit_number) === nextUnitNumber) {
    return jsonSuccess(
      {
        apartment: {
          apartmentId: current.id,
          block: current.block,
          unitNumber: Number(current.unit_number),
          floor: current.floor !== null ? Number(current.floor) : null,
          layout: current.layout,
          occupancyStatus: current.occupancy_status,
          createdAt: current.created_at,
          updatedAt: current.updated_at,
        },
      },
      env,
      ctx,
      200
    );
  }

  const nowIso = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare(
      'UPDATE apartments SET block = ?, unit_number = ?, updated_at = ? WHERE id = ?'
    ).bind(nextBlock, nextUnitNumber, nowIso, apartmentId),
    prepareAuditLogStatement(env, {
      actorPersonId: manager.personId,
      action: 'admin.apartment.unit_changed',
      targetKind: 'apartment',
      targetId: apartmentId,
      metadata: {
        apartmentId,
        previousBlock: current.block,
        previousUnitNumber: Number(current.unit_number),
        previousFormattedCode: formatApartmentCode(current.block, Number(current.unit_number)),
        block: nextBlock,
        unitNumber: nextUnitNumber,
        formattedCode: formatApartmentCode(nextBlock, nextUnitNumber),
        reason,
      },
      requestId: ctx.requestId,
      createdAt: nowIso,
    }),
  ]);

  return jsonSuccess(
    {
      apartment: {
        apartmentId: current.id,
        block: nextBlock,
        unitNumber: nextUnitNumber,
        floor: current.floor !== null ? Number(current.floor) : null,
        layout: current.layout,
        occupancyStatus: current.occupancy_status,
        createdAt: current.created_at,
        updatedAt: nowIso,
      },
    },
    env,
    ctx,
    200
  );
}

export async function handleAdminGetApartmentHistory(
  request: Request,
  env: Env,
  ctx: RequestContext,
  apartmentId: string
): Promise<Response> {
  assertMethod(request, ['GET']);
  await requireManager(request, env, ctx);

  const apt = await env.DB.prepare('SELECT id FROM apartments WHERE id = ? LIMIT 1')
    .bind(apartmentId)
    .first<{ id: string }>();

  if (!apt) {
    throw new ApiHttpError(404, 'APARTMENT_NOT_FOUND', `Apartment ${apartmentId} not found.`);
  }

  const [relRes, auditRes] = await Promise.all([
    env.DB.prepare(
      `SELECT pa.id AS relationship_id, pa.person_id, p.legal_original_name, p.email, p.phone, p.status,
              pa.relationship_type, pa.is_primary_contact, pa.can_view_finances,
              pa.is_active, pa.valid_from, pa.valid_to, pa.created_at, pa.updated_at
       FROM person_apartments pa
       INNER JOIN people p ON p.id = pa.person_id
       WHERE pa.apartment_id = ?
       ORDER BY pa.is_active DESC, COALESCE(pa.valid_to, pa.updated_at) DESC, pa.valid_from DESC`
    )
      .bind(apartmentId)
      .all<{
        relationship_id: string;
        person_id: string;
        legal_original_name: string;
        email: string | null;
        phone: string | null;
        status: 'invited' | 'active' | 'suspended';
        relationship_type: ApartmentRelationshipType;
        is_primary_contact: number;
        can_view_finances: number;
        is_active: number;
        valid_from: string;
        valid_to: string | null;
        created_at: string;
        updated_at: string;
      }>(),
    env.DB.prepare(
      `SELECT al.id, al.actor_person_id, p.legal_original_name AS actor_name,
              al.action, al.target_kind, al.target_id, al.metadata_json, al.request_id, al.created_at
       FROM audit_log al
       LEFT JOIN people p ON p.id = al.actor_person_id
       WHERE (al.target_kind = 'apartment' AND al.target_id = ?)
          OR json_extract(al.metadata_json, '$.apartmentId') = ?
          OR json_extract(al.metadata_json, '$.sourceApartmentId') = ?
       ORDER BY al.created_at DESC
       LIMIT 100`
    )
      .bind(apartmentId, apartmentId, apartmentId)
      .all<{
        id: string;
        actor_person_id: string | null;
        actor_name: string | null;
        action: string;
        target_kind: string;
        target_id: string;
        metadata_json: string;
        request_id: string;
        created_at: string;
      }>(),
  ]);

  return jsonSuccess(
    {
      apartmentId,
      relationships: (relRes.results ?? []).map((row) => ({
        relationshipId: row.relationship_id,
        personId: row.person_id,
        legalOriginalName: row.legal_original_name,
        email: row.email,
        phone: row.phone,
        status: row.status,
        relationshipType: row.relationship_type,
        isPrimaryContact: row.is_primary_contact === 1,
        canViewFinances: row.can_view_finances === 1,
        isActive: row.is_active === 1,
        validFrom: row.valid_from,
        validTo: row.valid_to,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      })),
      auditEvents: (auditRes.results ?? []).map((row) => ({
        id: row.id,
        actorPersonId: row.actor_person_id,
        actorName: row.actor_name,
        action: row.action,
        targetKind: row.target_kind,
        targetId: row.target_id,
        metadata: JSON.parse(row.metadata_json || '{}') as Record<string, unknown>,
        requestId: row.request_id,
        createdAt: row.created_at,
      })),
    },
    env,
    ctx,
    200
  );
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

export async function handleAdminTransferApartmentLink(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertMethod(request, ['POST']);
  if (!isSameOriginAllowed(request, env)) {
    throw new ApiHttpError(403, 'ORIGIN_NOT_ALLOWED', 'Cross-origin request denied.');
  }
  const manager = await requireManager(request, env, ctx);

  const body = await parseJsonBody<{
    sourceRelationshipId?: unknown;
    targetApartmentId?: unknown;
    relationshipType?: unknown;
    isPrimaryContact?: unknown;
    canViewFinances?: unknown;
    transferDate?: unknown;
    reason?: unknown;
    sourceOccupancyStatus?: unknown;
    targetOccupancyStatus?: unknown;
  }>(request);

  const sourceRelationshipId =
    typeof body.sourceRelationshipId === 'string' ? body.sourceRelationshipId.trim() : '';
  const targetApartmentId =
    typeof body.targetApartmentId === 'string' ? body.targetApartmentId.trim() : '';

  if (!sourceRelationshipId || !targetApartmentId) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'sourceRelationshipId and targetApartmentId are required.'
    );
  }

  const [sourceRel, targetApt] = await Promise.all([
    env.DB.prepare(
      `SELECT pa.id, pa.person_id, pa.apartment_id, pa.relationship_type, pa.is_primary_contact,
              pa.can_view_finances, pa.is_active, pa.valid_from, pa.valid_to,
              a.block AS source_block, a.unit_number AS source_unit_number,
              a.occupancy_status AS source_occupancy_status,
              p.legal_original_name AS person_name
       FROM person_apartments pa
       INNER JOIN apartments a ON a.id = pa.apartment_id
       INNER JOIN people p ON p.id = pa.person_id
       WHERE pa.id = ?
       LIMIT 1`
    )
      .bind(sourceRelationshipId)
      .first<{
        id: string;
        person_id: string;
        apartment_id: string;
        relationship_type: ApartmentRelationshipType;
        is_primary_contact: number;
        can_view_finances: number;
        is_active: number;
        valid_from: string;
        valid_to: string | null;
        source_block: 'A' | 'B';
        source_unit_number: number;
        source_occupancy_status: ApartmentOccupancyStatus;
        person_name: string;
      }>(),
    env.DB.prepare(
      `SELECT id, block, unit_number, occupancy_status
       FROM apartments WHERE id = ? LIMIT 1`
    )
      .bind(targetApartmentId)
      .first<{
        id: string;
        block: 'A' | 'B';
        unit_number: number;
        occupancy_status: ApartmentOccupancyStatus;
      }>(),
  ]);

  if (!sourceRel) {
    throw new ApiHttpError(404, 'RELATIONSHIP_NOT_FOUND', 'Source apartment relationship not found.');
  }
  if (sourceRel.is_active !== 1) {
    throw new ApiHttpError(
      409,
      'RELATIONSHIP_NOT_ACTIVE',
      'Only active apartment relationships can be transferred.'
    );
  }
  if (!targetApt) {
    throw new ApiHttpError(404, 'APARTMENT_NOT_FOUND', `Target apartment ${targetApartmentId} not found.`);
  }
  if (sourceRel.apartment_id === targetApartmentId) {
    throw new ApiHttpError(
      400,
      'SAME_APARTMENT_TRANSFER',
      'Target apartment must differ from the current apartment.'
    );
  }

  const nextRelType: ApartmentRelationshipType =
    body.relationshipType !== undefined
      ? VALID_RELATIONSHIPS.has(body.relationshipType as ApartmentRelationshipType)
        ? (body.relationshipType as ApartmentRelationshipType)
        : (() => {
            throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Unsupported relationshipType.');
          })()
      : sourceRel.relationship_type;

  const nextPrimary =
    typeof body.isPrimaryContact === 'boolean'
      ? body.isPrimaryContact
      : sourceRel.is_primary_contact === 1;
  const nextFinance =
    typeof body.canViewFinances === 'boolean'
      ? body.canViewFinances
      : sourceRel.can_view_finances === 1;

  const nowIso = new Date().toISOString();
  const transferIso = body.transferDate
    ? normalizeIsoTimestamp(body.transferDate, 'transferDate')
    : nowIso;
  if (transferIso < sourceRel.valid_from) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'transferDate cannot be earlier than source relationship validFrom.'
    );
  }

  const reason =
    typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim().slice(0, 240) : null;
  const nextSourceOccupancy =
    body.sourceOccupancyStatus !== undefined
      ? parseOccupancyInput(body.sourceOccupancyStatus)
      : null;
  const nextTargetOccupancy =
    body.targetOccupancyStatus !== undefined
      ? parseOccupancyInput(body.targetOccupancyStatus)
      : null;

  const targetConflictRes = await env.DB.prepare(
    `SELECT id, is_active, valid_from, valid_to
     FROM person_apartments
     WHERE person_id = ? AND apartment_id = ? AND relationship_type = ?`
  )
    .bind(sourceRel.person_id, targetApartmentId, nextRelType)
    .all<{
      id: string;
      is_active: number;
      valid_from: string;
      valid_to: string | null;
    }>();

  for (const row of targetConflictRes.results ?? []) {
    if (row.is_active === 1) {
      throw new ApiHttpError(
        409,
        'ACTIVE_RELATIONSHIP_EXISTS',
        'This person already has an active relationship of this type in the target apartment.'
      );
    }
    if (periodsOverlap(transferIso, null, row.valid_from, row.valid_to)) {
      throw new ApiHttpError(
        409,
        'RELATIONSHIP_PERIOD_OVERLAP',
        'Transfer date overlaps with an existing historical period on the target apartment.'
      );
    }
  }

  const newRelationshipId = crypto.randomUUID();
  const statements: D1PreparedStatement[] = [
    env.DB.prepare(
      `UPDATE person_apartments
       SET is_active = 0, can_view_finances = 0, valid_to = ?, updated_at = ?
       WHERE id = ? AND is_active = 1`
    ).bind(transferIso, nowIso, sourceRel.id),
    env.DB.prepare(
      `INSERT INTO person_apartments (
         id, person_id, apartment_id, relationship_type, is_primary_contact,
         can_view_finances, finance_access_granted_by, finance_access_granted_at,
         is_active, valid_from, valid_to, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, NULL, ?, ?)`
    ).bind(
      newRelationshipId,
      sourceRel.person_id,
      targetApartmentId,
      nextRelType,
      nextPrimary ? 1 : 0,
      nextFinance ? 1 : 0,
      nextFinance ? manager.personId : null,
      nextFinance ? nowIso : null,
      transferIso,
      nowIso,
      nowIso
    ),
  ];

  if (nextSourceOccupancy && nextSourceOccupancy !== sourceRel.source_occupancy_status) {
    statements.push(
      env.DB.prepare('UPDATE apartments SET occupancy_status = ?, updated_at = ? WHERE id = ?').bind(
        nextSourceOccupancy,
        nowIso,
        sourceRel.apartment_id
      )
    );
  }
  if (nextTargetOccupancy && nextTargetOccupancy !== targetApt.occupancy_status) {
    statements.push(
      env.DB.prepare('UPDATE apartments SET occupancy_status = ?, updated_at = ? WHERE id = ?').bind(
        nextTargetOccupancy,
        nowIso,
        targetApartmentId
      )
    );
  }

  statements.push(
    prepareAuditLogStatement(env, {
      actorPersonId: manager.personId,
      action: 'admin.apartment_relationship.transferred',
      targetKind: 'apartment',
      targetId: targetApartmentId,
      metadata: {
        personId: sourceRel.person_id,
        personName: sourceRel.person_name,
        sourceRelationshipId: sourceRel.id,
        sourceApartmentId: sourceRel.apartment_id,
        sourceFormattedCode: formatApartmentCode(
          sourceRel.source_block,
          Number(sourceRel.source_unit_number)
        ),
        apartmentId: targetApartmentId,
        targetApartmentId,
        targetFormattedCode: formatApartmentCode(targetApt.block, Number(targetApt.unit_number)),
        newRelationshipId,
        relationshipType: nextRelType,
        previousRelationshipType: sourceRel.relationship_type,
        isPrimaryContact: nextPrimary,
        canViewFinances: nextFinance,
        transferDate: transferIso,
        reason,
        financesAndRequestsPreserved: true,
      },
      requestId: ctx.requestId,
      createdAt: nowIso,
    })
  );

  const results = await env.DB.batch(statements);
  if (Number(results[0]?.meta?.changes ?? 0) !== 1) {
    throw new ApiHttpError(
      409,
      'RELATIONSHIP_NOT_ACTIVE',
      'Source relationship was modified concurrently.'
    );
  }

  return jsonSuccess(
    {
      transferred: true,
      personId: sourceRel.person_id,
      sourceRelationshipId: sourceRel.id,
      sourceApartmentId: sourceRel.apartment_id,
      newRelationshipId,
      targetApartmentId,
      block: targetApt.block,
      unitNumber: Number(targetApt.unit_number),
      relationshipType: nextRelType,
      isPrimaryContact: nextPrimary,
      canViewFinances: nextFinance,
      transferDate: transferIso,
    },
    env,
    ctx,
    200
  );
}

export async function handleAdminUpdatePerson(
  request: Request,
  env: Env,
  ctx: RequestContext,
  targetPersonId: string
): Promise<Response> {
  assertMethod(request, ['PATCH']);
  if (!isSameOriginAllowed(request, env)) {
    throw new ApiHttpError(403, 'ORIGIN_NOT_ALLOWED', 'Cross-origin request denied.');
  }
  const manager = await requireManager(request, env, ctx);

  const body = await parseJsonBody<{
    legalOriginalName?: unknown;
    phone?: unknown;
    preferredLanguage?: unknown;
    email?: unknown;
  }>(request);

  const current = await env.DB.prepare(
    `SELECT id, email, email_normalized, phone, legal_original_name, preferred_language
     FROM people WHERE id = ? LIMIT 1`
  )
    .bind(targetPersonId)
    .first<{
      id: string;
      email: string | null;
      email_normalized: string | null;
      phone: string | null;
      legal_original_name: string;
      preferred_language: string;
    }>();

  if (!current) {
    throw new ApiHttpError(404, 'PERSON_NOT_FOUND', 'Person not found.');
  }

  const nextName =
    body.legalOriginalName !== undefined
      ? typeof body.legalOriginalName === 'string' && body.legalOriginalName.trim().length >= 2
        ? body.legalOriginalName.trim().slice(0, 120)
        : (() => {
            throw new ApiHttpError(
              400,
              'VALIDATION_ERROR',
              'legalOriginalName must be at least 2 characters.'
            );
          })()
      : current.legal_original_name;

  const nextPhone =
    body.phone !== undefined
      ? body.phone === null || body.phone === ''
        ? null
        : typeof body.phone === 'string'
        ? body.phone.trim().slice(0, 40) || null
        : (() => {
            throw new ApiHttpError(400, 'VALIDATION_ERROR', 'phone must be a string or null.');
          })()
      : current.phone;

  const nextLang =
    body.preferredLanguage !== undefined
      ? typeof body.preferredLanguage === 'string' && VALID_LANGUAGES.has(body.preferredLanguage)
        ? body.preferredLanguage
        : (() => {
            throw new ApiHttpError(400, 'INVALID_LANGUAGE', 'Unsupported preferredLanguage.');
          })()
      : current.preferred_language;

  let nextEmail = current.email;
  let nextEmailNorm = current.email_normalized;
  if (body.email !== undefined && typeof body.email === 'string') {
    const normalized = normalizeEmail(body.email);
    if (!normalized) {
      throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Valid email is required.');
    }
    if (normalized !== current.email_normalized) {
      const conflict = await env.DB.prepare(
        'SELECT id FROM people WHERE email_normalized = ? AND id != ? LIMIT 1'
      )
        .bind(normalized, targetPersonId)
        .first<{ id: string }>();
      if (conflict) {
        throw new ApiHttpError(409, 'EMAIL_ALREADY_EXISTS', 'Another account already uses this email.');
      }
      nextEmail = normalized;
      nextEmailNorm = normalized;
    }
  }

  const nowIso = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE people
       SET legal_original_name = ?, phone = ?, preferred_language = ?,
           email = ?, email_normalized = ?, updated_at = ?
       WHERE id = ?`
    ).bind(nextName, nextPhone, nextLang, nextEmail, nextEmailNorm, nowIso, targetPersonId),
    prepareAuditLogStatement(env, {
      actorPersonId: manager.personId,
      action: 'admin.person.updated',
      targetKind: 'person',
      targetId: targetPersonId,
      metadata: {
        legalOriginalName: nextName,
        phone: nextPhone,
        preferredLanguage: nextLang,
        emailChanged: nextEmailNorm !== current.email_normalized,
        previousValues: {
          legalOriginalName: current.legal_original_name,
          phone: current.phone,
          preferredLanguage: current.preferred_language,
          email: current.email,
        },
        newValues: {
          legalOriginalName: nextName,
          phone: nextPhone,
          preferredLanguage: nextLang,
          email: nextEmail,
        },
      },
      requestId: ctx.requestId,
      createdAt: nowIso,
    }),
  ]);

  return jsonSuccess(
    {
      personId: targetPersonId,
      legalOriginalName: nextName,
      phone: nextPhone,
      preferredLanguage: nextLang,
      email: nextEmail,
      updatedAt: nowIso,
    },
    env,
    ctx,
    200
  );
}


