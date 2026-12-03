import React, { useState } from 'react';
import { CheckCircle2, FileText, Plus, Upload } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import { ComplexDocument } from '../../types/abr1';
import { Modal } from '../common/Modal';

export function DocumentCenter() {
  const { documents, uploadDocument, publishDocument } = useAbr1();
  const { t, formatDate, tDomain, localizeDoc } = useTranslation();

  const [uploadOpen, setUploadOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Правила');
  const [visibility, setVisibility] = useState<ComplexDocument['visibility']>('Только УК');

  const handleUpload = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    uploadDocument({ title: title.trim(), category, visibility });
    setTitle('');
    setUploadOpen(false);
  };

  return (
    <div className="space-y-5 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-primary break-words">{t.management.documentCenter.title}</h1>
          <p className="text-xs text-on-surface-muted mt-0.5">
            {t.management.documentCenter.subtitle}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setUploadOpen(true)}
          className="self-start px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          {t.management.documentCenter.uploadBtn}
        </button>
      </div>

      <div className="bg-surface-card border border-outline rounded-2xl overflow-hidden min-w-0">
        <div className="overflow-x-auto max-w-full">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-surface text-on-surface-muted border-b border-outline">
                <th className="py-3 px-4 text-start font-semibold">{t.management.documentCenter.colDoc}</th>
                <th className="py-3 px-4 text-start font-semibold">{t.management.documentCenter.colCategory}</th>
                <th className="py-3 px-4 text-start font-semibold">{t.management.documentCenter.colDate}</th>
                <th className="py-3 px-4 text-start font-semibold">{t.management.documentCenter.colFormat}</th>
                <th className="py-3 px-4 text-start font-semibold">{t.management.documentCenter.colVisibility}</th>
                <th className="py-3 px-4 text-end font-semibold">{t.management.documentCenter.colAction}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline">
              {documents.map((doc) => {
                const loc = localizeDoc(doc);
                return (
                  <tr key={doc.id} className="hover:bg-surface/60">
                    <td className="py-3 px-4 font-bold text-primary">
                      <div className="flex items-center gap-2">
                        <FileText className="w-4 h-4 text-secondary shrink-0" aria-hidden="true" />
                        <span>{loc.title}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-on-surface-muted">{loc.category}</td>
                    <td className="py-3 px-4 tabular-nums text-on-surface-muted">{formatDate(doc.date)}</td>
                    <td className="py-3 px-4 font-mono text-on-surface-muted">
                      <bdi dir="ltr">{doc.format} · {doc.size}</bdi>
                    </td>
                    <td className="py-3 px-4 font-semibold text-primary">{loc.visibility}</td>
                    <td className="py-3 px-4 text-end">
                      {doc.visibility === 'Только УК' ? (
                        <button
                          type="button"
                          onClick={() => publishDocument(doc.id)}
                          className="px-3 py-1 rounded-lg bg-accent text-white font-semibold cursor-pointer"
                        >
                          {t.management.documentCenter.publishResidentsBtn}
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-success font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          {t.management.documentCenter.publishedBadge}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={uploadOpen} onClose={() => setUploadOpen(false)} title={t.management.documentCenter.modalTitle}>
        <form onSubmit={handleUpload} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.documentCenter.docNameLabel}
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t.management.documentCenter.docNamePlaceholder}
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.documentCenter.categoryLabel}
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full min-w-0 max-w-full px-3 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              >
                <option value="Правила">{tDomain('documentCategory', 'Правила')}</option>
                <option value="Протоколы">{tDomain('documentCategory', 'Протоколы')}</option>
                <option value="Решения">{tDomain('documentCategory', 'Решения')}</option>
                <option value="Финансы">{tDomain('documentCategory', 'Финансы')}</option>
                <option value="Официальные">{tDomain('documentCategory', 'Официальные')}</option>
                <option value="Бланки">{tDomain('documentCategory', 'Бланки')}</option>
              </select>
            </div>
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.documentCenter.accessLabel}
              </label>
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as ComplexDocument['visibility'])}
                className="w-full min-w-0 max-w-full px-3 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              >
                <option value="Только УК">{tDomain('documentVisibility', 'Только УК')}</option>
                <option value="Все жильцы">{tDomain('documentVisibility', 'Все жильцы')}</option>
                <option value="Собственники">{tDomain('documentVisibility', 'Собственники')}</option>
                <option value="Блок A">{tDomain('documentVisibility', 'Блок A')}</option>
                <option value="Блок B">{tDomain('documentVisibility', 'Блок B')}</option>
              </select>
            </div>
          </div>
          <button
            type="submit"
            className="w-full py-2.5 rounded-xl bg-primary text-on-primary text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            {t.management.documentCenter.uploadSubmitBtn}
          </button>
        </form>
      </Modal>
    </div>
  );
}
