import React, { useEffect, useState } from 'react';
import { RotateCcw, Save, ShieldCheck } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';

export function ManagementSettings() {
  const { settings, updateComplexSettings, auditLog, resetDemoData } = useAbr1();
  const { t, localizeAudit } = useTranslation();

  const [complexName, setComplexName] = useState(settings.complexName);
  const [defaultAidat, setDefaultAidat] = useState(String(settings.defaultAidat));
  const [bankRecipient, setBankRecipient] = useState(settings.bankRecipient);
  const [bankName, setBankName] = useState(settings.bankName);
  const [bankIban, setBankIban] = useState(settings.bankIban);

  useEffect(() => {
    setComplexName(settings.complexName);
    setDefaultAidat(String(settings.defaultAidat));
    setBankRecipient(settings.bankRecipient);
    setBankName(settings.bankName);
    setBankIban(settings.bankIban);
  }, [settings]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    updateComplexSettings({
      complexName: complexName.trim(),
      defaultAidat: Number(defaultAidat) || 2400,
      bankRecipient: bankRecipient.trim(),
      bankName: bankName.trim(),
      bankIban: bankIban.trim(),
    });
  };

  return (
    <div className="space-y-6 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-primary break-words">{t.management.settings.title}</h1>
          <p className="text-xs text-on-surface-muted mt-0.5">
            {t.management.settings.subtitle}
          </p>
        </div>
        <button
          type="button"
          onClick={resetDemoData}
          className="self-start px-3.5 py-2 rounded-xl border border-outline bg-surface-card hover:bg-danger-surface hover:text-danger text-xs font-semibold text-on-surface-muted inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5 rtl:scale-x-[-1]" aria-hidden="true" />
          {t.management.settings.resetDemoBtn}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-w-0">
        <form onSubmit={handleSave} className="lg:col-span-7 min-w-0 bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 space-y-4">
          <h2 className="text-sm font-bold text-primary">{t.management.settings.bankCardTitle}</h2>
          <div className="min-w-0">
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.settings.complexNameLabel}
            </label>
            <input
              type="text"
              value={complexName}
              onChange={(e) => setComplexName(e.target.value)}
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
              className="w-full min-w-0 px-3.5 py-2 rounded-xl border border-outline bg-surface font-mono text-sm text-primary text-start"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            {t.management.settings.saveSettingsBtn}
          </button>
        </form>

        {/* Staff & Roles */}
        <div className="lg:col-span-5 min-w-0 bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 space-y-4 h-fit">
          <h2 className="text-sm font-bold text-primary flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
            <span>{t.management.settings.staffTitle}</span>
          </h2>
          <div className="divide-y divide-outline">
            {t.management.settings.staffMembers.map((s) => (
              <div key={s.name} className="py-3 first:pt-0 last:pb-0">
                <div className="text-xs font-bold text-primary">{s.name}</div>
                <div className="text-xs font-semibold text-secondary mt-0.5">{s.role}</div>
                <div className="text-[11px] text-on-surface-muted mt-0.5">{s.scope}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Immutable Audit Log */}
      <div className="bg-surface-card border border-outline rounded-2xl overflow-hidden min-w-0">
        <div className="px-4 sm:px-5 py-3.5 border-b border-outline">
          <h2 className="text-sm font-bold text-primary">{t.management.settings.auditTitle}</h2>
          <p className="text-[11px] text-on-surface-muted">
            {t.management.settings.auditSub}
          </p>
        </div>
        <div className="overflow-x-auto max-w-full">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-surface text-on-surface-muted border-b border-outline">
                <th className="py-2.5 px-4 text-start font-semibold">{t.management.settings.colTime}</th>
                <th className="py-2.5 px-4 text-start font-semibold">{t.management.settings.colStaff}</th>
                <th className="py-2.5 px-4 text-start font-semibold">{t.management.settings.colAction}</th>
                <th className="py-2.5 px-4 text-start font-semibold">{t.management.settings.colTarget}</th>
                <th className="py-2.5 px-4 text-start font-semibold">{t.management.settings.colChange}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline">
              {auditLog.map((entry) => {
                const loc = localizeAudit(entry);
                return (
                  <tr key={entry.id}>
                    <td className="py-2.5 px-4 tabular-nums text-on-surface-muted">{loc.timestamp}</td>
                    <td className="py-2.5 px-4 font-semibold text-primary">{loc.user}</td>
                    <td className="py-2.5 px-4 text-on-surface">{loc.action}</td>
                    <td className="py-2.5 px-4 font-bold text-secondary tabular-nums">{loc.target}</td>
                    <td className="py-2.5 px-4 text-on-surface-muted">{loc.change}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
