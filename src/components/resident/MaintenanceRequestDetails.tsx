import React, { useState } from 'react';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Clock,
  FileEdit,
  RotateCcw,
  Send,
  XCircle,
} from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import { Modal } from '../common/Modal';
import { SafeImage } from '../common/SafeImage';
import { PriorityLabel, RequestStatusLabel } from '../common/StatusLabel';

export function MaintenanceRequestDetails() {
  const {
    requests,
    selectedRequestId,
    activeApartmentId,
    setResidentRoute,
    sendRequestMessage,
    addRequestPhoto,
    appendRequestDescription,
    cancelRequest,
    confirmRequestResolution,
    reopenRequest,
  } = useAbr1();

  const {
    t,
    format,
    formatDateTime,
    formatNumber,
    localizeReq,
    localizeStep,
    localizeMsg,
  } = useTranslation();

  const req =
    requests.find((r) => r.id === selectedRequestId) ??
    requests.find((r) => r.apartmentId === activeApartmentId) ??
    requests[0];

  const [msgText, setMsgText] = useState('');
  const [appendOpen, setAppendOpen] = useState(false);
  const [extraText, setExtraText] = useState('');

  if (!req) return null;

  const loc = localizeReq(req);
  const isCompletedReview = req.status === 'Выполнена';
  const canModify = req.status !== 'Закрыта' && req.status !== 'Отменена';

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!msgText.trim()) return;
    sendRequestMessage(req.id, 'resident', msgText.trim());
    setMsgText('');
  };

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <button
        type="button"
        onClick={() => setResidentRoute('requests')}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
        {t.requestDetails.backToRequests}
      </button>

      {/* Completion Confirmation Banner */}
      {isCompletedReview && (
        <div className="p-4 sm:p-5 rounded-2xl bg-success-surface border border-outline space-y-3">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-success shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-primary">
                {t.requestDetails.completedBannerTitle}
              </h2>
              {loc.completionComment && (
                <p className="text-xs text-on-surface mt-1">{loc.completionComment}</p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => confirmRequestResolution(req.id)}
              className="px-4 py-2 rounded-xl bg-success text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {t.requestDetails.confirmResolutionBtn}
            </button>
            <button
              type="button"
              onClick={() => reopenRequest(req.id)}
              className="px-4 py-2 rounded-xl bg-surface-card border border-outline text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {t.requestDetails.reopenBtn}
            </button>
          </div>
        </div>
      )}

      {/* Request Summary Card */}
      <div className="bg-surface-card border border-outline rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs text-on-surface-muted tabular-nums">
              <span className="font-mono font-bold text-primary">
                <bdi dir="ltr">{req.id}</bdi>
              </span>
              <span>·</span>
              <span>
                {format(t.requestDetails.aptShort, { apt: req.apartmentId })}
              </span>
              <span>·</span>
              <span>{loc.category}</span>
            </div>
            <h1 className="text-xl font-bold text-primary mt-1">{loc.title}</h1>
          </div>
          <RequestStatusLabel status={req.status} />
        </div>

        <p className="text-sm text-on-surface leading-relaxed">{loc.description}</p>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-outline text-xs">
          <div>
            <div className="text-on-surface-muted">{t.requestDetails.createdAt}</div>
            <div className="font-semibold text-primary mt-0.5 tabular-nums">
              {formatDateTime(req.createdAt)}
            </div>
          </div>
          <div>
            <div className="text-on-surface-muted">{t.requestDetails.priority}</div>
            <div className="mt-0.5">
              <PriorityLabel priority={req.priority} />
            </div>
          </div>
          <div>
            <div className="text-on-surface-muted">{t.requestDetails.assignee}</div>
            <div className="font-semibold text-primary mt-0.5">{loc.assignee}</div>
          </div>
          <div>
            <div className="text-on-surface-muted">{t.requestDetails.contact}</div>
            <div className="font-semibold text-primary mt-0.5">{loc.preferredContact}</div>
          </div>
        </div>

        {/* Photos */}
        {req.photos.length > 0 && (
          <div className="pt-3 border-t border-outline">
            <div className="text-xs font-semibold text-on-surface-muted mb-2">
              {t.requestDetails.photosTitle}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {req.photos.map((photo, idx) => (
                <div key={`${photo}-${idx}`} className="rounded-xl overflow-hidden border border-outline">
                  <SafeImage
                    src={photo}
                    alt={format(t.requestDetails.photoAlt, {
                      title: loc.title,
                      index: formatNumber(idx + 1),
                    })}
                    className="w-full h-32 object-cover"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Secondary resident actions */}
        {canModify && (
          <div className="pt-3 border-t border-outline flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => addRequestPhoto(req.id)}
              className="px-3 py-1.5 rounded-lg border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              {t.requestDetails.addPhotoBtn}
            </button>
            <button
              type="button"
              onClick={() => setAppendOpen(true)}
              className="px-3 py-1.5 rounded-lg border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileEdit className="w-3.5 h-3.5" />
              {t.requestDetails.appendDescriptionBtn}
            </button>
            <button
              type="button"
              onClick={() => cancelRequest(req.id)}
              className="px-3 py-1.5 rounded-lg border border-outline bg-surface hover:bg-danger-surface text-xs font-semibold text-danger inline-flex items-center gap-1.5 cursor-pointer"
            >
              <XCircle className="w-3.5 h-3.5" />
              {t.requestDetails.cancelRequestBtn}
            </button>
          </div>
        )}
      </div>

      {/* Status Timeline */}
      <div className="bg-surface-card border border-outline rounded-2xl p-5">
        <h2 className="text-sm font-bold text-primary mb-4">{t.requestDetails.timelineTitle}</h2>
        <div className="space-y-3">
          {req.timeline.map((step, i) => {
            const stepLoc = localizeStep(step);
            return (
              <div key={`${step.label}-${i}`} className="flex items-start gap-3">
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                    step.completed
                      ? 'bg-success-surface text-success'
                      : step.current
                      ? 'bg-warning-surface text-warning-text'
                      : 'bg-surface text-on-surface-muted border border-outline'
                  }`}
                >
                  {step.completed ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
                </div>
                <div className="flex-1 pb-2 border-b border-outline last:border-b-0">
                  <div className={`text-xs font-semibold ${step.current ? 'text-primary' : 'text-on-surface'}`}>
                    {stepLoc.label}
                  </div>
                  <div className="text-[11px] text-on-surface-muted mt-0.5 tabular-nums">
                    {stepLoc.timestamp}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Resident-Management Messages ONLY (no internal notes) */}
      <div className="bg-surface-card border border-outline rounded-2xl p-5 space-y-4">
        <h2 className="text-sm font-bold text-primary">{t.requestDetails.messagesTitle}</h2>

        {req.messages.length === 0 ? (
          <p className="text-xs text-on-surface-muted">{t.requestDetails.noMessages}</p>
        ) : (
          <div className="space-y-3">
            {req.messages.map((m) => {
              const isResident = m.senderRole === 'resident';
              const msgLoc = localizeMsg(m, req.id);
              return (
                <div
                  key={m.id}
                  className={`p-3.5 rounded-xl border text-xs ${
                    isResident
                      ? 'bg-accent-surface/60 border-outline ms-6'
                      : 'bg-surface border-outline me-6'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-bold text-primary">{msgLoc.senderName}</span>
                    <span className="text-[11px] text-on-surface-muted tabular-nums">
                      {msgLoc.timestamp}
                    </span>
                  </div>
                  <p className="text-on-surface leading-relaxed">{msgLoc.text}</p>
                </div>
              );
            })}
          </div>
        )}

        <form onSubmit={handleSend} className="flex gap-2 pt-2 border-t border-outline">
          <input
            type="text"
            value={msgText}
            onChange={(e) => setMsgText(e.target.value)}
            placeholder={t.requestDetails.messagePlaceholder}
            className="flex-1 px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-xs text-primary focus:outline-none focus:border-accent focus:bg-surface-card"
          />
          <button
            type="submit"
            className="px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5 rtl:rotate-180" />
            {t.requestDetails.sendBtn}
          </button>
        </form>
      </div>

      <Modal
        open={appendOpen}
        onClose={() => setAppendOpen(false)}
        title={t.requestDetails.appendModalTitle}
        subtitle={req.id}
      >
        <div className="space-y-4">
          <textarea
            rows={3}
            value={extraText}
            onChange={(e) => setExtraText(e.target.value)}
            placeholder={t.requestDetails.appendPlaceholder}
            className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary focus:outline-none focus:border-accent"
          />
          <button
            type="button"
            onClick={() => {
              if (!extraText.trim()) return;
              appendRequestDescription(req.id, extraText.trim());
              setExtraText('');
              setAppendOpen(false);
            }}
            className="w-full py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold cursor-pointer"
          >
            {t.requestDetails.saveAppendBtn}
          </button>
        </div>
      </Modal>
    </div>
  );
}
