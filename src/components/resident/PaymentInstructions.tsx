import { AlertCircle, ArrowLeft, Building2, Check, Copy, Info, Loader2, Lock } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from '../../i18n/useTranslation';
import { getPaymentInstructions } from '../../services/financeApi';
import { useAbr1 } from '../../store/abr1Store';
import type { FinancePaymentInstructionsResponse } from '../../types/abr1';
import { formatApartmentCode } from '../../utils/formatters';

export function PaymentInstructions() {
  const {
    authUser,
    canViewActiveApartmentFinances,
    settings,
    activeApartmentId,
    apartments,
    financeVersion,
    handleApiUnauthorized,
    setResidentRoute,
    showToast,
  } = useAbr1();
  const { t, format, formatMoney, formatMinorMoney } = useTranslation();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [instructions, setInstructions] = useState<FinancePaymentInstructionsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(authUser && canViewActiveApartmentFinances));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [restricted, setRestricted] = useState<boolean>(false);

  const demoApt = !authUser
    ? (apartments.find((a) => a.id === activeApartmentId) ?? apartments[0])
    : null;

  const loadInstructions = useCallback(async () => {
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
      const res = await getPaymentInstructions(activeApartmentId);
      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        if (res.status === 403) {
          setRestricted(true);
          return;
        }
        setLoadError(res.message || t.paymentInstructions.loadError);
        return;
      }
      setInstructions(res.data);
    } catch {
      setLoadError(t.paymentInstructions.loadError);
    } finally {
      setLoading(false);
    }
  }, [
    activeApartmentId,
    authUser,
    canViewActiveApartmentFinances,
    handleApiUnauthorized,
    t.paymentInstructions.loadError,
  ]);

  useEffect(() => {
    void loadInstructions();
  }, [loadInstructions, financeVersion]);

  const copyText = async (key: string, value: string, label: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      showToast(format(t.paymentInstructions.toastCopied, { label }));
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      showToast(`${label}: ${value}`);
    }
  };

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
  const displayAptId =
    formatApartmentCode(
      instructions?.apartmentId ?? activeAptRel?.apartmentId ?? (authUser ? activeApartmentId : demoApt?.id),
      instructions?.block ?? activeAptRel?.block ?? demoApt?.block ?? null,
      instructions?.unitNumber ?? activeAptRel?.unitNumber ?? null
    ) || '—';
  const displayRecipient = instructions?.bankRecipient ?? settings.bankRecipient;
  const displayBankName = instructions?.bankName ?? settings.bankName;
  const displayIban = instructions ? instructions.bankIban : settings.bankIban;
  const displayReference = instructions?.reference ?? `Aidat ABR1 ${displayAptId}`;

  return (
    <div className="max-w-2xl mx-auto space-y-5 min-w-0">
      <button
        type="button"
        onClick={() => setResidentRoute('payments')}
        className="inline-flex items-center gap-1.5 min-h-[44px] text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
        {t.paymentInstructions.backToPayments}
      </button>

      <div className="min-w-0">
        <h1 className="abr1-page-title font-bold text-primary break-words">{t.paymentInstructions.title}</h1>
        <p className="text-xs text-on-surface-muted mt-1">
          {format(t.paymentInstructions.subtitle, { apt: displayAptId })}
        </p>
      </div>

      {authUser && loading && !instructions && (
        <div className="p-6 bg-surface-card border border-outline rounded-2xl flex items-center justify-center gap-2 text-xs text-on-surface-muted">
          <Loader2 className="w-4 h-4 animate-spin text-secondary shrink-0" />
          <span>{t.paymentInstructions.loading}</span>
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
            onClick={() => void loadInstructions()}
            className="self-start sm:self-center px-3.5 py-2 rounded-xl bg-surface-card border border-danger/30 font-semibold text-danger cursor-pointer abr1-touch-chip shrink-0"
          >
            {t.payments.retryBtn}
          </button>
        </div>
      )}

      {(!authUser || instructions) && (
        <>
          <div className="p-4 rounded-xl bg-warning-surface border border-outline flex items-start gap-3">
            <Info className="w-4 h-4 text-warning-text shrink-0 mt-0.5" />
            <div className="text-xs text-on-surface leading-relaxed">
              <span className="font-bold text-primary">{t.paymentInstructions.importantLabel}</span>{' '}
              {format(t.paymentInstructions.importantBody, { apt: displayAptId })}
            </div>
          </div>

          <div className="bg-surface-card border border-outline rounded-2xl divide-y divide-outline min-w-0">
            <div className="p-4 flex flex-wrap items-center justify-between gap-3 min-w-0">
              <div className="min-w-0 flex-1">
                <div className="text-xs text-on-surface-muted">{t.paymentInstructions.recipient}</div>
                <div className="text-sm font-bold text-primary mt-0.5 break-words">
                  <bdi dir="ltr">{displayRecipient || '—'}</bdi>
                </div>
              </div>
              {displayRecipient && (
                <button
                  type="button"
                  onClick={() => copyText('recipient', displayRecipient, t.paymentInstructions.recipient)}
                  className="abr1-touch-chip px-3 py-1.5 rounded-lg border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  {copiedKey === 'recipient' ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'recipient' ? t.common.copied : t.common.copy}
                </button>
              )}
            </div>

            <div className="p-4 flex flex-wrap items-center justify-between gap-3 min-w-0">
              <div className="min-w-0">
                <div className="text-xs text-on-surface-muted">{t.paymentInstructions.bank}</div>
                <div className="text-sm font-semibold text-primary mt-0.5 break-words">
                  <bdi dir="ltr">{displayBankName || '—'}</bdi>
                </div>
              </div>
            </div>

            <div className="p-4 flex flex-wrap items-center justify-between gap-3 min-w-0">
              <div className="min-w-0 flex-1">
                <div className="text-xs text-on-surface-muted">{t.paymentInstructions.ibanLabel}</div>
                <div className="text-sm font-mono font-bold text-primary mt-0.5 break-all">
                  {displayIban ? (
                    <bdi dir="ltr">{displayIban}</bdi>
                  ) : (
                    <span className="font-sans font-normal text-on-surface-muted">
                      {t.paymentInstructions.ibanNotConfigured}
                    </span>
                  )}
                </div>
              </div>
              {displayIban && (
                <button
                  type="button"
                  onClick={() => copyText('iban', displayIban.replace(/\s+/g, ''), 'IBAN')}
                  className="abr1-touch-chip px-3 py-1.5 rounded-lg border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  {copiedKey === 'iban' ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'iban' ? t.common.copied : t.common.copy}
                </button>
              )}
            </div>

            <div className="p-4 flex flex-wrap items-center justify-between gap-3 bg-accent-surface/40 min-w-0">
              <div className="min-w-0 flex-1">
                <div className="text-xs text-on-surface-muted">{t.paymentInstructions.referenceLabel}</div>
                <div className="text-sm font-mono font-bold text-primary mt-0.5 break-words">
                  <bdi dir="ltr">{displayReference}</bdi>
                </div>
              </div>
              <button
                type="button"
                onClick={() => copyText('ref', displayReference, t.paymentInstructions.referenceLabel)}
                className="abr1-touch-chip px-3 py-1.5 rounded-lg bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                {copiedKey === 'ref' ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === 'ref' ? t.common.copied : t.common.copy}
              </button>
            </div>

            <div className="p-4 flex flex-wrap items-center justify-between gap-3 min-w-0">
              <div className="min-w-0">
                <div className="text-xs text-on-surface-muted">
                  {format(t.paymentInstructions.monthlyTariff, { apt: displayAptId })}
                </div>
                <div className="text-sm font-bold text-primary mt-0.5 tabular-nums">
                  <bdi dir="ltr">
                    {instructions
                      ? formatMinorMoney(instructions.defaultAidatKurus, 'TRY')
                      : demoApt
                      ? formatMoney(demoApt.monthlyAidat)
                      : '—'}
                  </bdi>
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
        </>
      )}
    </div>
  );
}
