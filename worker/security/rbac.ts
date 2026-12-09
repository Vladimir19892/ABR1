import { ApiHttpError } from '../http/response';
import type { ApartmentRelationshipType, Env, RequestContext, SystemRole } from '../types';
import {
  buildClearSessionCookie,
  resolveSession,
  verifyCsrfForSession,
  type ActiveSession,
} from './session';

export interface AuthenticatedApartmentAccess {
  relationshipId: string;
  apartmentId: string;
  block: 'A' | 'B';
  unitNumber: number;
  floor: number | null;
  layout: string | null;
  relationshipType: ApartmentRelationshipType;
  isPrimary: boolean;
  isPrimaryContact: boolean;
  canViewFinances: boolean;
  validFrom: string;
  validTo: string | null;
}

export interface NotificationPrefs {
  charges: boolean;
  payments: boolean;
  requests: boolean;
  announcements: boolean;
  documents: boolean;
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  charges: true,
  payments: true,
  requests: true,
  announcements: true,
  documents: true,
};

export function parseNotificationPrefs(rawJson: string | null | undefined): NotificationPrefs {
  if (!rawJson) return { ...DEFAULT_NOTIFICATION_PREFS };
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    return {
      charges: typeof parsed.charges === 'boolean' ? parsed.charges : true,
      payments: typeof parsed.payments === 'boolean' ? parsed.payments : true,
      requests: typeof parsed.requests === 'boolean' ? parsed.requests : true,
      announcements: typeof parsed.announcements === 'boolean' ? parsed.announcements : true,
      documents: typeof parsed.documents === 'boolean' ? parsed.documents : true,
    };
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFS };
  }
}

export interface AuthenticatedActor {
  personId: string;
  email: string | null;
  phone: string | null;
  legalOriginalName: string;
  preferredLanguage: string;
  notificationPrefs: NotificationPrefs;
  status: 'invited' | 'active' | 'suspended';
  roles: SystemRole[];
  apartments: AuthenticatedApartmentAccess[];
  session: ActiveSession;
}

const SAFE_HTTP_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export async function loadActorByPersonId(
  env: Env,
  personId: string,
  session: ActiveSession
): Promise<AuthenticatedActor | null> {
  const person = await env.DB.prepare(
    `SELECT id, email, phone, legal_original_name, preferred_language, notification_prefs_json, status
     FROM people
     WHERE id = ?
     LIMIT 1`
  )
    .bind(personId)
    .first<{
      id: string;
      email: string | null;
      phone: string | null;
      legal_original_name: string;
      preferred_language: string;
      notification_prefs_json: string | null;
      status: 'invited' | 'active' | 'suspended';
    }>();

  if (!person || person.status !== 'active') {
    return null;
  }

  const [rolesRes, aptsRes] = await Promise.all([
    env.DB.prepare(
      `SELECT role
       FROM person_roles
       WHERE person_id = ? AND is_active = 1 AND revoked_at IS NULL`
    )
      .bind(personId)
      .all<{ role: SystemRole }>(),
    env.DB.prepare(
      `SELECT
         pa.id AS relationship_id,
         pa.apartment_id,
         a.block,
         a.unit_number,
         a.floor,
         a.layout,
         pa.relationship_type,
         pa.is_primary_contact,
         pa.can_view_finances,
         pa.valid_from,
         pa.valid_to
       FROM person_apartments pa
       INNER JOIN apartments a ON a.id = pa.apartment_id
       WHERE pa.person_id = ? AND pa.is_active = 1
       ORDER BY pa.is_primary_contact DESC, a.block ASC, a.unit_number ASC`
    )
      .bind(personId)
      .all<{
        relationship_id: string;
        apartment_id: string;
        block: 'A' | 'B';
        unit_number: number;
        floor: number | null;
        layout: string | null;
        relationship_type: ApartmentRelationshipType;
        is_primary_contact: number;
        can_view_finances: number;
        valid_from: string;
        valid_to: string | null;
      }>(),
  ]);

  const nowIso = new Date().toISOString();
  const roles = (rolesRes.results ?? []).map((r) => r.role);
  const apartments: AuthenticatedApartmentAccess[] = (aptsRes.results ?? [])
    .filter((row) => row.valid_from <= nowIso && (!row.valid_to || row.valid_to > nowIso))
    .map((row) => ({
      relationshipId: row.relationship_id,
      apartmentId: row.apartment_id,
      block: row.block,
      unitNumber: Number(row.unit_number),
      floor: row.floor !== null && row.floor !== undefined ? Number(row.floor) : null,
      layout: row.layout ?? null,
      relationshipType: row.relationship_type,
      isPrimary: row.is_primary_contact === 1,
      isPrimaryContact: row.is_primary_contact === 1,
      canViewFinances: row.can_view_finances === 1,
      validFrom: row.valid_from,
      validTo: row.valid_to,
    }));

  return {
    personId: person.id,
    email: person.email,
    phone: person.phone ?? null,
    legalOriginalName: person.legal_original_name,
    preferredLanguage: person.preferred_language,
    notificationPrefs: parseNotificationPrefs(person.notification_prefs_json),
    status: person.status,
    roles,
    apartments,
    session,
  };
}

export async function requireAuth(
  request: Request,
  env: Env,
  _ctx: RequestContext,
  options?: { requireCsrf?: boolean }
): Promise<AuthenticatedActor> {
  const resolution = await resolveSession(request, env);
  if (!resolution.session) {
    const headers = resolution.shouldClearCookie
      ? { 'set-cookie': buildClearSessionCookie(request, env) }
      : undefined;
    throw new ApiHttpError(
      401,
      'UNAUTHORIZED',
      'Authentication is required.',
      undefined,
      headers
    );
  }

  const requireCsrf = options?.requireCsrf ?? !SAFE_HTTP_METHODS.has(request.method);
  if (requireCsrf) {
    const csrfOk = await verifyCsrfForSession(request, resolution.session, env);
    if (!csrfOk) {
      throw new ApiHttpError(
        403,
        'CSRF_VALIDATION_FAILED',
        'Invalid or missing CSRF verification.'
      );
    }
  }

  const actor = await loadActorByPersonId(env, resolution.session.personId, resolution.session);
  if (!actor) {
    throw new ApiHttpError(
      401,
      'UNAUTHORIZED',
      'Session is no longer active.',
      undefined,
      { 'set-cookie': buildClearSessionCookie(request, env) }
    );
  }

  return actor;
}

export function hasRole(actor: AuthenticatedActor, role: SystemRole): boolean {
  return actor.roles.includes(role);
}

export function requireAnyRole(
  actor: AuthenticatedActor,
  allowedRoles: readonly SystemRole[]
): void {
  const allowed = allowedRoles.some((r) => actor.roles.includes(r));
  if (!allowed) {
    throw new ApiHttpError(
      403,
      'FORBIDDEN',
      'You do not have the required permissions for this action.'
    );
  }
}

export function requireApartmentAccess(
  actor: AuthenticatedActor,
  apartmentId: string,
  options?: { requireFinance?: boolean }
): {
  mode: 'staff' | 'resident';
  canViewFinances: boolean;
  relationship: AuthenticatedApartmentAccess | null;
} {
  const isManager = hasRole(actor, 'MANAGER');
  const isAccountant = hasRole(actor, 'ACCOUNTANT');

  if (isManager) {
    return { mode: 'staff', canViewFinances: true, relationship: null };
  }

  if (options?.requireFinance) {
    if (isAccountant) {
      return { mode: 'staff', canViewFinances: true, relationship: null };
    }
    // MAINTENANCE_STAFF without explicit resident finance permission is always denied
    const rel = actor.apartments.find((a) => a.apartmentId === apartmentId) ?? null;
    if (!rel || !rel.canViewFinances) {
      throw new ApiHttpError(
        403,
        'FINANCE_ACCESS_DENIED',
        'Financial access is not granted for this apartment.'
      );
    }
    return { mode: 'resident', canViewFinances: true, relationship: rel };
  }

  const rel = actor.apartments.find((a) => a.apartmentId === apartmentId) ?? null;
  if (!rel) {
    throw new ApiHttpError(
      403,
      'APARTMENT_ACCESS_DENIED',
      'You do not have access to this apartment.'
    );
  }

  return { mode: 'resident', canViewFinances: rel.canViewFinances, relationship: rel };
}
