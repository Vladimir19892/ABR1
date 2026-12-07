import React, { useState } from 'react';
import { ArrowLeft, CheckCircle2, Mail, ShieldCheck } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import { BrandMark } from '../common/BrandMark';

type RecoveryErrorKey =
  | 'errContact'
  | 'errCode'
  | 'errPassLength'
  | 'errPassMismatch'
  | 'errTokenInvalid'
  | 'rateLimited';

export function PasswordRecovery() {
  const { setAuthRoute, requestRecoveryWithApi, completeRecoveryWithApi, showToast } = useAbr1();
  const { t, format, formatNumber } = useTranslation();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [contact, setContact] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorKey, setErrorKey] = useState<RecoveryErrorKey | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const errorMessage =
    errorKey === 'rateLimited'
      ? t.auth.rateLimited
      : errorKey === 'errTokenInvalid'
      ? t.auth.activation.errTokenInvalid
      : errorKey
      ? t.auth.recovery[errorKey]
      : '';

  const handleStep1 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contact.trim()) {
      setErrorKey('errContact');
      return;
    }
    setErrorKey(null);
    setSubmitting(true);
    const res = await requestRecoveryWithApi(contact.trim());
    setSubmitting(false);

    if (!res.ok) {
      setErrorKey(res.status === 429 ? 'rateLimited' : 'errContact');
      return;
    }

    setStep(2);
    showToast(t.auth.recovery.toastCodeSent);
  };

  const handleStep2 = (e: React.FormEvent) => {
    e.preventDefault();
    if (code.trim().length < 6) {
      setErrorKey('errCode');
      return;
    }
    setErrorKey(null);
    setStep(3);
  };

  const handleStep3 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 10) {
      setErrorKey('errPassLength');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorKey('errPassMismatch');
      return;
    }

    setErrorKey(null);
    setSubmitting(true);
    const res = await completeRecoveryWithApi(contact.trim(), code.trim(), newPassword);
    setSubmitting(false);

    if (!res.ok) {
      if (res.status === 429) {
        setErrorKey('rateLimited');
      } else if (res.code === 'WEAK_PASSWORD') {
        setErrorKey('errPassLength');
      } else {
        setStep(2);
        setErrorKey('errTokenInvalid');
      }
      return;
    }

    setStep(4);
    showToast(t.auth.recovery.toastUpdated);
  };

  return (
    <div className="abr1-auth-screen bg-surface flex flex-col items-center overflow-x-clip">
      <div className="w-full max-w-md min-w-0 my-auto bg-surface-card border border-outline rounded-2xl p-5 sm:p-7 shadow-sm text-start">
        <div className="flex items-center justify-between gap-3 mb-5">
          <button
            type="button"
            onClick={() => setAuthRoute('login')}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-1 text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 shrink-0 rtl:rotate-180" />
            <span>{t.auth.activation.backToLogin}</span>
          </button>
          <BrandMark size={32} />
        </div>

        {/* 3-Step Indicator */}
        {step < 4 && (
          <div className="flex items-center gap-2 mb-5">
            {[1, 2, 3].map((n) => (
              <div key={n} className="flex-1 flex items-center gap-2">
                <div
                  className={`h-1.5 flex-1 rounded-full ${
                    n <= step ? 'bg-accent' : 'bg-outline'
                  }`}
                />
              </div>
            ))}
            <span className="text-xs font-semibold text-on-surface-muted tabular-nums shrink-0">
              {format(t.auth.recovery.stepProgress, {
                step: formatNumber(step),
                total: formatNumber(3),
              })}
            </span>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="mb-4 p-3 rounded-lg bg-danger-surface text-danger text-xs font-medium text-start"
          >
            {errorMessage}
          </div>
        )}

        {step === 1 && (
          <form onSubmit={handleStep1} noValidate className="space-y-4">
            <div>
              <h1 className="text-xl font-bold text-primary">{t.auth.recovery.step1Title}</h1>
              <p className="text-xs text-on-surface-muted mt-1">{t.auth.recovery.step1Sub}</p>
            </div>
            <div>
              <label
                htmlFor="recovery-email"
                className="block text-xs font-semibold text-on-surface text-start mb-1.5"
              >
                {t.auth.recovery.contactLabel}
              </label>
              <div className="flex items-center w-full rounded-xl border border-outline bg-surface focus-within:border-accent focus-within:bg-surface-card transition-colors overflow-hidden">
                <Mail className="w-4 h-4 text-on-surface-muted ms-3.5 shrink-0" />
                <input
                  id="recovery-email"
                  type="email"
                  autoComplete="email"
                  dir="ltr"
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  className="flex-1 min-w-0 px-3 py-2.5 bg-transparent text-sm text-primary text-left focus:outline-none"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-primary hover:bg-secondary disabled:opacity-60 text-on-primary text-sm font-semibold transition-colors cursor-pointer"
            >
              {t.auth.recovery.sendCodeBtn}
            </button>
          </form>
        )}

        {step === 2 && (
          <form onSubmit={handleStep2} noValidate className="space-y-4">
            <div>
              <h1 className="text-xl font-bold text-primary">{t.auth.recovery.step2Title}</h1>
              <p className="text-xs text-on-surface-muted mt-1">
                {format(t.auth.recovery.step2Sub, { contact })}
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-accent-surface border border-outline flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-accent shrink-0 mt-0.5" />
              <p className="text-xs text-on-accent-surface leading-relaxed text-start">
                {t.auth.recovery.managerMediatedNotice}
              </p>
            </div>
            <div>
              <label
                htmlFor="recovery-code"
                className="block text-xs font-semibold text-on-surface text-start mb-1.5"
              >
                {t.auth.recovery.codeLabel}
              </label>
              <input
                id="recovery-code"
                type="text"
                autoComplete="one-time-code"
                dir="ltr"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface font-mono text-center text-base tracking-wider uppercase text-primary focus:outline-none focus:border-accent focus:bg-surface-card"
              />
            </div>
            <button
              type="submit"
              className="w-full py-3 rounded-xl bg-primary hover:bg-secondary text-on-primary text-sm font-semibold transition-colors cursor-pointer"
            >
              {t.auth.recovery.verifyCodeBtn}
            </button>
          </form>
        )}

        {step === 3 && (
          <form onSubmit={handleStep3} noValidate className="space-y-4">
            <div>
              <h1 className="text-xl font-bold text-primary">{t.auth.recovery.step3Title}</h1>
              <p className="text-xs text-on-surface-muted mt-1">{t.auth.recovery.step3Sub}</p>
            </div>
            <div>
              <label
                htmlFor="recovery-new-password"
                className="block text-xs font-semibold text-on-surface text-start mb-1.5"
              >
                {t.auth.recovery.newPassLabel}
              </label>
              <input
                id="recovery-new-password"
                type="password"
                autoComplete="new-password"
                dir="ltr"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary text-left focus:outline-none focus:border-accent focus:bg-surface-card"
              />
            </div>
            <div>
              <label
                htmlFor="recovery-repeat-password"
                className="block text-xs font-semibold text-on-surface text-start mb-1.5"
              >
                {t.auth.recovery.repeatPassLabel}
              </label>
              <input
                id="recovery-repeat-password"
                type="password"
                autoComplete="new-password"
                dir="ltr"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary text-left focus:outline-none focus:border-accent focus:bg-surface-card"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-primary hover:bg-secondary disabled:opacity-60 text-on-primary text-sm font-semibold transition-colors cursor-pointer"
            >
              {t.auth.recovery.savePassBtn}
            </button>
          </form>
        )}

        {step === 4 && (
          <div className="text-center py-4">
            <div className="w-12 h-12 rounded-full bg-success-surface text-success flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-bold text-primary mt-4">{t.auth.recovery.step4Title}</h1>
            <p className="text-sm text-on-surface-muted mt-2">{t.auth.recovery.step4Sub}</p>
            <button
              type="button"
              onClick={() => setAuthRoute('login')}
              className="mt-6 w-full py-3 rounded-xl bg-primary hover:bg-secondary text-on-primary text-sm font-semibold transition-colors cursor-pointer"
            >
              {t.auth.recovery.goLoginBtn}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
