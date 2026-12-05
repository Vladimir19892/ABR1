import { useState } from 'react';
import { Megaphone, Send } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';

export function AnnouncementsCenter() {
  const { announcements, publishAnnouncement } = useAbr1();
  const { t, formatDate, tDomain, localizeAnn } = useTranslation();

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Лифт');
  const [audience, setAudience] = useState<'Все жильцы' | 'Блок A' | 'Блок B'>('Все жильцы');
  const [body, setBody] = useState('');
  const [important, setImportant] = useState(false);

  const handleAction = (status: 'Опубликовано' | 'Черновик' | 'Запланировано') => {
    if (!title.trim() || !body.trim()) return;
    publishAnnouncement({
      title: title.trim(),
      category,
      audience,
      body: body.trim(),
      important,
      status,
    });
    if (status === 'Опубликовано') {
      setTitle('');
      setBody('');
      setImportant(false);
    }
  };

  return (
    <div className="space-y-6 min-w-0">
      <div className="min-w-0">
        <h1 className="abr1-page-title font-bold text-primary break-words">{t.management.announcementsCenter.title}</h1>
        <p className="text-xs text-on-surface-muted mt-0.5">
          {t.management.announcementsCenter.subtitle}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-w-0">
        {/* Editor */}
        <div className="lg:col-span-7 min-w-0 bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 space-y-4">
          <h2 className="text-sm font-bold text-primary">{t.management.announcementsCenter.newTitle}</h2>
          <div className="min-w-0">
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.announcementsCenter.headingLabel}
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t.management.announcementsCenter.headingPlaceholder}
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
                className="w-full min-w-0 max-w-full px-3 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              >
                <option value="Лифт">{tDomain('announcementCategory', 'Лифт')}</option>
                <option value="Бассейн">{tDomain('announcementCategory', 'Бассейн')}</option>
                <option value="Собрания">{tDomain('announcementCategory', 'Собрания')}</option>
                <option value="Электричество">{tDomain('announcementCategory', 'Электричество')}</option>
                <option value="Вода">{tDomain('announcementCategory', 'Вода')}</option>
              </select>
            </div>
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.announcementsCenter.audienceLabel}
              </label>
              <select
                value={audience}
                onChange={(e) => setAudience(e.target.value as typeof audience)}
                className="w-full min-w-0 max-w-full px-3 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              >
                <option value="Все жильцы">{tDomain('announcementAudience', 'Все жильцы')}</option>
                <option value="Блок A">{tDomain('announcementAudience', 'Блок A')}</option>
                <option value="Блок B">{tDomain('announcementAudience', 'Блок B')}</option>
              </select>
            </div>
          </div>

          <div className="min-w-0">
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.announcementsCenter.bodyLabel}
            </label>
            <textarea
              rows={4}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={t.management.announcementsCenter.bodyPlaceholder}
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
              onClick={() => handleAction('Опубликовано')}
              className="px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer abr1-touch-chip"
            >
              <Send className="w-3.5 h-3.5 rtl:scale-x-[-1]" aria-hidden="true" />
              {t.management.announcementsCenter.publishNowBtn}
            </button>
            <button
              type="button"
              onClick={() => handleAction('Черновик')}
              className="px-4 py-2.5 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary cursor-pointer abr1-touch-chip"
            >
              {t.management.announcementsCenter.draftBtn}
            </button>
            <button
              type="button"
              onClick={() => handleAction('Запланировано')}
              className="px-4 py-2.5 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary cursor-pointer abr1-touch-chip"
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
                <span>{tDomain('announcementCategory', category)} · {tDomain('announcementAudience', audience)}</span>
              </span>
              <span className="shrink-0">{t.management.announcementsCenter.todayLabel}</span>
            </div>
            <div className="text-sm font-bold text-primary break-words">
              {title.trim() || t.management.announcementsCenter.previewHeadingFallback}
            </div>
            <p className="text-xs text-on-surface-muted leading-relaxed break-words">
              {body.trim() || t.management.announcementsCenter.previewBodyFallback}
            </p>
          </div>
        </div>
      </div>

      {/* Published List */}
      <div className="bg-surface-card border border-outline rounded-2xl divide-y divide-outline min-w-0">
        {announcements.map((a) => {
          const loc = localizeAnn(a);
          return (
            <div key={a.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0">
              <div className="min-w-0">
                <div className="text-sm font-bold text-primary break-words">{loc.title}</div>
                <div className="text-xs text-on-surface-muted mt-0.5 tabular-nums">
                  {loc.category} · {loc.audience} · {formatDate(a.date)}
                </div>
              </div>
              <span
                className={`text-xs font-semibold shrink-0 ${
                  a.status === 'Опубликовано' ? 'text-success' : 'text-warning-text'
                }`}
              >
                {loc.status}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
