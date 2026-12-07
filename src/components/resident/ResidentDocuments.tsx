import { useMemo, useState } from 'react';
import { ArrowRight, FileText, Search } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import { formatApartmentCode } from '../../utils/formatters';

const DOC_CATEGORIES = ['Правила', 'Протоколы', 'Решения', 'Финансы', 'Официальные', 'Бланки'] as const;

export function ResidentDocuments() {
  const {
    authUser,
    documents,
    apartments,
    activeApartmentId,
    setSelectedDocumentId,
    setResidentRoute,
  } = useAbr1();

  const { t, format, formatDate, tDomain, localizeDoc } = useTranslation();

  const activeAptRel =
    authUser?.apartments.find((a) => a.apartmentId === activeApartmentId) ??
    authUser?.apartments[0] ??
    null;
  const demoApt = !authUser
    ? (apartments.find((a) => a.id === activeApartmentId) ?? apartments[0])
    : null;
  const displayBlock = authUser ? (activeAptRel?.block ?? null) : (demoApt?.block ?? 'A');
  const displayAptCode =
    formatApartmentCode(
      activeAptRel?.apartmentId ?? (authUser ? activeApartmentId : demoApt?.id),
      displayBlock,
      activeAptRel?.unitNumber ?? null
    ) || '—';
  const [category, setCategory] = useState('Все');
  const [query, setQuery] = useState('');

  const authorizedDocs = useMemo(() => {
    return documents
      .filter(
        (d) =>
          d.visibility === 'Все жильцы' ||
          d.visibility === 'Собственники' ||
          (displayBlock ? d.visibility === `Блок ${displayBlock}` : false)
      )
      .filter((d) => (category === 'Все' ? true : d.category === category))
      .filter((d) => {
        if (!query.trim()) return true;
        const q = query.toLowerCase();
        const loc = localizeDoc(d);
        return (
          loc.title.toLowerCase().includes(q) ||
          loc.summary.toLowerCase().includes(q) ||
          d.title.toLowerCase().includes(q) ||
          d.summary.toLowerCase().includes(q)
        );
      });
      }, [documents, displayBlock, category, query, localizeDoc]);

  const categories = ['Все', ...DOC_CATEGORIES] as const;

  return (
    <div className="space-y-5 min-w-0">
      <div className="min-w-0">
        <h1 className="abr1-page-title font-bold text-primary break-words">{t.documents.title}</h1>
        <p className="text-xs text-on-surface-muted mt-0.5">
          {format(t.documents.subtitle, { apt: displayAptCode })}
        </p>
      </div>

      <div className="bg-surface-card border border-outline rounded-2xl p-4 space-y-3 min-w-0">
        <div className="relative min-w-0">
          <Search className="w-4 h-4 text-on-surface-muted absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.documents.searchPlaceholder}
            className="w-full min-w-0 min-h-[44px] ps-9 pe-3 py-2 rounded-xl border border-outline bg-surface text-xs text-primary focus:outline-none focus:border-accent focus:bg-surface-card"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`abr1-touch-chip px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                category === cat
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface border border-outline text-on-surface-muted hover:text-primary'
              }`}
            >
              {cat === 'Все' ? t.common.all : tDomain('documentCategory', cat)}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 min-w-0">
        {authorizedDocs.length === 0 ? (
          <div className="md:col-span-2 bg-surface-card border border-outline rounded-2xl p-8 text-center text-sm text-on-surface-muted">
            {t.documents.empty}
          </div>
        ) : (
          authorizedDocs.map((doc) => {
            const loc = localizeDoc(doc);
            return (
              <button
                key={doc.id}
                type="button"
                onClick={() => {
                  setSelectedDocumentId(doc.id);
                  setResidentRoute('document-details');
                }}
                className="bg-surface-card border border-outline hover:border-secondary rounded-2xl p-4 sm:p-5 text-start transition-colors flex flex-col justify-between gap-4 cursor-pointer min-w-0"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-muted tabular-nums min-w-0">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-secondary min-w-0 break-words">
                      <FileText className="w-3.5 h-3.5 text-accent shrink-0" />
                      <span>{loc.category} · {loc.visibility}</span>
                    </span>
                    <span className="shrink-0">{formatDate(doc.date)}</span>
                  </div>
                  <h2 className="text-sm sm:text-base font-bold text-primary mt-2 break-words">{loc.title}</h2>
                  <p className="text-xs text-on-surface-muted mt-1.5 line-clamp-2 leading-relaxed break-words">
                    {loc.summary}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-3 border-t border-outline min-w-0">
                  <span className="font-mono text-on-surface-muted">
                    <bdi dir="ltr">
                      {doc.format} · {doc.size}
                    </bdi>
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-secondary shrink-0">
                    {t.documents.openLabel}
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
