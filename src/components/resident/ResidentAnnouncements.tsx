import { useMemo, useState } from 'react';
import { AlertCircle, ArrowRight, FileText, Loader2, Megaphone } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import { formatApartmentCode } from '../../utils/formatters';

const ANNOUNCEMENT_CATEGORIES = ['Лифт', 'Бассейн', 'Собрания', 'Электричество', 'Вода'] as const;

export function ResidentAnnouncements() {
  const {
    authUser,
    announcements,
    liveAnnouncements,
    announcementsLoading,
    announcementsError,
    refreshAnnouncements,
    apartments,
    activeApartmentId,
    setSelectedAnnouncementId,
    setResidentRoute,
  } = useAbr1();

  const { t, format, formatDate, tDomain, localizeAnn } = useTranslation();

  const activeAptLink =
    authUser?.apartments.find((a) => a.apartmentId === activeApartmentId) ??
    authUser?.apartments[0] ??
    null;
  const demoApt = !authUser
    ? (apartments.find((a) => a.id === activeApartmentId) ?? apartments[0])
    : null;
  const displayBlock = authUser ? (activeAptLink?.block ?? null) : (demoApt?.block ?? 'A');
  const displayAptCode =
    formatApartmentCode(
      activeAptLink?.apartmentId ?? (authUser ? activeApartmentId : demoApt?.id),
      displayBlock,
      activeAptLink?.unitNumber ?? null
    ) || '—';
  const [category, setCategory] = useState('Все');

  const visibleLiveAnnouncements = useMemo(() => {
    if (!authUser) return [];
    return liveAnnouncements
      .filter((a) => a.status === 'published')
      .filter((a) => a.audience === 'all' || (displayBlock ? a.audience === displayBlock : true))
      .filter((a) => (category === 'Все' ? true : a.category === category));
  }, [authUser, liveAnnouncements, displayBlock, category]);

  const visibleDemoAnnouncements = useMemo(() => {
    if (authUser) return [];
    return announcements
      .filter((a) => a.status === 'Опубликовано')
      .filter(
        (a) =>
          a.audience === 'Все жильцы' ||
          (displayBlock ? a.audience === `Блок ${displayBlock}` : false)
      )
      .filter((a) => (category === 'Все' ? true : a.category === category));
  }, [authUser, announcements, displayBlock, category]);

  const categories = useMemo(() => {
    if (!authUser) return ['Все', ...ANNOUNCEMENT_CATEGORIES];
    const extras = liveAnnouncements
      .filter((a) => a.status === 'published')
      .map((a) => a.category)
      .filter((c) => !ANNOUNCEMENT_CATEGORIES.includes(c as (typeof ANNOUNCEMENT_CATEGORIES)[number]));
    return ['Все', ...ANNOUNCEMENT_CATEGORIES, ...Array.from(new Set(extras))];
  }, [authUser, liveAnnouncements]);

  return (
    <div className="space-y-5 min-w-0" data-testid="resident-announcements-root">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="abr1-page-title font-bold text-primary break-words">{t.announcements.title}</h1>
          <p className="text-xs text-on-surface-muted mt-0.5">
            {format(t.announcements.subtitle, {
              apt: displayAptCode,
              audience: displayBlock
                ? tDomain('announcementAudience', `Блок ${displayBlock}`)
                : tDomain('announcementAudience', 'Все жильцы'),
            })}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setResidentRoute('documents')}
          className="abr1-touch-chip self-start px-3.5 py-2 rounded-xl border border-outline bg-surface-card hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <FileText className="w-4 h-4 text-secondary" />
          {t.announcements.documentsBtn}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 min-w-0">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`abr1-touch-chip px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              category === cat
                ? 'bg-primary text-on-primary'
                : 'bg-surface-card border border-outline text-on-surface-muted hover:text-primary'
            }`}
          >
            {cat === 'Все' ? t.common.all : tDomain('announcementCategory', cat)}
          </button>
        ))}
      </div>

      {authUser ? (
        announcementsLoading && liveAnnouncements.length === 0 ? (
          <div className="bg-surface-card border border-outline rounded-2xl p-8 flex items-center justify-center gap-2 text-xs text-on-surface-muted">
            <Loader2 className="w-4 h-4 animate-spin text-secondary shrink-0" />
            <span>{t.announcements.loading}</span>
          </div>
        ) : announcementsError ? (
          <div
            className="bg-danger-surface/60 border border-danger/30 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-danger"
            role="alert"
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words">{announcementsError}</span>
            </div>
            <button
              type="button"
              onClick={() => void refreshAnnouncements()}
              className="self-start sm:self-center px-3.5 py-2 rounded-xl bg-surface-card border border-danger/30 font-semibold text-danger cursor-pointer abr1-touch-chip shrink-0"
            >
              {t.announcements.retryBtn}
            </button>
          </div>
        ) : visibleLiveAnnouncements.length === 0 ? (
          <div className="bg-surface-card border border-outline rounded-2xl p-8 text-center text-sm text-on-surface-muted">
            {t.announcements.emptyList}
          </div>
        ) : (
          <div className="space-y-3 min-w-0">
            {visibleLiveAnnouncements.map((ann) => (
              <button
                key={ann.id}
                type="button"
                data-testid={`res-ann-card-${ann.id}`}
                onClick={() => {
                  setSelectedAnnouncementId(ann.id);
                  setResidentRoute('announcement-details');
                }}
                className="w-full bg-surface-card border border-outline hover:border-secondary rounded-2xl p-4 sm:p-5 text-start transition-colors cursor-pointer min-w-0"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-muted tabular-nums min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                    {ann.important ? (
                      <span className="inline-flex items-center gap-1 text-danger font-semibold">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        {t.announcements.importantBadge}
                      </span>
                    ) : (
                      <Megaphone className="w-3.5 h-3.5 text-accent shrink-0" />
                    )}
                    <span className="font-semibold text-secondary">
                      {tDomain('announcementCategory', ann.category)}
                    </span>
                    <span>·</span>
                    <span>{t.management.announcementsCenter.audienceLabels[ann.audience]}</span>
                    {!ann.readByMe && (
                      <>
                        <span>·</span>
                        <span className="font-bold text-accent">{t.announcements.newBadge}</span>
                      </>
                    )}
                  </div>
                  <span className="shrink-0">{formatDate(ann.publishedAt || ann.createdAt)}</span>
                </div>

                <h2 className="text-base font-bold text-primary mt-2 break-words">{ann.title}</h2>
                <p className="text-xs sm:text-sm text-on-surface-muted mt-1.5 leading-relaxed break-words">
                  {ann.summary}
                </p>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs min-w-0">
                  <span className="text-on-surface-muted min-w-0 break-words">
                    {t.announcements.responsiblePrefix} {ann.responsibleName || ann.authorName}
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-secondary shrink-0">
                    {t.announcements.readMore}
                    <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
                  </span>
                </div>
              </button>
            ))}
          </div>
        )
      ) : (
        <div className="space-y-3 min-w-0">
          {visibleDemoAnnouncements.map((ann) => {
            const annLoc = localizeAnn(ann);
            return (
              <button
                key={ann.id}
                type="button"
                onClick={() => {
                  setSelectedAnnouncementId(ann.id);
                  setResidentRoute('announcement-details');
                }}
                className="w-full bg-surface-card border border-outline hover:border-secondary rounded-2xl p-4 sm:p-5 text-start transition-colors cursor-pointer min-w-0"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-muted tabular-nums min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                    {ann.important ? (
                      <span className="inline-flex items-center gap-1 text-danger font-semibold">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        {t.announcements.importantBadge}
                      </span>
                    ) : (
                      <Megaphone className="w-3.5 h-3.5 text-accent shrink-0" />
                    )}
                    <span className="font-semibold text-secondary">{annLoc.category}</span>
                    <span>·</span>
                    <span>{annLoc.audience}</span>
                    {!ann.readByResident && (
                      <>
                        <span>·</span>
                        <span className="font-bold text-accent">{t.announcements.newBadge}</span>
                      </>
                    )}
                  </div>
                  <span className="shrink-0">{formatDate(ann.date)}</span>
                </div>

                <h2 className="text-base font-bold text-primary mt-2 break-words">{annLoc.title}</h2>
                <p className="text-xs sm:text-sm text-on-surface-muted mt-1.5 leading-relaxed break-words">
                  {annLoc.summary}
                </p>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs min-w-0">
                  <span className="text-on-surface-muted min-w-0 break-words">
                    {t.announcements.responsiblePrefix} {annLoc.responsible}
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-secondary shrink-0">
                    {t.announcements.readMore}
                    <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
