import { useState } from 'react';
import { ArrowLeft, Calendar, CheckCircle2, Download, Loader2, User } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';

export function AnnouncementDetails() {
  const {
    authUser,
    announcements,
    liveAnnouncements,
    announcementsLoading,
    selectedAnnouncementId,
    setResidentRoute,
    markAnnouncementRead,
    markLiveAnnouncementRead,
    showToast,
  } = useAbr1();

  const { t, format, formatDate, tDomain, localizeAnn } = useTranslation();
  const [markingRead, setMarkingRead] = useState(false);

  if (authUser) {
    const liveAnn =
      liveAnnouncements.find((a) => a.id === selectedAnnouncementId) ?? liveAnnouncements[0];

    if (announcementsLoading && !liveAnn) {
      return (
        <div className="max-w-2xl mx-auto p-8 flex items-center justify-center gap-2 text-xs text-on-surface-muted">
          <Loader2 className="w-4 h-4 animate-spin text-secondary shrink-0" />
          <span>{t.announcements.loading}</span>
        </div>
      );
    }

    if (!liveAnn) {
      return (
        <div className="max-w-2xl mx-auto space-y-5 min-w-0">
          <button
            type="button"
            onClick={() => setResidentRoute('announcements')}
            className="inline-flex items-center gap-1.5 min-h-[44px] text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
            {t.announcements.backToList}
          </button>
          <div className="bg-surface-card border border-outline rounded-2xl p-6 text-center text-sm text-on-surface-muted">
            {t.announcements.emptyList}
          </div>
        </div>
      );
    }

    const handleMarkLiveRead = async () => {
      setMarkingRead(true);
      try {
        await markLiveAnnouncementRead(liveAnn.id);
      } finally {
        setMarkingRead(false);
      }
    };

    return (
      <div className="max-w-2xl mx-auto space-y-5 min-w-0" data-testid="announcement-details-root">
        <button
          type="button"
          onClick={() => setResidentRoute('announcements')}
          className="inline-flex items-center gap-1.5 min-h-[44px] text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
          {t.announcements.backToList}
        </button>

        <article className="bg-surface-card border border-outline rounded-2xl p-4 sm:p-6 space-y-5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-muted tabular-nums">
            <span className="font-semibold text-secondary">
              {tDomain('announcementCategory', liveAnn.category)} ·{' '}
              {t.management.announcementsCenter.audienceLabels[liveAnn.audience]}
            </span>
            <span>{formatDate(liveAnn.publishedAt || liveAnn.createdAt)}</span>
          </div>

          <h1 className="abr1-page-title font-bold text-primary leading-snug break-words">
            {liveAnn.title}
          </h1>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl bg-surface border border-outline text-xs min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <User className="w-4 h-4 text-secondary shrink-0" />
              <div className="min-w-0">
                <div className="text-on-surface-muted">{t.announcements.responsibleLabel}</div>
                <div className="font-semibold text-primary break-words">
                  {liveAnn.responsibleName || liveAnn.authorName}
                </div>
              </div>
            </div>
            {liveAnn.workWindow && (
              <div className="flex items-center gap-2 min-w-0">
                <Calendar className="w-4 h-4 text-accent shrink-0" />
                <div className="min-w-0">
                  <div className="text-on-surface-muted">{t.announcements.workWindowLabel}</div>
                  <div className="font-semibold text-primary tabular-nums break-words">
                    {liveAnn.workWindow}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="text-sm text-on-surface leading-relaxed whitespace-pre-line break-words">
            {liveAnn.body}
          </div>

          {liveAnn.attachmentName && (
            <div className="p-3.5 rounded-xl bg-surface border border-outline flex flex-wrap items-center justify-between gap-3 min-w-0">
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold text-primary break-all">
                  <bdi dir="ltr">{liveAnn.attachmentName}</bdi>
                </div>
              </div>
            </div>
          )}

          <div className="pt-4 border-t border-outline flex flex-wrap items-center justify-between gap-3">
            {liveAnn.readByMe ? (
              <span
                data-testid="ann-marked-read-badge"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-success"
              >
                <CheckCircle2 className="w-4 h-4" />
                {t.announcements.markedRead}
              </span>
            ) : (
              <button
                type="button"
                disabled={markingRead}
                onClick={() => void handleMarkLiveRead()}
                data-testid="ann-mark-read-btn"
                className="abr1-touch-chip px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary disabled:opacity-60 text-on-primary text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                {markingRead ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                {t.announcements.markReadBtn}
              </button>
            )}
          </div>
        </article>
      </div>
    );
  }

  const ann = announcements.find((a) => a.id === selectedAnnouncementId) ?? announcements[0];
  if (!ann) return null;

  const annLoc = localizeAnn(ann);

  return (
    <div className="max-w-2xl mx-auto space-y-5 min-w-0">
      <button
        type="button"
        onClick={() => setResidentRoute('announcements')}
        className="inline-flex items-center gap-1.5 min-h-[44px] text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
        {t.announcements.backToList}
      </button>

      <article className="bg-surface-card border border-outline rounded-2xl p-4 sm:p-6 space-y-5 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-muted tabular-nums">
          <span className="font-semibold text-secondary">
            {annLoc.category} · {annLoc.audience}
          </span>
          <span>{formatDate(ann.date)}</span>
        </div>

        <h1 className="abr1-page-title font-bold text-primary leading-snug break-words">{annLoc.title}</h1>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl bg-surface border border-outline text-xs min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <User className="w-4 h-4 text-secondary shrink-0" />
            <div className="min-w-0">
              <div className="text-on-surface-muted">{t.announcements.responsibleLabel}</div>
              <div className="font-semibold text-primary break-words">{annLoc.responsible}</div>
            </div>
          </div>
          {annLoc.workWindow && (
            <div className="flex items-center gap-2 min-w-0">
              <Calendar className="w-4 h-4 text-accent shrink-0" />
              <div className="min-w-0">
                <div className="text-on-surface-muted">{t.announcements.workWindowLabel}</div>
                <div className="font-semibold text-primary tabular-nums break-words">{annLoc.workWindow}</div>
              </div>
            </div>
          )}
        </div>

        <div className="text-sm text-on-surface leading-relaxed whitespace-pre-line break-words">
          {annLoc.body}
        </div>

        {annLoc.attachmentName && (
          <div className="p-3.5 rounded-xl bg-surface border border-outline flex flex-wrap items-center justify-between gap-3 min-w-0">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-primary break-all">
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
              className="abr1-touch-chip px-3 py-1.5 rounded-lg border border-outline bg-surface-card hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              {t.announcements.downloadBtn}
            </button>
          </div>
        )}

        <div className="pt-4 border-t border-outline flex flex-wrap items-center justify-between gap-3">
          {ann.readByResident ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-success">
              <CheckCircle2 className="w-4 h-4" />
              {t.announcements.markedRead}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => markAnnouncementRead(ann.id)}
              className="abr1-touch-chip px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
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
