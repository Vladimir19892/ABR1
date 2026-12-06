import { useAbr1 } from '../store/abr1Store';
import {
  Announcement,
  AuditLogEntry,
  ComplexDocument,
  FinanceCurrency,
  InternalNote,
  MaintenanceRequest,
  RequestMessage,
  RequestTimelineStep,
  Transaction,
} from '../types/abr1';
import {
  formatCurrencyForLocale,
  formatDateForLocale,
  formatDateTimeForLocale,
  formatMinorCurrencyForLocale,
  formatMonthShortForLocale,
  formatMonthYearForLocale,
  formatNumberForLocale,
  formatPercentForLocale,
  formatPluralForLocale,
  formatRateMicros,
  formatTRYForLocale,
} from '../utils/formatters';
import {
  getDictionary,
  interpolate,
  localizeAnnouncement,
  localizeAuditEntry,
  localizeDocument,
  localizeInternalNote,
  localizeRequest,
  localizeRequestMessage,
  localizeTimelineStep,
  localizeTransaction,
  translateDomainKey,
} from './translations';
import { PluralForms, TranslationDictionary } from './types';

export function useTranslation() {
  const { language, setLanguage } = useAbr1();
  const t = getDictionary(language);

  return {
    t,
    lang: language,
    dir: t.dir,
    isRtl: t.dir === 'rtl',
    locale: t.locale,
    setLanguage,
    format: interpolate,
    plural: (count: number, forms: PluralForms, extraParams?: Record<string, string | number>) =>
      formatPluralForLocale(count, forms, language, extraParams),
    formatMoney: (amount: number, opts?: { signed?: boolean; invertSign?: boolean; fractionDigits?: number }) =>
      formatTRYForLocale(amount, language, opts),
    formatCurrency: (
      amount: number,
      currency: FinanceCurrency,
      opts?: { signed?: boolean; invertSign?: boolean; fractionDigits?: number }
    ) => formatCurrencyForLocale(amount, currency, language, opts),
    formatMinorMoney: (
      minorAmount: number,
      currency: FinanceCurrency = 'TRY',
      opts?: { signed?: boolean; invertSign?: boolean; fractionDigits?: number }
    ) => formatMinorCurrencyForLocale(minorAmount, currency, language, opts),
    formatRate: (micros: number) => formatRateMicros(micros, language),
    formatNumber: (value: number, opts?: Intl.NumberFormatOptions) =>
      formatNumberForLocale(value, language, opts),
    formatPercent: (percentValue: number, fractionDigits = 1) =>
      formatPercentForLocale(percentValue, language, fractionDigits),
    formatDate: (input: string | Date) => formatDateForLocale(input, language),
    formatDateTime: (input: string) => formatDateTimeForLocale(input, language),
    formatMonthYear: (periodKey: string) => formatMonthYearForLocale(periodKey, language),
    formatMonthShort: (periodKey: string) => formatMonthShortForLocale(periodKey, language),
    tDomain: (section: keyof TranslationDictionary['domain'], rawKey: string) =>
      translateDomainKey(language, section, rawKey),
    localizeTx: (tx: Transaction) => localizeTransaction(tx, language),
    localizeAnn: (ann: Announcement) => localizeAnnouncement(ann, language),
    localizeDoc: (doc: ComplexDocument) => localizeDocument(doc, language),
    localizeReq: (req: MaintenanceRequest) => localizeRequest(req, language),
    localizeStep: (step: RequestTimelineStep) => localizeTimelineStep(step, language),
    localizeMsg: (msg: RequestMessage, requestId: string) => localizeRequestMessage(msg, requestId, language),
    localizeNote: (note: InternalNote, requestId: string) => localizeInternalNote(note, requestId, language),
    localizeAudit: (entry: AuditLogEntry) => localizeAuditEntry(entry, language),
  };
}
