import { ArrowLeft, Download, FileText } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';

export function DocumentDetails() {
  const { documents, selectedDocumentId, setResidentRoute, showToast } = useAbr1();
  const { t, format, formatDate, localizeDoc } = useTranslation();

  const doc = documents.find((d) => d.id === selectedDocumentId) ?? documents[0];
  if (!doc) return null;

  const loc = localizeDoc(doc);

  return (
    <div className="max-w-2xl mx-auto space-y-5 min-w-0">
      <button
        type="button"
        onClick={() => setResidentRoute('documents')}
        className="inline-flex items-center gap-1.5 min-h-[44px] text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
        {t.documents.backToList}
      </button>

      <div className="bg-surface-card border border-outline rounded-2xl p-4 sm:p-6 space-y-5 min-w-0">
        <div className="flex items-start justify-between gap-3 sm:gap-4 pb-4 border-b border-outline min-w-0">
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-secondary break-words">
              {loc.category} · {loc.visibility}
            </div>
            <h1 className="abr1-page-title font-bold text-primary mt-1 break-words">{loc.title}</h1>
            <div className="text-xs text-on-surface-muted mt-1 tabular-nums">
              {format(t.documents.publishedMeta, {
                date: formatDate(doc.date),
                format: doc.format,
                size: doc.size,
              })}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-accent-surface text-accent flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5" />
          </div>
        </div>

        <p className="text-sm text-on-surface leading-relaxed break-words">{loc.summary}</p>

        {/* Preview Content */}
        <div className="p-4 sm:p-5 rounded-xl bg-surface border border-outline space-y-4 min-w-0">
          <div className="text-[11px] font-bold uppercase tracking-wider text-on-surface-muted">
            {t.documents.previewHeading}
          </div>
          {loc.previewParagraphs.map((para, i) => (
            <div key={i} className="min-w-0">
              <h2 className="text-xs font-bold text-primary break-words">{para.heading}</h2>
              <p className="text-xs sm:text-sm text-on-surface-muted mt-1 leading-relaxed break-words">{para.text}</p>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={() =>
            showToast(
              format(t.documents.toastDownloaded, {
                title: loc.title,
                ext: doc.format.toLowerCase(),
              })
            )
          }
          className="abr1-touch-chip min-h-[44px] w-full py-3 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <Download className="w-4 h-4" />
          {format(t.documents.downloadBtn, { format: doc.format, size: doc.size })}
        </button>
      </div>
    </div>
  );
}
