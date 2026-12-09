import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { downloadDocumentFileBlob } from '../../services/commsApi';
import { useAbr1 } from '../../store/abr1Store';
import type {
  LiveDocumentCategory,
  LiveDocumentItem,
  LiveDocumentVisibility,
} from '../../types/abr1';
import { AdaptiveDataView } from '../common/AdaptiveDataView';
import { Modal } from '../common/Modal';

const DOC_CATEGORIES: LiveDocumentCategory[] = ['rules', 'protocols', 'tariffs', 'contracts', 'forms'];
const DOC_VISIBILITIES: LiveDocumentVisibility[] = ['management', 'all', 'owners', 'A', 'B'];

function formatFileBytes(bytes: number, formatNumber: (val: number) => string): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${formatNumber(bytes)} B`;
  if (bytes < 1024 * 1024) return `${formatNumber(Math.max(1, Math.round(bytes / 1024)))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DocumentCenter() {
  const {
    liveDocuments,
    documentsLoading,
    documentsError,
    refreshDocuments,
    uploadLiveDocumentWithApi,
    publishLiveDocumentWithApi,
    deleteLiveDocumentWithApi,
    showToast,
  } = useAbr1();
  const { t, format, formatDate, formatNumber } = useTranslation();

  const [uploadOpen, setUploadOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<LiveDocumentCategory>('rules');
  const [visibility, setVisibility] = useState<LiveDocumentVisibility>('management');
  const [summary, setSummary] = useState('');
  const [bodyText, setBodyText] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [rowBusyKey, setRowBusyKey] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 3) {
      setModalError(t.management.documentCenter.validationTitle);
      return;
    }

    setSubmitting(true);
    try {
      const res = await uploadLiveDocumentWithApi({
        title: trimmedTitle,
        category,
        visibility,
        summary: summary.trim() || undefined,
        bodyText: bodyText.trim() || undefined,
        file: selectedFile,
      });

      if (!res.ok) {
        setModalError(res.message);
        return;
      }

      setTitle('');
      setSummary('');
      setBodyText('');
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setUploadOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownload = async (doc: LiveDocumentItem) => {
    setRowBusyKey(`dl:${doc.id}`);
    try {
      const res = await downloadDocumentFileBlob(doc.id, true);
      if (!res.ok) {
        showToast(res.message || t.documents.downloadFailed);
        return;
      }
      const objectUrl = URL.createObjectURL(res.blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = res.filename || doc.originalFilename || `${doc.title}.${doc.fileFormat.toLowerCase()}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
      showToast(
        format(t.documents.toastDownloaded, {
          title: doc.title,
          ext: doc.fileFormat.toLowerCase(),
        })
      );
    } finally {
      setRowBusyKey(null);
    }
  };

  const handlePublish = async (docId: string) => {
    setRowBusyKey(`pub:${docId}`);
    try {
      const ok = await publishLiveDocumentWithApi(docId, 'all');
      if (!ok) showToast(t.management.documentCenter.errorGeneric);
    } finally {
      setRowBusyKey(null);
    }
  };

  const handleDelete = async (docId: string) => {
    setRowBusyKey(`del:${docId}`);
    try {
      const ok = await deleteLiveDocumentWithApi(docId);
      if (ok) {
        showToast(t.management.documentCenter.deletedToast);
      } else {
        showToast(t.management.documentCenter.errorGeneric);
      }
    } finally {
      setRowBusyKey(null);
    }
  };

  return (
    <div className="space-y-5 min-w-0" data-testid="document-center-root">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="abr1-page-title font-bold text-primary break-words">
            {t.management.documentCenter.title}
          </h1>
          <p className="text-xs text-on-surface-muted mt-0.5">
            {t.management.documentCenter.subtitle}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void refreshDocuments()}
            disabled={documentsLoading}
            className="px-3.5 py-2.5 rounded-xl border border-outline bg-surface-card hover:bg-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 abr1-touch-chip"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${documentsLoading ? 'animate-spin' : ''}`} />
            {t.management.residents.refreshBtn}
          </button>
          <button
            type="button"
            onClick={() => {
              setModalError(null);
              setUploadOpen(true);
            }}
            data-testid="doc-upload-open-btn"
            className="px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 abr1-touch-chip"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            {t.management.documentCenter.uploadBtn}
          </button>
        </div>
      </div>

      <div className="bg-surface-card border border-outline rounded-2xl overflow-hidden min-w-0">
        {documentsLoading && liveDocuments.length === 0 ? (
          <div className="p-6 flex items-center justify-center gap-2 text-xs text-on-surface-muted">
            <Loader2 className="w-4 h-4 animate-spin text-secondary shrink-0" />
            <span>{t.documents.loading}</span>
          </div>
        ) : documentsError ? (
          <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-danger-surface/60 text-danger text-xs">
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
        ) : (
          <AdaptiveDataView
            items={liveDocuments}
            getRowKey={(doc) => doc.id}
            ariaLabel={t.management.documentCenter.title}
            emptyState={
              <div className="p-6 text-center text-xs text-on-surface-muted">
                {t.management.documentCenter.emptyList}
              </div>
            }
            columns={[
              {
                key: 'doc',
                header: t.management.documentCenter.colDoc,
                cellClassName: 'font-bold text-primary',
                render: (doc) => (
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="w-4 h-4 text-secondary shrink-0" aria-hidden="true" />
                    <span className="break-words">{doc.title}</span>
                  </div>
                ),
              },
              {
                key: 'category',
                header: t.management.documentCenter.colCategory,
                cellClassName: 'text-on-surface-muted',
                render: (doc) => t.documents.categories[doc.category],
              },
              {
                key: 'date',
                header: t.management.documentCenter.colDate,
                cellClassName: 'tabular-nums text-on-surface-muted',
                render: (doc) => formatDate(doc.publishedAt || doc.createdAt),
              },
              {
                key: 'format',
                header: t.management.documentCenter.colFormat,
                cellClassName: 'font-mono text-on-surface-muted',
                render: (doc) => (
                  <bdi dir="ltr">
                    {doc.fileFormat} · {formatFileBytes(doc.fileSizeBytes, formatNumber)}
                  </bdi>
                ),
              },
              {
                key: 'visibility',
                header: t.management.documentCenter.colVisibility,
                cellClassName: 'font-semibold text-primary',
                render: (doc) => t.documents.visibilities[doc.visibility],
              },
              {
                key: 'action',
                header: t.management.documentCenter.colAction,
                align: 'end',
                render: (doc) => (
                  <div className="inline-flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={Boolean(rowBusyKey)}
                      onClick={() => void handleDownload(doc)}
                      aria-label={t.management.documentCenter.downloadBtn}
                      data-testid={`doc-download-${doc.id}`}
                      className="px-2.5 py-1.5 rounded-lg border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t.management.documentCenter.downloadBtn}</span>
                    </button>
                    {doc.visibility === 'management' ? (
                      <button
                        type="button"
                        disabled={Boolean(rowBusyKey)}
                        onClick={() => void handlePublish(doc.id)}
                        data-testid={`doc-publish-${doc.id}`}
                        className="px-3 py-1.5 rounded-lg bg-accent text-white font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {t.management.documentCenter.publishResidentsBtn}
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-success font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        {t.management.documentCenter.publishedBadge}
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={Boolean(rowBusyKey)}
                      onClick={() => void handleDelete(doc.id)}
                      aria-label={t.management.documentCenter.deleteBtn}
                      data-testid={`doc-delete-${doc.id}`}
                      className="px-2.5 py-1.5 rounded-lg border border-danger/30 bg-danger-surface/60 hover:bg-danger hover:text-white text-danger cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ),
              },
            ]}
            renderMobileCard={(doc) => (
              <div className="space-y-2.5 text-xs min-w-0">
                <div className="flex items-start gap-2 min-w-0">
                  <FileText className="w-4 h-4 text-secondary shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-primary break-words">{doc.title}</div>
                    <div className="text-[11px] text-on-surface-muted mt-0.5 tabular-nums">
                      {t.documents.categories[doc.category]} · {formatDate(doc.publishedAt || doc.createdAt)} ·{' '}
                      <bdi dir="ltr">
                        {doc.fileFormat} · {formatFileBytes(doc.fileSizeBytes, formatNumber)}
                      </bdi>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] font-semibold text-primary">
                    {t.documents.visibilities[doc.visibility]}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={Boolean(rowBusyKey)}
                      onClick={() => void handleDownload(doc)}
                      className="px-3 py-1.5 rounded-lg border border-outline bg-surface text-primary font-semibold inline-flex items-center gap-1 cursor-pointer abr1-touch-chip"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      {t.management.documentCenter.downloadBtn}
                    </button>
                    {doc.visibility === 'management' ? (
                      <button
                        type="button"
                        disabled={Boolean(rowBusyKey)}
                        onClick={() => void handlePublish(doc.id)}
                        className="px-3 py-1.5 rounded-lg bg-accent text-white font-semibold cursor-pointer abr1-touch-chip"
                      >
                        {t.management.documentCenter.publishResidentsBtn}
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-success font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        {t.management.documentCenter.publishedBadge}
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={Boolean(rowBusyKey)}
                      onClick={() => void handleDelete(doc.id)}
                      aria-label={t.management.documentCenter.deleteBtn}
                      className="px-2.5 py-1.5 rounded-lg border border-danger/30 bg-danger-surface/60 text-danger cursor-pointer abr1-touch-chip"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          />
        )}
      </div>

      <Modal
        open={uploadOpen}
        onClose={() => {
          if (!submitting) setUploadOpen(false);
        }}
        title={t.management.documentCenter.modalTitle}
      >
        <form onSubmit={handleUpload} className="space-y-4">
          {modalError && (
            <div
              className="p-3 rounded-xl bg-danger-surface border border-danger/30 text-danger text-xs flex items-start gap-2"
              role="alert"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words">{modalError}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.documentCenter.docNameLabel}
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => {
                setModalError(null);
                setTitle(e.target.value);
              }}
              placeholder={t.management.documentCenter.docNamePlaceholder}
              data-testid="doc-title-input"
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.documentCenter.categoryLabel}
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as LiveDocumentCategory)}
                data-testid="doc-category-select"
                className="w-full min-w-0 max-w-full px-3 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              >
                {DOC_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {t.documents.categories[cat]}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.documentCenter.accessLabel}
              </label>
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as LiveDocumentVisibility)}
                data-testid="doc-visibility-select"
                className="w-full min-w-0 max-w-full px-3 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              >
                {DOC_VISIBILITIES.map((vis) => (
                  <option key={vis} value={vis}>
                    {t.documents.visibilities[vis]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.documentCenter.summaryLabel}
            </label>
            <input
              type="text"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder={t.management.documentCenter.summaryPlaceholder}
              data-testid="doc-summary-input"
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.documentCenter.bodyLabel}
            </label>
            <textarea
              rows={3}
              value={bodyText}
              onChange={(e) => setBodyText(e.target.value)}
              placeholder={t.management.documentCenter.bodyPlaceholder}
              data-testid="doc-body-input"
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.documentCenter.fileLabel}
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.csv,.doc,.docx,.xls,.xlsx"
              onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
              data-testid="doc-file-input"
              className="w-full px-3 py-2 rounded-xl border border-outline bg-surface text-xs text-primary"
            />
            <p className="text-[11px] text-on-surface-muted mt-1">
              {t.management.documentCenter.fileHint}
            </p>
          </div>

          <button
            type="submit"
            disabled={submitting}
            data-testid="doc-upload-submit-btn"
            className="w-full py-2.5 rounded-xl bg-primary hover:bg-secondary disabled:opacity-60 text-on-primary text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Upload className="w-4 h-4" aria-hidden="true" />
            )}
            {t.management.documentCenter.uploadSubmitBtn}
          </button>
        </form>
      </Modal>
    </div>
  );
}
