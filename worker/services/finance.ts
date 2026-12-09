import type { D1PreparedStatement } from '@cloudflare/workers-types';
import { ApiHttpError } from '../http/response';
import { sha256Hex } from '../security/crypto';
import type { AuthenticatedActor } from '../security/rbac';
import type { Env, RequestContext } from '../types';
import { prepareAuditLogStatement } from './audit';

export type FinanceCurrency = 'TRY' | 'USD' | 'EUR' | 'GBP';
export type FinancePaymentMethod = 'bank_transfer' | 'cash' | 'card' | 'other';
export type FinanceChargeKind = 'monthly_aidat' | 'additional' | 'adjustment';
export type FinanceScope = 'all' | 'A' | 'B';

export const VALID_CURRENCIES = new Set<FinanceCurrency>(['TRY', 'USD', 'EUR', 'GBP']);
export const VALID_METHODS = new Set<FinancePaymentMethod>([
  'bank_transfer',
  'cash',
  'card',
  'other',
]);

const MAX_FINANCE_MINOR = 10_000_000_000; // 100,000,000.00 major units
const MIN_RATE_MICROS = 10_000; // 0.010000
const MAX_RATE_MICROS = 10_000_000_000; // 10000.000000

const PERIOD_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const ISO_DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{16,128}$/;

interface ActiveChargeRow {
  id: string;
  charge_code: string;
  apartment_id: string;
  charge_kind: FinanceChargeKind;
  period_key: string;
  due_date: string;
  title: string;
  comment: string | null;
  batch_id: string | null;
  original_currency: FinanceCurrency;
  original_amount_minor: number;
  exchange_rate_micros: number;
  fx_rate_date: string | null;
  amount_try_kurus: number;
  status: 'active' | 'voided';
  created_at: string;
}

interface PostedPaymentRow {
  id: string;
  receipt_code: string;
  apartment_id: string;
  payment_date: string;
  period_key: string;
  method: FinancePaymentMethod;
  comment: string | null;
  original_currency: FinanceCurrency;
  original_amount_minor: number;
  exchange_rate_micros: number;
  fx_rate_date: string | null;
  amount_try_kurus: number;
  status: 'posted' | 'reversed';
  created_at: string;
}

interface ActiveAllocationRow {
  id: string;
  payment_id: string;
  charge_id: string;
  apartment_id: string;
  amount_try_kurus: number;
  status: 'active' | 'reversed';
  created_at: string;
}

interface ApartmentStateRow {
  apartment_id: string;
  version: number;
  updated_at: string;
}

export interface TargetAllocation {
  paymentId: string;
  chargeId: string;
  apartmentId: string;
  amountTryKurus: number;
}

export interface FifoDiffPlan {
  allocationsToReverse: ActiveAllocationRow[];
  allocationsToInsert: TargetAllocation[];
  chargeAllocatedById: Map<string, number>;
  paymentAllocatedById: Map<string, number>;
}

export function getIstanbulTodayIso(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  return `${map.year ?? '2026'}-${map.month ?? '12'}-${map.day ?? '05'}`;
}

export function getIstanbulPeriodKey(): string {
  return getIstanbulTodayIso().slice(0, 7);
}

export function assertValidPeriodKey(raw: unknown, field = 'periodKey'): string {
  const val = typeof raw === 'string' ? raw.trim() : '';
  if (!PERIOD_KEY_RE.test(val)) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', `${field} must match YYYY-MM.`);
  }
  return val;
}

export function assertValidIsoDate(raw: unknown, field: string): string {
  const val = typeof raw === 'string' ? raw.trim() : '';
  if (!ISO_DATE_RE.test(val)) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', `${field} must match YYYY-MM-DD.`);
  }
  return val;
}

export function defaultDueDateForPeriod(periodKey: string): string {
  return `${periodKey}-10`;
}

export function assertValidIdempotencyKey(raw: unknown): string {
  const val = typeof raw === 'string' ? raw.trim() : '';
  if (!IDEMPOTENCY_KEY_RE.test(val)) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'idempotencyKey must be 16-128 safe ASCII characters.'
    );
  }
  return val;
}

export function assertValidCurrency(raw: unknown): FinanceCurrency {
  const val = (typeof raw === 'string' ? raw.trim().toUpperCase() : 'TRY') as FinanceCurrency;
  if (!VALID_CURRENCIES.has(val)) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'currency must be TRY, USD, EUR, or GBP.');
  }
  return val;
}

export function assertValidMethod(raw: unknown): FinancePaymentMethod {
  const val = (typeof raw === 'string' ? raw.trim() : '') as FinancePaymentMethod;
  if (!VALID_METHODS.has(val)) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'method must be bank_transfer, cash, card, or other.'
    );
  }
  return val;
}

function parseScaledDecimal(raw: unknown, maxScale: number, field: string): number {
  let str: string;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) {
      throw new ApiHttpError(400, 'VALIDATION_ERROR', `${field} must be a positive finite number.`);
    }
    str = raw.toString();
    if (/[eE]/.test(str)) {
      str = raw.toFixed(maxScale).replace(/\.?0+$/, '');
    }
  } else if (typeof raw === 'string') {
    str = raw.trim().replace(',', '.');
  } else {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', `${field} must be a numeric value.`);
  }

  const re = new RegExp(`^(\\d+)(?:\\.(\\d{1,${maxScale}}))?$`);
  const match = re.exec(str);
  if (!match) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      `${field} must be a positive decimal with at most ${maxScale} decimal places.`
    );
  }

  const whole = match[1];
  const frac = (match[2] ?? '').padEnd(maxScale, '0');
  const combined = BigInt(whole) * BigInt(10 ** maxScale) + BigInt(frac);
  if (combined <= 0n || combined > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', `${field} is out of supported numeric bounds.`);
  }
  const num = Number(combined);
  if (!Number.isSafeInteger(num)) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', `${field} must resolve to a safe integer.`);
  }
  return num;
}

export function parseMonetaryAmountToMinor(raw: unknown, field = 'amount'): number {
  const minor = parseScaledDecimal(raw, 2, field);
  if (minor <= 0 || minor > MAX_FINANCE_MINOR) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      `${field} must be between 0.01 and 100000000.00.`
    );
  }
  return minor;
}

export function parseExchangeRateToMicros(currency: FinanceCurrency, rawRate: unknown): number {
  if (currency === 'TRY') {
    if (rawRate === undefined || rawRate === null || rawRate === '') {
      return 1_000_000;
    }
    const parsed = parseScaledDecimal(rawRate, 6, 'exchangeRate');
    if (parsed !== 1_000_000) {
      throw new ApiHttpError(400, 'VALIDATION_ERROR', 'exchangeRate for TRY must be 1.');
    }
    return 1_000_000;
  }

  if (rawRate === undefined || rawRate === null || rawRate === '') {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      `exchangeRate is required for currency ${currency}.`
    );
  }
  const micros = parseScaledDecimal(rawRate, 6, 'exchangeRate');
  if (micros < MIN_RATE_MICROS || micros > MAX_RATE_MICROS) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'exchangeRate must be between 0.01 and 10000.'
    );
  }
  return micros;
}

export function convertMinorToTryKurus(originalMinor: number, exchangeRateMicros: number): number {
  if (!Number.isSafeInteger(originalMinor) || originalMinor <= 0) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Invalid minor monetary amount.');
  }
  if (!Number.isSafeInteger(exchangeRateMicros) || exchangeRateMicros <= 0) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Invalid exchange rate micros.');
  }
  const tryKurusBig = (BigInt(originalMinor) * BigInt(exchangeRateMicros) + 500_000n) / 1_000_000n;
  if (
    tryKurusBig <= 0n ||
    tryKurusBig > BigInt(MAX_FINANCE_MINOR) ||
    tryKurusBig > BigInt(Number.MAX_SAFE_INTEGER)
  ) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'Converted TRY amount exceeds supported safe numeric bounds.'
    );
  }
  const result = Number(tryKurusBig);
  if (!Number.isSafeInteger(result)) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Converted TRY amount is not a safe integer.');
  }
  return result;
}

function generateOperationCode(prefix: string, suffix: string): string {
  const ym = getIstanbulPeriodKey().replace('-', '');
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
  const cleanSuffix = suffix.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return cleanSuffix ? `${prefix}-${ym}-${rand}-${cleanSuffix}` : `${prefix}-${ym}-${rand}`;
}

function compareChargesFifo(a: ActiveChargeRow, b: ActiveChargeRow): number {
  if (a.due_date !== b.due_date) return a.due_date.localeCompare(b.due_date);
  if (a.period_key !== b.period_key) return a.period_key.localeCompare(b.period_key);
  if (a.created_at !== b.created_at) return a.created_at.localeCompare(b.created_at);
  return a.id.localeCompare(b.id);
}

function comparePaymentsFifo(a: PostedPaymentRow, b: PostedPaymentRow): number {
  if (a.payment_date !== b.payment_date) return a.payment_date.localeCompare(b.payment_date);
  if (a.created_at !== b.created_at) return a.created_at.localeCompare(b.created_at);
  return a.id.localeCompare(b.id);
}

export function computeFifoAllocationPlan(
  apartmentId: string,
  activeChargesInput: ActiveChargeRow[],
  postedPaymentsInput: PostedPaymentRow[],
  existingActiveAllocations: ActiveAllocationRow[]
): FifoDiffPlan {
  const charges = [...activeChargesInput].sort(compareChargesFifo);
  const payments = [...postedPaymentsInput].sort(comparePaymentsFifo);

  const chargeRemaining = charges.map((c) => c.amount_try_kurus);
  const paymentRemaining = payments.map((p) => p.amount_try_kurus);

  const desiredTargets: TargetAllocation[] = [];
  const desiredByPair = new Map<string, number>();
  const chargeAllocatedById = new Map<string, number>();
  const paymentAllocatedById = new Map<string, number>();

  let ci = 0;
  let pi = 0;
  while (ci < charges.length && pi < payments.length) {
    const cRem = chargeRemaining[ci];
    const pRem = paymentRemaining[pi];
    if (cRem <= 0) {
      ci += 1;
      continue;
    }
    if (pRem <= 0) {
      pi += 1;
      continue;
    }
    const alloc = Math.min(cRem, pRem);
    if (alloc > 0) {
      const charge = charges[ci];
      const payment = payments[pi];
      desiredTargets.push({
        paymentId: payment.id,
        chargeId: charge.id,
        apartmentId,
        amountTryKurus: alloc,
      });
      desiredByPair.set(`${payment.id}::${charge.id}`, alloc);
      chargeAllocatedById.set(
        charge.id,
        (chargeAllocatedById.get(charge.id) ?? 0) + alloc
      );
      paymentAllocatedById.set(
        payment.id,
        (paymentAllocatedById.get(payment.id) ?? 0) + alloc
      );
      chargeRemaining[ci] -= alloc;
      paymentRemaining[pi] -= alloc;
    }
    if (chargeRemaining[ci] <= 0) ci += 1;
    if (paymentRemaining[pi] <= 0) pi += 1;
  }

  const existingValidByPair = new Map<string, ActiveAllocationRow>();
  const allocationsToReverse: ActiveAllocationRow[] = [];

  for (const existing of existingActiveAllocations) {
    const pairKey = `${existing.payment_id}::${existing.charge_id}`;
    const desiredAmt = desiredByPair.get(pairKey);
    if (desiredAmt === existing.amount_try_kurus && !existingValidByPair.has(pairKey)) {
      existingValidByPair.set(pairKey, existing);
    } else {
      allocationsToReverse.push(existing);
    }
  }

  const allocationsToInsert = desiredTargets.filter(
    (target) => !existingValidByPair.has(`${target.paymentId}::${target.chargeId}`)
  );

  return {
    allocationsToReverse,
    allocationsToInsert,
    chargeAllocatedById,
    paymentAllocatedById,
  };
}

function appendFifoAllocationStatements(
  env: Env,
  plan: FifoDiffPlan,
  nowIso: string,
  out: D1PreparedStatement[]
): void {
  // Reverse displaced allocations FIRST so active partial-unique & SUM triggers remain valid
  for (const oldAlloc of plan.allocationsToReverse) {
    out.push(
      env.DB.prepare(
        `UPDATE payment_allocations
         SET status = 'reversed', reversed_at = ?
         WHERE id = ? AND status = 'active'`
      ).bind(nowIso, oldAlloc.id)
    );
  }

  for (const target of plan.allocationsToInsert) {
    out.push(
      env.DB.prepare(
        `INSERT INTO payment_allocations (
           id, payment_id, charge_id, apartment_id, amount_try_kurus, status, created_at, reversed_at
         ) VALUES (?, ?, ?, ?, ?, 'active', ?, NULL)`
      ).bind(
        crypto.randomUUID(),
        target.paymentId,
        target.chargeId,
        target.apartmentId,
        target.amountTryKurus,
        nowIso
      )
    );
  }
}

function isFinanceConflictSqlError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('SQLITE_CONSTRAINT_NOTNULL') ||
    msg.includes('NOT NULL constraint failed') ||
    msg.includes('ERR_FINANCE_STATE_MISSING') ||
    msg.includes('ERR_APARTMENT_MISSING') ||
    msg.includes('ERR_ALLOCATION_') ||
    msg.includes('ERR_PAYMENT_OVERALLOCATED') ||
    msg.includes('ERR_CHARGE_OVERALLOCATED') ||
    msg.includes('ERR_CHARGE_INVALID_STATUS_TRANSITION') ||
    msg.includes('ERR_PAYMENT_INVALID_STATUS_TRANSITION') ||
    msg.includes('ERR_EXPENSE_INVALID_STATUS_TRANSITION')
  );
}

function isDuplicateMonthlyAidatError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('idx_charges_unique_monthly_aidat') ||
    (msg.includes('UNIQUE constraint failed') &&
      msg.includes('charges.apartment_id') &&
      msg.includes('charges.period_key'))
  );
}

function isIdempotencyUniqueError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('UNIQUE constraint failed: finance_idempotency') ||
    (msg.includes('UNIQUE constraint failed') && msg.includes('idempotency_key'))
  );
}

async function computeCanonicalRequestHash(params: {
  actorPersonId: string;
  operationType: string;
  pathParams?: Record<string, string>;
  resourceId?: string | null;
  body?: unknown;
}): Promise<string> {
  const canonical = JSON.stringify({
    actorPersonId: params.actorPersonId,
    operationType: params.operationType,
    pathParams: params.pathParams ?? {},
    resourceId: params.resourceId ?? null,
    body: params.body ?? {},
  });
  return sha256Hex(canonical);
}

interface IdempotencyRow {
  request_hash: string;
  response_status: number;
  response_json: string;
}

async function findIdempotencyRecord(
  env: Env,
  actorPersonId: string,
  operationType: string,
  idempotencyKey: string
): Promise<IdempotencyRow | null> {
  return env.DB.prepare(
    `SELECT request_hash, response_status, response_json
     FROM finance_idempotency
     WHERE actor_person_id = ? AND operation_type = ? AND idempotency_key = ?
     LIMIT 1`
  )
    .bind(actorPersonId, operationType, idempotencyKey)
    .first<IdempotencyRow>();
}

function resolveIdempotencyReplay<T>(
  row: IdempotencyRow,
  expectedHash: string
): { status: number; data: T; replayed: true } {
  if (row.request_hash !== expectedHash) {
    throw new ApiHttpError(
      409,
      'IDEMPOTENCY_KEY_CONFLICT',
      'Idempotency key was already used for a different request payload or target.'
    );
  }
  return {
    status: row.response_status,
    data: JSON.parse(row.response_json) as T,
    replayed: true,
  };
}

function prepareIdempotencyInsertStatement(
  env: Env,
  params: {
    actorPersonId: string;
    operationType: string;
    idempotencyKey: string;
    requestHash: string;
    targetKind: string;
    targetId: string;
    responseStatus: number;
    responseData: unknown;
    createdAt: string;
  }
): D1PreparedStatement {
  return env.DB.prepare(
    `INSERT INTO finance_idempotency (
       id, actor_person_id, operation_type, idempotency_key, request_hash,
       target_kind, target_id, response_status, response_json, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    crypto.randomUUID(),
    params.actorPersonId,
    params.operationType,
    params.idempotencyKey,
    params.requestHash,
    params.targetKind,
    params.targetId,
    params.responseStatus,
    JSON.stringify(params.responseData),
    params.createdAt
  );
}

async function readSingleApartmentSnapshot(env: Env, apartmentId: string) {
  const [aptRes, stateRes, chargesRes, paymentsRes, allocsRes] = await env.DB.batch([
    env.DB.prepare('SELECT id, block, unit_number, floor, layout FROM apartments WHERE id = ? LIMIT 1').bind(
      apartmentId
    ),
    env.DB.prepare(
      'SELECT apartment_id, version, updated_at FROM apartment_finance_state WHERE apartment_id = ? LIMIT 1'
    ).bind(apartmentId),
    env.DB.prepare(
      `SELECT id, charge_code, apartment_id, charge_kind, period_key, due_date, title, comment, batch_id,
              original_currency, original_amount_minor, exchange_rate_micros, fx_rate_date, amount_try_kurus, status, created_at
       FROM charges
       WHERE apartment_id = ? AND status = 'active'
       ORDER BY due_date ASC, period_key ASC, created_at ASC, id ASC`
    ).bind(apartmentId),
    env.DB.prepare(
      `SELECT id, receipt_code, apartment_id, payment_date, period_key, method, comment,
              original_currency, original_amount_minor, exchange_rate_micros, fx_rate_date, amount_try_kurus, status, created_at
       FROM payments
       WHERE apartment_id = ? AND status = 'posted'
       ORDER BY payment_date ASC, created_at ASC, id ASC`
    ).bind(apartmentId),
    env.DB.prepare(
      `SELECT id, payment_id, charge_id, apartment_id, amount_try_kurus, status, created_at
       FROM payment_allocations
       WHERE apartment_id = ? AND status = 'active'`
    ).bind(apartmentId),
  ]);

  const apartment = (aptRes.results?.[0] ?? null) as {
    id: string;
    block: 'A' | 'B';
    unit_number: number;
    floor: number | null;
    layout: string | null;
  } | null;
  if (!apartment) {
    throw new ApiHttpError(404, 'APARTMENT_NOT_FOUND', `Apartment ${apartmentId} not found.`);
  }

  const financeState = (stateRes.results?.[0] ?? null) as ApartmentStateRow | null;
  if (!financeState) {
    throw new ApiHttpError(
      409,
      'FINANCE_CONFLICT',
      `Finance state is missing for apartment ${apartmentId}.`
    );
  }

  return {
    apartment,
    financeState,
    activeCharges: (chargesRes.results ?? []) as unknown as ActiveChargeRow[],
    postedPayments: (paymentsRes.results ?? []) as unknown as PostedPaymentRow[],
    activeAllocations: (allocsRes.results ?? []) as unknown as ActiveAllocationRow[],
  };
}

function buildVersionGuardStatement(
  env: Env,
  apartmentId: string,
  expectedVersion: number,
  nowIso: string
): D1PreparedStatement {
  return env.DB.prepare(
    `UPDATE apartment_finance_state
     SET version = CASE WHEN version = ?1 THEN version + 1 ELSE NULL END,
         updated_at = ?2
     WHERE apartment_id = ?3`
  ).bind(expectedVersion, nowIso, apartmentId);
}

// ============================================================================
// MUTATION OPERATIONS (8-step Read Snapshot -> TS FIFO -> Atomic Write Batch)
// ============================================================================

export interface RecordPaymentInput {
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
}

export async function recordPayment(
  env: Env,
  actor: AuthenticatedActor,
  ctx: RequestContext,
  input: RecordPaymentInput
) {
  const idempotencyKey = assertValidIdempotencyKey(input.idempotencyKey);
  const apartmentId = typeof input.apartmentId === 'string' ? input.apartmentId.trim() : '';
  if (!apartmentId) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'apartmentId is required.');
  }
  const paymentDate = input.paymentDate
    ? assertValidIsoDate(input.paymentDate, 'paymentDate')
    : getIstanbulTodayIso();
  const periodKey = input.periodKey
    ? assertValidPeriodKey(input.periodKey, 'periodKey')
    : paymentDate.slice(0, 7);
  const method = assertValidMethod(input.method);
  const currency = assertValidCurrency(input.currency ?? 'TRY');
  const originalAmountMinor = parseMonetaryAmountToMinor(input.amount, 'amount');
  const exchangeRateMicros = parseExchangeRateToMicros(currency, input.exchangeRate);
  const fxRateDate =
    currency === 'TRY'
      ? paymentDate
      : input.fxRateDate
      ? assertValidIsoDate(input.fxRateDate, 'fxRateDate')
      : paymentDate;
  const amountTryKurus = convertMinorToTryKurus(originalAmountMinor, exchangeRateMicros);
  const comment =
    typeof input.comment === 'string' && input.comment.trim()
      ? input.comment.trim().slice(0, 400)
      : null;

  const operationType = 'finance.payment.record';
  const requestHash = await computeCanonicalRequestHash({
    actorPersonId: actor.personId,
    operationType,
    body: {
      apartmentId,
      paymentDate,
      periodKey,
      method,
      currency,
      exchangeRateMicros,
      fxRateDate,
      originalAmountMinor,
      comment,
    },
  });

  const existingIdem = await findIdempotencyRecord(
    env,
    actor.personId,
    operationType,
    idempotencyKey
  );
  if (existingIdem) {
    return resolveIdempotencyReplay<Record<string, unknown>>(existingIdem, requestHash);
  }

  // Step 1-2: Consistent read snapshot
  const snapshot = await readSingleApartmentSnapshot(env, apartmentId);
  const nowIso = new Date().toISOString();
  const paymentId = crypto.randomUUID();
  const aptCodeSuffix = `${snapshot.apartment.block}${String(snapshot.apartment.unit_number).padStart(2, '0')}`;
  const receiptCode = generateOperationCode('PAY', aptCodeSuffix);

  const newPayment: PostedPaymentRow = {
    id: paymentId,
    receipt_code: receiptCode,
    apartment_id: apartmentId,
    payment_date: paymentDate,
    period_key: periodKey,
    method,
    comment,
    original_currency: currency,
    original_amount_minor: originalAmountMinor,
    exchange_rate_micros: exchangeRateMicros,
    fx_rate_date: fxRateDate,
    amount_try_kurus: amountTryKurus,
    status: 'posted',
    created_at: nowIso,
  };

  // Step 3: Compute FIFO plan in TypeScript
  const fifoPlan = computeFifoAllocationPlan(
    apartmentId,
    snapshot.activeCharges,
    [...snapshot.postedPayments, newPayment],
    snapshot.activeAllocations
  );

  const allocatedTryKurus = fifoPlan.paymentAllocatedById.get(paymentId) ?? 0;
  const unallocatedTryKurus = amountTryKurus - allocatedTryKurus;

  const responsePayload = {
    paymentId,
    receiptCode,
    apartmentId,
    paymentDate,
    periodKey,
    method,
    originalCurrency: currency,
    originalAmountMinor,
    exchangeRateMicros,
    fxRateDate,
    amountTryKurus,
    allocatedTryKurus,
    unallocatedTryKurus,
    allocationsCount: fifoPlan.allocationsToInsert.filter((a) => a.paymentId === paymentId).length,
    apartmentVersion: snapshot.financeState.version + 1,
  };

  // Step 4: Build complete atomic write batch
  const stmts: D1PreparedStatement[] = [
    buildVersionGuardStatement(env, apartmentId, snapshot.financeState.version, nowIso),
    env.DB.prepare(
      `INSERT INTO payments (
         id, receipt_code, apartment_id, payment_date, period_key, method, comment,
         original_currency, original_amount_minor, exchange_rate_micros, fx_rate_date, amount_try_kurus,
         status, reversed_at, reversed_by_person_id, reversal_reason,
         created_by_person_id, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'posted', NULL, NULL, NULL, ?, ?, ?)`
    ).bind(
      paymentId,
      receiptCode,
      apartmentId,
      paymentDate,
      periodKey,
      method,
      comment,
      currency,
      originalAmountMinor,
      exchangeRateMicros,
      fxRateDate,
      amountTryKurus,
      actor.personId,
      nowIso,
      nowIso
    ),
  ];

  appendFifoAllocationStatements(env, fifoPlan, nowIso, stmts);

  stmts.push(
    prepareIdempotencyInsertStatement(env, {
      actorPersonId: actor.personId,
      operationType,
      idempotencyKey,
      requestHash,
      targetKind: 'payment',
      targetId: paymentId,
      responseStatus: 201,
      responseData: responsePayload,
      createdAt: nowIso,
    }),
    prepareAuditLogStatement(
      env,
      {
        actorPersonId: actor.personId,
        action: 'finance.payment.recorded',
        targetKind: 'payment',
        targetId: paymentId,
        requestId: ctx.requestId,
        createdAt: nowIso,
        metadata: {
          receiptCode,
          apartmentId,
          originalCurrency: currency,
          originalAmountMinor,
          exchangeRateMicros,
          fxRateDate,
          amountTryKurus,
          allocatedTryKurus,
          unallocatedTryKurus,
          method,
          periodKey,
        },
      },
      {
        conditionSql: `EXISTS (
          SELECT 1 FROM apartment_finance_state
          WHERE apartment_id = ? AND version = ? AND updated_at = ?
        )`,
        bindings: [apartmentId, snapshot.financeState.version + 1, nowIso],
      }
    )
  );

  try {
    const batchResults = await env.DB.batch(stmts);
    if (Number(batchResults[0]?.meta?.changes ?? 0) !== 1) {
      throw new ApiHttpError(409, 'FINANCE_CONFLICT', 'Apartment finance state conflict.');
    }
  } catch (err) {
    if (isIdempotencyUniqueError(err)) {
      const concurrentRow = await findIdempotencyRecord(
        env,
        actor.personId,
        operationType,
        idempotencyKey
      );
      if (concurrentRow) {
        return resolveIdempotencyReplay<Record<string, unknown>>(concurrentRow, requestHash);
      }
    }
    if (err instanceof ApiHttpError) throw err;
    if (isFinanceConflictSqlError(err)) {
      throw new ApiHttpError(
        409,
        'FINANCE_CONFLICT',
        'Concurrent finance modification detected. Refresh and retry.'
      );
    }
    throw err;
  }

  return { status: 201, data: responsePayload, replayed: false as const };
}

export interface CreateSingleChargeInput {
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
}

export async function createSingleCharge(
  env: Env,
  actor: AuthenticatedActor,
  ctx: RequestContext,
  input: CreateSingleChargeInput
) {
  const idempotencyKey = assertValidIdempotencyKey(input.idempotencyKey);
  const apartmentId = typeof input.apartmentId === 'string' ? input.apartmentId.trim() : '';
  if (!apartmentId) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'apartmentId is required.');
  }
  const chargeKind = input.chargeKind;
  if (chargeKind !== 'monthly_aidat' && chargeKind !== 'additional' && chargeKind !== 'adjustment') {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'chargeKind must be monthly_aidat, additional, or adjustment.'
    );
  }
  const periodKey = assertValidPeriodKey(input.periodKey);
  const dueDate = input.dueDate
    ? assertValidIsoDate(input.dueDate, 'dueDate')
    : defaultDueDateForPeriod(periodKey);
  const currency = assertValidCurrency(input.currency ?? 'TRY');
  const originalAmountMinor = parseMonetaryAmountToMinor(input.amount, 'amount');
  const exchangeRateMicros = parseExchangeRateToMicros(currency, input.exchangeRate);
  const fxRateDate =
    currency === 'TRY'
      ? dueDate
      : input.fxRateDate
      ? assertValidIsoDate(input.fxRateDate, 'fxRateDate')
      : dueDate;
  const amountTryKurus = convertMinorToTryKurus(originalAmountMinor, exchangeRateMicros);
  const title =
    typeof input.title === 'string' && input.title.trim()
      ? input.title.trim().slice(0, 160)
      : chargeKind === 'monthly_aidat'
      ? `Aidat ${periodKey}`
      : `Special charge ${periodKey}`;
  const comment =
    typeof input.comment === 'string' && input.comment.trim()
      ? input.comment.trim().slice(0, 400)
      : null;

  const operationType = 'finance.charge.create';
  const requestHash = await computeCanonicalRequestHash({
    actorPersonId: actor.personId,
    operationType,
    body: {
      apartmentId,
      chargeKind,
      periodKey,
      dueDate,
      title,
      comment,
      currency,
      exchangeRateMicros,
      fxRateDate,
      originalAmountMinor,
    },
  });

  const existingIdem = await findIdempotencyRecord(
    env,
    actor.personId,
    operationType,
    idempotencyKey
  );
  if (existingIdem) {
    return resolveIdempotencyReplay<Record<string, unknown>>(existingIdem, requestHash);
  }

  const snapshot = await readSingleApartmentSnapshot(env, apartmentId);
  if (
    chargeKind === 'monthly_aidat' &&
    snapshot.activeCharges.some(
      (c) => c.charge_kind === 'monthly_aidat' && c.period_key === periodKey
    )
  ) {
    throw new ApiHttpError(
      409,
      'DUPLICATE_PERIOD_CHARGE',
      `Monthly aidat charge for ${apartmentId} (${periodKey}) already exists.`,
      { conflictApartments: [apartmentId], periodKey }
    );
  }

  const nowIso = new Date().toISOString();
  const chargeId = crypto.randomUUID();
  const aptCodeSuffix = `${snapshot.apartment.block}${String(snapshot.apartment.unit_number).padStart(2, '0')}`;
  const chargeCode = generateOperationCode(chargeKind === 'monthly_aidat' ? 'CHG' : 'ADD', aptCodeSuffix);

  const newCharge: ActiveChargeRow = {
    id: chargeId,
    charge_code: chargeCode,
    apartment_id: apartmentId,
    charge_kind: chargeKind,
    period_key: periodKey,
    due_date: dueDate,
    title,
    comment,
    batch_id: null,
    original_currency: currency,
    original_amount_minor: originalAmountMinor,
    exchange_rate_micros: exchangeRateMicros,
    fx_rate_date: fxRateDate,
    amount_try_kurus: amountTryKurus,
    status: 'active',
    created_at: nowIso,
  };

  const fifoPlan = computeFifoAllocationPlan(
    apartmentId,
    [...snapshot.activeCharges, newCharge],
    snapshot.postedPayments,
    snapshot.activeAllocations
  );

  const autoAllocatedKurus = fifoPlan.chargeAllocatedById.get(chargeId) ?? 0;

  const responsePayload = {
    chargeId,
    chargeCode,
    apartmentId,
    chargeKind,
    periodKey,
    dueDate,
    title,
    originalCurrency: currency,
    originalAmountMinor,
    exchangeRateMicros,
    fxRateDate,
    amountTryKurus,
    allocatedTryKurus: autoAllocatedKurus,
    remainingTryKurus: amountTryKurus - autoAllocatedKurus,
    apartmentVersion: snapshot.financeState.version + 1,
  };

  const stmts: D1PreparedStatement[] = [
    buildVersionGuardStatement(env, apartmentId, snapshot.financeState.version, nowIso),
    env.DB.prepare(
      `INSERT INTO charges (
         id, charge_code, apartment_id, charge_kind, period_key, due_date, title, comment, batch_id,
         original_currency, original_amount_minor, exchange_rate_micros, fx_rate_date, amount_try_kurus,
         status, voided_at, voided_by_person_id, void_reason,
         created_by_person_id, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, 'active', NULL, NULL, NULL, ?, ?, ?)`
    ).bind(
      chargeId,
      chargeCode,
      apartmentId,
      chargeKind,
      periodKey,
      dueDate,
      title,
      comment,
      currency,
      originalAmountMinor,
      exchangeRateMicros,
      fxRateDate,
      amountTryKurus,
      actor.personId,
      nowIso,
      nowIso
    ),
  ];

  appendFifoAllocationStatements(env, fifoPlan, nowIso, stmts);

  stmts.push(
    prepareIdempotencyInsertStatement(env, {
      actorPersonId: actor.personId,
      operationType,
      idempotencyKey,
      requestHash,
      targetKind: 'charge',
      targetId: chargeId,
      responseStatus: 201,
      responseData: responsePayload,
      createdAt: nowIso,
    }),
    prepareAuditLogStatement(
      env,
      {
        actorPersonId: actor.personId,
        action: 'finance.charge.created',
        targetKind: 'charge',
        targetId: chargeId,
        requestId: ctx.requestId,
        createdAt: nowIso,
        metadata: {
          chargeCode,
          apartmentId,
          chargeKind,
          periodKey,
          dueDate,
          originalCurrency: currency,
          originalAmountMinor,
          exchangeRateMicros,
          fxRateDate,
          amountTryKurus,
          autoAllocatedKurus,
        },
      },
      {
        conditionSql: `EXISTS (
          SELECT 1 FROM apartment_finance_state
          WHERE apartment_id = ? AND version = ? AND updated_at = ?
        )`,
        bindings: [apartmentId, snapshot.financeState.version + 1, nowIso],
      }
    )
  );

  try {
    const batchResults = await env.DB.batch(stmts);
    if (Number(batchResults[0]?.meta?.changes ?? 0) !== 1) {
      throw new ApiHttpError(409, 'FINANCE_CONFLICT', 'Apartment finance state conflict.');
    }
  } catch (err) {
    if (isIdempotencyUniqueError(err)) {
      const concurrentRow = await findIdempotencyRecord(
        env,
        actor.personId,
        operationType,
        idempotencyKey
      );
      if (concurrentRow) {
        return resolveIdempotencyReplay<Record<string, unknown>>(concurrentRow, requestHash);
      }
    }
    if (isDuplicateMonthlyAidatError(err)) {
      throw new ApiHttpError(
        409,
        'DUPLICATE_PERIOD_CHARGE',
        `Monthly aidat charge for ${apartmentId} (${periodKey}) already exists.`,
        { conflictApartments: [apartmentId], periodKey }
      );
    }
    if (err instanceof ApiHttpError) throw err;
    if (isFinanceConflictSqlError(err)) {
      throw new ApiHttpError(409, 'FINANCE_CONFLICT', 'Concurrent finance modification detected.');
    }
    throw err;
  }

  return { status: 201, data: responsePayload, replayed: false as const };
}

export interface CreateBulkChargeInput {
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
}

export async function createBulkCharges(
  env: Env,
  actor: AuthenticatedActor,
  ctx: RequestContext,
  input: CreateBulkChargeInput
) {
  const idempotencyKey = assertValidIdempotencyKey(input.idempotencyKey);
  const scope = input.scope;
  if (scope !== 'all' && scope !== 'A' && scope !== 'B') {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'scope must be all, A, or B.');
  }
  const chargeKind = input.chargeKind;
  if (chargeKind !== 'monthly_aidat' && chargeKind !== 'additional') {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'chargeKind for bulk must be monthly_aidat or additional.'
    );
  }
  const periodKey = assertValidPeriodKey(input.periodKey);
  const dueDate = input.dueDate
    ? assertValidIsoDate(input.dueDate, 'dueDate')
    : defaultDueDateForPeriod(periodKey);
  const currency = assertValidCurrency(input.currency ?? 'TRY');
  const originalAmountMinor = parseMonetaryAmountToMinor(input.amount, 'amount');
  const exchangeRateMicros = parseExchangeRateToMicros(currency, input.exchangeRate);
  const fxRateDate =
    currency === 'TRY'
      ? dueDate
      : input.fxRateDate
      ? assertValidIsoDate(input.fxRateDate, 'fxRateDate')
      : dueDate;
  const amountTryKurus = convertMinorToTryKurus(originalAmountMinor, exchangeRateMicros);
  const title =
    typeof input.title === 'string' && input.title.trim()
      ? input.title.trim().slice(0, 160)
      : chargeKind === 'monthly_aidat'
      ? `Aidat ${periodKey}`
      : `Special charge ${periodKey}`;
  const comment =
    typeof input.comment === 'string' && input.comment.trim()
      ? input.comment.trim().slice(0, 400)
      : null;

  const operationType = 'finance.charge.bulk';
  const requestHash = await computeCanonicalRequestHash({
    actorPersonId: actor.personId,
    operationType,
    body: {
      scope,
      chargeKind,
      periodKey,
      dueDate,
      title,
      comment,
      currency,
      exchangeRateMicros,
      fxRateDate,
      originalAmountMinor,
    },
  });

  const existingIdem = await findIdempotencyRecord(
    env,
    actor.personId,
    operationType,
    idempotencyKey
  );
  if (existingIdem) {
    return resolveIdempotencyReplay<Record<string, unknown>>(existingIdem, requestHash);
  }

  // Step 1-2: Consistent read snapshot across the entire scope using <= 1 bound parameter per query
  const aptQuery =
    scope === 'all'
      ? env.DB.prepare('SELECT id, block, unit_number FROM apartments ORDER BY block ASC, unit_number ASC')
      : env.DB.prepare(
          'SELECT id, block, unit_number FROM apartments WHERE block = ? ORDER BY unit_number ASC'
        ).bind(scope);
  const stateQuery =
    scope === 'all'
      ? env.DB.prepare('SELECT apartment_id, version, updated_at FROM apartment_finance_state')
      : env.DB.prepare(
          `SELECT s.apartment_id, s.version, s.updated_at
           FROM apartment_finance_state s
           INNER JOIN apartments a ON a.id = s.apartment_id
           WHERE a.block = ?`
        ).bind(scope);
  const chargesQuery =
    scope === 'all'
      ? env.DB.prepare(
          `SELECT id, charge_code, apartment_id, charge_kind, period_key, due_date, title, comment, batch_id,
                  original_currency, original_amount_minor, exchange_rate_micros, fx_rate_date, amount_try_kurus, status, created_at
           FROM charges WHERE status = 'active'
           ORDER BY due_date ASC, period_key ASC, created_at ASC, id ASC`
        )
      : env.DB.prepare(
          `SELECT c.id, c.charge_code, c.apartment_id, c.charge_kind, c.period_key, c.due_date, c.title, c.comment, c.batch_id,
                  c.original_currency, c.original_amount_minor, c.exchange_rate_micros, c.fx_rate_date, c.amount_try_kurus, c.status, c.created_at
           FROM charges c
           INNER JOIN apartments a ON a.id = c.apartment_id
           WHERE a.block = ? AND c.status = 'active'
           ORDER BY c.due_date ASC, c.period_key ASC, c.created_at ASC, c.id ASC`
        ).bind(scope);
  const paymentsQuery =
    scope === 'all'
      ? env.DB.prepare(
          `SELECT id, receipt_code, apartment_id, payment_date, period_key, method, comment,
                  original_currency, original_amount_minor, exchange_rate_micros, fx_rate_date, amount_try_kurus, status, created_at
           FROM payments WHERE status = 'posted'
           ORDER BY payment_date ASC, created_at ASC, id ASC`
        )
      : env.DB.prepare(
          `SELECT p.id, p.receipt_code, p.apartment_id, p.payment_date, p.period_key, p.method, p.comment,
                  p.original_currency, p.original_amount_minor, p.exchange_rate_micros, p.fx_rate_date, p.amount_try_kurus, p.status, p.created_at
           FROM payments p
           INNER JOIN apartments a ON a.id = p.apartment_id
           WHERE a.block = ? AND p.status = 'posted'
           ORDER BY p.payment_date ASC, p.created_at ASC, p.id ASC`
        ).bind(scope);
  const allocsQuery =
    scope === 'all'
      ? env.DB.prepare(
          `SELECT id, payment_id, charge_id, apartment_id, amount_try_kurus, status, created_at
           FROM payment_allocations WHERE status = 'active'`
        )
      : env.DB.prepare(
          `SELECT pa.id, pa.payment_id, pa.charge_id, pa.apartment_id, pa.amount_try_kurus, pa.status, pa.created_at
           FROM payment_allocations pa
           INNER JOIN apartments a ON a.id = pa.apartment_id
           WHERE a.block = ? AND pa.status = 'active'`
        ).bind(scope);

  const [aptRes, stateRes, chargesRes, paymentsRes, allocsRes] = await env.DB.batch([
    aptQuery,
    stateQuery,
    chargesQuery,
    paymentsQuery,
    allocsQuery,
  ]);

  const apartments = (aptRes.results ?? []) as Array<{ id: string; block: 'A' | 'B'; unit_number: number }>;
  if (apartments.length === 0) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'No apartments found in selected scope.');
  }

  const stateByApt = new Map<string, ApartmentStateRow>();
  for (const s of (stateRes.results ?? []) as unknown as ApartmentStateRow[]) {
    stateByApt.set(s.apartment_id, s);
  }

  const chargesByApt = new Map<string, ActiveChargeRow[]>();
  for (const c of (chargesRes.results ?? []) as unknown as ActiveChargeRow[]) {
    const arr = chargesByApt.get(c.apartment_id) ?? [];
    arr.push(c);
    chargesByApt.set(c.apartment_id, arr);
  }

  const paymentsByApt = new Map<string, PostedPaymentRow[]>();
  for (const p of (paymentsRes.results ?? []) as unknown as PostedPaymentRow[]) {
    const arr = paymentsByApt.get(p.apartment_id) ?? [];
    arr.push(p);
    paymentsByApt.set(p.apartment_id, arr);
  }

  const allocsByApt = new Map<string, ActiveAllocationRow[]>();
  for (const a of (allocsRes.results ?? []) as unknown as ActiveAllocationRow[]) {
    const arr = allocsByApt.get(a.apartment_id) ?? [];
    arr.push(a);
    allocsByApt.set(a.apartment_id, arr);
  }

  const missingStates: string[] = [];
  const duplicateApartments: string[] = [];
  for (const apt of apartments) {
    if (!stateByApt.has(apt.id)) {
      missingStates.push(apt.id);
    }
    if (chargeKind === 'monthly_aidat') {
      const existingCharges = chargesByApt.get(apt.id) ?? [];
      if (
        existingCharges.some((c) => c.charge_kind === 'monthly_aidat' && c.period_key === periodKey)
      ) {
        duplicateApartments.push(apt.id);
      }
    }
  }

  if (missingStates.length > 0) {
    throw new ApiHttpError(409, 'FINANCE_CONFLICT', 'Missing apartment finance state row(s).', {
      missingStates,
    });
  }

  if (duplicateApartments.length > 0) {
    throw new ApiHttpError(
      409,
      'DUPLICATE_PERIOD_CHARGE',
      `Monthly aidat for ${periodKey} already exists for ${duplicateApartments.length} apartment(s).`,
      { conflictApartments: duplicateApartments, periodKey }
    );
  }

  // Step 3: Compute FIFO plans for ALL apartments in TypeScript
  const nowIso = new Date().toISOString();
  const batchId = crypto.randomUUID();

  const versionStmts: D1PreparedStatement[] = [];
  const chargeStmts: D1PreparedStatement[] = [];
  const fifoStmts: D1PreparedStatement[] = [];
  let totalAutoAllocatedKurus = 0;

  for (const apt of apartments) {
    const st = stateByApt.get(apt.id)!;
    const chargeId = crypto.randomUUID();
    const aptCodeSuffix = `${apt.block}${String(apt.unit_number).padStart(2, '0')}`;
    const chargeCode = generateOperationCode(
      chargeKind === 'monthly_aidat' ? 'CHG' : 'ADD',
      aptCodeSuffix
    );
    const newCharge: ActiveChargeRow = {
      id: chargeId,
      charge_code: chargeCode,
      apartment_id: apt.id,
      charge_kind: chargeKind,
      period_key: periodKey,
      due_date: dueDate,
      title,
      comment,
      batch_id: batchId,
      original_currency: currency,
      original_amount_minor: originalAmountMinor,
      exchange_rate_micros: exchangeRateMicros,
      fx_rate_date: fxRateDate,
      amount_try_kurus: amountTryKurus,
      status: 'active',
      created_at: nowIso,
    };

    const plan = computeFifoAllocationPlan(
      apt.id,
      [...(chargesByApt.get(apt.id) ?? []), newCharge],
      paymentsByApt.get(apt.id) ?? [],
      allocsByApt.get(apt.id) ?? []
    );

    totalAutoAllocatedKurus += plan.chargeAllocatedById.get(chargeId) ?? 0;

    versionStmts.push(buildVersionGuardStatement(env, apt.id, st.version, nowIso));
    chargeStmts.push(
      env.DB.prepare(
        `INSERT INTO charges (
           id, charge_code, apartment_id, charge_kind, period_key, due_date, title, comment, batch_id,
           original_currency, original_amount_minor, exchange_rate_micros, fx_rate_date, amount_try_kurus,
           status, voided_at, voided_by_person_id, void_reason,
           created_by_person_id, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', NULL, NULL, NULL, ?, ?, ?)`
      ).bind(
        chargeId,
        chargeCode,
        apt.id,
        chargeKind,
        periodKey,
        dueDate,
        title,
        comment,
        batchId,
        currency,
        originalAmountMinor,
        exchangeRateMicros,
        fxRateDate,
        amountTryKurus,
        actor.personId,
        nowIso,
        nowIso
      )
    );
    appendFifoAllocationStatements(env, plan, nowIso, fifoStmts);
  }

  const responsePayload = {
    batchId,
    scope,
    chargeKind,
    periodKey,
    dueDate,
    title,
    count: apartments.length,
    originalCurrency: currency,
    originalAmountMinor,
    exchangeRateMicros,
    fxRateDate,
    amountPerAptTryKurus: amountTryKurus,
    totalChargedTryKurus: amountTryKurus * apartments.length,
    totalAutoAllocatedTryKurus: totalAutoAllocatedKurus,
  };

  // Scope-level guard in audit_log ensures ALL targeted apartments updated their version at nowIso (uses <= 3 bound params)
  const scopeGuardCondition =
    scope === 'all'
      ? `(SELECT COUNT(*) FROM apartment_finance_state WHERE updated_at = ?) = ?`
      : `(SELECT COUNT(*) FROM apartment_finance_state s INNER JOIN apartments a ON a.id = s.apartment_id WHERE a.block = ? AND s.updated_at = ?) = ?`;
  const scopeGuardBindings =
    scope === 'all' ? [nowIso, apartments.length] : [scope, nowIso, apartments.length];

  const allStatements: D1PreparedStatement[] = [
    ...versionStmts,
    ...chargeStmts,
    ...fifoStmts,
    prepareIdempotencyInsertStatement(env, {
      actorPersonId: actor.personId,
      operationType,
      idempotencyKey,
      requestHash,
      targetKind: 'charge_batch',
      targetId: batchId,
      responseStatus: 201,
      responseData: responsePayload,
      createdAt: nowIso,
    }),
    prepareAuditLogStatement(
      env,
      {
        actorPersonId: actor.personId,
        action: 'finance.charges.bulk_created',
        targetKind: 'charge_batch',
        targetId: batchId,
        requestId: ctx.requestId,
        createdAt: nowIso,
        metadata: {
          scope,
          chargeKind,
          periodKey,
          dueDate,
          count: apartments.length,
          originalCurrency: currency,
          originalAmountMinor,
          exchangeRateMicros,
          fxRateDate,
          amountTryKurus,
          totalAutoAllocatedKurus,
        },
      },
      {
        conditionSql: scopeGuardCondition,
        bindings: scopeGuardBindings,
      }
    ),
  ];

  try {
    const results = await env.DB.batch(allStatements);
    for (let i = 0; i < apartments.length; i += 1) {
      if (Number(results[i]?.meta?.changes ?? 0) !== 1) {
        throw new ApiHttpError(409, 'FINANCE_CONFLICT', 'Concurrent apartment version conflict.');
      }
    }
  } catch (err) {
    if (isIdempotencyUniqueError(err)) {
      const concurrentRow = await findIdempotencyRecord(
        env,
        actor.personId,
        operationType,
        idempotencyKey
      );
      if (concurrentRow) {
        return resolveIdempotencyReplay<Record<string, unknown>>(concurrentRow, requestHash);
      }
    }
    if (isDuplicateMonthlyAidatError(err)) {
      throw new ApiHttpError(
        409,
        'DUPLICATE_PERIOD_CHARGE',
        `Monthly aidat for ${periodKey} already exists in selected scope.`,
        { periodKey }
      );
    }
    if (err instanceof ApiHttpError) throw err;
    if (isFinanceConflictSqlError(err)) {
      throw new ApiHttpError(
        409,
        'FINANCE_CONFLICT',
        'Concurrent modification prevented bulk charge commit.'
      );
    }
    throw err;
  }

  return { status: 201, data: responsePayload, replayed: false as const };
}

export async function voidCharge(
  env: Env,
  actor: AuthenticatedActor,
  ctx: RequestContext,
  chargeId: string,
  input: { idempotencyKey: string; reason: string }
) {
  const idempotencyKey = assertValidIdempotencyKey(input.idempotencyKey);
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (reason.length < 3 || reason.length > 400) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'Void reason must be between 3 and 400 characters.'
    );
  }

  const operationType = 'finance.charge.void';
  const requestHash = await computeCanonicalRequestHash({
    actorPersonId: actor.personId,
    operationType,
    pathParams: { chargeId },
    resourceId: chargeId,
    body: { reason },
  });

  const existingIdem = await findIdempotencyRecord(
    env,
    actor.personId,
    operationType,
    idempotencyKey
  );
  if (existingIdem) {
    return resolveIdempotencyReplay<Record<string, unknown>>(existingIdem, requestHash);
  }

  const targetRow = await env.DB.prepare(
    'SELECT id, charge_code, apartment_id, status FROM charges WHERE id = ? LIMIT 1'
  )
    .bind(chargeId)
    .first<{ id: string; charge_code: string; apartment_id: string; status: 'active' | 'voided' }>();

  if (!targetRow) {
    throw new ApiHttpError(404, 'CHARGE_NOT_FOUND', 'Charge not found.');
  }
  if (targetRow.status !== 'active') {
    throw new ApiHttpError(409, 'FINANCE_CONFLICT', 'Charge is already voided.');
  }

  const snapshot = await readSingleApartmentSnapshot(env, targetRow.apartment_id);
  const remainingActiveCharges = snapshot.activeCharges.filter((c) => c.id !== chargeId);
  if (remainingActiveCharges.length === snapshot.activeCharges.length) {
    throw new ApiHttpError(409, 'FINANCE_CONFLICT', 'Charge is no longer active.');
  }

  const nowIso = new Date().toISOString();
  const fifoPlan = computeFifoAllocationPlan(
    targetRow.apartment_id,
    remainingActiveCharges,
    snapshot.postedPayments,
    snapshot.activeAllocations
  );

  const responsePayload = {
    chargeId,
    chargeCode: targetRow.charge_code,
    apartmentId: targetRow.apartment_id,
    status: 'voided' as const,
    voidedAt: nowIso,
    reason,
    apartmentVersion: snapshot.financeState.version + 1,
  };

  const stmts: D1PreparedStatement[] = [
    buildVersionGuardStatement(env, targetRow.apartment_id, snapshot.financeState.version, nowIso),
    env.DB.prepare(
      `UPDATE charges
       SET status = 'voided', voided_at = ?, voided_by_person_id = ?, void_reason = ?, updated_at = ?
       WHERE id = ? AND status = 'active'`
    ).bind(nowIso, actor.personId, reason, nowIso, chargeId),
  ];

  appendFifoAllocationStatements(env, fifoPlan, nowIso, stmts);

  stmts.push(
    prepareIdempotencyInsertStatement(env, {
      actorPersonId: actor.personId,
      operationType,
      idempotencyKey,
      requestHash,
      targetKind: 'charge',
      targetId: chargeId,
      responseStatus: 200,
      responseData: responsePayload,
      createdAt: nowIso,
    }),
    prepareAuditLogStatement(
      env,
      {
        actorPersonId: actor.personId,
        action: 'finance.charge.voided',
        targetKind: 'charge',
        targetId: chargeId,
        requestId: ctx.requestId,
        createdAt: nowIso,
        metadata: {
          chargeCode: targetRow.charge_code,
          apartmentId: targetRow.apartment_id,
          reason,
        },
      },
      {
        conditionSql: `EXISTS (
          SELECT 1 FROM apartment_finance_state
          WHERE apartment_id = ? AND version = ? AND updated_at = ?
        ) AND EXISTS (
          SELECT 1 FROM charges WHERE id = ? AND status = 'voided' AND updated_at = ?
        )`,
        bindings: [
          targetRow.apartment_id,
          snapshot.financeState.version + 1,
          nowIso,
          chargeId,
          nowIso,
        ],
      }
    )
  );

  try {
    const results = await env.DB.batch(stmts);
    if (
      Number(results[0]?.meta?.changes ?? 0) !== 1 ||
      Number(results[1]?.meta?.changes ?? 0) !== 1
    ) {
      throw new ApiHttpError(409, 'FINANCE_CONFLICT', 'Concurrent modification on charge void.');
    }
  } catch (err) {
    if (isIdempotencyUniqueError(err)) {
      const concurrentRow = await findIdempotencyRecord(
        env,
        actor.personId,
        operationType,
        idempotencyKey
      );
      if (concurrentRow) {
        return resolveIdempotencyReplay<Record<string, unknown>>(concurrentRow, requestHash);
      }
    }
    if (err instanceof ApiHttpError) throw err;
    if (isFinanceConflictSqlError(err)) {
      throw new ApiHttpError(409, 'FINANCE_CONFLICT', 'Concurrent modification detected.');
    }
    throw err;
  }

  return { status: 200, data: responsePayload, replayed: false as const };
}

export async function reversePayment(
  env: Env,
  actor: AuthenticatedActor,
  ctx: RequestContext,
  paymentId: string,
  input: { idempotencyKey: string; reason: string }
) {
  const idempotencyKey = assertValidIdempotencyKey(input.idempotencyKey);
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (reason.length < 3 || reason.length > 400) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'Reversal reason must be between 3 and 400 characters.'
    );
  }

  const operationType = 'finance.payment.reverse';
  const requestHash = await computeCanonicalRequestHash({
    actorPersonId: actor.personId,
    operationType,
    pathParams: { paymentId },
    resourceId: paymentId,
    body: { reason },
  });

  const existingIdem = await findIdempotencyRecord(
    env,
    actor.personId,
    operationType,
    idempotencyKey
  );
  if (existingIdem) {
    return resolveIdempotencyReplay<Record<string, unknown>>(existingIdem, requestHash);
  }

  const targetRow = await env.DB.prepare(
    'SELECT id, receipt_code, apartment_id, status FROM payments WHERE id = ? LIMIT 1'
  )
    .bind(paymentId)
    .first<{ id: string; receipt_code: string; apartment_id: string; status: 'posted' | 'reversed' }>();

  if (!targetRow) {
    throw new ApiHttpError(404, 'PAYMENT_NOT_FOUND', 'Payment not found.');
  }
  if (targetRow.status !== 'posted') {
    throw new ApiHttpError(409, 'FINANCE_CONFLICT', 'Payment is already reversed.');
  }

  const snapshot = await readSingleApartmentSnapshot(env, targetRow.apartment_id);
  const remainingPayments = snapshot.postedPayments.filter((p) => p.id !== paymentId);
  if (remainingPayments.length === snapshot.postedPayments.length) {
    throw new ApiHttpError(409, 'FINANCE_CONFLICT', 'Payment is no longer posted.');
  }

  const nowIso = new Date().toISOString();
  const fifoPlan = computeFifoAllocationPlan(
    targetRow.apartment_id,
    snapshot.activeCharges,
    remainingPayments,
    snapshot.activeAllocations
  );

  const responsePayload = {
    paymentId,
    receiptCode: targetRow.receipt_code,
    apartmentId: targetRow.apartment_id,
    status: 'reversed' as const,
    reversedAt: nowIso,
    reason,
    apartmentVersion: snapshot.financeState.version + 1,
  };

  const stmts: D1PreparedStatement[] = [
    buildVersionGuardStatement(env, targetRow.apartment_id, snapshot.financeState.version, nowIso),
    env.DB.prepare(
      `UPDATE payments
       SET status = 'reversed', reversed_at = ?, reversed_by_person_id = ?, reversal_reason = ?, updated_at = ?
       WHERE id = ? AND status = 'posted'`
    ).bind(nowIso, actor.personId, reason, nowIso, paymentId),
  ];

  appendFifoAllocationStatements(env, fifoPlan, nowIso, stmts);

  stmts.push(
    prepareIdempotencyInsertStatement(env, {
      actorPersonId: actor.personId,
      operationType,
      idempotencyKey,
      requestHash,
      targetKind: 'payment',
      targetId: paymentId,
      responseStatus: 200,
      responseData: responsePayload,
      createdAt: nowIso,
    }),
    prepareAuditLogStatement(
      env,
      {
        actorPersonId: actor.personId,
        action: 'finance.payment.reversed',
        targetKind: 'payment',
        targetId: paymentId,
        requestId: ctx.requestId,
        createdAt: nowIso,
        metadata: {
          receiptCode: targetRow.receipt_code,
          apartmentId: targetRow.apartment_id,
          reason,
        },
      },
      {
        conditionSql: `EXISTS (
          SELECT 1 FROM apartment_finance_state
          WHERE apartment_id = ? AND version = ? AND updated_at = ?
        ) AND EXISTS (
          SELECT 1 FROM payments WHERE id = ? AND status = 'reversed' AND updated_at = ?
        )`,
        bindings: [
          targetRow.apartment_id,
          snapshot.financeState.version + 1,
          nowIso,
          paymentId,
          nowIso,
        ],
      }
    )
  );

  try {
    const results = await env.DB.batch(stmts);
    if (
      Number(results[0]?.meta?.changes ?? 0) !== 1 ||
      Number(results[1]?.meta?.changes ?? 0) !== 1
    ) {
      throw new ApiHttpError(409, 'FINANCE_CONFLICT', 'Concurrent modification on payment reversal.');
    }
  } catch (err) {
    if (isIdempotencyUniqueError(err)) {
      const concurrentRow = await findIdempotencyRecord(
        env,
        actor.personId,
        operationType,
        idempotencyKey
      );
      if (concurrentRow) {
        return resolveIdempotencyReplay<Record<string, unknown>>(concurrentRow, requestHash);
      }
    }
    if (err instanceof ApiHttpError) throw err;
    if (isFinanceConflictSqlError(err)) {
      throw new ApiHttpError(409, 'FINANCE_CONFLICT', 'Concurrent modification detected.');
    }
    throw err;
  }

  return { status: 200, data: responsePayload, replayed: false as const };
}

export interface CreateExpenseInput {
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
}

export async function createExpense(
  env: Env,
  actor: AuthenticatedActor,
  ctx: RequestContext,
  input: CreateExpenseInput
) {
  const idempotencyKey = assertValidIdempotencyKey(input.idempotencyKey);
  const categoryCode = typeof input.categoryCode === 'string' ? input.categoryCode.trim() : '';
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!categoryCode || title.length < 2 || title.length > 180) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'categoryCode and title (2-180 chars) are required.'
    );
  }
  const expenseDate = input.expenseDate
    ? assertValidIsoDate(input.expenseDate, 'expenseDate')
    : getIstanbulTodayIso();
  const periodKey = input.periodKey
    ? assertValidPeriodKey(input.periodKey, 'periodKey')
    : expenseDate.slice(0, 7);
  const method = assertValidMethod(input.method);
  const currency = assertValidCurrency(input.currency ?? 'TRY');
  const originalAmountMinor = parseMonetaryAmountToMinor(input.amount, 'amount');
  const exchangeRateMicros = parseExchangeRateToMicros(currency, input.exchangeRate);
  const fxRateDate =
    currency === 'TRY'
      ? expenseDate
      : input.fxRateDate
      ? assertValidIsoDate(input.fxRateDate, 'fxRateDate')
      : expenseDate;
  const amountTryKurus = convertMinorToTryKurus(originalAmountMinor, exchangeRateMicros);
  const comment =
    typeof input.comment === 'string' && input.comment.trim()
      ? input.comment.trim().slice(0, 400)
      : null;

  const operationType = 'finance.expense.create';
  const requestHash = await computeCanonicalRequestHash({
    actorPersonId: actor.personId,
    operationType,
    body: {
      categoryCode,
      expenseDate,
      periodKey,
      title,
      comment,
      method,
      currency,
      exchangeRateMicros,
      fxRateDate,
      originalAmountMinor,
    },
  });

  const existingIdem = await findIdempotencyRecord(
    env,
    actor.personId,
    operationType,
    idempotencyKey
  );
  if (existingIdem) {
    return resolveIdempotencyReplay<Record<string, unknown>>(existingIdem, requestHash);
  }

  const catRow = await env.DB.prepare(
    'SELECT code, is_active FROM expense_categories WHERE code = ? LIMIT 1'
  )
    .bind(categoryCode)
    .first<{ code: string; is_active: number }>();

  if (!catRow || catRow.is_active !== 1) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', `Unknown expense category: ${categoryCode}`);
  }

  const nowIso = new Date().toISOString();
  const expenseId = crypto.randomUUID();
  const expenseCode = generateOperationCode('EXP', '');

  const responsePayload = {
    expenseId,
    expenseCode,
    categoryCode,
    expenseDate,
    periodKey,
    title,
    method,
    originalCurrency: currency,
    originalAmountMinor,
    exchangeRateMicros,
    fxRateDate,
    amountTryKurus,
  };

  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO expenses (
           id, expense_code, category_code, expense_date, period_key, title, comment, method,
           original_currency, original_amount_minor, exchange_rate_micros, fx_rate_date, amount_try_kurus,
           status, reversed_at, reversed_by_person_id, reversal_reason,
           created_by_person_id, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'posted', NULL, NULL, NULL, ?, ?, ?)`
      ).bind(
        expenseId,
        expenseCode,
        categoryCode,
        expenseDate,
        periodKey,
        title,
        comment,
        method,
        currency,
        originalAmountMinor,
        exchangeRateMicros,
        fxRateDate,
        amountTryKurus,
        actor.personId,
        nowIso,
        nowIso
      ),
      prepareIdempotencyInsertStatement(env, {
        actorPersonId: actor.personId,
        operationType,
        idempotencyKey,
        requestHash,
        targetKind: 'expense',
        targetId: expenseId,
        responseStatus: 201,
        responseData: responsePayload,
        createdAt: nowIso,
      }),
      prepareAuditLogStatement(env, {
        actorPersonId: actor.personId,
        action: 'finance.expense.recorded',
        targetKind: 'expense',
        targetId: expenseId,
        requestId: ctx.requestId,
        createdAt: nowIso,
        metadata: {
          expenseCode,
          categoryCode,
          expenseDate,
          periodKey,
          originalCurrency: currency,
          originalAmountMinor,
          exchangeRateMicros,
          fxRateDate,
          amountTryKurus,
          method,
        },
      }),
    ]);
  } catch (err) {
    if (isIdempotencyUniqueError(err)) {
      const concurrentRow = await findIdempotencyRecord(
        env,
        actor.personId,
        operationType,
        idempotencyKey
      );
      if (concurrentRow) {
        return resolveIdempotencyReplay<Record<string, unknown>>(concurrentRow, requestHash);
      }
    }
    throw err;
  }

  return { status: 201, data: responsePayload, replayed: false as const };
}

export async function reverseExpense(
  env: Env,
  actor: AuthenticatedActor,
  ctx: RequestContext,
  expenseId: string,
  input: { idempotencyKey: string; reason: string }
) {
  const idempotencyKey = assertValidIdempotencyKey(input.idempotencyKey);
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (reason.length < 3 || reason.length > 400) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'Reversal reason must be between 3 and 400 characters.'
    );
  }

  const operationType = 'finance.expense.reverse';
  const requestHash = await computeCanonicalRequestHash({
    actorPersonId: actor.personId,
    operationType,
    pathParams: { expenseId },
    resourceId: expenseId,
    body: { reason },
  });

  const existingIdem = await findIdempotencyRecord(
    env,
    actor.personId,
    operationType,
    idempotencyKey
  );
  if (existingIdem) {
    return resolveIdempotencyReplay<Record<string, unknown>>(existingIdem, requestHash);
  }

  const row = await env.DB.prepare(
    'SELECT id, expense_code, status FROM expenses WHERE id = ? LIMIT 1'
  )
    .bind(expenseId)
    .first<{ id: string; expense_code: string; status: 'posted' | 'reversed' }>();

  if (!row) {
    throw new ApiHttpError(404, 'EXPENSE_NOT_FOUND', 'Expense not found.');
  }
  if (row.status !== 'posted') {
    throw new ApiHttpError(409, 'FINANCE_CONFLICT', 'Expense is already reversed.');
  }

  const nowIso = new Date().toISOString();
  const responsePayload = {
    expenseId,
    expenseCode: row.expense_code,
    status: 'reversed' as const,
    reversedAt: nowIso,
    reason,
  };

  try {
    const results = await env.DB.batch([
      env.DB.prepare(
        `UPDATE expenses
         SET status = 'reversed', reversed_at = ?, reversed_by_person_id = ?, reversal_reason = ?, updated_at = ?
         WHERE id = ? AND status = 'posted'`
      ).bind(nowIso, actor.personId, reason, nowIso, expenseId),
      prepareIdempotencyInsertStatement(env, {
        actorPersonId: actor.personId,
        operationType,
        idempotencyKey,
        requestHash,
        targetKind: 'expense',
        targetId: expenseId,
        responseStatus: 200,
        responseData: responsePayload,
        createdAt: nowIso,
      }),
      prepareAuditLogStatement(
        env,
        {
          actorPersonId: actor.personId,
          action: 'finance.expense.reversed',
          targetKind: 'expense',
          targetId: expenseId,
          requestId: ctx.requestId,
          createdAt: nowIso,
          metadata: {
            expenseCode: row.expense_code,
            reason,
          },
        },
        {
          conditionSql: `EXISTS (
            SELECT 1 FROM expenses WHERE id = ? AND status = 'reversed' AND updated_at = ?
          )`,
          bindings: [expenseId, nowIso],
        }
      ),
    ]);
    if (Number(results[0]?.meta?.changes ?? 0) !== 1) {
      throw new ApiHttpError(409, 'FINANCE_CONFLICT', 'Expense was concurrently reversed.');
    }
  } catch (err) {
    if (isIdempotencyUniqueError(err)) {
      const concurrentRow = await findIdempotencyRecord(
        env,
        actor.personId,
        operationType,
        idempotencyKey
      );
      if (concurrentRow) {
        return resolveIdempotencyReplay<Record<string, unknown>>(concurrentRow, requestHash);
      }
    }
    if (err instanceof ApiHttpError) throw err;
    if (isFinanceConflictSqlError(err)) {
      throw new ApiHttpError(409, 'FINANCE_CONFLICT', 'Concurrent modification detected.');
    }
    throw err;
  }

  return { status: 200, data: responsePayload, replayed: false as const };
}

export async function recordDebtReminderAudit(
  env: Env,
  actor: AuthenticatedActor,
  ctx: RequestContext,
  apartmentId: string,
  input: { idempotencyKey: string; note?: string }
) {
  const idempotencyKey = assertValidIdempotencyKey(input.idempotencyKey);
  const note =
    typeof input.note === 'string' && input.note.trim() ? input.note.trim().slice(0, 240) : null;

  const operationType = 'finance.debt_reminder.record';
  const requestHash = await computeCanonicalRequestHash({
    actorPersonId: actor.personId,
    operationType,
    pathParams: { apartmentId },
    resourceId: apartmentId,
    body: { note },
  });

  const existingIdem = await findIdempotencyRecord(
    env,
    actor.personId,
    operationType,
    idempotencyKey
  );
  if (existingIdem) {
    return resolveIdempotencyReplay<Record<string, unknown>>(existingIdem, requestHash);
  }

  const snapshot = await readSingleApartmentSnapshot(env, apartmentId);
  const totalChargesKurus = snapshot.activeCharges.reduce((s, c) => s + c.amount_try_kurus, 0);
  const totalPaymentsKurus = snapshot.postedPayments.reduce((s, p) => s + p.amount_try_kurus, 0);
  const balanceKurus = totalChargesKurus - totalPaymentsKurus;

  if (balanceKurus <= 0) {
    throw new ApiHttpError(
      409,
      'NO_OUTSTANDING_DEBT',
      `Apartment ${apartmentId} has no outstanding debt.`
    );
  }

  const nowIso = new Date().toISOString();
  const responsePayload = {
    apartmentId,
    balanceTryKurus: balanceKurus,
    recordedAt: nowIso,
    auditOnly: true,
    residentNotificationDelivered: false,
  };

  try {
    await env.DB.batch([
      buildVersionGuardStatement(env, apartmentId, snapshot.financeState.version, nowIso),
      prepareIdempotencyInsertStatement(env, {
        actorPersonId: actor.personId,
        operationType,
        idempotencyKey,
        requestHash,
        targetKind: 'apartment',
        targetId: apartmentId,
        responseStatus: 201,
        responseData: responsePayload,
        createdAt: nowIso,
      }),
      prepareAuditLogStatement(
        env,
        {
          actorPersonId: actor.personId,
          action: 'finance.debt_reminder.recorded',
          targetKind: 'apartment',
          targetId: apartmentId,
          requestId: ctx.requestId,
          createdAt: nowIso,
          metadata: {
            apartmentId,
            balanceTryKurus: balanceKurus,
            auditOnly: true,
            residentNotificationDelivered: false,
            note,
          },
        },
        {
          conditionSql: `EXISTS (
            SELECT 1 FROM apartment_finance_state
            WHERE apartment_id = ? AND version = ? AND updated_at = ?
          )`,
          bindings: [apartmentId, snapshot.financeState.version + 1, nowIso],
        }
      ),
    ]);
  } catch (err) {
    if (isIdempotencyUniqueError(err)) {
      const concurrentRow = await findIdempotencyRecord(
        env,
        actor.personId,
        operationType,
        idempotencyKey
      );
      if (concurrentRow) {
        return resolveIdempotencyReplay<Record<string, unknown>>(concurrentRow, requestHash);
      }
    }
    if (err instanceof ApiHttpError) throw err;
    if (isFinanceConflictSqlError(err)) {
      throw new ApiHttpError(409, 'FINANCE_CONFLICT', 'Concurrent apartment modification detected.');
    }
    throw err;
  }

  return { status: 201, data: responsePayload, replayed: false as const };
}

// ============================================================================
// READ QUERIES (Derived strictly from canonical ledger & payment_allocations)
// ============================================================================

async function loadSystemFinanceSettings(env: Env) {
  const res = await env.DB.prepare(
    `SELECT key, value FROM system_metadata
     WHERE key IN ('complex_name', 'default_aidat', 'bank_recipient', 'bank_name', 'bank_iban')`
  ).all<{ key: string; value: string }>();
  const map = new Map<string, string>();
  for (const row of res.results ?? []) {
    map.set(row.key, row.value);
  }
  const defaultAidatNum = Number(map.get('default_aidat') ?? '2400');
  const defaultAidatKurus =
    Number.isFinite(defaultAidatNum) && defaultAidatNum > 0 ? Math.round(defaultAidatNum * 100) : 240000;
  return {
    complexName: map.get('complex_name') ?? 'Alanya Beach Resort 1 (ABR1)',
    defaultAidatTry: Math.round(defaultAidatKurus / 100),
    defaultAidatKurus,
    bankRecipient: map.get('bank_recipient') ?? 'ABR1 Site Yönetimi',
    bankName: map.get('bank_name') ?? 'Ziraat Bankası · Alanya Mahmutlar Şubesi',
    bankIban: map.get('bank_iban') ?? '',
  };
}

export async function getPaymentInstructions(env: Env, apartmentId: string) {
  const [aptRow, settings] = await Promise.all([
    env.DB.prepare('SELECT id, block, unit_number, floor, layout, occupancy_status FROM apartments WHERE id = ? LIMIT 1')
      .bind(apartmentId)
      .first<{ id: string; block: 'A' | 'B'; unit_number: number; floor: number | null; layout: string | null; occupancy_status?: string }>(),
    loadSystemFinanceSettings(env),
  ]);
  if (!aptRow) {
    throw new ApiHttpError(404, 'APARTMENT_NOT_FOUND', `Apartment ${apartmentId} not found.`);
  }
  const formattedCode = `${aptRow.block}-${String(aptRow.unit_number).padStart(2, '0')}`;
  return {
    apartmentId: aptRow.id,
    block: aptRow.block,
    unitNumber: Number(aptRow.unit_number),
    complexName: settings.complexName,
    bankRecipient: settings.bankRecipient,
    bankName: settings.bankName,
    bankIban: settings.bankIban,
    defaultAidatTry: settings.defaultAidatTry,
    defaultAidatKurus: settings.defaultAidatKurus,
    reference: `Aidat ABR1 ${formattedCode}`,
  };
}

function buildRecentMonthKeys(count = 6): string[] {
  const current = getIstanbulPeriodKey();
  const [yStr, mStr] = current.split('-');
  const y = Number(yStr);
  const m = Number(mStr) - 1;
  const keys: string[] = [];
  for (let offset = -(count - 1); offset <= 0; offset += 1) {
    const dt = new Date(Date.UTC(y, m + offset, 15));
    keys.push(`${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return keys;
}

function buildPeriodSqlFilter(periodFilter?: string): { condition: string; bindings: string[] } {
  const trimmed = (periodFilter || '').trim();
  if (!trimmed || trimmed === 'all') {
    return { condition: '1 = 1', bindings: [] };
  }
  if (PERIOD_KEY_RE.test(trimmed)) {
    return { condition: 'period_key = ?', bindings: [trimmed] };
  }
  if (/^\d{4}-Q[1-4]$/.test(trimmed)) {
    const yr = trimmed.slice(0, 4);
    const q = Number(trimmed.slice(6));
    const startMonth = String((q - 1) * 3 + 1).padStart(2, '0');
    const endMonth = String(q * 3).padStart(2, '0');
    return {
      condition: 'period_key >= ? AND period_key <= ?',
      bindings: [`${yr}-${startMonth}`, `${yr}-${endMonth}`],
    };
  }
  if (/^\d{4}$/.test(trimmed)) {
    return { condition: 'substr(period_key, 1, 4) = ?', bindings: [trimmed] };
  }
  return { condition: '1 = 1', bindings: [] };
}

export async function getFinanceApartments(env: Env, periodFilter?: string) {
  const currentYear = getIstanbulPeriodKey().slice(0, 4);
  const periodScope = buildPeriodSqlFilter(periodFilter);

  const periodChargeStmt = env.DB.prepare(
    `SELECT apartment_id, COALESCE(SUM(amount_try_kurus), 0) AS period_kurus
     FROM charges
     WHERE status = 'active' AND ${periodScope.condition}
     GROUP BY apartment_id`
  );
  const periodPayStmt = env.DB.prepare(
    `SELECT apartment_id, COALESCE(SUM(amount_try_kurus), 0) AS period_kurus
     FROM payments
     WHERE status = 'posted' AND ${periodScope.condition}
     GROUP BY apartment_id`
  );

  const [
    settings,
    aptRes,
    peopleRes,
    chargeRes,
    paymentRes,
    allocRes,
    openChargesRes,
    reminderRes,
    periodChargeRes,
    periodPayRes,
  ] = await env.DB.batch([
    env.DB.prepare(
      `SELECT key, value FROM system_metadata WHERE key = 'default_aidat' LIMIT 1`
    ),
    env.DB.prepare(
      'SELECT id, block, unit_number, floor, layout, occupancy_status FROM apartments ORDER BY block ASC, unit_number ASC'
    ),
    env.DB.prepare(
      `SELECT pa.apartment_id, pa.relationship_type, pa.is_primary_contact, p.legal_original_name
       FROM person_apartments pa
       INNER JOIN people p ON p.id = pa.person_id
       WHERE pa.is_active = 1
       ORDER BY pa.is_primary_contact DESC, p.legal_original_name ASC`
    ),
    env.DB.prepare(
      `SELECT apartment_id,
              SUM(amount_try_kurus) AS total_kurus,
              SUM(CASE WHEN substr(period_key, 1, 4) = ? THEN amount_try_kurus ELSE 0 END) AS year_kurus
       FROM charges
       WHERE status = 'active'
       GROUP BY apartment_id`
    ).bind(currentYear),
    env.DB.prepare(
      `SELECT apartment_id,
              SUM(amount_try_kurus) AS total_kurus,
              SUM(CASE WHEN substr(period_key, 1, 4) = ? THEN amount_try_kurus ELSE 0 END) AS year_kurus,
              MAX(payment_date) AS last_payment_date
       FROM payments
       WHERE status = 'posted'
       GROUP BY apartment_id`
    ).bind(currentYear),
    env.DB.prepare(
      `SELECT apartment_id, SUM(amount_try_kurus) AS allocated_kurus
       FROM payment_allocations
       WHERE status = 'active'
       GROUP BY apartment_id`
    ),
    env.DB.prepare(
      `SELECT c.id, c.apartment_id, c.period_key, c.due_date, c.amount_try_kurus,
              COALESCE(SUM(CASE WHEN pa.status = 'active' THEN pa.amount_try_kurus ELSE 0 END), 0) AS allocated_kurus
       FROM charges c
       LEFT JOIN payment_allocations pa ON pa.charge_id = c.id AND pa.status = 'active'
       WHERE c.status = 'active'
       GROUP BY c.id
       HAVING allocated_kurus < c.amount_try_kurus`
    ),
    env.DB.prepare(
      `SELECT target_id AS apartment_id, MAX(created_at) AS last_reminder_at
       FROM audit_log
       WHERE action = 'finance.debt_reminder.recorded' AND target_kind = 'apartment'
       GROUP BY target_id`
    ),
    periodScope.bindings.length > 0 ? periodChargeStmt.bind(...periodScope.bindings) : periodChargeStmt,
    periodScope.bindings.length > 0 ? periodPayStmt.bind(...periodScope.bindings) : periodPayStmt,
  ]);

  const defaultAidatRow = (settings.results?.[0] as { value?: string } | undefined)?.value;
  const aidatTry = Number(defaultAidatRow ?? '2400');
  const defaultAidatKurus =
    Number.isFinite(aidatTry) && aidatTry > 0 ? Math.round(aidatTry * 100) : 240000;

  const ownersByApt = new Map<string, string[]>();
  const occupantsByApt = new Map<string, string[]>();
  const activePeopleSet = new Set<string>();
  for (const row of (peopleRes.results ?? []) as Array<{
    apartment_id: string;
    relationship_type: string;
    legal_original_name: string;
  }>) {
    activePeopleSet.add(row.apartment_id);
    if (row.relationship_type === 'owner' || row.relationship_type === 'co_owner') {
      const arr = ownersByApt.get(row.apartment_id) ?? [];
      arr.push(row.legal_original_name);
      ownersByApt.set(row.apartment_id, arr);
    } else if (row.relationship_type === 'tenant' || row.relationship_type === 'family_member') {
      const arr = occupantsByApt.get(row.apartment_id) ?? [];
      arr.push(row.legal_original_name);
      occupantsByApt.set(row.apartment_id, arr);
    }
  }

  const chargesMap = new Map<string, { total: number; year: number }>();
  for (const r of (chargeRes.results ?? []) as Array<{
    apartment_id: string;
    total_kurus: number;
    year_kurus: number;
  }>) {
    chargesMap.set(r.apartment_id, {
      total: Number(r.total_kurus ?? 0),
      year: Number(r.year_kurus ?? 0),
    });
  }

  const paymentsMap = new Map<
    string,
    { total: number; year: number; lastDate: string | null }
  >();
  for (const r of (paymentRes.results ?? []) as Array<{
    apartment_id: string;
    total_kurus: number;
    year_kurus: number;
    last_payment_date: string | null;
  }>) {
    paymentsMap.set(r.apartment_id, {
      total: Number(r.total_kurus ?? 0),
      year: Number(r.year_kurus ?? 0),
      lastDate: r.last_payment_date ?? null,
    });
  }

  const periodChargesMap = new Map<string, number>();
  for (const r of (periodChargeRes.results ?? []) as Array<{
    apartment_id: string;
    period_kurus: number;
  }>) {
    periodChargesMap.set(r.apartment_id, Number(r.period_kurus ?? 0));
  }

  const periodPaysMap = new Map<string, number>();
  for (const r of (periodPayRes.results ?? []) as Array<{
    apartment_id: string;
    period_kurus: number;
  }>) {
    periodPaysMap.set(r.apartment_id, Number(r.period_kurus ?? 0));
  }

  const allocMap = new Map<string, number>();
  for (const r of (allocRes.results ?? []) as Array<{
    apartment_id: string;
    allocated_kurus: number;
  }>) {
    allocMap.set(r.apartment_id, Number(r.allocated_kurus ?? 0));
  }

  const openPeriodsByApt = new Map<string, Set<string>>();
  for (const r of (openChargesRes.results ?? []) as Array<{
    apartment_id: string;
    period_key: string;
  }>) {
    const set = openPeriodsByApt.get(r.apartment_id) ?? new Set<string>();
    set.add(r.period_key);
    openPeriodsByApt.set(r.apartment_id, set);
  }

  const lastReminderByApt = new Map<string, string>();
  for (const r of (reminderRes.results ?? []) as Array<{
    apartment_id: string;
    last_reminder_at: string;
  }>) {
    lastReminderByApt.set(r.apartment_id, r.last_reminder_at);
  }

  const apartments = (
    (aptRes.results ?? []) as Array<{
      id: string;
      block: 'A' | 'B';
      unit_number: number;
      floor: number | null;
      layout: string | null;
      occupancy_status?: string;
    }>
  ).map((apt) => {
    const c = chargesMap.get(apt.id) ?? { total: 0, year: 0 };
    const p = paymentsMap.get(apt.id) ?? { total: 0, year: 0, lastDate: null };
    const allocated = allocMap.get(apt.id) ?? 0;
    const outstandingKurus = Math.max(0, c.total - allocated);
    const advanceKurus = Math.max(0, p.total - allocated);
    const balanceKurus = c.total - p.total; // > 0 debt, < 0 credit/advance
    const overdueMonths = outstandingKurus > 0 ? openPeriodsByApt.get(apt.id)?.size ?? 1 : 0;
    const chargedPeriodKurus = periodChargesMap.get(apt.id) ?? 0;
    const paidPeriodKurus = periodPaysMap.get(apt.id) ?? 0;
    const hasActiveLink = activePeopleSet.has(apt.id);
    const occ = apt.occupancy_status ?? 'unknown';
    const isOccupied =
      occ === 'owner_occupied' ||
      occ === 'rented' ||
      (occ === 'unknown' && hasActiveLink);

    return {
      apartmentId: apt.id,
      block: apt.block,
      unitNumber: apt.unit_number,
      floor: apt.floor,
      layout: apt.layout,
      occupancyStatus: occ,
      isOccupied,
      ownerName: (ownersByApt.get(apt.id) ?? []).join(', ') || null,
      occupantName: (occupantsByApt.get(apt.id) ?? []).join(', ') || null,
      defaultAidatKurus,
      chargedTotalKurus: c.total,
      chargedYearKurus: c.year,
      chargedPeriodKurus,
      paidTotalKurus: p.total,
      paidYearKurus: p.year,
      paidPeriodKurus,
      periodBalanceKurus: chargedPeriodKurus - paidPeriodKurus,
      allocatedKurus: allocated,
      outstandingKurus,
      advanceKurus,
      balanceKurus,
      overdueMonths,
      lastPaymentDate: p.lastDate,
      lastReminderAt: lastReminderByApt.get(apt.id) ?? null,
    };
  });

  return {
    defaultAidatKurus,
    year: currentYear,
    apartments,
  };
}

export async function getFinanceSummary(env: Env, periodFilter?: string) {
  const { apartments, defaultAidatKurus, year } = await getFinanceApartments(env, periodFilter);
  const currentPeriod = getIstanbulPeriodKey();
  const normalizedFilter = (periodFilter || currentPeriod).trim();

  const periodScope = buildPeriodSqlFilter(normalizedFilter);
  const periodSqlCondition = periodScope.condition;
  const periodBindings = periodScope.bindings;

  const chargedStmt = env.DB.prepare(
    `SELECT COALESCE(SUM(amount_try_kurus), 0) AS total_kurus
     FROM charges WHERE status = 'active' AND ${periodSqlCondition}`
  );
  const paidStmt = env.DB.prepare(
    `SELECT COALESCE(SUM(amount_try_kurus), 0) AS total_kurus
     FROM payments WHERE status = 'posted' AND ${periodSqlCondition}`
  );
  const expStmt = env.DB.prepare(
    `SELECT COALESCE(SUM(amount_try_kurus), 0) AS total_kurus
     FROM expenses WHERE status = 'posted' AND ${periodSqlCondition}`
  );

  const [
    periodChargedRow,
    periodPaidRow,
    periodExpenseRow,
    totalExpenseRow,
    chartPaymentsRes,
    chartExpensesRes,
    categoriesRes,
  ] = await env.DB.batch([
    periodBindings.length > 0 ? chargedStmt.bind(...periodBindings) : chargedStmt,
    periodBindings.length > 0 ? paidStmt.bind(...periodBindings) : paidStmt,
    periodBindings.length > 0 ? expStmt.bind(...periodBindings) : expStmt,
    env.DB.prepare(
      `SELECT COALESCE(SUM(amount_try_kurus), 0) AS total_kurus
       FROM expenses WHERE status = 'posted'`
    ),
    env.DB.prepare(
      `SELECT period_key, COALESCE(SUM(amount_try_kurus), 0) AS total_kurus
       FROM payments WHERE status = 'posted'
       GROUP BY period_key`
    ),
    env.DB.prepare(
      `SELECT period_key, COALESCE(SUM(amount_try_kurus), 0) AS total_kurus
       FROM expenses WHERE status = 'posted'
       GROUP BY period_key`
    ),
    env.DB.prepare(
      'SELECT code, sort_order FROM expense_categories WHERE is_active = 1 ORDER BY sort_order ASC'
    ),
  ]);

  const totalReceivableKurus = apartments.reduce(
    (sum, a) => sum + (a.balanceKurus > 0 ? a.balanceKurus : 0),
    0
  );
  const blockADebtKurus = apartments
    .filter((a) => a.block === 'A' && a.balanceKurus > 0)
    .reduce((sum, a) => sum + a.balanceKurus, 0);
  const blockBDebtKurus = apartments
    .filter((a) => a.block === 'B' && a.balanceKurus > 0)
    .reduce((sum, a) => sum + a.balanceKurus, 0);
  const totalCollectedYearKurus = apartments.reduce((sum, a) => sum + a.paidYearKurus, 0);
  const totalChargedYearKurus = apartments.reduce((sum, a) => sum + a.chargedYearKurus, 0);
  const debtors = apartments
    .filter((a) => a.balanceKurus > 0)
    .sort((a, b) => b.balanceKurus - a.balanceKurus);

  const payByPeriod = new Map<string, number>();
  for (const r of (chartPaymentsRes.results ?? []) as Array<{
    period_key: string;
    total_kurus: number;
  }>) {
    payByPeriod.set(r.period_key, Number(r.total_kurus ?? 0));
  }
  const expByPeriod = new Map<string, number>();
  for (const r of (chartExpensesRes.results ?? []) as Array<{
    period_key: string;
    total_kurus: number;
  }>) {
    expByPeriod.set(r.period_key, Number(r.total_kurus ?? 0));
  }

  const monthlyChart = buildRecentMonthKeys(6).map((key) => ({
    periodKey: key,
    incomeKurus: payByPeriod.get(key) ?? 0,
    expenseKurus: expByPeriod.get(key) ?? 0,
  }));

  const blockACount = apartments.filter((a) => a.block === 'A').length;
  const blockBCount = apartments.filter((a) => a.block === 'B').length;
  const occupiedApartmentsCount = apartments.filter((a) => a.isOccupied).length;

  return {
    year,
    currentPeriod,
    periodFilter: normalizedFilter,
    defaultAidatKurus,
    kpis: {
      totalApartments: apartments.length,
      occupiedApartmentsCount,
      blockACount,
      blockBCount,
      chargedPeriodKurus: Number(
        (periodChargedRow.results?.[0] as { total_kurus?: number } | undefined)?.total_kurus ?? 0
      ),
      collectedPeriodKurus: Number(
        (periodPaidRow.results?.[0] as { total_kurus?: number } | undefined)?.total_kurus ?? 0
      ),
      expensesPeriodKurus: Number(
        (periodExpenseRow.results?.[0] as { total_kurus?: number } | undefined)?.total_kurus ?? 0
      ),
      collectedYearKurus: totalCollectedYearKurus,
      chargedYearKurus: totalChargedYearKurus,
      totalExpensesKurus: Number(
        (totalExpenseRow.results?.[0] as { total_kurus?: number } | undefined)?.total_kurus ?? 0
      ),
      totalReceivableKurus,
      blockADebtKurus,
      blockBDebtKurus,
      debtorsCount: debtors.length,
    },
    monthlyChart,
    debtors,
    expenseCategories: (
      (categoriesRes.results ?? []) as Array<{ code: string; sort_order: number }>
    ).map((c) => c.code),
  };
}

export async function getApartmentFinanceDetail(env: Env, apartmentId: string) {
  const currentYear = getIstanbulPeriodKey().slice(0, 4);

  const [aptRow, stateRow, settings, chargesRes, paymentsRes, allocRes] = await Promise.all([
    env.DB.prepare('SELECT id, block, unit_number, floor, layout, occupancy_status FROM apartments WHERE id = ? LIMIT 1')
      .bind(apartmentId)
      .first<{ id: string; block: 'A' | 'B'; unit_number: number; floor: number | null; layout: string | null; occupancy_status?: string }>(),
    env.DB.prepare('SELECT version, updated_at FROM apartment_finance_state WHERE apartment_id = ? LIMIT 1')
      .bind(apartmentId)
      .first<{ version: number; updated_at: string }>(),
    loadSystemFinanceSettings(env),
    env.DB.prepare(
      `SELECT c.id, c.charge_code, c.apartment_id, c.charge_kind, c.period_key, c.due_date, c.title, c.comment,
              c.original_currency, c.original_amount_minor, c.exchange_rate_micros, c.fx_rate_date, c.amount_try_kurus,
              c.status, c.voided_at, c.void_reason, c.created_at,
              p.legal_original_name AS created_by_name
       FROM charges c
       LEFT JOIN people p ON p.id = c.created_by_person_id
       WHERE c.apartment_id = ?
       ORDER BY c.due_date DESC, c.created_at DESC`
    )
      .bind(apartmentId)
      .all<Record<string, unknown>>(),
    env.DB.prepare(
      `SELECT pay.id, pay.receipt_code, pay.apartment_id, pay.payment_date, pay.period_key, pay.method, pay.comment,
              pay.original_currency, pay.original_amount_minor, pay.exchange_rate_micros, pay.fx_rate_date, pay.amount_try_kurus,
              pay.status, pay.reversed_at, pay.reversal_reason, pay.created_at,
              p.legal_original_name AS created_by_name
       FROM payments pay
       LEFT JOIN people p ON p.id = pay.created_by_person_id
       WHERE pay.apartment_id = ?
       ORDER BY pay.payment_date DESC, pay.created_at DESC`
    )
      .bind(apartmentId)
      .all<Record<string, unknown>>(),
    env.DB.prepare(
      `SELECT payment_id, charge_id, amount_try_kurus
       FROM payment_allocations
       WHERE apartment_id = ? AND status = 'active'`
    )
      .bind(apartmentId)
      .all<{ payment_id: string; charge_id: string; amount_try_kurus: number }>(),
  ]);

  if (!aptRow) {
    throw new ApiHttpError(404, 'APARTMENT_NOT_FOUND', `Apartment ${apartmentId} not found.`);
  }

  const allocatedByCharge = new Map<string, number>();
  const allocatedByPayment = new Map<string, number>();
  for (const a of allocRes.results ?? []) {
    allocatedByCharge.set(
      a.charge_id,
      (allocatedByCharge.get(a.charge_id) ?? 0) + Number(a.amount_try_kurus)
    );
    allocatedByPayment.set(
      a.payment_id,
      (allocatedByPayment.get(a.payment_id) ?? 0) + Number(a.amount_try_kurus)
    );
  }

  let chargedTotalKurus = 0;
  let chargedYearKurus = 0;
  let totalAllocatedKurus = 0;
  const openPeriods = new Set<string>();

  const charges = (chargesRes.results ?? []).map((row) => {
    const id = String(row.id);
    const amountTryKurus = Number(row.amount_try_kurus);
    const status = String(row.status) as 'active' | 'voided';
    const allocatedTryKurus = status === 'active' ? allocatedByCharge.get(id) ?? 0 : 0;
    const remainingTryKurus = status === 'active' ? Math.max(0, amountTryKurus - allocatedTryKurus) : 0;
    const derivedState =
      status === 'voided'
        ? 'voided'
        : remainingTryKurus === 0
        ? 'paid'
        : allocatedTryKurus > 0
        ? 'partial'
        : 'unpaid';

    if (status === 'active') {
      chargedTotalKurus += amountTryKurus;
      totalAllocatedKurus += allocatedTryKurus;
      if (String(row.period_key).startsWith(currentYear)) {
        chargedYearKurus += amountTryKurus;
      }
      if (remainingTryKurus > 0) {
        openPeriods.add(String(row.period_key));
      }
    }

    const dueDate = String(row.due_date);
    return {
      id,
      code: String(row.charge_code),
      apartmentId: String(row.apartment_id),
      chargeKind: String(row.charge_kind) as FinanceChargeKind,
      periodKey: String(row.period_key),
      date: dueDate,
      dueDate,
      title: String(row.title),
      comment: (row.comment as string | null) ?? null,
      originalCurrency: String(row.original_currency) as FinanceCurrency,
      originalAmountMinor: Number(row.original_amount_minor),
      exchangeRateMicros: Number(row.exchange_rate_micros),
      fxRateDate: (row.fx_rate_date as string | null) ?? dueDate,
      amountTryKurus,
      allocatedTryKurus,
      remainingTryKurus,
      status,
      derivedState,
      voidedAt: (row.voided_at as string | null) ?? null,
      voidReason: (row.void_reason as string | null) ?? null,
      createdByName: (row.created_by_name as string | null) ?? null,
      createdAt: String(row.created_at),
    };
  });

  let paidTotalKurus = 0;
  let paidYearKurus = 0;
  let lastPaymentDate: string | null = null;

  const payments = (paymentsRes.results ?? []).map((row) => {
    const id = String(row.id);
    const amountTryKurus = Number(row.amount_try_kurus);
    const status = String(row.status) as 'posted' | 'reversed';
    const allocatedTryKurus = status === 'posted' ? allocatedByPayment.get(id) ?? 0 : 0;
    const unallocatedTryKurus =
      status === 'posted' ? Math.max(0, amountTryKurus - allocatedTryKurus) : 0;

    if (status === 'posted') {
      paidTotalKurus += amountTryKurus;
      if (String(row.period_key).startsWith(currentYear)) {
        paidYearKurus += amountTryKurus;
      }
      const pDate = String(row.payment_date);
      if (!lastPaymentDate || pDate > lastPaymentDate) {
        lastPaymentDate = pDate;
      }
    }

    const paymentDate = String(row.payment_date);
    return {
      id,
      code: String(row.receipt_code),
      apartmentId: String(row.apartment_id),
      date: paymentDate,
      paymentDate,
      periodKey: String(row.period_key),
      method: String(row.method) as FinancePaymentMethod,
      comment: (row.comment as string | null) ?? null,
      originalCurrency: String(row.original_currency) as FinanceCurrency,
      originalAmountMinor: Number(row.original_amount_minor),
      exchangeRateMicros: Number(row.exchange_rate_micros),
      fxRateDate: (row.fx_rate_date as string | null) ?? paymentDate,
      amountTryKurus,
      allocatedTryKurus,
      unallocatedTryKurus,
      status,
      reversedAt: (row.reversed_at as string | null) ?? null,
      reversalReason: (row.reversal_reason as string | null) ?? null,
      createdByName: (row.created_by_name as string | null) ?? null,
      createdAt: String(row.created_at),
    };
  });

  const combinedChronological = [
    ...charges.map((c) => ({
      id: c.id,
      code: c.code,
      kind: c.chargeKind === 'monthly_aidat' ? ('charge' as const) : ('additional' as const),
      entryType: 'charge' as const,
      date: c.dueDate,
      periodKey: c.periodKey,
      title: c.title,
      method: c.chargeKind,
      originalCurrency: c.originalCurrency,
      originalAmountMinor: c.originalAmountMinor,
      exchangeRateMicros: c.exchangeRateMicros,
      fxRateDate: c.fxRateDate,
      amountTryKurus: c.amountTryKurus,
      allocatedTryKurus: c.allocatedTryKurus,
      remainingTryKurus: c.remainingTryKurus,
      status: c.status,
      derivedState: c.derivedState,
      createdByName: c.createdByName,
      createdAt: c.createdAt,
    })),
    ...payments.map((p) => ({
      id: p.id,
      code: p.code,
      kind: 'payment' as const,
      entryType: 'payment' as const,
      date: p.paymentDate,
      periodKey: p.periodKey,
      title: p.code,
      method: p.method,
      originalCurrency: p.originalCurrency,
      originalAmountMinor: p.originalAmountMinor,
      exchangeRateMicros: p.exchangeRateMicros,
      fxRateDate: p.fxRateDate,
      amountTryKurus: p.amountTryKurus,
      allocatedTryKurus: p.allocatedTryKurus,
      unallocatedTryKurus: p.unallocatedTryKurus,
      status: p.status,
      derivedState: p.status,
      createdByName: p.createdByName,
      createdAt: p.createdAt,
    })),
  ].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return a.createdAt.localeCompare(b.createdAt);
  });

  let running = 0;
  const ledgerWithRunning = combinedChronological
    .map((item) => {
      if (item.entryType === 'payment' && item.status === 'posted') {
        running -= item.amountTryKurus;
      } else if (item.entryType === 'charge' && item.status === 'active') {
        running += item.amountTryKurus;
      }
      return { ...item, runningBalanceKurus: running };
    })
    .reverse();

  const advanceKurus = Math.max(0, paidTotalKurus - totalAllocatedKurus);
  const outstandingKurus = Math.max(0, chargedTotalKurus - totalAllocatedKurus);
  const balanceKurus = chargedTotalKurus - paidTotalKurus;

  return {
    apartment: {
      apartmentId: aptRow.id,
      block: aptRow.block,
      unitNumber: aptRow.unit_number,
      floor: aptRow.floor,
      layout: aptRow.layout,
      occupancyStatus: aptRow.occupancy_status ?? 'unknown',
      version: stateRow?.version ?? 0,
      defaultAidatKurus: settings.defaultAidatKurus,
      chargedTotalKurus,
      chargedYearKurus,
      paidTotalKurus,
      paidYearKurus,
      allocatedKurus: totalAllocatedKurus,
      outstandingKurus,
      advanceKurus,
      balanceKurus,
      overdueMonths: outstandingKurus > 0 ? openPeriods.size : 0,
      lastPaymentDate,
    },
    charges,
    payments,
    ledger: ledgerWithRunning,
  };
}

export async function getFinanceLedger(
  env: Env,
  filters: {
    kind?: string;
    block?: string;
    periodKey?: string;
    apartmentId?: string;
    q?: string;
    includeReversed?: boolean;
  }
) {
  const includeReversed = filters.includeReversed !== false;
  const [chargesRes, paymentsRes, expensesRes, allocsRes, catsRes] = await env.DB.batch([
    env.DB.prepare(
      `SELECT c.id, c.charge_code, c.apartment_id, a.block, a.unit_number, c.charge_kind, c.period_key, c.due_date, c.title, c.comment,
              c.original_currency, c.original_amount_minor, c.exchange_rate_micros, c.fx_rate_date, c.amount_try_kurus,
              c.status, c.void_reason, c.created_at, p.legal_original_name AS created_by_name
       FROM charges c
       INNER JOIN apartments a ON a.id = c.apartment_id
       LEFT JOIN people p ON p.id = c.created_by_person_id
       ORDER BY c.due_date DESC, c.created_at DESC
       LIMIT 500`
    ),
    env.DB.prepare(
      `SELECT pay.id, pay.receipt_code, pay.apartment_id, a.block, a.unit_number, pay.payment_date, pay.period_key, pay.method, pay.comment,
              pay.original_currency, pay.original_amount_minor, pay.exchange_rate_micros, pay.fx_rate_date, pay.amount_try_kurus,
              pay.status, pay.reversal_reason, pay.created_at, p.legal_original_name AS created_by_name
       FROM payments pay
       INNER JOIN apartments a ON a.id = pay.apartment_id
       LEFT JOIN people p ON p.id = pay.created_by_person_id
       ORDER BY pay.payment_date DESC, pay.created_at DESC
       LIMIT 500`
    ),
    env.DB.prepare(
      `SELECT e.id, e.expense_code, e.category_code, e.expense_date, e.period_key, e.title, e.comment, e.method,
              e.original_currency, e.original_amount_minor, e.exchange_rate_micros, e.fx_rate_date, e.amount_try_kurus,
              e.status, e.reversal_reason, e.created_at, p.legal_original_name AS created_by_name
       FROM expenses e
       LEFT JOIN people p ON p.id = e.created_by_person_id
       ORDER BY e.expense_date DESC, e.created_at DESC
       LIMIT 500`
    ),
    env.DB.prepare(
      `SELECT payment_id, charge_id, amount_try_kurus
       FROM payment_allocations
       WHERE status = 'active'`
    ),
    env.DB.prepare(
      'SELECT code FROM expense_categories WHERE is_active = 1 ORDER BY sort_order ASC'
    ),
  ]);

  const allocByCharge = new Map<string, number>();
  const allocByPayment = new Map<string, number>();
  for (const r of (allocsRes.results ?? []) as Array<{
    payment_id: string;
    charge_id: string;
    amount_try_kurus: number;
  }>) {
    allocByCharge.set(r.charge_id, (allocByCharge.get(r.charge_id) ?? 0) + Number(r.amount_try_kurus));
    allocByPayment.set(
      r.payment_id,
      (allocByPayment.get(r.payment_id) ?? 0) + Number(r.amount_try_kurus)
    );
  }

  const allItems = [
    ...((chargesRes.results ?? []) as Array<Record<string, unknown>>).map((r) => {
      const id = String(r.id);
      const amountTryKurus = Number(r.amount_try_kurus);
      const status = String(r.status) as 'active' | 'voided';
      const allocated = status === 'active' ? allocByCharge.get(id) ?? 0 : 0;
      const chargeKind = String(r.charge_kind) as FinanceChargeKind;
      const dueDate = String(r.due_date);
      return {
        id,
        code: String(r.charge_code),
        entryType: 'charge' as const,
        kind: chargeKind === 'monthly_aidat' ? ('charge' as const) : ('additional' as const),
        chargeKind,
        apartmentId: String(r.apartment_id),
        block: String(r.block) as 'A' | 'B' | 'COMPLEX',
        unitNumber: Number(r.unit_number),
        date: dueDate,
        periodKey: String(r.period_key),
        categoryCode: chargeKind === 'monthly_aidat' ? 'aidat' : 'additional',
        title: String(r.title),
        comment: (r.comment as string | null) ?? null,
        method: chargeKind,
        originalCurrency: String(r.original_currency) as FinanceCurrency,
        originalAmountMinor: Number(r.original_amount_minor),
        exchangeRateMicros: Number(r.exchange_rate_micros),
        fxRateDate: (r.fx_rate_date as string | null) ?? dueDate,
        amountTryKurus,
        allocatedTryKurus: allocated,
        remainingTryKurus: status === 'active' ? Math.max(0, amountTryKurus - allocated) : 0,
        status,
        reason: (r.void_reason as string | null) ?? null,
        createdByName: (r.created_by_name as string | null) ?? null,
        createdAt: String(r.created_at),
      };
    }),
    ...((paymentsRes.results ?? []) as Array<Record<string, unknown>>).map((r) => {
      const id = String(r.id);
      const amountTryKurus = Number(r.amount_try_kurus);
      const status = String(r.status) as 'posted' | 'reversed';
      const allocated = status === 'posted' ? allocByPayment.get(id) ?? 0 : 0;
      const paymentDate = String(r.payment_date);
      return {
        id,
        code: String(r.receipt_code),
        entryType: 'payment' as const,
        kind: 'payment' as const,
        chargeKind: null,
        apartmentId: String(r.apartment_id),
        block: String(r.block) as 'A' | 'B' | 'COMPLEX',
        unitNumber: Number(r.unit_number),
        date: paymentDate,
        periodKey: String(r.period_key),
        categoryCode: 'payment',
        title: String(r.receipt_code),
        comment: (r.comment as string | null) ?? null,
        method: String(r.method),
        originalCurrency: String(r.original_currency) as FinanceCurrency,
        originalAmountMinor: Number(r.original_amount_minor),
        exchangeRateMicros: Number(r.exchange_rate_micros),
        fxRateDate: (r.fx_rate_date as string | null) ?? paymentDate,
        amountTryKurus,
        allocatedTryKurus: allocated,
        unallocatedTryKurus: status === 'posted' ? Math.max(0, amountTryKurus - allocated) : 0,
        status,
        reason: (r.reversal_reason as string | null) ?? null,
        createdByName: (r.created_by_name as string | null) ?? null,
        createdAt: String(r.created_at),
      };
    }),
    ...((expensesRes.results ?? []) as Array<Record<string, unknown>>).map((r) => {
      const expenseDate = String(r.expense_date);
      return {
        id: String(r.id),
        code: String(r.expense_code),
        entryType: 'expense' as const,
        kind: 'expense' as const,
        chargeKind: null,
        apartmentId: null,
        block: 'COMPLEX' as const,
        unitNumber: null,
        date: expenseDate,
        periodKey: String(r.period_key),
        categoryCode: String(r.category_code),
        title: String(r.title),
        comment: (r.comment as string | null) ?? null,
        method: String(r.method),
        originalCurrency: String(r.original_currency) as FinanceCurrency,
        originalAmountMinor: Number(r.original_amount_minor),
        exchangeRateMicros: Number(r.exchange_rate_micros),
        fxRateDate: (r.fx_rate_date as string | null) ?? expenseDate,
        amountTryKurus: Number(r.amount_try_kurus),
        allocatedTryKurus: 0,
        status: String(r.status) as 'posted' | 'reversed',
        reason: (r.reversal_reason as string | null) ?? null,
        createdByName: (r.created_by_name as string | null) ?? null,
        createdAt: String(r.created_at),
      };
    }),
  ]
    .filter((item) => {
      if (!includeReversed && (item.status === 'voided' || item.status === 'reversed')) {
        return false;
      }
      if (filters.kind && filters.kind !== 'all' && item.kind !== filters.kind) {
        return false;
      }
      if (filters.block && filters.block !== 'all') {
        if (item.block !== filters.block && item.block !== 'COMPLEX') return false;
      }
      if (filters.periodKey && filters.periodKey !== 'all' && item.periodKey !== filters.periodKey) {
        return false;
      }
      if (filters.apartmentId && item.apartmentId !== filters.apartmentId) {
        return false;
      }
      if (filters.q && filters.q.trim()) {
        const q = filters.q.trim().toLowerCase();
        const formattedCode =
          item.unitNumber !== null && (item.block === 'A' || item.block === 'B')
            ? `${item.block}-${String(item.unitNumber).padStart(2, '0')}`
            : '';
        const hay = [
          item.code,
          item.apartmentId ?? '',
          formattedCode,
          item.title,
          item.comment ?? '',
          item.categoryCode,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.createdAt.localeCompare(a.createdAt);
    });

  return {
    items: allItems,
    expenseCategories: ((catsRes.results ?? []) as Array<{ code: string }>).map((c) => c.code),
  };
}

export async function getTransactionDetail(
  env: Env,
  kind: 'charge' | 'payment' | 'expense',
  id: string
) {
  if (kind === 'charge') {
    const [row, allocsRes] = await Promise.all([
      env.DB.prepare(
        `SELECT c.*, a.block, a.unit_number, p.legal_original_name AS created_by_name
         FROM charges c
         INNER JOIN apartments a ON a.id = c.apartment_id
         LEFT JOIN people p ON p.id = c.created_by_person_id
         WHERE c.id = ? LIMIT 1`
      )
        .bind(id)
        .first<Record<string, unknown>>(),
      env.DB.prepare(
        `SELECT pa.id, pa.payment_id, pa.amount_try_kurus, pa.status, pa.created_at,
                pay.receipt_code, pay.payment_date, pay.method
         FROM payment_allocations pa
         INNER JOIN payments pay ON pay.id = pa.payment_id
         WHERE pa.charge_id = ? AND pa.status = 'active'
         ORDER BY pay.payment_date ASC, pa.created_at ASC`
      )
        .bind(id)
        .all<Record<string, unknown>>(),
    ]);
    if (!row) {
      throw new ApiHttpError(404, 'TRANSACTION_NOT_FOUND', 'Charge not found.');
    }
    const allocations = (allocsRes.results ?? []).map((a) => ({
      id: String(a.id),
      paymentId: String(a.payment_id),
      receiptCode: String(a.receipt_code),
      paymentDate: String(a.payment_date),
      method: String(a.method),
      amountTryKurus: Number(a.amount_try_kurus),
    }));
    const allocatedTryKurus =
      row.status === 'active' ? allocations.reduce((s, a) => s + a.amountTryKurus, 0) : 0;
    const dueDate = String(row.due_date);

    return {
      entryType: 'charge' as const,
      id: String(row.id),
      code: String(row.charge_code),
      apartmentId: String(row.apartment_id),
      block: String(row.block) as 'A' | 'B',
      unitNumber: Number(row.unit_number),
      chargeKind: String(row.charge_kind) as FinanceChargeKind,
      date: dueDate,
      periodKey: String(row.period_key),
      title: String(row.title),
      comment: (row.comment as string | null) ?? null,
      originalCurrency: String(row.original_currency) as FinanceCurrency,
      originalAmountMinor: Number(row.original_amount_minor),
      exchangeRateMicros: Number(row.exchange_rate_micros),
      fxRateDate: (row.fx_rate_date as string | null) ?? dueDate,
      amountTryKurus: Number(row.amount_try_kurus),
      allocatedTryKurus,
      remainingTryKurus:
        row.status === 'active' ? Math.max(0, Number(row.amount_try_kurus) - allocatedTryKurus) : 0,
      status: String(row.status) as 'active' | 'voided',
      reason: (row.void_reason as string | null) ?? null,
      createdByName: (row.created_by_name as string | null) ?? null,
      createdAt: String(row.created_at),
      allocations,
    };
  }

  if (kind === 'payment') {
    const [row, allocsRes, settings] = await Promise.all([
      env.DB.prepare(
        `SELECT pay.*, a.block, a.unit_number, p.legal_original_name AS created_by_name
         FROM payments pay
         INNER JOIN apartments a ON a.id = pay.apartment_id
         LEFT JOIN people p ON p.id = pay.created_by_person_id
         WHERE pay.id = ? LIMIT 1`
      )
        .bind(id)
        .first<Record<string, unknown>>(),
      env.DB.prepare(
        `SELECT pa.id, pa.charge_id, pa.amount_try_kurus, pa.status,
                c.charge_code, c.period_key, c.due_date, c.title
         FROM payment_allocations pa
         INNER JOIN charges c ON c.id = pa.charge_id
         WHERE pa.payment_id = ? AND pa.status = 'active'
         ORDER BY c.due_date ASC, c.period_key ASC`
      )
        .bind(id)
        .all<Record<string, unknown>>(),
      loadSystemFinanceSettings(env),
    ]);
    if (!row) {
      throw new ApiHttpError(404, 'TRANSACTION_NOT_FOUND', 'Payment not found.');
    }
    const allocations = (allocsRes.results ?? []).map((a) => ({
      id: String(a.id),
      chargeId: String(a.charge_id),
      chargeCode: String(a.charge_code),
      periodKey: String(a.period_key),
      dueDate: String(a.due_date),
      title: String(a.title),
      amountTryKurus: Number(a.amount_try_kurus),
    }));
    const allocatedTryKurus =
      row.status === 'posted' ? allocations.reduce((s, a) => s + a.amountTryKurus, 0) : 0;
    const paymentDate = String(row.payment_date);

    return {
      entryType: 'payment' as const,
      id: String(row.id),
      code: String(row.receipt_code),
      apartmentId: String(row.apartment_id),
      block: String(row.block) as 'A' | 'B',
      unitNumber: Number(row.unit_number),
      method: String(row.method) as FinancePaymentMethod,
      date: paymentDate,
      periodKey: String(row.period_key),
      title: String(row.receipt_code),
      comment: (row.comment as string | null) ?? null,
      originalCurrency: String(row.original_currency) as FinanceCurrency,
      originalAmountMinor: Number(row.original_amount_minor),
      exchangeRateMicros: Number(row.exchange_rate_micros),
      fxRateDate: (row.fx_rate_date as string | null) ?? paymentDate,
      amountTryKurus: Number(row.amount_try_kurus),
      allocatedTryKurus,
      unallocatedTryKurus:
        row.status === 'posted' ? Math.max(0, Number(row.amount_try_kurus) - allocatedTryKurus) : 0,
      status: String(row.status) as 'posted' | 'reversed',
      reason: (row.reversal_reason as string | null) ?? null,
      createdByName: (row.created_by_name as string | null) ?? null,
      createdAt: String(row.created_at),
      complexName: settings.complexName,
      allocations,
    };
  }

  const row = await env.DB.prepare(
    `SELECT e.*, p.legal_original_name AS created_by_name
     FROM expenses e
     LEFT JOIN people p ON p.id = e.created_by_person_id
     WHERE e.id = ? LIMIT 1`
  )
    .bind(id)
    .first<Record<string, unknown>>();
  if (!row) {
    throw new ApiHttpError(404, 'TRANSACTION_NOT_FOUND', 'Expense not found.');
  }
  const expenseDate = String(row.expense_date);

  return {
    entryType: 'expense' as const,
    id: String(row.id),
    code: String(row.expense_code),
    apartmentId: null,
    block: 'COMPLEX' as const,
    categoryCode: String(row.category_code),
    method: String(row.method) as FinancePaymentMethod,
    date: expenseDate,
    periodKey: String(row.period_key),
    title: String(row.title),
    comment: (row.comment as string | null) ?? null,
    originalCurrency: String(row.original_currency) as FinanceCurrency,
    originalAmountMinor: Number(row.original_amount_minor),
    exchangeRateMicros: Number(row.exchange_rate_micros),
    fxRateDate: (row.fx_rate_date as string | null) ?? expenseDate,
    amountTryKurus: Number(row.amount_try_kurus),
    status: String(row.status) as 'posted' | 'reversed',
    reason: (row.reversal_reason as string | null) ?? null,
    createdByName: (row.created_by_name as string | null) ?? null,
    createdAt: String(row.created_at),
    allocations: [],
  };
}
