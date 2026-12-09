import { parseJsonBody } from '../http/request';
import { ApiHttpError, jsonSuccess } from '../http/response';
import {
  requireAnyRole,
  requireApartmentAccess,
  requireAuth,
} from '../security/rbac';
import {
  createBulkCharges,
  createExpense,
  createSingleCharge,
  getApartmentFinanceDetail,
  getFinanceApartments,
  getFinanceLedger,
  getFinanceSummary,
  getPaymentInstructions,
  getTransactionDetail,
  recordDebtReminderAudit,
  recordPayment,
  reverseExpense,
  reversePayment,
  voidCharge,
  type CreateBulkChargeInput,
  type CreateExpenseInput,
  type CreateSingleChargeInput,
  type RecordPaymentInput,
} from '../services/finance';
import type { Env, RequestContext } from '../types';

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

export async function handleFinanceSummary(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertMethod(request, ['GET']);
  const actor = await requireAuth(request, env, ctx);
  requireAnyRole(actor, ['MANAGER', 'ACCOUNTANT']);
  const period = ctx.url.searchParams.get('period') ?? undefined;
  const data = await getFinanceSummary(env, period);
  return jsonSuccess(data, env, ctx, 200);
}

export async function handleFinancePaymentInstructions(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertMethod(request, ['GET']);
  const actor = await requireAuth(request, env, ctx);
  const aptId = (ctx.url.searchParams.get('apartmentId') ?? '').trim();
  if (!aptId) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'apartmentId query parameter is required.');
  }
  requireApartmentAccess(actor, aptId, { requireFinance: true });
  const data = await getPaymentInstructions(env, aptId);
  return jsonSuccess(data, env, ctx, 200);
}

export async function handleFinanceApartmentsList(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertMethod(request, ['GET']);
  const actor = await requireAuth(request, env, ctx);
  requireAnyRole(actor, ['MANAGER', 'ACCOUNTANT']);
  const data = await getFinanceApartments(env);
  return jsonSuccess(data, env, ctx, 200);
}

export async function handleFinanceApartmentDetail(
  request: Request,
  env: Env,
  ctx: RequestContext,
  apartmentId: string
): Promise<Response> {
  assertMethod(request, ['GET']);
  const actor = await requireAuth(request, env, ctx);
  requireApartmentAccess(actor, apartmentId, { requireFinance: true });
  const data = await getApartmentFinanceDetail(env, apartmentId);
  return jsonSuccess(data, env, ctx, 200);
}

export async function handleFinanceLedger(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertMethod(request, ['GET']);
  const actor = await requireAuth(request, env, ctx);
  requireAnyRole(actor, ['MANAGER', 'ACCOUNTANT']);
  const data = await getFinanceLedger(env, {
    kind: ctx.url.searchParams.get('kind') ?? undefined,
    block: ctx.url.searchParams.get('block') ?? undefined,
    periodKey: ctx.url.searchParams.get('periodKey') ?? undefined,
    apartmentId: ctx.url.searchParams.get('apartmentId') ?? undefined,
    q: ctx.url.searchParams.get('q') ?? undefined,
    includeReversed: ctx.url.searchParams.get('includeReversed') !== 'false',
  });
  return jsonSuccess(data, env, ctx, 200);
}

export async function handleFinanceTransactionDetail(
  request: Request,
  env: Env,
  ctx: RequestContext,
  kind: string,
  id: string
): Promise<Response> {
  assertMethod(request, ['GET']);
  const actor = await requireAuth(request, env, ctx);
  if (kind !== 'charge' && kind !== 'payment' && kind !== 'expense') {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Unknown transaction kind.');
  }

  const isStaffFinance =
    actor.roles.includes('MANAGER') || actor.roles.includes('ACCOUNTANT');
  if (!isStaffFinance && kind === 'expense') {
    throw new ApiHttpError(403, 'FORBIDDEN', 'Expenses are restricted to management finance roles.');
  }

  const detail = await getTransactionDetail(env, kind, id);
  if (!isStaffFinance) {
    if (!detail.apartmentId) {
      throw new ApiHttpError(403, 'FINANCE_ACCESS_DENIED', 'Financial access denied.');
    }
    requireApartmentAccess(actor, detail.apartmentId, { requireFinance: true });
  }
  return jsonSuccess(detail, env, ctx, 200);
}

export async function handleFinanceReportExport(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertMethod(request, ['GET']);
  const actor = await requireAuth(request, env, ctx);
  requireAnyRole(actor, ['MANAGER', 'ACCOUNTANT']);

  const block = ctx.url.searchParams.get('block') ?? 'all';
  const periodKey = ctx.url.searchParams.get('periodKey') ?? 'all';
  if (block !== 'all' && block !== 'A' && block !== 'B') {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'block must be all, A, or B.');
  }

  const [{ apartments, year }, ledger] = await Promise.all([
    getFinanceApartments(env, periodKey),
    getFinanceLedger(env, { block, periodKey, includeReversed: false }),
  ]);

  const scopedApartments = apartments.filter((a) => (block === 'all' ? true : a.block === block));
  return jsonSuccess(
    {
      year,
      block,
      periodKey,
      apartments: scopedApartments,
      transactions: ledger.items,
    },
    env,
    ctx,
    200
  );
}

export async function handleFinanceRecordPayment(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertMethod(request, ['POST']);
  const actor = await requireAuth(request, env, ctx);
  requireAnyRole(actor, ['MANAGER', 'ACCOUNTANT']);
  const body = await parseJsonBody<RecordPaymentInput>(request);
  const result = await recordPayment(env, actor, ctx, body);
  return jsonSuccess(result.data, env, ctx, result.status);
}

export async function handleFinanceCreateCharge(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertMethod(request, ['POST']);
  const actor = await requireAuth(request, env, ctx);
  requireAnyRole(actor, ['MANAGER', 'ACCOUNTANT']);
  const body = await parseJsonBody<CreateSingleChargeInput>(request);
  const result = await createSingleCharge(env, actor, ctx, body);
  return jsonSuccess(result.data, env, ctx, result.status);
}

export async function handleFinanceBulkCharges(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertMethod(request, ['POST']);
  const actor = await requireAuth(request, env, ctx);
  requireAnyRole(actor, ['MANAGER', 'ACCOUNTANT']);
  const body = await parseJsonBody<CreateBulkChargeInput>(request);
  const result = await createBulkCharges(env, actor, ctx, body);
  return jsonSuccess(result.data, env, ctx, result.status);
}

export async function handleFinanceVoidCharge(
  request: Request,
  env: Env,
  ctx: RequestContext,
  chargeId: string
): Promise<Response> {
  assertMethod(request, ['POST']);
  const actor = await requireAuth(request, env, ctx);
  requireAnyRole(actor, ['MANAGER']);
  const body = await parseJsonBody<{ idempotencyKey: string; reason: string }>(request);
  const result = await voidCharge(env, actor, ctx, chargeId, body);
  return jsonSuccess(result.data, env, ctx, result.status);
}

export async function handleFinanceReversePayment(
  request: Request,
  env: Env,
  ctx: RequestContext,
  paymentId: string
): Promise<Response> {
  assertMethod(request, ['POST']);
  const actor = await requireAuth(request, env, ctx);
  requireAnyRole(actor, ['MANAGER']);
  const body = await parseJsonBody<{ idempotencyKey: string; reason: string }>(request);
  const result = await reversePayment(env, actor, ctx, paymentId, body);
  return jsonSuccess(result.data, env, ctx, result.status);
}

export async function handleFinanceCreateExpense(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertMethod(request, ['POST']);
  const actor = await requireAuth(request, env, ctx);
  requireAnyRole(actor, ['MANAGER', 'ACCOUNTANT']);
  const body = await parseJsonBody<CreateExpenseInput>(request);
  const result = await createExpense(env, actor, ctx, body);
  return jsonSuccess(result.data, env, ctx, result.status);
}

export async function handleFinanceReverseExpense(
  request: Request,
  env: Env,
  ctx: RequestContext,
  expenseId: string
): Promise<Response> {
  assertMethod(request, ['POST']);
  const actor = await requireAuth(request, env, ctx);
  requireAnyRole(actor, ['MANAGER']);
  const body = await parseJsonBody<{ idempotencyKey: string; reason: string }>(request);
  const result = await reverseExpense(env, actor, ctx, expenseId, body);
  return jsonSuccess(result.data, env, ctx, result.status);
}

export async function handleFinanceRecordDebtReminder(
  request: Request,
  env: Env,
  ctx: RequestContext,
  apartmentId: string
): Promise<Response> {
  assertMethod(request, ['POST']);
  const actor = await requireAuth(request, env, ctx);
  requireAnyRole(actor, ['MANAGER', 'ACCOUNTANT']);
  const body = await parseJsonBody<{ idempotencyKey: string; note?: string }>(request);
  const result = await recordDebtReminderAudit(env, actor, ctx, apartmentId, body);
  return jsonSuccess(result.data, env, ctx, result.status);
}
