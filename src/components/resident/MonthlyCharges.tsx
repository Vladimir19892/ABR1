import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2, ChevronDown, ChevronUp, Loader2, Lock } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { getFinanceApartmentDetail } from '../../services/financeApi';
import { useAbr1 } from '../../store/abr1Store';
import type { FinanceApartmentDetailResponse, FinancePaymentMethod } from '../../types/abr1';
import { formatApartmentCode } from '../../utils/formatters';

export function MonthlyCharges() {
  const {
    authUser,
    canViewActiveApartmentFinances,
    transactions,
    activeApartmentId,
    financeVersion,
    handleApiUnauthorized,
    setResidentRoute,
    setSelectedTransactionId,
    setSelectedTransactionKind,
  } = useAbr1();
  const {
    t,
    format,
    formatMoney,
    formatMinorMoney,
    formatDate,
    formatMonthYear,
    localizeTx,
  } = useTranslation();

  const [detail, setDetail] = useState<FinanceApartmentDetailResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(authUser && canViewActiveApartmentFinances));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [restricted, setRestricted] = useState<boolean>(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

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
      const initialOpen: Record<string, boolean> = {};
      const periodKeys = Array.from(new Set(res.data.ledger.map((r) => r.periodKey))).sort((a, b) =>
        b.localeCompare(a)
      );
      periodKeys.slice(0, 2).forEach((k) => {
        initialOpen[k] = true;
      });
      setExpanded((prev) => (Object.keys(prev).length > 0 ? prev : initialOpen));
    } catch {
      setLoadError(t.payments.loadError);
    } finally {
      setLoading(false);
    }
  }, [activeApartmentId, authUser, canViewActiveApartmentFinances, handleApiUnauthorized, t.payments.loadError]);

  useEffect(() => {
    void loadFinance();
  }, [loadFinance, financeVersion]);

  const apiMonths = useMemo(() => {
    if (!detail) return [];
    const map = new Map<
      string,
      {
        periodKey: string;
        chargedKurus: number;
        allocatedKurus: number;
        remainingKurus: number;
        postedPaymentsKurus: number;
        items: FinanceApartmentDetailResponse['ledger'];
      }
    >();

    for (const row of detail.ledger) {
      const entry = map.get(row.periodKey) ?? {
        periodKey: row.periodKey,
        chargedKurus: 0,
        allocatedKurus: 0,
        remainingKurus: 0,
        postedPaymentsKurus: 0,
        items: [],
      };
      entry.items.push(row);
      if (row.entryType === 'charge' && row.status === 'active') {
        entry.chargedKurus += row.amountTryKurus;
        entry.allocatedKurus += row.allocatedTryKurus;
        entry.remainingKurus += row.remainingTryKurus ?? Math.max(0, row.amountTryKurus - row.allocatedTryKurus);
      } else if (row.entryType === 'payment' && row.status === 'posted') {
        entry.postedPaymentsKurus += row.amountTryKurus;
      }
      map.set(row.periodKey, entry);
    }

    return Array.from(map.values()).sort((a, b) => b.periodKey.localeCompare(a.periodKey));
  }, [detail]);

  const fallbackMonths = useMemo(() => {
    if (authUser) return [];
    const aptTxs = transactions.filter((item) => item.apartmentId === activeApartmentId);
    const map = new Map<string, { periodKey: string; periodLabel: string; items: typeof aptTxs }>();
    aptTxs.forEach((tx) => {
      const curr = map.get(tx.periodKey) ?? { periodKey: tx.periodKey, periodLabel: tx.periodLabel, items: [] };
      curr.items.push(tx);
      map.set(tx.periodKey, curr);
    });
    return Array.from(map.values()).sort((a, b) => b.periodKey.localeCompare(a.periodKey));
  }, [activeApartmentId, authUser, transactions]);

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

  const getApiRowTitle = (row: FinanceApartmentDetailResponse['ledger'][number]) => {
    if (row.entryType === 'payment') {
      return `${t.management.finances.typePayment} · ${formatMonthYear(row.periodKey)}`;
    }
    if (row.kind === 'charge') {
      return `${t.management.finances.chargeKinds.monthly_aidat} · ${formatMonthYear(row.periodKey)}`;
    }
    return row.title;
  };

  const activeAptRel =
    authUser?.apartments.find((a) => a.apartmentId === activeApartmentId) ??
    authUser?.apartments[0] ??
    null;
  const displayAptCode =
    formatApartmentCode(
      activeAptRel?.apartmentId ?? activeApartmentId,
      detail?.apartment.block ?? activeAptRel?.block ?? null,
      detail?.apartment.unitNumber ?? activeAptRel?.unitNumber ?? null
    ) || '—';

  return (
    <div className="space-y-5 min-w-0">
      <div className="flex items-center justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => setResidentRoute('payments')}
            className="inline-flex items-center gap-1.5 min-h-[44px] text-xs font-semibold text-secondary hover:text-primary mb-1 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
            {t.monthlyCharges.backToPayments}
          </button>
          <h1 className="abr1-page-title font-bold text-primary break-words">
            {format(t.monthlyCharges.title, { apt: displayAptCode })}
          </h1>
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

      <div className="space-y-3 min-w-0">
        {authUser ? (
          apiMonths.length === 0 && !loading ? (
            <div className="bg-surface-card border border-outline rounded-2xl p-8 text-center text-sm text-on-surface-muted">
              {t.payments.emptyFiltered}
            </div>
          ) : (
            apiMonths.map((m) => {
              const paidDisplayKurus = m.chargedKurus > 0 ? m.allocatedKurus : m.postedPaymentsKurus;
              const isOpen = !!expanded[m.periodKey];

              return (
                <div key={m.periodKey} className="bg-surface-card border border-outline rounded-2xl overflow-hidden min-w-0">
                  <button
                    type="button"
                    onClick={() => setExpanded((prev) => ({ ...prev, [m.periodKey]: !prev[m.periodKey] }))}
                    className="w-full p-4 sm:p-5 flex items-center justify-between gap-3 sm:gap-4 text-start hover:bg-surface/50 transition-colors cursor-pointer min-w-0"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-bold text-primary">{formatMonthYear(m.periodKey)}</span>
                        {m.remainingKurus <= 0 ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-success">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            {t.monthlyCharges.closed}
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-danger tabular-nums">
                            {format(t.monthlyCharges.debtAmount, {
                              amount: formatMinorMoney(m.remainingKurus, 'TRY'),
                            })}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-on-surface-muted mt-1 tabular-nums break-words">
                        {format(t.monthlyCharges.summaryLine, {
                          charged: formatMinorMoney(m.chargedKurus, 'TRY'),
                          paid: formatMinorMoney(paidDisplayKurus, 'TRY'),
                        })}
                      </div>
                    </div>
                    {isOpen ? (
                      <ChevronUp className="w-5 h-5 text-on-surface-muted shrink-0" />
                    ) : (
                      <ChevronDown className="w-5 h-5 text-on-surface-muted shrink-0" />
                    )}
                  </button>

                  {isOpen && (
                    <div className="border-t border-outline bg-surface/40 divide-y divide-outline min-w-0">
                      {m.items.map((item) => {
                        const isPay = item.entryType === 'payment';
                        const isInactive = item.status === 'voided' || item.status === 'reversed';
                        const methodText = isPay
                          ? t.management.finances.methods[item.method as FinancePaymentMethod] ?? item.method
                          : t.management.finances.typeCharge;
                        return (
                          <button
                            key={`${item.entryType}-${item.id}`}
                            type="button"
                            onClick={() => {
                              setSelectedTransactionId(item.id);
                              setSelectedTransactionKind(item.entryType);
                              setResidentRoute('transaction-details');
                            }}
                            className="w-full px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2 sm:gap-3 text-start hover:bg-surface transition-colors cursor-pointer min-w-0"
                          >
                            <div className="min-w-0 flex-1">
                              <div className={`text-sm font-semibold break-words ${isInactive ? 'line-through text-on-surface-muted' : 'text-primary'}`}>
                                {getApiRowTitle(item)}
                              </div>
                              <div className="text-xs text-on-surface-muted mt-0.5 tabular-nums break-words">
                                {formatDate(item.date)} · <bdi dir="ltr">{item.code}</bdi> · {methodText}
                              </div>
                            </div>
                            <div
                              className={`text-sm font-bold tabular-nums shrink-0 ${
                                isInactive
                                  ? 'line-through text-on-surface-muted'
                                  : isPay
                                  ? 'text-success'
                                  : 'text-primary'
                              }`}
                            >
                              <bdi dir="ltr">
                                {formatMinorMoney(
                                  isPay ? item.amountTryKurus : -item.amountTryKurus,
                                  'TRY',
                                  { signed: true }
                                )}
                              </bdi>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )
        ) : (
          fallbackMonths.map((m) => {
            const charged = m.items
              .filter((i) => i.kind === 'charge' || i.kind === 'additional')
              .reduce((sum, i) => sum + i.amount, 0);
            const paid = m.items
              .filter((i) => i.kind === 'payment')
              .reduce((sum, i) => sum + i.amount, 0);
            const balance = charged - paid;
            const isOpen = !!expanded[m.periodKey];

            return (
              <div key={m.periodKey} className="bg-surface-card border border-outline rounded-2xl overflow-hidden min-w-0">
                <button
                  type="button"
                  onClick={() => setExpanded((prev) => ({ ...prev, [m.periodKey]: !prev[m.periodKey] }))}
                  className="w-full p-4 sm:p-5 flex items-center justify-between gap-3 sm:gap-4 text-start hover:bg-surface/50 transition-colors cursor-pointer min-w-0"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-bold text-primary">{formatMonthYear(m.periodKey)}</span>
                      {balance <= 0 ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-success">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          {t.monthlyCharges.closed}
                        </span>
                      ) : (
                        <span className="text-xs font-semibold text-danger tabular-nums">
                          {format(t.monthlyCharges.debtAmount, { amount: formatMoney(balance) })}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-on-surface-muted mt-1 tabular-nums break-words">
                      {format(t.monthlyCharges.summaryLine, {
                        charged: formatMoney(charged),
                        paid: formatMoney(paid),
                      })}
                    </div>
                  </div>
                  {isOpen ? (
                    <ChevronUp className="w-5 h-5 text-on-surface-muted shrink-0" />
                  ) : (
                    <ChevronDown className="w-5 h-5 text-on-surface-muted shrink-0" />
                  )}
                </button>

                {isOpen && (
                  <div className="border-t border-outline bg-surface/40 divide-y divide-outline min-w-0">
                    {m.items.map((item) => {
                      const isPay = item.kind === 'payment';
                      const itemLoc = localizeTx(item);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setSelectedTransactionId(item.id);
                            setSelectedTransactionKind(isPay ? 'payment' : 'charge');
                            setResidentRoute('transaction-details');
                          }}
                          className="w-full px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2 sm:gap-3 text-start hover:bg-surface transition-colors cursor-pointer min-w-0"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-semibold text-primary break-words">{itemLoc.title}</div>
                            <div className="text-xs text-on-surface-muted mt-0.5 tabular-nums break-words">
                              {formatDate(item.date)} · {itemLoc.category} · {itemLoc.method}
                            </div>
                          </div>
                          <div className={`text-sm font-bold tabular-nums shrink-0 ${isPay ? 'text-success' : 'text-primary'}`}>
                            <bdi dir="ltr">
                              {formatMoney(isPay ? item.amount : -item.amount, { signed: true })}
                            </bdi>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
