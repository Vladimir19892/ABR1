import { useMemo, useState } from 'react';
import {
  ArrowRight,
  CreditCard,
  FileText,
  Megaphone,
  Search,
  SlidersHorizontal,
  Wrench,
  X,
} from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';

export function SearchExplore() {
  const {
    transactions,
    serviceDeskRequests,
    announcements,
    documents,
    activeApartmentId,
    canViewActiveApartmentFinances,
    setResidentRoute,
    setSelectedTransactionId,
    setSelectedRequestId,
    setSelectedAnnouncementId,
    setSelectedDocumentId,
  } = useAbr1();

  const {
    t,
    format,
    formatMoney,
    formatDate,
    formatMonthYear,
    formatNumber,
    plural,
    localizeTx,
    localizeAnn,
    localizeDoc,
  } = useTranslation();

  const [query, setQuery] = useState('');
  const [customTerms, setCustomTerms] = useState<string[]>([]);
  const [categoryTab, setCategoryTab] = useState<'all' | 'payments' | 'requests' | 'news' | 'docs'>('all');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [periodFilter, setPeriodFilter] = useState('all');

  const availablePeriods = useMemo(() => {
    const keys = new Set<string>();
    if (canViewActiveApartmentFinances) {
      for (const item of transactions) {
        if (item.apartmentId === activeApartmentId && /^\d{4}-\d{2}$/.test(item.periodKey)) {
          keys.add(item.periodKey);
        }
      }
    }
    for (const r of serviceDeskRequests) {
      const ym = r.createdAt.slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(ym)) keys.add(ym);
    }
    return Array.from(keys).sort((a, b) => b.localeCompare(a));
  }, [transactions, serviceDeskRequests, activeApartmentId, canViewActiveApartmentFinances]);

  const recentSearches = useMemo(
    () => Array.from(new Set([...customTerms, ...t.search.recentTerms])).slice(0, 4),
    [customTerms, t.search.recentTerms]
  );

  const aptTxs = useMemo(
    () =>
      canViewActiveApartmentFinances
        ? transactions
            .filter((item) => item.apartmentId === activeApartmentId)
            .filter((item) => (periodFilter === 'all' ? true : item.periodKey === periodFilter))
        : [],
    [transactions, activeApartmentId, periodFilter, canViewActiveApartmentFinances]
  );

  const aptReqs = useMemo(
    () =>
      serviceDeskRequests.filter((r) =>
        periodFilter === 'all' ? true : r.createdAt.slice(0, 7) === periodFilter
      ),
    [serviceDeskRequests, periodFilter]
  );

  const activeBlockAudience = activeApartmentId.startsWith('B-') ? 'Блок B' : 'Блок A';

  const visibleAnns = useMemo(
    () =>
      announcements.filter(
        (a) =>
          a.status === 'Опубликовано' &&
          (a.audience === 'Все жильцы' || a.audience === activeBlockAudience)
      ),
    [announcements, activeBlockAudience]
  );

  const visibleDocs = useMemo(
    () =>
      documents.filter(
        (d) =>
          d.visibility === 'Все жильцы' ||
          d.visibility === 'Собственники' ||
          d.visibility === activeBlockAudience
      ),
    [documents, activeBlockAudience]
  );

  const q = query.trim().toLowerCase();

  const matchedTxs = q
    ? aptTxs.filter((tx) => {
        const loc = localizeTx(tx);
        return (
          loc.title.toLowerCase().includes(q) ||
          loc.periodLabel.toLowerCase().includes(q) ||
          tx.title.toLowerCase().includes(q) ||
          tx.id.toLowerCase().includes(q) ||
          tx.periodLabel.toLowerCase().includes(q)
        );
      })
    : [];
  const matchedReqs = q
    ? aptReqs.filter(
        (r) =>
          r.title.toLowerCase().includes(q) ||
          r.requestCode.toLowerCase().includes(q) ||
          r.description.toLowerCase().includes(q)
      )
    : [];
  const matchedAnns = q
    ? visibleAnns.filter((a) => {
        const loc = localizeAnn(a);
        return (
          loc.title.toLowerCase().includes(q) ||
          loc.summary.toLowerCase().includes(q) ||
          a.title.toLowerCase().includes(q) ||
          a.summary.toLowerCase().includes(q)
        );
      })
    : [];
  const matchedDocs = q
    ? visibleDocs.filter((d) => {
        const loc = localizeDoc(d);
        return (
          loc.title.toLowerCase().includes(q) ||
          loc.summary.toLowerCase().includes(q) ||
          d.title.toLowerCase().includes(q) ||
          d.summary.toLowerCase().includes(q)
        );
      })
    : [];

  const totalResults =
    (categoryTab === 'all' || categoryTab === 'payments' ? matchedTxs.length : 0) +
    (categoryTab === 'all' || categoryTab === 'requests' ? matchedReqs.length : 0) +
    (categoryTab === 'all' || categoryTab === 'news' ? matchedAnns.length : 0) +
    (categoryTab === 'all' || categoryTab === 'docs' ? matchedDocs.length : 0);

  const applyRecent = (term: string) => {
    setQuery(term);
    if (!customTerms.includes(term)) {
      setCustomTerms((prev) => [term, ...prev.slice(0, 3)]);
    }
  };

  const yearFormatted = formatNumber(2026, { useGrouping: false });

  return (
    <div className="space-y-5 min-w-0">
      <div className="min-w-0">
        <h1 className="text-xl font-bold text-primary">
          {format(t.search.title, { apt: activeApartmentId })}
        </h1>
        <p className="text-xs text-on-surface-muted mt-0.5">{t.search.subtitle}</p>
      </div>

      {/* Search Bar */}
      <div className="bg-surface-card border border-outline rounded-2xl p-4 space-y-3 min-w-0">
        <div className="flex flex-col min-[380px]:flex-row gap-2 min-w-0">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-on-surface-muted absolute start-3.5 top-3" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.search.placeholder}
              className="w-full min-w-0 ps-10 pe-9 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary focus:outline-none focus:border-accent focus:bg-surface-card"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute end-3 top-2.5 text-on-surface-muted hover:text-primary cursor-pointer"
                aria-label={t.common.clearSearch}
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            className={`px-3.5 py-2.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 ${
              filtersOpen
                ? 'border-accent bg-accent-surface text-primary'
                : 'border-outline bg-surface text-on-surface-muted hover:text-primary'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            {t.search.filtersBtn}
          </button>
        </div>

        {filtersOpen && (
          <div className="pt-3 border-t border-outline flex flex-wrap items-center gap-3">
            <label className="text-xs font-semibold text-on-surface-muted">
              {t.search.periodLabel}
            </label>
            <select
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-outline bg-surface text-xs font-semibold text-primary"
            >
              <option value="all">{format(t.common.allPeriodsYear, { year: yearFormatted })}</option>
              {availablePeriods.map((key) => (
                <option key={key} value={key}>
                  {formatMonthYear(key)}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all', label: t.search.tabAll },
              ...(canViewActiveApartmentFinances
                ? [{ id: 'payments' as const, label: t.search.tabPayments }]
                : []),
              { id: 'requests', label: t.search.tabRequests },
              { id: 'news', label: t.search.tabNews },
              { id: 'docs', label: t.search.tabDocs },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setCategoryTab(item.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                categoryTab === item.id
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface border border-outline text-on-surface-muted hover:text-primary'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {!q && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-[11px] font-medium text-on-surface-muted">
              {t.search.recentLabel}
            </span>
            {recentSearches.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => applyRecent(term)}
                className="px-2.5 py-1 rounded-md bg-surface border border-outline text-xs text-primary hover:bg-accent-surface cursor-pointer"
              >
                {term}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Live Search Results or Explore Sections */}
      {q ? (
        <div className="space-y-3">
          <div className="text-xs font-semibold text-on-surface-muted tabular-nums">
            {format(t.search.resultsCount, { count: formatNumber(totalResults) })}
          </div>

          {totalResults === 0 ? (
            <div className="bg-surface-card border border-outline rounded-2xl p-8 text-center">
              <Search className="w-8 h-8 text-on-surface-muted mx-auto mb-2" />
              <div className="text-sm font-bold text-primary">
                {format(t.search.emptyTitle, { query })}
              </div>
              <p className="text-xs text-on-surface-muted mt-1">{t.search.emptySub}</p>
            </div>
          ) : (
            <div className="bg-surface-card border border-outline rounded-2xl divide-y divide-outline">
              {(categoryTab === 'all' || categoryTab === 'payments') &&
                matchedTxs.map((tx) => {
                  const txLoc = localizeTx(tx);
                  return (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={() => {
                        setSelectedTransactionId(tx.id);
                        setResidentRoute('transaction-details');
                      }}
                      className="w-full p-4 flex items-center justify-between gap-3 text-start hover:bg-surface/60 cursor-pointer min-w-0"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-secondary">
                          {t.search.typePayment} · {formatDate(tx.date)}
                        </div>
                        <div className="text-sm font-bold text-primary mt-0.5 break-words">{txLoc.title}</div>
                      </div>
                      <span className="text-sm font-bold text-primary tabular-nums shrink-0">
                        <bdi dir="ltr">{formatMoney(tx.amount)}</bdi>
                      </span>
                    </button>
                  );
                })}

              {(categoryTab === 'all' || categoryTab === 'requests') &&
                matchedReqs.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setSelectedRequestId(r.id);
                      setResidentRoute('request-details');
                    }}
                    className="w-full p-4 flex items-center justify-between gap-3 text-start hover:bg-surface/60 cursor-pointer min-w-0"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-secondary tabular-nums">
                        {t.search.typeRequest} <bdi dir="ltr">{r.requestCode}</bdi> ·{' '}
                        {t.serviceDesk.statuses[r.status]}
                      </div>
                      <div className="text-sm font-bold text-primary mt-0.5 break-words">{r.title}</div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-on-surface-muted rtl:rotate-180 shrink-0" />
                  </button>
                ))}

              {(categoryTab === 'all' || categoryTab === 'news') &&
                matchedAnns.map((a) => {
                  const aLoc = localizeAnn(a);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => {
                        setSelectedAnnouncementId(a.id);
                        setResidentRoute('announcement-details');
                      }}
                      className="w-full p-4 flex items-center justify-between gap-3 text-start hover:bg-surface/60 cursor-pointer min-w-0"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-secondary">
                          {t.search.typeAnnouncement} · {formatDate(a.date)}
                        </div>
                        <div className="text-sm font-bold text-primary mt-0.5 break-words">{aLoc.title}</div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-on-surface-muted rtl:rotate-180 shrink-0" />
                    </button>
                  );
                })}

              {(categoryTab === 'all' || categoryTab === 'docs') &&
                matchedDocs.map((d) => {
                  const dLoc = localizeDoc(d);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => {
                        setSelectedDocumentId(d.id);
                        setResidentRoute('document-details');
                      }}
                      className="w-full p-4 flex items-center justify-between gap-3 text-start hover:bg-surface/60 cursor-pointer min-w-0"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-secondary">
                          {t.search.typeDocument} · <bdi dir="ltr">{d.format} ({d.size})</bdi>
                        </div>
                        <div className="text-sm font-bold text-primary mt-0.5 break-words">{dLoc.title}</div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-on-surface-muted rtl:rotate-180 shrink-0" />
                    </button>
                  );
                })}
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <button
            type="button"
            onClick={() => setResidentRoute('payments')}
            className="bg-surface-card border border-outline hover:border-secondary rounded-2xl p-4 text-start transition-colors cursor-pointer"
          >
            <CreditCard className="w-5 h-5 text-secondary mb-2" />
            <div className="text-sm font-bold text-primary">{t.home.myPayments}</div>
            <div className="text-xs text-on-surface-muted mt-0.5 tabular-nums">
              {plural(aptTxs.length, t.plurals.operations)}
            </div>
          </button>
          <button
            type="button"
            onClick={() => setResidentRoute('requests')}
            className="bg-surface-card border border-outline hover:border-secondary rounded-2xl p-4 text-start transition-colors cursor-pointer"
          >
            <Wrench className="w-5 h-5 text-accent mb-2" />
            <div className="text-sm font-bold text-primary">{t.requests.tabAll}</div>
            <div className="text-xs text-on-surface-muted mt-0.5 tabular-nums">
              {plural(aptReqs.length, t.plurals.inquiries)}
            </div>
          </button>
          <button
            type="button"
            onClick={() => setResidentRoute('announcements')}
            className="bg-surface-card border border-outline hover:border-secondary rounded-2xl p-4 text-start transition-colors cursor-pointer"
          >
            <Megaphone className="w-5 h-5 text-secondary mb-2" />
            <div className="text-sm font-bold text-primary">{t.home.announcements}</div>
            <div className="text-xs text-on-surface-muted mt-0.5 tabular-nums">
              {plural(visibleAnns.length, t.plurals.publications)}
            </div>
          </button>
          <button
            type="button"
            onClick={() => setResidentRoute('documents')}
            className="bg-surface-card border border-outline hover:border-secondary rounded-2xl p-4 text-start transition-colors cursor-pointer"
          >
            <FileText className="w-5 h-5 text-accent mb-2" />
            <div className="text-sm font-bold text-primary">{t.home.documents}</div>
            <div className="text-xs text-on-surface-muted mt-0.5 tabular-nums">
              {plural(visibleDocs.length, t.plurals.files)}
            </div>
          </button>
        </div>
      )}
    </div>
  );
}
