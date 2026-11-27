import React, { useState } from 'react';
import { Eye, EyeOff, Globe, Lock, ShieldCheck, ArrowRight, Building2 } from 'lucide-react';
import { RESORT_HERO } from '../../data/seedData';
import { SUPPORTED_LANGUAGES, TRANSLATIONS } from '../../i18n/translations';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import { LanguageCode } from '../../types/abr1';
import { BrandMark } from '../common/BrandMark';
import { SafeImage } from '../common/SafeImage';

export function ResidentLogin() {
  const { people, activeApartmentId, setPortalMode, setResidentRoute, setAuthRoute, showToast } = useAbr1();
  const { t, lang, setLanguage, format, formatNumber } = useTranslation();

  const resident = people.find((p) => p.id === 'P-1');
  const [identifier, setIdentifier] = useState('e.kovaleva@demo-abr1.tr');
  const [password, setPassword] = useState('abr1-demo-2026');
  const [showPass, setShowPass] = useState(false);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim() || !password.trim()) {
      setError(t.auth.loginErrorEmpty);
      return;
    }
    setError('');
    showToast(
      format(t.auth.loginSuccessToast, {
        apt: activeApartmentId,
        name: resident?.fullName ?? 'Elena Kovaleva',
      })
    );
    setPortalMode('resident');
    setResidentRoute('home');
  };

  return (
    <div className="min-h-screen bg-surface flex flex-col lg:flex-row">
      {/* Left architectural panel */}
      <div className="relative lg:w-1/2 bg-primary text-on-primary flex flex-col justify-between p-6 sm:p-10 overflow-hidden min-h-[260px] lg:min-h-screen">
        <div className="absolute inset-0">
          <SafeImage
            src={RESORT_HERO}
            alt={t.auth.heroImgAlt}
            className="w-full h-full object-cover opacity-35"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-primary via-primary/80 to-primary/55" />
        </div>

        <div className="relative z-10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <BrandMark size={40} />
            <div>
              <div className="font-display font-bold text-base tracking-tight text-white">
                <bdi dir="ltr">Alanya Beach Resort 1</bdi>
              </div>
              <div className="text-xs text-white/75">
                <bdi dir="ltr">ABR1</bdi> · {t.common.location}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setPortalMode('management')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium text-white transition-colors cursor-pointer"
          >
            <Building2 className="w-3.5 h-3.5" />
            {t.common.managementConsoleShort}
          </button>
        </div>

        <div className="relative z-10 max-w-md mt-8 lg:mt-0">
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

        <div className="relative z-10 hidden lg:flex items-center gap-6 text-xs text-white/70 pt-6 border-t border-white/15">
          <span>
            {t.common.blockA} (<bdi dir="ltr">A-1 – A-20</bdi>)
          </span>
          <span>·</span>
          <span>
            {t.common.blockB} (<bdi dir="ltr">B-1 – B-20</bdi>)
          </span>
          <span>·</span>
          <span>
            <bdi dir="ltr">{t.auth.heroFooterBlocks}</bdi>
          </span>
        </div>
      </div>

      {/* Right form panel */}
      <div className="lg:w-1/2 flex flex-col justify-center items-center p-6 sm:p-10">
        <div className="w-full max-w-md">
          {/* Language Switcher */}
          <div className="flex items-center justify-between mb-6 pb-4 border-b border-outline">
            <div className="flex items-center gap-1.5 text-xs font-medium text-on-surface-muted">
              <Globe className="w-4 h-4 text-secondary" />
              <span>{t.common.languageLabel}</span>
            </div>
            <select
              value={lang}
              onChange={(e) => setLanguage(e.target.value as LanguageCode)}
              aria-label={t.common.languageAria}
              className="px-3 py-1.5 rounded-lg border border-outline bg-surface-card text-xs font-semibold text-primary focus:outline-none focus:border-accent"
            >
              {SUPPORTED_LANGUAGES.map((code) => (
                <option key={code} value={code}>
                  {TRANSLATIONS[code].label}
                </option>
              ))}
            </select>
          </div>

          <div className="bg-surface-card border border-outline rounded-2xl p-6 sm:p-7 shadow-sm">
            <h2 className="text-xl font-bold text-primary">{t.auth.loginTitle}</h2>
            <p className="text-xs text-on-surface-muted mt-1">{t.auth.loginSub}</p>

            {error && (
              <div className="mt-4 p-3 rounded-lg bg-danger-surface text-danger text-xs font-medium">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-on-surface mb-1.5">
                  {t.auth.identifier}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder={t.auth.identifierPlaceholder}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary text-start focus:outline-none focus:border-accent focus:bg-surface-card transition-colors"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-on-surface">{t.auth.password}</label>
                  <button
                    type="button"
                    onClick={() => setAuthRoute('recovery')}
                    className="text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
                  >
                    {t.auth.forgot}
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showPass ? 'text' : 'password'}
                    dir="ltr"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 pe-10 rounded-xl border border-outline bg-surface text-sm text-primary text-start focus:outline-none focus:border-accent focus:bg-surface-card transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    className="absolute inset-y-0 end-0 px-3 flex items-center text-on-surface-muted hover:text-primary cursor-pointer"
                    aria-label={showPass ? t.common.hidePassword : t.common.showPassword}
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-on-surface-muted cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="rounded border-outline text-accent focus:ring-accent"
                />
                {t.auth.remember}
              </label>

              <button
                type="submit"
                className="w-full py-3 px-4 rounded-xl bg-primary hover:bg-secondary text-on-primary text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                {t.auth.signInBtn}
                <ArrowRight className="w-4 h-4 rtl:rotate-180" />
              </button>
            </form>

            <div className="mt-5 pt-4 border-t border-outline text-center">
              <p className="text-xs text-on-surface-muted">{t.auth.noAccount}</p>
              <button
                type="button"
                onClick={() => setAuthRoute('activation')}
                className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-accent hover:text-primary cursor-pointer"
              >
                {t.auth.activateAccount}
                <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
              </button>
            </div>
          </div>

          <div className="mt-4 p-3.5 rounded-xl bg-accent-surface/70 border border-outline flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-accent shrink-0 mt-0.5" />
            <p className="text-xs text-on-accent-surface leading-relaxed">{t.auth.securityNote}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
