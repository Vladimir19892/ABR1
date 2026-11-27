import { useMemo, useState } from 'react';
import { ArrowRight, PlusCircle, Search, Wrench } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import { PriorityLabel, RequestStatusLabel } from '../common/StatusLabel';

const REQUEST_CATEGORIES = ['Сантехника', 'Электрика', 'Лифты', 'Бассейн', 'Общие зоны'] as const;

export function MyRequests() {
  const { requests, activeApartmentId, setSelectedRequestId, setResidentRoute } = useAbr1();
  const { t, format, formatDateTime, formatMonthYear, tDomain, localizeReq } = useTranslation();

  const [tab, setTab] = useState<'active' | 'completed' | 'all'>('active');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('Все');
  const [periodFilter, setPeriodFilter] = useState('all');

  const availablePeriods = useMemo(() => {
    const keys = new Set<string>();
    for (const r of requests) {
      if (r.apartmentId === activeApartmentId && /^\d{4}-\d{2}$/.test(r.periodKey)) {
        keys.add(r.periodKey);
      }
    }
    return Array.from(keys).sort((a, b) => b.localeCompare(a));
  }, [requests, activeApartmentId]);

  const aptRequests = useMemo(() => {
    return requests
      .filter((r) => r.apartmentId === activeApartmentId)
      .filter((r) => {
        if (tab === 'active') {
          return r.status !== 'Выполнена' && r.status !== 'Закрыта' && r.status !== 'Отменена';
        }
        if (tab === 'completed') {
          return r.status === 'Выполнена' || r.status === 'Закрыта' || r.status === 'Отменена';
        }
        return true;
      })
      .filter((r) => (categoryFilter === 'Все' ? true : r.category === categoryFilter))
      .filter((r) => (periodFilter === 'all' ? true : r.periodKey === periodFilter))
      .filter((r) => {
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase();
        const loc = localizeReq(r);
        return (
          loc.title.toLowerCase().includes(q) ||
          loc.description.toLowerCase().includes(q) ||
          r.title.toLowerCase().includes(q) ||
          r.id.toLowerCase().includes(q) ||
          r.description.toLowerCase().includes(q)
        );
      });
  }, [requests, activeApartmentId, tab, categoryFilter, periodFilter, searchQuery, localizeReq]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-primary">
            {format(t.requests.title, { apt: activeApartmentId })}
          </h1>
          <p className="text-xs text-on-surface-muted mt-0.5">{t.requests.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => setResidentRoute('create-request')}
          className="px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <PlusCircle className="w-4 h-4" />
          {t.requests.createBtn}
        </button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: 'active', label: t.requests.tabActive },
            { id: 'completed', label: t.requests.tabCompleted },
            { id: 'all', label: t.requests.tabAll },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
              tab === item.id
                ? 'bg-primary text-on-primary'
                : 'bg-surface-card border border-outline text-on-surface-muted hover:text-primary'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Search & Filters */}
      <div className="bg-surface-card border border-outline rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-12 gap-3">
        <div className="sm:col-span-6 relative">
          <Search className="w-4 h-4 text-on-surface-muted absolute start-3 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t.requests.searchPlaceholder}
            className="w-full ps-9 pe-3 py-2 rounded-xl border border-outline bg-surface text-xs text-primary focus:outline-none focus:border-accent focus:bg-surface-card"
          />
        </div>
        <div className="sm:col-span-3">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label={t.common.category}
            className="w-full px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary focus:outline-none focus:border-accent"
          >
            <option value="Все">{t.common.allCategories}</option>
            {REQUEST_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {tDomain('requestCategory', cat)}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-3">
          <select
            value={periodFilter}
            onChange={(e) => setPeriodFilter(e.target.value)}
            aria-label={t.common.period}
            className="w-full px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary focus:outline-none focus:border-accent"
          >
            <option value="all">{t.requests.allDates}</option>
            {availablePeriods.map((key) => (
              <option key={key} value={key}>
                {formatMonthYear(key)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Cards */}
      <div className="space-y-3">
        {aptRequests.length === 0 ? (
          <div className="bg-surface-card border border-outline rounded-2xl p-8 text-center">
            <Wrench className="w-8 h-8 text-on-surface-muted mx-auto mb-2" />
            <div className="text-sm font-semibold text-primary">{t.requests.emptyTitle}</div>
            <p className="text-xs text-on-surface-muted mt-1">{t.requests.emptySub}</p>
          </div>
        ) : (
          aptRequests.map((req) => {
            const loc = localizeReq(req);
            return (
              <button
                key={req.id}
                type="button"
                onClick={() => {
                  setSelectedRequestId(req.id);
                  setResidentRoute('request-details');
                }}
                className="w-full bg-surface-card border border-outline hover:border-secondary rounded-2xl p-4 sm:p-5 text-start transition-colors cursor-pointer"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 text-xs text-on-surface-muted tabular-nums">
                    <span className="font-mono font-bold text-primary">
                      <bdi dir="ltr">{req.id}</bdi>
                    </span>
                    <span>·</span>
                    <span>{loc.category}</span>
                    <span>·</span>
                    <span>{formatDateTime(req.createdAt)}</span>
                  </div>
                  <RequestStatusLabel status={req.status} />
                </div>

                <h2 className="text-base font-bold text-primary mt-2">{loc.title}</h2>
                <p className="text-xs text-on-surface-muted mt-1 line-clamp-2 leading-relaxed">
                  {loc.description}
                </p>

                <div className="mt-3 pt-3 border-t border-outline flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3">
                    <span className="text-on-surface-muted">
                      {t.requests.assigneePrefix}{' '}
                      <span className="font-semibold text-primary">{loc.assignee}</span>
                    </span>
                    <span>·</span>
                    <PriorityLabel priority={req.priority} />
                  </div>
                  <span className="inline-flex items-center gap-1 font-semibold text-secondary">
                    {t.requests.openLabel}
                    <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
                  </span>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
