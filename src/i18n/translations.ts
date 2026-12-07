import {
  Announcement,
  AuditLogEntry,
  ComplexDocument,
  InternalNote,
  LanguageCode,
  MaintenanceRequest,
  RequestMessage,
  RequestTimelineStep,
  Transaction,
} from '../types/abr1';
import {
  formatApartmentCode,
  formatDateTimeForLocale,
  formatMonthYearForLocale,
  formatPluralForLocale,
  formatTRYForLocale,
  formatWorkWindowForLocale,
} from '../utils/formatters';
import { bs } from './dictionaries/bs';
import { en } from './dictionaries/en';
import { fa } from './dictionaries/fa';
import { ru } from './dictionaries/ru';
import { tr } from './dictionaries/tr';
import { uk } from './dictionaries/uk';
import { SEED_CONTENT } from './seedContent';
import { TranslationDictionary } from './types';

export type { TranslationDictionary } from './types';

export const SUPPORTED_LANGUAGES: LanguageCode[] = ['ru', 'tr', 'en', 'uk', 'fa', 'bs'];

export const TRANSLATIONS: Record<LanguageCode, TranslationDictionary> = {
  ru,
  tr,
  en,
  uk,
  fa,
  bs,
};

export function isValidLanguageCode(value: unknown): value is LanguageCode {
  return typeof value === 'string' && SUPPORTED_LANGUAGES.includes(value as LanguageCode);
}

export function detectBrowserLanguage(): LanguageCode {
  if (typeof navigator === 'undefined') return 'ru';
  const candidates =
    Array.isArray(navigator.languages) && navigator.languages.length > 0
      ? navigator.languages
      : navigator.language
      ? [navigator.language]
      : [];

  for (const locale of candidates) {
    const base = String(locale).toLowerCase().split(/[-_]/)[0];
    if (isValidLanguageCode(base)) {
      return base;
    }
  }
  return 'ru';
}

export function getDictionary(lang?: LanguageCode): TranslationDictionary {
  if (lang && isValidLanguageCode(lang)) {
    return TRANSLATIONS[lang];
  }
  return TRANSLATIONS.ru;
}

export function interpolate(template: string, params?: Record<string, string | number>): string {
  if (!params) return template;
  let result = template;
  for (const [key, val] of Object.entries(params)) {
    result = result.replace(new RegExp(`\\{${key}\\}`, 'g'), String(val));
  }
  return result;
}

function warnMissingInDev(scope: string, key: string, lang: LanguageCode) {
  if (typeof import.meta !== 'undefined' && import.meta.env?.DEV && lang !== 'ru') {
    console.warn(`[i18n] Missing translation for ${scope}:"${key}" in locale "${lang}", falling back to "ru".`);
  }
}

export function translateDomainKey(
  lang: LanguageCode,
  section: keyof TranslationDictionary['domain'],
  rawKey: string
): string {
  const dict = getDictionary(lang);
  const ruDict = TRANSLATIONS.ru;
  const map = dict.domain[section] as unknown as Record<string, string> | undefined;
  const ruMap = ruDict.domain[section] as unknown as Record<string, string> | undefined;

  if (map && typeof map[rawKey] === 'string' && map[rawKey].length > 0) {
    return map[rawKey];
  }
  if (ruMap && typeof ruMap[rawKey] === 'string' && ruMap[rawKey].length > 0) {
    warnMissingInDev(`domain.${String(section)}`, rawKey, lang);
    return ruMap[rawKey];
  }
  return rawKey;
}

const RU_MONTH_YEAR_RE =
  /^(Январь|Февраль|Март|Апрель|Май|Июнь|Июль|Август|Сентябрь|Октябрь|Ноябрь|Декабрь)\s+\d{4}$/i;

export function localizePeriodLabel(periodKey: string, periodLabel: string, lang: LanguageCode): string {
  if (/^\d{4}-\d{2}$/.test(periodKey)) {
    const trimmed = periodLabel.trim();
    const isStandardPeriod =
      !trimmed ||
      trimmed === periodKey ||
      RU_MONTH_YEAR_RE.test(trimmed) ||
      SUPPORTED_LANGUAGES.some(
        (l) => formatMonthYearForLocale(periodKey, l).toLowerCase() === trimmed.toLowerCase()
      );
    if (isStandardPeriod) {
      return formatMonthYearForLocale(periodKey, lang);
    }
  }
  return periodLabel;
}

export function localizeApartmentRef(aptId: string, lang: LanguageCode): string {
  const t = getDictionary(lang);
  if (aptId === 'Общий') return t.common.all;
  if (aptId === 'Комплекс') return t.common.complexShort;
  return `${t.common.aptShort} ${formatApartmentCode(aptId)}`;
}

export function localizeTransaction(tx: Transaction, lang: LanguageCode) {
  const t = getDictionary(lang);
  const seedMatch = t.domain.seedTransactions[tx.id];
  const category = translateDomainKey(lang, 'txCategory', tx.category);
  const method = translateDomainKey(lang, 'paymentMethod', tx.method);
  const statusLabel = translateDomainKey(lang, 'txStatus', tx.statusLabel);
  const registeredBy = translateDomainKey(lang, 'systemActors', tx.registeredBy);
  const periodLabel = localizePeriodLabel(tx.periodKey, tx.periodLabel, lang);

  if (seedMatch) {
    return {
      title: seedMatch.title,
      description: seedMatch.description,
      category,
      method,
      statusLabel,
      registeredBy,
      periodLabel: lang === 'ru' ? tx.periodLabel : periodLabel,
    };
  }

  let title = tx.title;
  let description = tx.description;

  const payTitleMatch = /^Оплата \((.+)\)$/.exec(tx.title);
  if (payTitleMatch) {
    title = interpolate(t.domain.txTemplates.paymentTitle, {
      period: localizePeriodLabel(tx.periodKey, payTitleMatch[1], lang),
    });
  } else {
    const chgTitleMatch = /^Ежемесячный айдат \((.+)\)$/.exec(tx.title);
    if (chgTitleMatch) {
      title = interpolate(t.domain.txTemplates.chargeTitle, {
        period: localizePeriodLabel(tx.periodKey, chgTitleMatch[1], lang),
      });
    } else {
      const matTitleMatch = /^Материалы по заявке (.+)$/.exec(tx.title);
      if (matTitleMatch) {
        title = interpolate(t.domain.txTemplates.materialTitle, { id: matTitleMatch[1] });
      }
    }
  }

  const payDescMatch = /^(.+) · Кв\. (.+)$/.exec(tx.description);
  const chgDescMatch = /^Период: (.+) · Кв\. (.+)$/.exec(tx.description);
  const matDescMatch = /^Заявка (.+) \(Кв\. (.+)\)$/.exec(tx.description);

  if (chgDescMatch) {
    description = interpolate(t.domain.txTemplates.chargeDesc, {
      period: localizePeriodLabel(tx.periodKey, chgDescMatch[1], lang),
      apt: chgDescMatch[2],
    });
  } else if (payDescMatch) {
    description = interpolate(t.domain.txTemplates.paymentDesc, {
      method: translateDomainKey(lang, 'paymentMethod', payDescMatch[1]),
      apt: payDescMatch[2],
    });
  } else if (matDescMatch) {
    description = interpolate(t.domain.txTemplates.materialDesc, {
      id: matDescMatch[1],
      apt: matDescMatch[2],
    });
  }

  return {
    title,
    description,
    category,
    method,
    statusLabel,
    registeredBy,
    periodLabel,
  };
}

export function localizeAnnouncement(ann: Announcement, lang: LanguageCode) {
  const t = getDictionary(lang);
  const seed = SEED_CONTENT[lang]?.announcements?.[ann.id];
  const category = translateDomainKey(lang, 'announcementCategory', ann.category);
  const audience = translateDomainKey(lang, 'announcementAudience', ann.audience);
  const status = translateDomainKey(lang, 'announcementStatus', ann.status);
  const responsible =
    TRANSLATIONS.ru.domain.assignees[ann.responsible] && !TRANSLATIONS.ru.domain.systemActors[ann.responsible]
      ? translateDomainKey(lang, 'assignees', ann.responsible)
      : translateDomainKey(lang, 'systemActors', ann.responsible);
  const workWindow = ann.workWindow
    ? formatWorkWindowForLocale(ann.workWindow, lang, t.home.workTimePrefix)
    : undefined;

  return {
    title: seed?.title ?? ann.title,
    summary: seed?.summary ?? ann.summary,
    body: seed?.body ?? ann.body,
    attachmentName: seed?.attachmentName ?? ann.attachmentName,
    category,
    audience,
    status,
    responsible,
    workWindow,
  };
}

export function localizeDocument(doc: ComplexDocument, lang: LanguageCode) {
  const t = getDictionary(lang);
  const seed = SEED_CONTENT[lang]?.documents?.[doc.id];
  const category = translateDomainKey(lang, 'documentCategory', doc.category);
  const visibility = translateDomainKey(lang, 'documentVisibility', doc.visibility);

  if (seed) {
    return {
      title: seed.title,
      summary: seed.summary,
      previewParagraphs: seed.previewParagraphs,
      category,
      visibility,
    };
  }

  const isLegacyUploadedBoilerplate =
    doc.summary === `${doc.title} (${doc.category}). Опубликовано управляющей компанией ABR1.` &&
    doc.previewParagraphs.length === 1 &&
    doc.previewParagraphs[0]?.heading === 'Общие сведения';

  if (doc.systemTemplate === 'uploaded_default' || isLegacyUploadedBoilerplate) {
    return {
      title: doc.title,
      summary: interpolate(t.domain.documentTemplates.uploadedSummary, {
        title: doc.title,
        category,
      }),
      previewParagraphs: [
        {
          heading: t.domain.documentTemplates.uploadedHeading,
          text: interpolate(t.domain.documentTemplates.uploadedBody, {
            title: doc.title,
            visibility,
          }),
        },
      ],
      category,
      visibility,
    };
  }

  return {
    title: doc.title,
    summary: doc.summary,
    previewParagraphs: doc.previewParagraphs,
    category,
    visibility,
  };
}

export function localizeRequest(req: MaintenanceRequest, lang: LanguageCode) {
  const t = getDictionary(lang);
  const seed = SEED_CONTENT[lang]?.requests?.[req.id];
  const category = translateDomainKey(lang, 'requestCategory', req.category);
  const preferredContact = translateDomainKey(lang, 'preferredContact', req.preferredContact);
  const priority = translateDomainKey(lang, 'requestPriority', req.priority);
  const status = translateDomainKey(lang, 'requestStatus', req.status);
  const assignee = translateDomainKey(lang, 'assignees', req.assignee);

  const additionMarker = ' Дополнение: ';
  const parts = req.description.split(additionMarker);
  const baseDescription = seed?.description ?? parts[0];
  let description = baseDescription;
  if (parts.length > 1) {
    const formattedAdditions = parts
      .slice(1)
      .map((part) => `${t.common.additionPrefix} ${part}`)
      .join(' ');
    description = `${baseDescription} ${formattedAdditions}`;
  }

  const completionComment =
    seed?.completionComment ??
    (req.completionComment === 'Работы выполнены специалистом комплекса, проверка проведена.'
      ? t.requestDetails.completedBannerTitle
      : req.completionComment);

  return {
    title: seed?.title ?? req.title,
    description,
    completionComment,
    category,
    preferredContact,
    priority,
    status,
    assignee,
  };
}

export function localizeTimelineStep(step: RequestTimelineStep, lang: LanguageCode) {
  const t = getDictionary(lang);
  let label = translateDomainKey(lang, 'timelineLabels', step.label);
  const statusLabelMatch = /^Статус:\s*(.+)$/.exec(step.label);
  if (statusLabelMatch) {
    const localizedStatus = translateDomainKey(lang, 'requestStatus', statusLabelMatch[1]);
    label = `${t.common.status}: ${localizedStatus}`;
  }

  let timestamp = step.timestamp;
  if (step.timestamp === 'Ожидается') {
    timestamp = t.common.expected;
  } else if (step.timestamp.startsWith('Текущий этап · ')) {
    const rawDate = step.timestamp.slice('Текущий этап · '.length);
    timestamp = `${t.domain.timelineCurrentStagePrefix} · ${formatDateTimeForLocale(rawDate, lang)}`;
  } else {
    timestamp = formatDateTimeForLocale(step.timestamp, lang);
  }

  return { label, timestamp };
}

export function localizeRequestMessage(msg: RequestMessage, requestId: string, lang: LanguageCode) {
  const t = getDictionary(lang);
  const seed = SEED_CONTENT[lang]?.requests?.[requestId]?.messages?.[msg.id];
  let senderName = msg.senderName;
  if (msg.senderName === 'Управляющая компания ABR1') {
    senderName = t.domain.systemActors['Управляющая компания ABR1'] ?? msg.senderName;
  } else {
    const youMatch = /^Вы \((?:Кв\.\s*)?(.+)\)$/.exec(msg.senderName);
    if (youMatch) {
      senderName = interpolate(t.common.youPrefix, {
        apt: `${t.common.aptShort} ${youMatch[1]}`,
      });
    }
  }
  return {
    senderName,
    text: seed ?? msg.text,
    timestamp: formatDateTimeForLocale(msg.timestamp, lang),
  };
}

export function localizeInternalNote(note: InternalNote, requestId: string, lang: LanguageCode) {
  const seed = SEED_CONTENT[lang]?.requests?.[requestId]?.internalNotes?.[note.id];
  return {
    author: translateDomainKey(lang, 'systemActors', note.author),
    text: seed ?? note.text,
    timestamp: formatDateTimeForLocale(note.timestamp, lang),
  };
}

export function localizeAuditEntry(entry: AuditLogEntry, lang: LanguageCode) {
  const t = getDictionary(lang);
  const user = translateDomainKey(lang, 'systemActors', entry.user);
  const timestamp = formatDateTimeForLocale(entry.timestamp, lang);

  if (entry.event) {
    const ev = entry.event;
    switch (ev.type) {
      case 'PAYMENT_REGISTERED':
        return {
          user,
          action: translateDomainKey(
            lang,
            'auditActions',
            ev.isAdvance ? 'Регистрация аванса' : 'Регистрация платежа'
          ),
          target: `${t.common.aptShort} ${formatApartmentCode(ev.apartmentId)}`,
          change: interpolate(t.domain.auditChangeTemplates.balanceChange, {
            from: formatTRYForLocale(ev.oldBalance, lang),
            to: formatTRYForLocale(ev.newBalance, lang),
          }),
          timestamp,
        };
      case 'MONTHLY_CHARGE_CREATED': {
        const scopeLabel =
          ev.scope === 'all' ? t.common.complexShort : ev.scope === 'A' ? t.common.blockA : t.common.blockB;
        return {
          user,
          action: translateDomainKey(lang, 'auditActions', 'Массовое начисление'),
          target: interpolate(t.domain.auditTargets.bulkTarget, {
            apartments: formatPluralForLocale(ev.count, t.plurals.apartmentsShort, lang),
            scope: scopeLabel,
          }),
          change: interpolate(t.domain.auditChangeTemplates.perApt, {
            amount: formatTRYForLocale(ev.amount, lang),
            period: localizePeriodLabel(ev.periodKey, ev.periodLabel ?? ev.periodKey, lang),
          }),
          timestamp,
        };
      }
      case 'DEBT_REMINDER_SENT':
        return {
          user,
          action: translateDomainKey(lang, 'auditActions', 'Напоминание о долге'),
          target: `${t.common.aptShort} ${formatApartmentCode(ev.apartmentId)}`,
          change: t.domain.auditChangeTemplates.sentOwner,
          timestamp,
        };
      case 'REQUEST_STATUS_UPDATED':
        return {
          user,
          action: translateDomainKey(lang, 'auditActions', 'Обновление заявки'),
          target: ev.requestId,
          change: interpolate(t.domain.auditChangeTemplates.newStatus, {
            status: translateDomainKey(lang, 'requestStatus', ev.status),
          }),
          timestamp,
        };
      case 'PERSON_ACCESS_TOGGLED':
        return {
          user,
          action: translateDomainKey(
            lang,
            'auditActions',
            ev.active ? 'Восстановление доступа' : 'Приостановка доступа'
          ),
          target: ev.personName,
          change: ev.active
            ? t.domain.auditChangeTemplates.accessActive
            : t.domain.auditChangeTemplates.accessSuspended,
          timestamp,
        };
      case 'COMPLEX_SETTINGS_UPDATED':
        return {
          user,
          action: translateDomainKey(lang, 'auditActions', 'Изменение настроек'),
          target: t.domain.auditTargets.complexSettings,
          change: t.domain.auditChangeTemplates.settingsSaved,
          timestamp,
        };
    }
  }

  const action = translateDomainKey(lang, 'auditActions', entry.action);

  let target = entry.target;
  if (target.startsWith('Кв. ')) {
    target = `${t.common.aptShort} ${formatApartmentCode(target.slice(4))}`;
  } else if (target === 'ABR1 Settings') {
    target = t.domain.auditTargets.complexSettings;
  } else {
    const bulkTargetMatch = /^(\d+)\s*кв\.\s*\((.+)\)$/.exec(target);
    if (bulkTargetMatch) {
      const scopeRaw = bulkTargetMatch[2];
      const scopeLabel =
        scopeRaw === 'ABR1'
          ? t.common.complexShort
          : scopeRaw === 'Блок A'
          ? t.common.blockA
          : scopeRaw === 'Блок B'
          ? t.common.blockB
          : scopeRaw;
      target = interpolate(t.domain.auditTargets.bulkTarget, {
        apartments: formatPluralForLocale(Number(bulkTargetMatch[1]), t.plurals.apartmentsShort, lang),
        scope: scopeLabel,
      });
    }
  }

  let change = entry.change;
  const parseNum = (s: string) => Number(s.replace(/[\s\u00a0\u202f]/g, '').replace('−', '-').replace(',', '.'));

  if (change === 'Отправлено уведомление собственнику') {
    change = t.domain.auditChangeTemplates.sentOwner;
  } else if (change === 'Доступ активен') {
    change = t.domain.auditChangeTemplates.accessActive;
  } else if (change === 'Доступ приостановлен') {
    change = t.domain.auditChangeTemplates.accessSuspended;
  } else if (change === 'Параметры комплекса сохранены') {
    change = t.domain.auditChangeTemplates.settingsSaved;
  } else if (change.startsWith('Новый статус: ')) {
    const rawStatus = change.slice('Новый статус: '.length);
    change = interpolate(t.domain.auditChangeTemplates.newStatus, {
      status: translateDomainKey(lang, 'requestStatus', rawStatus),
    });
  } else {
    const debtMatch = /^Долг (.+) ₺ → (.+) ₺$/.exec(change);
    const balMatch = /^Баланс (.+) ₺ → (.+) ₺$/.exec(change);
    const bulkChangeMatch = /^\+(.+) ₺ \/ кв\. \((.+)\)$/.exec(change);
    if (debtMatch) {
      change = interpolate(t.domain.auditChangeTemplates.debtToZero, {
        from: formatTRYForLocale(parseNum(debtMatch[1]), lang),
        to: formatTRYForLocale(parseNum(debtMatch[2]), lang),
      });
    } else if (balMatch) {
      change = interpolate(t.domain.auditChangeTemplates.balanceChange, {
        from: formatTRYForLocale(parseNum(balMatch[1]), lang),
        to: formatTRYForLocale(parseNum(balMatch[2]), lang),
      });
    } else if (bulkChangeMatch) {
      change = interpolate(t.domain.auditChangeTemplates.perApt, {
        amount: formatTRYForLocale(parseNum(bulkChangeMatch[1]), lang),
        period: localizePeriodLabel('', bulkChangeMatch[2], lang),
      });
    }
  }

  return {
    user,
    action,
    target,
    change,
    timestamp,
  };
}
