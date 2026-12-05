import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Loader2, RefreshCw, Save, Search, ShieldCheck } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import {
  getAdminSettings,
  listAdminAuditLog,
  listAdminPeople,
  updateAdminSettings,
  type AdminAuditEntry,
  type AdminPersonRecord,
} from '../../services/adminApi';
import { useAbr1 } from '../../store/abr1Store';
import type { SystemRole } from '../../types/abr1';
import { AdaptiveDataView } from '../common/AdaptiveDataView';

const STAFF_ROLES: SystemRole[] = ['MANAGER', 'ACCOUNTANT', 'MAINTENANCE_STAFF'];

function formatAuditMetadata(
  metadata: Record<string, unknown>,
  emptyLabel: string
): string {
  const entries = Object.entries(metadata).filter(
    ([, val]) => val !== undefined && val !== null && val !== ''
  );
  if (entries.length === 0) return emptyLabel;
  return entries
    .map(([key, val]) => {
      if (Array.isArray(val)) return `${key}: ${val.join(', ')}`;
      if (typeof val === 'object') return `${key}: ${JSON.stringify(val)}`;
      return `${key}: ${String(val)}`;
    })
    .join(' · ');
}

export function ManagementSettings() {
  const { settings, syncComplexSettings, showToast, handleApiUnauthorized } = useAbr1();
  const { t, format, formatDateTime, formatNumber } = useTranslation();

  const [complexName, setComplexName] = useState(settings.complexName);
  const [defaultAidat, setDefaultAidat] = useState(String(settings.defaultAidat));
  const [bankRecipient, setBankRecipient] = useState(settings.bankRecipient);
  const [bankName, setBankName] = useState(settings.bankName);
  const [bankIban, setBankIban] = useState(settings.bankIban);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [settingsLoadError, setSettingsLoadError] = useState<string | null>(null);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsSubmitError, setSettingsSubmitError] = useState<string | null>(null);

  const [people, setPeople] = useState<AdminPersonRecord[]>([]);
  const [staffLoading, setStaffLoading] = useState(true);
  const [staffError, setStaffError] = useState<string | null>(null);

  const [auditEntries, setAuditEntries] = useState<AdminAuditEntry[]>([]);
  const [auditLoading, setAuditLoading] = useState(true);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState('all');

  const loadSettings = useCallback(async () => {
    setSettingsLoading(true);
    setSettingsLoadError(null);
    setSettingsSubmitError(null);
    try {
      const res = await getAdminSettings();
      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setSettingsLoadError(
          t.management.residents.errorCodes[res.code] ??
            res.message ??
            t.management.settings.settingsLoadError
        );
        return;
      }
      const next = res.data.settings;
      setComplexName(next.complexName);
      setDefaultAidat(String(next.defaultAidat));
      setBankRecipient(next.bankRecipient);
      setBankName(next.bankName);
      setBankIban(next.bankIban);
      syncComplexSettings(next);
    } catch {
      setSettingsLoadError(t.management.settings.settingsLoadError);
    } finally {
      setSettingsLoading(false);
    }
  }, [handleApiUnauthorized, syncComplexSettings, t]);

  const loadStaff = useCallback(async () => {
    setStaffLoading(true);
    setStaffError(null);
    try {
      const res = await listAdminPeople();
      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setStaffError(
          t.management.residents.errorCodes[res.code] ??
            res.message ??
            t.management.settings.staffLoadError
        );
        return;
      }
      setPeople(res.data.people);
    } catch {
      setStaffError(t.management.settings.staffLoadError);
    } finally {
      setStaffLoading(false);
    }
  }, [handleApiUnauthorized, t]);

  const loadAudit = useCallback(async () => {
    setAuditLoading(true);
    setAuditError(null);
    try {
      const res = await listAdminAuditLog(200);
      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setAuditError(
          t.management.residents.errorCodes[res.code] ??
            res.message ??
            t.management.settings.auditLoadError
        );
        return;
      }
      setAuditEntries(res.data.entries);
    } catch {
      setAuditError(t.management.settings.auditLoadError);
    } finally {
      setAuditLoading(false);
    }
  }, [handleApiUnauthorized, t]);

  useEffect(() => {
    void Promise.all([loadSettings(), loadStaff(), loadAudit()]);
  }, [loadSettings, loadStaff, loadAudit]);

  const staffMembers = useMemo(
    () => people.filter((p) => p.roles.some((r) => STAFF_ROLES.includes(r))),
    [people]
  );

  const peopleById = useMemo(() => {
    const map = new Map<string, AdminPersonRecord>();
    for (const p of people) {
      map.set(p.personId, p);
    }
    return map;
  }, [people]);

  const distinctActions = useMemo(() => {
    const set = new Set<string>();
    for (const entry of auditEntries) {
      if (entry.action) set.add(entry.action);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [auditEntries]);

  const resolveActorName = useCallback(
    (actorPersonId: string | null): string => {
      if (!actorPersonId) return t.management.settings.auditActorSystem;
      return peopleById.get(actorPersonId)?.legalOriginalName ?? actorPersonId;
    },
    [peopleById, t.management.settings.auditActorSystem]
  );

  const filteredAudit = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditEntries
      .filter((e) => (auditActionFilter === 'all' ? true : e.action === auditActionFilter))
      .filter((e) => {
        if (!q) return true;
        const actorName = resolveActorName(e.actorPersonId).toLowerCase();
        const metaText = formatAuditMetadata(
          e.metadata,
          t.management.settings.auditMetadataEmpty
        ).toLowerCase();
        return (
          e.action.toLowerCase().includes(q) ||
          e.targetKind.toLowerCase().includes(q) ||
          e.targetId.toLowerCase().includes(q) ||
          (e.actorPersonId ?? '').toLowerCase().includes(q) ||
          actorName.includes(q) ||
          metaText.includes(q)
        );
      });
  }, [
    auditEntries,
    auditActionFilter,
    auditSearch,
    resolveActorName,
    t.management.settings.auditMetadataEmpty,
  ]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsSubmitError(null);

    const trimmedName = complexName.trim();
    const parsedAidat = Number(defaultAidat);
    const trimmedRecipient = bankRecipient.trim();
    const trimmedBank = bankName.trim();
    const compactIban = bankIban.replace(/\s+/g, '').toUpperCase();
    const validIban =
      /^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(compactIban) &&
      (!compactIban.startsWith('TR') || compactIban.length === 26);

    if (
      trimmedName.length < 2 ||
      trimmedName.length > 120 ||
      !Number.isFinite(parsedAidat) ||
      parsedAidat <= 0 ||
      parsedAidat > 1_000_000 ||
      trimmedRecipient.length < 2 ||
      trimmedRecipient.length > 160 ||
      trimmedBank.length < 2 ||
      trimmedBank.length > 160 ||
      !validIban
    ) {
      setSettingsSubmitError(t.management.settings.validationError);
      return;
    }

    setSettingsSaving(true);
    try {
      const res = await updateAdminSettings({
        complexName: trimmedName,
        defaultAidat: Math.round(parsedAidat * 100) / 100,
        bankRecipient: trimmedRecipient,
        bankName: trimmedBank,
        bankIban: compactIban,
      });

      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setSettingsSubmitError(
          t.management.residents.errorCodes[res.code] ??
            res.message ??
            t.management.settings.settingsLoadError
        );
        return;
      }

      const saved = res.data.settings;
      setComplexName(saved.complexName);
      setDefaultAidat(String(saved.defaultAidat));
      setBankRecipient(saved.bankRecipient);
      setBankName(saved.bankName);
      setBankIban(saved.bankIban);
      syncComplexSettings(saved);
      showToast(t.toasts.settingsSavedAudit);
      void loadAudit();
    } catch {
      setSettingsSubmitError(t.management.settings.settingsLoadError);
    } finally {
      setSettingsSaving(false);
    }
  };

  return (
    <div className="space-y-6 min-w-0" data-testid="management-settings-root">
      <div className="min-w-0">
        <h1 className="abr1-page-title font-bold text-primary break-words">
          {t.management.settings.title}
        </h1>
        <p className="text-xs text-on-surface-muted mt-0.5 break-words">
          {t.management.settings.subtitle}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-w-0">
        <form
          onSubmit={(e) => void handleSave(e)}
          noValidate
          className="lg:col-span-7 min-w-0 bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 space-y-4"
          data-testid="settings-form-card"
        >
          <div className="flex items-center justify-between gap-2 min-w-0">
            <h2 className="text-sm font-bold text-primary truncate">
              {t.management.settings.bankCardTitle}
            </h2>
            <button
              type="button"
              onClick={() => void loadSettings()}
              disabled={settingsLoading || settingsSaving}
              aria-label={t.management.residents.refreshBtn}
              data-testid="settings-form-refresh-btn"
              className="p-2 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-on-surface-muted hover:text-primary cursor-pointer disabled:opacity-50 min-h-[36px] min-w-[36px] flex items-center justify-center shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${settingsLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {settingsLoading ? (
            <div
              className="py-6 flex items-center gap-2 text-xs text-on-surface-muted"
              data-testid="settings-form-loading"
            >
              <Loader2 className="w-4 h-4 animate-spin text-secondary shrink-0" />
              <span>{t.management.settings.settingsLoading}</span>
            </div>
          ) : settingsLoadError ? (
            <div
              className="p-3 rounded-xl bg-danger-surface text-danger text-xs space-y-2"
              role="alert"
              data-testid="settings-form-load-error"
            >
              <div className="break-words">{settingsLoadError}</div>
              <button
                type="button"
                onClick={() => void loadSettings()}
                data-testid="settings-form-retry-btn"
                className="px-3 py-1.5 rounded-lg bg-surface-card border border-danger/30 font-semibold text-danger cursor-pointer"
              >
                {t.management.settings.auditRetryBtn}
              </button>
            </div>
          ) : (
            <>
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-on-surface mb-1">
                  {t.management.settings.complexNameLabel}
                </label>
                <input
                  type="text"
                  value={complexName}
                  onChange={(e) => setComplexName(e.target.value)}
                  data-testid="settings-complex-name"
                  className="w-full min-w-0 px-3.5 py-2 rounded-xl border border-outline bg-surface text-sm text-primary"
                />
              </div>
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-on-surface mb-1">
                  {t.management.settings.defaultAidatLabel}
                </label>
                <input
                  type="number"
                  dir="ltr"
                  value={defaultAidat}
                  onChange={(e) => setDefaultAidat(e.target.value)}
                  data-testid="settings-default-aidat"
                  className="w-full min-w-0 px-3.5 py-2 rounded-xl border border-outline bg-surface text-sm font-bold text-primary tabular-nums text-start"
                />
              </div>
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-on-surface mb-1">
                  {t.management.settings.recipientLabel}
                </label>
                <input
                  type="text"
                  value={bankRecipient}
                  onChange={(e) => setBankRecipient(e.target.value)}
                  data-testid="settings-bank-recipient"
                  className="w-full min-w-0 px-3.5 py-2 rounded-xl border border-outline bg-surface text-sm text-primary"
                />
              </div>
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-on-surface mb-1">
                  {t.management.settings.bankLabel}
                </label>
                <input
                  type="text"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  data-testid="settings-bank-name"
                  className="w-full min-w-0 px-3.5 py-2 rounded-xl border border-outline bg-surface text-sm text-primary"
                />
              </div>
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-on-surface mb-1">
                  {t.management.settings.ibanLabel}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={bankIban}
                  onChange={(e) => setBankIban(e.target.value)}
                  data-testid="settings-bank-iban"
                  className="w-full min-w-0 px-3.5 py-2 rounded-xl border border-outline bg-surface font-mono text-sm text-primary text-start"
                />
              </div>

              {settingsSubmitError && (
                <div
                  className="p-3 rounded-xl bg-danger-surface text-danger text-xs flex items-start gap-2"
                  role="alert"
                  data-testid="settings-form-error"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="break-words">{settingsSubmitError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={settingsSaving}
                data-testid="settings-save-btn"
                className="px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 abr1-touch-chip"
              >
                {settingsSaving ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="w-4 h-4" aria-hidden="true" />
                )}
                {settingsSaving ? t.management.settings.savingLabel : t.management.settings.saveSettingsBtn}
              </button>
            </>
          )}
        </form>

        {/* Real D1 Staff & Roles */}
        <div
          className="lg:col-span-5 min-w-0 bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 space-y-4 h-fit"
          data-testid="settings-staff-card"
        >
          <div className="flex items-center justify-between gap-2 min-w-0">
            <h2 className="text-sm font-bold text-primary flex items-center gap-1.5 min-w-0">
              <ShieldCheck className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
              <span className="truncate">{t.management.settings.staffTitle}</span>
            </h2>
            <button
              type="button"
              onClick={() => void loadStaff()}
              disabled={staffLoading}
              aria-label={t.management.residents.refreshBtn}
              className="p-2 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-on-surface-muted hover:text-primary cursor-pointer disabled:opacity-50 min-h-[36px] min-w-[36px] flex items-center justify-center shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${staffLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {staffLoading ? (
            <div className="py-4 flex items-center gap-2 text-xs text-on-surface-muted">
              <Loader2 className="w-4 h-4 animate-spin text-secondary shrink-0" />
              <span>{t.management.settings.staffLoading}</span>
            </div>
          ) : staffError ? (
            <div
              className="p-3 rounded-xl bg-danger-surface text-danger text-xs space-y-2"
              role="alert"
              data-testid="settings-staff-error"
            >
              <div className="break-words">{staffError}</div>
              <button
                type="button"
                onClick={() => void loadStaff()}
                className="px-3 py-1.5 rounded-lg bg-surface-card border border-danger/30 font-semibold text-danger cursor-pointer"
              >
                {t.management.settings.auditRetryBtn}
              </button>
            </div>
          ) : staffMembers.length === 0 ? (
            <p className="text-xs text-on-surface-muted">{t.management.settings.staffEmpty}</p>
          ) : (
            <div className="divide-y divide-outline" data-testid="settings-staff-list">
              {staffMembers.map((s) => (
                <div
                  key={s.personId}
                  className="py-3 first:pt-0 last:pb-0 min-w-0"
                  data-testid={`settings-staff-row-${s.personId}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                    <span className="text-xs font-bold text-primary break-words">
                      {s.legalOriginalName}
                    </span>
                    <span
                      className={`text-[11px] font-semibold shrink-0 ${
                        s.status === 'active'
                          ? 'text-success'
                          : s.status === 'suspended'
                          ? 'text-danger'
                          : 'text-warning-text'
                      }`}
                    >
                      {t.management.residents.statusLabels[s.status]}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-secondary mt-0.5 break-words">
                    {s.roles
                      .map((r) => t.management.residents.systemRoleLabels[r])
                      .join(' · ')}
                  </div>
                  <div className="text-[11px] text-on-surface-muted mt-0.5 break-all">
                    <bdi dir="ltr">{s.email || t.management.residents.noEmail}</bdi>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Real D1 Audit Log */}
      <div
        className="bg-surface-card border border-outline rounded-2xl overflow-hidden min-w-0"
        data-testid="settings-audit-card"
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-outline space-y-3 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 min-w-0">
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-primary">
                {t.management.settings.auditTitle}
              </h2>
              <p className="text-[11px] text-on-surface-muted break-words">
                {t.management.settings.auditSub}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadAudit()}
              disabled={auditLoading}
              className="self-start sm:self-center px-3 py-2 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 abr1-touch-chip shrink-0"
              data-testid="settings-audit-refresh-btn"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${auditLoading ? 'animate-spin' : ''}`} />
              <span>{t.management.residents.refreshBtn}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <div className="relative w-full sm:flex-1 min-w-0 sm:min-w-[200px]">
              <Search className="w-4 h-4 text-on-surface-muted absolute start-3 top-3 md:top-2.5" />
              <input
                type="text"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder={t.management.settings.auditSearchPlaceholder}
                className="w-full min-w-0 ps-9 pe-3 py-2 rounded-xl border border-outline bg-surface text-xs text-primary abr1-touch-chip"
                data-testid="settings-audit-search"
              />
            </div>
            <select
              value={auditActionFilter}
              onChange={(e) => setAuditActionFilter(e.target.value)}
              aria-label={t.management.settings.colAction}
              className="w-full sm:w-auto min-w-0 px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary abr1-touch-chip"
              data-testid="settings-audit-action-filter"
            >
              <option value="all">{t.management.settings.auditAllActions}</option>
              {distinctActions.map((act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              ))}
            </select>
          </div>

          {!auditLoading && !auditError && (
            <div className="text-[11px] text-on-surface-muted tabular-nums">
              {format(t.management.settings.auditLoadedLimitHint, {
                count: formatNumber(filteredAudit.length),
                max: formatNumber(auditEntries.length),
              })}
            </div>
          )}
        </div>

        {auditLoading ? (
          <div
            className="p-8 flex items-center justify-center gap-2 text-xs text-on-surface-muted"
            data-testid="settings-audit-loading"
          >
            <Loader2 className="w-4 h-4 animate-spin text-secondary shrink-0" />
            <span>{t.management.settings.auditLoading}</span>
          </div>
        ) : auditError ? (
          <div
            className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-danger-surface/60 text-danger text-xs"
            role="alert"
            data-testid="settings-audit-error"
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words">{auditError}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadAudit()}
              className="self-start sm:self-center px-3.5 py-2 rounded-xl bg-surface-card border border-danger/30 font-semibold text-danger cursor-pointer abr1-touch-chip shrink-0"
              data-testid="settings-audit-retry-btn"
            >
              {t.management.settings.auditRetryBtn}
            </button>
          </div>
        ) : filteredAudit.length === 0 ? (
          <div
            className="p-8 text-center text-xs text-on-surface-muted"
            data-testid="settings-audit-empty"
          >
            {t.management.settings.auditEmpty}
          </div>
        ) : (
          <AdaptiveDataView
            items={filteredAudit}
            getRowKey={(entry) => entry.id}
            ariaLabel={t.management.settings.auditTitle}
            columns={[
              {
                key: 'time',
                header: t.management.settings.colTime,
                cellClassName: 'tabular-nums text-on-surface-muted whitespace-nowrap',
                render: (entry) => <bdi dir="ltr">{formatDateTime(entry.createdAt)}</bdi>,
              },
              {
                key: 'staff',
                header: t.management.settings.colStaff,
                cellClassName: 'font-semibold text-primary break-words',
                render: (entry) => resolveActorName(entry.actorPersonId),
              },
              {
                key: 'action',
                header: t.management.settings.colAction,
                cellClassName: 'text-on-surface font-mono text-[11px]',
                render: (entry) => <bdi dir="ltr">{entry.action}</bdi>,
              },
              {
                key: 'target',
                header: t.management.settings.colTarget,
                cellClassName: 'font-semibold text-secondary tabular-nums',
                render: (entry) => (
                  <bdi dir="ltr">
                    {entry.targetKind}: {entry.targetId}
                  </bdi>
                ),
              },
              {
                key: 'change',
                header: t.management.settings.colChange,
                cellClassName: 'text-on-surface-muted break-words max-w-xs',
                render: (entry) =>
                  formatAuditMetadata(
                    entry.metadata,
                    t.management.settings.auditMetadataEmpty
                  ),
              },
            ]}
            renderMobileCard={(entry) => (
              <div className="space-y-1 text-xs min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-primary break-words">
                    {resolveActorName(entry.actorPersonId)}
                  </span>
                  <span className="text-on-surface-muted tabular-nums">
                    <bdi dir="ltr">{formatDateTime(entry.createdAt)}</bdi>
                  </span>
                </div>
                <div className="font-mono text-[11px] font-semibold text-on-surface break-all">
                  <bdi dir="ltr">{entry.action}</bdi> ·{' '}
                  <span className="text-secondary">
                    <bdi dir="ltr">
                      {entry.targetKind}: {entry.targetId}
                    </bdi>
                  </span>
                </div>
                <div className="text-[11px] text-on-surface-muted break-words">
                  {formatAuditMetadata(
                    entry.metadata,
                    t.management.settings.auditMetadataEmpty
                  )}
                </div>
              </div>
            )}
          />
        )}
      </div>
    </div>
  );
}
