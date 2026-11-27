import React, { useState } from 'react';
import {
  Building2,
  Edit3,
  Globe,
  KeyRound,
  Lock,
  LogOut,
  ShieldAlert,
} from 'lucide-react';
import { SUPPORTED_LANGUAGES, TRANSLATIONS } from '../../i18n/translations';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import { LanguageCode, NotificationPrefs } from '../../types/abr1';
import { getInitials } from '../../utils/formatters';
import { Modal } from '../common/Modal';

export function ResidentProfile() {
  const {
    people,
    apartments,
    activeApartmentId,
    notificationPrefs,
    toggleNotificationPref,
    updateResidentProfile,
    setPortalMode,
    setAuthRoute,
    showToast,
  } = useAbr1();

  const { t, lang, setLanguage, format, formatNumber, tDomain } = useTranslation();

  const person = people.find((p) => p.id === 'P-1') ?? people[0];
  const apt = apartments.find((a) => a.id === activeApartmentId) ?? apartments[0];

  const [editOpen, setEditOpen] = useState(false);
  const [fullName, setFullName] = useState(person?.fullName ?? 'Elena Kovaleva');
  const [email, setEmail] = useState(person?.email ?? 'e.kovaleva@demo-abr1.tr');
  const [phone, setPhone] = useState(person?.phone ?? '+90 555 010 00 08');

  const [passwordOpen, setPasswordOpen] = useState(false);
  const [oldPass, setOldPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [signOutOpen, setSignOutOpen] = useState(false);

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) return;
    updateResidentProfile({ fullName: fullName.trim(), email: email.trim(), phone: phone.trim() });
    setEditOpen(false);
  };

  const handleSavePassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (newPass.length < 8) {
      showToast(t.profile.passLengthError);
      return;
    }
    setOldPass('');
    setNewPass('');
    setPasswordOpen(false);
    showToast(t.profile.passUpdatedToast);
  };

  const prefKeys: (keyof NotificationPrefs)[] = [
    'paymentReminders',
    'newCharges',
    'paymentConfirmations',
    'requestStatuses',
    'announcements',
  ];

  const roleText = person
    ? person.apartments.length > 1 && person.role === 'owner'
      ? format(t.domain.personRoleMultiOwner, { count: formatNumber(person.apartments.length) })
      : tDomain('personRole', person.role)
    : tDomain('personRole', 'owner');

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <div>
        <h1 className="text-xl font-bold text-primary">{t.profile.title}</h1>
        <p className="text-xs text-on-surface-muted mt-0.5">{t.profile.subtitle}</p>
      </div>

      {/* Resident Header Card */}
      <div className="bg-surface-card border border-outline rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-full bg-primary text-on-primary text-lg font-bold flex items-center justify-center shrink-0">
            {getInitials(person?.fullName ?? 'Elena Kovaleva')}
          </div>
          <div>
            <h2 className="text-lg font-bold text-primary">{person?.fullName}</h2>
            <div className="text-xs text-on-surface-muted mt-0.5">
              <bdi dir="ltr">{person?.email}</bdi>
            </div>
            <div className="text-xs text-on-surface-muted tabular-nums">
              <bdi dir="ltr">{person?.phone}</bdi>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setFullName(person?.fullName ?? '');
            setEmail(person?.email ?? '');
            setPhone(person?.phone ?? '');
            setEditOpen(true);
          }}
          className="self-start sm:self-center px-3.5 py-2 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Edit3 className="w-3.5 h-3.5" />
          {t.profile.editBtn}
        </button>
      </div>

      {/* Apartment Info (Read-Only) */}
      <div className="bg-surface-card border border-outline rounded-2xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-primary">{t.profile.linkedApartment}</h3>
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-on-surface-muted">
            <Lock className="w-3 h-3 shrink-0" />
            {t.profile.readOnlyBadge}
          </span>
        </div>
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-outline text-xs">
          <div>
            <dt className="text-on-surface-muted">{t.profile.aptNumber}</dt>
            <dd className="font-bold text-primary mt-0.5 tabular-nums">
              <bdi dir="ltr">{apt.id}</bdi>
            </dd>
          </div>
          <div>
            <dt className="text-on-surface-muted">{t.profile.blockFloor}</dt>
            <dd className="font-semibold text-primary mt-0.5 tabular-nums">
              {format(t.profile.blockFloorValue, {
                block: apt.block,
                floor: formatNumber(apt.floor),
              })}
            </dd>
          </div>
          <div>
            <dt className="text-on-surface-muted">{t.profile.layoutLabel}</dt>
            <dd className="font-semibold text-primary mt-0.5">
              <bdi dir="ltr">{apt.layout}</bdi>
            </dd>
          </div>
          <div>
            <dt className="text-on-surface-muted">{t.profile.roleLabel}</dt>
            <dd className="font-semibold text-primary mt-0.5">{roleText}</dd>
          </div>
        </dl>
      </div>

      {/* Language Selector */}
      <div className="bg-surface-card border border-outline rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Globe className="w-5 h-5 text-secondary shrink-0" />
          <div>
            <div className="text-sm font-bold text-primary">{t.profile.languageTitle}</div>
            <div className="text-xs text-on-surface-muted">{t.profile.languageSub}</div>
          </div>
        </div>
        <select
          value={lang}
          onChange={(e) => setLanguage(e.target.value as LanguageCode)}
          aria-label={t.common.languageAria}
          className="px-3.5 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary focus:outline-none focus:border-accent"
        >
          {SUPPORTED_LANGUAGES.map((code) => (
            <option key={code} value={code}>
              {TRANSLATIONS[code].label}
            </option>
          ))}
        </select>
      </div>

      {/* Notification Preferences */}
      <div className="bg-surface-card border border-outline rounded-2xl p-5 space-y-4">
        <h3 className="text-sm font-bold text-primary">{t.profile.notificationsTitle}</h3>
        <div className="divide-y divide-outline">
          {prefKeys.map((key) => {
            const active = notificationPrefs[key];
            const pref = t.profile.prefs[key];
            return (
              <div key={key} className="py-3 first:pt-0 flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs sm:text-sm font-semibold text-primary">{pref.label}</div>
                  <div className="text-[11px] text-on-surface-muted">{pref.desc}</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={active}
                  onClick={() => toggleNotificationPref(key)}
                  className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                    active ? 'bg-accent' : 'bg-outline'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
                      active ? 'translate-x-5 rtl:-translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            );
          })}

          {/* Locked Emergency Alerts */}
          <div className="pt-3 flex items-center justify-between gap-4">
            <div className="flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-danger shrink-0 mt-0.5" />
              <div>
                <div className="text-xs sm:text-sm font-semibold text-primary">
                  {t.profile.emergencyTitle}
                </div>
                <div className="text-[11px] text-on-surface-muted">{t.profile.emergencyDesc}</div>
              </div>
            </div>
            <button
              type="button"
              disabled
              aria-checked={true}
              role="switch"
              className="w-11 h-6 rounded-full bg-primary/60 p-0.5 shrink-0 opacity-75 cursor-not-allowed"
            >
              <span className="block w-5 h-5 rounded-full bg-white translate-x-5 rtl:-translate-x-5" />
            </button>
          </div>
        </div>
      </div>

      {/* Security, Portal Switch & Sign Out */}
      <div className="bg-surface-card border border-outline rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => setPasswordOpen(true)}
            className="px-4 py-2.5 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-2 cursor-pointer"
          >
            <KeyRound className="w-4 h-4 text-secondary" />
            {t.profile.changePasswordBtn}
          </button>

          <button
            type="button"
            onClick={() => setPortalMode('management')}
            className="px-4 py-2.5 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-2 cursor-pointer"
          >
            <Building2 className="w-4 h-4 text-accent" />
            {t.profile.goManagementBtn}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setSignOutOpen(true)}
          className="px-4 py-2.5 rounded-xl bg-danger-surface text-danger hover:bg-danger hover:text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4 rtl:rotate-180" />
          {t.profile.signOutBtn}
        </button>
      </div>

      {/* Edit Profile Modal */}
      <Modal open={editOpen} onClose={() => setEditOpen(false)} title={t.profile.editModalTitle}>
        <form onSubmit={handleSaveProfile} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.profile.fullNameLabel}
            </label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.profile.emailLabel}
            </label>
            <input
              type="email"
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary text-start"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.profile.phoneLabel}
            </label>
            <input
              type="text"
              dir="ltr"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary text-start"
            />
          </div>
          <button
            type="submit"
            className="w-full py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold cursor-pointer"
          >
            {t.profile.saveChangesBtn}
          </button>
        </form>
      </Modal>

      {/* Change Password Modal */}
      <Modal open={passwordOpen} onClose={() => setPasswordOpen(false)} title={t.profile.passwordModalTitle}>
        <form onSubmit={handleSavePassword} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.profile.currentPassLabel}
            </label>
            <input
              type="password"
              dir="ltr"
              value={oldPass}
              onChange={(e) => setOldPass(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary text-start"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.profile.newPassLabel}
            </label>
            <input
              type="password"
              dir="ltr"
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary text-start"
            />
          </div>
          <button
            type="submit"
            className="w-full py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold cursor-pointer"
          >
            {t.profile.updatePassBtn}
          </button>
        </form>
      </Modal>

      {/* Sign Out Confirm Modal */}
      <Modal open={signOutOpen} onClose={() => setSignOutOpen(false)} title={t.profile.signOutModalTitle}>
        <div className="space-y-4">
          <p className="text-xs text-on-surface-muted">
            {format(t.profile.signOutConfirmText, { apt: apt.id })}
          </p>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => setSignOutOpen(false)}
              className="flex-1 py-2.5 rounded-xl border border-outline text-xs font-semibold text-on-surface-muted cursor-pointer"
            >
              {t.profile.signOutCancelBtn}
            </button>
            <button
              type="button"
              onClick={() => {
                setSignOutOpen(false);
                setAuthRoute('login');
                setPortalMode('auth');
              }}
              className="flex-1 py-2.5 rounded-xl bg-danger text-white text-xs font-semibold cursor-pointer"
            >
              {t.profile.signOutConfirmBtn}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
