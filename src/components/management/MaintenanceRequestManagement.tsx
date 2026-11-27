import React, { useEffect, useState } from 'react';
import { ArrowLeft, DollarSign, Lock, Send } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import { RequestPriority, RequestStatus } from '../../types/abr1';
import { SafeImage } from '../common/SafeImage';
import { RequestStatusLabel } from '../common/StatusLabel';

export function MaintenanceRequestManagement() {
  const {
    requests,
    selectedRequestId,
    setManagementRoute,
    updateRequestStatus,
    updateRequestDetailsAdmin,
    sendRequestMessage,
    addRequestInternalNote,
    recordRequestMaterialExpense,
  } = useAbr1();

  const { t, format, formatMoney, tDomain, localizeReq, localizeMsg, localizeNote } = useTranslation();

  const req = requests.find((r) => r.id === selectedRequestId) ?? requests[0];
  const [assignee, setAssignee] = useState(req?.assignee ?? 'Мурат К. (Сантехник)');
  const [priority, setPriority] = useState<RequestPriority>(req?.priority ?? 'Средний');
  const [publicMsg, setPublicMsg] = useState('');
  const [internalNote, setInternalNote] = useState('');
  const [materialCost, setMaterialCost] = useState(String(req?.materialCost ?? 120));

  useEffect(() => {
    if (!req) return;
    setAssignee(req.assignee);
    setPriority(req.priority);
    setMaterialCost(String(req.materialCost ?? 120));
  }, [req]);

  if (!req) return null;

  const loc = localizeReq(req);

  const handlePublicSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!publicMsg.trim()) return;
    sendRequestMessage(req.id, 'management', publicMsg.trim());
    setPublicMsg('');
  };

  const handleInternalSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!internalNote.trim()) return;
    addRequestInternalNote(req.id, internalNote.trim());
    setInternalNote('');
  };

  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={() => setManagementRoute('maintenance')}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
        {t.management.maintenance.backToDesk}
      </button>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Main Content */}
        <div className="lg:col-span-7 space-y-5">
          <div className="bg-surface-card border border-outline rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-xs text-on-surface-muted tabular-nums">
                  <span className="font-mono font-bold text-primary">
                    <bdi dir="ltr">{req.id}</bdi>
                  </span>{' '}
                  ·{' '}
                  {format(t.management.maintenance.aptResidentLine, {
                    apt: req.apartmentId,
                    name: req.residentName,
                    category: loc.category,
                  })}
                </div>
                <h1 className="text-xl font-bold text-primary mt-1">{loc.title}</h1>
              </div>
              <RequestStatusLabel status={req.status} />
            </div>

            <p className="text-sm text-on-surface leading-relaxed">{loc.description}</p>

            {req.photos.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2">
                {req.photos.map((photo, idx) => (
                  <div key={`${photo}-${idx}`} className="rounded-xl overflow-hidden border border-outline">
                    <SafeImage
                      src={photo}
                      alt={format(t.management.maintenance.photoAlt, { index: idx + 1 })}
                      className="w-full h-28 object-cover"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Public Thread (Visible to Resident) */}
          <div className="bg-surface-card border border-outline rounded-2xl p-5 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-primary">{t.management.maintenance.publicThreadTitle}</h2>
              <p className="text-[11px] text-on-surface-muted">
                {format(t.management.maintenance.publicThreadSub, { apt: req.apartmentId })}
              </p>
            </div>

            <div className="space-y-2.5">
              {req.messages.length === 0 ? (
                <p className="text-xs text-on-surface-muted">{t.management.maintenance.noMessages}</p>
              ) : (
                req.messages.map((m) => {
                  const locMsg = localizeMsg(m, req.id);
                  return (
                    <div
                      key={m.id}
                      className={`p-3 rounded-xl border text-xs ${
                        m.senderRole === 'management'
                          ? 'bg-accent-surface/60 border-outline ms-6'
                          : 'bg-surface border-outline me-6'
                      }`}
                    >
                      <div className="flex justify-between gap-2 mb-1">
                        <span className="font-bold text-primary">{locMsg.senderName}</span>
                        <span className="text-[11px] text-on-surface-muted tabular-nums">{locMsg.timestamp}</span>
                      </div>
                      <p className="text-on-surface">{locMsg.text}</p>
                    </div>
                  );
                })
              )}
            </div>

            <form onSubmit={handlePublicSend} className="flex gap-2 pt-2 border-t border-outline">
              <input
                type="text"
                value={publicMsg}
                onChange={(e) => setPublicMsg(e.target.value)}
                placeholder={t.management.maintenance.replyPlaceholder}
                className="flex-1 px-3.5 py-2 rounded-xl border border-outline bg-surface text-xs text-primary"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-primary text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5 rtl:scale-x-[-1]" aria-hidden="true" />
                {t.management.maintenance.sendBtn}
              </button>
            </form>
          </div>
        </div>

        {/* Right Control Column */}
        <div className="lg:col-span-5 space-y-5">
          {/* Status / Assignee / Priority */}
          <div className="bg-surface-card border border-outline rounded-2xl p-5 space-y-4">
            <h2 className="text-sm font-bold text-primary">{t.management.maintenance.manageTitle}</h2>

            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.maintenance.statusLabel}
              </label>
              <select
                value={req.status}
                onChange={(e) => updateRequestStatus(req.id, e.target.value as RequestStatus)}
                className="w-full px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary"
              >
                <option value="Новая">{tDomain('requestStatus', 'Новая')}</option>
                <option value="Принята">{tDomain('requestStatus', 'Принята')}</option>
                <option value="В работе">{tDomain('requestStatus', 'В работе')}</option>
                <option value="Ожидает материалов">{tDomain('requestStatus', 'Ожидает материалов')}</option>
                <option value="Выполнена">{tDomain('requestStatus', 'Выполнена')}</option>
                <option value="Закрыта">{tDomain('requestStatus', 'Закрыта')}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.maintenance.assigneeLabel}
              </label>
              <div className="flex gap-2">
                <select
                  value={assignee}
                  onChange={(e) => setAssignee(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary"
                >
                  <option value="Мурат К. (Сантехник)">{tDomain('assignees', 'Мурат К. (Сантехник)')}</option>
                  <option value="Кемаль (Электрик)">{tDomain('assignees', 'Кемаль (Электрик)')}</option>
                  <option value="Хасан (Техник)">{tDomain('assignees', 'Хасан (Техник)')}</option>
                  <option value="М. Йылмаз (Управляющий)">{tDomain('assignees', 'М. Йылмаз (Управляющий)')}</option>
                  <option value="Подрядчик Asansör">{tDomain('assignees', 'Подрядчик Asansör')}</option>
                </select>
                <button
                  type="button"
                  onClick={() => updateRequestDetailsAdmin(req.id, { assignee, priority })}
                  className="px-3 py-2 rounded-xl bg-accent text-white text-xs font-semibold cursor-pointer"
                >
                  {t.management.maintenance.applyBtn}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.maintenance.priorityLabel}
              </label>
              <select
                value={priority}
                onChange={(e) => {
                  const next = e.target.value as RequestPriority;
                  setPriority(next);
                  updateRequestDetailsAdmin(req.id, { priority: next });
                }}
                className="w-full px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary"
              >
                <option value="Обычная">{tDomain('requestPriority', 'Обычная')}</option>
                <option value="Средний">{tDomain('requestPriority', 'Средний')}</option>
                <option value="Высокий">{tDomain('requestPriority', 'Высокий')}</option>
                <option value="Срочная">{tDomain('requestPriority', 'Срочная')}</option>
              </select>
            </div>
          </div>

          {/* Private Internal Notes (Hidden from Resident) */}
          <div className="bg-surface-card border border-outline rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-primary flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-warning-text" aria-hidden="true" />
                {t.management.maintenance.internalNotesTitle}
              </h2>
              <span className="text-[11px] font-semibold text-warning-text">
                {t.management.maintenance.hiddenBadge}
              </span>
            </div>

            <div className="space-y-2">
              {req.internalNotes.length === 0 ? (
                <p className="text-xs text-on-surface-muted">{t.management.maintenance.noInternalNotes}</p>
              ) : (
                req.internalNotes.map((n) => {
                  const locNote = localizeNote(n, req.id);
                  return (
                    <div key={n.id} className="p-3 rounded-xl bg-warning-surface/60 border border-outline text-xs">
                      <div className="flex justify-between text-[11px] text-on-surface-muted mb-1">
                        <span className="font-bold text-primary">{locNote.author}</span>
                        <span className="tabular-nums">{locNote.timestamp}</span>
                      </div>
                      <p className="text-on-surface">{locNote.text}</p>
                    </div>
                  );
                })
              )}
            </div>

            <form onSubmit={handleInternalSave} className="flex gap-2">
              <input
                type="text"
                value={internalNote}
                onChange={(e) => setInternalNote(e.target.value)}
                placeholder={t.management.maintenance.notePlaceholder}
                className="flex-1 px-3 py-2 rounded-xl border border-outline bg-surface text-xs text-primary"
              />
              <button
                type="submit"
                className="px-3 py-2 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary cursor-pointer"
              >
                {t.management.maintenance.saveNoteBtn}
              </button>
            </form>
          </div>

          {/* Material Expense Recording */}
          <div className="bg-surface-card border border-outline rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-primary flex items-center gap-1.5">
              <DollarSign className="w-4 h-4 text-secondary" aria-hidden="true" />
              {t.management.maintenance.materialCostTitle}
            </h2>
            <p className="text-[11px] text-on-surface-muted">
              {t.management.maintenance.materialCostSub}
            </p>
            <div className="flex gap-2">
              <input
                type="number"
                dir="ltr"
                value={materialCost}
                onChange={(e) => setMaterialCost(e.target.value)}
                className="flex-1 px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-bold text-primary tabular-nums text-start"
              />
              <button
                type="button"
                onClick={() => {
                  const val = Number(materialCost);
                  if (!val || val <= 0) return;
                  recordRequestMaterialExpense(req.id, val);
                }}
                className="px-3.5 py-2 rounded-xl bg-primary text-on-primary text-xs font-semibold cursor-pointer"
              >
                {t.management.maintenance.writeOffBtn}
              </button>
            </div>
            {req.materialCost ? (
              <div className="text-xs text-on-surface-muted tabular-nums">
                {format(t.management.maintenance.recordedCost, {
                  amount: formatMoney(req.materialCost),
                })}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
