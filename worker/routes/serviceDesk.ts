import { parseJsonBody } from '../http/request';
import { ApiHttpError, jsonSuccess } from '../http/response';
import { requireAnyRole, requireApartmentAccess, requireAuth } from '../security/rbac';
import { writeAuditLog } from '../services/audit';
import {
  assertServiceDeskAccess,
  buildEventStatement,
  classifyRequestSensitivity,
  generateStructuredPublicSummary,
  isMaintenanceStaff,
  isManager,
  isResidentCreator,
  loadRequestById,
  LOCATION_AREAS,
  nextRequestCode,
  REQUEST_CATEGORIES,
  REQUEST_PRIORITIES,
  REQUEST_STATUSES,
  resolveRequestAccess,
  serializePrivateRequest,
  serializePublicFeedItem,
  UPDATE_TYPES,
  validatePublicSummaryText,
  validateStatusTransition,
  VISIBILITY_SCOPES,
  type ServiceDeskCategory,
  type ServiceDeskLocationArea,
  type ServiceDeskPriority,
  type ServiceDeskStatus,
  type ServiceDeskUpdateType,
  type ServiceDeskVisibilityScope,
} from '../services/serviceDesk';
import type { Env, RequestContext } from '../types';

function assertMethod(request: Request, allowed: string[]): void {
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

export async function handleCreateRequest(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertMethod(request, ['POST']);
  const actor = await requireAuth(request, env, ctx, { requireCsrf: true });
  assertServiceDeskAccess(actor);

  if (!isManager(actor) && !isResidentCreator(actor)) {
    throw new ApiHttpError(
      403,
      'REQUEST_CREATE_FORBIDDEN',
      'Only residents and management can create Service Desk requests.'
    );
  }

  const body = await parseJsonBody<{
    scopeType?: 'apartment' | 'common_area';
    apartmentId?: string | null;
    block?: 'A' | 'B' | 'COMMON' | null;
    locationArea?: ServiceDeskLocationArea;
    locationDetail?: string | null;
    category?: ServiceDeskCategory;
    title?: string;
    description?: string;
    priority?: ServiceDeskPriority;
  }>(request);

  const category = body.category;
  if (!category || !REQUEST_CATEGORIES.includes(category)) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'A valid Service Desk category is required.');
  }

  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  if (title.length < 4 || title.length > 140) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'Request title must be between 4 and 140 characters.'
    );
  }
  if (description.length < 8 || description.length > 4000) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'Request description must be between 8 and 4000 characters.'
    );
  }

  const locationDetail =
    typeof body.locationDetail === 'string' && body.locationDetail.trim()
      ? body.locationDetail.trim().slice(0, 200)
      : null;

  const requestedAptId =
    typeof body.apartmentId === 'string' && body.apartmentId.trim()
      ? body.apartmentId.trim()
      : null;

  const scopeType: 'apartment' | 'common_area' =
    body.scopeType === 'common_area' || (!body.scopeType && !requestedAptId)
      ? 'common_area'
      : 'apartment';

  let apartmentId: string | null = null;
  let block: 'A' | 'B' | 'COMMON' = 'COMMON';
  let locationArea: ServiceDeskLocationArea = 'other_common';

  if (scopeType === 'apartment') {
    if (!requestedAptId) {
      throw new ApiHttpError(
        400,
        'VALIDATION_ERROR',
        'apartmentId is required for apartment-level requests.'
      );
    }

    const apt = await env.DB.prepare('SELECT id, block FROM apartments WHERE id = ? LIMIT 1')
      .bind(requestedAptId)
      .first<{ id: string; block: 'A' | 'B' }>();
    if (!apt) {
      throw new ApiHttpError(404, 'APARTMENT_NOT_FOUND', `Apartment ${requestedAptId} not found.`);
    }

    // Server-side apartment authorization (Stage 2 relationship check)
    requireApartmentAccess(actor, apt.id);

    apartmentId = apt.id;
    block = apt.block;
    locationArea = 'apartment';
  } else {
    if (requestedAptId) {
      throw new ApiHttpError(
        400,
        'VALIDATION_ERROR',
        'Common-area requests must not specify an apartmentId.'
      );
    }
    const candidateBlock = body.block ?? 'COMMON';
    if (!['A', 'B', 'COMMON'].includes(candidateBlock)) {
      throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Invalid common-area block.');
    }
    block = candidateBlock;

    const candidateArea = body.locationArea ?? 'other_common';
    if (!LOCATION_AREAS.includes(candidateArea) || candidateArea === 'apartment') {
      throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Invalid common-area locationArea.');
    }
    locationArea = candidateArea;
  }

  let priority: ServiceDeskPriority = 'NORMAL';
  if (body.priority !== undefined) {
    if (!REQUEST_PRIORITIES.includes(body.priority)) {
      throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Invalid request priority.');
    }
    if (!isManager(actor) && (body.priority === 'LOW' || body.priority === 'HIGH')) {
      throw new ApiHttpError(
        403,
        'PRIORITY_FORBIDDEN',
        'Only management can assign LOW or HIGH management priority tiers.'
      );
    }
    priority = body.priority;
  }

  // Server-side sensitivity & default private visibility (never trust client visibility/publicSummary inputs)
  const sensitivity = classifyRequestSensitivity({
    title,
    description,
    locationArea,
    locationDetail,
  });

  const id = crypto.randomUUID();
  const requestCode = await nextRequestCode(env);
  const nowIso = new Date().toISOString();

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO requests (
         id, request_code, author_person_id, apartment_id, scope_type, block,
         location_area, location_detail, category, title, description,
         status, priority, assigned_person_id, visibility_scope, is_sensitive,
         public_summary, attachment_count, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NEW', ?, NULL, 'PRIVATE', ?, NULL, 0, ?, ?)`
    ).bind(
      id,
      requestCode,
      actor.personId,
      apartmentId,
      scopeType,
      block,
      locationArea,
      locationDetail,
      category,
      title,
      description,
      priority,
      sensitivity.isSensitive ? 1 : 0,
      nowIso,
      nowIso
    ),
    buildEventStatement(env, {
      requestId: id,
      actorPersonId: actor.personId,
      eventType: 'CREATED',
      toValue: 'NEW',
      metadata: {
        requestCode,
        category,
        scopeType,
        block,
        priority,
        isSensitive: sensitivity.isSensitive,
        sensitivityReasons: sensitivity.reasons,
      },
      traceRequestId: ctx.requestId,
      createdAt: nowIso,
    }),
  ]);

  await writeAuditLog(env, {
    actorPersonId: actor.personId,
    action: 'service_desk.request.created',
    targetKind: 'request',
    targetId: id,
    metadata: {
      requestCode,
      category,
      scopeType,
      block,
      isSensitive: sensitivity.isSensitive,
    },
    requestId: ctx.requestId,
  });

  const created = await loadRequestById(env, id);
  if (!created) {
    throw new ApiHttpError(500, 'REQUEST_LOAD_FAILED', 'Request created but could not be loaded.');
  }
  const access = await resolveRequestAccess(env, actor, created);

  return jsonSuccess({ request: serializePrivateRequest(created, access) }, env, ctx, 201);
}

export async function handleListRequests(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertMethod(request, ['GET']);
  const actor = await requireAuth(request, env, ctx);
  assertServiceDeskAccess(actor);

  const statusFilter = (ctx.url.searchParams.get('status') || '').trim();
  const categoryFilter = (ctx.url.searchParams.get('category') || '').trim();
  const blockFilter = (ctx.url.searchParams.get('block') || '').trim();
  const priorityFilter = (ctx.url.searchParams.get('priority') || '').trim();
  const assignedFilter = (ctx.url.searchParams.get('assignedPersonId') || '').trim();
  const q = (ctx.url.searchParams.get('q') || '').trim().toLowerCase();
  const limitParam = Number.parseInt(ctx.url.searchParams.get('limit') || '50', 10);
  const limit = Number.isFinite(limitParam) ? Math.min(100, Math.max(1, limitParam)) : 50;

  if (statusFilter && !REQUEST_STATUSES.includes(statusFilter as ServiceDeskStatus)) {
    throw new ApiHttpError(400, 'INVALID_FILTER', 'Invalid status filter.');
  }
  if (categoryFilter && !REQUEST_CATEGORIES.includes(categoryFilter as ServiceDeskCategory)) {
    throw new ApiHttpError(400, 'INVALID_FILTER', 'Invalid category filter.');
  }
  if (blockFilter && !['A', 'B', 'COMMON'].includes(blockFilter)) {
    throw new ApiHttpError(400, 'INVALID_FILTER', 'Invalid block filter.');
  }
  if (priorityFilter && !REQUEST_PRIORITIES.includes(priorityFilter as ServiceDeskPriority)) {
    throw new ApiHttpError(400, 'INVALID_FILTER', 'Invalid priority filter.');
  }

  const conditions: string[] = [];
  const binds: unknown[] = [];

  if (!isManager(actor)) {
    const scopeClauses: string[] = [];
    if (isResidentCreator(actor)) {
      scopeClauses.push(
        'r.author_person_id = ?',
        'EXISTS (SELECT 1 FROM request_participants rp WHERE rp.request_id = r.id AND rp.person_id = ?)'
      );
      binds.push(actor.personId, actor.personId);
    }
    if (isMaintenanceStaff(actor)) {
      scopeClauses.push('r.assigned_person_id = ?');
      binds.push(actor.personId);
    }
    if (scopeClauses.length === 0) {
      return jsonSuccess({ requests: [] }, env, ctx, 200);
    }
    conditions.push(`(${scopeClauses.join(' OR ')})`);
  }

  if (statusFilter) {
    conditions.push('r.status = ?');
    binds.push(statusFilter);
  }
  if (categoryFilter) {
    conditions.push('r.category = ?');
    binds.push(categoryFilter);
  }
  if (blockFilter) {
    conditions.push('r.block = ?');
    binds.push(blockFilter);
  }
  if (priorityFilter) {
    conditions.push('r.priority = ?');
    binds.push(priorityFilter);
  }
  if (assignedFilter && isManager(actor)) {
    if (assignedFilter === 'unassigned') {
      conditions.push('r.assigned_person_id IS NULL');
    } else {
      conditions.push('r.assigned_person_id = ?');
      binds.push(assignedFilter);
    }
  }
  if (q) {
    const like = `%${q}%`;
    conditions.push(
      '(LOWER(r.request_code) LIKE ? OR LOWER(r.title) LIKE ? OR LOWER(r.description) LIKE ? OR LOWER(COALESCE(r.apartment_id, \'\')) LIKE ? OR LOWER(CASE WHEN apt.unit_number IS NOT NULL THEN apt.block || \'-\' || printf(\'%02d\', apt.unit_number) ELSE \'\' END) LIKE ?)'
    );
    binds.push(like, like, like, like, like);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const sql = `SELECT
      r.*,
      author.legal_original_name AS author_name,
      assignee.legal_original_name AS assigned_name,
      apt.block AS apartment_block,
      apt.unit_number AS apartment_unit_number
    FROM requests r
    INNER JOIN people author ON author.id = r.author_person_id
    LEFT JOIN people assignee ON assignee.id = r.assigned_person_id
    LEFT JOIN apartments apt ON apt.id = r.apartment_id
    ${whereClause}
    ORDER BY r.created_at DESC
    LIMIT ?`;
  binds.push(limit);

  const res = await env.DB.prepare(sql).bind(...binds).all();
  const rows = (res.results ?? []) as unknown as Array<
    Parameters<typeof serializePrivateRequest>[0]
  >;

  const participantSet = new Set<string>();
  if (!isManager(actor) && rows.length > 0) {
    const pRes = await env.DB.prepare(
      'SELECT request_id FROM request_participants WHERE person_id = ?'
    )
      .bind(actor.personId)
      .all<{ request_id: string }>();
    for (const p of pRes.results ?? []) {
      participantSet.add(p.request_id);
    }
  }

  const actorIsMgr = isManager(actor);
  const actorIsStaff = isMaintenanceStaff(actor);

  const items = rows.map((row) => {
    const isAuthor = row.author_person_id === actor.personId;
    const isAssigned = actorIsStaff && row.assigned_person_id === actor.personId;
    const isPart = !isAuthor && participantSet.has(row.id);
    return serializePrivateRequest(row, {
      isManager: actorIsMgr,
      isAuthor,
      isAssignedStaff: isAssigned,
      isParticipant: isPart,
      canRead: true,
      canComment: true,
      canReadInternalNotes: actorIsMgr,
    });
  });

  return jsonSuccess({ requests: items }, env, ctx, 200);
}

export async function handleGetRequestDetail(
  request: Request,
  env: Env,
  ctx: RequestContext,
  requestId: string
): Promise<Response> {
  assertMethod(request, ['GET']);
  const actor = await requireAuth(request, env, ctx);
  assertServiceDeskAccess(actor);

  const row = await loadRequestById(env, requestId);
  if (!row) {
    throw new ApiHttpError(404, 'REQUEST_NOT_FOUND', 'Service request not found.');
  }

  const access = await resolveRequestAccess(env, actor, row);
  if (!access.canRead) {
    throw new ApiHttpError(
      403,
      'REQUEST_ACCESS_DENIED',
      'You are not authorized to access this service request.'
    );
  }

  const [updatesRes, eventsRes, participantsRes] = await Promise.all([
    env.DB.prepare(
      `SELECT
         u.id,
         u.request_id,
         u.author_person_id,
         p.legal_original_name AS author_name,
         u.update_type,
         u.message,
         u.created_at
       FROM request_updates u
       INNER JOIN people p ON p.id = u.author_person_id
       WHERE u.request_id = ?
       ORDER BY u.created_at ASC`
    )
      .bind(requestId)
      .all<{
        id: string;
        request_id: string;
        author_person_id: string;
        author_name: string;
        update_type: ServiceDeskUpdateType;
        message: string;
        created_at: string;
      }>(),
    env.DB.prepare(
      `SELECT
         e.id,
         e.request_id,
         e.actor_person_id,
         p.legal_original_name AS actor_name,
         e.event_type,
         e.from_value,
         e.to_value,
         e.metadata_json,
         e.created_at
       FROM request_events e
       LEFT JOIN people p ON p.id = e.actor_person_id
       WHERE e.request_id = ?
       ORDER BY e.created_at ASC`
    )
      .bind(requestId)
      .all<{
        id: string;
        request_id: string;
        actor_person_id: string | null;
        actor_name: string | null;
        event_type: string;
        from_value: string | null;
        to_value: string | null;
        metadata_json: string;
        created_at: string;
      }>(),
    access.isManager || access.isAuthor || access.isParticipant
      ? env.DB.prepare(
          `SELECT
             rp.person_id,
             p.legal_original_name,
             rp.added_by_person_id,
             rp.created_at
           FROM request_participants rp
           INNER JOIN people p ON p.id = rp.person_id
           WHERE rp.request_id = ?
           ORDER BY rp.created_at ASC`
        )
          .bind(requestId)
          .all<{
            person_id: string;
            legal_original_name: string;
            added_by_person_id: string;
            created_at: string;
          }>()
      : Promise.resolve({ results: [] }),
  ]);

  const updates = (updatesRes.results ?? []).map((u) => ({
    id: u.id,
    requestId: u.request_id,
    authorPersonId: u.author_person_id,
    authorName: u.author_name,
    updateType: u.update_type,
    message: u.message,
    createdAt: u.created_at,
  }));

  const events = (eventsRes.results ?? []).map((e) => ({
    id: e.id,
    requestId: e.request_id,
    actorPersonId: e.actor_person_id,
    actorName: e.actor_name,
    eventType: e.event_type,
    fromValue: e.from_value,
    toValue: e.to_value,
    metadata: JSON.parse(e.metadata_json || '{}') as Record<string, unknown>,
    createdAt: e.created_at,
  }));

  const participants = (participantsRes.results ?? []).map((p) => ({
    personId: p.person_id,
    legalOriginalName: p.legal_original_name,
    addedByPersonId: p.added_by_person_id,
    createdAt: p.created_at,
  }));

  return jsonSuccess(
    {
      request: serializePrivateRequest(row, access),
      updates,
      events,
      participants,
    },
    env,
    ctx,
    200
  );
}

export async function handlePatchRequest(
  request: Request,
  env: Env,
  ctx: RequestContext,
  requestId: string
): Promise<Response> {
  assertMethod(request, ['PATCH']);
  const actor = await requireAuth(request, env, ctx, { requireCsrf: true });
  assertServiceDeskAccess(actor);

  const row = await loadRequestById(env, requestId);
  if (!row) {
    throw new ApiHttpError(404, 'REQUEST_NOT_FOUND', 'Service request not found.');
  }

  const access = await resolveRequestAccess(env, actor, row);
  if (!access.canRead) {
    throw new ApiHttpError(
      403,
      'REQUEST_ACCESS_DENIED',
      'You are not authorized to modify this service request.'
    );
  }

  const body = await parseJsonBody<{
    status?: ServiceDeskStatus;
    priority?: ServiceDeskPriority;
    visibilityScope?: ServiceDeskVisibilityScope;
    publicSummary?: string | null;
    resolutionSummary?: string | null;
  }>(request);

  const hasStatus = body.status !== undefined;
  const hasPriority = body.priority !== undefined;
  const hasVisibility = body.visibilityScope !== undefined;
  const hasPublicSummary = body.publicSummary !== undefined;
  const hasResolutionSummary = body.resolutionSummary !== undefined;

  if (!hasStatus && !hasPriority && !hasVisibility && !hasPublicSummary && !hasResolutionSummary) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'No valid fields provided for update.');
  }

  if (hasPriority && !access.isManager) {
    throw new ApiHttpError(
      403,
      'PRIORITY_FORBIDDEN',
      'Only authorized management can change request priority.'
    );
  }
  if ((hasVisibility || hasPublicSummary) && !access.isManager) {
    throw new ApiHttpError(
      403,
      'PUBLICATION_FORBIDDEN',
      'Only authorized management can control operational feed visibility or public summaries.'
    );
  }
  if (hasResolutionSummary && !access.isManager && !access.isAssignedStaff) {
    throw new ApiHttpError(
      403,
      'RESOLUTION_FORBIDDEN',
      'Only management or assigned maintenance staff can set resolution summaries.'
    );
  }

  const nowIso = new Date().toISOString();
  const sets: string[] = ['updated_at = ?'];
  const binds: unknown[] = [nowIso];
  const eventStmts: D1PreparedStatement[] = [];
  const auditActions: string[] = [];

  let nextStatus = row.status;
  if (hasStatus) {
    if (!REQUEST_STATUSES.includes(body.status as ServiceDeskStatus)) {
      throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Invalid request status.');
    }
    const targetStatus = body.status as ServiceDeskStatus;
    validateStatusTransition({
      actor,
      access,
      fromStatus: row.status,
      toStatus: targetStatus,
    });

    if (targetStatus !== row.status) {
      nextStatus = targetStatus;
      sets.push('status = ?');
      binds.push(targetStatus);

      if (targetStatus === 'RESOLVED') {
        sets.push('resolved_at = ?');
        binds.push(nowIso);
      } else if (targetStatus === 'CLOSED') {
        sets.push('closed_at = ?');
        binds.push(nowIso);
      } else if (targetStatus === 'CANCELLED') {
        sets.push('cancelled_at = ?');
        binds.push(nowIso);
      }

      eventStmts.push(
        buildEventStatement(env, {
          requestId: row.id,
          actorPersonId: actor.personId,
          eventType: 'STATUS_CHANGED',
          fromValue: row.status,
          toValue: targetStatus,
          metadata: { requestCode: row.request_code },
          traceRequestId: ctx.requestId,
          createdAt: nowIso,
        })
      );

      if (targetStatus === 'RESOLVED' || targetStatus === 'CLOSED' || targetStatus === 'CANCELLED') {
        eventStmts.push(
          buildEventStatement(env, {
            requestId: row.id,
            actorPersonId: actor.personId,
            eventType: targetStatus,
            fromValue: row.status,
            toValue: targetStatus,
            metadata: { requestCode: row.request_code },
            traceRequestId: ctx.requestId,
            createdAt: nowIso,
          })
        );
      }

      auditActions.push(`status:${row.status}->${targetStatus}`);
    }
  }

  if (hasResolutionSummary) {
    const cleanRes =
      typeof body.resolutionSummary === 'string' && body.resolutionSummary.trim()
        ? body.resolutionSummary.trim().slice(0, 1000)
        : null;
    sets.push('resolution_summary = ?');
    binds.push(cleanRes);
  }

  if (hasPriority) {
    if (!REQUEST_PRIORITIES.includes(body.priority as ServiceDeskPriority)) {
      throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Invalid priority value.');
    }
    const nextPriority = body.priority as ServiceDeskPriority;
    if (nextPriority !== row.priority) {
      sets.push('priority = ?');
      binds.push(nextPriority);
      eventStmts.push(
        buildEventStatement(env, {
          requestId: row.id,
          actorPersonId: actor.personId,
          eventType: 'PRIORITY_CHANGED',
          fromValue: row.priority,
          toValue: nextPriority,
          metadata: { requestCode: row.request_code },
          traceRequestId: ctx.requestId,
          createdAt: nowIso,
        })
      );
      auditActions.push(`priority:${row.priority}->${nextPriority}`);
    }
  }

  let nextVisibility = row.visibility_scope;
  if (hasVisibility) {
    if (!VISIBILITY_SCOPES.includes(body.visibilityScope as ServiceDeskVisibilityScope)) {
      throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Invalid visibilityScope.');
    }
    const targetVis = body.visibilityScope as ServiceDeskVisibilityScope;
    if (targetVis === 'COMPLEX_OPERATIONAL_FEED' && row.is_sensitive === 1) {
      throw new ApiHttpError(
        409,
        'SENSITIVE_REQUEST_PUBLICATION_FORBIDDEN',
        'Sensitive requests cannot be published to the complex-wide operational feed.'
      );
    }
    if (targetVis !== row.visibility_scope) {
      nextVisibility = targetVis;
      sets.push('visibility_scope = ?');
      binds.push(targetVis);
      eventStmts.push(
        buildEventStatement(env, {
          requestId: row.id,
          actorPersonId: actor.personId,
          eventType: 'VISIBILITY_CHANGED',
          fromValue: row.visibility_scope,
          toValue: targetVis,
          metadata: { requestCode: row.request_code },
          traceRequestId: ctx.requestId,
          createdAt: nowIso,
        })
      );
      auditActions.push(`visibility:${row.visibility_scope}->${targetVis}`);
    }
  }

  if (hasPublicSummary || (nextVisibility === 'COMPLEX_OPERATIONAL_FEED' && !row.public_summary)) {
    let summaryToSave: string | null = row.public_summary;

    if (body.publicSummary === null) {
      if (nextVisibility === 'COMPLEX_OPERATIONAL_FEED') {
        summaryToSave = generateStructuredPublicSummary({
          category: row.category,
          block: row.block,
          locationArea: row.location_area,
          status: nextStatus,
        });
      } else {
        summaryToSave = null;
      }
    } else if (typeof body.publicSummary === 'string') {
      summaryToSave = body.publicSummary.trim()
        ? validatePublicSummaryText(body.publicSummary, row)
        : nextVisibility === 'COMPLEX_OPERATIONAL_FEED'
        ? generateStructuredPublicSummary({
            category: row.category,
            block: row.block,
            locationArea: row.location_area,
            status: nextStatus,
          })
        : null;
    } else if (nextVisibility === 'COMPLEX_OPERATIONAL_FEED' && !row.public_summary) {
      summaryToSave = generateStructuredPublicSummary({
        category: row.category,
        block: row.block,
        locationArea: row.location_area,
        status: nextStatus,
      });
    }

    if (summaryToSave !== row.public_summary) {
      sets.push('public_summary = ?', 'public_summary_updated_at = ?', 'public_summary_updated_by = ?');
      binds.push(summaryToSave, nowIso, actor.personId);
      eventStmts.push(
        buildEventStatement(env, {
          requestId: row.id,
          actorPersonId: actor.personId,
          eventType: 'PUBLIC_SUMMARY_UPDATED',
          fromValue: row.public_summary ? 'configured' : null,
          toValue: summaryToSave ? 'configured' : 'cleared',
          metadata: { requestCode: row.request_code },
          traceRequestId: ctx.requestId,
          createdAt: nowIso,
        })
      );
      auditActions.push('public_summary_updated');
    }
  }

  binds.push(row.id);

  await env.DB.batch([
    env.DB.prepare(`UPDATE requests SET ${sets.join(', ')} WHERE id = ?`).bind(...binds),
    ...eventStmts,
  ]);

  if (auditActions.length > 0) {
    await writeAuditLog(env, {
      actorPersonId: actor.personId,
      action: 'service_desk.request.updated',
      targetKind: 'request',
      targetId: row.id,
      metadata: { requestCode: row.request_code, changes: auditActions },
      requestId: ctx.requestId,
    });
  }

  const updated = await loadRequestById(env, row.id);
  if (!updated) {
    throw new ApiHttpError(500, 'REQUEST_LOAD_FAILED', 'Updated request could not be loaded.');
  }

  return jsonSuccess({ request: serializePrivateRequest(updated, access) }, env, ctx, 200);
}

export async function handleListRequestUpdates(
  request: Request,
  env: Env,
  ctx: RequestContext,
  requestId: string
): Promise<Response> {
  assertMethod(request, ['GET']);
  const actor = await requireAuth(request, env, ctx);
  assertServiceDeskAccess(actor);

  const row = await loadRequestById(env, requestId);
  if (!row) {
    throw new ApiHttpError(404, 'REQUEST_NOT_FOUND', 'Service request not found.');
  }

  const access = await resolveRequestAccess(env, actor, row);
  if (!access.canRead) {
    throw new ApiHttpError(
      403,
      'REQUEST_ACCESS_DENIED',
      'You are not authorized to view updates for this request.'
    );
  }

  const res = await env.DB.prepare(
    `SELECT
       u.id,
       u.request_id,
       u.author_person_id,
       p.legal_original_name AS author_name,
       u.update_type,
       u.message,
       u.created_at
     FROM request_updates u
     INNER JOIN people p ON p.id = u.author_person_id
     WHERE u.request_id = ?
     ORDER BY u.created_at ASC`
  )
    .bind(requestId)
    .all<{
      id: string;
      request_id: string;
      author_person_id: string;
      author_name: string;
      update_type: ServiceDeskUpdateType;
      message: string;
      created_at: string;
    }>();

  const updates = (res.results ?? []).map((u) => ({
    id: u.id,
    requestId: u.request_id,
    authorPersonId: u.author_person_id,
    authorName: u.author_name,
    updateType: u.update_type,
    message: u.message,
    createdAt: u.created_at,
  }));

  return jsonSuccess({ updates }, env, ctx, 200);
}

export async function handleCreateRequestUpdate(
  request: Request,
  env: Env,
  ctx: RequestContext,
  requestId: string
): Promise<Response> {
  assertMethod(request, ['POST']);
  const actor = await requireAuth(request, env, ctx, { requireCsrf: true });
  assertServiceDeskAccess(actor);

  const row = await loadRequestById(env, requestId);
  if (!row) {
    throw new ApiHttpError(404, 'REQUEST_NOT_FOUND', 'Service request not found.');
  }

  const access = await resolveRequestAccess(env, actor, row);
  if (!access.canComment) {
    throw new ApiHttpError(
      403,
      'REQUEST_ACCESS_DENIED',
      'You are not authorized to post updates to this request.'
    );
  }

  if (row.status === 'CLOSED' || row.status === 'CANCELLED') {
    throw new ApiHttpError(
      409,
      'REQUEST_FINALIZED',
      'Cannot post updates to a closed or cancelled request.'
    );
  }

  const body = await parseJsonBody<{
    message?: string;
    updateType?: ServiceDeskUpdateType;
  }>(request);

  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (message.length < 1 || message.length > 2000) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'Update message must be between 1 and 2000 characters.'
    );
  }

  let updateType: ServiceDeskUpdateType =
    access.isAssignedStaff || access.isManager ? 'work_progress' : 'resident_followup';

  if (body.updateType !== undefined) {
    if (!UPDATE_TYPES.includes(body.updateType)) {
      throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Invalid updateType.');
    }
    if (
      (body.updateType === 'work_progress' || body.updateType === 'resolution_note') &&
      !access.isManager &&
      !access.isAssignedStaff
    ) {
      throw new ApiHttpError(
        403,
        'UPDATE_TYPE_FORBIDDEN',
        'Only staff or management can post work progress or resolution notes.'
      );
    }
    updateType = body.updateType;
  }

  const updateId = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO request_updates (id, request_id, author_person_id, update_type, message, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(updateId, row.id, actor.personId, updateType, message, nowIso),
    env.DB.prepare('UPDATE requests SET updated_at = ? WHERE id = ?').bind(nowIso, row.id),
  ]);

  await writeAuditLog(env, {
    actorPersonId: actor.personId,
    action: 'service_desk.request.update_posted',
    targetKind: 'request',
    targetId: row.id,
    metadata: { requestCode: row.request_code, updateType },
    requestId: ctx.requestId,
  });

  return jsonSuccess(
    {
      update: {
        id: updateId,
        requestId: row.id,
        authorPersonId: actor.personId,
        authorName: actor.legalOriginalName,
        updateType,
        message,
        createdAt: nowIso,
      },
    },
    env,
    ctx,
    201
  );
}

export async function handleAssignRequest(
  request: Request,
  env: Env,
  ctx: RequestContext,
  requestId: string
): Promise<Response> {
  assertMethod(request, ['POST']);
  const manager = await requireAuth(request, env, ctx, { requireCsrf: true });
  requireAnyRole(manager, ['MANAGER']);

  const row = await loadRequestById(env, requestId);
  if (!row) {
    throw new ApiHttpError(404, 'REQUEST_NOT_FOUND', 'Service request not found.');
  }

  const body = await parseJsonBody<{ assignedPersonId?: string | null }>(request);
  const targetAssigneeId =
    typeof body.assignedPersonId === 'string' && body.assignedPersonId.trim()
      ? body.assignedPersonId.trim()
      : null;

  let assigneeName: string | null = null;
  if (targetAssigneeId) {
    const assignee = await env.DB.prepare(
      `SELECT p.id, p.legal_original_name, p.status
       FROM people p
       WHERE p.id = ?
         AND p.status = 'active'
         AND EXISTS (
           SELECT 1 FROM person_roles pr
           WHERE pr.person_id = p.id
             AND pr.is_active = 1
             AND pr.revoked_at IS NULL
             AND pr.role IN ('MAINTENANCE_STAFF', 'MANAGER')
         )
       LIMIT 1`
    )
      .bind(targetAssigneeId)
      .first<{ id: string; legal_original_name: string; status: string }>();

    if (!assignee) {
      throw new ApiHttpError(
        400,
        'INVALID_ASSIGNEE',
        'Assignee must be an active user with MAINTENANCE_STAFF or MANAGER role.'
      );
    }
    assigneeName = assignee.legal_original_name;
  }

  const nowIso = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [
    env.DB.prepare('UPDATE requests SET assigned_person_id = ?, updated_at = ? WHERE id = ?').bind(
      targetAssigneeId,
      nowIso,
      row.id
    ),
  ];

  if (targetAssigneeId !== row.assigned_person_id) {
    stmts.push(
      buildEventStatement(env, {
        requestId: row.id,
        actorPersonId: manager.personId,
        eventType: targetAssigneeId ? 'ASSIGNED' : 'UNASSIGNED',
        fromValue: row.assigned_person_id,
        toValue: targetAssigneeId,
        metadata: {
          requestCode: row.request_code,
          assigneeName,
        },
        traceRequestId: ctx.requestId,
        createdAt: nowIso,
      })
    );
  }

  await env.DB.batch(stmts);
  await writeAuditLog(env, {
    actorPersonId: manager.personId,
    action: targetAssigneeId ? 'service_desk.request.assigned' : 'service_desk.request.unassigned',
    targetKind: 'request',
    targetId: row.id,
    metadata: { requestCode: row.request_code, assignedPersonId: targetAssigneeId },
    requestId: ctx.requestId,
  });

  const updated = await loadRequestById(env, row.id);
  if (!updated) {
    throw new ApiHttpError(500, 'REQUEST_LOAD_FAILED', 'Assigned request could not be loaded.');
  }
  const access = await resolveRequestAccess(env, manager, updated);

  return jsonSuccess({ request: serializePrivateRequest(updated, access) }, env, ctx, 200);
}

export async function handleAddParticipant(
  request: Request,
  env: Env,
  ctx: RequestContext,
  requestId: string
): Promise<Response> {
  assertMethod(request, ['POST']);
  const manager = await requireAuth(request, env, ctx, { requireCsrf: true });
  requireAnyRole(manager, ['MANAGER']);

  const row = await loadRequestById(env, requestId);
  if (!row) {
    throw new ApiHttpError(404, 'REQUEST_NOT_FOUND', 'Service request not found.');
  }

  const body = await parseJsonBody<{ personId?: string }>(request);
  const personId = typeof body.personId === 'string' ? body.personId.trim() : '';
  if (!personId) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'personId is required.');
  }

  if (personId === row.author_person_id) {
    throw new ApiHttpError(
      409,
      'AUTHOR_ALREADY_HAS_ACCESS',
      'The request author already has access and does not need to be added as a participant.'
    );
  }

  const person = await env.DB.prepare(
    'SELECT id, legal_original_name, status FROM people WHERE id = ? LIMIT 1'
  )
    .bind(personId)
    .first<{ id: string; legal_original_name: string; status: string }>();

  if (!person) {
    throw new ApiHttpError(404, 'PERSON_NOT_FOUND', 'Target person not found.');
  }
  if (person.status === 'suspended') {
    throw new ApiHttpError(
      409,
      'ACCOUNT_SUSPENDED',
      'Cannot add a suspended account as a request participant.'
    );
  }

  const existing = await env.DB.prepare(
    'SELECT 1 AS found FROM request_participants WHERE request_id = ? AND person_id = ? LIMIT 1'
  )
    .bind(row.id, personId)
    .first<{ found: number }>();

  if (existing) {
    throw new ApiHttpError(
      409,
      'PARTICIPANT_ALREADY_ADDED',
      'This person is already an explicit participant on the request.'
    );
  }

  const nowIso = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO request_participants (request_id, person_id, added_by_person_id, created_at)
       VALUES (?, ?, ?, ?)`
    ).bind(row.id, personId, manager.personId, nowIso),
    buildEventStatement(env, {
      requestId: row.id,
      actorPersonId: manager.personId,
      eventType: 'PARTICIPANT_ADDED',
      toValue: personId,
      metadata: { requestCode: row.request_code, participantName: person.legal_original_name },
      traceRequestId: ctx.requestId,
      createdAt: nowIso,
    }),
  ]);

  await writeAuditLog(env, {
    actorPersonId: manager.personId,
    action: 'service_desk.participant.added',
    targetKind: 'request',
    targetId: row.id,
    metadata: { requestCode: row.request_code, participantPersonId: personId },
    requestId: ctx.requestId,
  });

  return jsonSuccess(
    {
      participant: {
        personId: person.id,
        legalOriginalName: person.legal_original_name,
        addedByPersonId: manager.personId,
        createdAt: nowIso,
      },
    },
    env,
    ctx,
    201
  );
}

export async function handleRemoveParticipant(
  request: Request,
  env: Env,
  ctx: RequestContext,
  requestId: string,
  personId: string
): Promise<Response> {
  assertMethod(request, ['DELETE']);
  const manager = await requireAuth(request, env, ctx, { requireCsrf: true });
  requireAnyRole(manager, ['MANAGER']);

  const row = await loadRequestById(env, requestId);
  if (!row) {
    throw new ApiHttpError(404, 'REQUEST_NOT_FOUND', 'Service request not found.');
  }

  const res = await env.DB.prepare(
    'DELETE FROM request_participants WHERE request_id = ? AND person_id = ?'
  )
    .bind(row.id, personId)
    .run();

  if (Number(res.meta?.changes ?? 0) === 0) {
    throw new ApiHttpError(404, 'PARTICIPANT_NOT_FOUND', 'Participant is not assigned to this request.');
  }

  const nowIso = new Date().toISOString();
  await env.DB.batch([
    buildEventStatement(env, {
      requestId: row.id,
      actorPersonId: manager.personId,
      eventType: 'PARTICIPANT_REMOVED',
      fromValue: personId,
      metadata: { requestCode: row.request_code },
      traceRequestId: ctx.requestId,
      createdAt: nowIso,
    }),
  ]);

  await writeAuditLog(env, {
    actorPersonId: manager.personId,
    action: 'service_desk.participant.removed',
    targetKind: 'request',
    targetId: row.id,
    metadata: { requestCode: row.request_code, participantPersonId: personId },
    requestId: ctx.requestId,
  });

  return jsonSuccess({ removed: true, personId }, env, ctx, 200);
}

export async function handleListInternalNotes(
  request: Request,
  env: Env,
  ctx: RequestContext,
  requestId: string
): Promise<Response> {
  assertMethod(request, ['GET']);
  const manager = await requireAuth(request, env, ctx);
  requireAnyRole(manager, ['MANAGER']);

  const row = await loadRequestById(env, requestId);
  if (!row) {
    throw new ApiHttpError(404, 'REQUEST_NOT_FOUND', 'Service request not found.');
  }

  const res = await env.DB.prepare(
    `SELECT
       n.id,
       n.request_id,
       n.author_person_id,
       p.legal_original_name AS author_name,
       n.note,
       n.created_at
     FROM request_internal_notes n
     INNER JOIN people p ON p.id = n.author_person_id
     WHERE n.request_id = ?
     ORDER BY n.created_at ASC`
  )
    .bind(requestId)
    .all<{
      id: string;
      request_id: string;
      author_person_id: string;
      author_name: string;
      note: string;
      created_at: string;
    }>();

  const notes = (res.results ?? []).map((n) => ({
    id: n.id,
    requestId: n.request_id,
    authorPersonId: n.author_person_id,
    authorName: n.author_name,
    note: n.note,
    createdAt: n.created_at,
  }));

  return jsonSuccess({ notes }, env, ctx, 200);
}

export async function handleCreateInternalNote(
  request: Request,
  env: Env,
  ctx: RequestContext,
  requestId: string
): Promise<Response> {
  assertMethod(request, ['POST']);
  const manager = await requireAuth(request, env, ctx, { requireCsrf: true });
  requireAnyRole(manager, ['MANAGER']);

  const row = await loadRequestById(env, requestId);
  if (!row) {
    throw new ApiHttpError(404, 'REQUEST_NOT_FOUND', 'Service request not found.');
  }

  const body = await parseJsonBody<{ note?: string }>(request);
  const note = typeof body.note === 'string' ? body.note.trim() : '';
  if (note.length < 1 || note.length > 2000) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'Internal note must be between 1 and 2000 characters.'
    );
  }

  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  await env.DB.prepare(
    `INSERT INTO request_internal_notes (id, request_id, author_person_id, note, created_at)
     VALUES (?, ?, ?, ?, ?)`
  )
    .bind(id, row.id, manager.personId, note, nowIso)
    .run();

  await writeAuditLog(env, {
    actorPersonId: manager.personId,
    action: 'service_desk.internal_note.created',
    targetKind: 'request',
    targetId: row.id,
    metadata: { requestCode: row.request_code },
    requestId: ctx.requestId,
  });

  return jsonSuccess(
    {
      note: {
        id,
        requestId: row.id,
        authorPersonId: manager.personId,
        authorName: manager.legalOriginalName,
        note,
        createdAt: nowIso,
      },
    },
    env,
    ctx,
    201
  );
}

export async function handleGetOperationalFeed(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertMethod(request, ['GET']);
  const actor = await requireAuth(request, env, ctx);
  assertServiceDeskAccess(actor);

  const categoryFilter = (ctx.url.searchParams.get('category') || '').trim();
  const blockFilter = (ctx.url.searchParams.get('block') || '').trim();
  const limitParam = Number.parseInt(ctx.url.searchParams.get('limit') || '50', 10);
  const limit = Number.isFinite(limitParam) ? Math.min(100, Math.max(1, limitParam)) : 50;

  if (categoryFilter && !REQUEST_CATEGORIES.includes(categoryFilter as ServiceDeskCategory)) {
    throw new ApiHttpError(400, 'INVALID_FILTER', 'Invalid category filter.');
  }
  if (blockFilter && !['A', 'B', 'COMMON'].includes(blockFilter)) {
    throw new ApiHttpError(400, 'INVALID_FILTER', 'Invalid block filter.');
  }

  const conditions = [
    "visibility_scope = 'COMPLEX_OPERATIONAL_FEED'",
    'is_sensitive = 0',
  ];
  const binds: unknown[] = [];

  if (categoryFilter) {
    conditions.push('category = ?');
    binds.push(categoryFilter);
  }
  if (blockFilter) {
    conditions.push('block = ?');
    binds.push(blockFilter);
  }
  binds.push(limit);

  // Strict column projection: never select author, apartment_id, title, description, location_detail, or notes.
  const res = await env.DB.prepare(
    `SELECT
       request_code,
       category,
       block,
       location_area,
       status,
       public_summary,
       created_at,
       updated_at
     FROM requests
     WHERE ${conditions.join(' AND ')}
     ORDER BY created_at DESC
     LIMIT ?`
  )
    .bind(...binds)
    .all<Parameters<typeof serializePublicFeedItem>[0]>();

  const items = (res.results ?? []).map(serializePublicFeedItem);
  return jsonSuccess({ items }, env, ctx, 200);
}

export async function handleListServiceDeskStaff(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertMethod(request, ['GET']);
  const manager = await requireAuth(request, env, ctx);
  requireAnyRole(manager, ['MANAGER']);

  const res = await env.DB.prepare(
    `SELECT DISTINCT
       p.id AS person_id,
       p.legal_original_name,
       pr.role
     FROM people p
     INNER JOIN person_roles pr ON pr.person_id = p.id
     WHERE p.status = 'active'
       AND pr.is_active = 1
       AND pr.revoked_at IS NULL
       AND pr.role IN ('MAINTENANCE_STAFF', 'MANAGER')
     ORDER BY p.legal_original_name ASC`
  ).all<{ person_id: string; legal_original_name: string; role: string }>();

  const byId = new Map<
    string,
    { personId: string; legalOriginalName: string; roles: string[] }
  >();
  for (const row of res.results ?? []) {
    const existing = byId.get(row.person_id);
    if (existing) {
      if (!existing.roles.includes(row.role)) existing.roles.push(row.role);
    } else {
      byId.set(row.person_id, {
        personId: row.person_id,
        legalOriginalName: row.legal_original_name,
        roles: [row.role],
      });
    }
  }

  return jsonSuccess({ staff: Array.from(byId.values()) }, env, ctx, 200);
}
