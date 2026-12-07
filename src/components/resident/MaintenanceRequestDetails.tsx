import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Globe,
  Lock,
  MessageSquare,
  Paperclip,
  RotateCcw,
  Send,
  ShieldAlert,
  Users,
  XCircle,
} from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import {
  getServiceDeskRequestDetail,
  patchServiceDeskRequest,
  postServiceDeskUpdate,
} from '../../services/serviceDeskApi';
import { useAbr1 } from '../../store/abr1Store';
import {
  ServiceDeskEventItem,
  ServiceDeskPriority,
  ServiceDeskRequestDetail,
  ServiceDeskStatus,
} from '../../types/abr1';
import { formatApartmentCode } from '../../utils/formatters';
import { ServiceDeskPriorityLabel, ServiceDeskStatusLabel } from '../common/StatusLabel';
import {
  MAX_CLIENT_ATTACHMENTS,
  RequestAttachmentsPanel,
} from '../common/RequestAttachmentsPanel';

export function MaintenanceRequestDetails() {
  const {
    selectedRequestId,
    setResidentRoute,
    refreshServiceDeskRequests,
    handleApiUnauthorized,
    showToast,
  } = useAbr1();

  const { t, format, formatDateTime, formatNumber } = useTranslation();

  const [detail, setDetail] = useState<ServiceDeskRequestDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorCode, setErrorCode] = useState<'none' | 'forbidden' | 'not_found' | 'other'>('none');
  const [errorMsg, setErrorMsg] = useState('');

  const [msgText, setMsgText] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);
  const [mutatingStatus, setMutatingStatus] = useState(false);

  const loadDetail = async (id: string) => {
    if (!id) {
      setLoading(false);
      setErrorCode('not_found');
      return;
    }
    setLoading(true);
    setErrorCode('none');
    setErrorMsg('');
    const res = await getServiceDeskRequestDetail(id);
    if (!res.ok) {
      if (res.status === 401) {
        setLoading(false);
        handleApiUnauthorized();
        return;
      }
      if (res.status === 403) {
        setErrorCode('forbidden');
      } else if (res.status === 404) {
        setErrorCode('not_found');
      } else {
        setErrorCode('other');
      }
      setErrorMsg(res.message);
      setLoading(false);
      return;
    }
    setDetail(res.data);
    setLoading(false);
  };

  const refreshDetailSilently = useCallback(async (id: string) => {
    if (!id) return;
    const res = await getServiceDeskRequestDetail(id);
    if (res.ok) {
      setDetail(res.data);
    } else if (res.status === 401) {
      handleApiUnauthorized();
    }
  }, [handleApiUnauthorized]);

  const handleAttachmentCountChange = useCallback((newCount: number) => {
    setDetail((prev) =>
      prev && prev.request.attachmentCount !== newCount
        ? { ...prev, request: { ...prev.request, attachmentCount: newCount } }
        : prev
    );
  }, []);

  const handleAttachmentMutated = useCallback(() => {
    if (!selectedRequestId) return;
    void refreshDetailSilently(selectedRequestId);
    void refreshServiceDeskRequests();
  }, [selectedRequestId, refreshDetailSilently, refreshServiceDeskRequests]);

  useEffect(() => {
    void loadDetail(selectedRequestId);
  }, [selectedRequestId]);

  const formatEventValue = (ev: ServiceDeskEventItem): string => {
    if (ev.eventType === 'STATUS_CHANGED' || ev.eventType === 'RESOLVED' || ev.eventType === 'CLOSED' || ev.eventType === 'CANCELLED') {
      const fromLabel = ev.fromValue && ev.fromValue in t.serviceDesk.statuses
        ? t.serviceDesk.statuses[ev.fromValue as ServiceDeskStatus]
        : ev.fromValue;
      const toLabel = ev.toValue && ev.toValue in t.serviceDesk.statuses
        ? t.serviceDesk.statuses[ev.toValue as ServiceDeskStatus]
        : ev.toValue;
      if (fromLabel && toLabel) return `${fromLabel} → ${toLabel}`;
      return toLabel ?? '';
    }
    if (ev.eventType === 'PRIORITY_CHANGED') {
      const fromLabel = ev.fromValue && ev.fromValue in t.serviceDesk.priorities
        ? t.serviceDesk.priorities[ev.fromValue as ServiceDeskPriority]
        : ev.fromValue;
      const toLabel = ev.toValue && ev.toValue in t.serviceDesk.priorities
        ? t.serviceDesk.priorities[ev.toValue as ServiceDeskPriority]
        : ev.toValue;
      if (fromLabel && toLabel) return `${fromLabel} → ${toLabel}`;
      return toLabel ?? '';
    }
    if (ev.eventType === 'VISIBILITY_CHANGED') {
      const toLabel =
        ev.toValue === 'COMPLEX_OPERATIONAL_FEED'
          ? t.serviceDesk.management.visibilityPublicFeed
          : t.serviceDesk.management.visibilityPrivate;
      return toLabel;
    }
    return '';
  };

  const handleSendUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !msgText.trim()) return;
    setSendingMsg(true);
    const updateType = detail.request.permissions.isAuthor ? 'resident_followup' : 'comment';
    const res = await postServiceDeskUpdate(detail.request.id, {
      message: msgText.trim(),
      updateType,
    });
    setSendingMsg(false);
    if (!res.ok) {
      if (res.status === 401) {
        handleApiUnauthorized();
        return;
      }
      showToast(res.message || t.serviceDesk.management.errorActionFailed);
      return;
    }
    setMsgText('');
    showToast(t.serviceDesk.toasts.updatePosted);
    await loadDetail(detail.request.id);
  };

  const handleAuthorTransition = async (nextStatus: ServiceDeskStatus, toastMsg: string) => {
    if (!detail) return;
    setMutatingStatus(true);
    const res = await patchServiceDeskRequest(detail.request.id, { status: nextStatus });
    setMutatingStatus(false);
    if (!res.ok) {
      if (res.status === 401) {
        handleApiUnauthorized();
        return;
      }
      showToast(res.message || t.serviceDesk.management.errorActionFailed);
      return;
    }
    showToast(toastMsg);
    await loadDetail(detail.request.id);
    void refreshServiceDeskRequests();
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => setResidentRoute('requests')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-secondary hover:text-primary cursor-pointer min-h-[44px]"
        >
          <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
          {t.serviceDesk.details.backToRequests}
        </button>
        <div className="bg-surface-card border border-outline rounded-2xl p-8 text-center text-xs text-on-surface-muted">
          {t.serviceDesk.details.loading}
        </div>
      </div>
    );
  }

  if (!detail || errorCode !== 'none') {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => setResidentRoute('requests')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-secondary hover:text-primary cursor-pointer min-h-[44px]"
        >
          <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
          {t.serviceDesk.details.backToRequests}
        </button>
        <div className="bg-surface-card border border-outline rounded-2xl p-8 text-center space-y-2">
          <ShieldAlert className="w-8 h-8 text-danger mx-auto" />
          <div className="text-sm font-bold text-primary">
            {errorCode === 'forbidden'
              ? t.serviceDesk.details.forbidden
              : t.serviceDesk.details.notFound}
          </div>
          {errorMsg && <p className="text-xs text-on-surface-muted">{errorMsg}</p>}
        </div>
      </div>
    );
  }

  const req = detail.request;
  const isClosedOrCancelled = req.status === 'CLOSED' || req.status === 'CANCELLED';
  const canAuthorCancel =
    req.permissions.isAuthor && (req.status === 'NEW' || req.status === 'ACCEPTED');
  const canAuthorResolveChoice = req.permissions.isAuthor && req.status === 'RESOLVED';

  const blockLabel =
    req.block === 'A'
      ? t.serviceDesk.locations.blockA
      : req.block === 'B'
      ? t.serviceDesk.locations.blockB
      : t.serviceDesk.locations.common;

  return (
    <div className="space-y-5 min-w-0">
      <button
        type="button"
        onClick={() => setResidentRoute('requests')}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-secondary hover:text-primary cursor-pointer min-h-[44px]"
      >
        <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
        {t.serviceDesk.details.backToRequests}
      </button>

      {/* Author Resolution Confirmation Banner */}
      {canAuthorResolveChoice && (
        <div className="bg-success-surface border border-success/30 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-primary">
              {t.serviceDesk.details.resolvedBannerTitle}
            </h2>
            <p className="text-xs text-on-surface-muted mt-0.5">
              {req.resolutionSummary ?? t.serviceDesk.details.resolvedBannerSub}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={mutatingStatus}
              onClick={() =>
                void handleAuthorTransition('CLOSED', t.serviceDesk.toasts.closedByAuthor)
              }
              className="px-3.5 py-2 rounded-xl bg-success text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 abr1-touch-chip"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {t.serviceDesk.details.confirmCloseBtn}
            </button>
            <button
              type="button"
              disabled={mutatingStatus}
              onClick={() =>
                void handleAuthorTransition('IN_PROGRESS', t.serviceDesk.toasts.reopenedByAuthor)
              }
              className="px-3.5 py-2 rounded-xl border border-outline bg-surface-card text-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 abr1-touch-chip"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {t.serviceDesk.details.reopenBtn}
            </button>
          </div>
        </div>
      )}

      {/* Main Summary Card */}
      <div className="bg-surface-card border border-outline rounded-2xl p-4 sm:p-6 space-y-4 min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-on-surface-muted">
              <span className="font-bold text-secondary tabular-nums">
                <bdi dir="ltr">{req.requestCode}</bdi>
              </span>
              <span>·</span>
              <span>{t.serviceDesk.categories[req.category]}</span>
              <span>·</span>
              <span>
                {req.apartmentId ? (
                  <>
                    {t.common.aptShort}{' '}
                    <bdi dir="ltr">
                      {formatApartmentCode(req.apartmentId, req.apartmentBlock, req.apartmentUnitNumber)}
                    </bdi>
                  </>
                ) : (
                  t.serviceDesk.locations[req.locationArea]
                )}
              </span>
            </div>
            <h1 className="abr1-page-title font-bold text-primary mt-1 break-words">{req.title}</h1>
          </div>
          <ServiceDeskStatusLabel status={req.status} />
        </div>

        {/* Privacy Notice Banner */}
        <div
          className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
            req.isSensitive
              ? 'bg-warning-surface/60 border-warning-text/20 text-warning-text'
              : req.visibilityScope === 'COMPLEX_OPERATIONAL_FEED'
              ? 'bg-success-surface/60 border-success/20 text-success'
              : 'bg-surface border-outline text-on-surface-muted'
          }`}
        >
          {req.visibilityScope === 'COMPLEX_OPERATIONAL_FEED' && !req.isSensitive ? (
            <Globe className="w-4 h-4 shrink-0" />
          ) : (
            <Lock className="w-4 h-4 shrink-0" />
          )}
          <span className="min-w-0 break-words">
            {req.isSensitive
              ? t.serviceDesk.details.sensitiveProtectedNotice
              : req.visibilityScope === 'COMPLEX_OPERATIONAL_FEED'
              ? t.serviceDesk.details.publicFeedNotice
              : t.serviceDesk.details.privateOnlyNotice}
          </span>
        </div>

        <p className="text-sm text-on-surface leading-relaxed whitespace-pre-line break-words">
          {req.description}
        </p>

        {req.resolutionSummary && (
          <div className="p-3.5 rounded-xl bg-success-surface/40 border border-success/20 text-xs min-w-0">
            <div className="font-bold text-primary">{t.serviceDesk.details.resolutionSummaryTitle}</div>
            <p className="text-on-surface mt-1 break-words">{req.resolutionSummary}</p>
          </div>
        )}

        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-outline text-xs">
          <div className="min-w-0">
            <div className="text-on-surface-muted">{t.serviceDesk.details.createdAtLabel}</div>
            <div className="font-semibold text-primary mt-0.5 tabular-nums break-words">
              {formatDateTime(req.createdAt)}
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-on-surface-muted">{t.serviceDesk.details.priorityLabel}</div>
            <div className="mt-0.5">
              <ServiceDeskPriorityLabel priority={req.priority} />
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-on-surface-muted">{t.serviceDesk.details.assigneeLabel}</div>
            <div className="font-semibold text-primary mt-0.5 break-words">
              {req.assignedName ?? t.serviceDesk.resident.unassignedLabel}
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-on-surface-muted">{t.serviceDesk.details.blockLabel}</div>
            <div className="font-semibold text-primary mt-0.5 break-words">
              {blockLabel}
              {req.locationDetail ? ` · ${req.locationDetail}` : ''}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-outline">
          <div className="flex items-center gap-2 text-xs text-on-surface-muted">
            <Paperclip className="w-3.5 h-3.5 text-secondary" />
            <span>
              {t.serviceDesk.attachments.title}:{' '}
              {format(t.serviceDesk.attachments.countLabel, {
                count: formatNumber(req.attachmentCount),
                max: formatNumber(MAX_CLIENT_ATTACHMENTS),
              })}
            </span>
          </div>

          {canAuthorCancel && (
            <button
              type="button"
              disabled={mutatingStatus}
              onClick={() =>
                void handleAuthorTransition('CANCELLED', t.serviceDesk.toasts.cancelledByAuthor)
              }
              className="px-3 py-1.5 rounded-xl border border-danger/30 text-danger hover:bg-danger-surface text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 abr1-touch-chip"
            >
              <XCircle className="w-3.5 h-3.5" />
              {t.serviceDesk.details.cancelRequestBtn}
            </button>
          )}
        </div>
      </div>

      {/* Private R2 File & Photo Attachments */}
      <RequestAttachmentsPanel
        requestId={req.id}
        requestStatus={req.status}
        canManageAttachments={Boolean(
          req.permissions.canManageAttachments ??
            (req.permissions.isManager ||
              req.permissions.isAuthor ||
              req.permissions.isAssignedStaff)
        )}
        onCountChange={handleAttachmentCountChange}
        onMutated={handleAttachmentMutated}
      />

      {/* Explicit Shared Participants */}
      <section className="bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 min-w-0">
        <h2 className="text-sm font-bold text-primary flex items-center gap-2 mb-3">
          <Users className="w-4 h-4 text-secondary" />
          {t.serviceDesk.details.participantsTitle}
        </h2>
        {detail.participants.length === 0 ? (
          <p className="text-xs text-on-surface-muted">{t.serviceDesk.details.noParticipants}</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {detail.participants.map((p) => (
              <span
                key={p.personId}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-surface border border-outline text-xs font-semibold text-primary"
              >
                {p.legalOriginalName}
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Updates Thread + Immutable Events */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-w-0">
        {/* Updates */}
        <section className="lg:col-span-7 bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 flex flex-col justify-between space-y-4 min-w-0">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-primary flex items-center gap-2 mb-4">
              <MessageSquare className="w-4 h-4 text-accent shrink-0" />
              {t.serviceDesk.details.updatesTitle}
            </h2>
            {detail.updates.length === 0 ? (
              <p className="text-xs text-on-surface-muted">{t.serviceDesk.details.noUpdates}</p>
            ) : (
              <div className="space-y-3">
                {detail.updates.map((u) => (
                  <div
                    key={u.id}
                    className="p-3.5 rounded-xl bg-surface border border-outline text-xs space-y-1.5 min-w-0"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-on-surface-muted">
                      <span className="font-bold text-primary break-words">
                        {u.authorName} · {t.serviceDesk.updateTypes[u.updateType]}
                      </span>
                      <span className="tabular-nums shrink-0">{formatDateTime(u.createdAt)}</span>
                    </div>
                    <p className="text-xs sm:text-sm text-on-surface leading-relaxed whitespace-pre-line break-words">
                      {u.message}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {isClosedOrCancelled ? (
            <div className="p-3 rounded-xl bg-surface border border-outline text-xs text-on-surface-muted flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {t.serviceDesk.details.closedThreadNotice}
            </div>
          ) : (
            <form onSubmit={handleSendUpdate} className="pt-3 border-t border-outline flex flex-col sm:flex-row gap-2 min-w-0">
              <input
                type="text"
                value={msgText}
                onChange={(e) => setMsgText(e.target.value)}
                placeholder={t.serviceDesk.details.updatePlaceholder}
                className="w-full min-w-0 sm:flex-1 px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-xs sm:text-sm text-primary focus:outline-none focus:border-accent"
              />
              <button
                type="submit"
                disabled={sendingMsg || !msgText.trim()}
                className="w-full sm:w-auto justify-center shrink-0 px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary disabled:opacity-60 text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer abr1-touch-chip"
              >
                <Send className="w-3.5 h-3.5 shrink-0" />
                {sendingMsg ? t.serviceDesk.details.sendingBtn : t.serviceDesk.details.sendUpdateBtn}
              </button>
            </form>
          )}
        </section>

        {/* Immutable Event Log */}
        <section className="lg:col-span-5 bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 min-w-0">
          <h2 className="text-sm font-bold text-primary flex items-center gap-2 mb-4">
            <Clock className="w-4 h-4 text-secondary" />
            {t.serviceDesk.details.historyTitle}
          </h2>
          {detail.events.length === 0 ? (
            <p className="text-xs text-on-surface-muted">{t.serviceDesk.details.noHistory}</p>
          ) : (
            <ol className="space-y-3">
              {detail.events.map((ev) => {
                const detailVal = formatEventValue(ev);
                return (
                  <li key={ev.id} className="flex items-start gap-3">
                    <span className="mt-1 w-2.5 h-2.5 rounded-full bg-accent shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-primary">
                        {t.serviceDesk.eventTypes[ev.eventType]}
                      </div>
                      {detailVal && (
                        <div className="text-[11px] text-secondary font-medium mt-0.5">
                          {detailVal}
                        </div>
                      )}
                      <div className="text-[11px] text-on-surface-muted mt-0.5 tabular-nums">
                        {ev.actorName ? `${ev.actorName} · ` : ''}
                        {formatDateTime(ev.createdAt)}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}
