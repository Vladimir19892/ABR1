import React, { useMemo, useState } from 'react';
import { Plus, Search, ShieldOff, ShieldCheck } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import { Modal } from '../common/Modal';

export function ResidentsManagement() {
  const { people, apartments, addPerson, togglePersonAccess, setSelectedAdminApartmentId, setManagementRoute } = useAbr1();
  const { t, format, formatNumber, tDomain } = useTranslation();

  const [roleFilter, setRoleFilter] = useState<'all' | 'owner' | 'tenant'>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(people[0]?.id ?? 'P-1');
  const [addOpen, setAddOpen] = useState(false);

  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<'owner' | 'tenant'>('tenant');
  const [apartmentId, setApartmentId] = useState('A-8');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');

  const filtered = useMemo(() => {
    return people
      .filter((p) => (roleFilter === 'all' ? true : p.role === roleFilter))
      .filter((p) => {
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
          p.fullName.toLowerCase().includes(q) ||
          p.apartments.some((a) => a.toLowerCase().includes(q)) ||
          p.email.toLowerCase().includes(q)
        );
      });
  }, [people, roleFilter, search]);

  const activePerson = people.find((p) => p.id === selectedId) ?? filtered[0] ?? people[0];

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) return;
    addPerson({
      fullName: fullName.trim(),
      role,
      apartmentId,
      phone: phone.trim() || undefined,
      email: email.trim() || undefined,
    });
    setFullName('');
    setPhone('');
    setEmail('');
    setAddOpen(false);
  };

  const getRoleText = (p: (typeof people)[number]) =>
    p.apartments.length > 1 && p.role === 'owner'
      ? format(t.domain.personRoleMultiOwner, { count: formatNumber(p.apartments.length) })
      : tDomain('personRole', p.role);

  return (
    <div className="space-y-5 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-primary break-words">{t.management.residents.title}</h1>
          <p className="text-xs text-on-surface-muted mt-0.5">{t.management.residents.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="self-start px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          {t.management.residents.addBtn}
        </button>
      </div>

      {/* Filters */}
      <div className="bg-surface-card border border-outline rounded-2xl p-4 flex flex-wrap items-center gap-3 min-w-0">
        <div className="relative w-full sm:flex-1 min-w-0 sm:min-w-[200px]">
          <Search className="w-4 h-4 text-on-surface-muted absolute start-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.management.residents.searchPlaceholder}
            className="w-full min-w-0 ps-9 pe-3 py-2 rounded-xl border border-outline bg-surface text-xs text-primary"
          />
        </div>
        <div className="flex flex-wrap gap-1.5 w-full sm:w-auto">
          {(
            [
              { id: 'all', label: t.management.residents.tabAll },
              { id: 'owner', label: t.management.residents.tabOwners },
              { id: 'tenant', label: t.management.residents.tabTenants },
            ] as const
          ).map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setRoleFilter(r.id)}
              className={`px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                roleFilter === r.id
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface border border-outline text-on-surface-muted'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-w-0">
        {/* Directory List */}
        <div className="lg:col-span-7 min-w-0 bg-surface-card border border-outline rounded-2xl divide-y divide-outline overflow-hidden">
          {filtered.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setSelectedId(p.id)}
              className={`w-full p-4 flex flex-wrap items-center justify-between gap-2 sm:gap-3 text-start transition-colors cursor-pointer min-w-0 ${
                activePerson?.id === p.id ? 'bg-accent-surface/50' : 'hover:bg-surface/60'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-primary break-words">{p.fullName}</div>
                <div className="text-xs text-on-surface-muted mt-0.5 tabular-nums break-words">
                  {getRoleText(p)} · {t.common.aptShort}{' '}
                  <bdi dir="ltr">{p.apartments.join(', ')}</bdi> · <bdi dir="ltr">{p.phone}</bdi>
                </div>
              </div>
              <span
                className={`text-xs font-semibold shrink-0 ${
                  p.portalActive ? 'text-success' : p.status === 'Приостановлен' ? 'text-danger' : 'text-warning-text'
                }`}
              >
                {tDomain('personStatus', p.status)}
              </span>
            </button>
          ))}
        </div>

        {/* Detail Inspector */}
        {activePerson && (
          <div className="lg:col-span-5 min-w-0 bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 space-y-4 h-fit">
            <div className="min-w-0">
              <div className="text-xs text-on-surface-muted">{getRoleText(activePerson)}</div>
              <h2 className="text-lg font-bold text-primary mt-0.5 break-words">{activePerson.fullName}</h2>
            </div>

            <dl className="space-y-2.5 text-xs pt-3 border-t border-outline min-w-0">
              <div className="flex flex-wrap justify-between gap-2 min-w-0">
                <dt className="text-on-surface-muted">{t.management.residents.apartmentsLabel}</dt>
                <dd className="font-bold text-primary tabular-nums min-w-0 break-words text-end">
                  <bdi dir="ltr">
                    {activePerson.apartments.map((aptId, i) => (
                      <button
                        key={aptId}
                        type="button"
                        onClick={() => {
                          setSelectedAdminApartmentId(aptId);
                          setManagementRoute('apartment-details');
                        }}
                        className="text-secondary hover:underline cursor-pointer"
                      >
                        {i > 0 ? ', ' : ''}
                        {aptId}
                      </button>
                    ))}
                  </bdi>
                </dd>
              </div>
              <div className="flex flex-wrap justify-between gap-2 min-w-0">
                <dt className="text-on-surface-muted">{t.management.residents.emailLabel}</dt>
                <dd className="font-semibold text-primary min-w-0 break-all text-end">
                  <bdi dir="ltr">{activePerson.email}</bdi>
                </dd>
              </div>
              <div className="flex flex-wrap justify-between gap-2 min-w-0">
                <dt className="text-on-surface-muted">{t.management.residents.phoneLabel}</dt>
                <dd className="font-semibold text-primary tabular-nums min-w-0 break-all text-end">
                  <bdi dir="ltr">{activePerson.phone}</bdi>
                </dd>
              </div>
              <div className="flex flex-wrap justify-between gap-2 min-w-0">
                <dt className="text-on-surface-muted">{t.management.residents.portalAccessLabel}</dt>
                <dd className="font-semibold text-primary">
                  {tDomain('personStatus', activePerson.status)}
                </dd>
              </div>
            </dl>

            <div className="pt-3 border-t border-outline">
              <button
                type="button"
                onClick={() => togglePersonAccess(activePerson.id)}
                className={`w-full py-2.5 px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer ${
                  activePerson.portalActive
                    ? 'bg-danger-surface text-danger hover:bg-danger hover:text-white'
                    : 'bg-success-surface text-success hover:bg-success hover:text-white'
                }`}
              >
                {activePerson.portalActive ? (
                  <>
                    <ShieldOff className="w-4 h-4" />
                    {t.management.residents.suspendAccessBtn}
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4" />
                    {t.management.residents.activateAccessBtn}
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Add Person Modal */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={t.management.residents.addModalTitle}
      >
        <form onSubmit={handleAdd} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.residents.fullNameLabel}
            </label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder={t.management.residents.fullNamePlaceholder}
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.residents.roleLabel}
              </label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as 'owner' | 'tenant')}
                className="w-full min-w-0 max-w-full px-3 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              >
                <option value="owner">{t.common.owner}</option>
                <option value="tenant">{t.common.tenant}</option>
              </select>
            </div>
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.residents.apartmentLabel}
              </label>
              <select
                value={apartmentId}
                onChange={(e) => setApartmentId(e.target.value)}
                className="w-full min-w-0 max-w-full px-3 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              >
                {apartments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {format(t.management.residents.aptOption, { id: a.id, owner: a.ownerName })}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.residents.phoneLabel}
            </label>
            <input
              type="text"
              dir="ltr"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder={t.management.residents.phonePlaceholder}
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary text-start"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.residents.emailLabel}
            </label>
            <input
              type="email"
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t.management.residents.emailPlaceholder}
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary text-start"
            />
          </div>
          <button
            type="submit"
            className="w-full py-2.5 rounded-xl bg-primary text-on-primary text-xs font-semibold cursor-pointer"
          >
            {t.management.residents.createInviteBtn}
          </button>
        </form>
      </Modal>
    </div>
  );
}
