import React, { useState } from 'react';
import { ArrowLeft, CheckCircle2, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import { BrandMark } from '../common/BrandMark';

type ActivationErrorKey =
  | 'errContactRequired'
  | 'errTokenInvalid'
  | 'errPassLength'
  | 'errPassMismatch'
  | 'rateLimited';

export function AccountActivation() {
  const { setAuthRoute, setPortalMode, setResidentRoute, setManagementRoute, activateWithApi, showToast } =
    useAbr1();
  const { t } = useTranslation();

  const [step, setStep] = useState<'form' | 'done'>('form');
  const [inviteCode, setInviteCode] = useState('');
  const [contact, setContact] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [activatedIsManagementOnly, setActivatedIsManagementOnly] = useState(false);
  const [errorKey, setErrorKey] = useState<ActivationErrorKey | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const errorMessage =
    errorKey === 'rateLimited'
      ? t.auth.rateLimited
      : errorKey
      ? t.auth.activation[errorKey]
      : '';

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contact.trim()) {
      setErrorKey('errContactRequired');
      return;
    }
    if (!inviteCode.trim()) {
      setErrorKey('errTokenInvalid');
      return;
    }
    if (password.length < 10) {
      setErrorKey('errPassLength');
      return;
    }
    if (password !== confirmPassword) {
      setErrorKey('errPassMismatch');
      return;
    }

    setErrorKey(null);
    setSubmitting(true);
    const res = await activateWithApi(contact.trim(), inviteCode.trim(), password);
    setSubmitting(false);

    if (!res.ok) {
      if (res.status === 429) {
        setErrorKey('rateLimited');
      } else if (res.code === 'WEAK_PASSWORD') {
        setErrorKey('errPassLength');
      } else {
        setErrorKey('errTokenInvalid');
      }
      return;
    }

    const hasResidentAccess =
      res.user.apartments.length > 0 ||
      res.user.roles.includes('PROPERTY_OWNER') ||
      res.user.roles.includes('TENANT_RESIDENT');
    setActivatedIsManagementOnly(!hasResidentAccess);
    setStep('done');
    showToast(t.auth.activation.toastActivated);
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

        {step === 'form' && (
          <>
            <h1 className="text-xl font-bold text-primary">{t.auth.activation.step1Title}</h1>
            <p className="text-xs text-on-surface-muted mt-1">{t.auth.activation.step1Sub}</p>

            <div className="mt-4 p-3.5 rounded-xl bg-accent-surface border border-outline flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-accent shrink-0 mt-0.5" />
              <p className="text-xs text-on-accent-surface leading-relaxed text-start">
                {t.auth.activation.managerTokenHint}
              </p>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="mt-4 p-3 rounded-lg bg-danger-surface text-danger text-xs font-medium text-start"
              >
                {errorMessage}
              </div>
            )}

            <form onSubmit={handleActivate} noValidate className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="activation-email"
                  className="block text-xs font-semibold text-on-surface text-start mb-1.5"
                >
                  {t.auth.activation.contactLabel}
                </label>
                <input
                  id="activation-email"
                  type="email"
                  autoComplete="email"
                  dir="ltr"
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary text-left focus:outline-none focus:border-accent focus:bg-surface-card"
                />
              </div>

              <div>
                <label
                  htmlFor="activation-token"
                  className="block text-xs font-semibold text-on-surface text-start mb-1.5"
                >
                  {t.auth.activation.inviteCodeLabel}
                </label>
                <div className="flex items-center w-full rounded-xl border border-outline bg-surface focus-within:border-accent focus-within:bg-surface-card transition-colors overflow-hidden">
                  <KeyRound className="w-4 h-4 text-on-surface-muted ms-3.5 shrink-0" />
                  <input
                    id="activation-token"
                    type="text"
                    autoComplete="one-time-code"
                    dir="ltr"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value)}
                    className="flex-1 min-w-0 px-3 py-2.5 bg-transparent font-mono text-sm text-primary uppercase text-left focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="activation-password"
                  className="block text-xs font-semibold text-on-surface text-start mb-1.5"
                >
                  {t.auth.activation.newPasswordLabel}
                </label>
                <div className="flex items-center w-full rounded-xl border border-outline bg-surface focus-within:border-accent focus-within:bg-surface-card transition-colors overflow-hidden">
                  <Lock className="w-4 h-4 text-on-surface-muted ms-3.5 shrink-0" />
                  <input
                    id="activation-password"
                    type="password"
                    autoComplete="new-password"
                    dir="ltr"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="flex-1 min-w-0 px-3 py-2.5 bg-transparent text-sm text-primary text-left focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="activation-confirm-password"
                  className="block text-xs font-semibold text-on-surface text-start mb-1.5"
                >
                  {t.auth.activation.confirmPasswordLabel}
                </label>
                <input
                  id="activation-confirm-password"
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
                {t.auth.activation.finishBtn}
              </button>
            </form>
          </>
        )}

        {step === 'done' && (
          <div className="text-center py-4">
            <div className="w-12 h-12 rounded-full bg-success-surface text-success flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-bold text-primary mt-4">{t.auth.activation.doneTitle}</h1>
            <p className="text-sm text-on-surface-muted mt-2">{t.auth.activation.doneSub}</p>
            <button
              type="button"
              onClick={() => {
                if (activatedIsManagementOnly) {
                  setManagementRoute('overview');
                  setPortalMode('management');
                } else {
                  setResidentRoute('home');
                  setPortalMode('resident');
                }
              }}
              className="mt-6 w-full py-3 rounded-xl bg-primary hover:bg-secondary text-on-primary text-sm font-semibold transition-colors cursor-pointer"
            >
              {t.auth.activation.goHomeBtn}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
