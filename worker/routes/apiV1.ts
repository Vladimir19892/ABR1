import { jsonError } from '../http/response';
import type { Env, RequestContext } from '../types';
import {
  handleAdminAuditLog,
  handleAdminCreatePerson,
  handleAdminIssueActionToken,
  handleAdminListPeople,
  handleAdminRemoveApartmentLink,
  handleAdminRevokeActionToken,
  handleAdminRevokePersonSessions,
  handleAdminSetFinanceAccess,
  handleAdminSetRoles,
  handleAdminUpsertApartmentLink,
} from './admin';
import {
  handleActivateAccount,
  handleApartmentAccessCheck,
  handleAuthLogin,
  handleAuthLogout,
  handleAuthSession,
  handleChangePassword,
  handleGetMe,
  handleRecovery,
} from './auth';
// TEMPORARY_DEV_ONLY_REMOVE_BEFORE_RELEASE
import { handleDevMasterEmergencyAccess } from '../security/devMasterEmergency';
import { handleHealthCheck } from './health';
import {
  handleDeleteAttachment,
  handleGetAttachmentFile,
  handleListAttachments,
  handleUploadAttachment,
} from './attachments';
import {
  handleAddParticipant,
  handleAssignRequest,
  handleCreateInternalNote,
  handleCreateRequest,
  handleCreateRequestUpdate,
  handleGetOperationalFeed,
  handleGetRequestDetail,
  handleListInternalNotes,
  handleListRequests,
  handleListServiceDeskStaff,
  handlePatchRequest,
  handleRemoveParticipant,
  handleListRequestUpdates,
} from './serviceDesk';

export async function routeApiV1(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  const path = ctx.url.pathname.replace(/\/+$/, '') || '/';

  // Public & session endpoints
  if (path === '/api/v1/health') return handleHealthCheck(request, env, ctx);
  if (path === '/api/v1/auth/login') return handleAuthLogin(request, env, ctx);
  if (path === '/api/v1/auth/logout') return handleAuthLogout(request, env, ctx);
  if (path === '/api/v1/auth/session') return handleAuthSession(request, env, ctx);
  if (path === '/api/v1/auth/change-password') return handleChangePassword(request, env, ctx);
  if (path === '/api/v1/auth/activate') return handleActivateAccount(request, env, ctx);
  if (path === '/api/v1/auth/recovery') return handleRecovery(request, env, ctx);
  // TEMPORARY_DEV_ONLY_REMOVE_BEFORE_RELEASE
  if (path === '/api/v1/auth/dev-master-emergency') {
    return handleDevMasterEmergencyAccess(request, env, ctx);
  }
  if (path === '/api/v1/me') return handleGetMe(request, env, ctx);

  // Stage 3: Service Desk endpoints
  if (path === '/api/v1/service-desk/feed') {
    return handleGetOperationalFeed(request, env, ctx);
  }
  if (path === '/api/v1/service-desk/staff') {
    return handleListServiceDeskStaff(request, env, ctx);
  }
  if (path === '/api/v1/requests') {
    if (request.method === 'POST') return handleCreateRequest(request, env, ctx);
    if (request.method === 'GET') return handleListRequests(request, env, ctx);
    return jsonError(
      405,
      'METHOD_NOT_ALLOWED',
      `Method ${request.method} is not allowed.`,
      env,
      ctx,
      undefined,
      { allow: 'GET, POST' }
    );
  }

  const reqUpdatesMatch = path.match(/^\/api\/v1\/requests\/([^/]+)\/updates$/);
  if (reqUpdatesMatch) {
    const reqId = decodeURIComponent(reqUpdatesMatch[1]);
    if (request.method === 'POST') return handleCreateRequestUpdate(request, env, ctx, reqId);
    if (request.method === 'GET') return handleListRequestUpdates(request, env, ctx, reqId);
    return jsonError(
      405,
      'METHOD_NOT_ALLOWED',
      `Method ${request.method} is not allowed.`,
      env,
      ctx,
      undefined,
      { allow: 'GET, POST' }
    );
  }

  const reqAssignMatch = path.match(/^\/api\/v1\/requests\/([^/]+)\/assign$/);
  if (reqAssignMatch) {
    return handleAssignRequest(request, env, ctx, decodeURIComponent(reqAssignMatch[1]));
  }

  const reqParticipantRemoveMatch = path.match(
    /^\/api\/v1\/requests\/([^/]+)\/participants\/([^/]+)$/
  );
  if (reqParticipantRemoveMatch) {
    return handleRemoveParticipant(
      request,
      env,
      ctx,
      decodeURIComponent(reqParticipantRemoveMatch[1]),
      decodeURIComponent(reqParticipantRemoveMatch[2])
    );
  }

  const reqParticipantsMatch = path.match(/^\/api\/v1\/requests\/([^/]+)\/participants$/);
  if (reqParticipantsMatch) {
    return handleAddParticipant(request, env, ctx, decodeURIComponent(reqParticipantsMatch[1]));
  }

  const reqAttachmentFileMatch = path.match(
    /^\/api\/v1\/requests\/([^/]+)\/attachments\/([^/]+)\/file$/
  );
  if (reqAttachmentFileMatch) {
    return handleGetAttachmentFile(
      request,
      env,
      ctx,
      decodeURIComponent(reqAttachmentFileMatch[1]),
      decodeURIComponent(reqAttachmentFileMatch[2])
    );
  }

  const reqAttachmentItemMatch = path.match(
    /^\/api\/v1\/requests\/([^/]+)\/attachments\/([^/]+)$/
  );
  if (reqAttachmentItemMatch) {
    return handleDeleteAttachment(
      request,
      env,
      ctx,
      decodeURIComponent(reqAttachmentItemMatch[1]),
      decodeURIComponent(reqAttachmentItemMatch[2])
    );
  }

  const reqAttachmentsMatch = path.match(/^\/api\/v1\/requests\/([^/]+)\/attachments$/);
  if (reqAttachmentsMatch) {
    const reqId = decodeURIComponent(reqAttachmentsMatch[1]);
    if (request.method === 'POST') return handleUploadAttachment(request, env, ctx, reqId);
    if (request.method === 'GET') return handleListAttachments(request, env, ctx, reqId);
    return jsonError(
      405,
      'METHOD_NOT_ALLOWED',
      `Method ${request.method} is not allowed.`,
      env,
      ctx,
      undefined,
      { allow: 'GET, POST' }
    );
  }

  const reqNotesMatch = path.match(/^\/api\/v1\/requests\/([^/]+)\/internal-notes$/);
  if (reqNotesMatch) {
    const reqId = decodeURIComponent(reqNotesMatch[1]);
    if (request.method === 'POST') return handleCreateInternalNote(request, env, ctx, reqId);
    if (request.method === 'GET') return handleListInternalNotes(request, env, ctx, reqId);
    return jsonError(
      405,
      'METHOD_NOT_ALLOWED',
      `Method ${request.method} is not allowed.`,
      env,
      ctx,
      undefined,
      { allow: 'GET, POST' }
    );
  }

  const reqItemMatch = path.match(/^\/api\/v1\/requests\/([^/]+)$/);
  if (reqItemMatch) {
    const reqId = decodeURIComponent(reqItemMatch[1]);
    if (request.method === 'GET') return handleGetRequestDetail(request, env, ctx, reqId);
    if (request.method === 'PATCH') return handlePatchRequest(request, env, ctx, reqId);
    return jsonError(
      405,
      'METHOD_NOT_ALLOWED',
      `Method ${request.method} is not allowed.`,
      env,
      ctx,
      undefined,
      { allow: 'GET, PATCH' }
    );
  }

  // Apartment & finance access verification routes (Stage 2 RBAC & apartment isolation)
  const aptAccessMatch = path.match(/^\/api\/v1\/apartments\/([A-Za-z0-9-]+)\/access$/);
  if (aptAccessMatch) {
    return handleApartmentAccessCheck(request, env, ctx, aptAccessMatch[1], false);
  }
  const aptFinanceMatch = path.match(
    /^\/api\/v1\/apartments\/([A-Za-z0-9-]+)\/finance-permissions$/
  );
  if (aptFinanceMatch) {
    return handleApartmentAccessCheck(request, env, ctx, aptFinanceMatch[1], true);
  }

  // MANAGER administration routes
  if (path === '/api/v1/admin/people') {
    if (request.method === 'GET') return handleAdminListPeople(request, env, ctx);
    if (request.method === 'POST') return handleAdminCreatePerson(request, env, ctx);
    return jsonError(
      405,
      'METHOD_NOT_ALLOWED',
      `Method ${request.method} is not allowed.`,
      env,
      ctx,
      undefined,
      { allow: 'GET, POST' }
    );
  }

  const rolesMatch = path.match(/^\/api\/v1\/admin\/people\/([^/]+)\/roles$/);
  if (rolesMatch) {
    return handleAdminSetRoles(request, env, ctx, decodeURIComponent(rolesMatch[1]));
  }

  const aptLinkMatch = path.match(/^\/api\/v1\/admin\/people\/([^/]+)\/apartments$/);
  if (aptLinkMatch) {
    return handleAdminUpsertApartmentLink(request, env, ctx, decodeURIComponent(aptLinkMatch[1]));
  }

  const aptUnlinkMatch = path.match(/^\/api\/v1\/admin\/people\/([^/]+)\/apartments\/([^/]+)$/);
  if (aptUnlinkMatch) {
    return handleAdminRemoveApartmentLink(
      request,
      env,
      ctx,
      decodeURIComponent(aptUnlinkMatch[1]),
      decodeURIComponent(aptUnlinkMatch[2])
    );
  }

  const financePermMatch = path.match(
    /^\/api\/v1\/admin\/apartments\/([^/]+)\/people\/([^/]+)\/finance-access$/
  );
  if (financePermMatch) {
    return handleAdminSetFinanceAccess(
      request,
      env,
      ctx,
      decodeURIComponent(financePermMatch[1]),
      decodeURIComponent(financePermMatch[2])
    );
  }

  const issueTokenMatch = path.match(/^\/api\/v1\/admin\/people\/([^/]+)\/tokens$/);
  if (issueTokenMatch) {
    return handleAdminIssueActionToken(request, env, ctx, decodeURIComponent(issueTokenMatch[1]));
  }

  const revokeTokenMatch = path.match(/^\/api\/v1\/admin\/tokens\/([^/]+)$/);
  if (revokeTokenMatch) {
    return handleAdminRevokeActionToken(request, env, ctx, decodeURIComponent(revokeTokenMatch[1]));
  }

  const revokeSessionsMatch = path.match(
    /^\/api\/v1\/admin\/people\/([^/]+)\/sessions\/revoke$/
  );
  if (revokeSessionsMatch) {
    return handleAdminRevokePersonSessions(
      request,
      env,
      ctx,
      decodeURIComponent(revokeSessionsMatch[1])
    );
  }

  if (path === '/api/v1/admin/audit-log') {
    return handleAdminAuditLog(request, env, ctx);
  }

  return jsonError(
    404,
    'API_ROUTE_NOT_FOUND',
    `Endpoint ${request.method} ${ctx.url.pathname} is not implemented.`,
    env,
    ctx
  );
}
