import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  FileText,
  Info,
  Loader2,
  Lock,
  Megaphone,
  MessageSquare,
  PlusCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from '../../i18n/useTranslation';
import { getFinanceApartmentDetail } from '../../services/financeApi';
import { useAbr1 } from '../../store/abr1Store';
import type { FinanceApartmentDetailResponse, FinancePaymentMethod } from '../../types/abr1';
import { formatApartmentCode } from '../../utils/formatters';

export function ResidentHome() {
  const {
    authUser,
    canViewActiveApartmentFinances,
    apartments,
    activeApartmentId,
    transactions,
    announcements,
    liveAnnouncements,
    announcementsLoading,
    serviceDeskRequests,
    financeVersion,
    handleApiUnauthorized,
    setResidentRoute,
    setSelectedTransactionId,
    setSelectedTransactionKind,
    setSelectedAnnouncementId,
    setSelectedRequestId,
  } = useAbr1();

  const {
    t,
    format,
    formatMoney,
    formatMinorMoney,
    formatDate,
    formatMonthYear,
    formatNumber,
    tDomain,
    localizeTx,
    localizeAnn,
  } = useTranslation();

  const demoApt = !authUser
    ? (apartments.find((a) => a.id === activeApartmentId) ?? apartments[0])
    : null;

  const [financeDetail, setFinanceDetail] = useState<FinanceApartmentDetailResponse | null>(null);
  const [financeLoading, setFinanceLoading] = useState<boolean>(
    Boolean(authUser && canViewActiveApartmentFinances)
  );
  const [financeError, setFinanceError] = useState<string | null>(null);
  const [financeRestricted, setFinanceRestricted] = useState<boolean>(false);

  const loadFinance = useCallback(async () => {
    if (!authUser || !canViewActiveApartmentFinances) {
      setFinanceLoading(false);
      setFinanceError(null);
      setFinanceDetail(null);
      return;
    }
    setFinanceLoading(true);
    setFinanceError(null);
    setFinanceRestricted(false);
    try {
      const res = await getFinanceApartmentDetail(activeApartmentId);
      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        if (res.status === 403) {
          setFinanceRestricted(true);
          return;
        }
        setFinanceError(res.message || t.payments.loadError);
        return;
      }
      setFinanceDetail(res.data);
    } catch {
      setFinanceError(t.payments.loadError);
    } finally {
      setFinanceLoading(false);
    }
  }, [
    activeApartmentId,
    authUser,
    canViewActiveApartmentFinances,
    handleApiUnauthorized,
    t.payments.loadError,
  ]);

  useEffect(() => {
    void loadFinance();
  }, [loadFinance, financeVersion]);

  const primaryApt =
    authUser?.apartments.find((a) => a.apartmentId === activeApartmentId) ??
    authUser?.apartments[0] ??
    null;
  const finApt = financeDetail?.apartment ?? null;
  const displayAptId =
    formatApartmentCode(
      authUser ? (primaryApt?.apartmentId ?? activeApartmentId) : (demoApt?.id ?? 'A-8'),
      finApt?.block ?? primaryApt?.block ?? demoApt?.block ?? null,
      finApt?.unitNumber ?? primaryApt?.unitNumber ?? null
    ) || '—';
  const displayBlock: 'A' | 'B' | null = authUser
    ? (finApt?.block ?? primaryApt?.block ?? null)
    : (demoApt?.block ?? 'A');
  const displayFloor: number | null = authUser
    ? (finApt?.floor ?? primaryApt?.floor ?? null)
    : (demoApt?.floor ?? null);
  const displayLayout: string | null = authUser
    ? (finApt?.layout ?? primaryApt?.layout ?? null)
    : (demoApt?.layout ?? null);
  const showFinanceSections = canViewActiveApartmentFinances && !financeRestricted;

  const fallbackTransactions = !authUser
    ? transactions.filter((tx) => tx.apartmentId === activeApartmentId).slice(0, 4)
    : [];

  const visibleDemoAnnouncements = !authUser
    ? announcements.filter(
        (a) =>
          a.status === 'Опубликовано' &&
          (a.audience === 'Все жильцы' || (displayBlock ? a.audience === `Блок ${displayBlock}` : false))
      )
    : [];
  const visibleLiveAnnouncements = authUser
    ? liveAnnouncements.filter(
        (a) =>
          a.status === 'published' &&
          (a.audience === 'all' || (displayBlock ? a.audience === displayBlock : true))
      )
    : [];
  const latestAnn = !authUser ? visibleDemoAnnouncements[0] : null;
  const latestAnnLoc = latestAnn ? localizeAnn(latestAnn) : null;
  const latestLiveAnn = authUser ? visibleLiveAnnouncements[0] ?? null : null;

  const activeAptRequests = serviceDeskRequests.filter(
    (r) => r.status !== 'CLOSED' && r.status !== 'CANCELLED'
  );

  const balanceTry = authUser ? (finApt ? finApt.balanceKurus / 100 : 0) : (demoApt?.balance ?? 0);
  const chargedYearTry = authUser
    ? (finApt ? finApt.chargedYearKurus / 100 : 0)
    : (demoApt?.charged2026 ?? 0);
  const paidYearTry = authUser
    ? (finApt ? finApt.paidYearKurus / 100 : 0)
    : (demoApt?.paid2026 ?? 0);
  const monthlyAidatTry = authUser
    ? (finApt ? finApt.defaultAidatKurus / 100 : null)
    : (demoApt?.monthlyAidat ?? 2400);

  const nextUnpaidChargeDueDate = authUser
    ? (financeDetail?.charges
        .filter((c) => c.status === 'active' && c.remainingTryKurus > 0)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0]?.dueDate ?? null)
    : (demoApt?.nextPaymentDate ?? null);

  const hasDebt = balanceTry > 0;
  const hasOverpayment = balanceTry < 0;
  const paidThroughText = authUser
    ? finApt?.lastPaymentDate
      ? formatDate(finApt.lastPaymentDate)
      : '—'
    : demoApt
    ? formatDate(demoApt.paidThrough)
    : '—';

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
    <div className="space-y-6 min-w-0">
      {/* Greeting & Apartment Scope */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 min-w-0">
        <div className="min-w-0">
          <h1 className="abr1-page-title font-bold text-primary break-words">
            {format(t.home.aptHeader, {
              apt: displayAptId,
              name: authUser?.legalOriginalName ?? demoApt?.ownerName ?? '',
            })}
          </h1>
          <p className="text-xs sm:text-sm text-on-surface-muted mt-0.5 tabular-nums break-words">
            {format(t.home.aptMeta, {
              block: displayBlock ?? '—',
              floor: displayFloor !== null && displayFloor !== undefined ? formatNumber(displayFloor) : '—',
              layout: displayLayout || '—',
              occupancy: primaryApt
                ? t.management.residents.relationshipLabels[primaryApt.relationshipType]
                : demoApt
                ? tDomain('occupancy', demoApt.occupancy)
                : '—',
            })}
          </p>
        </div>
        {activeAptRequests.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setSelectedRequestId(activeAptRequests[0].id);
              setResidentRoute('request-details');
            }}
            className="self-start max-w-full inline-flex flex-wrap items-center gap-1.5 px-3 py-1.5 rounded-lg bg-warning-surface text-warning-text text-xs font-semibold text-start hover:opacity-90 transition-opacity cursor-pointer abr1-touch-chip"
          >
            <span className="tabular-nums">
              {t.home.activeRequestPill}{' '}
              <bdi dir="ltr">{activeAptRequests[0].requestCode}</bdi>
            </span>
            <span>· {t.serviceDesk.statuses[activeAptRequests[0].status]}</span>
            <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180 shrink-0" />
          </button>
        )}
      </div>

      {authUser && showFinanceSections && financeLoading && !financeDetail && (
        <div className="p-5 bg-surface-card border border-outline rounded-2xl flex items-center justify-center gap-2 text-xs text-on-surface-muted">
          <Loader2 className="w-4 h-4 animate-spin text-secondary shrink-0" />
          <span>{t.payments.loading}</span>
        </div>
      )}

      {authUser && showFinanceSections && financeError && (
        <div
          className="p-4 rounded-2xl bg-danger-surface/60 border border-danger/30 text-danger text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
          role="alert"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="break-words">{financeError}</span>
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

      {/* Main Balance Hero + Quick Stats */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-w-0">
        {showFinanceSections ? (
          <section className="lg:col-span-7 bg-primary text-on-primary rounded-2xl p-4 sm:p-6 flex flex-col justify-between shadow-sm min-w-0">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-white/75">{t.home.balanceTitle}</span>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold ${
                    hasDebt ? 'bg-danger-surface text-danger' : 'bg-success-surface text-success'
                  }`}
                >
                  {hasDebt ? (
                    <AlertTriangle className="w-3.5 h-3.5" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  {hasDebt ? t.home.hasDebt : hasOverpayment ? t.home.overpayment : t.home.noDebt}
                </span>
              </div>

              <div className="mt-3 abr1-kpi-hero font-bold tracking-tight text-white tabular-nums">
                <bdi dir="ltr">{formatMoney(Math.abs(balanceTry))}</bdi>
              </div>

              <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-3 pt-4 border-t border-white/15 text-xs">
                <div>
                  <div className="text-white/65">{t.home.paidThrough}</div>
                  <div className="font-semibold text-white mt-0.5 tabular-nums">{paidThroughText}</div>
                </div>
                <div>
                  <div className="text-white/65">{t.home.nextPayment}</div>
                  <div className="font-semibold text-white mt-0.5 tabular-nums">
                    {nextUnpaidChargeDueDate ? formatDate(nextUnpaidChargeDueDate) : '—'}
                  </div>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <div className="text-white/65">{t.home.aidatRate}</div>
                  <div className="font-semibold text-white mt-0.5 tabular-nums">
                    <bdi dir="ltr">{monthlyAidatTry !== null ? formatMoney(monthlyAidatTry) : '—'}</bdi>{' '}
                    {t.common.perMonth}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setResidentRoute('payment-instructions')}
                className="px-4 py-2.5 rounded-xl bg-accent hover:bg-accent/90 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer abr1-touch-chip"
              >
                <Info className="w-4 h-4" />
                {t.home.howToPay}
              </button>
              <button
                type="button"
                onClick={() => setResidentRoute('monthly-charges')}
                className="px-4 py-2.5 rounded-xl bg-white/12 hover:bg-white/20 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer abr1-touch-chip"
              >
                <CalendarClock className="w-4 h-4" />
                {t.home.monthlyChargesBtn}
              </button>
            </div>
          </section>
        ) : (
          <section className="lg:col-span-7 bg-surface-card border border-outline rounded-2xl p-5 flex items-start gap-3 min-w-0">
            <Lock className="w-5 h-5 text-warning-text shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-primary">{t.payments.financeRestrictedTitle}</h2>
              <p className="text-xs text-on-surface-muted mt-1 leading-relaxed">
                {t.payments.financeRestrictedBody}
              </p>
            </div>
          </section>
        )}

        {/* Right column: 3-col Quick Stats + Quick Actions */}
        <div className="lg:col-span-5 flex flex-col gap-4 min-w-0">
          {showFinanceSections && (
            <div className="grid grid-cols-1 min-[420px]:grid-cols-3 gap-2.5 min-w-0">
              <div className="bg-surface-card border border-outline rounded-xl p-3 sm:p-3.5 min-w-0">
                <div className="text-[11px] font-medium text-on-surface-muted truncate">{t.home.charged}</div>
                <div className="text-sm sm:text-base font-bold text-primary mt-1 tabular-nums break-words">
                  <bdi dir="ltr">{formatMoney(chargedYearTry)}</bdi>
                </div>
                <div className="text-[11px] text-on-surface-muted mt-0.5">
                  {format(t.common.yearLabel, { year: formatNumber(2026, { useGrouping: false }) })}
                </div>
              </div>
              <div className="bg-surface-card border border-outline rounded-xl p-3 sm:p-3.5 min-w-0">
                <div className="text-[11px] font-medium text-on-surface-muted truncate">{t.home.paid}</div>
                <div className="text-sm sm:text-base font-bold text-success mt-1 tabular-nums break-words">
                  <bdi dir="ltr">{formatMoney(paidYearTry)}</bdi>
                </div>
                <div className="text-[11px] text-on-surface-muted mt-0.5">
                  {format(t.common.yearLabel, { year: formatNumber(2026, { useGrouping: false }) })}
                </div>
              </div>
              <div className="bg-surface-card border border-outline rounded-xl p-3 sm:p-3.5 min-w-0">
                <div className="text-[11px] font-medium text-on-surface-muted truncate">{t.home.remaining}</div>
                <div
                  className={`text-sm sm:text-base font-bold mt-1 tabular-nums break-words ${
                    hasDebt ? 'text-danger' : 'text-primary'
                  }`}
                >
                  <bdi dir="ltr">{formatMoney(balanceTry)}</bdi>
                </div>
                <div className="text-[11px] text-on-surface-muted mt-0.5">
                  {hasDebt ? t.home.statusDue : t.home.statusClosed}
                </div>
              </div>
            </div>
          )}

          <div className="bg-surface-card border border-outline rounded-2xl p-4 flex-1 min-w-0">
            <h2 className="text-xs font-bold uppercase tracking-wider text-on-surface-muted mb-3">
              {t.home.quickActions}
            </h2>
            <div className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-2.5">
              {showFinanceSections && (
                <button
                  type="button"
                  onClick={() => setResidentRoute('payments')}
                  className="p-3 rounded-xl bg-surface hover:bg-accent-surface border border-outline text-start transition-colors cursor-pointer flex items-center gap-2 min-w-0 min-h-[44px]"
                >
                  <CreditCard className="w-4 h-4 text-secondary shrink-0" />
                  <span className="text-xs font-semibold text-primary break-words min-w-0">{t.home.myPayments}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setResidentRoute('create-request')}
                className="p-3 rounded-xl bg-surface hover:bg-accent-surface border border-outline text-start transition-colors cursor-pointer flex items-center gap-2 min-w-0 min-h-[44px]"
              >
                <PlusCircle className="w-4 h-4 text-accent shrink-0" />
                <span className="text-xs font-semibold text-primary break-words min-w-0">{t.home.createRequest}</span>
              </button>
              <button
                type="button"
                onClick={() => setResidentRoute('documents')}
                className="p-3 rounded-xl bg-surface hover:bg-accent-surface border border-outline text-start transition-colors cursor-pointer flex items-center gap-2 min-w-0 min-h-[44px]"
              >
                <FileText className="w-4 h-4 text-secondary shrink-0" />
                <span className="text-xs font-semibold text-primary break-words min-w-0">{t.home.documents}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (activeAptRequests[0]) {
                    setSelectedRequestId(activeAptRequests[0].id);
                    setResidentRoute('request-details');
                  } else {
                    setResidentRoute('create-request');
                  }
                }}
                className="p-3 rounded-xl bg-surface hover:bg-accent-surface border border-outline text-start transition-colors cursor-pointer flex items-center gap-2 min-w-0 min-h-[44px]"
              >
                <MessageSquare className="w-4 h-4 text-accent shrink-0" />
                <span className="text-xs font-semibold text-primary break-words min-w-0">{t.home.contactManager}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Latest Transactions & Latest Announcement */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-w-0">
        {showFinanceSections && (
          <section className="lg:col-span-7 bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h2 className="abr1-section-title font-bold text-primary">{t.home.latestTransactions}</h2>
              <button
                type="button"
                onClick={() => setResidentRoute('payments')}
                className="text-xs font-semibold text-secondary hover:text-primary inline-flex items-center gap-1 cursor-pointer shrink-0 min-h-[44px]"
              >
                {t.home.allTransactions}
                <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
              </button>
            </div>

            {authUser ? (
              <div className="divide-y divide-outline">
                {(financeDetail?.ledger ?? []).length === 0 ? (
                  <p className="text-xs text-on-surface-muted py-4">{t.payments.emptyFiltered}</p>
                ) : (
                  (financeDetail?.ledger ?? []).slice(0, 4).map((row) => {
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
                        className="w-full py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-start hover:bg-surface/60 rounded-lg px-2 transition-colors cursor-pointer min-w-0"
                      >
                        <div className="min-w-0 flex-1">
                          <div className={`text-sm font-semibold truncate ${isInactive ? 'line-through text-on-surface-muted' : 'text-primary'}`}>
                            {getApiRowTitle(row)}
                          </div>
                          <div className="text-xs text-on-surface-muted mt-0.5 tabular-nums truncate">
                            {formatDate(row.date)} · {methodText} · {statusText}
                          </div>
                        </div>
                        <div
                          className={`text-sm font-bold tabular-nums shrink-0 ${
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
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            ) : (
              <div className="divide-y divide-outline">
                {fallbackTransactions.map((tx) => {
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
                      className="w-full py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-start hover:bg-surface/60 rounded-lg px-2 transition-colors cursor-pointer min-w-0"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-primary truncate">{txLoc.title}</div>
                        <div className="text-xs text-on-surface-muted mt-0.5 tabular-nums truncate">
                          {formatDate(tx.date)} · {txLoc.method} · {txLoc.statusLabel}
                        </div>
                      </div>
                      <div
                        className={`text-sm font-bold tabular-nums shrink-0 ${
                          isPayment ? 'text-success' : 'text-primary'
                        }`}
                      >
                        <bdi dir="ltr">
                          {formatMoney(isPayment ? tx.amount : -tx.amount, { signed: true })}
                        </bdi>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Latest Announcement */}
        <section className={`${showFinanceSections ? 'lg:col-span-5' : 'lg:col-span-12'} bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 flex flex-col justify-between min-w-0`}>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h2 className="abr1-section-title font-bold text-primary">{t.home.announcements}</h2>
              <button
                type="button"
                onClick={() => setResidentRoute('announcements')}
                className="text-xs font-semibold text-secondary hover:text-primary inline-flex items-center gap-1 cursor-pointer shrink-0 min-h-[44px]"
              >
                {t.home.allNews}
                <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
              </button>
            </div>

            {authUser ? (
              announcementsLoading && !latestLiveAnn ? (
                <div className="p-4 flex items-center gap-2 text-xs text-on-surface-muted">
                  <Loader2 className="w-4 h-4 animate-spin text-secondary shrink-0" />
                  <span>{t.announcements.loading}</span>
                </div>
              ) : latestLiveAnn ? (
                <div className="p-4 rounded-xl bg-surface border border-outline min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-muted tabular-nums">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-secondary min-w-0">
                      <Megaphone className="w-3.5 h-3.5 text-accent shrink-0" />
                      <span className="truncate">
                        {tDomain('announcementCategory', latestLiveAnn.category)} ·{' '}
                        {t.management.announcementsCenter.audienceLabels[latestLiveAnn.audience]}
                      </span>
                    </span>
                    <span className="shrink-0">
                      {formatDate(latestLiveAnn.publishedAt || latestLiveAnn.createdAt)}
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-primary mt-2 break-words">{latestLiveAnn.title}</h3>
                  <p className="text-xs text-on-surface-muted mt-1.5 leading-relaxed line-clamp-3">
                    {latestLiveAnn.summary}
                  </p>
                  {latestLiveAnn.workWindow && (
                    <p className="text-xs font-semibold text-primary mt-2.5 tabular-nums">
                      {t.home.workTimePrefix} {latestLiveAnn.workWindow}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-sm text-on-surface-muted">{t.home.noAnnouncements}</p>
              )
            ) : latestAnn && latestAnnLoc ? (
              <div className="p-4 rounded-xl bg-surface border border-outline min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-muted tabular-nums">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-secondary min-w-0">
                    <Megaphone className="w-3.5 h-3.5 text-accent shrink-0" />
                    <span className="truncate">{latestAnnLoc.category} · {latestAnnLoc.audience}</span>
                  </span>
                  <span className="shrink-0">{formatDate(latestAnn.date)}</span>
                </div>
                <h3 className="text-sm font-bold text-primary mt-2 break-words">{latestAnnLoc.title}</h3>
                <p className="text-xs text-on-surface-muted mt-1.5 leading-relaxed line-clamp-3">
                  {latestAnnLoc.summary}
                </p>
                {latestAnnLoc.workWindow && (
                  <p className="text-xs font-semibold text-primary mt-2.5 tabular-nums">
                    {t.home.workTimePrefix} {latestAnnLoc.workWindow}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-sm text-on-surface-muted">{t.home.noAnnouncements}</p>
            )}
          </div>

          {(latestLiveAnn || latestAnn) && (
            <button
              type="button"
              onClick={() => {
                setSelectedAnnouncementId(latestLiveAnn ? latestLiveAnn.id : latestAnn!.id);
                setResidentRoute('announcement-details');
              }}
              className="mt-4 w-full py-2.5 px-4 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              {t.home.readMore}
              <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
            </button>
          )}
        </section>
      </div>
    </div>
  );
}
