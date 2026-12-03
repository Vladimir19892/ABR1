import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CreditCard,
  TrendingDown,
  TrendingUp,
  Users,
  Wrench,
} from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import { getTodayFormatted } from '../../utils/formatters';

const MONTHLY_CHART = [
  { periodKey: '2026-06', income: 91200, expense: 64500 },
  { periodKey: '2026-07', income: 93600, expense: 71200 },
  { periodKey: '2026-08', income: 96000, expense: 74000 },
  { periodKey: '2026-09', income: 88800, expense: 62100 },
  { periodKey: '2026-10', income: 94400, expense: 68900 },
  { periodKey: '2026-11', income: 86400, expense: 61850 },
];

export function ManagementOverview() {
  const {
    apartments,
    transactions,
    serviceDeskRequests,
    hasServiceDeskAccess,
    setManagementRoute,
    setSelectedAdminApartmentId,
    setSelectedRequestId,
  } = useAbr1();

  const {
    t,
    format,
    formatMoney,
    formatDate,
    formatMonthShort,
    formatNumber,
    formatPercent,
    plural,
    localizeTx,
  } = useTranslation();

  const [period, setPeriod] = useState<'2026-11' | '2026-Q4' | '2026'>('2026-11');

  const occupiedCount = apartments.filter((a) => a.occupancy !== 'Свободна').length;
  const totalDebt = apartments.reduce((s, a) => s + (a.balance > 0 ? a.balance : 0), 0);
  const blockADebt = apartments
    .filter((a) => a.block === 'A' && a.balance > 0)
    .reduce((s, a) => s + a.balance, 0);
  const blockBDebt = apartments
    .filter((a) => a.block === 'B' && a.balance > 0)
    .reduce((s, a) => s + a.balance, 0);
  const debtorsCount = apartments.filter((a) => a.balance > 0).length;

  const extraPaymentsNov = transactions
    .filter((item) => item.kind === 'payment' && item.periodKey === '2026-11')
    .reduce((s, item) => s + item.amount, 0);
  const collectedNov = Math.max(86400, 76750 + extraPaymentsNov);
  const expensesNov = transactions
    .filter((item) => item.kind === 'expense' && item.periodKey === '2026-11')
    .reduce((s, item) => s + item.amount, 33600);

  const openReqs = hasServiceDeskAccess
    ? serviceDeskRequests.filter((r) => r.status !== 'CLOSED' && r.status !== 'CANCELLED')
    : [];
  const recentPayments = transactions.filter((item) => item.kind === 'payment').slice(0, 5);
  const debtorApts = apartments.filter((a) => a.balance > 0);

  const maxChartVal = 100000;
  const occupancyPct = Math.round((occupiedCount / apartments.length) * 100);
  const periodShort =
    period === '2026-11'
      ? t.management.overview.periodNovShort
      : period === '2026-Q4'
      ? t.management.overview.periodQ4Short
      : t.management.overview.periodYearShort;

  return (
    <div className="space-y-6 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-primary break-words">{t.management.overview.title}</h1>
          <p className="text-xs text-on-surface-muted mt-0.5">{t.management.overview.subtitle}</p>
        </div>

        <select
          value={period}
          onChange={(e) => setPeriod(e.target.value as typeof period)}
          aria-label={t.management.overview.periodAria}
          className="self-start max-w-full min-w-0 px-3.5 py-2 rounded-xl border border-outline bg-surface-card text-xs font-semibold text-primary"
        >
          <option value="2026-11">{t.management.overview.periodNov}</option>
          <option value="2026-Q4">{t.management.overview.periodQ4}</option>
          <option value="2026">{t.management.overview.periodYear}</option>
        </select>
      </div>

      {/* 6 KPI Cards */}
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
          <div className="text-2xl font-bold text-primary mt-1.5 tabular-nums">
            {formatNumber(apartments.length)}
          </div>
          <div className="text-xs text-on-surface-muted mt-1">
            {format(t.management.overview.kpiBlocksSplit, {
              a: formatNumber(20),
              b: formatNumber(20),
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
          <div className="text-2xl font-bold text-primary mt-1.5 tabular-nums">
            <bdi dir="ltr">
              {formatNumber(occupiedCount)} / {formatNumber(apartments.length)}
            </bdi>
          </div>
          <div className="text-xs text-on-surface-muted mt-1 tabular-nums">
            {format(t.management.overview.kpiOccupancyPct, {
              pct: formatPercent(occupancyPct, 0),
            })}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setManagementRoute('finances-debts')}
          className="bg-surface-card border border-outline hover:border-danger rounded-2xl p-4 text-start transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-on-surface-muted">
            <span>{t.management.overview.kpiTotalDebt}</span>
            <AlertTriangle className="w-4 h-4 text-danger" />
          </div>
          <div className="text-2xl font-bold text-danger mt-1.5 tabular-nums">
            <bdi dir="ltr">{formatMoney(totalDebt)}</bdi>
          </div>
          <div className="text-xs text-on-surface-muted mt-1 tabular-nums">
            {format(t.management.overview.kpiDebtorsCount, {
              text: plural(debtorsCount, t.plurals.apartments),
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
          <div className="text-2xl font-bold text-success mt-1.5 tabular-nums">
            <bdi dir="ltr">
              {formatMoney(period === '2026' ? collectedNov * 11 : period === '2026-Q4' ? collectedNov * 2 : collectedNov)}
            </bdi>
          </div>
          <div className="text-xs text-on-surface-muted mt-1">
            {format(t.management.overview.kpiCollectionTarget, { pct: formatPercent(90, 0) })}
          </div>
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
          <div className="text-2xl font-bold text-primary mt-1.5 tabular-nums">
            <bdi dir="ltr">
              {formatMoney(period === '2026' ? expensesNov * 11 : period === '2026-Q4' ? expensesNov * 2 : expensesNov)}
            </bdi>
          </div>
          <div className="text-xs text-on-surface-muted mt-1">{t.management.overview.kpiExpensesSub}</div>
        </button>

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
            <div className="text-2xl font-bold text-primary mt-1.5 tabular-nums">
              {formatNumber(openReqs.length)}
            </div>
            <div className="text-xs text-on-surface-muted mt-1">{t.management.overview.kpiOpenRequestsSub}</div>
          </button>
        )}
      </div>

      {/* Chart + Debt by Block */}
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
            {MONTHLY_CHART.map((bar) => (
              <div key={bar.periodKey} className="flex flex-col items-center h-full justify-end gap-1.5 min-w-0">
                <div className="w-full flex items-end justify-center gap-1 sm:gap-1.5 flex-1 min-w-0">
                  <div
                    className="w-2.5 sm:w-4 md:w-5 rounded-t-md bg-accent transition-all"
                    style={{ height: `${Math.round((bar.income / maxChartVal) * 100)}%` }}
                    title={format(t.management.overview.chartIncomeTooltip, {
                      amount: formatMoney(bar.income),
                    })}
                  />
                  <div
                    className="w-2.5 sm:w-4 md:w-5 rounded-t-md bg-primary/35 transition-all"
                    style={{ height: `${Math.round((bar.expense / maxChartVal) * 100)}%` }}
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
                    <bdi dir="ltr">{formatMoney(blockADebt)}</bdi>
                  </span>
                </div>
                <div className="h-2 rounded-full bg-surface overflow-hidden">
                  <div
                    className="h-full bg-danger rounded-full"
                    style={{ width: `${totalDebt ? Math.round((blockADebt / totalDebt) * 100) : 0}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex justify-between text-xs font-semibold mb-1">
                  <span className="text-primary">{t.common.blockB}</span>
                  <span className="text-danger tabular-nums">
                    <bdi dir="ltr">{formatMoney(blockBDebt)}</bdi>
                  </span>
                </div>
                <div className="h-2 rounded-full bg-surface overflow-hidden">
                  <div
                    className="h-full bg-warning rounded-full"
                    style={{ width: `${totalDebt ? Math.round((blockBDebt / totalDebt) * 100) : 0}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-outline space-y-2 min-w-0">
            <div className="text-xs font-bold text-primary">{t.management.overview.operationalSignals}</div>
            {debtorApts.slice(0, 2).map((d) => (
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
                  {t.common.aptShort} <bdi dir="ltr">{d.id}</bdi> · {d.ownerName}
                </span>
                <span className="font-bold text-danger tabular-nums shrink-0">
                  <bdi dir="ltr">{formatMoney(d.balance)}</bdi>
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* Recent Payments & Active Requests */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-w-0">
        <section className="lg:col-span-7 min-w-0 bg-surface-card border border-outline rounded-2xl p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h2 className="text-base font-bold text-primary flex items-center gap-2 min-w-0">
              <CreditCard className="w-4 h-4 text-accent shrink-0" />
              <span>{t.management.overview.recentPaymentsTitle}</span>
            </h2>
            <button
              type="button"
              onClick={() => setManagementRoute('finances-payments')}
              className="text-xs font-semibold text-secondary hover:text-primary inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              {t.management.overview.allPaymentsBtn}
              <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
            </button>
          </div>
          <div className="overflow-x-auto max-w-full">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-on-surface-muted border-b border-outline text-start">
                  <th className="py-2 font-semibold text-start">{t.management.overview.colApt}</th>
                  <th className="py-2 font-semibold text-start">{t.management.overview.colDate}</th>
                  <th className="py-2 font-semibold text-start">{t.management.overview.colMethod}</th>
                  <th className="py-2 font-semibold text-end">{t.management.overview.colAmount}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline">
                {recentPayments.map((tx) => {
                  const txLoc = localizeTx(tx);
                  return (
                    <tr
                      key={tx.id}
                      onClick={() => {
                        setSelectedAdminApartmentId(tx.apartmentId);
                        setManagementRoute('apartment-details');
                      }}
                      className="hover:bg-surface/60 cursor-pointer"
                    >
                      <td className="py-2.5 font-bold text-primary tabular-nums">
                        <bdi dir="ltr">{tx.apartmentId}</bdi>
                      </td>
                      <td className="py-2.5 text-on-surface-muted tabular-nums">{formatDate(tx.date)}</td>
                      <td className="py-2.5 text-on-surface">{txLoc.method}</td>
                      <td className="py-2.5 text-end font-bold text-success tabular-nums">
                        <bdi dir="ltr">{formatMoney(tx.amount, { signed: true })}</bdi>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {hasServiceDeskAccess && (
          <section className="lg:col-span-5 min-w-0 bg-surface-card border border-outline rounded-2xl p-4 sm:p-5">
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
                            {t.common.aptShort} <bdi dir="ltr">{req.apartmentId}</bdi>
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
