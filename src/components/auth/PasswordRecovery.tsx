import React, { useState } from 'react';
import { ArrowLeft, CheckCircle2, Mail } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import { BrandMark } from '../common/BrandMark';

export function PasswordRecovery() {
  const { setAuthRoute, showToast } = useAbr1();
  const { t, format, formatNumber } = useTranslation();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [contact, setContact] = useState('e.kovaleva@demo-abr1.tr');
  const [code, setCode] = useState('482910');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');

  const handleStep1 = (e: React.FormEvent) => {
    e.preventDefault();
    if (!contact.trim()) {
      setError(t.auth.recovery.errContact);
      return;
    }
    setError('');
    setStep(2);
    showToast(t.auth.recovery.toastCodeSent);
  };

  const handleStep2 = (e: React.FormEvent) => {
    e.preventDefault();
    if (code.trim().length < 4) {
      setError(t.auth.recovery.errCode);
      return;
    }
    setError('');
    setStep(3);
  };

  const handleStep3 = (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      setError(t.auth.recovery.errPassLength);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(t.auth.recovery.errPassMismatch);
      return;
    }
    setError('');
    setStep(4);
    showToast(t.auth.recovery.toastUpdated);
  };

  return (
    <div className="min-h-screen bg-surface flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-surface-card border border-outline rounded-2xl p-6 sm:p-7 shadow-sm">
        <div className="flex items-center justify-between mb-5">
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
            <span className="text-xs font-semibold text-on-surface-muted tabular-nums">
              {format(t.auth.recovery.stepProgress, {
                step: formatNumber(step),
                total: formatNumber(3),
              })}
            </span>
          </div>
        )}

        {error && (
          <div className="mb-4 p-3 rounded-lg bg-danger-surface text-danger text-xs font-medium">
            {error}
          </div>
        )}

        {step === 1 && (
          <form onSubmit={handleStep1} className="space-y-4">
            <div>
              <h1 className="text-xl font-bold text-primary">{t.auth.recovery.step1Title}</h1>
              <p className="text-xs text-on-surface-muted mt-1">{t.auth.recovery.step1Sub}</p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1.5">
                {t.auth.recovery.contactLabel}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-on-surface-muted absolute start-3.5 top-3" />
                <input
                  type="text"
                  dir="ltr"
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  className="w-full ps-10 pe-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary text-start focus:outline-none focus:border-accent focus:bg-surface-card"
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full py-3 rounded-xl bg-primary hover:bg-secondary text-on-primary text-sm font-semibold transition-colors cursor-pointer"
            >
              {t.auth.recovery.sendCodeBtn}
            </button>
          </form>
        )}

        {step === 2 && (
          <form onSubmit={handleStep2} className="space-y-4">
            <div>
              <h1 className="text-xl font-bold text-primary">{t.auth.recovery.step2Title}</h1>
              <p className="text-xs text-on-surface-muted mt-1">
                {format(t.auth.recovery.step2Sub, { contact })}{' '}
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1.5">
                {t.auth.recovery.codeLabel}
              </label>
              <input
                type="text"
                dir="ltr"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface font-mono text-center text-lg tracking-widest text-primary focus:outline-none focus:border-accent focus:bg-surface-card"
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
          <form onSubmit={handleStep3} className="space-y-4">
            <div>
              <h1 className="text-xl font-bold text-primary">{t.auth.recovery.step3Title}</h1>
              <p className="text-xs text-on-surface-muted mt-1">{t.auth.recovery.step3Sub}</p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1.5">
                {t.auth.recovery.newPassLabel}
              </label>
              <input
                type="password"
                dir="ltr"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary text-start focus:outline-none focus:border-accent focus:bg-surface-card"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1.5">
                {t.auth.recovery.repeatPassLabel}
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
