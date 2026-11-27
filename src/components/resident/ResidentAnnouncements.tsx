import { useMemo, useState } from 'react';
import { AlertCircle, ArrowRight, FileText, Megaphone } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';

const ANNOUNCEMENT_CATEGORIES = ['Лифт', 'Бассейн', 'Собрания', 'Электричество'] as const;

export function ResidentAnnouncements() {
  const {
    announcements,
    apartments,
    activeApartmentId,
    setSelectedAnnouncementId,
    setResidentRoute,
  } = useAbr1();

  const { t, format, formatDate, tDomain, localizeAnn } = useTranslation();

  const apt = apartments.find((a) => a.id === activeApartmentId) ?? apartments[0];
  const [category, setCategory] = useState('Все');

  const visibleAnnouncements = useMemo(() => {
    return announcements
      .filter((a) => a.status === 'Опубликовано')
      .filter((a) => a.audience === 'Все жильцы' || a.audience === `Блок ${apt.block}`)
      .filter((a) => (category === 'Все' ? true : a.category === category));
  }, [announcements, apt.block, category]);

  const categories = ['Все', ...ANNOUNCEMENT_CATEGORIES] as const;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-primary">{t.announcements.title}</h1>
          <p className="text-xs text-on-surface-muted mt-0.5">
            {format(t.announcements.subtitle, {
              apt: apt.id,
              audience: tDomain('announcementAudience', `Блок ${apt.block}`),
            })}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setResidentRoute('documents')}
          className="self-start px-3.5 py-2 rounded-xl border border-outline bg-surface-card hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer"
        >
          <FileText className="w-4 h-4 text-secondary" />
          {t.announcements.documentsBtn}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              category === cat
                ? 'bg-primary text-on-primary'
                : 'bg-surface-card border border-outline text-on-surface-muted hover:text-primary'
            }`}
          >
            {cat === 'Все' ? t.common.all : tDomain('announcementCategory', cat)}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {visibleAnnouncements.map((ann) => {
          const annLoc = localizeAnn(ann);
          return (
            <button
              key={ann.id}
              type="button"
              onClick={() => {
                setSelectedAnnouncementId(ann.id);
                setResidentRoute('announcement-details');
              }}
              className="w-full bg-surface-card border border-outline hover:border-secondary rounded-2xl p-5 text-start transition-colors cursor-pointer"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-muted tabular-nums">
                <div className="flex items-center gap-2">
                  {ann.important ? (
                    <span className="inline-flex items-center gap-1 text-danger font-semibold">
                      <AlertCircle className="w-3.5 h-3.5" />
                      {t.announcements.importantBadge}
                    </span>
                  ) : (
                    <Megaphone className="w-3.5 h-3.5 text-accent" />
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
                <span>{formatDate(ann.date)}</span>
              </div>

              <h2 className="text-base font-bold text-primary mt-2">{annLoc.title}</h2>
              <p className="text-xs sm:text-sm text-on-surface-muted mt-1.5 leading-relaxed">
                {annLoc.summary}
              </p>

              <div className="mt-3 flex items-center justify-between text-xs">
                <span className="text-on-surface-muted">
                  {t.announcements.responsiblePrefix} {annLoc.responsible}
                </span>
                <span className="inline-flex items-center gap-1 font-semibold text-secondary">
                  {t.announcements.readMore}
                  <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
