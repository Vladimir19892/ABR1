import { PluralCategory, PluralForms } from '../i18n/types';
import { FinanceCurrency, LanguageCode } from '../types/abr1';

export const LOCALE_MAP: Record<LanguageCode, 'ru-RU' | 'tr-TR' | 'en-GB' | 'uk-UA' | 'fa-IR' | 'bs-BA'> = {
  ru: 'ru-RU',
  tr: 'tr-TR',
  en: 'en-GB',
  uk: 'uk-UA',
  fa: 'fa-IR',
  bs: 'bs-BA',
};

const ISTANBUL_TZ = 'Europe/Istanbul';

function getDateFormatOptions(lang: LanguageCode, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormatOptions {
  return {
    timeZone: ISTANBUL_TZ,
    ...(lang === 'fa' ? { calendar: 'gregory' } : {}),
    ...opts,
  };
}

export function formatCurrencyForLocale(
  amount: number,
  currency: FinanceCurrency,
  lang: LanguageCode,
  opts?: { signed?: boolean; invertSign?: boolean; fractionDigits?: number }
): string {
  const val = opts?.invertSign ? -amount : amount;
  const digits = opts?.fractionDigits ?? 2;
  const locale = LOCALE_MAP[lang] ?? 'ru-RU';
  const formatter = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });

  const absFormatted = formatter.format(Math.abs(val)).replace(/[\u200E\u200F]/g, '');

  if (opts?.signed) {
    if (val > 0) return `+${absFormatted}`;
    if (val < 0) return `−${absFormatted}`;
    return absFormatted;
  }

  if (val < 0) {
    return `−${absFormatted}`;
  }
  return absFormatted;
}

export function formatMinorCurrencyForLocale(
  minorAmount: number,
  currency: FinanceCurrency,
  lang: LanguageCode,
  opts?: { signed?: boolean; invertSign?: boolean; fractionDigits?: number }
): string {
  return formatCurrencyForLocale(minorAmount / 100, currency, lang, opts);
}

export function formatRateMicros(micros: number, lang: LanguageCode): string {
  const rate = micros / 1_000_000;
  const locale = LOCALE_MAP[lang] ?? 'ru-RU';
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(rate);
}

export const INITIAL_FX_RATE_STRINGS: Record<FinanceCurrency, string> = {
  TRY: '1',
  USD: '50.95',
  EUR: '55.17',
  GBP: '66.19',
};

export function getInitialFxRateInput(currency: FinanceCurrency): string {
  return currency === 'TRY' ? '' : INITIAL_FX_RATE_STRINGS[currency];
}

export function formatTRYForLocale(
  amount: number,
  lang: LanguageCode,
  opts?: { signed?: boolean; invertSign?: boolean; fractionDigits?: number }
): string {
  return formatCurrencyForLocale(amount, 'TRY', lang, opts);
}

export function formatTRY(amount: number, opts?: { signed?: boolean; invertSign?: boolean }): string {
  return formatTRYForLocale(amount, 'ru', opts);
}

export function formatNumberForLocale(
  value: number,
  lang: LanguageCode,
  opts?: Intl.NumberFormatOptions
): string {
  const locale = LOCALE_MAP[lang] ?? 'ru-RU';
  return new Intl.NumberFormat(locale, opts).format(value);
}

export function formatPercentForLocale(
  percentValue: number,
  lang: LanguageCode,
  fractionDigits = 1
): string {
  const locale = LOCALE_MAP[lang] ?? 'ru-RU';
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(percentValue / 100);
}

export function parseDateInput(input: string): { date: Date; hasTime: boolean; hasYear: boolean } | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // DD.MM.YYYY, HH:mm
  const dmyTime = /^(\d{2})\.(\d{2})\.(\d{4}),\s*(\d{2}):(\d{2})$/.exec(trimmed);
  if (dmyTime) {
    const d = Number(dmyTime[1]);
    const m = Number(dmyTime[2]);
    const y = Number(dmyTime[3]);
    const hh = Number(dmyTime[4]);
    const min = Number(dmyTime[5]);
    return {
      date: new Date(Date.UTC(y, m - 1, d, hh - 3, min, 0)),
      hasTime: true,
      hasYear: true,
    };
  }

  // DD.MM, HH:mm
  const dmTime = /^(\d{2})\.(\d{2}),\s*(\d{2}):(\d{2})$/.exec(trimmed);
  if (dmTime) {
    const d = Number(dmTime[1]);
    const m = Number(dmTime[2]);
    const hh = Number(dmTime[3]);
    const min = Number(dmTime[4]);
    return {
      date: new Date(Date.UTC(2026, m - 1, d, hh - 3, min, 0)),
      hasTime: true,
      hasYear: false,
    };
  }

  // DD.MM.YYYY
  const dmy = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(trimmed);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    const y = Number(dmy[3]);
    return {
      date: new Date(Date.UTC(y, m - 1, d, 12, 0, 0)),
      hasTime: false,
      hasYear: true,
    };
  }

  // YYYY-MM-DD
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    return {
      date: new Date(Date.UTC(y, m - 1, d, 12, 0, 0)),
      hasTime: false,
      hasYear: true,
    };
  }

  // YYYY-MM
  const ym = /^(\d{4})-(\d{2})$/.exec(trimmed);
  if (ym) {
    const y = Number(ym[1]);
    const m = Number(ym[2]);
    return {
      date: new Date(Date.UTC(y, m - 1, 15, 12, 0, 0)),
      hasTime: false,
      hasYear: true,
    };
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return { date: parsed, hasTime: true, hasYear: true };
  }

  return null;
}

export function formatDateForLocale(input: string | Date, lang: LanguageCode): string {
  const locale = LOCALE_MAP[lang] ?? 'ru-RU';
  const dateObj = input instanceof Date ? input : parseDateInput(input)?.date;
  if (!dateObj) return typeof input === 'string' ? input : '';
  return new Intl.DateTimeFormat(
    locale,
    getDateFormatOptions(lang, { year: 'numeric', month: '2-digit', day: '2-digit' })
  ).format(dateObj);
}

export function formatDateTimeForLocale(input: string, lang: LanguageCode): string {
  const locale = LOCALE_MAP[lang] ?? 'ru-RU';
  const parsed = parseDateInput(input);
  if (!parsed) return input;

  if (!parsed.hasYear) {
    const datePart = new Intl.DateTimeFormat(
      locale,
      getDateFormatOptions(lang, { month: '2-digit', day: '2-digit' })
    ).format(parsed.date);
    const timePart = new Intl.DateTimeFormat(
      locale,
      getDateFormatOptions(lang, { hour: '2-digit', minute: '2-digit', hour12: false })
    ).format(parsed.date);
    return `${datePart}, ${timePart}`;
  }

  if (!parsed.hasTime) {
    return formatDateForLocale(parsed.date, lang);
  }

  return new Intl.DateTimeFormat(
    locale,
    getDateFormatOptions(lang, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
  ).format(parsed.date);
}

export function formatMonthYearForLocale(periodKey: string, lang: LanguageCode): string {
  const locale = LOCALE_MAP[lang] ?? 'ru-RU';
  const parsed = parseDateInput(periodKey);
  if (!parsed) return periodKey;
  const raw = new Intl.DateTimeFormat(
    locale,
    getDateFormatOptions(lang, { month: 'long', year: 'numeric' })
  ).format(parsed.date);
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : raw;
}

export function formatMonthShortForLocale(periodKey: string, lang: LanguageCode): string {
  const locale = LOCALE_MAP[lang] ?? 'ru-RU';
  const parsed = parseDateInput(periodKey);
  if (!parsed) return periodKey;
  const raw = new Intl.DateTimeFormat(
    locale,
    getDateFormatOptions(lang, { month: 'short' })
  ).format(parsed.date);
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : raw;
}

export function formatWorkWindowForLocale(workWindow: string, lang: LanguageCode, fromPrefix: string): string {
  const withTimeRange = /^(\d{2}\.\d{2}\.\d{4}),\s*(\d{2}:\d{2})[–-](\d{2}:\d{2})$/.exec(workWindow.trim());
  if (withTimeRange) {
    const formattedDate = formatDateForLocale(withTimeRange[1], lang);
    return `${formattedDate}, ${withTimeRange[2]}–${withTimeRange[3]}`;
  }
  const fromDate = /^С\s+(\d{2}\.\d{2}\.\d{4})$/.exec(workWindow.trim());
  if (fromDate) {
    return `${fromPrefix} ${formatDateForLocale(fromDate[1], lang)}`;
  }
  return workWindow;
}

export function formatPluralForLocale(
  count: number,
  forms: PluralForms,
  lang: LanguageCode,
  extraParams?: Record<string, string | number>
): string {
  const locale = LOCALE_MAP[lang] ?? 'ru-RU';
  const pr = new Intl.PluralRules(locale);
  const category = pr.select(Math.abs(count)) as PluralCategory;
  const template =
    (category === 'one' && forms.one) ||
    (category === 'few' && forms.few) ||
    (category === 'many' && forms.many) ||
    forms.other ||
    forms.one;

  const formattedCount = formatNumberForLocale(count, lang);
  let out = template.replace(/\{count\}/g, formattedCount);
  if (extraParams) {
    for (const [k, v] of Object.entries(extraParams)) {
      out = out.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
  }
  return out;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || 'AB';
}

function getIstanbulParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: ISTANBUL_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  return {
    dd: map.day ?? '01',
    mm: map.month ?? '01',
    yyyy: map.year ?? '2026',
    hh: map.hour === '24' ? '00' : (map.hour ?? '00'),
    min: map.minute ?? '00',
  };
}

export function getTodayFormatted(): string {
  const { dd, mm, yyyy } = getIstanbulParts();
  return `${dd}.${mm}.${yyyy}`;
}

export function getNowFormatted(): string {
  const { dd, mm, yyyy, hh, min } = getIstanbulParts();
  return `${dd}.${mm}.${yyyy}, ${hh}:${min}`;
}

export function getCurrentPeriodKey(now = new Date()): string {
  const { mm, yyyy } = getIstanbulParts(now);
  return `${yyyy}-${mm}`;
}

export function shiftPeriodKey(periodKey: string, deltaMonths: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(periodKey.trim());
  if (!match) return periodKey;
  const baseYear = Number(match[1]);
  const baseMonthIndex = Number(match[2]) - 1;
  const shifted = new Date(Date.UTC(baseYear, baseMonthIndex + deltaMonths, 15));
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function getAvailablePeriodKeys(
  existingKeys: Iterable<string> = [],
  opts?: { monthsBack?: number; monthsForward?: number; now?: Date; order?: 'asc' | 'desc' }
): string[] {
  const monthsBack = opts?.monthsBack ?? 6;
  const monthsForward = opts?.monthsForward ?? 12;
  const current = getCurrentPeriodKey(opts?.now);
  const keys = new Set<string>();

  for (let offset = -monthsBack; offset <= monthsForward; offset += 1) {
    keys.add(shiftPeriodKey(current, offset));
  }

  for (const raw of existingKeys) {
    if (typeof raw === 'string' && /^\d{4}-\d{2}$/.test(raw.trim())) {
      keys.add(raw.trim());
    }
  }

  const sorted = Array.from(keys).sort((a, b) => a.localeCompare(b));
  return opts?.order === 'desc' ? sorted.reverse() : sorted;
}

export function formatApartmentCode(
  input: string | null | undefined,
  block?: 'A' | 'B' | null,
  unitNumber?: number | null
): string {
  if (
    (block === 'A' || block === 'B') &&
    typeof unitNumber === 'number' &&
    Number.isInteger(unitNumber) &&
    unitNumber >= 1
  ) {
    return `${block}-${String(unitNumber).padStart(2, '0')}`;
  }
  if (!input) return '';
  const trimmed = input.trim();
  if (!trimmed) return '';
  if (trimmed === 'Общий' || trimmed === 'Комплекс') {
    return trimmed;
  }
  const match = /^([ABab])-(\d{1,3})$/.exec(trimmed);
  if (match) {
    return `${match[1].toUpperCase()}-${String(Number(match[2])).padStart(2, '0')}`;
  }
  return '—';
}

export function formatFileBytes(bytes: number, formatNumber?: (val: number) => string): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const fmt = formatNumber ?? ((n: number) => String(n));
  if (bytes < 1024) return `${fmt(bytes)} B`;
  if (bytes < 1024 * 1024) return `${fmt(Math.max(1, Math.round(bytes / 1024)))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}


