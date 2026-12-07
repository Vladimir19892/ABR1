import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  Paperclip,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import type { TranslationDictionary } from '../../i18n/types';
import {
  deleteRequestAttachment,
  fetchAttachmentBlob,
  listRequestAttachments,
  uploadRequestAttachment,
} from '../../services/serviceDeskApi';
import { useAbr1 } from '../../store/abr1Store';
import type { ServiceDeskAttachmentItem, ServiceDeskStatus } from '../../types/abr1';

export const MAX_CLIENT_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_CLIENT_ATTACHMENTS = 5;
export const ALLOWED_ATTACHMENT_ACCEPT =
  '.jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf';

const ALLOWED_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'pdf']);
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

export type AttachmentErrorKey = keyof TranslationDictionary['serviceDesk']['attachments']['errors'];

export function mapAttachmentErrorCode(
  code: string | undefined,
  t: TranslationDictionary
): string {
  const errs = t.serviceDesk.attachments.errors;
  switch (code) {
    case 'UNSUPPORTED_FILE_TYPE':
    case 'UNSUPPORTED_MEDIA_TYPE':
      return errs.unsupportedType;
    case 'FILE_TOO_LARGE':
      return errs.fileTooLarge;
    case 'EMPTY_FILE':
      return errs.emptyFile;
    case 'FILE_TYPE_MISMATCH':
      return errs.typeMismatch;
    case 'ATTACHMENT_LIMIT_REACHED':
      return errs.limitReached;
    case 'ATTACHMENT_UPLOAD_FORBIDDEN':
      return errs.uploadForbidden;
    case 'ATTACHMENT_DELETE_FORBIDDEN':
      return errs.deleteForbidden;
    case 'REQUEST_FINALIZED':
      return errs.requestFinalized;
    case 'ATTACHMENT_STORAGE_ERROR':
    case 'ATTACHMENT_STORAGE_UNAVAILABLE':
    case 'ATTACHMENT_METADATA_ERROR':
      return errs.storageError;
    case 'ATTACHMENT_OBJECT_MISSING':
      return errs.objectMissing;
    default:
      return errs.generic;
  }
}

export function validateClientAttachmentFile(
  file: File,
  projectedTotalCount: number
): string | null {
  if (projectedTotalCount > MAX_CLIENT_ATTACHMENTS) {
    return 'ATTACHMENT_LIMIT_REACHED';
  }
  if (file.size === 0) {
    return 'EMPTY_FILE';
  }
  if (file.size > MAX_CLIENT_ATTACHMENT_BYTES) {
    return 'FILE_TOO_LARGE';
  }
  const dotIdx = file.name.lastIndexOf('.');
  const ext = dotIdx >= 0 ? file.name.slice(dotIdx + 1).toLowerCase() : '';
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return 'UNSUPPORTED_FILE_TYPE';
  }
  const normalizedMime = file.type.trim().toLowerCase();
  if (normalizedMime && !ALLOWED_MIME_TYPES.has(normalizedMime)) {
    return 'UNSUPPORTED_FILE_TYPE';
  }
  return null;
}

interface UploadQueueItem {
  localId: string;
  file: File;
  progress: number;
  status: 'uploading' | 'failed';
  errorMessage?: string;
}

interface PreviewModalState {
  attachment: ServiceDeskAttachmentItem;
  objectUrl: string;
  kind: 'image' | 'pdf';
}

interface RequestAttachmentsPanelProps {
  requestId: string;
  requestStatus: ServiceDeskStatus;
  canManageAttachments: boolean;
  onCountChange?: (newCount: number) => void;
  onMutated?: () => void;
}

export function RequestAttachmentsPanel({
  requestId,
  requestStatus,
  canManageAttachments,
  onCountChange,
  onMutated,
}: RequestAttachmentsPanelProps) {
  const { handleApiUnauthorized, showToast } = useAbr1();
  const { t, format, formatDateTime, formatNumber } = useTranslation();

  const [attachments, setAttachments] = useState<ServiceDeskAttachmentItem[]>([]);
  const [maxAttachments, setMaxAttachments] = useState<number>(MAX_CLIENT_ATTACHMENTS);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string>('');
  const [actionError, setActionError] = useState<string>('');

  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const thumbsRef = useRef<Record<string, string>>({});

  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const [previewModal, setPreviewModal] = useState<PreviewModalState | null>(null);
  const [loadingPreviewId, setLoadingPreviewId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ServiceDeskAttachmentItem | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef<boolean>(true);
  const requestSeqRef = useRef<number>(0);

  const onCountChangeRef = useRef(onCountChange);
  onCountChangeRef.current = onCountChange;

  const onMutatedRef = useRef(onMutated);
  onMutatedRef.current = onMutated;

  const handleUnauthorizedRef = useRef(handleApiUnauthorized);
  handleUnauthorizedRef.current = handleApiUnauthorized;

  const tRef = useRef(t);
  tRef.current = t;

  const isFinalized = requestStatus === 'CLOSED' || requestStatus === 'CANCELLED';
  const canUpload = canManageAttachments && !isFinalized;

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${formatNumber(bytes)} B`;
    if (bytes < 1024 * 1024) return `${formatNumber(Math.max(1, Math.round(bytes / 1024)))} KB`;
    return `${formatNumber(Number((bytes / (1024 * 1024)).toFixed(1)))} MB`;
  };

  const revokeThumb = useCallback((attachmentId: string) => {
    const existing = thumbsRef.current[attachmentId];
    if (existing) {
      URL.revokeObjectURL(existing);
      delete thumbsRef.current[attachmentId];
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const url of Object.values(thumbsRef.current)) {
        URL.revokeObjectURL(url);
      }
      thumbsRef.current = {};
    };
  }, []);

  useEffect(() => {
    return () => {
      if (previewModal) {
        URL.revokeObjectURL(previewModal.objectUrl);
      }
    };
  }, [previewModal]);

  const loadAttachments = useCallback(async () => {
    if (!requestId) {
      if (mountedRef.current) {
        setAttachments([]);
        setLoadError('');
        setLoading(false);
      }
      return;
    }

    const seq = ++requestSeqRef.current;
    setLoading(true);
    setLoadError('');

    try {
      const res = await listRequestAttachments(requestId);
      if (!mountedRef.current || seq !== requestSeqRef.current) return;

      if (!res.ok) {
        if (res.status === 401) {
          setLoading(false);
          handleUnauthorizedRef.current();
          return;
        }
        const dict = tRef.current;
        setLoadError(mapAttachmentErrorCode(res.code, dict) || dict.serviceDesk.attachments.loadError);
        return;
      }

      setAttachments(res.data.attachments);
      setMaxAttachments(res.data.maxAttachments || MAX_CLIENT_ATTACHMENTS);
      onCountChangeRef.current?.(res.data.attachmentCount);
    } catch {
      if (!mountedRef.current || seq !== requestSeqRef.current) return;
      setLoadError(tRef.current.serviceDesk.attachments.loadError);
    } finally {
      if (mountedRef.current && seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [requestId]);

  useEffect(() => {
    void loadAttachments();
  }, [loadAttachments]);

  // Fetch authenticated thumbnail blobs for image attachments
  useEffect(() => {
    let cancelled = false;
    const activeIds = new Set(attachments.map((a) => a.id));

    // Revoke stale thumbnails
    for (const existingId of Object.keys(thumbsRef.current)) {
      if (!activeIds.has(existingId)) {
        revokeThumb(existingId);
      }
    }

    const fetchMissingThumbs = async () => {
      for (const att of attachments) {
        if (att.attachmentType !== 'image') continue;
        if (thumbsRef.current[att.id]) continue;

        const blobRes = await fetchAttachmentBlob(requestId, att.id, false);
        if (cancelled || !blobRes.ok) continue;

        const url = URL.createObjectURL(blobRes.blob);
        thumbsRef.current[att.id] = url;
        setThumbs((prev) => ({ ...prev, [att.id]: url }));
      }
    };

    void fetchMissingThumbs();

    return () => {
      cancelled = true;
    };
  }, [attachments, requestId, revokeThumb]);

  const executeSingleUpload = async (localId: string, file: File) => {
    setUploadQueue((prev) =>
      prev.map((q) =>
        q.localId === localId ? { ...q, status: 'uploading', progress: 5, errorMessage: undefined } : q
      )
    );

    const res = await uploadRequestAttachment(requestId, file, (pct) => {
      setUploadQueue((prev) =>
        prev.map((q) => (q.localId === localId ? { ...q, progress: pct } : q))
      );
    });

    if (!res.ok) {
      if (res.status === 401) {
        handleApiUnauthorized();
        return;
      }
      const errMsg = mapAttachmentErrorCode(res.code, t);
      setUploadQueue((prev) =>
        prev.map((q) =>
          q.localId === localId ? { ...q, status: 'failed', errorMessage: errMsg } : q
        )
      );
      return;
    }

    setUploadQueue((prev) => prev.filter((q) => q.localId !== localId));
    showToast(t.serviceDesk.toasts.attachmentUploaded);
    await loadAttachments();
    onMutatedRef.current?.();
  };

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    setActionError('');
    let projectedCount = attachments.length + uploadQueue.filter((q) => q.status === 'uploading').length;

    const accepted: Array<{ localId: string; file: File }> = [];
    for (const file of files) {
      projectedCount += 1;
      const errCode = validateClientAttachmentFile(file, projectedCount);
      if (errCode) {
        setActionError(mapAttachmentErrorCode(errCode, t));
        projectedCount -= 1;
        continue;
      }
      accepted.push({
        localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
      });
    }

    if (accepted.length === 0) return;

    setUploadQueue((prev) => [
      ...prev,
      ...accepted.map((item) => ({
        localId: item.localId,
        file: item.file,
        progress: 0,
        status: 'uploading' as const,
      })),
    ]);

    for (const item of accepted) {
      await executeSingleUpload(item.localId, item.file);
    }
  };

  const handleOpenPreview = async (att: ServiceDeskAttachmentItem) => {
    setActionError('');
    setLoadingPreviewId(att.id);
    const res = await fetchAttachmentBlob(requestId, att.id, false);
    setLoadingPreviewId(null);

    if (!res.ok) {
      if (res.status === 401) {
        handleApiUnauthorized();
        return;
      }
      setActionError(mapAttachmentErrorCode(res.code, t));
      return;
    }

    const objectUrl = URL.createObjectURL(res.blob);
    setPreviewModal({
      attachment: att,
      objectUrl,
      kind: att.mimeType === 'application/pdf' ? 'pdf' : 'image',
    });
  };

  const handleDownload = async (att: ServiceDeskAttachmentItem) => {
    setActionError('');
    setDownloadingId(att.id);
    const res = await fetchAttachmentBlob(requestId, att.id, true);
    setDownloadingId(null);

    if (!res.ok) {
      if (res.status === 401) {
        handleApiUnauthorized();
        return;
      }
      setActionError(mapAttachmentErrorCode(res.code, t));
      return;
    }

    const objectUrl = URL.createObjectURL(res.blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = att.originalFilename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setActionError('');
    const res = await deleteRequestAttachment(requestId, deleteTarget.id);
    setDeleting(false);

    if (!res.ok) {
      if (res.status === 401) {
        setDeleteTarget(null);
        handleApiUnauthorized();
        return;
      }
      setActionError(mapAttachmentErrorCode(res.code, t));
      setDeleteTarget(null);
      return;
    }

    revokeThumb(deleteTarget.id);
    setThumbs((prev) => {
      const next = { ...prev };
      delete next[deleteTarget.id];
      return next;
    });
    setDeleteTarget(null);
    showToast(t.serviceDesk.toasts.attachmentDeleted);
    await loadAttachments();
    onMutatedRef.current?.();
  };

  const isUploadingAny = uploadQueue.some((q) => q.status === 'uploading');
  const limitReached = attachments.length >= maxAttachments;

  return (
    <section className="bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 space-y-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-primary flex flex-wrap items-center gap-2">
            <Paperclip className="w-4 h-4 text-secondary shrink-0" />
            <span>{t.serviceDesk.attachments.title}</span>
            <span className="px-2 py-0.5 rounded-md bg-surface border border-outline text-[11px] font-semibold text-on-surface-muted tabular-nums">
              {format(t.serviceDesk.attachments.countLabel, {
                count: formatNumber(attachments.length),
                max: formatNumber(maxAttachments),
              })}
            </span>
          </h2>
          <p className="text-[11px] text-on-surface-muted mt-0.5 break-words">
            {t.serviceDesk.attachments.limitsHint}
          </p>
        </div>

        {canUpload && (
          <div className="shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={ALLOWED_ATTACHMENT_ACCEPT}
              onChange={(e) => void handleFilesSelected(e)}
              className="hidden"
            />
              <button
                type="button"
                disabled={isUploadingAny || limitReached}
                onClick={() => fileInputRef.current?.click()}
                className="abr1-touch-chip px-3.5 py-2 rounded-xl bg-primary hover:bg-secondary disabled:opacity-55 text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed transition-colors"
              >
                {isUploadingAny ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                {isUploadingAny
                  ? t.serviceDesk.attachments.uploadingBtn
                  : t.serviceDesk.attachments.uploadBtn}
              </button>
            </div>
          )}
        </div>

      {/* Private storage / status notices */}
      <div className="p-2.5 rounded-xl bg-surface border border-outline text-[11px] text-on-surface-muted flex items-start gap-2 min-w-0">
        <Lock className="w-3.5 h-3.5 text-secondary shrink-0 mt-0.5" />
        <span className="min-w-0 break-words">
          {isFinalized
            ? t.serviceDesk.attachments.finalizedNotice
            : !canManageAttachments
            ? t.serviceDesk.attachments.readOnlyNotice
            : t.serviceDesk.attachments.privacyHint}
        </span>
      </div>

      {actionError && (
        <div className="p-3 rounded-xl bg-danger-surface text-danger text-xs font-medium flex items-start justify-between gap-2 min-w-0">
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="min-w-0 break-words">{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError('')}
            className="text-danger hover:opacity-75 cursor-pointer shrink-0"
            aria-label={t.serviceDesk.attachments.closePreviewBtn}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Upload Queue */}
      {uploadQueue.length > 0 && (
        <div className="space-y-2">
          {uploadQueue.map((item) => (
            <div
              key={item.localId}
              className="p-3 rounded-xl border border-outline bg-surface text-xs space-y-1.5 min-w-0"
            >
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span className="font-semibold text-primary truncate min-w-0">
                  <bdi dir="ltr">{item.file.name}</bdi>
                </span>
                <span className="text-[11px] text-on-surface-muted tabular-nums shrink-0">
                  {item.status === 'uploading'
                    ? `${formatNumber(item.progress)}%`
                    : t.serviceDesk.attachments.uploadStepFailed}
                </span>
              </div>
              {item.status === 'uploading' ? (
                <div className="w-full h-1.5 rounded-full bg-outline/50 overflow-hidden">
                  <div
                    className="h-full bg-accent transition-all"
                    style={{ width: `${Math.max(8, item.progress)}%` }}
                  />
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 text-[11px] text-danger min-w-0">
                  <span className="min-w-0 break-words">{item.errorMessage ?? t.serviceDesk.attachments.errors.generic}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void executeSingleUpload(item.localId, item.file)}
                      className="inline-flex items-center gap-1 font-semibold text-primary hover:text-secondary cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      {t.serviceDesk.attachments.retryBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setUploadQueue((prev) => prev.filter((q) => q.localId !== item.localId))
                      }
                      className="text-on-surface-muted hover:text-danger cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Attachments List */}
      {loading ? (
        <div className="py-6 text-center text-xs text-on-surface-muted inline-flex w-full items-center justify-center gap-2">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-secondary" />
          <span>{t.serviceDesk.attachments.loading}</span>
        </div>
      ) : loadError ? (
        <div
          role="alert"
          className="p-3 rounded-xl bg-danger-surface text-danger text-xs flex flex-wrap items-center justify-between gap-2 min-w-0"
        >
          <span className="min-w-0 break-words flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </span>
          <button
            type="button"
            onClick={() => void loadAttachments()}
            className="px-3 py-1.5 rounded-lg bg-surface-card border border-danger/30 text-danger font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 hover:bg-danger/10 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {t.serviceDesk.attachments.retryBtn}
          </button>
        </div>
      ) : attachments.length === 0 ? (
        <div className="py-5 text-center text-xs text-on-surface-muted border border-dashed border-outline rounded-xl">
          {t.serviceDesk.attachments.empty}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
          {attachments.map((att) => {
            const isImage = att.attachmentType === 'image';
            const thumbUrl = thumbs[att.id];
            return (
              <div
                key={att.id}
                className="rounded-xl border border-outline bg-surface p-3 flex flex-col justify-between gap-3 min-w-0"
              >
                <div className="flex items-start gap-3 min-w-0">
                  {isImage ? (
                    <button
                      type="button"
                      onClick={() => void handleOpenPreview(att)}
                      className="w-14 h-14 rounded-lg border border-outline bg-surface-card overflow-hidden shrink-0 flex items-center justify-center cursor-pointer"
                    >
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={att.originalFilename}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ImageIcon className="w-5 h-5 text-on-surface-muted" />
                      )}
                    </button>
                  ) : (
                    <div className="w-14 h-14 rounded-lg border border-outline bg-surface-card shrink-0 flex items-center justify-center">
                      <FileText className="w-6 h-6 text-secondary" />
                    </div>
                  )}

                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="text-xs font-bold text-primary truncate">
                      <bdi dir="ltr">{att.originalFilename}</bdi>
                    </div>
                    <div className="text-[11px] text-on-surface-muted flex flex-wrap items-center gap-1.5">
                      <bdi dir="ltr">{formatFileSize(att.fileSize)}</bdi>
                      <span>·</span>
                      <span>{att.uploadedByName ?? t.serviceDesk.roles.participant}</span>
                    </div>
                    <div className="text-[10px] text-on-surface-muted tabular-nums">
                      {formatDateTime(att.createdAt)}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-1.5 pt-2 border-t border-outline">
                  <button
                    type="button"
                    disabled={loadingPreviewId === att.id}
                    onClick={() => void handleOpenPreview(att)}
                    className="abr1-touch-chip px-3 py-1.5 rounded-lg border border-outline bg-surface-card hover:bg-accent-surface text-[11px] font-semibold text-primary inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                  >
                    {loadingPreviewId === att.id ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Eye className="w-3 h-3" />
                    )}
                    {isImage
                      ? t.serviceDesk.attachments.previewBtn
                      : t.serviceDesk.attachments.openPdfBtn}
                  </button>

                  <button
                    type="button"
                    disabled={downloadingId === att.id}
                    onClick={() => void handleDownload(att)}
                    className="abr1-touch-chip px-3 py-1.5 rounded-lg border border-outline bg-surface-card hover:bg-accent-surface text-[11px] font-semibold text-primary inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                  >
                    {downloadingId === att.id ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Download className="w-3 h-3" />
                    )}
                    {t.serviceDesk.attachments.downloadBtn}
                  </button>

                  {att.canDelete && (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(att)}
                      className="abr1-touch-chip px-3 py-1.5 rounded-lg border border-danger/30 text-[11px] font-semibold text-danger hover:bg-danger-surface inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      {t.serviceDesk.attachments.deleteBtn}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Preview Modal (Lightbox for Image / Embedded Viewer for PDF) */}
      {previewModal && (
        <div
          className="fixed inset-0 z-50 bg-primary/60 flex items-center justify-center abr1-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewModal(null);
          }}
        >
          <div className="bg-surface-card border border-outline rounded-2xl max-w-4xl w-full p-4 sm:p-5 shadow-2xl space-y-3 min-w-0 abr1-modal-panel flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <div className="text-sm font-bold text-primary truncate min-w-0 flex-1">
                <bdi dir="ltr">{previewModal.attachment.originalFilename}</bdi>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleDownload(previewModal.attachment)}
                  className="abr1-touch-chip px-3 py-1.5 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  {t.serviceDesk.attachments.downloadBtn}
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewModal(null)}
                  className="abr1-touch-chip px-3 py-1.5 rounded-xl bg-primary text-on-primary text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  {t.serviceDesk.attachments.closePreviewBtn}
                </button>
              </div>
            </div>

            {previewModal.kind === 'image' ? (
              <div className="min-h-0 flex-1 overflow-auto rounded-xl bg-surface border border-outline flex items-center justify-center p-2">
                <img
                  src={previewModal.objectUrl}
                  alt={previewModal.attachment.originalFilename}
                  className="max-h-full max-w-full object-contain rounded-lg"
                />
              </div>
            ) : (
              <iframe
                src={previewModal.objectUrl}
                title={previewModal.attachment.originalFilename}
                className="w-full min-h-0 flex-1 h-[min(68dvh,560px)] rounded-xl border border-outline bg-surface"
              />
            )}
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-primary/40 flex items-center justify-center abr1-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deleting) setDeleteTarget(null);
          }}
        >
          <div className="bg-surface-card border border-outline rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-xl space-y-4 min-w-0 abr1-modal-panel overflow-y-auto">
            <h3 className="text-base font-bold text-primary break-words">
              {t.serviceDesk.attachments.confirmDeleteTitle}
            </h3>
            <p className="text-xs text-on-surface-muted leading-relaxed break-words">
              {format(t.serviceDesk.attachments.confirmDeleteBody, {
                name: deleteTarget.originalFilename,
              })}
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="abr1-touch-chip px-4 py-2 rounded-xl border border-outline text-xs font-semibold text-primary cursor-pointer disabled:opacity-60"
              >
                {t.serviceDesk.attachments.cancelBtn}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="abr1-touch-chip px-4 py-2 rounded-xl bg-danger hover:opacity-90 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {deleting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                {deleting
                  ? t.serviceDesk.attachments.deletingBtn
                  : t.serviceDesk.attachments.confirmDeleteBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
