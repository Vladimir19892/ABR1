import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2, Download, FileText, Loader2, Lock, XCircle } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { getFinanceTransactionDetail } from '../../services/financeApi';
import { useAbr1 } from '../../store/abr1Store';
import type { FinanceTransactionDetailResponse } from '../../types/abr1';
import { formatApartmentCode } from '../../utils/formatters';
import { Modal } from '../common/Modal';

export function TransactionDetails() {
  const {
    authUser,
    canViewActiveApartmentFinances,
    transactions,
    selectedTransactionId,
    selectedTransactionKind,
    setSelectedTransactionId,
    setSelectedTransactionKind,
    activeApartmentId,
    financeVersion,
    handleApiUnauthorized,
    setResidentRoute,
    showToast,
  } = useAbr1();

  const {
    t,
    format,
    formatMoney,
    formatMinorMoney,
    formatRate,
    formatDate,
    formatMonthYear,
    localizeTx,
  } = useTranslation();

  const [detail, setDetail] = useState<FinanceTransactionDetailResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(authUser));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [restricted, setRestricted] = useState<boolean>(false);
  const [receiptOpen, setReceiptOpen] = useState(false);

  const hasFinanceStaffRole = Boolean(
    authUser && (authUser.roles.includes('MANAGER') || authUser.roles.includes('ACCOUNTANT'))
  );

  const loadDetail = useCallback(async () => {
    if (!authUser) {
      setLoading(false);
      setLoadError(null);
      return;
    }
    if (!canViewActiveApartmentFinances && !hasFinanceStaffRole) {
      setLoading(false);
      setLoadError(null);
      setRestricted(true);
      return;
    }
    if (!selectedTransactionId) {
      setLoading(false);
      setLoadError(t.payments.loadError);
      return;
    }

    setLoading(true);
    setLoadError(null);
    setRestricted(false);
    try {
      const res = await getFinanceTransactionDetail(selectedTransactionKind, selectedTransactionId);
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
  }, [
    authUser,
    canViewActiveApartmentFinances,
    handleApiUnauthorized,
    hasFinanceStaffRole,
    selectedTransactionId,
    selectedTransactionKind,
    t.payments.loadError,
  ]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail, financeVersion]);

  if (authUser && ((!canViewActiveApartmentFinances && !hasFinanceStaffRole) || restricted)) {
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

  if (authUser) {
    if (loading && !detail) {
      return (
        <div className="max-w-2xl mx-auto space-y-5 min-w-0">
          <button
            type="button"
            onClick={() => setResidentRoute('payments')}
            className="inline-flex items-center gap-1.5 min-h-[44px] text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
            {t.transactionDetails.backToPayments}
          </button>
          <div className="p-6 bg-surface-card border border-outline rounded-2xl flex items-center justify-center gap-2 text-xs text-on-surface-muted">
            <Loader2 className="w-4 h-4 animate-spin text-secondary shrink-0" />
            <span>{t.payments.loading}</span>
          </div>
        </div>
      );
    }

    if (loadError || !detail) {
      return (
        <div className="max-w-2xl mx-auto space-y-5 min-w-0">
          <button
            type="button"
            onClick={() => setResidentRoute('payments')}
            className="inline-flex items-center gap-1.5 min-h-[44px] text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
            {t.transactionDetails.backToPayments}
          </button>
          <div
            className="p-4 rounded-2xl bg-danger-surface/60 border border-danger/30 text-danger text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
            role="alert"
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words">{loadError || t.payments.loadError}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadDetail()}
              className="self-start sm:self-center px-3.5 py-2 rounded-xl bg-surface-card border border-danger/30 font-semibold text-danger cursor-pointer abr1-touch-chip shrink-0"
            >
              {t.payments.retryBtn}
            </button>
          </div>
        </div>
      );
    }

    const isPayment = detail.entryType === 'payment';
    const isInactive = detail.status === 'voided' || detail.status === 'reversed';
    const statusLabel = t.management.finances.statusLabels[detail.status];
    const displayTitle =
      detail.entryType === 'payment'
        ? `${t.management.finances.typePayment} · ${formatMonthYear(detail.periodKey)}`
        : detail.entryType === 'charge' && detail.chargeKind === 'monthly_aidat'
        ? `${t.management.finances.chargeKinds.monthly_aidat} · ${formatMonthYear(detail.periodKey)}`
        : detail.title;

    const methodDisplay =
      detail.entryType === 'payment' || detail.entryType === 'expense'
        ? t.management.finances.methods[detail.method]
        : t.management.finances.typeCharge;

    const categoryDisplay =
      detail.entryType === 'charge'
        ? t.management.finances.chargeKinds[detail.chargeKind]
        : detail.entryType === 'expense'
        ? t.management.finances.expenseCategories[
            detail.categoryCode as keyof typeof t.management.finances.expenseCategories
          ] ?? detail.categoryCode
        : t.management.finances.typePayment;

    return (
      <div className="max-w-2xl mx-auto space-y-5 min-w-0">
        <button
          type="button"
          onClick={() => setResidentRoute('payments')}
          className="inline-flex items-center gap-1.5 min-h-[44px] text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
          {t.transactionDetails.backToPayments}
        </button>

        <div className="bg-surface-card border border-outline rounded-2xl p-4 sm:p-6 space-y-5 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 sm:gap-4 pb-5 border-b border-outline min-w-0">
            <div className="min-w-0">
              <div className="text-xs font-mono text-on-surface-muted tabular-nums break-all">
                <bdi dir="ltr">{detail.code}</bdi>
              </div>
              <h1 className="abr1-page-title font-bold text-primary mt-1 break-words">{displayTitle}</h1>
              {detail.comment && (
                <p className="text-xs text-on-surface-muted mt-1 break-words">{detail.comment}</p>
              )}
            </div>
            <div className="sm:text-end shrink-0">
              <div
                className={`text-2xl font-bold tabular-nums ${
                  isInactive
                    ? 'line-through text-on-surface-muted'
                    : isPayment
                    ? 'text-success'
                    : 'text-primary'
                }`}
              >
                <bdi dir="ltr">
                  {formatMinorMoney(
                    isPayment ? detail.amountTryKurus : -detail.amountTryKurus,
                    'TRY',
                    { signed: true }
                  )}
                </bdi>
              </div>
              <span
                className={`inline-flex items-center gap-1 text-xs font-semibold mt-1 ${
                  isInactive ? 'text-danger' : 'text-success'
                }`}
              >
                {isInactive ? <XCircle className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                {statusLabel}
              </span>
            </div>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-xs text-on-surface-muted">{t.transactionDetails.apartmentLabel}</dt>
              <dd className="font-semibold text-primary mt-0.5 tabular-nums">
                <bdi dir="ltr">
                  {detail.apartmentId
                    ? formatApartmentCode(
                        detail.apartmentId,
                        detail.block === 'A' || detail.block === 'B' ? detail.block : null,
                        'unitNumber' in detail ? detail.unitNumber : null
                      )
                    : t.common.all}
                </bdi>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-on-surface-muted">{t.transactionDetails.dateLabel}</dt>
              <dd className="font-semibold text-primary mt-0.5 tabular-nums">{formatDate(detail.date)}</dd>
            </div>
            <div>
              <dt className="text-xs text-on-surface-muted">{t.transactionDetails.periodLabel}</dt>
              <dd className="font-semibold text-primary mt-0.5">{formatMonthYear(detail.periodKey)}</dd>
            </div>
            <div>
              <dt className="text-xs text-on-surface-muted">{t.transactionDetails.methodLabel}</dt>
              <dd className="font-semibold text-primary mt-0.5">{methodDisplay}</dd>
            </div>
            <div>
              <dt className="text-xs text-on-surface-muted">{t.transactionDetails.categoryLabel}</dt>
              <dd className="font-semibold text-primary mt-0.5">{categoryDisplay}</dd>
            </div>
            <div>
              <dt className="text-xs text-on-surface-muted">{t.transactionDetails.registeredByLabel}</dt>
              <dd className="font-semibold text-primary mt-0.5">
                {detail.createdByName || t.management.settings.auditActorSystem}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-on-surface-muted">{t.transactionDetails.originalAmountLabel}</dt>
              <dd className="font-semibold text-primary mt-0.5 tabular-nums">
                <bdi dir="ltr">{formatMinorMoney(detail.originalAmountMinor, detail.originalCurrency)}</bdi>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-on-surface-muted">{t.transactionDetails.exchangeRateLabel}</dt>
              <dd className="font-semibold text-primary mt-0.5 tabular-nums">
                <bdi dir="ltr">
                  {detail.originalCurrency === 'TRY'
                    ? '1'
                    : `1 ${detail.originalCurrency} = ${formatRate(detail.exchangeRateMicros)} TRY`}
                </bdi>
              </dd>
            </div>
            {detail.originalCurrency !== 'TRY' && detail.fxRateDate && (
              <div>
                <dt className="text-xs text-on-surface-muted">{t.transactionDetails.fxRateDateLabel}</dt>
                <dd className="font-semibold text-primary mt-0.5 tabular-nums">
                  {formatDate(detail.fxRateDate)}
                </dd>
              </div>
            )}
            <div>
              <dt className="text-xs text-on-surface-muted">{t.transactionDetails.tryEquivalentLabel}</dt>
              <dd className="font-semibold text-primary mt-0.5 tabular-nums">
                <bdi dir="ltr">{formatMinorMoney(detail.amountTryKurus, 'TRY')}</bdi>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-on-surface-muted">{t.transactionDetails.statusLabel}</dt>
              <dd className={`font-semibold mt-0.5 ${isInactive ? 'text-danger' : 'text-primary'}`}>
                {statusLabel}
              </dd>
            </div>

            {detail.entryType !== 'expense' && (
              <>
                <div>
                  <dt className="text-xs text-on-surface-muted">{t.transactionDetails.allocatedAmountLabel}</dt>
                  <dd className="font-semibold text-primary mt-0.5 tabular-nums">
                    <bdi dir="ltr">{formatMinorMoney(detail.allocatedTryKurus, 'TRY')}</bdi>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-on-surface-muted">
                    {detail.entryType === 'charge'
                      ? t.transactionDetails.remainingDebtLabel
                      : t.transactionDetails.advanceUnallocatedLabel}
                  </dt>
                  <dd className="font-semibold text-primary mt-0.5 tabular-nums">
                    <bdi dir="ltr">
                      {formatMinorMoney(
                        detail.entryType === 'charge'
                          ? detail.remainingTryKurus
                          : detail.unallocatedTryKurus,
                        'TRY'
                      )}
                    </bdi>
                  </dd>
                </div>
              </>
            )}

            {detail.comment && (
              <div className="sm:col-span-2">
                <dt className="text-xs text-on-surface-muted">{t.transactionDetails.commentLabel}</dt>
                <dd className="font-semibold text-primary mt-0.5 break-words">{detail.comment}</dd>
              </div>
            )}

            {detail.reason && (
              <div className="sm:col-span-2 p-3 rounded-xl bg-danger-surface border border-danger/20">
                <dt className="text-xs font-semibold text-danger">{t.transactionDetails.voidedReasonLabel}</dt>
                <dd className="text-xs text-danger mt-0.5 break-words">{detail.reason}</dd>
              </div>
            )}
          </dl>

          {/* FIFO Allocation Breakdown */}
          {detail.entryType !== 'expense' && (
            <div className="pt-4 border-t border-outline space-y-2.5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-on-surface-muted">
                {t.transactionDetails.allocationsTitle}
              </h2>
              {detail.allocations.length === 0 ? (
                <p className="text-xs text-on-surface-muted">{t.transactionDetails.allocationsEmpty}</p>
              ) : (
                <div className="divide-y divide-outline rounded-xl border border-outline bg-surface">
                  {detail.entryType === 'charge'
                    ? detail.allocations.map((alloc) => (
                        <button
                          key={alloc.id}
                          type="button"
                          onClick={() => {
                            setSelectedTransactionId(alloc.paymentId);
                            setSelectedTransactionKind('payment');
                          }}
                          className="w-full p-3 flex items-center justify-between gap-2 text-start text-xs hover:bg-surface-card cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="font-mono font-bold text-primary">
                              <bdi dir="ltr">{alloc.receiptCode}</bdi>
                            </div>
                            <div className="text-on-surface-muted tabular-nums">
                              {formatDate(alloc.paymentDate)} ·{' '}
                              {t.management.finances.methods[alloc.method as keyof typeof t.management.finances.methods] ??
                                alloc.method}
                            </div>
                          </div>
                          <span className="font-bold text-success tabular-nums shrink-0">
                            <bdi dir="ltr">{formatMinorMoney(alloc.amountTryKurus, 'TRY')}</bdi>
                          </span>
                        </button>
                      ))
                    : detail.allocations.map((alloc) => (
                        <button
                          key={alloc.id}
                          type="button"
                          onClick={() => {
                            setSelectedTransactionId(alloc.chargeId);
                            setSelectedTransactionKind('charge');
                          }}
                          className="w-full p-3 flex items-center justify-between gap-2 text-start text-xs hover:bg-surface-card cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-primary break-words">
                              <span className="font-mono text-on-surface-muted me-1.5">
                                <bdi dir="ltr">{alloc.chargeCode}</bdi>
                              </span>
                              {alloc.title}
                            </div>
                            <div className="text-on-surface-muted tabular-nums">
                              {formatMonthYear(alloc.periodKey)} · {formatDate(alloc.dueDate)}
                            </div>
                          </div>
                          <span className="font-bold text-primary tabular-nums shrink-0">
                            <bdi dir="ltr">{formatMinorMoney(alloc.amountTryKurus, 'TRY')}</bdi>
                          </span>
                        </button>
                      ))}
                </div>
              )}
            </div>
          )}

          <div className="pt-4 border-t border-outline flex flex-wrap gap-3">
            {detail.entryType === 'payment' && detail.status === 'posted' && (
              <button
                type="button"
                onClick={() => setReceiptOpen(true)}
                className="abr1-touch-chip px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <FileText className="w-4 h-4" />
                {t.transactionDetails.receiptPdfBtn}
              </button>
            )}
            <button
              type="button"
              onClick={() => setResidentRoute('payment-instructions')}
              className="abr1-touch-chip px-4 py-2.5 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary cursor-pointer"
            >
              {t.transactionDetails.complexDetailsBtn}
            </button>
          </div>
        </div>

        {detail.entryType === 'payment' && (
          <Modal
            open={receiptOpen}
            onClose={() => setReceiptOpen(false)}
            title={t.transactionDetails.modalTitle}
            subtitle={format(t.transactionDetails.modalSubtitle, { id: detail.code })}
          >
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-surface border border-outline space-y-2.5 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-on-surface-muted">{t.transactionDetails.complexLabel}</span>
                  <span className="font-semibold text-primary">
                    <bdi dir="ltr">{detail.complexName || t.common.complexName}</bdi>
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-on-surface-muted">{t.transactionDetails.receiptNumberLabel}</span>
                  <span className="font-mono font-semibold text-primary">
                    <bdi dir="ltr">{detail.code}</bdi>
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-on-surface-muted">{t.transactionDetails.apartmentLabel}</span>
                  <span className="font-semibold text-primary tabular-nums">
                    <bdi dir="ltr">
                      {formatApartmentCode(detail.apartmentId, detail.block, detail.unitNumber)}
                    </bdi>
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-on-surface-muted">{t.transactionDetails.creditDateLabel}</span>
                  <span className="font-semibold text-primary tabular-nums">{formatDate(detail.date)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-on-surface-muted">{t.transactionDetails.paymentMethodLabel}</span>
                  <span className="font-semibold text-primary">{methodDisplay}</span>
                </div>
                {detail.originalCurrency !== 'TRY' && (
                  <div className="flex justify-between gap-2">
                    <span className="text-on-surface-muted">{t.transactionDetails.originalAmountLabel}</span>
                    <span className="font-semibold text-primary tabular-nums">
                      <bdi dir="ltr">
                        {formatMinorMoney(detail.originalAmountMinor, detail.originalCurrency)}
                      </bdi>
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-2 pt-2 border-t border-outline text-sm">
                  <span className="font-bold text-primary">{t.transactionDetails.totalPaidLabel}</span>
                  <span className="font-bold text-success tabular-nums">
                    <bdi dir="ltr">{formatMinorMoney(detail.amountTryKurus, 'TRY')}</bdi>
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setReceiptOpen(false);
                  showToast(format(t.transactionDetails.toastDownloaded, { id: detail.code }));
                }}
                className="min-h-[44px] w-full py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                {t.transactionDetails.downloadReceiptBtn}
              </button>
            </div>
          </Modal>
        )}
      </div>
    );
  }

  // Unauthenticated demo fallback
  const tx =
    transactions.find((item) => item.id === selectedTransactionId) ??
    transactions.find((item) => item.apartmentId === activeApartmentId) ??
    transactions[0];

  if (!tx) return null;

  const isPayment = tx.kind === 'payment';
  const txLoc = localizeTx(tx);

  return (
    <div className="max-w-2xl mx-auto space-y-5 min-w-0">
      <button
        type="button"
        onClick={() => setResidentRoute('payments')}
        className="inline-flex items-center gap-1.5 min-h-[44px] text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
        {t.transactionDetails.backToPayments}
      </button>

      <div className="bg-surface-card border border-outline rounded-2xl p-4 sm:p-6 space-y-5 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 sm:gap-4 pb-5 border-b border-outline min-w-0">
          <div className="min-w-0">
            <div className="text-xs font-mono text-on-surface-muted tabular-nums break-all">
              <bdi dir="ltr">{tx.id}</bdi>
            </div>
            <h1 className="abr1-page-title font-bold text-primary mt-1 break-words">{txLoc.title}</h1>
            <p className="text-xs text-on-surface-muted mt-1 break-words">{txLoc.description}</p>
          </div>
          <div className="sm:text-end shrink-0">
            <div className={`text-2xl font-bold tabular-nums ${isPayment ? 'text-success' : 'text-primary'}`}>
              <bdi dir="ltr">
                {formatMoney(isPayment ? tx.amount : -tx.amount, { signed: true })}
              </bdi>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-success mt-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {txLoc.statusLabel}
            </span>
          </div>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div>
            <dt className="text-xs text-on-surface-muted">{t.transactionDetails.apartmentLabel}</dt>
            <dd className="font-semibold text-primary mt-0.5 tabular-nums">
              <bdi dir="ltr">
                {tx.apartmentId === 'Общий' ? t.common.all : formatApartmentCode(tx.apartmentId)}
              </bdi>
            </dd>
          </div>
          <div>
            <dt className="text-xs text-on-surface-muted">{t.transactionDetails.dateLabel}</dt>
            <dd className="font-semibold text-primary mt-0.5 tabular-nums">{formatDate(tx.date)}</dd>
          </div>
          <div>
            <dt className="text-xs text-on-surface-muted">{t.transactionDetails.periodLabel}</dt>
            <dd className="font-semibold text-primary mt-0.5">{txLoc.periodLabel}</dd>
          </div>
          <div>
            <dt className="text-xs text-on-surface-muted">{t.transactionDetails.methodLabel}</dt>
            <dd className="font-semibold text-primary mt-0.5">{txLoc.method}</dd>
          </div>
          <div>
            <dt className="text-xs text-on-surface-muted">{t.transactionDetails.categoryLabel}</dt>
            <dd className="font-semibold text-primary mt-0.5">{txLoc.category}</dd>
          </div>
          <div>
            <dt className="text-xs text-on-surface-muted">{t.transactionDetails.registeredByLabel}</dt>
            <dd className="font-semibold text-primary mt-0.5">{txLoc.registeredBy}</dd>
          </div>
        </dl>

        <div className="pt-4 border-t border-outline flex flex-wrap gap-3">
          {tx.receiptAvailable && (
            <button
              type="button"
              onClick={() => setReceiptOpen(true)}
              className="abr1-touch-chip px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              {t.transactionDetails.receiptPdfBtn}
            </button>
          )}
          <button
            type="button"
            onClick={() => setResidentRoute('payment-instructions')}
            className="abr1-touch-chip px-4 py-2.5 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary cursor-pointer"
          >
            {t.transactionDetails.complexDetailsBtn}
          </button>
        </div>
      </div>

      <Modal
        open={receiptOpen}
        onClose={() => setReceiptOpen(false)}
        title={t.transactionDetails.modalTitle}
        subtitle={format(t.transactionDetails.modalSubtitle, { id: tx.id })}
      >
        <div className="space-y-4">
          <div className="p-4 rounded-xl bg-surface border border-outline space-y-2.5 text-xs">
            <div className="flex justify-between gap-2">
              <span className="text-on-surface-muted">{t.transactionDetails.complexLabel}</span>
              <span className="font-semibold text-primary">
                <bdi dir="ltr">{t.common.complexName}</bdi>
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-on-surface-muted">{t.transactionDetails.receiptNumberLabel}</span>
              <span className="font-mono font-semibold text-primary">
                <bdi dir="ltr">{tx.id}</bdi>
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-on-surface-muted">{t.transactionDetails.apartmentLabel}</span>
              <span className="font-semibold text-primary tabular-nums">
                <bdi dir="ltr">{formatApartmentCode(tx.apartmentId)}</bdi>
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-on-surface-muted">{t.transactionDetails.creditDateLabel}</span>
              <span className="font-semibold text-primary tabular-nums">{formatDate(tx.date)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-on-surface-muted">{t.transactionDetails.paymentMethodLabel}</span>
              <span className="font-semibold text-primary">{txLoc.method}</span>
            </div>
            <div className="flex justify-between gap-2 pt-2 border-t border-outline text-sm">
              <span className="font-bold text-primary">{t.transactionDetails.totalPaidLabel}</span>
              <span className="font-bold text-success tabular-nums">
                <bdi dir="ltr">{formatMoney(tx.amount)}</bdi>
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setReceiptOpen(false);
              showToast(format(t.transactionDetails.toastDownloaded, { id: tx.id }));
            }}
            className="min-h-[44px] w-full py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            {t.transactionDetails.downloadReceiptBtn}
          </button>
        </div>
      </Modal>
    </div>
  );
}
