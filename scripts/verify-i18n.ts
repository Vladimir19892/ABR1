import fs from 'node:fs';
import path from 'node:path';
import {
  interpolate,
  localizeAuditEntry,
  localizeDocument,
  localizePeriodLabel,
  localizeRequest,
  localizeRequestMessage,
  localizeTransaction,
  SUPPORTED_LANGUAGES,
  TRANSLATIONS,
} from '../src/i18n/translations';
import { INITIAL_AUDIT_LOG, INITIAL_REQUESTS } from '../src/data/seedData';
import { AuditLogEntry, ComplexDocument, LanguageCode, MaintenanceRequest, Transaction } from '../src/types/abr1';
import { formatMonthYearForLocale, getAvailablePeriodKeys } from '../src/utils/formatters';

let failures = 0;

function fail(msg: string) {
  failures += 1;
  console.error(`FAIL: ${msg}`);
}

function assert(cond: boolean, msg: string) {
  if (!cond) fail(msg);
}

function extractPlaceholders(template: string): string[] {
  const matches = template.match(/\{([a-zA-Z0-9_]+)\}/g) ?? [];
  return Array.from(new Set(matches.map((m) => m.slice(1, -1)))).sort();
}

function collectLeafStrings(obj: unknown, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  if (typeof obj === 'string') {
    out[prefix] = obj;
    return out;
  }
  if (Array.isArray(obj)) {
    obj.forEach((item, idx) => collectLeafStrings(item, `${prefix}[${idx}]`, out));
    return out;
  }
  if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      const next = prefix ? `${prefix}.${k}` : k;
      collectLeafStrings(v, next, out);
    }
  }
  return out;
}

function getByPath(root: unknown, parts: string[]): unknown {
  let curr: unknown = root;
  for (const part of parts) {
    if (curr && typeof curr === 'object' && part in (curr as Record<string, unknown>)) {
      curr = (curr as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return curr;
}

function verifyDictionaryParity() {
  const counts: Record<string, number> = {};
  const ruLeaves = collectLeafStrings(TRANSLATIONS.ru);

  for (const lang of SUPPORTED_LANGUAGES) {
    const leaves = collectLeafStrings(TRANSLATIONS[lang]);
    counts[lang] = Object.keys(leaves).length;

    for (const [key, ruVal] of Object.entries(ruLeaves)) {
      if (key.startsWith('plurals.')) continue;
      if (!(key in leaves)) {
        fail(`Missing dictionary key "${key}" in locale "${lang}"`);
        continue;
      }
      const ruPh = extractPlaceholders(ruVal);
      const langPh = extractPlaceholders(leaves[key]);
      if (JSON.stringify(ruPh) !== JSON.stringify(langPh)) {
        fail(
          `Placeholder mismatch in "${key}" for "${lang}": expected [${ruPh.join(', ')}], got [${langPh.join(', ')}]`
        );
      }
    }

    for (const key of Object.keys(leaves)) {
      if (key.startsWith('plurals.')) continue;
      if (!(key in ruLeaves)) {
        fail(`Extra dictionary key "${key}" in locale "${lang}" missing from "ru"`);
      }
    }

    const expectedPluralForms: Record<LanguageCode, string[]> = {
      ru: ['one', 'few', 'many', 'other'],
      uk: ['one', 'few', 'many', 'other'],
      bs: ['one', 'few', 'other'],
      tr: ['one', 'other'],
      en: ['one', 'other'],
      fa: ['one', 'other'],
    };

    for (const [pluralKey, forms] of Object.entries(TRANSLATIONS[lang].plurals)) {
      const actualKeys = Object.keys(forms).sort();
      const expected = [...expectedPluralForms[lang]].sort();
      assert(
        JSON.stringify(actualKeys) === JSON.stringify(expected),
        `Plural forms mismatch in ${lang}.plurals.${pluralKey}: expected [${expected.join(', ')}], got [${actualKeys.join(', ')}]`
      );
      for (const formVal of Object.values(forms)) {
        assert(
          typeof formVal === 'string' && formVal.includes('{count}'),
          `Missing {count} in ${lang}.plurals.${pluralKey}`
        );
      }
    }
  }

  console.log('Dictionary leaf counts:', JSON.stringify(counts));
}

function getAllSourceFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...getAllSourceFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

function skipStringOrComment(code: string, i: number): number {
  const ch = code[i];
  const next = code[i + 1];
  if (ch === '/' && next === '/') {
    const nl = code.indexOf('\n', i);
    return nl === -1 ? code.length : nl + 1;
  }
  if (ch === '/' && next === '*') {
    const end = code.indexOf('*/', i + 2);
    return end === -1 ? code.length : end + 2;
  }
  if (ch === '\'' || ch === '"' || ch === '`') {
    let j = i + 1;
    while (j < code.length) {
      if (code[j] === '\\') {
        j += 2;
        continue;
      }
      if (ch === '`' && code[j] === '$' && code[j + 1] === '{') {
        j += 2;
        let depth = 1;
        while (j < code.length && depth > 0) {
          if (code[j] === '\'' || code[j] === '"' || code[j] === '`' || (code[j] === '/' && (code[j + 1] === '/' || code[j + 1] === '*'))) {
            j = skipStringOrComment(code, j);
            continue;
          }
          if (code[j] === '{') depth += 1;
          else if (code[j] === '}') depth -= 1;
          j += 1;
        }
        continue;
      }
      if (code[j] === ch) return j + 1;
      j += 1;
    }
    return code.length;
  }
  return i;
}

function splitTopLevelArgs(argSource: string): string[] {
  const args: string[] = [];
  let start = 0;
  let paren = 0;
  let brace = 0;
  let bracket = 0;
  let i = 0;

  while (i < argSource.length) {
    const skipped = skipStringOrComment(argSource, i);
    if (skipped > i) {
      i = skipped;
      continue;
    }
    const ch = argSource[i];
    if (ch === '(') paren += 1;
    else if (ch === ')') paren -= 1;
    else if (ch === '{') brace += 1;
    else if (ch === '}') brace -= 1;
    else if (ch === '[') bracket += 1;
    else if (ch === ']') bracket -= 1;
    else if (ch === ',' && paren === 0 && brace === 0 && bracket === 0) {
      args.push(argSource.slice(start, i).trim());
      start = i + 1;
    }
    i += 1;
  }

  const tail = argSource.slice(start).trim();
  if (tail) args.push(tail);
  return args;
}

function extractTopLevelObjectKeys(objExpr: string): string[] | null {
  const trimmed = objExpr.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null;
  const inner = trimmed.slice(1, -1);
  const props = splitTopLevelArgs(inner);
  const keys: string[] = [];
  for (const prop of props) {
    if (!prop) continue;
    if (prop.startsWith('...')) return null; // dynamic spread
    const keyMatch = /^['"]?([a-zA-Z0-9_]+)['"]?\s*(?::|$)/.exec(prop);
    if (keyMatch) {
      keys.push(keyMatch[1]);
    }
  }
  return Array.from(new Set(keys)).sort();
}

function resolveDictChain(expr: string): string[] | null {
  const normalized = expr.replace(/\s+/g, '');
  const simpleMatch = /^(?:t|dict|bundle|nextBundle)\.([a-zA-Z0-9_.]+)$/.exec(normalized);
  if (simpleMatch) return simpleMatch[1].split('.');
  const fnMatch = /^getDictionary\([^)]+\)\.([a-zA-Z0-9_.]+)$/.exec(normalized);
  if (fnMatch) return fnMatch[1].split('.');
  return null;
}

function verifyFormatCallsInSource() {
  const srcFiles = getAllSourceFiles(path.resolve('src'));
  let checkedCalls = 0;

  for (const filePath of srcFiles) {
    const code = fs.readFileSync(filePath, 'utf8');
    const relPath = path.relative(process.cwd(), filePath);
    let i = 0;

    while (i < code.length) {
      const skipped = skipStringOrComment(code, i);
      if (skipped > i) {
        i = skipped;
        continue;
      }

      const slice = code.slice(i);
      const callMatch = /^(format|interpolate)\s*\(/.exec(slice);
      const prevChar = i > 0 ? code[i - 1] : '';
      if (callMatch && !/[a-zA-Z0-9_.]/.test(prevChar)) {
        const openParenIdx = i + callMatch[0].length - 1;
        let depth = 1;
        let j = openParenIdx + 1;
        while (j < code.length && depth > 0) {
          const skipInner = skipStringOrComment(code, j);
          if (skipInner > j) {
            j = skipInner;
            continue;
          }
          if (code[j] === '(') depth += 1;
          else if (code[j] === ')') depth -= 1;
          j += 1;
        }

        if (depth === 0) {
          const rawArgs = code.slice(openParenIdx + 1, j - 1);
          const args = splitTopLevelArgs(rawArgs);
          if (args.length >= 1) {
            const chain = resolveDictChain(args[0]);
            if (chain) {
              const line = code.slice(0, i).split('\n').length;
              const template = getByPath(TRANSLATIONS.ru, chain);
              if (typeof template !== 'string') {
                fail(`${relPath}:${line} ${callMatch[1]}(t.${chain.join('.')}) does not resolve to a string`);
              } else {
                checkedCalls += 1;
                const expectedPh = extractPlaceholders(template);
                const providedKeys = args[1] ? extractTopLevelObjectKeys(args[1]) : [];
                if (expectedPh.length > 0 && providedKeys === null && args[1]?.includes('...')) {
                  // dynamic object spread, skip strict key check
                } else if (expectedPh.length > 0 && (!args[1] || providedKeys === null)) {
                  fail(
                    `${relPath}:${line} ${callMatch[1]}(t.${chain.join('.')}) requires object literal with [${expectedPh.join(', ')}], got "${args[1] ?? ''}"`
                  );
                } else if (providedKeys !== null && JSON.stringify(expectedPh) !== JSON.stringify(providedKeys)) {
                  fail(
                    `${relPath}:${line} ${callMatch[1]}(t.${chain.join('.')}) placeholder mismatch: template expects [${expectedPh.join(', ')}], call provides [${providedKeys.join(', ')}]`
                  );
                }
              }
            }
          }
        }
        i = openParenIdx + 1;
        continue;
      }

      i += 1;
    }
  }

  assert(checkedCalls >= 45, `Expected >=45 verified format()/interpolate() calls, found ${checkedCalls}`);
  console.log(`Verified ${checkedCalls} format()/interpolate() calls across src/ with 0 placeholder mismatches.`);
}

function verifyDynamicLocalizationScenarios() {
  // 1. Audit log: structured events + legacy entries across all 6 languages
  const dynamicEntries: AuditLogEntry[] = [
    {
      id: 'AUD-PAY',
      timestamp: '27.11.2026, 12:00',
      user: 'М. Йылмаз',
      action: 'Регистрация платежа',
      target: 'Кв. B-12',
      change: 'Баланс 4 800,00 ₺ → 2 400,00 ₺',
      event: { type: 'PAYMENT_REGISTERED', apartmentId: 'B-12', oldBalance: 4800, newBalance: 2400 },
    },
    {
      id: 'AUD-BULK',
      timestamp: '27.11.2026, 12:05',
      user: 'М. Йылмаз',
      action: 'Массовое начисление',
      target: '40 кв. (ABR1)',
      change: '+2 400,00 ₺ / кв. (Декабрь 2026)',
      event: {
        type: 'MONTHLY_CHARGE_CREATED',
        count: 40,
        scope: 'all',
        amount: 2400,
        periodKey: '2026-12',
        periodLabel: 'December 2026',
      },
    },
    {
      id: 'AUD-SET',
      timestamp: '27.11.2026, 12:10',
      user: 'М. Йылмаз',
      action: 'Изменение настроек',
      target: 'ABR1 Settings',
      change: 'Параметры комплекса сохранены',
      event: { type: 'COMPLEX_SETTINGS_UPDATED' },
    },
    ...INITIAL_AUDIT_LOG,
  ];

  for (const lang of SUPPORTED_LANGUAGES) {
    const dict = TRANSLATIONS[lang];
    for (const entry of dynamicEntries) {
      const loc = localizeAuditEntry(entry, lang);
      assert(!/\{[a-zA-Z0-9_]+\}/.test(loc.action + loc.target + loc.change), `Unreplaced placeholder in audit ${entry.id} (${lang})`);
      if (lang !== 'ru' && lang !== 'uk') {
        assert(!/[А-Яа-яЁё]/.test(loc.action + loc.target + loc.change), `Untranslated Cyrillic in audit ${entry.id} (${lang}): ${loc.action} | ${loc.target} | ${loc.change}`);
      }
      if (lang === 'uk') {
        assert(
          !/[ЁёЪъЫыЭэ]|Регистрация|Массовое|Начисление|Изменение|Перевод|Напоминание|Долг|Параметры|сформированы/.test(
            `${loc.action} ${loc.target} ${loc.change}`
          ),
          `Russian leak in Ukrainian audit ${entry.id}: ${loc.action} | ${loc.target} | ${loc.change}`
        );
      }
      if (entry.id === 'AUD-SET') {
        assert(loc.target === dict.domain.auditTargets.complexSettings, `Expected localized settings target for ${lang}, got "${loc.target}"`);
      }
      if (entry.id === 'AUD-BULK') {
        const decExpected = formatMonthYearForLocale('2026-12', lang);
        assert(loc.change.includes(decExpected), `Expected localized period "${decExpected}" in AUD-BULK for ${lang}, got "${loc.change}"`);
      }
    }
  }

  // 2. Request senderName (youPrefix) without double apt or literal {apt}
  for (const lang of SUPPORTED_LANGUAGES) {
    const msgLoc = localizeRequestMessage(
      {
        id: 'MSG-TEST',
        senderRole: 'resident',
        senderName: 'Вы (Кв. A-8)',
        timestamp: '27.11.2026, 14:00',
        text: 'User custom message stays verbatim',
      },
      '#ABR1-99999',
      lang
    );
    assert(!msgLoc.senderName.includes('{apt}'), `Literal {apt} in senderName for ${lang}: ${msgLoc.senderName}`);
    assert((msgLoc.senderName.match(/A-8/g) ?? []).length === 1, `Duplicate apt in senderName for ${lang}: ${msgLoc.senderName}`);
    assert(msgLoc.text === 'User custom message stays verbatim', `User message text mutated in ${lang}`);
  }

  // 3. Request appendRequestDescription for both seed and user-created requests
  const seedReqWithAppend: MaintenanceRequest = {
    ...INITIAL_REQUESTS[0],
    description: `${INITIAL_REQUESTS[0].description} Дополнение: Капает сильнее Дополнение: Подставили ведро`,
  };
  const customReqWithAppend: MaintenanceRequest = {
    id: '#ABR1-00999',
    apartmentId: 'A-8',
    residentName: 'Елена Ковалёва',
    category: 'Электрика',
    title: 'Custom door bell issue',
    description: 'Door bell stopped ringing Дополнение: Checked battery',
    preferredContact: 'Чат в приложении',
    priority: 'Обычная',
    status: 'Новая',
    createdAt: '27.11.2026, 10:00',
    updatedAt: '27.11.2026, 10:15',
    periodKey: '2026-11',
    assignee: 'На рассмотрении УК',
    photos: [],
    timeline: [],
    messages: [],
    internalNotes: [],
  };

  for (const lang of SUPPORTED_LANGUAGES) {
    const dict = TRANSLATIONS[lang];
    const locSeed = localizeRequest(seedReqWithAppend, lang);
    assert(locSeed.description.includes(`${dict.common.additionPrefix} Капает сильнее`), `Missing localized additionPrefix on seed request in ${lang}`);
    assert(locSeed.description.includes(`${dict.common.additionPrefix} Подставили ведро`), `Missing localized 2nd additionPrefix on seed request in ${lang}`);
    assert(!locSeed.description.includes('::'), `Double colon detected in seed request description (${lang}): ${locSeed.description}`);
    if (lang !== 'ru') {
      assert(!locSeed.description.includes(' Дополнение: '), `Raw Russian marker leaked in ${lang}`);
    }

    const locCustom = localizeRequest(customReqWithAppend, lang);
    assert(locCustom.title === 'Custom door bell issue', `User title mutated in ${lang}`);
    assert(
      locCustom.description === `Door bell stopped ringing ${dict.common.additionPrefix} Checked battery`,
      `Unexpected custom request description in ${lang}: ${locCustom.description}`
    );
  }

  // 4. Uploaded document system boilerplate localization + user title preservation
  const uploadedDoc: ComplexDocument = {
    id: 'DOC-999',
    title: 'Протокол осмотра крыши 2026',
    category: 'Протоколы',
    date: '27.11.2026',
    format: 'PDF',
    size: '960 KB',
    visibility: 'Только УК',
    systemTemplate: 'uploaded_default',
    summary: 'Протокол осмотра крыши 2026 (Протоколы). Опубликовано управляющей компанией ABR1.',
    previewParagraphs: [
      {
        heading: 'Общие сведения',
        text: 'Документ «Протокол осмотра крыши 2026» загружен в электронный архив Alanya Beach Resort 1 с уровнем доступа: Только УК.',
      },
    ],
  };

  for (const lang of SUPPORTED_LANGUAGES) {
    const locDoc = localizeDocument(uploadedDoc, lang);
    assert(locDoc.title === 'Протокол осмотра крыши 2026', `Uploaded doc title mutated in ${lang}`);
    assert(!/\{[a-zA-Z0-9_]+\}/.test(locDoc.summary + locDoc.previewParagraphs[0].heading + locDoc.previewParagraphs[0].text), `Unreplaced placeholder in doc (${lang})`);
    if (lang !== 'ru') {
      assert(!locDoc.summary.includes('Опубликовано'), `Russian boilerplate leaked into doc summary for ${lang}`);
      assert(!locDoc.previewParagraphs[0].heading.includes('Общие'), `Russian heading leaked into doc preview for ${lang}`);
    }
  }

  // 5. Canonical YYYY-MM period localization across creation language -> viewing language switches
  const createdInEnTx: Transaction = {
    id: 'CHG-TEST-202612',
    apartmentId: 'A-8',
    block: 'A',
    date: '27.11.2026',
    periodKey: '2026-12',
    periodLabel: 'December 2026',
    kind: 'charge',
    category: 'Айдат',
    title: 'Ежемесячный айдат (December 2026)',
    description: 'Период: December 2026 · Кв. A-8',
    amount: 2400,
    method: 'Начисление',
    registeredBy: 'М. Йылмаз',
    statusLabel: 'Начислено',
  };

  for (const lang of SUPPORTED_LANGUAGES) {
    const expectedMonth = formatMonthYearForLocale('2026-12', lang);
    assert(
      localizePeriodLabel('2026-12', 'Aralık 2026', lang) === expectedMonth,
      `Period conversion failed from Turkish to ${lang}`
    );
    const locTx = localizeTransaction(createdInEnTx, lang);
    assert(locTx.periodLabel === expectedMonth, `Transaction periodLabel failed for ${lang}: ${locTx.periodLabel}`);
    assert(locTx.title.includes(expectedMonth), `Transaction title period failed for ${lang}: ${locTx.title}`);
    assert(locTx.description.includes(expectedMonth), `Transaction desc period failed for ${lang}: ${locTx.description}`);
  }

  const customSpecialTx: Transaction = {
    ...createdInEnTx,
    id: 'ADD-TEST-SPECIAL',
    kind: 'additional',
    title: 'Roof waterproofing special levy',
  };
  for (const lang of SUPPORTED_LANGUAGES) {
    const locSpecial = localizeTransaction(customSpecialTx, lang);
    assert(locSpecial.title === 'Roof waterproofing special levy', `Custom charge title mutated in ${lang}`);
  }

  // 6. HTML metadata completeness
  for (const lang of SUPPORTED_LANGUAGES) {
    const { meta } = TRANSLATIONS[lang];
    assert(Boolean(meta.title && meta.description && meta.ogTitle && meta.ogDescription), `Missing meta fields for ${lang}`);
    if (lang !== 'ru' && lang !== 'uk') {
      assert(!/[А-Яа-яЁё]/.test(meta.title + meta.description + meta.ogDescription), `Cyrillic leaked in meta for ${lang}`);
    }
  }

  // 7. Dynamic billing period generation beyond 2027-03
  const futurePeriods = getAvailablePeriodKeys(['2026-09'], {
    now: new Date('2027-06-15T12:00:00Z'),
  });
  assert(futurePeriods.includes('2026-09'), 'Existing historical period missing');
  assert(futurePeriods.includes('2027-06'), 'Dynamic current future period 2027-06 missing');
  assert(futurePeriods.includes('2028-06'), 'Dynamic forward period 2028-06 missing');
  for (const lang of SUPPORTED_LANGUAGES) {
    const label = formatMonthYearForLocale('2028-06', lang);
    assert(Boolean(label) && label !== '2028-06', `Failed to localize dynamic period 2028-06 for ${lang}`);
  }

  // 8. Interpolate sanity check
  assert(interpolate(TRANSLATIONS.en.common.youPrefix, { apt: 'Apt. A-8' }) === 'You (Apt. A-8)', 'youPrefix interpolation failed');

  console.log('Verified all dynamic localization scenarios across 6 languages.');
}

verifyDictionaryParity();
verifyFormatCallsInSource();
verifyDynamicLocalizationScenarios();

if (failures > 0) {
  console.error(`\ni18n verification FAILED with ${failures} issue(s).`);
  process.exit(1);
}

console.log('\ni18n verification PASSED: 0 issues.');
