import { useMemo, useState } from 'react';
import { AlertCircle, ArrowRight, FileText, Loader2, Search } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import type { LiveDocumentCategory } from '../../types/abr1';
import { formatApartmentCode, formatFileBytes } from '../../utils/formatters';

const DEMO_DOC_CATEGORIES = ['Правила', 'Протоколы', 'Решения', 'Финансы', 'Официальные', 'Бланки'] as const;
const LIVE_DOC_CATEGORIES: LiveDocumentCategory[] = ['rules', 'protocols', 'tariffs', 'contracts', 'forms'];

export function ResidentDocuments() {
  const {
    authUser,
    documents,
    liveDocuments,
    documentsLoading,
    documentsError,
    refreshDocuments,
    apartments,
    activeApartmentId,
    setSelectedDocumentId,
    setResidentRoute,
  } = useAbr1();

  const { t, format, formatDate, formatNumber, tDomain, localizeDoc } = useTranslation();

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

  const [demoCategory, setDemoCategory] = useState('Все');
  const [liveCategory, setLiveCategory] = useState<'all' | LiveDocumentCategory>('all');
  const [query, setQuery] = useState('');

  const authorizedLiveDocs = useMemo(() => {
    if (!authUser) return [];
    const q = query.trim().toLowerCase();
    return liveDocuments
      .filter((d) => (liveCategory === 'all' ? true : d.category === liveCategory))
      .filter((d) => {
        if (!q) return true;
        return (
          d.title.toLowerCase().includes(q) ||
          d.summary.toLowerCase().includes(q) ||
          (d.originalFilename ?? '').toLowerCase().includes(q)
        );
      });
  }, [authUser, liveDocuments, liveCategory, query]);

  const authorizedDemoDocs = useMemo(() => {
    if (authUser) return [];
    return documents
      .filter(
        (d) =>
          d.visibility === 'Все жильцы' ||
          d.visibility === 'Собственники' ||
          (displayBlock ? d.visibility === `Блок ${displayBlock}` : false)
      )
      .filter((d) => (demoCategory === 'Все' ? true : d.category === demoCategory))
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
  }, [authUser, documents, displayBlock, demoCategory, query, localizeDoc]);

  const demoCategories = ['Все', ...DEMO_DOC_CATEGORIES] as const;

  return (
    <div className="space-y-5 min-w-0" data-testid="resident-documents-root">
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
            data-testid="res-docs-search"
            className="w-full min-w-0 min-h-[44px] ps-9 pe-3 py-2 rounded-xl border border-outline bg-surface text-xs text-primary focus:outline-none focus:border-accent focus:bg-surface-card"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {authUser ? (
            <>
              <button
                type="button"
                onClick={() => setLiveCategory('all')}
                className={`abr1-touch-chip px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  liveCategory === 'all'
                    ? 'bg-primary text-on-primary'
                    : 'bg-surface border border-outline text-on-surface-muted hover:text-primary'
                }`}
              >
                {t.common.all}
              </button>
              {LIVE_DOC_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setLiveCategory(cat)}
                  className={`abr1-touch-chip px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    liveCategory === cat
                      ? 'bg-primary text-on-primary'
                      : 'bg-surface border border-outline text-on-surface-muted hover:text-primary'
                  }`}
                >
                  {t.documents.categories[cat]}
                </button>
              ))}
            </>
          ) : (
            demoCategories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setDemoCategory(cat)}
                className={`abr1-touch-chip px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  demoCategory === cat
                    ? 'bg-primary text-on-primary'
                    : 'bg-surface border border-outline text-on-surface-muted hover:text-primary'
                }`}
              >
                {cat === 'Все' ? t.common.all : tDomain('documentCategory', cat)}
              </button>
            ))
          )}
        </div>
      </div>

      {authUser ? (
        documentsLoading && liveDocuments.length === 0 ? (
          <div className="bg-surface-card border border-outline rounded-2xl p-8 flex items-center justify-center gap-2 text-xs text-on-surface-muted">
            <Loader2 className="w-4 h-4 animate-spin text-secondary shrink-0" />
            <span>{t.documents.loading}</span>
          </div>
        ) : documentsError ? (
          <div
            className="bg-danger-surface/60 border border-danger/30 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-danger"
            role="alert"
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words">{documentsError}</span>
            </div>
            <button
              type="button"
              onClick={() => void refreshDocuments()}
              className="self-start sm:self-center px-3.5 py-2 rounded-xl bg-surface-card border border-danger/30 font-semibold text-danger cursor-pointer abr1-touch-chip shrink-0"
            >
              {t.documents.retryBtn}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 min-w-0">
            {authorizedLiveDocs.length === 0 ? (
              <div className="md:col-span-2 bg-surface-card border border-outline rounded-2xl p-8 text-center text-sm text-on-surface-muted">
                {t.documents.empty}
              </div>
            ) : (
              authorizedLiveDocs.map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  data-testid={`res-doc-card-${doc.id}`}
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
                        <span>
                          {t.documents.categories[doc.category]} ·{' '}
                          {t.documents.visibilities[doc.visibility]}
                        </span>
                      </span>
                      <span className="shrink-0">{formatDate(doc.publishedAt || doc.createdAt)}</span>
                    </div>
                    <h2 className="text-sm sm:text-base font-bold text-primary mt-2 break-words">
                      {doc.title}
                    </h2>
                    {doc.summary && (
                      <p className="text-xs text-on-surface-muted mt-1.5 line-clamp-2 leading-relaxed break-words">
                        {doc.summary}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-3 border-t border-outline min-w-0">
                    <span className="font-mono text-on-surface-muted">
                      <bdi dir="ltr">
                        {doc.fileFormat} · {formatFileBytes(doc.fileSizeBytes, formatNumber)}
                      </bdi>
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-secondary shrink-0">
                      {t.documents.openLabel}
                      <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
                    </span>
                  </div>
                </button>
              ))
            )}
          </div>
        )
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 min-w-0">
          {authorizedDemoDocs.length === 0 ? (
            <div className="md:col-span-2 bg-surface-card border border-outline rounded-2xl p-8 text-center text-sm text-on-surface-muted">
              {t.documents.empty}
            </div>
          ) : (
            authorizedDemoDocs.map((doc) => {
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
      )}
    </div>
  );
}
