import {
  FinanceApartmentDetailResponse,
  FinanceApartmentSummaryItem,
  FinanceChargeKind,
  FinanceCurrency,
  FinanceLedgerItem,
  FinancePaymentInstructionsResponse,
  FinancePaymentMethod,
  FinanceScope,
  FinanceSummaryResponse,
  FinanceTransactionDetailResponse,
} from '../types/abr1';
import { apiRequest, ApiResponse } from './apiClient';

export function createFinanceIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export async function getFinanceSummary(
  period?: string
): Promise<ApiResponse<FinanceSummaryResponse>> {
  const qs = period ? `?period=${encodeURIComponent(period)}` : '';
  return apiRequest<FinanceSummaryResponse>(`/api/v1/finances/summary${qs}`, {
    method: 'GET',
  });
}

export async function getPaymentInstructions(
  apartmentId: string
): Promise<ApiResponse<FinancePaymentInstructionsResponse>> {
  return apiRequest<FinancePaymentInstructionsResponse>(
    `/api/v1/finances/payment-instructions?apartmentId=${encodeURIComponent(apartmentId)}`,
    { method: 'GET' }
  );
}

export async function getFinanceApartments(): Promise<
  ApiResponse<{
    defaultAidatKurus: number;
    year: string;
    apartments: FinanceApartmentSummaryItem[];
  }>
> {
  return apiRequest('/api/v1/finances/apartments', { method: 'GET' });
}

export async function getFinanceApartmentDetail(
  apartmentId: string
): Promise<ApiResponse<FinanceApartmentDetailResponse>> {
  return apiRequest<FinanceApartmentDetailResponse>(
    `/api/v1/finances/apartments/${encodeURIComponent(apartmentId)}`,
    { method: 'GET' }
  );
}

export async function getFinanceLedger(params?: {
  kind?: string;
  block?: string;
  periodKey?: string;
  apartmentId?: string;
  q?: string;
  includeReversed?: boolean;
}): Promise<
  ApiResponse<{
    items: FinanceLedgerItem[];
    expenseCategories: string[];
  }>
> {
  const search = new URLSearchParams();
  if (params?.kind && params.kind !== 'all') search.set('kind', params.kind);
  if (params?.block && params.block !== 'all') search.set('block', params.block);
  if (params?.periodKey && params.periodKey !== 'all') search.set('periodKey', params.periodKey);
  if (params?.apartmentId) search.set('apartmentId', params.apartmentId);
  if (params?.q) search.set('q', params.q);
  if (params?.includeReversed === false) search.set('includeReversed', 'false');
  const qs = search.toString();
  return apiRequest(`/api/v1/finances/ledger${qs ? `?${qs}` : ''}`, { method: 'GET' });
}

export async function getFinanceTransactionDetail(
  kind: 'charge' | 'payment' | 'expense',
  id: string
): Promise<ApiResponse<FinanceTransactionDetailResponse>> {
  return apiRequest<FinanceTransactionDetailResponse>(
    `/api/v1/finances/transactions/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`,
    { method: 'GET' }
  );
}

export async function exportFinanceReport(params?: {
  block?: 'all' | 'A' | 'B';
  periodKey?: string;
}): Promise<
  ApiResponse<{
    year: string;
    block: 'all' | 'A' | 'B';
    periodKey: string;
    apartments: FinanceApartmentSummaryItem[];
    transactions: FinanceLedgerItem[];
  }>
> {
  const search = new URLSearchParams();
  if (params?.block) search.set('block', params.block);
  if (params?.periodKey) search.set('periodKey', params.periodKey);
  const qs = search.toString();
  return apiRequest(`/api/v1/finances/reports/export${qs ? `?${qs}` : ''}`, {
    method: 'GET',
  });
}

export async function recordFinancePayment(payload: {
  idempotencyKey: string;
  apartmentId: string;
  paymentDate?: string;
  periodKey?: string;
  method: FinancePaymentMethod;
  currency?: FinanceCurrency;
  exchangeRate?: number | string;
  fxRateDate?: string;
  amount: number | string;
  comment?: string;
}): Promise<
  ApiResponse<{
    paymentId: string;
    receiptCode: string;
    apartmentId: string;
    paymentDate: string;
    periodKey: string;
    method: FinancePaymentMethod;
    originalCurrency: FinanceCurrency;
    originalAmountMinor: number;
    exchangeRateMicros: number;
    fxRateDate?: string;
    amountTryKurus: number;
    allocatedTryKurus: number;
    unallocatedTryKurus: number;
    apartmentVersion: number;
  }>
> {
  return apiRequest('/api/v1/finances/payments', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function createSingleFinanceCharge(payload: {
  idempotencyKey: string;
  apartmentId: string;
  chargeKind: FinanceChargeKind;
  periodKey: string;
  dueDate?: string;
  title?: string;
  comment?: string;
  currency?: FinanceCurrency;
  exchangeRate?: number | string;
  fxRateDate?: string;
  amount: number | string;
}): Promise<
  ApiResponse<{
    chargeId: string;
    chargeCode: string;
    apartmentId: string;
    chargeKind: FinanceChargeKind;
    periodKey: string;
    dueDate: string;
    title: string;
    originalCurrency: FinanceCurrency;
    originalAmountMinor: number;
    exchangeRateMicros: number;
    fxRateDate?: string;
    amountTryKurus: number;
    allocatedTryKurus: number;
    remainingTryKurus: number;
    apartmentVersion: number;
  }>
> {
  return apiRequest('/api/v1/finances/charges', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function createBulkFinanceCharges(payload: {
  idempotencyKey: string;
  scope: FinanceScope;
  chargeKind: 'monthly_aidat' | 'additional';
  periodKey: string;
  dueDate?: string;
  title?: string;
  comment?: string;
  currency?: FinanceCurrency;
  exchangeRate?: number | string;
  fxRateDate?: string;
  amount: number | string;
}): Promise<
  ApiResponse<{
    batchId: string;
    scope: FinanceScope;
    chargeKind: 'monthly_aidat' | 'additional';
    periodKey: string;
    dueDate: string;
    title: string;
    count: number;
    originalCurrency: FinanceCurrency;
    originalAmountMinor: number;
    exchangeRateMicros: number;
    fxRateDate?: string;
    amountPerAptTryKurus: number;
    totalChargedTryKurus: number;
    totalAutoAllocatedTryKurus: number;
  }>
> {
  return apiRequest('/api/v1/finances/charges/bulk', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function voidFinanceCharge(
  chargeId: string,
  payload: { idempotencyKey: string; reason: string }
): Promise<
  ApiResponse<{
    chargeId: string;
    chargeCode: string;
    apartmentId: string;
    status: 'voided';
    voidedAt: string;
    reason: string;
    apartmentVersion: number;
  }>
> {
  return apiRequest(`/api/v1/finances/charges/${encodeURIComponent(chargeId)}/void`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function reverseFinancePayment(
  paymentId: string,
  payload: { idempotencyKey: string; reason: string }
): Promise<
  ApiResponse<{
    paymentId: string;
    receiptCode: string;
    apartmentId: string;
    status: 'reversed';
    reversedAt: string;
    reason: string;
    apartmentVersion: number;
  }>
> {
  return apiRequest(`/api/v1/finances/payments/${encodeURIComponent(paymentId)}/reverse`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function createFinanceExpense(payload: {
  idempotencyKey: string;
  categoryCode: string;
  expenseDate?: string;
  periodKey?: string;
  title: string;
  comment?: string;
  method: FinancePaymentMethod;
  currency?: FinanceCurrency;
  exchangeRate?: number | string;
  fxRateDate?: string;
  amount: number | string;
}): Promise<
  ApiResponse<{
    expenseId: string;
    expenseCode: string;
    categoryCode: string;
    expenseDate: string;
    periodKey: string;
    title: string;
    method: FinancePaymentMethod;
    originalCurrency: FinanceCurrency;
    originalAmountMinor: number;
    exchangeRateMicros: number;
    fxRateDate?: string;
    amountTryKurus: number;
  }>
> {
  return apiRequest('/api/v1/finances/expenses', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function reverseFinanceExpense(
  expenseId: string,
  payload: { idempotencyKey: string; reason: string }
): Promise<
  ApiResponse<{
    expenseId: string;
    expenseCode: string;
    status: 'reversed';
    reversedAt: string;
    reason: string;
  }>
> {
  return apiRequest(`/api/v1/finances/expenses/${encodeURIComponent(expenseId)}/reverse`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function recordDebtReminderAudit(
  apartmentId: string,
  payload: { idempotencyKey: string; note?: string }
): Promise<
  ApiResponse<{
    apartmentId: string;
    balanceTryKurus: number;
    recordedAt: string;
    auditOnly: true;
    residentNotificationDelivered: false;
  }>
> {
  return apiRequest(`/api/v1/finances/debts/${encodeURIComponent(apartmentId)}/remind`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
