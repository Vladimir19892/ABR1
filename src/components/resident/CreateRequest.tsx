import React, { useMemo, useRef, useState } from 'react';
import { formatApartmentCode } from '../../utils/formatters';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  Paperclip,
  RefreshCw,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import {
  createServiceDeskRequest,
  uploadRequestAttachment,
} from '../../services/serviceDeskApi';
import { useAbr1 } from '../../store/abr1Store';
import {
  ServiceDeskCategory,
  ServiceDeskLocationArea,
  ServiceDeskRequestItem,
} from '../../types/abr1';
import {
  ALLOWED_ATTACHMENT_ACCEPT,
  MAX_CLIENT_ATTACHMENTS,
  mapAttachmentErrorCode,
  validateClientAttachmentFile,
} from '../common/RequestAttachmentsPanel';

const CATEGORIES: ServiceDeskCategory[] = [
  'plumbing',
  'electrical',
  'elevator',
  'pool',
  'cleaning',
  'garden_territory',
  'pest_control',
  'building_structural',
  'other',
];

const COMMON_LOCATIONS: ServiceDeskLocationArea[] = [
  'block_a_common',
  'block_b_common',
  'elevator',
  'pool',
  'garden_territory',
  'parking',
  'roof_facade',
  'entrance_gate',
  'other_common',
];

export function CreateRequest() {
  const {
    authUser,
    activeApartmentId,
    setResidentRoute,
    setSelectedRequestId,
    refreshServiceDeskRequests,
    handleApiUnauthorized,
    showToast,
  } = useAbr1();

  const { t, format, formatNumber } = useTranslation();

  const linkedApartments = useMemo(() => authUser?.apartments ?? [], [authUser]);
  const [scopeType, setScopeType] = useState<'apartment' | 'common_area'>(
    linkedApartments.length > 0 ? 'apartment' : 'common_area'
  );
  const [apartmentId, setApartmentId] = useState<string>(
    linkedApartments.find((a) => a.apartmentId === activeApartmentId)?.apartmentId ??
      linkedApartments[0]?.apartmentId ??
      ''
  );
  const [block, setBlock] = useState<'A' | 'B' | 'COMMON'>('COMMON');
  const [locationArea, setLocationArea] = useState<ServiceDeskLocationArea>('block_a_common');
  const [locationDetail, setLocationDetail] = useState('');
  const [category, setCategory] = useState<ServiceDeskCategory>('plumbing');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<'NORMAL' | 'URGENT'>('NORMAL');

  const [queuedFiles, setQueuedFiles] = useState<
    Array<{
      localId: string;
      file: File;
      progress: number;
      status: 'queued' | 'uploading' | 'done' | 'failed';
      errorMessage?: string;
    }>
  >([]);
  const [attachmentError, setAttachmentError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [error, setError] = useState('');
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [createdRequest, setCreatedRequest] = useState<ServiceDeskRequestItem | null>(null);

  const selectedAptLink = linkedApartments.find((a) => a.apartmentId === apartmentId);
  const selectedLocationLabel =
    scopeType === 'apartment'
      ? `${t.common.aptShort} ${formatApartmentCode(apartmentId, selectedAptLink?.block, selectedAptLink?.unitNumber)}`
      : t.serviceDesk.locations[locationArea];

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${formatNumber(bytes)} B`;
    if (bytes < 1024 * 1024) return `${formatNumber(Math.max(1, Math.round(bytes / 1024)))} KB`;
    return `${formatNumber(Number((bytes / (1024 * 1024)).toFixed(1)))} MB`;
  };

  const handleQueueFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    setAttachmentError('');
    let projected = queuedFiles.length;
    const added: typeof queuedFiles = [];

    for (const file of files) {
      projected += 1;
      const errCode = validateClientAttachmentFile(file, projected);
      if (errCode) {
        setAttachmentError(mapAttachmentErrorCode(errCode, t));
        projected -= 1;
        continue;
      }
      added.push({
        localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        progress: 0,
        status: 'queued',
      });
    }

    if (added.length > 0) {
      setQueuedFiles((prev) => [...prev, ...added]);
    }
  };

  const uploadSingleQueuedFile = async (requestId: string, localId: string, file: File) => {
    setQueuedFiles((prev) =>
      prev.map((item) =>
        item.localId === localId
          ? { ...item, status: 'uploading', progress: 5, errorMessage: undefined }
          : item
      )
    );

    const upRes = await uploadRequestAttachment(requestId, file, (pct) => {
      setQueuedFiles((prev) =>
        prev.map((item) => (item.localId === localId ? { ...item, progress: pct } : item))
      );
    });

    if (!upRes.ok) {
      if (upRes.status === 401) {
        handleApiUnauthorized();
        return;
      }
      setQueuedFiles((prev) =>
        prev.map((item) =>
          item.localId === localId
            ? {
                ...item,
                status: 'failed',
                errorMessage: mapAttachmentErrorCode(upRes.code, t),
              }
            : item
        )
      );
      return;
    }

    setQueuedFiles((prev) =>
      prev.map((item) =>
        item.localId === localId ? { ...item, status: 'done', progress: 100 } : item
      )
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (scopeType === 'apartment' && !apartmentId) {
      setError(t.serviceDesk.create.validationApartment);
      return;
    }
    if (title.trim().length < 4) {
      setError(t.serviceDesk.create.validationTitle);
      return;
    }
    if (description.trim().length < 10) {
      setError(t.serviceDesk.create.validationDescription);
      return;
    }
    setError('');
    setShowConfirm(true);
  };

  const handleConfirmSend = async () => {
    setSubmitting(true);
    setError('');

    const payload =
      scopeType === 'apartment'
        ? {
            scopeType: 'apartment' as const,
            apartmentId,
            locationArea: 'apartment' as const,
            locationDetail: locationDetail.trim() || undefined,
            category,
            title: title.trim(),
            description: description.trim(),
            priority,
          }
        : {
            scopeType: 'common_area' as const,
            block,
            locationArea,
            locationDetail: locationDetail.trim() || undefined,
            category,
            title: title.trim(),
            description: description.trim(),
            priority,
          };

    const res = await createServiceDeskRequest(payload);
    setSubmitting(false);
    setShowConfirm(false);

    if (!res.ok) {
      if (res.status === 401) {
        handleApiUnauthorized();
        return;
      }
      setError(res.message || t.serviceDesk.management.errorActionFailed);
      return;
    }

    const req = res.data.request;
    setCreatedRequest(req);
    setSelectedRequestId(req.id);
    showToast(format(t.serviceDesk.toasts.created, { code: req.requestCode }));

    const filesSnapshot = [...queuedFiles];
    if (filesSnapshot.length > 0) {
      for (const item of filesSnapshot) {
        await uploadSingleQueuedFile(req.id, item.localId, item.file);
      }
    }
    void refreshServiceDeskRequests();
  };

  if (createdRequest) {
    const anyUploading = queuedFiles.some(
      (q) => q.status === 'uploading' || q.status === 'queued'
    );
    return (
      <div className="max-w-lg mx-auto bg-surface-card border border-outline rounded-2xl p-5 sm:p-8 text-center space-y-4 min-w-0">
        <div className="w-14 h-14 rounded-full bg-success-surface text-success flex items-center justify-center mx-auto">
          {anyUploading ? (
            <Loader2 className="w-7 h-7 animate-spin" />
          ) : (
            <CheckCircle2 className="w-7 h-7" />
          )}
        </div>
        <h1 className="abr1-page-title font-bold text-primary">{t.serviceDesk.create.successTitle}</h1>
        <p className="text-sm text-on-surface-muted break-words">
          {format(t.serviceDesk.create.successBody, { code: createdRequest.requestCode })}
        </p>

        {queuedFiles.length > 0 && (
          <div className="text-start space-y-2 pt-2 min-w-0">
            {anyUploading && (
              <div className="text-xs font-semibold text-secondary">
                {t.serviceDesk.attachments.uploadingQueued}
              </div>
            )}
            {queuedFiles.map((item) => (
              <div
                key={item.localId}
                className="p-2.5 rounded-xl border border-outline bg-surface text-xs space-y-1 min-w-0"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                  <span className="font-semibold text-primary truncate min-w-0 flex-1">
                    <bdi dir="ltr">{item.file.name}</bdi>
                  </span>
                  <span className="text-[11px] shrink-0">
                    {item.status === 'done' ? (
                      <span className="text-success font-semibold">
                        {t.serviceDesk.attachments.uploadStepDone}
                      </span>
                    ) : item.status === 'failed' ? (
                      <span className="text-danger font-semibold">
                        {t.serviceDesk.attachments.uploadStepFailed}
                      </span>
                    ) : (
                      <span className="text-on-surface-muted tabular-nums">
                        {formatNumber(item.progress)}%
                      </span>
                    )}
                  </span>
                </div>
                {item.status === 'uploading' && (
                  <div className="w-full h-1.5 rounded-full bg-outline/50 overflow-hidden">
                    <div
                      className="h-full bg-accent transition-all"
                      style={{ width: `${Math.max(8, item.progress)}%` }}
                    />
                  </div>
                )}
                {item.status === 'failed' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-danger min-w-0">
                    <span className="min-w-0 break-words">{item.errorMessage ?? t.serviceDesk.attachments.errors.generic}</span>
                    <button
                      type="button"
                      onClick={() =>
                        void uploadSingleQueuedFile(createdRequest.id, item.localId, item.file)
                      }
                      className="inline-flex items-center gap-1 font-semibold text-primary hover:text-secondary cursor-pointer shrink-0"
                    >
                      <RefreshCw className="w-3 h-3" />
                      {t.serviceDesk.attachments.retryBtn}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap justify-center gap-2.5 pt-2">
          <button
            type="button"
            disabled={anyUploading}
            onClick={() => {
              setSelectedRequestId(createdRequest.id);
              setResidentRoute('request-details');
            }}
            className="px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary disabled:opacity-60 text-on-primary text-xs sm:text-sm font-semibold cursor-pointer"
          >
            {t.serviceDesk.create.openRequestBtn}
          </button>
          <button
            type="button"
            disabled={anyUploading}
            onClick={() => setResidentRoute('requests')}
            className="px-4 py-2.5 rounded-xl border border-outline bg-surface hover:bg-accent-surface disabled:opacity-60 text-primary text-xs sm:text-sm font-semibold cursor-pointer"
          >
            {t.serviceDesk.create.toListBtn}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto space-y-5 min-w-0">
      <button
        type="button"
        onClick={() => setResidentRoute('requests')}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-secondary hover:text-primary cursor-pointer min-h-[44px]"
      >
        <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
        {t.serviceDesk.create.backToRequests}
      </button>

      <div className="bg-surface-card border border-outline rounded-2xl p-4 sm:p-6 min-w-0">
        <h1 className="abr1-page-title font-bold text-primary break-words">{t.serviceDesk.create.title}</h1>
        <p className="text-xs text-on-surface-muted mt-0.5">{t.serviceDesk.create.subtitle}</p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4 min-w-0">
          {/* Scope */}
          <div className="min-w-0">
            <label className="block text-xs font-semibold text-primary mb-1.5">
              {t.serviceDesk.create.scopeLabel}
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={linkedApartments.length === 0}
                onClick={() => setScopeType('apartment')}
                className={`p-3 rounded-xl border text-xs font-semibold text-start transition-colors min-w-0 ${
                  linkedApartments.length === 0
                    ? 'border-outline bg-surface text-on-surface-muted opacity-55 cursor-not-allowed'
                    : scopeType === 'apartment'
                    ? 'border-accent bg-accent-surface text-primary cursor-pointer'
                    : 'border-outline bg-surface text-on-surface-muted hover:text-primary cursor-pointer'
                }`}
              >
                {t.serviceDesk.create.scopeApartment}
              </button>
              <button
                type="button"
                onClick={() => setScopeType('common_area')}
                className={`p-3 rounded-xl border text-xs font-semibold text-start transition-colors cursor-pointer min-w-0 ${
                  scopeType === 'common_area'
                    ? 'border-accent bg-accent-surface text-primary'
                    : 'border-outline bg-surface text-on-surface-muted hover:text-primary'
                }`}
              >
                {t.serviceDesk.create.scopeCommonArea}
              </button>
            </div>
            {linkedApartments.length === 0 && (
              <p className="text-[11px] text-on-surface-muted mt-1.5">
                {t.serviceDesk.create.noLinkedApartments}
              </p>
            )}
          </div>

          {/* Scope-dependent apartment or common area */}
          {scopeType === 'apartment' ? (
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-primary mb-1">
                {t.serviceDesk.create.apartmentLabel}
              </label>
              <select
                value={apartmentId}
                onChange={(e) => setApartmentId(e.target.value)}
                className="w-full min-w-0 max-w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              >
                {linkedApartments.map((apt) => (
                  <option key={apt.apartmentId} value={apt.apartmentId}>
                    {t.common.aptShort} {formatApartmentCode(apt.apartmentId, apt.block, apt.unitNumber)} ({t.management.residents.relationshipLabels[apt.relationshipType]})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-primary mb-1">
                  {t.serviceDesk.create.blockLabel}
                </label>
                <select
                  value={block}
                  onChange={(e) => setBlock(e.target.value as 'A' | 'B' | 'COMMON')}
                  className="w-full min-w-0 max-w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
                >
                  <option value="COMMON">{t.serviceDesk.locations.common}</option>
                  <option value="A">{t.serviceDesk.locations.blockA}</option>
                  <option value="B">{t.serviceDesk.locations.blockB}</option>
                </select>
              </div>
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-primary mb-1">
                  {t.serviceDesk.create.locationAreaLabel}
                </label>
                <select
                  value={locationArea}
                  onChange={(e) => setLocationArea(e.target.value as ServiceDeskLocationArea)}
                  className="w-full min-w-0 max-w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
                >
                  {COMMON_LOCATIONS.map((loc) => (
                    <option key={loc} value={loc}>
                      {t.serviceDesk.locations[loc]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-primary mb-1">
                {t.serviceDesk.create.categoryLabel}
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ServiceDeskCategory)}
                className="w-full min-w-0 max-w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {t.serviceDesk.categories[cat]}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0">
              <label className="block text-xs font-semibold text-primary mb-1">
                {t.serviceDesk.create.locationDetailLabel}
              </label>
              <input
                type="text"
                value={locationDetail}
                onChange={(e) => setLocationDetail(e.target.value)}
                placeholder={t.serviceDesk.create.locationDetailPlaceholder}
                className="w-full min-w-0 px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary focus:outline-none focus:border-accent"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-primary mb-1">
              {t.serviceDesk.create.titleLabel}
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t.serviceDesk.create.titlePlaceholder}
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary focus:outline-none focus:border-accent"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-primary mb-1">
              {t.serviceDesk.create.descriptionLabel}
            </label>
            <textarea
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t.serviceDesk.create.descriptionPlaceholder}
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary focus:outline-none focus:border-accent"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-primary mb-1.5">
              {t.serviceDesk.create.priorityLabel}
            </label>
            <div className="flex flex-wrap gap-2">
              {(['NORMAL', 'URGENT'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPriority(p)}
                  className={`px-3.5 py-2 rounded-xl border text-xs font-semibold cursor-pointer abr1-touch-chip ${
                    priority === p
                      ? p === 'URGENT'
                        ? 'border-danger bg-danger-surface text-danger'
                        : 'border-accent bg-accent-surface text-primary'
                      : 'border-outline bg-surface text-on-surface-muted'
                  }`}
                >
                  {t.serviceDesk.priorities[p]}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-outline bg-surface p-3.5 space-y-3 text-xs min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <Paperclip className="w-4 h-4 text-secondary shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="font-semibold text-primary">
                    {t.serviceDesk.attachments.createAttachTitle}
                  </div>
                  <p className="text-[11px] text-on-surface-muted mt-0.5 break-words">
                    {t.serviceDesk.attachments.createAttachSub} · {t.serviceDesk.attachments.limitsHint}
                  </p>
                </div>
              </div>

              <div className="shrink-0">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={ALLOWED_ATTACHMENT_ACCEPT}
                  onChange={handleQueueFilesSelected}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={queuedFiles.length >= MAX_CLIENT_ATTACHMENTS}
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-xl border border-outline bg-surface-card hover:bg-accent-surface disabled:opacity-55 text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed abr1-touch-chip"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {t.serviceDesk.attachments.selectFilesBtn}
                </button>
              </div>
            </div>

            {attachmentError && (
              <div className="p-2.5 rounded-lg bg-danger-surface text-danger text-xs flex items-center gap-2">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span className="min-w-0 break-words">{attachmentError}</span>
              </div>
            )}

            {queuedFiles.length > 0 && (
              <div className="space-y-1.5 min-w-0">
                <div className="text-[11px] font-semibold text-on-surface-muted">
                  {format(t.serviceDesk.attachments.queuedCount, {
                    count: formatNumber(queuedFiles.length),
                  })}
                </div>
                {queuedFiles.map((item) => (
                  <div
                    key={item.localId}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border border-outline bg-surface-card min-w-0"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      {item.file.type === 'application/pdf' ? (
                        <FileText className="w-3.5 h-3.5 text-secondary shrink-0" />
                      ) : (
                        <ImageIcon className="w-3.5 h-3.5 text-secondary shrink-0" />
                      )}
                      <span className="font-medium text-primary truncate min-w-0">
                        <bdi dir="ltr">{item.file.name}</bdi>
                      </span>
                      <span className="text-[11px] text-on-surface-muted shrink-0">
                        <bdi dir="ltr">{formatFileSize(item.file.size)}</bdi>
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setQueuedFiles((prev) => prev.filter((q) => q.localId !== item.localId))
                      }
                      className="text-danger hover:underline inline-flex items-center gap-1 text-[11px] font-semibold shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      {t.serviceDesk.attachments.removeQueuedBtn}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-outline bg-accent-surface/40 p-3.5 flex items-start gap-2.5 text-xs text-on-surface-muted">
            <Lock className="w-4 h-4 text-secondary shrink-0 mt-0.5" />
            <p className="leading-relaxed">{t.serviceDesk.create.privacyNote}</p>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-danger-surface text-danger text-xs font-medium flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 rounded-xl bg-primary hover:bg-secondary disabled:opacity-60 text-on-primary text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Send className="w-4 h-4" />
            {submitting ? t.serviceDesk.create.submittingBtn : t.serviceDesk.create.submitBtn}
          </button>
        </form>
      </div>

      {/* Confirmation Modal */}
      {showConfirm && (
        <div
          className="fixed inset-0 z-50 bg-primary/40 flex items-center justify-center abr1-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) setShowConfirm(false);
          }}
        >
          <div className="bg-surface-card border border-outline rounded-2xl max-w-md w-full abr1-modal-panel overflow-y-auto p-5 sm:p-6 shadow-xl space-y-4">
            <h2 className="abr1-section-title font-bold text-primary">{t.serviceDesk.create.confirmTitle}</h2>
            <p className="text-xs text-on-surface-muted">{t.serviceDesk.create.confirmSubtitle}</p>
            <div className="p-3.5 rounded-xl bg-surface border border-outline space-y-1.5 text-xs">
              <div className="font-bold text-primary break-words">{title}</div>
              <div className="text-on-surface-muted break-words">
                {format(t.serviceDesk.create.confirmMeta, {
                  category: t.serviceDesk.categories[category],
                  location: selectedLocationLabel,
                })}
              </div>
              <div className="text-on-surface-muted line-clamp-3 break-words">{description}</div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowConfirm(false)}
                className="px-4 py-2 rounded-xl border border-outline text-xs font-semibold text-primary cursor-pointer abr1-touch-chip"
              >
                {t.serviceDesk.create.editBtn}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirmSend()}
                className="px-4 py-2 rounded-xl bg-primary hover:bg-secondary disabled:opacity-60 text-on-primary text-xs font-semibold cursor-pointer abr1-touch-chip"
              >
                {submitting ? t.serviceDesk.create.submittingBtn : t.serviceDesk.create.confirmSendBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
