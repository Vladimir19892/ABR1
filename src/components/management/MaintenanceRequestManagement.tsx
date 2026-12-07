import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Clock,
  Globe,
  Lock,
  MessageSquare,
  Send,
  ShieldAlert,
  UserPlus,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import {
  addServiceDeskParticipant,
  AdminPersonSummary,
  assignServiceDeskStaff,
  createServiceDeskInternalNote,
  getServiceDeskRequestDetail,
  listPeopleForManager,
  listServiceDeskInternalNotes,
  listServiceDeskStaff,
  patchServiceDeskRequest,
  postServiceDeskUpdate,
  removeServiceDeskParticipant,
} from '../../services/serviceDeskApi';
import { useAbr1 } from '../../store/abr1Store';
import {
  ServiceDeskEventItem,
  ServiceDeskInternalNoteItem,
  ServiceDeskPriority,
  ServiceDeskRequestDetail,
  ServiceDeskStaffMember,
  ServiceDeskStatus,
  ServiceDeskUpdateType,
  ServiceDeskVisibilityScope,
} from '../../types/abr1';
import { formatApartmentCode } from '../../utils/formatters';
import { ServiceDeskPriorityLabel, ServiceDeskStatusLabel } from '../common/StatusLabel';
import { RequestAttachmentsPanel } from '../common/RequestAttachmentsPanel';

const MANAGER_TRANSITIONS: Record<ServiceDeskStatus, ServiceDeskStatus[]> = {
  NEW: ['ACCEPTED', 'IN_PROGRESS', 'CANCELLED'],
  ACCEPTED: ['IN_PROGRESS', 'WAITING', 'CANCELLED'],
  IN_PROGRESS: ['WAITING', 'RESOLVED', 'CANCELLED'],
  WAITING: ['IN_PROGRESS', 'RESOLVED', 'CANCELLED'],
  RESOLVED: ['CLOSED', 'IN_PROGRESS'],
  CLOSED: [],
  CANCELLED: [],
};

const STAFF_TRANSITIONS: Record<ServiceDeskStatus, ServiceDeskStatus[]> = {
  NEW: [],
  ACCEPTED: ['IN_PROGRESS', 'WAITING'],
  IN_PROGRESS: ['WAITING', 'RESOLVED'],
  WAITING: ['IN_PROGRESS', 'RESOLVED'],
  RESOLVED: [],
  CLOSED: [],
  CANCELLED: [],
};

const PRIORITIES: ServiceDeskPriority[] = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];

export function MaintenanceRequestManagement() {
  const {
    authUser,
    selectedRequestId,
    setManagementRoute,
    refreshServiceDeskRequests,
    handleApiUnauthorized,
    showToast,
  } = useAbr1();

  const { t, format, formatDateTime } = useTranslation();

  const isManager = Boolean(authUser?.roles.includes('MANAGER'));

  const [detail, setDetail] = useState<ServiceDeskRequestDetail | null>(null);
  const [internalNotes, setInternalNotes] = useState<ServiceDeskInternalNoteItem[]>([]);
  const [staffList, setStaffList] = useState<ServiceDeskStaffMember[]>([]);
  const [peopleList, setPeopleList] = useState<AdminPersonSummary[]>([]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [nextStatus, setNextStatus] = useState<ServiceDeskStatus>('IN_PROGRESS');
  const [resolutionSummary, setResolutionSummary] = useState('');
  const [nextPriority, setNextPriority] = useState<ServiceDeskPriority>('NORMAL');
  const [nextAssigneeId, setNextAssigneeId] = useState('');
  const [participantPersonId, setParticipantPersonId] = useState('');

  const [visibilityScope, setVisibilityScope] = useState<ServiceDeskVisibilityScope>('PRIVATE');
  const [publicSummary, setPublicSummary] = useState('');

  const [updateType, setUpdateType] = useState<ServiceDeskUpdateType>('work_progress');
  const [updateMsg, setUpdateMsg] = useState('');
  const [noteText, setNoteText] = useState('');

  const syncFormState = (d: ServiceDeskRequestDetail) => {
    const allowed = (isManager ? MANAGER_TRANSITIONS : STAFF_TRANSITIONS)[d.request.status] ?? [];
    setNextStatus(allowed[0] ?? d.request.status);
    setResolutionSummary(d.request.resolutionSummary ?? '');
    setNextPriority(d.request.priority);
    setNextAssigneeId(d.request.assignedPersonId ?? '');
    setVisibilityScope(d.request.visibilityScope);
    setPublicSummary(d.request.publicSummary ?? '');
  };

  const loadAll = async (id: string) => {
    if (!id) {
      setLoading(false);
      setLoadError(t.serviceDesk.details.notFound);
      return;
    }
    setLoading(true);
    setLoadError(null);

    const detailRes = await getServiceDeskRequestDetail(id);
    if (!detailRes.ok) {
      if (detailRes.status === 401) {
        setLoading(false);
        handleApiUnauthorized();
        return;
      }
      setLoadError(detailRes.message || t.serviceDesk.details.notFound);
      setLoading(false);
      return;
    }

    setDetail(detailRes.data);
    syncFormState(detailRes.data);

    if (isManager) {
      const [notesRes, staffRes, peopleRes] = await Promise.all([
        listServiceDeskInternalNotes(id),
        listServiceDeskStaff(),
        listPeopleForManager(),
      ]);
      if (notesRes.ok) setInternalNotes(notesRes.data.notes);
      if (staffRes.ok) setStaffList(staffRes.data.staff);
      if (peopleRes.ok) setPeopleList(peopleRes.data.people);
    }

    setLoading(false);
  };

  const refreshDetailSilently = useCallback(async (id: string) => {
    if (!id) return;
    const res = await getServiceDeskRequestDetail(id);
    if (res.ok) {
      setDetail(res.data);
      syncFormState(res.data);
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
    void loadAll(selectedRequestId);
  }, [selectedRequestId, isManager]);

  const availableStatuses = useMemo(() => {
    if (!detail) return [];
    return (isManager ? MANAGER_TRANSITIONS : STAFF_TRANSITIONS)[detail.request.status] ?? [];
  }, [detail, isManager]);

  const addablePeople = useMemo(() => {
    if (!detail) return [];
    const existingIds = new Set([
      detail.request.authorPersonId,
      ...detail.participants.map((p) => p.personId),
    ]);
    return peopleList.filter((p) => !existingIds.has(p.personId));
  }, [detail, peopleList]);

  const formatEventValue = (ev: ServiceDeskEventItem): string => {
    if (
      ev.eventType === 'STATUS_CHANGED' ||
      ev.eventType === 'RESOLVED' ||
      ev.eventType === 'CLOSED' ||
      ev.eventType === 'CANCELLED'
    ) {
      const fromLabel =
        ev.fromValue && ev.fromValue in t.serviceDesk.statuses
          ? t.serviceDesk.statuses[ev.fromValue as ServiceDeskStatus]
          : ev.fromValue;
      const toLabel =
        ev.toValue && ev.toValue in t.serviceDesk.statuses
          ? t.serviceDesk.statuses[ev.toValue as ServiceDeskStatus]
          : ev.toValue;
      if (fromLabel && toLabel) return `${fromLabel} → ${toLabel}`;
      return toLabel ?? '';
    }
    if (ev.eventType === 'PRIORITY_CHANGED') {
      const fromLabel =
        ev.fromValue && ev.fromValue in t.serviceDesk.priorities
          ? t.serviceDesk.priorities[ev.fromValue as ServiceDeskPriority]
          : ev.fromValue;
      const toLabel =
        ev.toValue && ev.toValue in t.serviceDesk.priorities
          ? t.serviceDesk.priorities[ev.toValue as ServiceDeskPriority]
          : ev.toValue;
      if (fromLabel && toLabel) return `${fromLabel} → ${toLabel}`;
      return toLabel ?? '';
    }
    if (ev.eventType === 'VISIBILITY_CHANGED') {
      return ev.toValue === 'COMPLEX_OPERATIONAL_FEED'
        ? t.serviceDesk.management.visibilityPublicFeed
        : t.serviceDesk.management.visibilityPrivate;
    }
    return '';
  };

  const handleStatusUpdate = async () => {
    if (!detail || !availableStatuses.includes(nextStatus)) return;
    setBusy(true);
    setActionError(null);
    const res = await patchServiceDeskRequest(detail.request.id, {
      status: nextStatus,
      resolutionSummary: resolutionSummary.trim() || undefined,
    });
    setBusy(false);
    if (!res.ok) {
      if (res.status === 401) return handleApiUnauthorized();
      setActionError(res.message || t.serviceDesk.management.errorActionFailed);
      return;
    }
    showToast(
      format(t.serviceDesk.toasts.statusChanged, {
        status: t.serviceDesk.statuses[nextStatus],
      })
    );
    await loadAll(detail.request.id);
    void refreshServiceDeskRequests();
  };

  const handlePriorityUpdate = async () => {
    if (!detail || !isManager) return;
    setBusy(true);
    setActionError(null);
    const res = await patchServiceDeskRequest(detail.request.id, { priority: nextPriority });
    setBusy(false);
    if (!res.ok) {
      if (res.status === 401) return handleApiUnauthorized();
      setActionError(res.message || t.serviceDesk.management.errorActionFailed);
      return;
    }
    showToast(
      format(t.serviceDesk.toasts.priorityChanged, {
        priority: t.serviceDesk.priorities[nextPriority],
      })
    );
    await loadAll(detail.request.id);
    void refreshServiceDeskRequests();
  };

  const handleAssign = async () => {
    if (!detail || !isManager) return;
    setBusy(true);
    setActionError(null);
    const res = await assignServiceDeskStaff(
      detail.request.id,
      nextAssigneeId ? nextAssigneeId : null
    );
    setBusy(false);
    if (!res.ok) {
      if (res.status === 401) return handleApiUnauthorized();
      setActionError(res.message || t.serviceDesk.management.errorActionFailed);
      return;
    }
    const staffMember = staffList.find((s) => s.personId === nextAssigneeId);
    showToast(
      staffMember
        ? format(t.serviceDesk.toasts.assigned, { name: staffMember.legalOriginalName })
        : t.serviceDesk.toasts.unassigned
    );
    await loadAll(detail.request.id);
    void refreshServiceDeskRequests();
  };

  const handleAddParticipant = async () => {
    if (!detail || !isManager || !participantPersonId) return;
    setBusy(true);
    setActionError(null);
    const res = await addServiceDeskParticipant(detail.request.id, participantPersonId);
    setBusy(false);
    if (!res.ok) {
      if (res.status === 401) return handleApiUnauthorized();
      setActionError(res.message || t.serviceDesk.management.errorActionFailed);
      return;
    }
    setParticipantPersonId('');
    showToast(t.serviceDesk.toasts.participantAdded);
    await loadAll(detail.request.id);
  };

  const handleRemoveParticipant = async (personId: string) => {
    if (!detail || !isManager) return;
    setBusy(true);
    setActionError(null);
    const res = await removeServiceDeskParticipant(detail.request.id, personId);
    setBusy(false);
    if (!res.ok) {
      if (res.status === 401) return handleApiUnauthorized();
      setActionError(res.message || t.serviceDesk.management.errorActionFailed);
      return;
    }
    showToast(t.serviceDesk.toasts.participantRemoved);
    await loadAll(detail.request.id);
  };

  const handleGenerateSafeSummary = () => {
    if (!detail) return;
    const req = detail.request;
    const cat = t.serviceDesk.categories[req.category];
    const blockTxt =
      req.block === 'A'
        ? t.serviceDesk.locations.blockA
        : req.block === 'B'
        ? t.serviceDesk.locations.blockB
        : t.serviceDesk.locations.common;
    const areaTxt =
      req.locationArea === 'apartment'
        ? t.serviceDesk.locations.block_infrastructure
        : t.serviceDesk.locations[req.locationArea];
    const stTxt = t.serviceDesk.statuses[req.status];
    setPublicSummary(`${cat} — ${blockTxt} (${areaTxt}): ${stTxt}`);
  };

  const handleSaveVisibility = async () => {
    if (!detail || !isManager) return;
    setBusy(true);
    setActionError(null);
    const res = await patchServiceDeskRequest(detail.request.id, {
      visibilityScope,
      publicSummary: publicSummary.trim() ? publicSummary.trim() : null,
    });
    setBusy(false);
    if (!res.ok) {
      if (res.status === 401) return handleApiUnauthorized();
      setActionError(res.message || t.serviceDesk.management.errorActionFailed);
      return;
    }
    showToast(t.serviceDesk.toasts.visibilityUpdated);
    await loadAll(detail.request.id);
    void refreshServiceDeskRequests();
  };

  const handlePostUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !updateMsg.trim()) return;
    setBusy(true);
    setActionError(null);
    const res = await postServiceDeskUpdate(detail.request.id, {
      message: updateMsg.trim(),
      updateType,
    });
    setBusy(false);
    if (!res.ok) {
      if (res.status === 401) return handleApiUnauthorized();
      setActionError(res.message || t.serviceDesk.management.errorActionFailed);
      return;
    }
    setUpdateMsg('');
    showToast(t.serviceDesk.toasts.updatePosted);
    await loadAll(detail.request.id);
  };

  const handleSaveInternalNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !isManager || !noteText.trim()) return;
    setBusy(true);
    setActionError(null);
    const res = await createServiceDeskInternalNote(detail.request.id, noteText.trim());
    setBusy(false);
    if (!res.ok) {
      if (res.status === 401) return handleApiUnauthorized();
      setActionError(res.message || t.serviceDesk.management.errorActionFailed);
      return;
    }
    setNoteText('');
    showToast(t.serviceDesk.toasts.internalNoteSaved);
    await loadAll(detail.request.id);
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => setManagementRoute('maintenance')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-secondary hover:text-primary cursor-pointer min-h-[44px]"
        >
          <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
          {t.serviceDesk.management.backToDesk}
        </button>
        <div className="bg-surface-card border border-outline rounded-2xl p-8 text-center text-xs text-on-surface-muted">
          {t.serviceDesk.details.loading}
        </div>
      </div>
    );
  }

  if (!detail || loadError) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => setManagementRoute('maintenance')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-secondary hover:text-primary cursor-pointer min-h-[44px]"
        >
          <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
          {t.serviceDesk.management.backToDesk}
        </button>
        <div className="bg-surface-card border border-outline rounded-2xl p-8 text-center space-y-2">
          <ShieldAlert className="w-8 h-8 text-danger mx-auto" />
          <div className="text-sm font-bold text-primary">{loadError ?? t.serviceDesk.details.notFound}</div>
        </div>
      </div>
    );
  }

  const req = detail.request;
  const isClosedOrCancelled = req.status === 'CLOSED' || req.status === 'CANCELLED';

  return (
    <div className="space-y-5 min-w-0">
      <button
        type="button"
        onClick={() => setManagementRoute('maintenance')}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-secondary hover:text-primary cursor-pointer min-h-[44px]"
      >
        <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
        {t.serviceDesk.management.backToDesk}
      </button>

      {actionError && (
        <div className="p-3.5 rounded-xl bg-danger-surface text-danger text-xs font-semibold flex items-start gap-2 min-w-0">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="min-w-0 break-words">{actionError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start min-w-0">
        {/* Left column: Request Details, Updates & History */}
        <div className="lg:col-span-7 space-y-5 min-w-0">
          <div className="bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 space-y-4 min-w-0">
            <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-on-surface-muted">
                  <span className="font-bold text-secondary tabular-nums">
                    <bdi dir="ltr">{req.requestCode}</bdi>
                  </span>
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
                  <span>·</span>
                  <span className="break-words">{req.authorName}</span>
                </div>
                <h1 className="abr1-page-title font-bold text-primary mt-1 break-words">{req.title}</h1>
              </div>
              <ServiceDeskStatusLabel status={req.status} />
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs text-on-surface-muted">
              <span>{t.serviceDesk.categories[req.category]}</span>
              <span>·</span>
              <ServiceDeskPriorityLabel priority={req.priority} />
              <span>·</span>
              <span className="tabular-nums">{formatDateTime(req.createdAt)}</span>
            </div>

            <p className="text-sm text-on-surface leading-relaxed whitespace-pre-line break-words">
              {req.description}
            </p>

            {req.locationDetail && (
              <div className="text-xs text-on-surface-muted break-words">
                <span className="font-semibold text-primary">{t.serviceDesk.details.locationDetailLabel}: </span>
                {req.locationDetail}
              </div>
            )}

            {req.isSensitive && (
              <div className="p-3 rounded-xl bg-warning-surface/60 border border-warning-text/20 text-xs text-warning-text flex items-start gap-2 min-w-0">
                <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="min-w-0 break-words">{t.serviceDesk.details.sensitiveProtectedNotice}</span>
              </div>
            )}
          </div>

          {/* Private R2 File & Photo Attachments */}
          <RequestAttachmentsPanel
            requestId={req.id}
            requestStatus={req.status}
            canManageAttachments={Boolean(
              req.permissions.canManageAttachments ??
                (isManager || req.permissions.isAuthor || req.permissions.isAssignedStaff)
            )}
            onCountChange={handleAttachmentCountChange}
            onMutated={handleAttachmentMutated}
          />

          {/* Official Updates Thread */}
          <div className="bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 space-y-4 min-w-0">
            <div>
              <h2 className="text-sm font-bold text-primary flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-accent shrink-0" />
                {t.serviceDesk.details.updatesTitle}
              </h2>
            </div>

            <div className="space-y-3">
              {detail.updates.length === 0 ? (
                <p className="text-xs text-on-surface-muted">{t.serviceDesk.details.noUpdates}</p>
              ) : (
                detail.updates.map((u) => (
                  <div key={u.id} className="p-3 rounded-xl bg-surface border border-outline text-xs space-y-1 min-w-0">
                    <div className="flex flex-wrap justify-between gap-2 text-[11px] text-on-surface-muted">
                      <span className="font-bold text-primary break-words">
                        {u.authorName} · {t.serviceDesk.updateTypes[u.updateType]}
                      </span>
                      <span className="tabular-nums shrink-0">{formatDateTime(u.createdAt)}</span>
                    </div>
                    <p className="text-on-surface whitespace-pre-line break-words">{u.message}</p>
                  </div>
                ))
              )}
            </div>

            {isClosedOrCancelled ? (
              <div className="p-3 rounded-xl bg-surface border border-outline text-xs text-on-surface-muted">
                {t.serviceDesk.details.closedThreadNotice}
              </div>
            ) : (
              <form onSubmit={handlePostUpdate} className="space-y-2.5 pt-2 border-t border-outline min-w-0">
                <div className="min-w-0">
                  <label className="block text-[11px] font-semibold text-on-surface-muted mb-1">
                    {t.serviceDesk.management.postUpdateTypeLabel}
                  </label>
                  <select
                    value={updateType}
                    onChange={(e) => setUpdateType(e.target.value as ServiceDeskUpdateType)}
                    className="w-full min-w-0 px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary"
                  >
                    <option value="work_progress">{t.serviceDesk.updateTypes.work_progress}</option>
                    <option value="comment">{t.serviceDesk.updateTypes.comment}</option>
                    <option value="resolution_note">{t.serviceDesk.updateTypes.resolution_note}</option>
                  </select>
                </div>
                <div className="flex flex-col sm:flex-row gap-2 min-w-0">
                  <input
                    type="text"
                    value={updateMsg}
                    onChange={(e) => setUpdateMsg(e.target.value)}
                    placeholder={t.serviceDesk.management.postUpdatePlaceholder}
                    className="w-full min-w-0 sm:flex-1 px-3 py-2 rounded-xl border border-outline bg-surface text-xs text-primary focus:outline-none focus:border-accent"
                  />
                  <button
                    type="submit"
                    disabled={busy || !updateMsg.trim()}
                    className="w-full sm:w-auto justify-center shrink-0 px-4 py-2 rounded-xl bg-primary hover:bg-secondary disabled:opacity-60 text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer abr1-touch-chip"
                  >
                    <Send className="w-3.5 h-3.5 shrink-0" />
                    {t.serviceDesk.management.postUpdateBtn}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Immutable Event History */}
          <div className="bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 min-w-0">
            <h2 className="text-sm font-bold text-primary flex items-center gap-2 mb-3">
              <Clock className="w-4 h-4 text-secondary shrink-0" />
              {t.serviceDesk.details.historyTitle}
            </h2>
            {detail.events.length === 0 ? (
              <p className="text-xs text-on-surface-muted">{t.serviceDesk.details.noHistory}</p>
            ) : (
              <ol className="space-y-2.5">
                {detail.events.map((ev) => {
                  const detailVal = formatEventValue(ev);
                  return (
                    <li key={ev.id} className="flex items-start gap-2.5 text-xs min-w-0">
                      <span className="mt-1.5 w-2 h-2 rounded-full bg-accent shrink-0" />
                      <div className="min-w-0">
                        <span className="font-semibold text-primary">
                          {t.serviceDesk.eventTypes[ev.eventType]}
                        </span>
                        {detailVal && <span className="text-secondary ms-1.5 break-words">({detailVal})</span>}
                        <div className="text-[11px] text-on-surface-muted tabular-nums">
                          {ev.actorName ? `${ev.actorName} · ` : ''}
                          {formatDateTime(ev.createdAt)}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </div>

        {/* Right column: Role-gated controls */}
        <div className="lg:col-span-5 space-y-5 min-w-0">
          {/* Workflow Status Transition */}
          <div className="bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 space-y-3.5 min-w-0">
            <h2 className="text-sm font-bold text-primary flex items-center gap-2">
              <Wrench className="w-4 h-4 text-secondary shrink-0" />
              {t.serviceDesk.management.controlsTitle}
            </h2>

            {availableStatuses.length > 0 ? (
              <div className="space-y-2.5 min-w-0">
                <label className="block text-[11px] font-semibold text-on-surface-muted">
                  {t.serviceDesk.management.statusLabel}
                </label>
                <select
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value as ServiceDeskStatus)}
                  className="w-full min-w-0 px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary"
                >
                  {availableStatuses.map((s) => (
                    <option key={s} value={s}>
                      {t.serviceDesk.statuses[s]}
                    </option>
                  ))}
                </select>
                {(nextStatus === 'RESOLVED' || nextStatus === 'CLOSED') && (
                  <textarea
                    rows={2}
                    value={resolutionSummary}
                    onChange={(e) => setResolutionSummary(e.target.value)}
                    placeholder={t.serviceDesk.management.resolutionPlaceholder}
                    className="w-full min-w-0 px-3 py-2 rounded-xl border border-outline bg-surface text-xs text-primary focus:outline-none focus:border-accent"
                  />
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleStatusUpdate()}
                  className="w-full py-2.5 rounded-xl bg-primary hover:bg-secondary disabled:opacity-60 text-on-primary text-xs font-semibold cursor-pointer abr1-touch-chip"
                >
                  {t.serviceDesk.management.updateStatusBtn}
                </button>
              </div>
            ) : (
              <p className="text-xs text-on-surface-muted">{t.serviceDesk.details.closedThreadNotice}</p>
            )}

            {/* Manager-only Priority Control */}
            {isManager && (
              <div className="pt-3 border-t border-outline space-y-2 min-w-0">
                <label className="block text-[11px] font-semibold text-on-surface-muted">
                  {t.serviceDesk.management.priorityLabel}
                </label>
                <div className="flex flex-col sm:flex-row gap-2 min-w-0">
                  <select
                    value={nextPriority}
                    onChange={(e) => setNextPriority(e.target.value as ServiceDeskPriority)}
                    className="w-full min-w-0 sm:flex-1 px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary abr1-touch-chip"
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {t.serviceDesk.priorities[p]}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handlePriorityUpdate()}
                    className="w-full sm:w-auto justify-center shrink-0 px-3.5 py-2 rounded-xl bg-accent hover:bg-secondary disabled:opacity-60 text-white text-xs font-semibold cursor-pointer abr1-touch-chip"
                  >
                    {t.serviceDesk.management.updatePriorityBtn}
                  </button>
                </div>
              </div>
            )}

            {/* Manager-only Staff Assignment */}
            {isManager && (
              <div className="pt-3 border-t border-outline space-y-2 min-w-0">
                <label className="block text-[11px] font-semibold text-on-surface-muted">
                  {t.serviceDesk.management.assignmentTitle}
                </label>
                <div className="flex flex-col sm:flex-row gap-2 min-w-0">
                  <select
                    value={nextAssigneeId}
                    onChange={(e) => setNextAssigneeId(e.target.value)}
                    className="w-full min-w-0 sm:flex-1 px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary abr1-touch-chip"
                  >
                    <option value="">{t.serviceDesk.management.unassignedOption}</option>
                    {staffList.map((s) => (
                      <option key={s.personId} value={s.personId}>
                        {s.legalOriginalName}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleAssign()}
                    className="w-full sm:w-auto justify-center shrink-0 px-3.5 py-2 rounded-xl border border-outline bg-surface hover:bg-accent-surface disabled:opacity-60 text-primary text-xs font-semibold cursor-pointer abr1-touch-chip"
                  >
                    {t.serviceDesk.management.assignBtn}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Manager-only Explicit Participants */}
          {isManager && (
            <div className="bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 space-y-3 min-w-0">
              <h2 className="text-sm font-bold text-primary flex items-center gap-2">
                <Users className="w-4 h-4 text-secondary shrink-0" />
                {t.serviceDesk.management.participantsTitle}
              </h2>

              {detail.participants.length === 0 ? (
                <p className="text-xs text-on-surface-muted">{t.serviceDesk.details.noParticipants}</p>
              ) : (
                <div className="space-y-1.5">
                  {detail.participants.map((p) => (
                    <div
                      key={p.personId}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-surface border border-outline text-xs min-w-0"
                    >
                      <span className="font-semibold text-primary min-w-0 break-words">{p.legalOriginalName}</span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRemoveParticipant(p.personId)}
                        className="text-danger hover:underline inline-flex items-center gap-1 font-semibold cursor-pointer shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                        {t.serviceDesk.management.removeParticipantBtn}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-outline min-w-0">
                <select
                  value={participantPersonId}
                  onChange={(e) => setParticipantPersonId(e.target.value)}
                  className="w-full min-w-0 max-w-full sm:flex-1 px-3 py-2 rounded-xl border border-outline bg-surface text-xs text-primary"
                >
                  <option value="">{t.serviceDesk.management.selectPersonPlaceholder}</option>
                  {addablePeople.map((p) => (
                    <option key={p.personId} value={p.personId}>
                      {p.legalOriginalName} ({p.email ?? p.roles.join(', ')})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={busy || !participantPersonId}
                  onClick={() => void handleAddParticipant()}
                  className="w-full sm:w-auto justify-center shrink-0 px-3.5 py-2 rounded-xl bg-primary hover:bg-secondary disabled:opacity-60 text-on-primary text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  {t.serviceDesk.management.addParticipantBtn}
                </button>
              </div>
            </div>
          )}

          {/* Manager-only Operational Feed & Public Summary Controls */}
          {isManager && (
            <div className="bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 space-y-3 min-w-0">
              <h2 className="text-sm font-bold text-primary flex items-center gap-2">
                <Globe className="w-4 h-4 text-secondary shrink-0" />
                {t.serviceDesk.management.visibilityTitle}
              </h2>

              {req.isSensitive ? (
                <div className="p-3 rounded-xl bg-warning-surface/60 border border-warning-text/20 text-xs text-warning-text flex items-start gap-2 min-w-0">
                  <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="min-w-0 break-words">{t.serviceDesk.management.sensitiveLockedReason}</span>
                </div>
              ) : (
                <>
                  <div className="space-y-1.5 text-xs">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="visibilityScope"
                        checked={visibilityScope === 'PRIVATE'}
                        onChange={() => setVisibilityScope('PRIVATE')}
                      />
                      <span className="font-semibold text-primary">
                        {t.serviceDesk.management.visibilityPrivate}
                      </span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="visibilityScope"
                        checked={visibilityScope === 'COMPLEX_OPERATIONAL_FEED'}
                        onChange={() => setVisibilityScope('COMPLEX_OPERATIONAL_FEED')}
                      />
                      <span className="font-semibold text-primary">
                        {t.serviceDesk.management.visibilityPublicFeed}
                      </span>
                    </label>
                  </div>

                  {visibilityScope === 'COMPLEX_OPERATIONAL_FEED' && (
                    <div className="space-y-2 pt-1 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-[11px] font-semibold text-on-surface-muted">
                          {t.serviceDesk.management.publicSummaryLabel}
                        </label>
                        <button
                          type="button"
                          onClick={handleGenerateSafeSummary}
                          className="text-[11px] font-semibold text-secondary hover:text-primary cursor-pointer"
                        >
                          {t.serviceDesk.management.generateSafeSummaryBtn}
                        </button>
                      </div>
                      <textarea
                        rows={2}
                        value={publicSummary}
                        onChange={(e) => setPublicSummary(e.target.value)}
                        placeholder={t.serviceDesk.management.publicSummaryPlaceholder}
                        className="w-full min-w-0 px-3 py-2 rounded-xl border border-outline bg-surface text-xs text-primary focus:outline-none focus:border-accent"
                      />
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSaveVisibility()}
                    className="w-full py-2.5 rounded-xl border border-outline bg-surface hover:bg-accent-surface disabled:opacity-60 text-primary text-xs font-semibold cursor-pointer"
                  >
                    {t.serviceDesk.management.saveVisibilityBtn}
                  </button>
                </>
              )}
            </div>
          )}

          {/* Manager-only Internal Management Notes */}
          {isManager && (
            <div className="bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 space-y-3 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-primary flex items-center gap-2">
                  <Lock className="w-4 h-4 text-warning-text shrink-0" />
                  {t.serviceDesk.management.internalNotesTitle}
                </h2>
                <span className="px-2 py-0.5 rounded bg-warning-surface text-warning-text text-[10px] font-bold">
                  {t.serviceDesk.management.internalNotesBadge}
                </span>
              </div>

              <div className="space-y-2">
                {internalNotes.length === 0 ? (
                  <p className="text-xs text-on-surface-muted">{t.serviceDesk.management.noInternalNotes}</p>
                ) : (
                  internalNotes.map((n) => (
                    <div key={n.id} className="p-3 rounded-xl bg-warning-surface/50 text-xs min-w-0">
                      <div className="flex flex-wrap justify-between gap-1 text-[11px] text-on-surface-muted mb-1">
                        <span className="font-bold text-primary break-words">{n.authorName}</span>
                        <span className="tabular-nums shrink-0">{formatDateTime(n.createdAt)}</span>
                      </div>
                      <div className="text-primary whitespace-pre-line break-words">{n.note}</div>
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handleSaveInternalNote} className="space-y-2 min-w-0">
                <textarea
                  rows={2}
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder={t.serviceDesk.management.internalNotePlaceholder}
                  className="w-full min-w-0 px-3 py-2 rounded-xl border border-outline bg-surface text-xs text-primary focus:outline-none focus:border-accent"
                />
                <button
                  type="submit"
                  disabled={busy || !noteText.trim()}
                  className="w-full py-2.5 rounded-xl bg-warning hover:opacity-90 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                >
                  {t.serviceDesk.management.saveInternalNoteBtn}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
