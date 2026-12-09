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
import { BackendNotificationPrefs, LanguageCode, NotificationPrefs } from '../../types/abr1';
import { formatApartmentCode, getInitials } from '../../utils/formatters';
import { Modal } from '../common/Modal';

export function ResidentProfile() {
  const {
    authUser,
    canAccessManagement,
    apartments,
    activeApartmentId,
    notificationPrefs,
    backendNotificationPrefs,
    toggleNotificationPref,
    toggleBackendNotificationPrefWithApi,
    updateResidentProfile,
    updateProfileWithApi,
    setPortalMode,
    changePasswordWithApi,
    logoutWithApi,
    showToast,
  } = useAbr1();

  const { t, lang, setLanguage, format, formatNumber, tDomain } = useTranslation();

  const activeAptRel =
    authUser?.apartments.find((a) => a.apartmentId === activeApartmentId) ??
    authUser?.apartments[0] ??
    null;
  const demoApt = !authUser
    ? (apartments.find((a) => a.id === activeApartmentId) ?? apartments[0])
    : null;
  const displayAptCode =
    formatApartmentCode(
      activeAptRel?.apartmentId ?? (authUser ? activeApartmentId : demoApt?.id),
      activeAptRel?.block ?? demoApt?.block ?? null,
      activeAptRel?.unitNumber ?? null
    ) || '—';
  const displayBlock = authUser ? (activeAptRel?.block ?? null) : (demoApt?.block ?? 'A');
  const displayFloor = authUser ? (activeAptRel?.floor ?? null) : (demoApt?.floor ?? null);
  const displayLayout = authUser ? (activeAptRel?.layout ?? null) : (demoApt?.layout ?? null);

  const displayName = authUser?.legalOriginalName ?? '';
  const displayEmail = authUser?.email ?? '';
  const displayPhone = authUser?.phone ?? '';

  const [editOpen, setEditOpen] = useState(false);
  const [fullName, setFullName] = useState(displayName);
  const [email, setEmail] = useState(displayEmail);
  const [phone, setPhone] = useState(displayPhone);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [notifBusyKey, setNotifBusyKey] = useState<keyof BackendNotificationPrefs | null>(null);

  const [passwordOpen, setPasswordOpen] = useState(false);
  const [oldPass, setOldPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [passError, setPassError] = useState('');
  const [passSubmitting, setPassSubmitting] = useState(false);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = fullName.trim();
    if (!trimmedName) return;

    if (!authUser) {
      updateResidentProfile({ fullName: trimmedName, email: email.trim(), phone: phone.trim() });
      setEditOpen(false);
      return;
    }

    setEditError(null);
    setEditSaving(true);
    const res = await updateProfileWithApi({
      legalOriginalName: trimmedName,
      phone: phone.trim() || null,
    });
    setEditSaving(false);
    if (!res.ok) {
      setEditError(res.message);
      return;
    }
    setEditOpen(false);
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!oldPass) {
      setPassError(t.auth.loginErrorEmpty);
      return;
    }
    if (newPass.length < 10) {
      setPassError(t.profile.passLengthError);
      return;
    }
    setPassError('');
    setPassSubmitting(true);
    const res = await changePasswordWithApi(oldPass, newPass);
    setPassSubmitting(false);

    if (!res.ok) {
      if (res.code === 'INVALID_CURRENT_PASSWORD') {
        setPassError(t.auth.invalidCredentials);
      } else if (res.code === 'WEAK_PASSWORD') {
        setPassError(t.profile.passLengthError);
      } else {
        setPassError(res.message);
      }
      return;
    }

    setOldPass('');
    setNewPass('');
    setPassError('');
    setPasswordOpen(false);
    showToast(t.profile.passUpdatedToast);
  };

  const demoPrefKeys: (keyof NotificationPrefs)[] = [
    'paymentReminders',
    'newCharges',
    'paymentConfirmations',
    'requestStatuses',
    'announcements',
  ];

  const backendPrefEntries: Array<{
    key: keyof BackendNotificationPrefs;
    label: string;
    desc: string;
  }> = [
    { key: 'charges', label: t.profile.prefs.newCharges.label, desc: t.profile.prefs.newCharges.desc },
    { key: 'payments', label: t.profile.prefs.paymentConfirmations.label, desc: t.profile.prefs.paymentConfirmations.desc },
    { key: 'requests', label: t.profile.prefs.requestStatuses.label, desc: t.profile.prefs.requestStatuses.desc },
    { key: 'announcements', label: t.profile.prefs.announcements.label, desc: t.profile.prefs.announcements.desc },
    { key: 'documents', label: t.profile.prefs.documents.label, desc: t.profile.prefs.documents.desc },
  ];

  const isTenantProfile =
    activeAptRel?.relationshipType === 'tenant' ||
    Boolean(authUser?.roles.includes('TENANT_RESIDENT') && !authUser?.roles.includes('PROPERTY_OWNER'));
  const aptCount = authUser?.apartments.length ?? 0;
  const staffRoleLabels = (authUser?.roles ?? [])
    .filter((r) => r === 'MANAGER' || r === 'ACCOUNTANT' || r === 'MAINTENANCE_STAFF')
    .map((r) => t.management.residents.systemRoleLabels[r]);
  const roleText =
    aptCount === 0 && staffRoleLabels.length > 0
      ? staffRoleLabels.join(' · ')
      : activeAptRel
      ? t.management.residents.relationshipLabels[activeAptRel.relationshipType]
      : isTenantProfile
      ? tDomain('personRole', 'tenant')
      : aptCount > 1
        ? format(t.domain.personRoleMultiOwner, { count: formatNumber(aptCount) })
        : tDomain('personRole', 'owner');

  return (
    <div className="max-w-3xl mx-auto space-y-5 min-w-0">
      <div className="min-w-0">
        <h1 className="abr1-page-title font-bold text-primary break-words">{t.profile.title}</h1>
        <p className="text-xs text-on-surface-muted mt-0.5">{t.profile.subtitle}</p>
      </div>

      {/* Resident Header Card */}
      <div className="bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 min-w-0">
        <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
          <div className="w-14 h-14 rounded-full bg-primary text-on-primary text-lg font-bold flex items-center justify-center shrink-0">
            {getInitials(displayName || displayAptCode)}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-bold text-primary break-words">{displayName}</h2>
            <div className="text-xs text-on-surface-muted mt-0.5 break-all">
              <bdi dir="ltr">{displayEmail}</bdi>
            </div>
            {displayPhone && (
              <div className="text-xs text-on-surface-muted tabular-nums break-all">
                <bdi dir="ltr">{displayPhone}</bdi>
              </div>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setFullName(displayName);
            setEmail(displayEmail);
            setPhone(displayPhone);
            setEditError(null);
            setEditOpen(true);
          }}
          data-testid="profile-edit-btn"
          className="self-start sm:self-center px-3.5 py-2 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer shrink-0 abr1-touch-chip"
        >
          <Edit3 className="w-3.5 h-3.5" />
          {t.profile.editBtn}
        </button>
      </div>

      {/* Apartment Info (Read-Only) */}
      <div className="bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 space-y-3 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-primary">{t.profile.linkedApartment}</h3>
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-on-surface-muted">
            <Lock className="w-3 h-3 shrink-0" />
            {t.profile.readOnlyBadge}
          </span>
        </div>
        <dl className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-outline text-xs min-w-0">
          <div>
            <dt className="text-on-surface-muted">{t.profile.aptNumber}</dt>
            <dd className="font-bold text-primary mt-0.5 tabular-nums">
              <bdi dir="ltr">{displayAptCode}</bdi>
            </dd>
          </div>
          <div>
            <dt className="text-on-surface-muted">{t.profile.blockFloor}</dt>
            <dd className="font-semibold text-primary mt-0.5 tabular-nums">
              {displayBlock
                ? format(t.profile.blockFloorValue, {
                    block: displayBlock,
                    floor: displayFloor !== null ? formatNumber(displayFloor) : '—',
                  })
                : '—'}
            </dd>
          </div>
          <div>
            <dt className="text-on-surface-muted">{t.profile.layoutLabel}</dt>
            <dd className="font-semibold text-primary mt-0.5">
              <bdi dir="ltr">{displayLayout || '—'}</bdi>
            </dd>
          </div>
          <div>
            <dt className="text-on-surface-muted">{t.profile.roleLabel}</dt>
            <dd className="font-semibold text-primary mt-0.5">{roleText}</dd>
          </div>
        </dl>
      </div>

      {/* Language Selector */}
      <div className="bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
        <div className="flex items-center gap-3 min-w-0">
          <Globe className="w-5 h-5 text-secondary shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-bold text-primary">{t.profile.languageTitle}</div>
            <div className="text-xs text-on-surface-muted">{t.profile.languageSub}</div>
          </div>
        </div>
        <select
          value={lang}
          onChange={(e) => setLanguage(e.target.value as LanguageCode)}
          aria-label={t.common.languageAria}
          className="w-full sm:w-auto max-w-full min-w-0 px-3.5 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary focus:outline-none focus:border-accent abr1-touch-chip"
        >
          {SUPPORTED_LANGUAGES.map((code) => (
            <option key={code} value={code}>
              {TRANSLATIONS[code].label}
            </option>
          ))}
        </select>
      </div>

      {/* Notification Preferences */}
      <div className="bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 space-y-4 min-w-0">
        <h3 className="text-sm font-bold text-primary">{t.profile.notificationsTitle}</h3>
        <div className="divide-y divide-outline">
          {authUser
            ? backendPrefEntries.map((pref) => {
                const active = backendNotificationPrefs[pref.key];
                const busy = notifBusyKey === pref.key;
                return (
                  <div key={pref.key} className="py-3 first:pt-0 flex items-center justify-between gap-3 min-w-0">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs sm:text-sm font-semibold text-primary break-words">{pref.label}</div>
                      <div className="text-[11px] text-on-surface-muted break-words">{pref.desc}</div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={active}
                      disabled={Boolean(notifBusyKey)}
                      data-testid={`notif-toggle-${pref.key}`}
                      onClick={async () => {
                        setNotifBusyKey(pref.key);
                        const res = await toggleBackendNotificationPrefWithApi(pref.key);
                        setNotifBusyKey(null);
                        if (!res.ok) {
                          showToast(res.message);
                        }
                      }}
                      className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer disabled:opacity-60 ${
                        active ? 'bg-accent' : 'bg-outline'
                      } ${busy ? 'animate-pulse' : ''}`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
                          active ? 'translate-x-5 rtl:-translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                );
              })
            : demoPrefKeys.map((key) => {
                const active = notificationPrefs[key];
                const pref = t.profile.prefs[key];
                return (
                  <div key={key} className="py-3 first:pt-0 flex items-center justify-between gap-3 min-w-0">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs sm:text-sm font-semibold text-primary break-words">{pref.label}</div>
                      <div className="text-[11px] text-on-surface-muted break-words">{pref.desc}</div>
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
          <div className="pt-3 flex items-center justify-between gap-3 min-w-0">
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <ShieldAlert className="w-4 h-4 text-danger shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-semibold text-primary break-words">
                  {t.profile.emergencyTitle}
                </div>
                <div className="text-[11px] text-on-surface-muted break-words">{t.profile.emergencyDesc}</div>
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
            onClick={() => {
              setPassError('');
              setPasswordOpen(true);
            }}
            className="px-4 py-2.5 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-2 cursor-pointer abr1-touch-chip"
          >
            <KeyRound className="w-4 h-4 text-secondary" />
            {t.profile.changePasswordBtn}
          </button>

          {canAccessManagement && (
            <button
              type="button"
              onClick={() => setPortalMode('management')}
              className="px-4 py-2.5 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-2 cursor-pointer abr1-touch-chip"
            >
              <Building2 className="w-4 h-4 text-accent" />
              {t.profile.goManagementBtn}
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setSignOutOpen(true)}
          className="px-4 py-2.5 rounded-xl bg-danger-surface text-danger hover:bg-danger hover:text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer abr1-touch-chip"
        >
          <LogOut className="w-4 h-4 rtl:rotate-180" />
          {t.profile.signOutBtn}
        </button>
      </div>

      {/* Edit Profile Modal */}
      <Modal
        open={editOpen}
        onClose={() => {
          if (!editSaving) setEditOpen(false);
        }}
        title={t.profile.editModalTitle}
      >
        <form onSubmit={handleSaveProfile} className="space-y-4">
          {editError && (
            <div className="p-3 rounded-lg bg-danger-surface text-danger text-xs font-medium" role="alert">
              {editError}
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.profile.fullNameLabel}
            </label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              data-testid="profile-fullname-input"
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
              disabled={Boolean(authUser)}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary text-start disabled:opacity-60 disabled:cursor-not-allowed"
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
              data-testid="profile-phone-input"
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary text-start"
            />
          </div>
          <button
            type="submit"
            disabled={editSaving}
            data-testid="profile-save-btn"
            className="w-full py-2.5 rounded-xl bg-primary hover:bg-secondary disabled:opacity-60 text-on-primary text-xs font-semibold cursor-pointer"
          >
            {t.profile.saveChangesBtn}
          </button>
        </form>
      </Modal>

      {/* Change Password Modal */}
      <Modal open={passwordOpen} onClose={() => setPasswordOpen(false)} title={t.profile.passwordModalTitle}>
        <form onSubmit={handleSavePassword} className="space-y-4">
          {passError && (
            <div className="p-3 rounded-lg bg-danger-surface text-danger text-xs font-medium">
              {passError}
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.profile.currentPassLabel}
            </label>
            <input
              type="password"
              autoComplete="current-password"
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
              autoComplete="new-password"
              dir="ltr"
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary text-start"
            />
          </div>
          <button
            type="submit"
            disabled={passSubmitting}
            className="w-full py-2.5 rounded-xl bg-primary hover:bg-secondary disabled:opacity-60 text-on-primary text-xs font-semibold cursor-pointer"
          >
            {t.profile.updatePassBtn}
          </button>
        </form>
      </Modal>

      {/* Sign Out Confirm Modal */}
      <Modal open={signOutOpen} onClose={() => setSignOutOpen(false)} title={t.profile.signOutModalTitle}>
        <div className="space-y-4">
          <p className="text-xs text-on-surface-muted">
            {format(t.profile.signOutConfirmText, { apt: displayAptCode })}
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => setSignOutOpen(false)}
              className="flex-1 min-w-[120px] py-2.5 rounded-xl border border-outline text-xs font-semibold text-on-surface-muted cursor-pointer"
            >
              {t.profile.signOutCancelBtn}
            </button>
            <button
              type="button"
              disabled={signingOut}
              onClick={async () => {
                setSigningOut(true);
                await logoutWithApi();
                setSigningOut(false);
                setSignOutOpen(false);
              }}
              className="flex-1 min-w-[120px] py-2.5 rounded-xl bg-danger disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
            >
              {t.profile.signOutConfirmBtn}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
