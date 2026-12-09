import { useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Megaphone, RefreshCw, Send } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import type { LiveAnnouncementAudience, LiveAnnouncementStatus } from '../../types/abr1';

const ANNOUNCEMENT_CATEGORIES = ['Лифт', 'Бассейн', 'Собрания', 'Электричество', 'Вода'] as const;
const ANNOUNCEMENT_AUDIENCES: LiveAnnouncementAudience[] = ['all', 'A', 'B'];

export function AnnouncementsCenter() {
  const {
    liveAnnouncements,
    announcementsLoading,
    announcementsError,
    refreshAnnouncements,
    publishAnnouncementWithApi,
    updateAnnouncementWithApi,
  } = useAbr1();
  const { t, format, formatDate, formatNumber, tDomain } = useTranslation();

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string>('Лифт');
  const [audience, setAudience] = useState<LiveAnnouncementAudience>('all');
  const [workWindow, setWorkWindow] = useState('');
  const [body, setBody] = useState('');
  const [important, setImportant] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleAction = async (status: LiveAnnouncementStatus) => {
    setFormError(null);
    const trimmedTitle = title.trim();
    const trimmedBody = body.trim();
    if (trimmedTitle.length < 3 || trimmedBody.length < 3) {
      setFormError(t.management.announcementsCenter.validationError);
      return;
    }

    setSubmitting(true);
    try {
      const res = await publishAnnouncementWithApi({
        title: trimmedTitle,
        category,
        audience,
        body: trimmedBody,
        important,
        status,
        workWindow: workWindow.trim() || undefined,
      });

      if (!res.ok) {
        setFormError(res.message);
        return;
      }

      setTitle('');
      setBody('');
      setWorkWindow('');
      setImportant(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePublishDraft = async (id: string) => {
    setBusyId(id);
    try {
      await updateAnnouncementWithApi(id, { status: 'published' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6 min-w-0" data-testid="announcements-center-root">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="abr1-page-title font-bold text-primary break-words">
            {t.management.announcementsCenter.title}
          </h1>
          <p className="text-xs text-on-surface-muted mt-0.5">
            {t.management.announcementsCenter.subtitle}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refreshAnnouncements()}
          disabled={announcementsLoading}
          className="self-start px-3.5 py-2 rounded-xl border border-outline bg-surface-card hover:bg-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 abr1-touch-chip"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${announcementsLoading ? 'animate-spin' : ''}`} />
          {t.management.residents.refreshBtn}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-w-0">
        {/* Editor */}
        <div className="lg:col-span-7 min-w-0 bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 space-y-4">
          <h2 className="text-sm font-bold text-primary">{t.management.announcementsCenter.newTitle}</h2>

          {formError && (
            <div
              className="p-3 rounded-xl bg-danger-surface border border-danger/30 text-danger text-xs flex items-start gap-2"
              role="alert"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words">{formError}</span>
            </div>
          )}

          <div className="min-w-0">
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.announcementsCenter.headingLabel}
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => {
                setFormError(null);
                setTitle(e.target.value);
              }}
              placeholder={t.management.announcementsCenter.headingPlaceholder}
              data-testid="ann-title-input"
              className="w-full min-w-0 px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.announcementsCenter.categoryLabel}
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                data-testid="ann-category-select"
                className="w-full min-w-0 max-w-full px-3 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              >
                {ANNOUNCEMENT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {tDomain('announcementCategory', cat)}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.announcementsCenter.audienceLabel}
              </label>
              <select
                value={audience}
                onChange={(e) => setAudience(e.target.value as LiveAnnouncementAudience)}
                data-testid="ann-audience-select"
                className="w-full min-w-0 max-w-full px-3 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              >
                {ANNOUNCEMENT_AUDIENCES.map((aud) => (
                  <option key={aud} value={aud}>
                    {t.management.announcementsCenter.audienceLabels[aud]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="min-w-0">
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.announcementsCenter.workWindowLabel}
            </label>
            <input
              type="text"
              value={workWindow}
              onChange={(e) => setWorkWindow(e.target.value)}
              placeholder={t.management.announcementsCenter.workWindowPlaceholder}
              className="w-full min-w-0 px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
            />
          </div>

          <div className="min-w-0">
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.announcementsCenter.bodyLabel}
            </label>
            <textarea
              rows={4}
              value={body}
              onChange={(e) => {
                setFormError(null);
                setBody(e.target.value);
              }}
              placeholder={t.management.announcementsCenter.bodyPlaceholder}
              data-testid="ann-body-input"
              className="w-full min-w-0 px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-primary cursor-pointer min-h-[44px]">
            <input
              type="checkbox"
              checked={important}
              onChange={(e) => setImportant(e.target.checked)}
              className="w-4 h-4 rounded border-outline text-accent shrink-0"
            />
            <span>{t.management.announcementsCenter.importantLabel}</span>
          </label>

          <div className="flex flex-wrap gap-2.5 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleAction('published')}
              data-testid="ann-publish-btn"
              className="px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary disabled:opacity-60 text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer abr1-touch-chip"
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5 rtl:scale-x-[-1]" aria-hidden="true" />
              )}
              {t.management.announcementsCenter.publishNowBtn}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleAction('draft')}
              data-testid="ann-draft-btn"
              className="px-4 py-2.5 rounded-xl border border-outline bg-surface hover:bg-accent-surface disabled:opacity-60 text-xs font-semibold text-primary cursor-pointer abr1-touch-chip"
            >
              {t.management.announcementsCenter.draftBtn}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleAction('scheduled')}
              data-testid="ann-schedule-btn"
              className="px-4 py-2.5 rounded-xl border border-outline bg-surface hover:bg-accent-surface disabled:opacity-60 text-xs font-semibold text-primary cursor-pointer abr1-touch-chip"
            >
              {t.management.announcementsCenter.scheduleBtn}
            </button>
          </div>
        </div>

        {/* Live Mobile Preview */}
        <div className="lg:col-span-5 min-w-0 bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider text-on-surface-muted">
            {t.management.announcementsCenter.previewTitle}
          </div>
          <div className="p-4 rounded-2xl bg-surface border border-outline space-y-2 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-muted">
              <span className="inline-flex items-center gap-1 font-semibold text-secondary min-w-0 break-words">
                <Megaphone className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
                <span>
                  {tDomain('announcementCategory', category)} ·{' '}
                  {t.management.announcementsCenter.audienceLabels[audience]}
                </span>
              </span>
              <span className="shrink-0">{t.management.announcementsCenter.todayLabel}</span>
            </div>
            <div className="text-sm font-bold text-primary break-words">
              {title.trim() || t.management.announcementsCenter.previewHeadingFallback}
            </div>
            <p className="text-xs text-on-surface-muted leading-relaxed break-words">
              {body.trim() || t.management.announcementsCenter.previewBodyFallback}
            </p>
            {workWindow.trim() && (
              <p className="text-[11px] font-semibold text-primary tabular-nums">
                {t.home.workTimePrefix} {workWindow.trim()}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Live List */}
      <div className="bg-surface-card border border-outline rounded-2xl divide-y divide-outline min-w-0 overflow-hidden">
        {announcementsLoading && liveAnnouncements.length === 0 ? (
          <div className="p-6 flex items-center justify-center gap-2 text-xs text-on-surface-muted">
            <Loader2 className="w-4 h-4 animate-spin text-secondary shrink-0" />
            <span>{t.announcements.loading}</span>
          </div>
        ) : announcementsError ? (
          <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-danger-surface/60 text-danger text-xs">
            <div className="flex items-start gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words">{announcementsError}</span>
            </div>
            <button
              type="button"
              onClick={() => void refreshAnnouncements()}
              className="self-start sm:self-center px-3.5 py-2 rounded-xl bg-surface-card border border-danger/30 font-semibold text-danger cursor-pointer abr1-touch-chip"
            >
              {t.announcements.retryBtn}
            </button>
          </div>
        ) : liveAnnouncements.length === 0 ? (
          <div className="p-6 text-center text-xs text-on-surface-muted">
            {t.management.announcementsCenter.emptyList}
          </div>
        ) : (
          liveAnnouncements.map((a) => (
            <div
              key={a.id}
              data-testid={`mgmt-ann-row-${a.id}`}
              className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-primary break-words">{a.title}</span>
                  {a.important && (
                    <span className="px-2 py-0.5 rounded bg-danger-surface text-danger text-[11px] font-semibold">
                      {t.announcements.importantBadge}
                    </span>
                  )}
                </div>
                <div className="text-xs text-on-surface-muted mt-0.5 tabular-nums break-words">
                  {tDomain('announcementCategory', a.category)} ·{' '}
                  {t.management.announcementsCenter.audienceLabels[a.audience]} ·{' '}
                  {formatDate(a.publishedAt || a.createdAt)} ·{' '}
                  {format(t.management.announcementsCenter.readCountLabel, {
                    count: formatNumber(a.readCount ?? 0),
                  })}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <span
                  className={`text-xs font-semibold ${
                    a.status === 'published' ? 'text-success' : 'text-warning-text'
                  }`}
                >
                  {t.management.announcementsCenter.statusLabels[a.status]}
                </span>
                {a.status !== 'published' && (
                  <button
                    type="button"
                    disabled={busyId === a.id}
                    onClick={() => void handlePublishDraft(a.id)}
                    className="px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 abr1-touch-chip"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{t.management.announcementsCenter.publishItemBtn}</span>
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
