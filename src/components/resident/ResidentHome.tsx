import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  FileText,
  Info,
  Megaphone,
  MessageSquare,
  PlusCircle,
  AlertTriangle,
} from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';

export function ResidentHome() {
  const {
    authUser,
    canViewActiveApartmentFinances,
    apartments,
    activeApartmentId,
    transactions,
    announcements,
    serviceDeskRequests,
    setResidentRoute,
    setSelectedTransactionId,
    setSelectedAnnouncementId,
    setSelectedRequestId,
  } = useAbr1();

  const {
    t,
    format,
    formatMoney,
    formatDate,
    formatNumber,
    tDomain,
    localizeTx,
    localizeAnn,
  } = useTranslation();

  const apt = apartments.find((a) => a.id === activeApartmentId) ?? apartments[0];

  const aptTransactions = transactions
    .filter((tx) => tx.apartmentId === activeApartmentId)
    .slice(0, 4);

  const visibleAnnouncements = announcements.filter(
    (a) => a.status === 'Опубликовано' && (a.audience === 'Все жильцы' || a.audience === `Блок ${apt.block}`)
  );
  const latestAnn = visibleAnnouncements[0];
  const latestAnnLoc = latestAnn ? localizeAnn(latestAnn) : null;

  const activeAptRequests = serviceDeskRequests.filter(
    (r) => r.status !== 'CLOSED' && r.status !== 'CANCELLED'
  );

  const hasDebt = apt.balance > 0;
  const hasOverpayment = apt.balance < 0;

  return (
    <div className="space-y-6 min-w-0">
      {/* Greeting & Apartment Scope */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 min-w-0">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-primary break-words">
            {format(t.home.aptHeader, {
              apt: apt.id,
              name: authUser?.legalOriginalName ?? apt.ownerName,
            })}
          </h1>
          <p className="text-xs sm:text-sm text-on-surface-muted mt-0.5 tabular-nums break-words">
            {format(t.home.aptMeta, {
              block: apt.block,
              floor: formatNumber(apt.floor),
              layout: apt.layout,
              occupancy: tDomain('occupancy', apt.occupancy),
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
            className="self-start max-w-full inline-flex flex-wrap items-center gap-1.5 px-3 py-1.5 rounded-lg bg-warning-surface text-warning-text text-xs font-semibold text-start hover:opacity-90 transition-opacity cursor-pointer"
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

      {/* Main Balance Hero + Quick Stats */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-w-0">
        {canViewActiveApartmentFinances && (
          <section className="lg:col-span-7 bg-primary text-on-primary rounded-2xl p-4 sm:p-6 flex flex-col justify-between shadow-sm min-w-0">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-white/75">{t.home.balanceTitle}</span>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold ${
                    hasDebt
                      ? 'bg-danger-surface text-danger'
                      : 'bg-success-surface text-success'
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

              <div className="mt-3 text-3xl sm:text-4xl font-bold tracking-tight text-white tabular-nums">
                <bdi dir="ltr">{formatMoney(Math.abs(apt.balance))}</bdi>
              </div>

              <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-3 pt-4 border-t border-white/15 text-xs">
                <div>
                  <div className="text-white/65">{t.home.paidThrough}</div>
                  <div className="font-semibold text-white mt-0.5 tabular-nums">
                    {formatDate(apt.paidThrough)}
                  </div>
                </div>
                <div>
                  <div className="text-white/65">{t.home.nextPayment}</div>
                  <div className="font-semibold text-white mt-0.5 tabular-nums">
                    {formatDate(apt.nextPaymentDate)}
                  </div>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <div className="text-white/65">{t.home.aidatRate}</div>
                  <div className="font-semibold text-white mt-0.5 tabular-nums">
                    <bdi dir="ltr">{formatMoney(apt.monthlyAidat)}</bdi> {t.common.perMonth}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setResidentRoute('payment-instructions')}
                className="px-4 py-2.5 rounded-xl bg-accent hover:bg-accent/90 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Info className="w-4 h-4" />
                {t.home.howToPay}
              </button>
              <button
                type="button"
                onClick={() => setResidentRoute('monthly-charges')}
                className="px-4 py-2.5 rounded-xl bg-white/12 hover:bg-white/20 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
              >
                <CalendarClock className="w-4 h-4" />
                {t.home.monthlyChargesBtn}
              </button>
            </div>
          </section>
        )}

        {/* Right column: 3-col Quick Stats + Quick Actions */}
        <div className={`${canViewActiveApartmentFinances ? 'lg:col-span-5' : 'lg:col-span-12'} flex flex-col gap-4 min-w-0`}>
          {canViewActiveApartmentFinances && (
            <div className="grid grid-cols-1 min-[420px]:grid-cols-3 gap-2.5 min-w-0">
              <div className="bg-surface-card border border-outline rounded-xl p-3 sm:p-3.5 min-w-0">
                <div className="text-[11px] font-medium text-on-surface-muted truncate">{t.home.charged}</div>
                <div className="text-sm sm:text-base font-bold text-primary mt-1 tabular-nums break-words">
                  <bdi dir="ltr">{formatMoney(apt.charged2026)}</bdi>
                </div>
                <div className="text-[11px] text-on-surface-muted mt-0.5">
                  {format(t.common.yearLabel, { year: formatNumber(2026, { useGrouping: false }) })}
                </div>
              </div>
              <div className="bg-surface-card border border-outline rounded-xl p-3 sm:p-3.5 min-w-0">
                <div className="text-[11px] font-medium text-on-surface-muted truncate">{t.home.paid}</div>
                <div className="text-sm sm:text-base font-bold text-success mt-1 tabular-nums break-words">
                  <bdi dir="ltr">{formatMoney(apt.paid2026)}</bdi>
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
                  <bdi dir="ltr">{formatMoney(apt.balance)}</bdi>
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
              {canViewActiveApartmentFinances && (
                <button
                  type="button"
                  onClick={() => setResidentRoute('payments')}
                  className="p-3 rounded-xl bg-surface hover:bg-accent-surface border border-outline text-start transition-colors cursor-pointer flex items-center gap-2 min-w-0"
                >
                  <CreditCard className="w-4 h-4 text-secondary shrink-0" />
                  <span className="text-xs font-semibold text-primary break-words min-w-0">{t.home.myPayments}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setResidentRoute('create-request')}
                className="p-3 rounded-xl bg-surface hover:bg-accent-surface border border-outline text-start transition-colors cursor-pointer flex items-center gap-2 min-w-0"
              >
                <PlusCircle className="w-4 h-4 text-accent shrink-0" />
                <span className="text-xs font-semibold text-primary break-words min-w-0">{t.home.createRequest}</span>
              </button>
              <button
                type="button"
                onClick={() => setResidentRoute('documents')}
                className="p-3 rounded-xl bg-surface hover:bg-accent-surface border border-outline text-start transition-colors cursor-pointer flex items-center gap-2 min-w-0"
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
                className="p-3 rounded-xl bg-surface hover:bg-accent-surface border border-outline text-start transition-colors cursor-pointer flex items-center gap-2 min-w-0"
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
        {canViewActiveApartmentFinances && (
          <section className="lg:col-span-7 bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h2 className="text-base font-bold text-primary">{t.home.latestTransactions}</h2>
              <button
                type="button"
                onClick={() => setResidentRoute('payments')}
                className="text-xs font-semibold text-secondary hover:text-primary inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                {t.home.allTransactions}
                <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
              </button>
            </div>

            <div className="divide-y divide-outline">
              {aptTransactions.map((tx) => {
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
          </section>
        )}

        {/* Latest Announcement */}
        <section className={`${canViewActiveApartmentFinances ? 'lg:col-span-5' : 'lg:col-span-12'} bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 flex flex-col justify-between min-w-0`}>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h2 className="text-base font-bold text-primary">{t.home.announcements}</h2>
              <button
                type="button"
                onClick={() => setResidentRoute('announcements')}
                className="text-xs font-semibold text-secondary hover:text-primary inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                {t.home.allNews}
                <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
              </button>
            </div>

            {latestAnn && latestAnnLoc ? (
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

          {latestAnn && (
            <button
              type="button"
              onClick={() => {
                setSelectedAnnouncementId(latestAnn.id);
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
