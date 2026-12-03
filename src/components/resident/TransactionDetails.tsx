import { useState } from 'react';
import { ArrowLeft, CheckCircle2, Download, FileText } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import { Modal } from '../common/Modal';

export function TransactionDetails() {
  const {
    transactions,
    selectedTransactionId,
    activeApartmentId,
    setResidentRoute,
    showToast,
  } = useAbr1();

  const { t, format, formatMoney, formatDate, localizeTx } = useTranslation();
  const [receiptOpen, setReceiptOpen] = useState(false);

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
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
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
            <h1 className="text-xl font-bold text-primary mt-1 break-words">{txLoc.title}</h1>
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
              <bdi dir="ltr">{tx.apartmentId === 'Общий' ? t.common.all : tx.apartmentId}</bdi>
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
              className="px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              {t.transactionDetails.receiptPdfBtn}
            </button>
          )}
          <button
            type="button"
            onClick={() => setResidentRoute('payment-instructions')}
            className="px-4 py-2.5 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary cursor-pointer"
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
                <bdi dir="ltr">{tx.apartmentId}</bdi>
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
            className="w-full py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            {t.transactionDetails.downloadReceiptBtn}
          </button>
        </div>
      </Modal>
    </div>
  );
}
