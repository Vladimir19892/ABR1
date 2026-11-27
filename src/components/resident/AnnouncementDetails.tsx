import { ArrowLeft, Calendar, CheckCircle2, Download, User } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';

export function AnnouncementDetails() {
  const {
    announcements,
    selectedAnnouncementId,
    setResidentRoute,
    markAnnouncementRead,
    showToast,
  } = useAbr1();

  const { t, format, formatDate, localizeAnn } = useTranslation();

  const ann = announcements.find((a) => a.id === selectedAnnouncementId) ?? announcements[0];
  if (!ann) return null;

  const annLoc = localizeAnn(ann);

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <button
        type="button"
        onClick={() => setResidentRoute('announcements')}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
        {t.announcements.backToList}
      </button>

      <article className="bg-surface-card border border-outline rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-muted tabular-nums">
          <span className="font-semibold text-secondary">
            {annLoc.category} · {annLoc.audience}
          </span>
          <span>{formatDate(ann.date)}</span>
        </div>

        <h1 className="text-xl sm:text-2xl font-bold text-primary leading-snug">{annLoc.title}</h1>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl bg-surface border border-outline text-xs">
          <div className="flex items-center gap-2">
            <User className="w-4 h-4 text-secondary shrink-0" />
            <div>
              <div className="text-on-surface-muted">{t.announcements.responsibleLabel}</div>
              <div className="font-semibold text-primary">{annLoc.responsible}</div>
            </div>
          </div>
          {annLoc.workWindow && (
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-accent shrink-0" />
              <div>
                <div className="text-on-surface-muted">{t.announcements.workWindowLabel}</div>
                <div className="font-semibold text-primary tabular-nums">{annLoc.workWindow}</div>
              </div>
            </div>
          )}
        </div>

        <div className="text-sm text-on-surface leading-relaxed whitespace-pre-line">
          {annLoc.body}
        </div>

        {annLoc.attachmentName && (
          <div className="p-3.5 rounded-xl bg-surface border border-outline flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-primary">
                <bdi dir="ltr">{annLoc.attachmentName}</bdi>
              </div>
              <div className="text-[11px] text-on-surface-muted">
                <bdi dir="ltr">{ann.attachmentSize}</bdi>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                showToast(format(t.announcements.toastFileDownloaded, { name: annLoc.attachmentName ?? '' }))
              }
              className="px-3 py-1.5 rounded-lg border border-outline bg-surface-card hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {t.announcements.downloadBtn}
            </button>
          </div>
        )}

        <div className="pt-4 border-t border-outline flex items-center justify-between gap-3">
          {ann.readByResident ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-success">
              <CheckCircle2 className="w-4 h-4" />
              {t.announcements.markedRead}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => markAnnouncementRead(ann.id)}
              className="px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              {t.announcements.markReadBtn}
            </button>
          )}
        </div>
      </article>
    </div>
  );
}
