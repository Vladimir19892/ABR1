import { useMemo, useState } from 'react';
import { ArrowRight, Calendar, CheckCircle2, Info } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import { TransactionKind } from '../../types/abr1';

export function MyPayments() {
  const {
    apartments,
    activeApartmentId,
    transactions,
    setSelectedTransactionId,
    setResidentRoute,
  } = useAbr1();

  const { t, format, formatMoney, formatDate, formatMonthYear, formatNumber, localizeTx } = useTranslation();

  const apt = apartments.find((a) => a.id === activeApartmentId) ?? apartments[0];

  const [typeFilter, setTypeFilter] = useState<'all' | TransactionKind>('all');
  const [periodFilter, setPeriodFilter] = useState<string>('all');
  const [customFrom, setCustomFrom] = useState('2026-09-01');
  const [customTo, setCustomTo] = useState('2026-11-30');

  const availablePeriods = useMemo(() => {
    const keys = new Set<string>();
    for (const tx of transactions) {
      if (tx.apartmentId === activeApartmentId && /^\d{4}-\d{2}$/.test(tx.periodKey)) {
        keys.add(tx.periodKey);
      }
    }
    return Array.from(keys).sort((a, b) => b.localeCompare(a));
  }, [transactions, activeApartmentId]);

  const aptTxs = useMemo(() => {
    return transactions
      .filter((tx) => tx.apartmentId === activeApartmentId)
      .filter((tx) => (typeFilter === 'all' ? true : tx.kind === typeFilter))
      .filter((tx) => {
        if (periodFilter === 'all' || periodFilter === '3m') return true;
        if (/^\d{4}-\d{2}$/.test(periodFilter)) {
          return tx.periodKey === periodFilter;
        }
        const parts = tx.date.split('.');
        if (parts.length !== 3) return true;
        const iso = `${parts[2]}-${parts[1]}-${parts[0]}`;
        return iso >= customFrom && iso <= customTo;
      });
  }, [transactions, activeApartmentId, typeFilter, periodFilter, customFrom, customTo]);

  const yearFormatted = formatNumber(2026, { useGrouping: false });

  return (
    <div className="space-y-5 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-primary break-words">
            {format(t.payments.title, { apt: apt.id })}
          </h1>
          <p className="text-xs text-on-surface-muted mt-0.5">
            {format(t.payments.subtitle, { apt: apt.id, year: yearFormatted })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setResidentRoute('monthly-charges')}
            className="px-3.5 py-2 rounded-xl border border-outline bg-surface-card hover:bg-accent-surface text-xs font-semibold text-primary cursor-pointer"
          >
            {t.payments.byMonthBtn}
          </button>
          <button
            type="button"
            onClick={() => setResidentRoute('payment-instructions')}
            className="px-3.5 py-2 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Info className="w-3.5 h-3.5" />
            {t.payments.instructionsBtn}
          </button>
        </div>
      </div>

      {/* Summary Banner */}
      <div className="bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 grid grid-cols-1 min-[380px]:grid-cols-2 sm:grid-cols-4 gap-4 min-w-0">
        <div className="min-w-0">
          <div className="text-xs text-on-surface-muted">{t.payments.currentBalance}</div>
          <div className={`text-lg font-bold mt-0.5 tabular-nums break-words ${apt.balance > 0 ? 'text-danger' : 'text-primary'}`}>
            <bdi dir="ltr">{formatMoney(apt.balance)}</bdi>
          </div>
        </div>
        <div className="min-w-0">
          <div className="text-xs text-on-surface-muted">
            {format(t.payments.chargedYear, { year: yearFormatted })}
          </div>
          <div className="text-lg font-bold text-primary mt-0.5 tabular-nums break-words">
            <bdi dir="ltr">{formatMoney(apt.charged2026)}</bdi>
          </div>
        </div>
        <div className="min-w-0">
          <div className="text-xs text-on-surface-muted">
            {format(t.payments.paidYear, { year: yearFormatted })}
          </div>
          <div className="text-lg font-bold text-success mt-0.5 tabular-nums break-words">
            <bdi dir="ltr">{formatMoney(apt.paid2026)}</bdi>
          </div>
        </div>
        <div className="min-w-0">
          <div className="text-xs text-on-surface-muted">{t.payments.paymentStatus}</div>
          <div className="inline-flex items-center gap-1 text-xs font-semibold text-success mt-1.5 tabular-nums">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span className="break-words">{format(t.payments.paidThroughValue, { date: formatDate(apt.paidThrough) })}</span>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-surface-card border border-outline rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all', label: t.payments.filterAll },
              { id: 'payment', label: t.payments.filterPayments },
              { id: 'charge', label: t.payments.filterCharges },
              { id: 'additional', label: t.payments.filterAdditional },
            ] as const
          ).map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setTypeFilter(chip.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                typeFilter === chip.id
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface text-on-surface-muted hover:text-primary border border-outline'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-outline min-w-0">
          <Calendar className="w-4 h-4 text-on-surface-muted shrink-0" />
          <select
            value={periodFilter}
            onChange={(e) => setPeriodFilter(e.target.value as typeof periodFilter)}
            aria-label={t.common.period}
            className="max-w-full min-w-0 px-3 py-1.5 rounded-lg border border-outline bg-surface text-xs font-semibold text-primary focus:outline-none focus:border-accent"
          >
            <option value="all">{format(t.common.allPeriodsYear, { year: yearFormatted })}</option>
            {availablePeriods.map((key) => (
              <option key={key} value={key}>
                {formatMonthYear(key)}
              </option>
            ))}
            <option value="3m">{t.common.last3Months}</option>
            <option value="custom">{t.common.customDateRange}</option>
          </select>

          {periodFilter === 'custom' && (
            <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
              <input
                type="date"
                dir="ltr"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="max-w-full min-w-0 px-2.5 py-1 rounded-lg border border-outline bg-surface text-xs text-primary"
              />
              <span className="text-xs text-on-surface-muted">—</span>
              <input
                type="date"
                dir="ltr"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="max-w-full min-w-0 px-2.5 py-1 rounded-lg border border-outline bg-surface text-xs text-primary"
              />
            </div>
          )}
        </div>
      </div>

      {/* Transaction List */}
      <div className="bg-surface-card border border-outline rounded-2xl divide-y divide-outline min-w-0">
        {aptTxs.length === 0 ? (
          <div className="p-8 text-center text-sm text-on-surface-muted">
            {t.payments.emptyFiltered}
          </div>
        ) : (
          aptTxs.map((tx) => {
            const isPayment = tx.kind === 'payment';
            const txLoc = localizeTx(tx);
            return (
              <button
                key={tx.id}
                type="button"
                onClick={() => {
                  setSelectedTransactionId(tx.id);
                  setResidentRoute('transaction-details');
                }}
                className="w-full p-4 flex flex-wrap min-[380px]:flex-nowrap items-center justify-between gap-3 text-start hover:bg-surface/70 transition-colors cursor-pointer min-w-0"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-primary break-words">{txLoc.title}</span>
                    <span className="text-xs text-on-surface-muted tabular-nums font-mono">
                      <bdi dir="ltr">{tx.id}</bdi>
                    </span>
                  </div>
                  <div className="text-xs text-on-surface-muted mt-1 tabular-nums break-words">
                    {formatDate(tx.date)} · {txLoc.periodLabel} · {txLoc.method} · {txLoc.statusLabel}
                  </div>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <span
                    className={`text-sm sm:text-base font-bold tabular-nums ${
                      isPayment ? 'text-success' : 'text-primary'
                    }`}
                  >
                    <bdi dir="ltr">
                      {formatMoney(isPayment ? tx.amount : -tx.amount, { signed: true })}
                    </bdi>
                  </span>
                  <ArrowRight className="w-4 h-4 text-on-surface-muted rtl:rotate-180 shrink-0" />
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
