import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowLeft, ArrowRight, Calendar, CheckCircle2, Info, Loader2, Lock } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { getFinanceApartmentDetail } from '../../services/financeApi';
import { useAbr1 } from '../../store/abr1Store';
import type { FinanceApartmentDetailResponse, FinancePaymentMethod, TransactionKind } from '../../types/abr1';
import { formatApartmentCode } from '../../utils/formatters';

export function MyPayments() {
  const {
    authUser,
    canViewActiveApartmentFinances,
    apartments,
    activeApartmentId,
    transactions,
    financeVersion,
    handleApiUnauthorized,
    setSelectedTransactionId,
    setSelectedTransactionKind,
    setResidentRoute,
  } = useAbr1();

  const {
    t,
    format,
    formatMoney,
    formatMinorMoney,
    formatRate,
    formatDate,
    formatMonthYear,
    formatNumber,
    localizeTx,
  } = useTranslation();

  const demoApt = !authUser
    ? (apartments.find((a) => a.id === activeApartmentId) ?? apartments[0])
    : null;

  const [detail, setDetail] = useState<FinanceApartmentDetailResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(authUser && canViewActiveApartmentFinances));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [restricted, setRestricted] = useState<boolean>(false);

  const [typeFilter, setTypeFilter] = useState<'all' | TransactionKind>('all');
  const [periodFilter, setPeriodFilter] = useState<string>('all');
  const [customFrom, setCustomFrom] = useState('2026-01-01');
  const [customTo, setCustomTo] = useState('2026-12-31');

  const loadFinance = useCallback(async () => {
    if (!authUser) {
      setLoading(false);
      setLoadError(null);
      return;
    }
    if (!canViewActiveApartmentFinances) {
      setLoading(false);
      setLoadError(null);
      setRestricted(true);
      return;
    }
    setLoading(true);
    setLoadError(null);
    setRestricted(false);
    try {
      const res = await getFinanceApartmentDetail(activeApartmentId);
      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        if (res.status === 403) {
          setRestricted(true);
          return;
        }
        setLoadError(res.message || t.payments.loadError);
        return;
      }
      setDetail(res.data);
    } catch {
      setLoadError(t.payments.loadError);
    } finally {
      setLoading(false);
    }
  }, [activeApartmentId, authUser, canViewActiveApartmentFinances, handleApiUnauthorized, t.payments.loadError]);

  useEffect(() => {
    void loadFinance();
  }, [loadFinance, financeVersion]);

  const availablePeriods = useMemo(() => {
    const keys = new Set<string>();
    if (authUser && detail) {
      for (const row of detail.ledger) {
        if (/^\d{4}-\d{2}$/.test(row.periodKey)) keys.add(row.periodKey);
      }
    } else if (!authUser) {
      for (const tx of transactions) {
        if (tx.apartmentId === activeApartmentId && /^\d{4}-\d{2}$/.test(tx.periodKey)) {
          keys.add(tx.periodKey);
        }
      }
    }
    return Array.from(keys).sort((a, b) => b.localeCompare(a));
  }, [activeApartmentId, authUser, detail, transactions]);

  const threeMonthsAgoIso = useMemo(() => {
    const d = new Date();
    d.setUTCMonth(d.getUTCMonth() - 3);
    return d.toISOString().slice(0, 10);
  }, []);

  const filteredApiRows = useMemo(() => {
    if (!detail) return [];
    return detail.ledger
      .filter((row) => (typeFilter === 'all' ? true : row.kind === typeFilter))
      .filter((row) => {
        if (periodFilter === 'all') return true;
        if (periodFilter === '3m') return row.date >= threeMonthsAgoIso;
        if (/^\d{4}-\d{2}$/.test(periodFilter)) return row.periodKey === periodFilter;
        return row.date >= customFrom && row.date <= customTo;
      });
  }, [customFrom, customTo, detail, periodFilter, threeMonthsAgoIso, typeFilter]);

  const fallbackTxs = useMemo(() => {
    if (authUser) return [];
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
  }, [activeApartmentId, authUser, customFrom, customTo, periodFilter, transactions, typeFilter]);

  if (authUser && (!canViewActiveApartmentFinances || restricted)) {
    return (
      <div className="max-w-2xl mx-auto space-y-5 min-w-0">
        <button
          type="button"
          onClick={() => setResidentRoute('home')}
          className="inline-flex items-center gap-1.5 min-h-[44px] text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
          {t.common.back}
        </button>
        <div className="bg-surface-card border border-outline rounded-2xl p-6 flex items-start gap-3">
          <Lock className="w-5 h-5 text-warning-text shrink-0 mt-0.5" />
          <div>
            <h1 className="text-base font-bold text-primary">{t.payments.financeRestrictedTitle}</h1>
            <p className="text-xs text-on-surface-muted mt-1 leading-relaxed">
              {t.payments.financeRestrictedBody}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const activeAptRel =
    authUser?.apartments.find((a) => a.apartmentId === activeApartmentId) ??
    authUser?.apartments[0] ??
    null;
  const finApt = detail?.apartment ?? null;
  const displayAptId =
    formatApartmentCode(
      authUser ? (activeAptRel?.apartmentId ?? activeApartmentId) : (demoApt?.id ?? 'A-8'),
      finApt?.block ?? activeAptRel?.block ?? demoApt?.block ?? null,
      finApt?.unitNumber ?? activeAptRel?.unitNumber ?? null
    ) || '—';
  const balanceTry = authUser ? (finApt ? finApt.balanceKurus / 100 : 0) : (demoApt?.balance ?? 0);
  const chargedYearTry = authUser
    ? (finApt ? finApt.chargedYearKurus / 100 : 0)
    : (demoApt?.charged2026 ?? 0);
  const paidYearTry = authUser
    ? (finApt ? finApt.paidYearKurus / 100 : 0)
    : (demoApt?.paid2026 ?? 0);
  const paidThroughDate = authUser
    ? finApt?.lastPaymentDate
      ? formatDate(finApt.lastPaymentDate)
      : '—'
    : demoApt
    ? formatDate(demoApt.paidThrough)
    : '—';

  const yearFormatted = formatNumber(2026, { useGrouping: false });

  const getApiRowTitle = (row: FinanceApartmentDetailResponse['ledger'][number]) => {
    if (row.entryType === 'payment') {
      return `${t.management.finances.typePayment} · ${formatMonthYear(row.periodKey)}`;
    }
    if (row.kind === 'charge') {
      return `${t.management.finances.chargeKinds.monthly_aidat} · ${formatMonthYear(row.periodKey)}`;
    }
    return row.title;
  };

  return (
    <div className="space-y-5 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="abr1-page-title font-bold text-primary break-words">
            {format(t.payments.title, { apt: displayAptId })}
          </h1>
          <p className="text-xs text-on-surface-muted mt-0.5">
            {format(t.payments.subtitle, { apt: displayAptId, year: yearFormatted })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setResidentRoute('monthly-charges')}
            className="px-3.5 py-2 rounded-xl border border-outline bg-surface-card hover:bg-accent-surface text-xs font-semibold text-primary cursor-pointer abr1-touch-chip"
          >
            {t.payments.byMonthBtn}
          </button>
          <button
            type="button"
            onClick={() => setResidentRoute('payment-instructions')}
            className="px-3.5 py-2 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer abr1-touch-chip"
          >
            <Info className="w-3.5 h-3.5" />
            {t.payments.instructionsBtn}
          </button>
        </div>
      </div>

      {authUser && loading && !detail && (
        <div className="p-6 bg-surface-card border border-outline rounded-2xl flex items-center justify-center gap-2 text-xs text-on-surface-muted">
          <Loader2 className="w-4 h-4 animate-spin text-secondary shrink-0" />
          <span>{t.payments.loading}</span>
        </div>
      )}

      {authUser && loadError && (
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
            onClick={() => void loadFinance()}
            className="self-start sm:self-center px-3.5 py-2 rounded-xl bg-surface-card border border-danger/30 font-semibold text-danger cursor-pointer abr1-touch-chip shrink-0"
          >
            {t.payments.retryBtn}
          </button>
        </div>
      )}

      {/* Summary Banner */}
      <div className="bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 grid grid-cols-1 min-[380px]:grid-cols-2 sm:grid-cols-4 gap-4 min-w-0">
        <div className="min-w-0">
          <div className="text-xs text-on-surface-muted">{t.payments.currentBalance}</div>
          <div className={`text-lg font-bold mt-0.5 tabular-nums break-words ${balanceTry > 0 ? 'text-danger' : 'text-primary'}`}>
            <bdi dir="ltr">{formatMoney(balanceTry)}</bdi>
          </div>
        </div>
        <div className="min-w-0">
          <div className="text-xs text-on-surface-muted">
            {format(t.payments.chargedYear, { year: yearFormatted })}
          </div>
          <div className="text-lg font-bold text-primary mt-0.5 tabular-nums break-words">
            <bdi dir="ltr">{formatMoney(chargedYearTry)}</bdi>
          </div>
        </div>
        <div className="min-w-0">
          <div className="text-xs text-on-surface-muted">
            {format(t.payments.paidYear, { year: yearFormatted })}
          </div>
          <div className="text-lg font-bold text-success mt-0.5 tabular-nums break-words">
            <bdi dir="ltr">{formatMoney(paidYearTry)}</bdi>
          </div>
        </div>
        <div className="min-w-0">
          <div className="text-xs text-on-surface-muted">{t.payments.paymentStatus}</div>
          <div className="inline-flex items-center gap-1 text-xs font-semibold text-success mt-1.5 tabular-nums">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span className="break-words">{format(t.payments.paidThroughValue, { date: paidThroughDate })}</span>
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
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer abr1-touch-chip ${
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
            onChange={(e) => setPeriodFilter(e.target.value)}
            aria-label={t.common.period}
            className="max-w-full min-w-0 px-3 py-1.5 rounded-lg border border-outline bg-surface text-xs font-semibold text-primary focus:outline-none focus:border-accent abr1-touch-chip"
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
        {authUser ? (
          filteredApiRows.length === 0 ? (
            <div className="p-8 text-center text-sm text-on-surface-muted">{t.payments.emptyFiltered}</div>
          ) : (
            filteredApiRows.map((row) => {
              const isPayment = row.entryType === 'payment';
              const isInactive = row.status === 'voided' || row.status === 'reversed';
              const methodText = isPayment
                ? t.management.finances.methods[row.method as FinancePaymentMethod] ?? row.method
                : t.management.finances.typeCharge;
              const badgeKey =
                row.derivedState in t.management.finances.statusLabels
                  ? (row.derivedState as keyof typeof t.management.finances.statusLabels)
                  : (row.status as keyof typeof t.management.finances.statusLabels);
              const statusText = t.management.finances.statusLabels[badgeKey] ?? row.status;

              return (
                <button
                  key={`${row.entryType}-${row.id}`}
                  type="button"
                  onClick={() => {
                    setSelectedTransactionId(row.id);
                    setSelectedTransactionKind(row.entryType);
                    setResidentRoute('transaction-details');
                  }}
                  className="w-full p-4 flex flex-wrap min-[380px]:flex-nowrap items-center justify-between gap-3 text-start hover:bg-surface/70 transition-colors cursor-pointer min-w-0"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`text-sm font-bold break-words ${isInactive ? 'line-through text-on-surface-muted' : 'text-primary'}`}>
                        {getApiRowTitle(row)}
                      </span>
                      <span className="text-xs text-on-surface-muted tabular-nums font-mono">
                        <bdi dir="ltr">{row.code}</bdi>
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                          isInactive
                            ? 'bg-danger-surface text-danger'
                            : row.derivedState === 'paid'
                            ? 'bg-success-surface text-success'
                            : 'bg-surface text-on-surface-muted border border-outline'
                        }`}
                      >
                        {statusText}
                      </span>
                    </div>
                    <div className="text-xs text-on-surface-muted mt-1 tabular-nums break-words">
                      {formatDate(row.date)} · {formatMonthYear(row.periodKey)} · {methodText}
                    </div>
                    {row.originalCurrency !== 'TRY' && (
                      <div className="text-[11px] text-on-surface-muted mt-0.5 tabular-nums">
                        <bdi dir="ltr">
                          {format(t.payments.originalAndTry, {
                            original: formatMinorMoney(row.originalAmountMinor, row.originalCurrency),
                            rate: formatRate(row.exchangeRateMicros),
                            tryAmount: formatMinorMoney(row.amountTryKurus, 'TRY'),
                          })}
                        </bdi>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span
                      className={`text-sm sm:text-base font-bold tabular-nums ${
                        isInactive
                          ? 'line-through text-on-surface-muted'
                          : isPayment
                          ? 'text-success'
                          : 'text-primary'
                      }`}
                    >
                      <bdi dir="ltr">
                        {formatMinorMoney(
                          isPayment ? row.amountTryKurus : -row.amountTryKurus,
                          'TRY',
                          { signed: true }
                        )}
                      </bdi>
                    </span>
                    <ArrowRight className="w-4 h-4 text-on-surface-muted rtl:rotate-180 shrink-0" />
                  </div>
                </button>
              );
            })
          )
        ) : fallbackTxs.length === 0 ? (
          <div className="p-8 text-center text-sm text-on-surface-muted">{t.payments.emptyFiltered}</div>
        ) : (
          fallbackTxs.map((tx) => {
            const isPayment = tx.kind === 'payment';
            const txLoc = localizeTx(tx);
            return (
              <button
                key={tx.id}
                type="button"
                onClick={() => {
                  setSelectedTransactionId(tx.id);
                  setSelectedTransactionKind(isPayment ? 'payment' : 'charge');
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
