import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Building2,
  CreditCard,
  Loader2,
  TrendingDown,
  TrendingUp,
  Users,
  Wrench,
} from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { getFinanceLedger, getFinanceSummary } from '../../services/financeApi';
import { useAbr1 } from '../../store/abr1Store';
import type { FinanceLedgerItem, FinancePaymentMethod, FinanceSummaryResponse } from '../../types/abr1';
import { formatApartmentCode, getCurrentPeriodKey, getTodayFormatted } from '../../utils/formatters';
import { AdaptiveDataView } from '../common/AdaptiveDataView';

const FALLBACK_CHART = [
  { periodKey: '2026-06', income: 91200, expense: 64500 },
  { periodKey: '2026-07', income: 93600, expense: 71200 },
  { periodKey: '2026-08', income: 96000, expense: 74000 },
  { periodKey: '2026-09', income: 88800, expense: 62100 },
  { periodKey: '2026-10', income: 94400, expense: 68900 },
  { periodKey: '2026-11', income: 86400, expense: 61850 },
];

type PeriodMode = 'month' | 'quarter' | 'year' | 'all';

function buildPeriodQuery(mode: PeriodMode, currentPeriod: string): string {
  const year = currentPeriod.slice(0, 4);
  const month = Number(currentPeriod.slice(5, 7)) || 1;
  const quarter = Math.ceil(month / 3);
  if (mode === 'month') return currentPeriod;
  if (mode === 'quarter') return `${year}-Q${quarter}`;
  if (mode === 'year') return year;
  return 'all';
}

export function ManagementOverview() {
  const {
    authUser,
    apartments,
    transactions,
    serviceDeskRequests,
    hasServiceDeskAccess,
    financeVersion,
    handleApiUnauthorized,
    setManagementRoute,
    setSelectedAdminApartmentId,
    setSelectedRequestId,
  } = useAbr1();

  const {
    t,
    format,
    formatMoney,
    formatMinorMoney,
    formatRate,
    formatDate,
    formatMonthShort,
    formatMonthYear,
    formatNumber,
    formatPercent,
    plural,
    localizeTx,
  } = useTranslation();

  const isFinanceStaff = Boolean(
    authUser && (authUser.roles.includes('MANAGER') || authUser.roles.includes('ACCOUNTANT'))
  );
  const isAuthenticatedNonFinance = Boolean(authUser && !isFinanceStaff);

  const currentPeriod = useMemo(() => getCurrentPeriodKey(), []);
  const currentYear = currentPeriod.slice(0, 4);
  const currentQuarter = Math.ceil((Number(currentPeriod.slice(5, 7)) || 1) / 3);

  const [periodMode, setPeriodMode] = useState<PeriodMode>('month');
  const [summary, setSummary] = useState<FinanceSummaryResponse | null>(null);
  const [recentApiPayments, setRecentApiPayments] = useState<FinanceLedgerItem[]>([]);
  const [loading, setLoading] = useState<boolean>(isFinanceStaff);
  const [loadError, setLoadError] = useState<string | null>(null);

  const periodQuery = useMemo(
    () => buildPeriodQuery(periodMode, currentPeriod),
    [periodMode, currentPeriod]
  );

  const loadFinanceOverview = useCallback(async () => {
    if (!isFinanceStaff) {
      setLoading(false);
      setLoadError(null);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [summaryRes, paymentsRes] = await Promise.all([
        getFinanceSummary(periodQuery),
        getFinanceLedger({ kind: 'payment', includeReversed: false }),
      ]);
      if (!summaryRes.ok) {
        if (summaryRes.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setLoadError(summaryRes.message || t.management.overview.financeLoadError);
        return;
      }
      if (!paymentsRes.ok) {
        if (paymentsRes.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setLoadError(paymentsRes.message || t.management.overview.financeLoadError);
        return;
      }
      setSummary(summaryRes.data);
      setRecentApiPayments(paymentsRes.data.items.slice(0, 5));
    } catch {
      setLoadError(t.management.overview.financeLoadError);
    } finally {
      setLoading(false);
    }
  }, [handleApiUnauthorized, isFinanceStaff, periodQuery, t.management.overview.financeLoadError]);

  useEffect(() => {
    void loadFinanceOverview();
  }, [loadFinanceOverview, financeVersion]);

  // Local fallback metrics for unauthenticated demo mode only
  const occupiedCount = isFinanceStaff
    ? (summary?.kpis.occupiedApartmentsCount ?? 0)
    : !authUser
    ? apartments.filter((a) => a.occupancy !== 'Свободна').length
    : 0;
  const blockACount = isFinanceStaff
    ? (summary?.kpis.blockACount ?? 0)
    : !authUser
    ? apartments.filter((a) => a.block === 'A').length
    : 0;
  const blockBCount = isFinanceStaff
    ? (summary?.kpis.blockBCount ?? 0)
    : !authUser
    ? apartments.filter((a) => a.block === 'B').length
    : 0;
  const fallbackTotalDebt = apartments.reduce((s, a) => s + (a.balance > 0 ? a.balance : 0), 0);
  const fallbackBlockADebt = apartments
    .filter((a) => a.block === 'A' && a.balance > 0)
    .reduce((s, a) => s + a.balance, 0);
  const fallbackBlockBDebt = apartments
    .filter((a) => a.block === 'B' && a.balance > 0)
    .reduce((s, a) => s + a.balance, 0);
  const fallbackDebtors = apartments.filter((a) => a.balance > 0);
  const fallbackCollectedNov = Math.max(
    86400,
    76750 +
      transactions
        .filter((item) => item.kind === 'payment' && item.periodKey === '2026-11')
        .reduce((s, item) => s + item.amount, 0)
  );
  const fallbackExpensesNov = transactions
    .filter((item) => item.kind === 'expense' && item.periodKey === '2026-11')
    .reduce((s, item) => s + item.amount, 33600);
  const fallbackRecentPayments = transactions.filter((item) => item.kind === 'payment').slice(0, 5);

  const openReqs = hasServiceDeskAccess
    ? serviceDeskRequests.filter((r) => r.status !== 'CLOSED' && r.status !== 'CANCELLED')
    : [];

  const totalApartmentsCount = isFinanceStaff
    ? (summary?.kpis.totalApartments ?? 0)
    : !authUser
    ? apartments.length
    : 0;
  const occupancyPct = totalApartmentsCount > 0 ? Math.round((occupiedCount / totalApartmentsCount) * 100) : 0;

  const periodShort =
    periodMode === 'month'
      ? formatMonthShort(currentPeriod)
      : periodMode === 'quarter'
      ? `Q${currentQuarter}`
      : periodMode === 'year'
      ? formatNumber(Number(currentYear), { useGrouping: false })
      : t.management.overview.periodAllYearLabel;

  const chartBars = useMemo(() => {
    if (isFinanceStaff) {
      return (summary?.monthlyChart ?? []).map((b) => ({
        periodKey: b.periodKey,
        income: b.incomeKurus / 100,
        expense: b.expenseKurus / 100,
      }));
    }
    if (authUser) {
      return [];
    }
    return FALLBACK_CHART;
  }, [authUser, isFinanceStaff, summary]);

  const maxChartVal = useMemo(() => {
    const peak = Math.max(
      10000,
      ...chartBars.flatMap((b) => [b.income, b.expense])
    );
    return Math.ceil(peak * 1.15);
  }, [chartBars]);

  const totalDebtDisplay =
    isFinanceStaff && summary ? summary.kpis.totalReceivableKurus / 100 : !authUser ? fallbackTotalDebt : 0;
  const blockADebtDisplay =
    isFinanceStaff && summary ? summary.kpis.blockADebtKurus / 100 : !authUser ? fallbackBlockADebt : 0;
  const blockBDebtDisplay =
    isFinanceStaff && summary ? summary.kpis.blockBDebtKurus / 100 : !authUser ? fallbackBlockBDebt : 0;
  const debtorsCountDisplay =
    isFinanceStaff && summary ? summary.kpis.debtorsCount : !authUser ? fallbackDebtors.length : 0;

  const collectedPeriodTry =
    isFinanceStaff && summary
      ? summary.kpis.collectedPeriodKurus / 100
      : authUser
      ? 0
      : periodMode === 'year' || periodMode === 'all'
      ? fallbackCollectedNov * 11
      : periodMode === 'quarter'
      ? fallbackCollectedNov * 2
      : fallbackCollectedNov;

  const expensesPeriodTry =
    isFinanceStaff && summary
      ? summary.kpis.expensesPeriodKurus / 100
      : authUser
      ? 0
      : periodMode === 'year' || periodMode === 'all'
      ? fallbackExpensesNov * 11
      : periodMode === 'quarter'
      ? fallbackExpensesNov * 2
      : fallbackExpensesNov;

  const collectedSubText =
    isFinanceStaff && summary
      ? format(t.management.overview.collectedYearSub, {
          year: formatNumber(Number(summary.year), { useGrouping: false }),
          amount: formatMinorMoney(summary.kpis.collectedYearKurus, 'TRY'),
        })
      : authUser
      ? t.management.overview.financeLoading
      : format(t.management.overview.kpiCollectionTarget, { pct: formatPercent(90, 0) });

  return (
    <div className="space-y-6 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="abr1-page-title font-bold text-primary break-words">{t.management.overview.title}</h1>
          <p className="text-xs text-on-surface-muted mt-0.5">{t.management.overview.subtitle}</p>
        </div>

        {!isAuthenticatedNonFinance && (
          <select
            value={periodMode}
            onChange={(e) => setPeriodMode(e.target.value as PeriodMode)}
            aria-label={t.management.overview.periodAria}
            className="self-start max-w-full min-w-0 px-3.5 py-2 rounded-xl border border-outline bg-surface-card text-xs font-semibold text-primary abr1-touch-chip"
          >
            <option value="month">
              {formatMonthYear(currentPeriod)} ({t.management.overview.periodCurrentLabel})
            </option>
            <option value="quarter">
              Q{currentQuarter} {formatNumber(Number(currentYear), { useGrouping: false })}
            </option>
            <option value="year">
              {format(t.common.yearLabel, {
                year: formatNumber(Number(currentYear), { useGrouping: false }),
              })}
            </option>
            <option value="all">{t.management.overview.periodAllYearLabel}</option>
          </select>
        )}
      </div>

      {isFinanceStaff && loading && !summary && (
        <div className="p-6 bg-surface-card border border-outline rounded-2xl flex items-center justify-center gap-2 text-xs text-on-surface-muted">
          <Loader2 className="w-4 h-4 animate-spin text-secondary shrink-0" />
          <span>{t.management.overview.financeLoading}</span>
        </div>
      )}

      {isFinanceStaff && loadError && (
        <div
          className="p-4 rounded-2xl bg-danger-surface/60 border border-danger/30 text-danger text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
          role="alert"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="break-words">{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadFinanceOverview()}
            className="self-start sm:self-center px-3.5 py-2 rounded-xl bg-surface-card border border-danger/30 font-semibold text-danger cursor-pointer abr1-touch-chip shrink-0"
          >
            {t.management.finances.retryBtn}
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        <button
          type="button"
          onClick={() => setManagementRoute('apartments')}
          className="bg-surface-card border border-outline hover:border-secondary rounded-2xl p-4 text-start transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-on-surface-muted">
            <span>{t.management.overview.kpiTotalApartments}</span>
            <Building2 className="w-4 h-4 text-secondary" />
          </div>
          <div className="abr1-kpi-value font-bold text-primary mt-1.5 tabular-nums">
            {formatNumber(totalApartmentsCount)}
          </div>
          <div className="text-xs text-on-surface-muted mt-1">
            {format(t.management.overview.kpiBlocksSplit, {
              a: formatNumber(blockACount),
              b: formatNumber(blockBCount),
            })}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setManagementRoute('residents')}
          className="bg-surface-card border border-outline hover:border-secondary rounded-2xl p-4 text-start transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-on-surface-muted">
            <span>{t.management.overview.kpiOccupancy}</span>
            <Users className="w-4 h-4 text-accent" />
          </div>
          <div className="abr1-kpi-value font-bold text-primary mt-1.5 tabular-nums">
            <bdi dir="ltr">
              {formatNumber(occupiedCount)} / {formatNumber(totalApartmentsCount)}
            </bdi>
          </div>
          <div className="text-xs text-on-surface-muted mt-1 tabular-nums">
            {format(t.management.overview.kpiOccupancyPct, {
              pct: formatPercent(occupancyPct, 0),
            })}
          </div>
        </button>

        {!isAuthenticatedNonFinance && (
          <>
            <button
              type="button"
              onClick={() => setManagementRoute('finances-debts')}
              className="bg-surface-card border border-outline hover:border-danger rounded-2xl p-4 text-start transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs text-on-surface-muted">
                <span>{t.management.overview.kpiTotalDebt}</span>
                <AlertTriangle className="w-4 h-4 text-danger" />
              </div>
              <div className="abr1-kpi-value font-bold text-danger mt-1.5 tabular-nums">
                <bdi dir="ltr">{formatMoney(totalDebtDisplay)}</bdi>
              </div>
              <div className="text-xs text-on-surface-muted mt-1 tabular-nums">
                {format(t.management.overview.kpiDebtorsCount, {
                  text: plural(debtorsCountDisplay, t.plurals.apartments),
                })}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setManagementRoute('finances-payments')}
              className="bg-surface-card border border-outline hover:border-secondary rounded-2xl p-4 text-start transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs text-on-surface-muted">
                <span>{format(t.management.overview.kpiCollected, { period: periodShort })}</span>
                <TrendingUp className="w-4 h-4 text-success" />
              </div>
              <div className="abr1-kpi-value font-bold text-success mt-1.5 tabular-nums">
                <bdi dir="ltr">{formatMoney(collectedPeriodTry)}</bdi>
              </div>
              <div className="text-xs text-on-surface-muted mt-1 tabular-nums">{collectedSubText}</div>
            </button>

            <button
              type="button"
              onClick={() => setManagementRoute('finances-expenses')}
              className="bg-surface-card border border-outline hover:border-secondary rounded-2xl p-4 text-start transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs text-on-surface-muted">
                <span>{t.management.overview.kpiExpenses}</span>
                <TrendingDown className="w-4 h-4 text-secondary" />
              </div>
              <div className="abr1-kpi-value font-bold text-primary mt-1.5 tabular-nums">
                <bdi dir="ltr">{formatMoney(expensesPeriodTry)}</bdi>
              </div>
              <div className="text-xs text-on-surface-muted mt-1">{t.management.overview.kpiExpensesSub}</div>
            </button>
          </>
        )}

        {hasServiceDeskAccess && (
          <button
            type="button"
            onClick={() => setManagementRoute('maintenance')}
            className="bg-surface-card border border-outline hover:border-secondary rounded-2xl p-4 text-start transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs text-on-surface-muted">
              <span>{t.management.overview.kpiOpenRequests}</span>
              <Wrench className="w-4 h-4 text-warning-text" />
            </div>
            <div className="abr1-kpi-value font-bold text-primary mt-1.5 tabular-nums">
              {formatNumber(openReqs.length)}
            </div>
            <div className="text-xs text-on-surface-muted mt-1">{t.management.overview.kpiOpenRequestsSub}</div>
          </button>
        )}
      </div>

      {/* Chart + Debt by Block (finance access only) */}
      {!isAuthenticatedNonFinance && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-w-0">
          <section className="lg:col-span-7 min-w-0 bg-surface-card border border-outline rounded-2xl p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-primary">{t.management.overview.chartTitle}</h2>
                <p className="text-xs text-on-surface-muted">{t.management.overview.chartSub}</p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="inline-flex items-center gap-1.5 text-primary font-medium">
                  <span className="w-2.5 h-2.5 rounded-sm bg-accent shrink-0" />
                  {t.management.overview.chartIncome}
                </span>
                <span className="inline-flex items-center gap-1.5 text-on-surface-muted font-medium">
                  <span className="w-2.5 h-2.5 rounded-sm bg-primary/40 shrink-0" />
                  {t.management.overview.chartExpense}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-6 gap-1 sm:gap-3 h-48 items-end pt-4 border-b border-outline pb-2 min-w-0">
              {chartBars.map((bar) => (
                <div key={bar.periodKey} className="flex flex-col items-center h-full justify-end gap-1.5 min-w-0">
                  <div className="w-full flex items-end justify-center gap-1 sm:gap-1.5 flex-1 min-w-0">
                    <div
                      className="w-2.5 sm:w-4 md:w-5 rounded-t-md bg-accent transition-all"
                      style={{ height: `${Math.max(bar.income > 0 ? 4 : 0, Math.round((bar.income / maxChartVal) * 100))}%` }}
                      title={format(t.management.overview.chartIncomeTooltip, {
                        amount: formatMoney(bar.income),
                      })}
                    />
                    <div
                      className="w-2.5 sm:w-4 md:w-5 rounded-t-md bg-primary/35 transition-all"
                      style={{ height: `${Math.max(bar.expense > 0 ? 4 : 0, Math.round((bar.expense / maxChartVal) * 100))}%` }}
                      title={format(t.management.overview.chartExpenseTooltip, {
                        amount: formatMoney(bar.expense),
                      })}
                    />
                  </div>
                  <span className="text-[11px] sm:text-xs font-semibold text-on-surface-muted truncate max-w-full">
                    {formatMonthShort(bar.periodKey)}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="lg:col-span-5 min-w-0 bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 flex flex-col justify-between space-y-4">
            <div>
              <h2 className="text-base font-bold text-primary">{t.management.overview.debtsByBlockTitle}</h2>
              <p className="text-xs text-on-surface-muted mt-0.5">
                {format(t.management.overview.debtsByBlockSub, { date: formatDate(getTodayFormatted()) })}
              </p>

              <div className="mt-4 space-y-3">
                <div>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span className="text-primary">{t.common.blockA}</span>
                    <span className="text-danger tabular-nums">
                      <bdi dir="ltr">{formatMoney(blockADebtDisplay)}</bdi>
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-surface overflow-hidden">
                    <div
                      className="h-full bg-danger rounded-full"
                      style={{
                        width: `${totalDebtDisplay ? Math.round((blockADebtDisplay / totalDebtDisplay) * 100) : 0}%`,
                      }}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span className="text-primary">{t.common.blockB}</span>
                    <span className="text-danger tabular-nums">
                      <bdi dir="ltr">{formatMoney(blockBDebtDisplay)}</bdi>
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-surface overflow-hidden">
                    <div
                      className="h-full bg-warning rounded-full"
                      style={{
                        width: `${totalDebtDisplay ? Math.round((blockBDebtDisplay / totalDebtDisplay) * 100) : 0}%`,
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-outline space-y-2 min-w-0">
              <div className="text-xs font-bold text-primary">{t.management.overview.operationalSignals}</div>
              {isFinanceStaff ? (
                summary ? (
                  summary.debtors.length === 0 ? (
                    <p className="text-xs text-success font-medium">{t.management.overview.noDebtors}</p>
                  ) : (
                    summary.debtors.slice(0, 2).map((d) => (
                      <button
                        key={d.apartmentId}
                        type="button"
                        onClick={() => {
                          setSelectedAdminApartmentId(d.apartmentId);
                          setManagementRoute('apartment-details');
                        }}
                        className="w-full p-2.5 rounded-xl bg-danger-surface/60 hover:bg-danger-surface text-xs flex flex-wrap items-center justify-between gap-2 text-start cursor-pointer min-w-0"
                      >
                        <span className="font-semibold text-primary tabular-nums min-w-0 break-words">
                          {t.common.aptShort}{' '}
                          <bdi dir="ltr">{formatApartmentCode(d.apartmentId, d.block, d.unitNumber)}</bdi> ·{' '}
                          {d.ownerName || t.management.apartments.noLinkedOwner}
                        </span>
                        <span className="font-bold text-danger tabular-nums shrink-0">
                          <bdi dir="ltr">{formatMinorMoney(d.balanceKurus, 'TRY')}</bdi>
                        </span>
                      </button>
                    ))
                  )
                ) : (
                  <p className="text-xs text-on-surface-muted">{t.management.overview.financeLoading}</p>
                )
              ) : !authUser ? (
                fallbackDebtors.slice(0, 2).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      setSelectedAdminApartmentId(d.id);
                      setManagementRoute('apartment-details');
                    }}
                    className="w-full p-2.5 rounded-xl bg-danger-surface/60 hover:bg-danger-surface text-xs flex flex-wrap items-center justify-between gap-2 text-start cursor-pointer min-w-0"
                  >
                    <span className="font-semibold text-primary tabular-nums min-w-0 break-words">
                      {t.common.aptShort} <bdi dir="ltr">{formatApartmentCode(d.id, d.block)}</bdi> · {d.ownerName}
                    </span>
                    <span className="font-bold text-danger tabular-nums shrink-0">
                      <bdi dir="ltr">{formatMoney(d.balance)}</bdi>
                    </span>
                  </button>
                ))
              ) : null}
            </div>
          </section>
        </div>
      )}

      {/* Recent Payments & Active Requests */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-w-0">
        {!isAuthenticatedNonFinance && (
          <section
            className={`${hasServiceDeskAccess ? 'lg:col-span-7' : 'lg:col-span-12'} min-w-0 bg-surface-card border border-outline rounded-2xl p-4 sm:p-5`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h2 className="abr1-section-title font-bold text-primary flex items-center gap-2 min-w-0">
                <CreditCard className="w-4 h-4 text-accent shrink-0" />
                <span>{t.management.overview.recentPaymentsTitle}</span>
              </h2>
              <button
                type="button"
                onClick={() => setManagementRoute('finances-payments')}
                className="text-xs font-semibold text-secondary hover:text-primary inline-flex items-center gap-1 cursor-pointer shrink-0 min-h-[44px]"
              >
                {t.management.overview.allPaymentsBtn}
                <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
              </button>
            </div>

            {isFinanceStaff ? (
              <AdaptiveDataView
                items={recentApiPayments}
                getRowKey={(tx) => tx.id}
                compactTableHeader
                ariaLabel={t.management.overview.recentPaymentsTitle}
                emptyState={
                  <div className="p-6 text-center text-xs text-on-surface-muted">
                    {t.management.overview.noRecentPayments}
                  </div>
                }
                onRowClick={(tx) => {
                  if (tx.apartmentId) {
                    setSelectedAdminApartmentId(tx.apartmentId);
                    setManagementRoute('apartment-details');
                  }
                }}
                columns={[
                  {
                    key: 'apt',
                    header: t.management.overview.colApt,
                    cellClassName: 'font-bold text-primary tabular-nums',
                    render: (tx) => (
                      <bdi dir="ltr">
                        {tx.apartmentId
                          ? formatApartmentCode(
                              tx.apartmentId,
                              tx.block === 'A' || tx.block === 'B' ? tx.block : null,
                              tx.unitNumber
                            )
                          : t.common.all}
                      </bdi>
                    ),
                  },
                  {
                    key: 'date',
                    header: t.management.overview.colDate,
                    cellClassName: 'text-on-surface-muted tabular-nums',
                    render: (tx) => formatDate(tx.date),
                  },
                  {
                    key: 'method',
                    header: t.management.overview.colMethod,
                    cellClassName: 'text-on-surface',
                    render: (tx) =>
                      t.management.finances.methods[tx.method as FinancePaymentMethod] ?? tx.method,
                  },
                  {
                    key: 'amount',
                    header: t.management.overview.colAmount,
                    align: 'end',
                    cellClassName: 'font-bold text-success tabular-nums',
                    render: (tx) => (
                      <div className="text-end">
                        <div>
                          <bdi dir="ltr">{formatMinorMoney(tx.amountTryKurus, 'TRY', { signed: true })}</bdi>
                        </div>
                        {tx.originalCurrency !== 'TRY' && (
                          <div className="text-[10px] font-normal text-on-surface-muted">
                            <bdi dir="ltr">
                              {format(t.payments.originalAndTry, {
                                original: formatMinorMoney(tx.originalAmountMinor, tx.originalCurrency),
                                rate: formatRate(tx.exchangeRateMicros),
                                tryAmount: formatMinorMoney(tx.amountTryKurus, 'TRY'),
                              })}
                            </bdi>
                          </div>
                        )}
                      </div>
                    ),
                  },
                ]}
                renderMobileCard={(tx) => {
                  const methodLabel =
                    t.management.finances.methods[tx.method as FinancePaymentMethod] ?? tx.method;
                  return (
                    <div className="flex items-start justify-between gap-3 text-xs min-w-0">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="font-bold text-primary tabular-nums">
                          {t.common.aptShort}{' '}
                          <bdi dir="ltr">
                            {tx.apartmentId
                              ? formatApartmentCode(
                                  tx.apartmentId,
                                  tx.block === 'A' || tx.block === 'B' ? tx.block : null,
                                  tx.unitNumber
                                )
                              : t.common.all}
                          </bdi>
                        </div>
                        <div className="text-[11px] text-on-surface-muted tabular-nums">
                          {formatDate(tx.date)} · {methodLabel}
                        </div>
                      </div>
                      <div className="text-end shrink-0">
                        <div className="text-sm font-bold text-success tabular-nums">
                          <bdi dir="ltr">{formatMinorMoney(tx.amountTryKurus, 'TRY', { signed: true })}</bdi>
                        </div>
                        {tx.originalCurrency !== 'TRY' && (
                          <div className="text-[10px] text-on-surface-muted tabular-nums">
                            <bdi dir="ltr">
                              {formatMinorMoney(tx.originalAmountMinor, tx.originalCurrency)}
                            </bdi>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                }}
              />
            ) : (
              <AdaptiveDataView
                items={fallbackRecentPayments}
                getRowKey={(tx) => tx.id}
                compactTableHeader
                ariaLabel={t.management.overview.recentPaymentsTitle}
                onRowClick={(tx) => {
                  setSelectedAdminApartmentId(tx.apartmentId);
                  setManagementRoute('apartment-details');
                }}
                columns={[
                  {
                    key: 'apt',
                    header: t.management.overview.colApt,
                    cellClassName: 'font-bold text-primary tabular-nums',
                    render: (tx) => <bdi dir="ltr">{formatApartmentCode(tx.apartmentId)}</bdi>,
                  },
                  {
                    key: 'date',
                    header: t.management.overview.colDate,
                    cellClassName: 'text-on-surface-muted tabular-nums',
                    render: (tx) => formatDate(tx.date),
                  },
                  {
                    key: 'method',
                    header: t.management.overview.colMethod,
                    cellClassName: 'text-on-surface',
                    render: (tx) => localizeTx(tx).method,
                  },
                  {
                    key: 'amount',
                    header: t.management.overview.colAmount,
                    align: 'end',
                    cellClassName: 'font-bold text-success tabular-nums',
                    render: (tx) => <bdi dir="ltr">{formatMoney(tx.amount, { signed: true })}</bdi>,
                  },
                ]}
                renderMobileCard={(tx) => {
                  const txLoc = localizeTx(tx);
                  return (
                    <div className="flex items-start justify-between gap-3 text-xs min-w-0">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="font-bold text-primary tabular-nums">
                          {t.common.aptShort} <bdi dir="ltr">{formatApartmentCode(tx.apartmentId)}</bdi>
                        </div>
                        <div className="text-[11px] text-on-surface-muted tabular-nums">
                          {formatDate(tx.date)} · {txLoc.method}
                        </div>
                      </div>
                      <div className="text-sm font-bold text-success tabular-nums shrink-0">
                        <bdi dir="ltr">{formatMoney(tx.amount, { signed: true })}</bdi>
                      </div>
                    </div>
                  );
                }}
              />
            )}
          </section>
        )}

        {hasServiceDeskAccess && (
          <section
            className={`${isAuthenticatedNonFinance ? 'lg:col-span-12' : 'lg:col-span-5'} min-w-0 bg-surface-card border border-outline rounded-2xl p-4 sm:p-5`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h2 className="text-base font-bold text-primary">{t.management.overview.activeRequestsTitle}</h2>
              <button
                type="button"
                onClick={() => setManagementRoute('maintenance')}
                className="text-xs font-semibold text-secondary hover:text-primary inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                {t.management.overview.serviceDeskBtn}
                <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
              </button>
            </div>
            <div className="space-y-2.5">
              {openReqs.length === 0 ? (
                <p className="text-xs text-on-surface-muted">{t.serviceDesk.management.noRequests}</p>
              ) : (
                openReqs.slice(0, 4).map((req) => (
                  <button
                    key={req.id}
                    type="button"
                    onClick={() => {
                      setSelectedRequestId(req.id);
                      setManagementRoute('maintenance-details');
                    }}
                    className="w-full p-3 rounded-xl bg-surface hover:bg-accent-surface/50 border border-outline text-start flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-primary truncate">{req.title}</div>
                      <div className="text-[11px] text-on-surface-muted mt-0.5 tabular-nums">
                        <bdi dir="ltr">{req.requestCode}</bdi> ·{' '}
                        {req.apartmentId ? (
                          <>
                            {t.common.aptShort}{' '}
                            <bdi dir="ltr">
                              {formatApartmentCode(req.apartmentId, req.apartmentBlock, req.apartmentUnitNumber)}
                            </bdi>
                          </>
                        ) : (
                          t.serviceDesk.locations[req.locationArea]
                        )}{' '}
                        · {t.serviceDesk.statuses[req.status]}
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-on-surface-muted shrink-0 rtl:rotate-180" />
                  </button>
                ))
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
