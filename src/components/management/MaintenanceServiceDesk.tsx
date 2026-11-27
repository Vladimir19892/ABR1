import { useMemo, useState } from 'react';
import { Columns3, Search, Table2 } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import { RequestStatus } from '../../types/abr1';
import { PriorityLabel, RequestStatusLabel } from '../common/StatusLabel';

const KANBAN_COLUMNS: RequestStatus[] = [
  'Новая',
  'Принята',
  'В работе',
  'Ожидает материалов',
  'Выполнена',
  'Закрыта',
];

export function MaintenanceServiceDesk() {
  const { requests, setSelectedRequestId, setManagementRoute } = useAbr1();
  const { t, format, tDomain, localizeReq } = useTranslation();

  const [view, setView] = useState<'kanban' | 'table'>('kanban');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('Все');

  const filtered = useMemo(() => {
    return requests
      .filter((r) => (category === 'Все' ? true : r.category === category))
      .filter((r) => {
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        const loc = localizeReq(r);
        return (
          r.id.toLowerCase().includes(q) ||
          r.apartmentId.toLowerCase().includes(q) ||
          r.title.toLowerCase().includes(q) ||
          loc.title.toLowerCase().includes(q) ||
          loc.category.toLowerCase().includes(q) ||
          loc.assignee.toLowerCase().includes(q)
        );
      });
  }, [requests, category, search, localizeReq]);

  const openDetail = (id: string) => {
    setSelectedRequestId(id);
    setManagementRoute('maintenance-details');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-primary">{t.management.maintenance.title}</h1>
          <p className="text-xs text-on-surface-muted mt-0.5">
            {t.management.maintenance.subtitle}
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-outline bg-surface-card p-1 self-start">
          <button
            type="button"
            onClick={() => setView('kanban')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              view === 'kanban' ? 'bg-primary text-on-primary' : 'text-on-surface-muted'
            }`}
          >
            <Columns3 className="w-3.5 h-3.5" aria-hidden="true" />
            {t.management.maintenance.kanbanView}
          </button>
          <button
            type="button"
            onClick={() => setView('table')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              view === 'table' ? 'bg-primary text-on-primary' : 'text-on-surface-muted'
            }`}
          >
            <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
            {t.management.maintenance.tableView}
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-surface-card border border-outline rounded-2xl p-4 flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-on-surface-muted absolute start-3 top-2.5" aria-hidden="true" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.management.maintenance.searchPlaceholder}
            className="w-full ps-9 pe-3 py-2 rounded-xl border border-outline bg-surface text-xs text-primary"
          />
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          aria-label={t.management.maintenance.colCategory}
          className="px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary"
        >
          <option value="Все">{t.management.maintenance.allCategories}</option>
          <option value="Сантехника">{tDomain('requestCategory', 'Сантехника')}</option>
          <option value="Электрика">{tDomain('requestCategory', 'Электрика')}</option>
          <option value="Лифты">{tDomain('requestCategory', 'Лифты')}</option>
          <option value="Бассейн">{tDomain('requestCategory', 'Бассейн')}</option>
          <option value="Безопасность">{tDomain('requestCategory', 'Безопасность')}</option>
          <option value="Общие зоны">{tDomain('requestCategory', 'Общие зоны')}</option>
        </select>
      </div>

      {view === 'kanban' ? (
        <div className="overflow-x-auto pb-3">
          <div className="grid grid-cols-6 gap-3 min-w-[1050px]">
            {KANBAN_COLUMNS.map((col) => {
              const items = filtered.filter((r) => r.status === col);
              return (
                <div key={col} className="bg-surface-card border border-outline rounded-2xl p-3 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between pb-2 border-b border-outline">
                    <span className="text-xs font-bold text-primary truncate">
                      {tDomain('requestStatus', col)}
                    </span>
                    <span className="text-[11px] font-bold text-on-surface-muted tabular-nums">
                      {items.length}
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {items.length === 0 ? (
                      <div className="py-6 text-center text-[11px] text-on-surface-muted">
                        {t.management.maintenance.noRequests}
                      </div>
                    ) : (
                      items.map((r) => {
                        const loc = localizeReq(r);
                        return (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => openDetail(r.id)}
                            className="w-full p-3 rounded-xl bg-surface hover:bg-accent-surface/50 border border-outline text-start space-y-1.5 transition-colors cursor-pointer"
                          >
                            <div className="flex items-center justify-between text-[11px] text-on-surface-muted tabular-nums">
                              <span className="font-mono font-bold text-primary">
                                <bdi dir="ltr">{r.id}</bdi>
                              </span>
                              <span className="font-bold text-secondary">
                                {format(t.management.maintenance.aptShort, { apt: r.apartmentId })}
                              </span>
                            </div>
                            <div className="text-xs font-bold text-primary line-clamp-2">{loc.title}</div>
                            <div className="flex items-center justify-between pt-1">
                              <span className="text-[11px] text-on-surface-muted truncate">{loc.category}</span>
                              <PriorityLabel priority={r.priority} />
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="bg-surface-card border border-outline rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-surface text-on-surface-muted border-b border-outline">
                  <th className="py-3 px-4 text-start font-semibold">{t.management.maintenance.colId}</th>
                  <th className="py-3 px-4 text-start font-semibold">{t.management.maintenance.colApt}</th>
                  <th className="py-3 px-4 text-start font-semibold">{t.management.maintenance.colSubject}</th>
                  <th className="py-3 px-4 text-start font-semibold">{t.management.maintenance.colCategory}</th>
                  <th className="py-3 px-4 text-start font-semibold">{t.management.maintenance.colAssignee}</th>
                  <th className="py-3 px-4 text-start font-semibold">{t.management.maintenance.colStatus}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline">
                {filtered.map((r) => {
                  const loc = localizeReq(r);
                  return (
                    <tr
                      key={r.id}
                      onClick={() => openDetail(r.id)}
                      className="hover:bg-surface/60 cursor-pointer"
                    >
                      <td className="py-3 px-4 font-mono font-bold text-primary tabular-nums">
                        <bdi dir="ltr">{r.id}</bdi>
                      </td>
                      <td className="py-3 px-4 font-bold text-primary tabular-nums">
                        <bdi dir="ltr">{r.apartmentId}</bdi>
                      </td>
                      <td className="py-3 px-4 font-semibold text-primary">{loc.title}</td>
                      <td className="py-3 px-4 text-on-surface-muted">{loc.category}</td>
                      <td className="py-3 px-4 text-on-surface">{loc.assignee}</td>
                      <td className="py-3 px-4">
                        <RequestStatusLabel status={r.status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
