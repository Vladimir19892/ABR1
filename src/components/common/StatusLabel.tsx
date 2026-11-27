import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Hammer,
  Package,
  XCircle,
  FileText,
} from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { RequestPriority, RequestStatus } from '../../types/abr1';

export function RequestStatusLabel({ status }: { status: RequestStatus }) {
  const { tDomain } = useTranslation();
  const map: Record<
    RequestStatus,
    { cls: string; Icon: typeof Clock }
  > = {
    'Новая': { cls: 'text-secondary bg-accent-surface', Icon: FileText },
    'Принята': { cls: 'text-secondary bg-accent-surface', Icon: Clock },
    'В работе': { cls: 'text-warning-text bg-warning-surface', Icon: Hammer },
    'Ожидает материалов': { cls: 'text-warning-text bg-warning-surface', Icon: Package },
    'Выполнена': { cls: 'text-success bg-success-surface', Icon: CheckCircle2 },
    'Закрыта': { cls: 'text-on-surface-muted bg-surface', Icon: CheckCircle2 },
    'Отменена': { cls: 'text-danger bg-danger-surface', Icon: XCircle },
  };
  const { cls, Icon } = map[status] ?? { cls: 'text-on-surface-muted bg-surface', Icon: Clock };

  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap ${cls}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      {tDomain('requestStatus', status)}
    </span>
  );
}

export function PriorityLabel({ priority }: { priority: RequestPriority }) {
  const { tDomain } = useTranslation();
  const isUrgent = priority === 'Срочная' || priority === 'Высокий';
  const isMedium = priority === 'Средний';
  return (
    <span
      className={`inline-flex items-center gap-1 text-xs font-semibold ${
        isUrgent ? 'text-danger' : isMedium ? 'text-warning-text' : 'text-on-surface-muted'
      }`}
    >
      {isUrgent && <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
      {tDomain('requestPriority', priority)}
    </span>
  );
}
