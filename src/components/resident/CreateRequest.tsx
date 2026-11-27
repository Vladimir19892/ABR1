import React, { useState } from 'react';
import { ArrowLeft, Camera, CheckCircle2, Lock, Send, Trash2 } from 'lucide-react';
import { SINK_PHOTO_1, SINK_PHOTO_2 } from '../../data/seedData';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import { RequestPriority } from '../../types/abr1';
import { Modal } from '../common/Modal';
import { SafeImage } from '../common/SafeImage';

const CATEGORIES = ['Сантехника', 'Электрика', 'Лифты', 'Бассейн', 'Безопасность', 'Общие зоны'] as const;
const CONTACTS = ['Чат в приложении', 'Телефон', 'Email'] as const;

export function CreateRequest() {
  const { activeApartmentId, createMaintenanceRequest, setResidentRoute, setSelectedRequestId } = useAbr1();
  const { t, format, formatNumber, tDomain } = useTranslation();

  const [category, setCategory] = useState('Сантехника');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [preferredContact, setPreferredContact] = useState('Чат в приложении');
  const [priority, setPriority] = useState<RequestPriority>('Обычная');
  const [photos, setPhotos] = useState<string[]>([SINK_PHOTO_1]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const handleValidateAndConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !description.trim()) {
      setError(t.createRequest.validationError);
      return;
    }
    setError('');
    setConfirmOpen(true);
  };

  const handleSubmitConfirmed = () => {
    const id = createMaintenanceRequest({
      category,
      title: title.trim(),
      description: description.trim(),
      preferredContact,
      priority,
      photos,
    });
    setConfirmOpen(false);
    setCreatedId(id);
  };

  const handleAttachPhoto = () => {
    if (photos.length >= 3) return;
    setPhotos((prev) => [...prev, prev.includes(SINK_PHOTO_1) ? SINK_PHOTO_2 : SINK_PHOTO_1]);
  };

  if (createdId) {
    return (
      <div className="max-w-lg mx-auto bg-surface-card border border-outline rounded-2xl p-6 sm:p-8 text-center">
        <div className="w-12 h-12 rounded-full bg-success-surface text-success flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-6 h-6" />
        </div>
        <h1 className="text-xl font-bold text-primary mt-4">{t.createRequest.successTitle}</h1>
        <p className="text-sm text-on-surface-muted mt-2">
          {format(t.createRequest.successBody, { id: createdId })}
        </p>
        <div className="mt-6 flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={() => {
              setSelectedRequestId(createdId);
              setResidentRoute('request-details');
            }}
            className="flex-1 py-2.5 px-4 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold cursor-pointer"
          >
            {t.createRequest.openRequestBtn}
          </button>
          <button
            type="button"
            onClick={() => setResidentRoute('requests')}
            className="flex-1 py-2.5 px-4 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary cursor-pointer"
          >
            {t.createRequest.toListBtn}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <button
        type="button"
        onClick={() => setResidentRoute('requests')}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
        {t.createRequest.backToRequests}
      </button>

      <div>
        <h1 className="text-xl font-bold text-primary">{t.createRequest.title}</h1>
        <p className="text-xs text-on-surface-muted mt-1">{t.createRequest.subtitle}</p>
      </div>

      <form onSubmit={handleValidateAndConfirm} className="bg-surface-card border border-outline rounded-2xl p-5 sm:p-6 space-y-4">
        {/* Locked Apartment */}
        <div>
          <label className="block text-xs font-semibold text-on-surface mb-1.5">
            {t.createRequest.aptLabel}
          </label>
          <div className="px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm font-semibold text-primary flex items-center justify-between">
            <span className="tabular-nums">
              {format(t.createRequest.aptValue, { apt: activeApartmentId, block: 'A' })}
            </span>
            <Lock className="w-4 h-4 text-on-surface-muted" />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1.5">
              {t.createRequest.categoryLabel}
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary focus:outline-none focus:border-accent"
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {tDomain('requestCategory', cat)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1.5">
              {t.createRequest.contactLabel}
            </label>
            <select
              value={preferredContact}
              onChange={(e) => setPreferredContact(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary focus:outline-none focus:border-accent"
            >
              {CONTACTS.map((c) => (
                <option key={c} value={c}>
                  {tDomain('preferredContact', c)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-on-surface mb-1.5">
            {t.createRequest.subjectLabel}
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t.createRequest.subjectPlaceholder}
            className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary focus:outline-none focus:border-accent focus:bg-surface-card"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-on-surface mb-1.5">
            {t.createRequest.descriptionLabel}
          </label>
          <textarea
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t.createRequest.descriptionPlaceholder}
            className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary focus:outline-none focus:border-accent focus:bg-surface-card"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-on-surface mb-1.5">
            {t.createRequest.priorityLabel}
          </label>
          <div className="grid grid-cols-2 gap-3">
            {(['Обычная', 'Срочная'] as const).map((p) => (
              <label
                key={p}
                className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 cursor-pointer transition-colors ${
                  priority === p
                    ? 'border-accent bg-accent-surface text-primary'
                    : 'border-outline bg-surface text-on-surface-muted'
                }`}
              >
                <input
                  type="radio"
                  name="priority"
                  value={p}
                  checked={priority === p}
                  onChange={() => setPriority(p)}
                  className="text-accent focus:ring-accent"
                />
                <span>{tDomain('requestPriority', p)}</span>
              </label>
            ))}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-semibold text-on-surface">
              {format(t.createRequest.photosLabel, {
                count: formatNumber(photos.length),
                max: formatNumber(3),
              })}
            </label>
            {photos.length < 3 && (
              <button
                type="button"
                onClick={handleAttachPhoto}
                className="text-xs font-semibold text-secondary hover:text-primary inline-flex items-center gap-1 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                {t.createRequest.addPhotoBtn}
              </button>
            )}
          </div>
          {photos.length > 0 && (
            <div className="grid grid-cols-3 gap-2.5">
              {photos.map((url, idx) => (
                <div key={`${url}-${idx}`} className="relative rounded-xl overflow-hidden border border-outline group">
                  <SafeImage
                    src={url}
                    alt={format(t.createRequest.photoAlt, { index: formatNumber(idx + 1) })}
                    className="w-full h-24 object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                    className="absolute top-1.5 end-1.5 w-6 h-6 rounded-full bg-primary/80 text-white flex items-center justify-center cursor-pointer"
                    aria-label={t.createRequest.removePhotoAria}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-danger-surface text-danger text-xs font-medium">{error}</div>
        )}

        <button
          type="submit"
          className="w-full py-3 px-4 rounded-xl bg-primary hover:bg-secondary text-on-primary text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <Send className="w-4 h-4 rtl:rotate-180" />
          {t.createRequest.submitBtn}
        </button>
      </form>

      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={t.createRequest.confirmTitle}
        subtitle={format(t.createRequest.confirmSubtitle, {
          apt: activeApartmentId,
          category: tDomain('requestCategory', category),
        })}
      >
        <div className="space-y-4">
          <div className="p-3.5 rounded-xl bg-surface border border-outline space-y-1.5 text-xs">
            <div className="font-bold text-primary">{title}</div>
            <p className="text-on-surface-muted leading-relaxed">{description}</p>
            <div className="pt-1 text-on-surface-muted">
              {format(t.createRequest.confirmSummaryMeta, {
                priority: tDomain('requestPriority', priority),
                contact: tDomain('preferredContact', preferredContact),
              })}
            </div>
          </div>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              className="flex-1 py-2.5 rounded-xl border border-outline text-xs font-semibold text-on-surface-muted hover:text-primary cursor-pointer"
            >
              {t.createRequest.editBtn}
            </button>
            <button
              type="button"
              onClick={handleSubmitConfirmed}
              className="flex-1 py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold cursor-pointer"
            >
              {t.createRequest.confirmSendBtn}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
