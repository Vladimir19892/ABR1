import { useState } from 'react';
import { AlertCircle, ArrowLeft, Download, FileText, Loader2 } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { downloadDocumentFileBlob } from '../../services/commsApi';
import { useAbr1 } from '../../store/abr1Store';
import { formatFileBytes } from '../../utils/formatters';

export function DocumentDetails() {
  const {
    authUser,
    documents,
    liveDocuments,
    documentsLoading,
    documentsError,
    refreshDocuments,
    selectedDocumentId,
    setResidentRoute,
    showToast,
  } = useAbr1();
  const { t, format, formatDate, formatNumber, localizeDoc } = useTranslation();
  const [downloading, setDownloading] = useState(false);

  if (authUser) {
    const liveDoc = liveDocuments.find((d) => d.id === selectedDocumentId) ?? liveDocuments[0] ?? null;

    if (documentsLoading && !liveDoc) {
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
          <div className="bg-surface-card border border-outline rounded-2xl p-6 flex items-center justify-center gap-2 text-xs text-on-surface-muted">
            <Loader2 className="w-4 h-4 animate-spin text-secondary shrink-0" />
            <span>{t.documents.loading}</span>
          </div>
        </div>
      );
    }

    if (documentsError && !liveDoc) {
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
          <div className="p-5 rounded-2xl bg-danger-surface/60 border border-danger/30 text-danger text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words">{documentsError}</span>
            </div>
            <button
              type="button"
              onClick={() => void refreshDocuments()}
              className="self-start sm:self-center px-3.5 py-2 rounded-xl bg-surface-card border border-danger/30 font-semibold text-danger cursor-pointer abr1-touch-chip"
            >
              {t.documents.retryBtn}
            </button>
          </div>
        </div>
      );
    }

    if (!liveDoc) {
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
          <div className="bg-surface-card border border-outline rounded-2xl p-6 text-center text-xs text-on-surface-muted">
            {t.documents.empty}
          </div>
        </div>
      );
    }

    const sizeDisplay = formatFileBytes(liveDoc.fileSizeBytes, formatNumber);

    const handleDownloadLive = async () => {
      setDownloading(true);
      try {
        const res = await downloadDocumentFileBlob(liveDoc.id, true);
        if (!res.ok) {
          showToast(res.message || t.documents.downloadFailed);
          return;
        }
        const url = URL.createObjectURL(res.blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = res.filename || liveDoc.originalFilename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        showToast(
          format(t.documents.toastDownloaded, {
            title: liveDoc.title,
            ext: liveDoc.fileFormat.toLowerCase(),
          })
        );
      } catch {
        showToast(t.documents.downloadFailed);
      } finally {
        setDownloading(false);
      }
    };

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
                {t.documents.categories[liveDoc.category]} · {t.documents.visibilities[liveDoc.visibility]}
              </div>
              <h1 className="abr1-page-title font-bold text-primary mt-1 break-words">{liveDoc.title}</h1>
              <div className="text-xs text-on-surface-muted mt-1 tabular-nums">
                {format(t.documents.publishedMeta, {
                  date: formatDate(liveDoc.publishedAt || liveDoc.createdAt),
                  format: liveDoc.fileFormat,
                  size: sizeDisplay,
                })}
              </div>
            </div>
            <div className="w-10 h-10 rounded-xl bg-accent-surface text-accent flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
          </div>

          {liveDoc.summary && (
            <p className="text-sm text-on-surface leading-relaxed break-words">{liveDoc.summary}</p>
          )}

          {liveDoc.bodyParagraphs.length > 0 && (
            <div className="p-4 sm:p-5 rounded-xl bg-surface border border-outline space-y-4 min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider text-on-surface-muted">
                {t.documents.previewHeading}
              </div>
              {liveDoc.bodyParagraphs.map((para, i) => (
                <p key={i} className="text-xs sm:text-sm text-on-surface-muted leading-relaxed break-words">
                  {para}
                </p>
              ))}
            </div>
          )}

          <button
            type="button"
            disabled={downloading}
            onClick={() => void handleDownloadLive()}
            data-testid="resident-doc-download-btn"
            className="abr1-touch-chip min-h-[44px] w-full py-3 rounded-xl bg-primary hover:bg-secondary disabled:opacity-60 text-on-primary text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {downloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            {format(t.documents.downloadBtn, { format: liveDoc.fileFormat, size: sizeDisplay })}
          </button>
        </div>
      </div>
    );
  }

  // Unauthenticated demo fallback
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
