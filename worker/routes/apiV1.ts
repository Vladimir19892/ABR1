import { jsonError } from '../http/response';
import type { Env, RequestContext } from '../types';
import {
  handleAdminAuditLog,
  handleAdminCreateApartment,
  handleAdminCreatePerson,
  handleAdminGetApartmentDetail,
  handleAdminGetApartmentHistory,
  handleAdminGetSettings,
  handleAdminIssueActionToken,
  handleAdminListApartments,
  handleAdminListPeople,
  handleAdminRemoveApartmentLink,
  handleAdminRevokeActionToken,
  handleAdminRevokePersonSessions,
  handleAdminSetFinanceAccess,
  handleAdminSetPersonStatus,
  handleAdminSetRoles,
  handleAdminTransferApartmentLink,
  handleAdminUpdateApartment,
  handleAdminUpdateApartmentLink,
  handleAdminUpdateApartmentOccupancy,
  handleAdminUpdateApartmentUnit,
  handleAdminUpdatePerson,
  handleAdminUpdateSettings,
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
  handleUpdateMe,
  handleUpdateMyNotifications,
} from './auth';
import {
  handleCreateAnnouncement,
  handleDeleteDocument,
  handleDownloadDocumentFile,
  handleListAnnouncements,
  handleListDocuments,
  handleMarkAnnouncementRead,
  handlePatchAnnouncement,
  handlePublishDocument,
  handleUploadDocument,
} from './comms';
import {
  handleFinanceApartmentDetail,
  handleFinanceApartmentsList,
  handleFinanceBulkCharges,
  handleFinanceCreateCharge,
  handleFinanceCreateExpense,
  handleFinanceLedger,
  handleFinancePaymentInstructions,
  handleFinanceRecordDebtReminder,
  handleFinanceRecordPayment,
  handleFinanceReportExport,
  handleFinanceReverseExpense,
  handleFinanceReversePayment,
  handleFinanceSummary,
  handleFinanceTransactionDetail,
  handleFinanceVoidCharge,
} from './finances';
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
  if (path === '/api/v1/me') {
    if (request.method === 'GET') return handleGetMe(request, env, ctx);
    if (request.method === 'PATCH') return handleUpdateMe(request, env, ctx);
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
  if (path === '/api/v1/me/notifications') {
    return handleUpdateMyNotifications(request, env, ctx);
  }

  // Stage 7: Live Communications (Announcements & Documents)
  if (path === '/api/v1/announcements') {
    if (request.method === 'GET') return handleListAnnouncements(request, env, ctx);
    if (request.method === 'POST') return handleCreateAnnouncement(request, env, ctx);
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
  const annReadMatch = path.match(/^\/api\/v1\/announcements\/([^/]+)\/read$/);
  if (annReadMatch) {
    return handleMarkAnnouncementRead(request, env, ctx, decodeURIComponent(annReadMatch[1]));
  }
  const annItemMatch = path.match(/^\/api\/v1\/announcements\/([^/]+)$/);
  if (annItemMatch) {
    return handlePatchAnnouncement(request, env, ctx, decodeURIComponent(annItemMatch[1]));
  }

  if (path === '/api/v1/documents') {
    if (request.method === 'GET') return handleListDocuments(request, env, ctx);
    if (request.method === 'POST') return handleUploadDocument(request, env, ctx);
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
  const docPublishMatch = path.match(/^\/api\/v1\/documents\/([^/]+)\/publish$/);
  if (docPublishMatch) {
    return handlePublishDocument(request, env, ctx, decodeURIComponent(docPublishMatch[1]));
  }
  const docFileMatch = path.match(/^\/api\/v1\/documents\/([^/]+)\/file$/);
  if (docFileMatch) {
    return handleDownloadDocumentFile(request, env, ctx, decodeURIComponent(docFileMatch[1]));
  }
  const docItemMatch = path.match(/^\/api\/v1\/documents\/([^/]+)$/);
  if (docItemMatch) {
    return handleDeleteDocument(request, env, ctx, decodeURIComponent(docItemMatch[1]));
  }

  // Phase 2: Finance Ledger endpoints
  if (path === '/api/v1/finances/summary') {
    return handleFinanceSummary(request, env, ctx);
  }
  if (path === '/api/v1/finances/payment-instructions') {
    return handleFinancePaymentInstructions(request, env, ctx);
  }
  if (path === '/api/v1/finances/apartments') {
    return handleFinanceApartmentsList(request, env, ctx);
  }
  const financeAptMatch = path.match(/^\/api\/v1\/finances\/apartments\/([A-Za-z0-9-]+)$/);
  if (financeAptMatch) {
    return handleFinanceApartmentDetail(request, env, ctx, financeAptMatch[1]);
  }
  if (path === '/api/v1/finances/ledger') {
    return handleFinanceLedger(request, env, ctx);
  }
  const financeTxDetailMatch = path.match(/^\/api\/v1\/finances\/transactions\/([^/]+)\/([^/]+)$/);
  if (financeTxDetailMatch) {
    return handleFinanceTransactionDetail(
      request,
      env,
      ctx,
      decodeURIComponent(financeTxDetailMatch[1]),
      decodeURIComponent(financeTxDetailMatch[2])
    );
  }
  if (path === '/api/v1/finances/reports/export') {
    return handleFinanceReportExport(request, env, ctx);
  }
  if (path === '/api/v1/finances/charges/bulk') {
    return handleFinanceBulkCharges(request, env, ctx);
  }
  const financeChargeVoidMatch = path.match(/^\/api\/v1\/finances\/charges\/([^/]+)\/void$/);
  if (financeChargeVoidMatch) {
    return handleFinanceVoidCharge(request, env, ctx, decodeURIComponent(financeChargeVoidMatch[1]));
  }
  if (path === '/api/v1/finances/charges') {
    return handleFinanceCreateCharge(request, env, ctx);
  }
  const financePayReverseMatch = path.match(/^\/api\/v1\/finances\/payments\/([^/]+)\/reverse$/);
  if (financePayReverseMatch) {
    return handleFinanceReversePayment(
      request,
      env,
      ctx,
      decodeURIComponent(financePayReverseMatch[1])
    );
  }
  if (path === '/api/v1/finances/payments') {
    return handleFinanceRecordPayment(request, env, ctx);
  }
  const financeExpenseReverseMatch = path.match(/^\/api\/v1\/finances\/expenses\/([^/]+)\/reverse$/);
  if (financeExpenseReverseMatch) {
    return handleFinanceReverseExpense(
      request,
      env,
      ctx,
      decodeURIComponent(financeExpenseReverseMatch[1])
    );
  }
  if (path === '/api/v1/finances/expenses') {
    return handleFinanceCreateExpense(request, env, ctx);
  }
  const financeRemindMatch = path.match(
    /^\/api\/v1\/finances\/debts\/([A-Za-z0-9-]+)\/remind$/
  );
  if (financeRemindMatch) {
    return handleFinanceRecordDebtReminder(request, env, ctx, financeRemindMatch[1]);
  }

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

  const statusMatch = path.match(/^\/api\/v1\/admin\/people\/([^/]+)\/status$/);
  if (statusMatch) {
    return handleAdminSetPersonStatus(request, env, ctx, decodeURIComponent(statusMatch[1]));
  }

  const rolesMatch = path.match(/^\/api\/v1\/admin\/people\/([^/]+)\/roles$/);
  if (rolesMatch) {
    return handleAdminSetRoles(request, env, ctx, decodeURIComponent(rolesMatch[1]));
  }

  const aptLinkMatch = path.match(/^\/api\/v1\/admin\/people\/([^/]+)\/apartments$/);
  if (aptLinkMatch) {
    return handleAdminUpsertApartmentLink(request, env, ctx, decodeURIComponent(aptLinkMatch[1]));
  }

  const aptRelItemMatch = path.match(/^\/api\/v1\/admin\/people\/([^/]+)\/apartments\/([^/]+)$/);
  if (aptRelItemMatch) {
    const pid = decodeURIComponent(aptRelItemMatch[1]);
    const relId = decodeURIComponent(aptRelItemMatch[2]);
    if (request.method === 'PATCH') {
      return handleAdminUpdateApartmentLink(request, env, ctx, pid, relId);
    }
    if (request.method === 'DELETE') {
      return handleAdminRemoveApartmentLink(request, env, ctx, pid, relId);
    }
    return jsonError(
      405,
      'METHOD_NOT_ALLOWED',
      `Method ${request.method} is not allowed.`,
      env,
      ctx,
      undefined,
      { allow: 'PATCH, DELETE' }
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

  const personItemMatch = path.match(/^\/api\/v1\/admin\/people\/([^/]+)$/);
  if (personItemMatch) {
    return handleAdminUpdatePerson(request, env, ctx, decodeURIComponent(personItemMatch[1]));
  }

  if (path === '/api/v1/admin/apartments/transfer') {
    return handleAdminTransferApartmentLink(request, env, ctx);
  }

  if (path === '/api/v1/admin/apartments') {
    if (request.method === 'GET') return handleAdminListApartments(request, env, ctx);
    if (request.method === 'POST') return handleAdminCreateApartment(request, env, ctx);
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

  const adminAptOccupancyMatch = path.match(/^\/api\/v1\/admin\/apartments\/([^/]+)\/occupancy$/);
  if (adminAptOccupancyMatch) {
    return handleAdminUpdateApartmentOccupancy(
      request,
      env,
      ctx,
      decodeURIComponent(adminAptOccupancyMatch[1])
    );
  }

  const adminAptUnitMatch = path.match(/^\/api\/v1\/admin\/apartments\/([^/]+)\/unit$/);
  if (adminAptUnitMatch) {
    return handleAdminUpdateApartmentUnit(
      request,
      env,
      ctx,
      decodeURIComponent(adminAptUnitMatch[1])
    );
  }

  const adminAptHistoryMatch = path.match(/^\/api\/v1\/admin\/apartments\/([^/]+)\/history$/);
  if (adminAptHistoryMatch) {
    return handleAdminGetApartmentHistory(
      request,
      env,
      ctx,
      decodeURIComponent(adminAptHistoryMatch[1])
    );
  }

  const adminAptDetailMatch = path.match(/^\/api\/v1\/admin\/apartments\/([^/]+)$/);
  if (adminAptDetailMatch) {
    const aptId = decodeURIComponent(adminAptDetailMatch[1]);
    if (request.method === 'GET') return handleAdminGetApartmentDetail(request, env, ctx, aptId);
    if (request.method === 'PATCH') return handleAdminUpdateApartment(request, env, ctx, aptId);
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

  if (path === '/api/v1/admin/settings') {
    if (request.method === 'GET') return handleAdminGetSettings(request, env, ctx);
    if (request.method === 'PATCH') return handleAdminUpdateSettings(request, env, ctx);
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
