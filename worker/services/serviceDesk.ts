import type { D1PreparedStatement } from '@cloudflare/workers-types';
import { ApiHttpError } from '../http/response';
import type { AuthenticatedActor } from '../security/rbac';
import type { Env } from '../types';

export const REQUEST_CATEGORIES = [
  'plumbing',
  'electrical',
  'elevator',
  'pool',
  'cleaning',
  'garden_territory',
  'pest_control',
  'building_structural',
  'other',
] as const;
export type ServiceDeskCategory = (typeof REQUEST_CATEGORIES)[number];

export const REQUEST_STATUSES = [
  'NEW',
  'ACCEPTED',
  'IN_PROGRESS',
  'WAITING',
  'RESOLVED',
  'CLOSED',
  'CANCELLED',
] as const;
export type ServiceDeskStatus = (typeof REQUEST_STATUSES)[number];

export const REQUEST_PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export type ServiceDeskPriority = (typeof REQUEST_PRIORITIES)[number];

export const LOCATION_AREAS = [
  'apartment',
  'block_a_common',
  'block_b_common',
  'elevator',
  'pool',
  'garden_territory',
  'parking',
  'roof_facade',
  'entrance_gate',
  'other_common',
] as const;
export type ServiceDeskLocationArea = (typeof LOCATION_AREAS)[number];

export const VISIBILITY_SCOPES = ['PRIVATE', 'COMPLEX_OPERATIONAL_FEED'] as const;
export type ServiceDeskVisibilityScope = (typeof VISIBILITY_SCOPES)[number];

export const UPDATE_TYPES = [
  'comment',
  'work_progress',
  'resident_followup',
  'resolution_note',
] as const;
export type ServiceDeskUpdateType = (typeof UPDATE_TYPES)[number];

export const EVENT_TYPES = [
  'CREATED',
  'STATUS_CHANGED',
  'PRIORITY_CHANGED',
  'ASSIGNED',
  'UNASSIGNED',
  'PARTICIPANT_ADDED',
  'PARTICIPANT_REMOVED',
  'PUBLIC_SUMMARY_UPDATED',
  'VISIBILITY_CHANGED',
  'RESOLVED',
  'CLOSED',
  'CANCELLED',
  'ATTACHMENT_UPLOADED',
  'ATTACHMENT_DELETED',
  'ATTACHMENT_UPLOAD_FAILED',
] as const;
export type ServiceDeskEventType = (typeof EVENT_TYPES)[number];

export const ALLOWED_STATUS_TRANSITIONS: Record<ServiceDeskStatus, readonly ServiceDeskStatus[]> = {
  NEW: ['ACCEPTED', 'IN_PROGRESS', 'CANCELLED'],
  ACCEPTED: ['IN_PROGRESS', 'WAITING', 'CANCELLED'],
  IN_PROGRESS: ['WAITING', 'RESOLVED', 'CANCELLED'],
  WAITING: ['IN_PROGRESS', 'RESOLVED', 'CANCELLED'],
  RESOLVED: ['CLOSED', 'IN_PROGRESS'],
  CLOSED: [],
  CANCELLED: [],
};

const STAFF_ALLOWED_TRANSITIONS = new Set<string>([
  'ACCEPTED->IN_PROGRESS',
  'ACCEPTED->WAITING',
  'IN_PROGRESS->WAITING',
  'IN_PROGRESS->RESOLVED',
  'WAITING->IN_PROGRESS',
  'WAITING->RESOLVED',
]);

const AUTHOR_ALLOWED_TRANSITIONS = new Set<string>([
  'NEW->CANCELLED',
  'ACCEPTED->CANCELLED',
  'RESOLVED->CLOSED',
  'RESOLVED->IN_PROGRESS',
]);

export interface RequestRow {
  id: string;
  request_code: string;
  author_person_id: string;
  apartment_id: string | null;
  scope_type: 'apartment' | 'common_area';
  block: 'A' | 'B' | 'COMMON' | null;
  location_area: ServiceDeskLocationArea;
  location_detail: string | null;
  category: ServiceDeskCategory;
  title: string;
  description: string;
  status: ServiceDeskStatus;
  priority: ServiceDeskPriority;
  assigned_person_id: string | null;
  visibility_scope: ServiceDeskVisibilityScope;
  is_sensitive: number;
  public_summary: string | null;
  public_summary_updated_at: string | null;
  public_summary_updated_by: string | null;
  attachment_count: number;
  resolution_summary: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  closed_at: string | null;
  cancelled_at: string | null;
  author_name?: string | null;
  assigned_name?: string | null;
  apartment_block?: 'A' | 'B' | null;
  apartment_unit_number?: number | null;
}

export interface RequestAccessResolution {
  isManager: boolean;
  isAuthor: boolean;
  isAssignedStaff: boolean;
  isParticipant: boolean;
  canRead: boolean;
  canComment: boolean;
  canReadInternalNotes: boolean;
}

const SERVICE_DESK_ROLES = new Set([
  'MANAGER',
  'MAINTENANCE_STAFF',
  'PROPERTY_OWNER',
  'TENANT_RESIDENT',
]);

export function hasServiceDeskRole(actor: AuthenticatedActor): boolean {
  return actor.roles.some((r) => SERVICE_DESK_ROLES.has(r));
}

export function assertServiceDeskAccess(actor: AuthenticatedActor): void {
  if (!hasServiceDeskRole(actor)) {
    throw new ApiHttpError(
      403,
      'SERVICE_DESK_FORBIDDEN',
      'Your account role does not have access to the Service Desk.'
    );
  }
}

export function isManager(actor: AuthenticatedActor): boolean {
  return actor.roles.includes('MANAGER');
}

export function isMaintenanceStaff(actor: AuthenticatedActor): boolean {
  return actor.roles.includes('MAINTENANCE_STAFF');
}

export function isResidentCreator(actor: AuthenticatedActor): boolean {
  return (
    actor.roles.includes('PROPERTY_OWNER') || actor.roles.includes('TENANT_RESIDENT')
  );
}

const SENSITIVE_PATTERNS: Array<{ reason: string; pattern: RegExp }> = [
  {
    reason: 'access_control',
    pattern:
      /(?<!\p{L})(?:locks?|locked|locking|deadbolts?|padlocks?|smart[- ]?locks?|keys?|key[- ]?fobs?|fobs?|access\s*cards?|key\s*cards?|badges?|intercoms?|door\s*codes?|pin\s*codes?|gate\s*codes?|passcodes?|passwords?|access\s*control|pin)(?!\p{L})|(?<!\p{L})(?:замок|замк\p{L}*|ключ\p{L}*|личинк\p{L}*|домофон\p{L}*|код\p{L}*\s*доступа|чип\p{L}*|карт\p{L}*\s*доступа|магнитн\p{L}*|засов\p{L}*|kilit\p{L}*|anahtar\p{L}*|kart\p{L}*|şifre\p{L}*|diyafon\p{L}*|قفل\p{L}*|کلید\p{L}*|رمز\p{L}*|آیفون\p{L}*|کارت\p{L}*|brav\p{L}*|ključ\p{L}*|šifr\p{L}*|interfon\p{L}*)/iu,
  },
  {
    reason: 'security_safety',
    pattern:
      /(?<!\p{L})(?:security|alarms?|cctv|cameras?|surveillance|guards?|intruders?|trespass\p{L}*|theft|stolen|break[- ]?ins?|police)(?!\p{L})|(?<!\p{L})(?:охран\p{L}*|безопасност\p{L}*|сигнализац\p{L}*|камер\p{L}*|видеонаблюден\p{L}*|краж\p{L}*|взлом\p{L}*|полици\p{L}*|güvenlik\p{L}*|kamera\p{L}*|hırsız\p{L}*|polis\p{L}*|ihlal\p{L}*|امنیت\p{L}*|دوربین\p{L}*|دزدی|سرقت|پلیس|آژیر|sigurnost\p{L}*|krađ\p{L}*|policij\p{L}*)/iu,
  },
  {
    reason: 'personal_matter',
    pattern:
      /(?<!\p{L})(?:personal|private|confidential|harass\p{L}*|threats?|neighbors?|neighbours?|conflicts?|disputes?|noise\s*complaints?|medical|health|passports?|debts?|arrears)(?!\p{L})|(?<!\p{L})(?:личн\p{L}*|приват\p{L}*|конфиденциал\p{L}*|сосед\p{L}*|конфликт\p{L}*|угроз\p{L}*|жалоб\p{L}*|медицин\p{L}*|паспорт\p{L}*|долг\p{L}*|kişisel|özel|gizli|komşu\p{L}*|tartışma\p{L}*|tehdit\p{L}*|şikayet\p{L}*|شخصی|خصوصی|محرمانه|همسایه|درگیری|تهدید|شکایت|پزشکی|بدهی|osobn\p{L}*|privatn\p{L}*|sukob\p{L}*|prijetnj\p{L}*|žalb\p{L}*)/iu,
  },
];

export function classifyRequestSensitivity(input: {
  title: string;
  description: string;
  locationArea: ServiceDeskLocationArea;
  locationDetail?: string | null;
}): { isSensitive: boolean; reasons: string[] } {
  const reasons = new Set<string>();
  if (input.locationArea === 'entrance_gate') {
    reasons.add('access_control');
  }

  const combined = [input.title, input.description, input.locationDetail ?? ''].join(' ');
  for (const rule of SENSITIVE_PATTERNS) {
    if (rule.pattern.test(combined)) {
      reasons.add(rule.reason);
    }
  }

  return {
    isSensitive: reasons.size > 0,
    reasons: Array.from(reasons),
  };
}

const CATEGORY_OPERATIONAL_LABELS: Record<ServiceDeskCategory, string> = {
  plumbing: 'Plumbing & water systems',
  electrical: 'Electrical systems',
  elevator: 'Elevator equipment',
  pool: 'Swimming pool area',
  cleaning: 'Cleaning & sanitation',
  garden_territory: 'Garden & exterior grounds',
  pest_control: 'Pest control service',
  building_structural: 'Building & structural upkeep',
  other: 'General complex maintenance',
};

const AREA_OPERATIONAL_LABELS: Record<ServiceDeskLocationArea, string> = {
  apartment: 'block utility riser / infrastructure',
  block_a_common: 'Block A common zone',
  block_b_common: 'Block B common zone',
  elevator: 'elevator shaft / cabin',
  pool: 'pool area',
  garden_territory: 'complex garden & territory',
  parking: 'parking zone',
  roof_facade: 'roof & facade',
  entrance_gate: 'entrance area',
  other_common: 'common complex area',
};

const STATUS_OPERATIONAL_LABELS: Record<ServiceDeskStatus, string> = {
  NEW: 'Registered',
  ACCEPTED: 'Scheduled for inspection',
  IN_PROGRESS: 'Work in progress',
  WAITING: 'Awaiting parts / vendor',
  RESOLVED: 'Work completed',
  CLOSED: 'Completed & closed',
  CANCELLED: 'Cancelled',
};

export function generateStructuredPublicSummary(params: {
  category: ServiceDeskCategory;
  block: 'A' | 'B' | 'COMMON' | null;
  locationArea: ServiceDeskLocationArea;
  status: ServiceDeskStatus;
}): string {
  const catLabel = CATEGORY_OPERATIONAL_LABELS[params.category];
  const areaLabel = AREA_OPERATIONAL_LABELS[params.locationArea];
  const blockLabel =
    params.block === 'A'
      ? 'Block A'
      : params.block === 'B'
      ? 'Block B'
      : 'Complex common zone';
  const statusLabel = STATUS_OPERATIONAL_LABELS[params.status];
  return `${catLabel} (${blockLabel} — ${areaLabel}): ${statusLabel}.`;
}

export function validatePublicSummaryText(
  rawSummary: string,
  row: Pick<RequestRow, 'scope_type' | 'apartment_id' | 'is_sensitive'>
): string {
  if (row.is_sensitive === 1) {
    throw new ApiHttpError(
      409,
      'SENSITIVE_REQUEST_PUBLICATION_FORBIDDEN',
      'Sensitive requests cannot have a public summary or enter the operational feed.'
    );
  }

  const normalized = rawSummary.replace(/\s+/g, ' ').trim();
  if (normalized.length < 8 || normalized.length > 240) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'Public operational summary must be between 8 and 240 characters.'
    );
  }

  // Never allow email, phone numbers, sensitive topics, or private apartment numbers in public feed text.
  if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(normalized)) {
    throw new ApiHttpError(
      400,
      'UNSAFE_PUBLIC_SUMMARY',
      'Public summary must not contain email addresses.'
    );
  }
  if (/(?:\+?\d[\d\s()-]{6,}\d)/.test(normalized)) {
    throw new ApiHttpError(
      400,
      'UNSAFE_PUBLIC_SUMMARY',
      'Public summary must not contain phone numbers.'
    );
  }
  if (row.scope_type === 'apartment' && /\b[ab]\s*[- ]?\s*\d{1,2}\b/i.test(normalized)) {
    throw new ApiHttpError(
      400,
      'UNSAFE_PUBLIC_SUMMARY',
      'Public summary must not contain private apartment unit numbers.'
    );
  }

  const sensitivityCheck = classifyRequestSensitivity({
    title: normalized,
    description: normalized,
    locationArea: 'other_common',
  });
  if (sensitivityCheck.isSensitive) {
    throw new ApiHttpError(
      400,
      'UNSAFE_PUBLIC_SUMMARY',
      'Public summary must not contain security, access-control, or personal details.'
    );
  }

  return normalized;
}

export async function nextRequestCode(env: Env): Promise<string> {
  const nowIso = new Date().toISOString();
  const row = await env.DB.prepare(
    `UPDATE service_desk_counters
     SET next_value = next_value + 1, updated_at = ?
     WHERE name = 'request_code'
     RETURNING next_value - 1 AS current_value`
  )
    .bind(nowIso)
    .first<{ current_value: number }>();

  const num = Number(row?.current_value ?? 1);
  return `ABR1-${String(num).padStart(4, '0')}`;
}

export async function loadRequestById(
  env: Env,
  requestId: string
): Promise<RequestRow | null> {
  const row = await env.DB.prepare(
    `SELECT
       r.*,
       author.legal_original_name AS author_name,
       assignee.legal_original_name AS assigned_name,
       apt.block AS apartment_block,
       apt.unit_number AS apartment_unit_number
     FROM requests r
     INNER JOIN people author ON author.id = r.author_person_id
     LEFT JOIN people assignee ON assignee.id = r.assigned_person_id
     LEFT JOIN apartments apt ON apt.id = r.apartment_id
     WHERE r.id = ?
     LIMIT 1`
  )
    .bind(requestId)
    .first<RequestRow>();
  return row ?? null;
}

export async function isExplicitParticipant(
  env: Env,
  requestId: string,
  personId: string
): Promise<boolean> {
  const row = await env.DB.prepare(
    'SELECT 1 AS found FROM request_participants WHERE request_id = ? AND person_id = ? LIMIT 1'
  )
    .bind(requestId, personId)
    .first<{ found: number }>();
  return Boolean(row);
}

export async function resolveRequestAccess(
  env: Env,
  actor: AuthenticatedActor,
  row: RequestRow
): Promise<RequestAccessResolution> {
  assertServiceDeskAccess(actor);

  const actorIsManager = isManager(actor);
  const actorIsAuthor = row.author_person_id === actor.personId;
  const actorIsAssignedStaff =
    isMaintenanceStaff(actor) && row.assigned_person_id === actor.personId;
  const actorIsParticipant = actorIsAuthor
    ? false
    : await isExplicitParticipant(env, row.id, actor.personId);

  const canRead =
    actorIsManager || actorIsAuthor || actorIsAssignedStaff || actorIsParticipant;

  return {
    isManager: actorIsManager,
    isAuthor: actorIsAuthor,
    isAssignedStaff: actorIsAssignedStaff,
    isParticipant: actorIsParticipant,
    canRead,
    canComment: canRead,
    canReadInternalNotes: actorIsManager,
  };
}

export function validateStatusTransition(params: {
  actor: AuthenticatedActor;
  access: RequestAccessResolution;
  fromStatus: ServiceDeskStatus;
  toStatus: ServiceDeskStatus;
}): void {
  const { access, fromStatus, toStatus } = params;
  if (fromStatus === toStatus) {
    return;
  }

  const allowedTargets = ALLOWED_STATUS_TRANSITIONS[fromStatus] ?? [];
  if (!allowedTargets.includes(toStatus)) {
    throw new ApiHttpError(
      409,
      'INVALID_STATUS_TRANSITION',
      `Cannot transition request from ${fromStatus} to ${toStatus}.`
    );
  }

  const pair = `${fromStatus}->${toStatus}`;
  if (access.isManager) {
    return;
  }
  if (access.isAssignedStaff && STAFF_ALLOWED_TRANSITIONS.has(pair)) {
    return;
  }
  if (access.isAuthor && AUTHOR_ALLOWED_TRANSITIONS.has(pair)) {
    return;
  }

  throw new ApiHttpError(
    403,
    'STATUS_TRANSITION_FORBIDDEN',
    `You are not authorized to change status from ${fromStatus} to ${toStatus}.`
  );
}

export function buildEventStatement(
  env: Env,
  input: {
    requestId: string;
    actorPersonId: string | null;
    eventType: ServiceDeskEventType;
    fromValue?: string | null;
    toValue?: string | null;
    metadata?: Record<string, unknown>;
    traceRequestId: string;
    createdAt: string;
  }
): D1PreparedStatement {
  return env.DB.prepare(
    `INSERT INTO request_events (
       id, request_id, actor_person_id, event_type, from_value, to_value,
       metadata_json, trace_request_id, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    crypto.randomUUID(),
    input.requestId,
    input.actorPersonId,
    input.eventType,
    input.fromValue ?? null,
    input.toValue ?? null,
    JSON.stringify(input.metadata ?? {}),
    input.traceRequestId,
    input.createdAt
  );
}

export function serializePrivateRequest(
  row: RequestRow,
  access: RequestAccessResolution
) {
  return {
    id: row.id,
    requestCode: row.request_code,
    authorPersonId: row.author_person_id,
    authorName: row.author_name ?? null,
    apartmentId: row.apartment_id,
    apartmentBlock: row.apartment_block ?? null,
    apartmentUnitNumber:
      row.apartment_unit_number !== undefined && row.apartment_unit_number !== null
        ? Number(row.apartment_unit_number)
        : null,
    scopeType: row.scope_type,
    block: row.block,
    locationArea: row.location_area,
    locationDetail: row.location_detail,
    category: row.category,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    assignedPersonId: row.assigned_person_id,
    assignedName: row.assigned_name ?? null,
    visibilityScope: row.visibility_scope,
    isSensitive: row.is_sensitive === 1,
    publicSummary: access.isManager || row.visibility_scope === 'COMPLEX_OPERATIONAL_FEED' ? row.public_summary : null,
    attachmentCount: row.attachment_count,
    resolutionSummary: row.resolution_summary,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    resolvedAt: row.resolved_at,
    closedAt: row.closed_at,
    cancelledAt: row.cancelled_at,
    permissions: {
      isManager: access.isManager,
      isAuthor: access.isAuthor,
      isAssignedStaff: access.isAssignedStaff,
      isParticipant: access.isParticipant,
      canReadInternalNotes: access.canReadInternalNotes,
      canManageAttachments: access.isManager || access.isAuthor || access.isAssignedStaff,
    },
  };
}

export function serializePublicFeedItem(row: {
  request_code: string;
  category: ServiceDeskCategory;
  block: 'A' | 'B' | 'COMMON' | null;
  location_area: ServiceDeskLocationArea;
  status: ServiceDeskStatus;
  public_summary: string | null;
  created_at: string;
  updated_at: string;
}) {
  const safeLocationArea =
    row.location_area === 'apartment'
      ? 'block_infrastructure'
      : row.location_area === 'entrance_gate'
      ? 'other_common'
      : row.location_area;

  const summary =
    row.public_summary && row.public_summary.trim().length > 0
      ? row.public_summary
      : generateStructuredPublicSummary({
          category: row.category,
          block: row.block,
          locationArea: row.location_area,
          status: row.status,
        });

  return {
    requestCode: row.request_code,
    category: row.category,
    block: row.block ?? 'COMMON',
    locationArea: safeLocationArea,
    status: row.status,
    publicSummary: summary,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
