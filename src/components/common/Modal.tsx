import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidthClass?: string;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidthClass = 'max-w-lg',
}: ModalProps) {
  const { t } = useTranslation();

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-primary/45 backdrop-blur-[2px] flex items-center justify-center abr1-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="abr1-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`w-full min-w-0 ${maxWidthClass} bg-surface-card border border-outline rounded-2xl shadow-xl overflow-hidden abr1-modal-panel flex flex-col`}>
        <div className="px-4 sm:px-5 py-3.5 border-b border-outline flex items-center justify-between gap-3 min-w-0">
          <div className="min-w-0 flex-1">
            <h2 id="abr1-modal-title" className="text-base font-bold text-primary break-words">
              {title}
            </h2>
            {subtitle && <p className="text-xs text-on-surface-muted mt-0.5 break-words">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="abr1-touch-target rounded-xl flex items-center justify-center text-on-surface-muted hover:bg-surface hover:text-primary transition-colors shrink-0 cursor-pointer"
            aria-label={t.common.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-4 sm:p-5 overflow-y-auto overflow-x-hidden min-w-0">{children}</div>
      </div>
    </div>
  );
}
