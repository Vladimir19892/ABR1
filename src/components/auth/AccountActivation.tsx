import React, { useState } from 'react';
import { ArrowLeft, CheckCircle2, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import { BrandMark } from '../common/BrandMark';

export function AccountActivation() {
  const { setAuthRoute, setPortalMode, setResidentRoute, showToast, people } = useAbr1();
  const { t, format, formatNumber } = useTranslation();

  const [step, setStep] = useState<'verify' | 'password' | 'done'>('verify');
  const [inviteCode, setInviteCode] = useState('ABR1-A8-2026');
  const [contact, setContact] = useState('e.kovaleva@demo-abr1.tr');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');

  const owner = people.find((p) => p.id === 'P-1');

  const handleVerify = (e: React.FormEvent) => {
    e.preventDefault();
    if (inviteCode.trim().toUpperCase() !== 'ABR1-A8-2026') {
      setError(format(t.auth.activation.errInviteInvalid, { code: 'ABR1-A8-2026' }));
      return;
    }
    if (!contact.trim()) {
      setError(t.auth.activation.errContactRequired);
      return;
    }
    setError('');
    setStep('password');
  };

  const handleActivate = (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      setError(t.auth.activation.errPassLength);
      return;
    }
    if (password !== confirmPassword) {
      setError(t.auth.activation.errPassMismatch);
      return;
    }
    setError('');
    setStep('done');
    showToast(format(t.auth.activation.toastActivated, { apt: 'A-8' }));
  };

  return (
    <div className="min-h-screen bg-surface flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-surface-card border border-outline rounded-2xl p-6 sm:p-7 shadow-sm">
        <div className="flex items-center justify-between mb-6">
          <button
            type="button"
            onClick={() => setAuthRoute('login')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
            {t.auth.activation.backToLogin}
          </button>
          <BrandMark size={32} />
        </div>

        {step === 'verify' && (
          <>
            <h1 className="text-xl font-bold text-primary">{t.auth.activation.step1Title}</h1>
            <p className="text-xs text-on-surface-muted mt-1">{t.auth.activation.step1Sub}</p>

            {error && (
              <div className="mt-4 p-3 rounded-lg bg-danger-surface text-danger text-xs font-medium">
                {error}
              </div>
            )}

            <form onSubmit={handleVerify} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-on-surface mb-1.5">
                  {t.auth.activation.inviteCodeLabel}
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-on-surface-muted absolute start-3.5 top-3" />
                  <input
                    type="text"
                    dir="ltr"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value)}
                    className="w-full ps-10 pe-3.5 py-2.5 rounded-xl border border-outline bg-surface font-mono text-sm text-primary uppercase text-start focus:outline-none focus:border-accent focus:bg-surface-card"
                  />
                </div>
                <p className="text-[11px] text-on-surface-muted mt-1">
                  {format(t.auth.activation.demoCodeHint, { apt: 'A-8' })}{' '}
                  <bdi dir="ltr" className="font-mono font-semibold text-primary">
                    ABR1-A8-2026
                  </bdi>
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-on-surface mb-1.5">
                  {t.auth.activation.contactLabel}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary text-start focus:outline-none focus:border-accent focus:bg-surface-card"
                />
              </div>

              <button
                type="submit"
                className="w-full py-3 rounded-xl bg-primary hover:bg-secondary text-on-primary text-sm font-semibold transition-colors cursor-pointer"
              >
                {t.auth.activation.verifyBtn}
              </button>
            </form>
          </>
        )}

        {step === 'password' && (
          <>
            <h1 className="text-xl font-bold text-primary">{t.auth.activation.step2Title}</h1>
            <p className="text-xs text-on-surface-muted mt-1">{t.auth.activation.step2Sub}</p>

            <div className="mt-4 p-3.5 rounded-xl bg-accent-surface border border-outline flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-accent shrink-0 mt-0.5" />
              <div className="text-xs">
                <div className="font-bold text-primary">
                  {format(t.auth.activation.boundAptInfo, {
                    apt: 'A-8',
                    block: 'A',
                    floor: formatNumber(2),
                  })}
                </div>
                <div className="text-on-surface-muted mt-0.5">
                  {format(t.auth.activation.boundOwnerInfo, {
                    name: owner?.fullName ?? 'Elena Kovaleva',
                  })}
                </div>
              </div>
            </div>

            {error && (
              <div className="mt-4 p-3 rounded-lg bg-danger-surface text-danger text-xs font-medium">
                {error}
              </div>
            )}

            <form onSubmit={handleActivate} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-on-surface mb-1.5">
                  {t.auth.activation.newPasswordLabel}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-on-surface-muted absolute start-3.5 top-3" />
                  <input
                    type="password"
                    dir="ltr"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full ps-10 pe-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary text-start focus:outline-none focus:border-accent focus:bg-surface-card"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-on-surface mb-1.5">
                  {t.auth.activation.confirmPasswordLabel}
                </label>
                <input
                  type="password"
                  dir="ltr"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary text-start focus:outline-none focus:border-accent focus:bg-surface-card"
                />
              </div>

              <button
                type="submit"
                className="w-full py-3 rounded-xl bg-primary hover:bg-secondary text-on-primary text-sm font-semibold transition-colors cursor-pointer"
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
            <p className="text-sm text-on-surface-muted mt-2">
              {format(t.auth.activation.doneSub, { apt: 'A-8' })}
            </p>
            <button
              type="button"
              onClick={() => {
                setPortalMode('resident');
                setResidentRoute('home');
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
