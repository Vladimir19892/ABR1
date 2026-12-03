import { ArrowLeft, Building2, Check, Copy, Info } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';

export function PaymentInstructions() {
  const { settings, activeApartmentId, apartments, setResidentRoute, showToast } = useAbr1();
  const { t, format, formatMoney } = useTranslation();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const apt = apartments.find((a) => a.id === activeApartmentId) ?? apartments[0];

  const reference = `Aidat ABR1 ${apt.id}`;

  const copyText = async (key: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      showToast(format(t.paymentInstructions.toastCopied, { label }));
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      showToast(`${label}: ${value}`);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <button
        type="button"
        onClick={() => setResidentRoute('payments')}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
        {t.paymentInstructions.backToPayments}
      </button>

      <div>
        <h1 className="text-xl font-bold text-primary">{t.paymentInstructions.title}</h1>
        <p className="text-xs text-on-surface-muted mt-1">
          {format(t.paymentInstructions.subtitle, { apt: apt.id })}
        </p>
      </div>

      <div className="p-4 rounded-xl bg-warning-surface border border-outline flex items-start gap-3">
        <Info className="w-4 h-4 text-warning-text shrink-0 mt-0.5" />
        <div className="text-xs text-on-surface leading-relaxed">
          <span className="font-bold text-primary">{t.paymentInstructions.importantLabel}</span>{' '}
          {format(t.paymentInstructions.importantBody, { apt: apt.id })}
        </div>
      </div>

      <div className="bg-surface-card border border-outline rounded-2xl divide-y divide-outline min-w-0">
        <div className="p-4 flex flex-wrap items-center justify-between gap-3 min-w-0">
          <div className="min-w-0 flex-1">
            <div className="text-xs text-on-surface-muted">{t.paymentInstructions.recipient}</div>
            <div className="text-sm font-bold text-primary mt-0.5 break-words">
              <bdi dir="ltr">{settings.bankRecipient}</bdi>
            </div>
          </div>
          <button
            type="button"
            onClick={() => copyText('recipient', settings.bankRecipient, t.paymentInstructions.recipient)}
            className="px-3 py-1.5 rounded-lg border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            {copiedKey === 'recipient' ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedKey === 'recipient' ? t.common.copied : t.common.copy}
          </button>
        </div>

        <div className="p-4 flex flex-wrap items-center justify-between gap-3 min-w-0">
          <div className="min-w-0">
            <div className="text-xs text-on-surface-muted">{t.paymentInstructions.bank}</div>
            <div className="text-sm font-semibold text-primary mt-0.5 break-words">
              <bdi dir="ltr">{settings.bankName}</bdi>
            </div>
          </div>
        </div>

        <div className="p-4 flex flex-wrap items-center justify-between gap-3 min-w-0">
          <div className="min-w-0 flex-1">
            <div className="text-xs text-on-surface-muted">{t.paymentInstructions.ibanLabel}</div>
            <div className="text-sm font-mono font-bold text-primary mt-0.5 break-all">
              <bdi dir="ltr">{settings.bankIban}</bdi>
            </div>
          </div>
          <button
            type="button"
            onClick={() => copyText('iban', settings.bankIban.replace(/\s+/g, ''), 'IBAN')}
            className="px-3 py-1.5 rounded-lg border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            {copiedKey === 'iban' ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedKey === 'iban' ? t.common.copied : t.common.copy}
          </button>
        </div>

        <div className="p-4 flex flex-wrap items-center justify-between gap-3 bg-accent-surface/40 min-w-0">
          <div className="min-w-0 flex-1">
            <div className="text-xs text-on-surface-muted">{t.paymentInstructions.referenceLabel}</div>
            <div className="text-sm font-mono font-bold text-primary mt-0.5 break-words">
              <bdi dir="ltr">{reference}</bdi>
            </div>
          </div>
          <button
            type="button"
            onClick={() => copyText('ref', reference, t.paymentInstructions.referenceLabel)}
            className="px-3 py-1.5 rounded-lg bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            {copiedKey === 'ref' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedKey === 'ref' ? t.common.copied : t.common.copy}
          </button>
        </div>

        <div className="p-4 flex flex-wrap items-center justify-between gap-3 min-w-0">
          <div className="min-w-0">
            <div className="text-xs text-on-surface-muted">
              {format(t.paymentInstructions.monthlyTariff, { apt: apt.id })}
            </div>
            <div className="text-sm font-bold text-primary mt-0.5 tabular-nums">
              <bdi dir="ltr">{formatMoney(apt.monthlyAidat)}</bdi>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-surface-card border border-outline rounded-2xl p-4 flex items-start gap-3">
        <Building2 className="w-4 h-4 text-secondary shrink-0 mt-0.5" />
        <div className="text-xs text-on-surface-muted leading-relaxed">
          <span className="font-semibold text-primary">{t.paymentInstructions.verificationTitle}</span>{' '}
          {t.paymentInstructions.verificationBody}
        </div>
      </div>
    </div>
  );
}
