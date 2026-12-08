import React, { lazy, Suspense, useState } from 'react';
import { Eye, EyeOff, Globe, Lock, ShieldCheck, ArrowRight } from 'lucide-react';
import { RESORT_HERO } from '../../data/seedData';
import { SUPPORTED_LANGUAGES, TRANSLATIONS } from '../../i18n/translations';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import { LanguageCode } from '../../types/abr1';
import { BrandMark } from '../common/BrandMark';
import { SafeImage } from '../common/SafeImage';
import type { StagingTestRole } from './StagingTestModePanel';

const StagingTestModePanel =
  import.meta.env.VITE_ABR1_STAGING_TEST_MODE === 'true'
    ? lazy(() =>
        import('./StagingTestModePanel').then((m) => ({
          default: m.StagingTestModePanel,
        }))
      )
    : null;

type LoginErrorKey =
  | 'loginErrorEmpty'
  | 'invalidCredentials'
  | 'rateLimited'
  | 'loginErrorUnavailable';

export function ResidentLogin() {
  const { setAuthRoute, showToast, loginWithApi } = useAbr1();
  const { t, lang, setLanguage, format, formatNumber } = useTranslation();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [remember, setRemember] = useState(true);
  const [selectedTestRole, setSelectedTestRole] = useState<StagingTestRole | null>(null);
  const [errorKey, setErrorKey] = useState<LoginErrorKey | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const errorMessage = errorKey ? t.auth[errorKey] : '';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim() || !password) {
      setErrorKey('loginErrorEmpty');
      return;
    }

    setErrorKey(null);
    setSubmitting(true);
    const res = await loginWithApi(identifier.trim(), password, remember);
    setSubmitting(false);

    if (!res.ok) {
      if (res.status === 429 || res.code === 'TOO_MANY_LOGIN_ATTEMPTS') {
        setErrorKey('rateLimited');
      } else if (res.status === 401 || res.code === 'INVALID_CREDENTIALS') {
        setErrorKey('invalidCredentials');
      } else {
        setErrorKey('loginErrorUnavailable');
      }
      return;
    }

    showToast(
      format(t.auth.loginSuccessToast, {
        name: res.user.legalOriginalName,
      })
    );
  };

  return (
    <div className="abr1-shell-min-h bg-surface flex flex-col lg:flex-row overflow-x-clip">
      {/* Left / Start architectural panel */}
      <div className="relative lg:w-1/2 bg-primary text-on-primary flex flex-col justify-between abr1-auth-hero overflow-hidden min-h-[240px]">
        <div className="absolute inset-0">
          <SafeImage
            src={RESORT_HERO}
            alt={t.auth.heroImgAlt}
            className="w-full h-full object-cover opacity-35"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-primary via-primary/80 to-primary/55" />
        </div>

        <div className="relative z-10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <BrandMark size={40} />
            <div className="min-w-0 text-start">
              <div className="font-display font-bold text-base tracking-tight text-white">
                <bdi dir="ltr">Alanya Beach Resort 1</bdi>
              </div>
              <div className="text-xs text-white/75">
                <bdi dir="ltr">ABR1</bdi> · {t.common.location}
              </div>
            </div>
          </div>
        </div>

        <div className="relative z-10 max-w-md mt-8 lg:mt-0 text-start">
          <p className="text-xs uppercase tracking-wider text-accent-surface font-semibold mb-2">
            {t.auth.heroEyebrow}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-white leading-tight">
            {t.auth.heroTitle}
          </h1>
          <p className="text-sm text-white/80 mt-3 leading-relaxed">
            {format(t.auth.heroSubtitle, { count: formatNumber(40) })}
          </p>
        </div>

        <div className="relative z-10 hidden lg:flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-white/70 pt-6 border-t border-white/15">
          <span>
            {t.common.blockA} (<bdi dir="ltr">A-1 – A-20</bdi>)
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {t.common.blockB} (<bdi dir="ltr">B-1 – B-20</bdi>)
          </span>
          <span aria-hidden="true">·</span>
          <span>{t.auth.heroFooterBlocks}</span>
        </div>
      </div>

      {/* Right / End form panel */}
      <div className="lg:w-1/2 flex flex-col justify-center items-center abr1-auth-form-col">
        <div className="w-full max-w-md min-w-0">
          {/* Language Switcher */}
          <div className="flex items-center justify-between gap-3 mb-6 pb-4 border-b border-outline">
            <div className="flex items-center gap-1.5 min-w-0 text-xs font-medium text-on-surface-muted">
              <Globe className="w-4 h-4 text-secondary shrink-0" />
              <span className="truncate">{t.common.languageLabel}</span>
            </div>
            <select
              value={lang}
              onChange={(e) => setLanguage(e.target.value as LanguageCode)}
              aria-label={t.common.languageAria}
              className="px-3 py-1.5 min-h-[44px] sm:min-h-[38px] rounded-lg border border-outline bg-surface-card text-xs font-semibold text-primary shrink-0 focus:outline-none focus:border-accent"
            >
              {SUPPORTED_LANGUAGES.map((code) => (
                <option key={code} value={code}>
                  {TRANSLATIONS[code].label}
                </option>
              ))}
            </select>
          </div>

          <div className="bg-surface-card border border-outline rounded-2xl p-5 sm:p-7 shadow-sm text-start">
            <h2 className="text-xl font-bold text-primary">{t.auth.loginTitle}</h2>
            <p className="text-xs text-on-surface-muted mt-1">{t.auth.loginSub}</p>

            {StagingTestModePanel && (
              <Suspense fallback={null}>
                <StagingTestModePanel
                  selectedRole={selectedTestRole}
                  onSelectRole={(role, email, nextPassword) => {
                    setSelectedTestRole(role);
                    setIdentifier(email);
                    setPassword(nextPassword);
                    setErrorKey(null);
                  }}
                  onClear={() => {
                    setSelectedTestRole(null);
                    setIdentifier('');
                    setPassword('');
                    setErrorKey(null);
                  }}
                  disabled={submitting}
                />
              </Suspense>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="mt-4 p-3 rounded-lg bg-danger-surface text-danger text-xs font-medium text-start"
              >
                {errorMessage}
              </div>
            )}

            <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="login-identifier"
                  className="block text-xs font-semibold text-on-surface text-start mb-1.5"
                >
                  {t.auth.identifier}
                </label>
                <input
                  id="login-identifier"
                  type="email"
                  autoComplete="email"
                  dir="ltr"
                  value={identifier}
                  onChange={(e) => {
                    setIdentifier(e.target.value);
                    if (selectedTestRole !== null) {
                      setSelectedTestRole(null);
                    }
                  }}
                  placeholder={t.auth.identifierPlaceholder}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary text-left focus:outline-none focus:border-accent focus:bg-surface-card transition-colors"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="login-password"
                    className="text-xs font-semibold text-on-surface text-start"
                  >
                    {t.auth.password}
                  </label>
                  <button
                    type="button"
                    onClick={() => setAuthRoute('recovery')}
                    className="text-xs font-semibold text-secondary hover:text-primary text-end shrink-0 cursor-pointer"
                  >
                    {t.auth.forgot}
                  </button>
                </div>
                <div className="flex items-center w-full rounded-xl border border-outline bg-surface focus-within:border-accent focus-within:bg-surface-card transition-colors overflow-hidden">
                  <input
                    id="login-password"
                    type={showPass ? 'text' : 'password'}
                    autoComplete="current-password"
                    dir="ltr"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="flex-1 min-w-0 px-3.5 py-2.5 bg-transparent text-sm text-primary text-left focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    className="abr1-touch-target shrink-0 flex items-center justify-center text-on-surface-muted hover:text-primary cursor-pointer"
                    aria-label={showPass ? t.common.hidePassword : t.common.showPassword}
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2.5 min-h-[44px] sm:min-h-0 text-xs text-on-surface-muted cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="rounded border-outline text-accent focus:ring-accent shrink-0"
                />
                <span>{t.auth.remember}</span>
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[46px] py-3 px-4 rounded-xl bg-primary hover:bg-secondary disabled:opacity-60 text-on-primary text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Lock className="w-4 h-4 shrink-0" />
                <span>{submitting ? t.auth.signingIn : t.auth.signInBtn}</span>
                <ArrowRight className="w-4 h-4 shrink-0 rtl:rotate-180" />
              </button>
            </form>

            <div className="mt-5 pt-4 border-t border-outline text-center">
              <p className="text-xs text-on-surface-muted">{t.auth.noAccount}</p>
              <button
                type="button"
                onClick={() => setAuthRoute('activation')}
                className="mt-1 inline-flex items-center gap-1 min-h-[44px] px-2 text-xs font-semibold text-accent hover:text-primary cursor-pointer"
              >
                <span>{t.auth.activateAccount}</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0 rtl:rotate-180" />
              </button>
            </div>
          </div>

          <div className="mt-4 p-3.5 rounded-xl bg-accent-surface/70 border border-outline flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-accent shrink-0 mt-0.5" />
            <p className="text-xs text-on-accent-surface leading-relaxed text-start">
              {t.auth.securityNote}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
