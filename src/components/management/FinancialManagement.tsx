import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, BellRing, Loader2, Plus, RotateCcw, Search, Zap } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import {
  createBulkFinanceCharges,
  createFinanceExpense,
  createFinanceIdempotencyKey,
  createSingleFinanceCharge,
  getFinanceApartments,
  getFinanceLedger,
  getFinanceSummary,
  recordDebtReminderAudit,
  recordFinancePayment,
  reverseFinanceExpense,
  reverseFinancePayment,
  voidFinanceCharge,
} from '../../services/financeApi';
import { useAbr1 } from '../../store/abr1Store';
import {
  FinanceApartmentSummaryItem,
  FinanceChargeKind,
  FinanceCurrency,
  FinanceLedgerItem,
  FinancePaymentMethod,
  FinanceSummaryResponse,
  ManagementRoute,
} from '../../types/abr1';
import { AdaptiveDataView } from '../common/AdaptiveDataView';
import { Modal } from '../common/Modal';
import { formatApartmentCode, getAvailablePeriodKeys, getCurrentPeriodKey, getInitialFxRateInput, shiftPeriodKey } from '../../utils/formatters';

const DEMO_PAYMENT_METHODS = ['Банковский перевод', 'Наличные'] as const;
const API_CURRENCIES: FinanceCurrency[] = ['TRY', 'USD', 'EUR', 'GBP'];
const API_METHODS: FinancePaymentMethod[] = ['bank_transfer', 'cash', 'card', 'other'];
const DEFAULT_EXPENSE_CATEGORIES = [
  'electricity',
  'water',
  'pool',
  'elevator',
  'cleaning',
  'garden',
  'security',
  'repairs',
  'management',
  'other',
] as const;

function getIstanbulTodayIsoClient(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  return `${map.year ?? '2026'}-${map.month ?? '12'}-${map.day ?? '05'}`;
}

function computeTryPreview(amountStr: string, currency: FinanceCurrency, rateStr: string): number | null {
  const amt = Number(amountStr.replace(',', '.').trim());
  if (!Number.isFinite(amt) || amt <= 0) return null;
  if (currency === 'TRY') return Math.round(amt * 100) / 100;
  const rate = Number(rateStr.replace(',', '.').trim());
  if (!Number.isFinite(rate) || rate <= 0) return null;
  return Math.round(amt * rate * 100) / 100;
}

export function FinancialManagement() {
  const {
    authUser,
    managementRoute,
    setManagementRoute,
    apartments,
    transactions,
    financeVersion,
    bumpFinanceVersion,
    handleApiUnauthorized,
    recordPayment,
    createMonthlyCharge,
    sendDebtReminder,
    setSelectedAdminApartmentId,
    showToast,
  } = useAbr1();

  const {
    t,
    format,
    formatMoney,
    formatMinorMoney,
    formatRate,
    formatDate,
    formatDateTime,
    formatMonthYear,
    formatNumber,
    plural,
    tDomain,
    localizeTx,
  } = useTranslation();

  const isManager = Boolean(authUser?.roles.includes('MANAGER'));
  const isFinanceStaff = Boolean(
    authUser && (authUser.roles.includes('MANAGER') || authUser.roles.includes('ACCOUNTANT'))
  );

  // Live API state
  const [summary, setSummary] = useState<FinanceSummaryResponse | null>(null);
  const [financeApartments, setFinanceApartments] = useState<FinanceApartmentSummaryItem[]>([]);
  const [ledgerItems, setLedgerItems] = useState<FinanceLedgerItem[]>([]);
  const [includeReversed, setIncludeReversed] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(isFinanceStaff);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [ledgerKind, setLedgerKind] = useState<'all' | 'payment' | 'charge' | 'additional' | 'expense'>('all');
  const [ledgerSearch, setLedgerSearch] = useState('');

  // Payment modal state
  const [payOpen, setPayOpen] = useState(false);
  const [payApt, setPayApt] = useState('A-1');
  const [payAmount, setPayAmount] = useState('2400');
  const [payCurrency, setPayCurrency] = useState<FinanceCurrency>('TRY');
  const [payExchangeRate, setPayExchangeRate] = useState('');
  const [payFxRateDate, setPayFxRateDate] = useState<string>(() => getIstanbulTodayIsoClient());
  const [payDate, setPayDate] = useState<string>(() => getIstanbulTodayIsoClient());
  const [payApiMethod, setPayApiMethod] = useState<FinancePaymentMethod>('bank_transfer');
  const [payDemoMethod, setPayDemoMethod] = useState('Банковский перевод');
  const [payPeriodKey, setPayPeriodKey] = useState<string>(() => getCurrentPeriodKey());
  const [payComment, setPayComment] = useState('');
  const [payIdemKey, setPayIdemKey] = useState<string>(() => createFinanceIdempotencyKey());
  const [paySubmitting, setPaySubmitting] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);

  // Charge generator state
  const [chargeTarget, setChargeTarget] = useState<'bulk' | 'single'>('bulk');
  const [chargeSingleApt, setChargeSingleApt] = useState('A-1');
  const [chargePeriodKey, setChargePeriodKey] = useState<string>(() => shiftPeriodKey(getCurrentPeriodKey(), 1));
  const [chargeDueDate, setChargeDueDate] = useState<string>(() => `${shiftPeriodKey(getCurrentPeriodKey(), 1)}-10`);
  const [chargeAmount, setChargeAmount] = useState('2400');
  const [chargeAmountTouched, setChargeAmountTouched] = useState(false);
  const [chargeCurrency, setChargeCurrency] = useState<FinanceCurrency>('TRY');
  const [chargeExchangeRate, setChargeExchangeRate] = useState('');
  const [chargeFxRateDate, setChargeFxRateDate] = useState<string>(() => getIstanbulTodayIsoClient());
  const [chargeScope, setChargeScope] = useState<'all' | 'A' | 'B'>('all');
  const [chargeSpecial, setChargeSpecial] = useState(false);
  const [chargeTitle, setChargeTitle] = useState('');
  const [chargeComment, setChargeComment] = useState('');
  const [chargeIdemKey, setChargeIdemKey] = useState<string>(() => createFinanceIdempotencyKey());
  const [chargeSubmitting, setChargeSubmitting] = useState(false);
  const [chargeError, setChargeError] = useState<string | null>(null);

  // Expense form state
  const [expenseCategory, setExpenseCategory] = useState<string>('electricity');
  const [expenseTitle, setExpenseTitle] = useState('');
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseCurrency, setExpenseCurrency] = useState<FinanceCurrency>('TRY');
  const [expenseExchangeRate, setExpenseExchangeRate] = useState('');
  const [expenseFxRateDate, setExpenseFxRateDate] = useState<string>(() => getIstanbulTodayIsoClient());
  const [expenseMethod, setExpenseMethod] = useState<FinancePaymentMethod>('bank_transfer');
  const [expenseDate, setExpenseDate] = useState<string>(() => getIstanbulTodayIsoClient());
  const [expenseComment, setExpenseComment] = useState('');
  const [expenseIdemKey, setExpenseIdemKey] = useState<string>(() => createFinanceIdempotencyKey());
  const [expenseSubmitting, setExpenseSubmitting] = useState(false);
  const [expenseError, setExpenseError] = useState<string | null>(null);

  // Void / Reverse Correction modal state (MANAGER ONLY)
  const [correctionTarget, setCorrectionTarget] = useState<FinanceLedgerItem | null>(null);
  const [correctionReason, setCorrectionReason] = useState('');
  const [correctionIdemKey, setCorrectionIdemKey] = useState<string>(() => createFinanceIdempotencyKey());
  const [correctionSubmitting, setCorrectionSubmitting] = useState(false);
  const [correctionError, setCorrectionError] = useState<string | null>(null);

  // Debt Reminder Audit modal state
  const [remindTarget, setRemindTarget] = useState<FinanceApartmentSummaryItem | null>(null);
  const [remindNote, setRemindNote] = useState('');
  const [remindIdemKey, setRemindIdemKey] = useState<string>(() => createFinanceIdempotencyKey());
  const [remindSubmitting, setRemindSubmitting] = useState(false);
  const [remindError, setRemindError] = useState<string | null>(null);

  const mapFinanceError = useCallback(
    (code: string | undefined, fallbackMessage?: string): string => {
      const dict = t.management.finances.errors;
      if (code && code in dict) {
        return dict[code as keyof typeof dict];
      }
      return fallbackMessage || dict.GENERIC;
    },
    [t.management.finances.errors]
  );

  const loadFinanceData = useCallback(async () => {
    if (!isFinanceStaff) {
      setLoading(false);
      setLoadError(null);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [sumRes, aptRes, ledRes] = await Promise.all([
        getFinanceSummary('all'),
        getFinanceApartments(),
        getFinanceLedger({ includeReversed }),
      ]);

      const responses = [sumRes, aptRes, ledRes];
      for (const r of responses) {
        if (!r.ok && r.status === 401) {
          handleApiUnauthorized();
          return;
        }
      }

      if (!sumRes.ok || !aptRes.ok || !ledRes.ok) {
        const failed = !sumRes.ok ? sumRes : !aptRes.ok ? aptRes : ledRes;
        setLoadError(
          (!failed.ok ? failed.message : null) || t.management.finances.loadError
        );
        return;
      }

      setSummary(sumRes.data);
      setFinanceApartments(aptRes.data.apartments);
      setLedgerItems(ledRes.data.items);

      if (!chargeAmountTouched && sumRes.data.defaultAidatKurus > 0) {
        setChargeAmount(String(sumRes.data.defaultAidatKurus / 100));
      }
      if (aptRes.data.apartments.length > 0) {
        const firstApt = aptRes.data.apartments[0].apartmentId;
        setPayApt((prev) =>
          aptRes.data.apartments.some((a) => a.apartmentId === prev) ? prev : firstApt
        );
        setChargeSingleApt((prev) =>
          aptRes.data.apartments.some((a) => a.apartmentId === prev) ? prev : firstApt
        );
      }
    } catch {
      setLoadError(t.management.finances.loadError);
    } finally {
      setLoading(false);
    }
  }, [chargeAmountTouched, handleApiUnauthorized, includeReversed, isFinanceStaff, t.management.finances.loadError]);

  useEffect(() => {
    void loadFinanceData();
  }, [loadFinanceData, financeVersion]);

  const activeTab: ManagementRoute =
    managementRoute === 'finances-payments' ||
    managementRoute === 'finances-charges' ||
    managementRoute === 'finances-debts' ||
    managementRoute === 'finances-expenses'
      ? managementRoute
      : 'finances';

  const billingPeriodKeys = useMemo(
    () =>
      getAvailablePeriodKeys(
        isFinanceStaff
          ? ledgerItems.map((i) => i.periodKey)
          : transactions.map((item) => item.periodKey)
      ),
    [isFinanceStaff, ledgerItems, transactions]
  );

  // Unauthenticated demo fallback metrics
  const fallbackTotalDebt = apartments.reduce((s, a) => s + (a.balance > 0 ? a.balance : 0), 0);
  const fallbackCollected2026 = apartments.reduce((s, a) => s + a.paid2026, 0);
  const fallbackExpenses = transactions
    .filter((item) => item.kind === 'expense')
    .reduce((s, item) => s + item.amount, 0);

  const filteredDemoLedger = useMemo(() => {
    return transactions
      .filter((item) => (ledgerKind === 'all' ? true : item.kind === ledgerKind))
      .filter((item) => {
        if (!ledgerSearch.trim()) return true;
        const q = ledgerSearch.toLowerCase();
        const loc = localizeTx(item);
        return (
          item.apartmentId.toLowerCase().includes(q) ||
          formatApartmentCode(item.apartmentId).toLowerCase().includes(q) ||
          loc.title.toLowerCase().includes(q) ||
          item.title.toLowerCase().includes(q) ||
          item.id.toLowerCase().includes(q)
        );
      });
  }, [transactions, ledgerKind, ledgerSearch, localizeTx]);

  const filteredApiLedger = useMemo(() => {
    return ledgerItems
      .filter((item) => (ledgerKind === 'all' ? true : item.kind === ledgerKind))
      .filter((item) => {
        if (!ledgerSearch.trim()) return true;
        const q = ledgerSearch.toLowerCase();
        const formattedApt = item.apartmentId
          ? formatApartmentCode(
              item.apartmentId,
              item.block === 'A' || item.block === 'B' ? item.block : null,
              item.unitNumber
            ).toLowerCase()
          : '';
        return (
          (item.apartmentId ?? '').toLowerCase().includes(q) ||
          formattedApt.includes(q) ||
          item.title.toLowerCase().includes(q) ||
          item.code.toLowerCase().includes(q) ||
          item.periodKey.toLowerCase().includes(q)
        );
      });
  }, [ledgerItems, ledgerKind, ledgerSearch]);

  const apiPayments = useMemo(
    () => ledgerItems.filter((item) => item.entryType === 'payment'),
    [ledgerItems]
  );
  const apiExpenses = useMemo(
    () => ledgerItems.filter((item) => item.entryType === 'expense'),
    [ledgerItems]
  );
  const apiDebtors = summary?.debtors ?? [];

  const demoPaymentRegister = transactions.filter((item) => item.kind === 'payment');
  const demoExpenseRegister = transactions.filter((item) => item.kind === 'expense');
  const demoDebtorApts = apartments.filter((a) => a.balance > 0);

  const debtorsCountDisplay = isFinanceStaff ? apiDebtors.length : demoDebtorApts.length;
  const displayYear = isFinanceStaff && summary ? Number(summary.year) : 2026;
  const yearFormatted = formatNumber(displayYear, { useGrouping: false });

  const expenseCategories = summary?.expenseCategories?.length
    ? summary.expenseCategories
    : [...DEFAULT_EXPENSE_CATEGORIES];

  const getLocalizedLedgerTitle = useCallback(
    (item: FinanceLedgerItem): string => {
      if (item.entryType === 'expense') {
        const catLabel =
          t.management.finances.expenseCategories[
            item.categoryCode as keyof typeof t.management.finances.expenseCategories
          ] ?? item.categoryCode;
        return `${catLabel}: ${item.title}`;
      }
      if (item.entryType === 'payment') {
        return `${t.management.finances.typePayment} · ${formatMonthYear(item.periodKey)}`;
      }
      if (item.chargeKind === 'monthly_aidat') {
        return `${t.management.finances.chargeKinds.monthly_aidat} · ${formatMonthYear(item.periodKey)}`;
      }
      return item.title;
    },
    [formatMonthYear, t.management.finances]
  );

  const openPaymentModal = () => {
    setPayError(null);
    setPayIdemKey(createFinanceIdempotencyKey());
    if (isFinanceStaff && summary && summary.defaultAidatKurus > 0) {
      setPayAmount(String(summary.defaultAidatKurus / 100));
    }
    setPayOpen(true);
  };

  const openCorrectionModal = (item: FinanceLedgerItem) => {
    if (!isManager) return;
    setCorrectionTarget(item);
    setCorrectionReason('');
    setCorrectionError(null);
    setCorrectionIdemKey(createFinanceIdempotencyKey());
  };

  const openReminderModal = (apt: FinanceApartmentSummaryItem) => {
    setRemindTarget(apt);
    setRemindNote('');
    setRemindError(null);
    setRemindIdemKey(createFinanceIdempotencyKey());
  };

  // Handlers
  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFinanceStaff) {
      const amt = Number(payAmount);
      if (!amt || amt <= 0) return;
      recordPayment({
        apartmentId: payApt,
        amount: amt,
        method: payDemoMethod,
        periodKey: payPeriodKey,
        periodLabel: formatMonthYear(payPeriodKey),
      });
      setPayOpen(false);
      return;
    }

    setPayError(null);
    const amt = Number(payAmount.replace(',', '.'));
    if (!Number.isFinite(amt) || amt <= 0) {
      setPayError(t.management.finances.errors.VALIDATION_ERROR);
      return;
    }
    if (payCurrency !== 'TRY') {
      const rateNum = Number(payExchangeRate.replace(',', '.'));
      if (!Number.isFinite(rateNum) || rateNum <= 0) {
        setPayError(t.management.finances.errors.INVALID_EXCHANGE_RATE);
        return;
      }
    }

    setPaySubmitting(true);
    try {
      const res = await recordFinancePayment({
        idempotencyKey: payIdemKey,
        apartmentId: payApt,
        paymentDate: payDate,
        periodKey: payPeriodKey,
        method: payApiMethod,
        currency: payCurrency,
        exchangeRate: payCurrency === 'TRY' ? undefined : payExchangeRate.trim(),
        fxRateDate: payCurrency === 'TRY' ? undefined : payFxRateDate || payDate,
        amount: payAmount.trim(),
        comment: payComment.trim() || undefined,
      });

      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        if (res.code === 'FINANCE_CONFLICT') {
          void loadFinanceData();
        }
        setPayError(mapFinanceError(res.code, res.message));
        return;
      }

      setPayOpen(false);
      setPayComment('');
      setPayExchangeRate('');
      setPayFxRateDate(payDate);
      setPayCurrency('TRY');
      setPayIdemKey(createFinanceIdempotencyKey());
      const paidAptMeta = financeApartments.find((a) => a.apartmentId === res.data.apartmentId);
      showToast(
        format(t.management.finances.toasts.paymentSaved, {
          code: res.data.receiptCode,
          apt: formatApartmentCode(res.data.apartmentId, paidAptMeta?.block, paidAptMeta?.unitNumber),
        })
      );
      bumpFinanceVersion();
    } catch {
      setPayError(t.management.finances.errors.NETWORK_ERROR);
    } finally {
      setPaySubmitting(false);
    }
  };

  const handleSubmitCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFinanceStaff) {
      const amt = Number(chargeAmount);
      if (!amt || amt <= 0) return;
      createMonthlyCharge({
        periodKey: chargePeriodKey,
        periodLabel: formatMonthYear(chargePeriodKey),
        amount: amt,
        scope: chargeScope,
        title: chargeTitle.trim() || undefined,
        isSpecial: chargeSpecial,
      });
      setChargeTitle('');
      return;
    }

    setChargeError(null);
    const amt = Number(chargeAmount.replace(',', '.'));
    if (!Number.isFinite(amt) || amt <= 0) {
      setChargeError(t.management.finances.errors.VALIDATION_ERROR);
      return;
    }
    if (chargeCurrency !== 'TRY') {
      const rateNum = Number(chargeExchangeRate.replace(',', '.'));
      if (!Number.isFinite(rateNum) || rateNum <= 0) {
        setChargeError(t.management.finances.errors.INVALID_EXCHANGE_RATE);
        return;
      }
    }

    const chargeKind: 'monthly_aidat' | 'additional' = chargeSpecial ? 'additional' : 'monthly_aidat';
    setChargeSubmitting(true);
    try {
      if (chargeTarget === 'single') {
        const res = await createSingleFinanceCharge({
          idempotencyKey: chargeIdemKey,
          apartmentId: chargeSingleApt,
          chargeKind: chargeKind as FinanceChargeKind,
          periodKey: chargePeriodKey,
          dueDate: chargeDueDate,
          title: chargeTitle.trim() || undefined,
          comment: chargeComment.trim() || undefined,
          currency: chargeCurrency,
          exchangeRate: chargeCurrency === 'TRY' ? undefined : chargeExchangeRate.trim(),
          fxRateDate: chargeCurrency === 'TRY' ? undefined : chargeFxRateDate || getIstanbulTodayIsoClient(),
          amount: chargeAmount.trim(),
        });

        if (!res.ok) {
          if (res.status === 401) {
            handleApiUnauthorized();
            return;
          }
          if (res.code === 'FINANCE_CONFLICT') {
            void loadFinanceData();
          }
          setChargeError(mapFinanceError(res.code, res.message));
          return;
        }

        const chargedAptMeta = financeApartments.find((a) => a.apartmentId === res.data.apartmentId);
        showToast(
          format(t.management.finances.toasts.singleChargeSaved, {
            code: res.data.chargeCode,
            apt: formatApartmentCode(res.data.apartmentId, chargedAptMeta?.block, chargedAptMeta?.unitNumber),
          })
        );
      } else {
        const res = await createBulkFinanceCharges({
          idempotencyKey: chargeIdemKey,
          scope: chargeScope,
          chargeKind,
          periodKey: chargePeriodKey,
          dueDate: chargeDueDate,
          title: chargeTitle.trim() || undefined,
          comment: chargeComment.trim() || undefined,
          currency: chargeCurrency,
          exchangeRate: chargeCurrency === 'TRY' ? undefined : chargeExchangeRate.trim(),
          fxRateDate: chargeCurrency === 'TRY' ? undefined : chargeFxRateDate || getIstanbulTodayIsoClient(),
          amount: chargeAmount.trim(),
        });

        if (!res.ok) {
          if (res.status === 401) {
            handleApiUnauthorized();
            return;
          }
          if (res.code === 'FINANCE_CONFLICT') {
            void loadFinanceData();
          }
          setChargeError(mapFinanceError(res.code, res.message));
          return;
        }

        showToast(
          format(t.management.finances.toasts.bulkChargesSaved, {
            count: formatNumber(res.data.count),
            period: formatMonthYear(res.data.periodKey),
          })
        );
      }

      setChargeTitle('');
      setChargeComment('');
      setChargeExchangeRate('');
      setChargeFxRateDate(getIstanbulTodayIsoClient());
      setChargeCurrency('TRY');
      setChargeIdemKey(createFinanceIdempotencyKey());
      bumpFinanceVersion();
    } catch {
      setChargeError(t.management.finances.errors.NETWORK_ERROR);
    } finally {
      setChargeSubmitting(false);
    }
  };

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFinanceStaff) return;

    setExpenseError(null);
    const amt = Number(expenseAmount.replace(',', '.'));
    if (!expenseTitle.trim() || !Number.isFinite(amt) || amt <= 0) {
      setExpenseError(t.management.finances.errors.VALIDATION_ERROR);
      return;
    }
    if (expenseCurrency !== 'TRY') {
      const rateNum = Number(expenseExchangeRate.replace(',', '.'));
      if (!Number.isFinite(rateNum) || rateNum <= 0) {
        setExpenseError(t.management.finances.errors.INVALID_EXCHANGE_RATE);
        return;
      }
    }

    setExpenseSubmitting(true);
    try {
      const res = await createFinanceExpense({
        idempotencyKey: expenseIdemKey,
        categoryCode: expenseCategory,
        expenseDate,
        periodKey: expenseDate.slice(0, 7),
        title: expenseTitle.trim(),
        comment: expenseComment.trim() || undefined,
        method: expenseMethod,
        currency: expenseCurrency,
        exchangeRate: expenseCurrency === 'TRY' ? undefined : expenseExchangeRate.trim(),
        fxRateDate: expenseCurrency === 'TRY' ? undefined : expenseFxRateDate || expenseDate,
        amount: expenseAmount.trim(),
      });

      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setExpenseError(mapFinanceError(res.code, res.message));
        return;
      }

      setExpenseTitle('');
      setExpenseAmount('');
      setExpenseComment('');
      setExpenseExchangeRate('');
      setExpenseFxRateDate(expenseDate);
      setExpenseCurrency('TRY');
      setExpenseIdemKey(createFinanceIdempotencyKey());
      showToast(format(t.management.finances.toasts.expenseSaved, { code: res.data.expenseCode }));
      bumpFinanceVersion();
    } catch {
      setExpenseError(t.management.finances.errors.NETWORK_ERROR);
    } finally {
      setExpenseSubmitting(false);
    }
  };

  const handleConfirmCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctionTarget || !isManager) return;

    const trimmedReason = correctionReason.trim();
    if (trimmedReason.length < 3) {
      setCorrectionError(t.management.finances.errors.VALIDATION_ERROR);
      return;
    }

    setCorrectionSubmitting(true);
    setCorrectionError(null);
    try {
      if (correctionTarget.entryType === 'charge') {
        const res = await voidFinanceCharge(correctionTarget.id, {
          idempotencyKey: correctionIdemKey,
          reason: trimmedReason,
        });
        if (!res.ok) {
          if (res.status === 401) {
            handleApiUnauthorized();
            return;
          }
          if (res.code === 'FINANCE_CONFLICT') void loadFinanceData();
          setCorrectionError(mapFinanceError(res.code, res.message));
          return;
        }
        showToast(format(t.management.finances.toasts.chargeVoided, { code: res.data.chargeCode }));
      } else if (correctionTarget.entryType === 'payment') {
        const res = await reverseFinancePayment(correctionTarget.id, {
          idempotencyKey: correctionIdemKey,
          reason: trimmedReason,
        });
        if (!res.ok) {
          if (res.status === 401) {
            handleApiUnauthorized();
            return;
          }
          if (res.code === 'FINANCE_CONFLICT') void loadFinanceData();
          setCorrectionError(mapFinanceError(res.code, res.message));
          return;
        }
        showToast(format(t.management.finances.toasts.paymentReversed, { code: res.data.receiptCode }));
      } else {
        const res = await reverseFinanceExpense(correctionTarget.id, {
          idempotencyKey: correctionIdemKey,
          reason: trimmedReason,
        });
        if (!res.ok) {
          if (res.status === 401) {
            handleApiUnauthorized();
            return;
          }
          setCorrectionError(mapFinanceError(res.code, res.message));
          return;
        }
        showToast(format(t.management.finances.toasts.expenseReversed, { code: res.data.expenseCode }));
      }

      setCorrectionTarget(null);
      setCorrectionReason('');
      setCorrectionIdemKey(createFinanceIdempotencyKey());
      bumpFinanceVersion();
    } catch {
      setCorrectionError(t.management.finances.errors.NETWORK_ERROR);
    } finally {
      setCorrectionSubmitting(false);
    }
  };

  const handleConfirmReminderAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remindTarget || !isFinanceStaff) return;

    setRemindSubmitting(true);
    setRemindError(null);
    try {
      const res = await recordDebtReminderAudit(remindTarget.apartmentId, {
        idempotencyKey: remindIdemKey,
        note: remindNote.trim() || undefined,
      });

      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setRemindError(mapFinanceError(res.code, res.message));
        return;
      }

      const aptId = res.data.apartmentId;
      const aptDisplay = formatApartmentCode(aptId, remindTarget.block, remindTarget.unitNumber);
      setRemindTarget(null);
      setRemindNote('');
      setRemindIdemKey(createFinanceIdempotencyKey());
      showToast(format(t.management.finances.toasts.reminderRecordedAudit, { apt: aptDisplay }));
      bumpFinanceVersion();
    } catch {
      setRemindError(t.management.finances.errors.NETWORK_ERROR);
    } finally {
      setRemindSubmitting(false);
    }
  };

  const payTryPreview = useMemo(
    () => computeTryPreview(payAmount, payCurrency, payExchangeRate),
    [payAmount, payCurrency, payExchangeRate]
  );
  const chargeTryPreview = useMemo(
    () => computeTryPreview(chargeAmount, chargeCurrency, chargeExchangeRate),
    [chargeAmount, chargeCurrency, chargeExchangeRate]
  );
  const expenseTryPreview = useMemo(
    () => computeTryPreview(expenseAmount, expenseCurrency, expenseExchangeRate),
    [expenseAmount, expenseCurrency, expenseExchangeRate]
  );

  const canReverseOrVoid = (item: FinanceLedgerItem) =>
    isManager &&
    ((item.entryType === 'charge' && item.status === 'active') ||
      ((item.entryType === 'payment' || item.entryType === 'expense') && item.status === 'posted'));

  const totalApartmentsInScope = useMemo(() => {
    if (!isFinanceStaff) {
      return { all: 40, A: 20, B: 20 };
    }
    const countAll = financeApartments.length || summary?.kpis.totalApartments || 0;
    const countA =
      financeApartments.length > 0
        ? financeApartments.filter((a) => a.block === 'A').length
        : (summary?.kpis.blockACount ?? 0);
    const countB =
      financeApartments.length > 0
        ? financeApartments.filter((a) => a.block === 'B').length
        : (summary?.kpis.blockBCount ?? 0);
    return { all: countAll, A: countA, B: countB };
  }, [financeApartments, isFinanceStaff, summary?.kpis.blockACount, summary?.kpis.blockBCount, summary?.kpis.totalApartments]);

  return (
    <div className="space-y-5 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="abr1-page-title font-bold text-primary break-words">{t.management.finances.title}</h1>
          <p className="text-xs text-on-surface-muted mt-0.5">{t.management.finances.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={openPaymentModal}
          className="self-start px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer abr1-touch-chip"
        >
          <Plus className="w-4 h-4" />
          {t.management.finances.recordPaymentBtn}
        </button>
      </div>

      {/* 5 Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'finances', label: t.management.finances.tabs.overview },
            { id: 'finances-payments', label: t.management.finances.tabs.payments },
            { id: 'finances-charges', label: t.management.finances.tabs.charges },
            {
              id: 'finances-debts',
              label: format(t.management.finances.tabs.debts, {
                count: formatNumber(debtorsCountDisplay),
              }),
            },
            { id: 'finances-expenses', label: t.management.finances.tabs.expenses },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setManagementRoute(item.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer abr1-touch-chip ${
              activeTab === item.id
                ? 'bg-primary text-on-primary'
                : 'bg-surface-card border border-outline text-on-surface-muted hover:text-primary'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {isFinanceStaff && loading && !summary && (
        <div className="p-6 bg-surface-card border border-outline rounded-2xl flex items-center justify-center gap-2 text-xs text-on-surface-muted">
          <Loader2 className="w-4 h-4 animate-spin text-secondary shrink-0" />
          <span>{t.management.finances.loadingLedger}</span>
        </div>
      )}

      {isFinanceStaff && loadError && (
        <div
          className="p-4 rounded-2xl bg-danger-surface/60 border border-danger/30 text-danger text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
          role="alert"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="break-words">{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadFinanceData()}
            className="self-start sm:self-center px-3.5 py-2 rounded-xl bg-surface-card border border-danger/30 font-semibold text-danger cursor-pointer abr1-touch-chip shrink-0"
          >
            {t.management.finances.retryBtn}
          </button>
        </div>
      )}

      {activeTab === 'finances' && (
        <div className="space-y-5 min-w-0">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 min-w-0">
            <div className="bg-surface-card border border-outline rounded-2xl p-4 min-w-0">
              <div className="text-xs text-on-surface-muted">
                {format(t.management.finances.collectedYear, { year: yearFormatted })}
              </div>
              <div className="abr1-kpi-value font-bold text-success mt-1 tabular-nums">
                <bdi dir="ltr">
                  {isFinanceStaff && summary
                    ? formatMinorMoney(summary.kpis.collectedYearKurus, 'TRY')
                    : formatMoney(fallbackCollected2026)}
                </bdi>
              </div>
            </div>
            <div className="bg-surface-card border border-outline rounded-2xl p-4 min-w-0">
              <div className="text-xs text-on-surface-muted">{t.management.finances.recordedExpenses}</div>
              <div className="abr1-kpi-value font-bold text-primary mt-1 tabular-nums">
                <bdi dir="ltr">
                  {isFinanceStaff && summary
                    ? formatMinorMoney(summary.kpis.totalExpensesKurus, 'TRY')
                    : formatMoney(fallbackExpenses)}
                </bdi>
              </div>
            </div>
            <div className="bg-surface-card border border-outline rounded-2xl p-4 min-w-0">
              <div className="text-xs text-on-surface-muted">{t.management.finances.accountsReceivable}</div>
              <div className="abr1-kpi-value font-bold text-danger mt-1 tabular-nums">
                <bdi dir="ltr">
                  {isFinanceStaff && summary
                    ? formatMinorMoney(summary.kpis.totalReceivableKurus, 'TRY')
                    : formatMoney(fallbackTotalDebt)}
                </bdi>
              </div>
            </div>
          </div>

          <div className="bg-surface-card border border-outline rounded-2xl p-4 space-y-4 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
              <h2 className="abr1-section-title font-bold text-primary">{t.management.finances.ledgerTitle}</h2>
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto min-w-0">
                <div className="relative w-full sm:w-auto min-w-0">
                  <Search className="w-3.5 h-3.5 text-on-surface-muted absolute start-3 top-3 md:top-2.5" />
                  <input
                    type="text"
                    value={ledgerSearch}
                    onChange={(e) => setLedgerSearch(e.target.value)}
                    placeholder={t.management.finances.searchPlaceholder}
                    className="w-full sm:w-auto min-w-0 ps-8 pe-3 py-2 md:py-1.5 rounded-lg border border-outline bg-surface text-xs text-primary abr1-touch-chip"
                  />
                </div>
                <select
                  value={ledgerKind}
                  onChange={(e) => setLedgerKind(e.target.value as typeof ledgerKind)}
                  className="w-full sm:w-auto max-w-full min-w-0 px-3 py-2 md:py-1.5 rounded-lg border border-outline bg-surface text-xs font-semibold text-primary abr1-touch-chip"
                >
                  <option value="all">{t.management.finances.allTypes}</option>
                  <option value="payment">{t.management.finances.typePayment}</option>
                  <option value="charge">{t.management.finances.typeCharge}</option>
                  <option value="additional">{t.management.finances.typeAdditional}</option>
                  <option value="expense">{t.management.finances.typeExpense}</option>
                </select>
                {isFinanceStaff && (
                  <label className="inline-flex items-center gap-1.5 text-xs text-on-surface-muted cursor-pointer min-h-[36px] px-2">
                    <input
                      type="checkbox"
                      checked={includeReversed}
                      onChange={(e) => setIncludeReversed(e.target.checked)}
                      className="w-3.5 h-3.5 rounded border-outline text-accent"
                    />
                    <span>{t.management.finances.includeReversedLabel}</span>
                  </label>
                )}
              </div>
            </div>

            {isFinanceStaff ? (
              <AdaptiveDataView
                items={filteredApiLedger}
                getRowKey={(tx) => `${tx.entryType}-${tx.id}`}
                compactTableHeader
                ariaLabel={t.management.finances.ledgerTitle}
                columns={[
                  {
                    key: 'id',
                    header: t.management.finances.colId,
                    cellClassName: 'font-mono text-on-surface-muted',
                    render: (tx) => <bdi dir="ltr">{tx.code}</bdi>,
                  },
                  {
                    key: 'date',
                    header: t.management.finances.colDate,
                    cellClassName: 'tabular-nums text-on-surface-muted',
                    render: (tx) => formatDate(tx.date),
                  },
                  {
                    key: 'object',
                    header: t.management.finances.colObject,
                    cellClassName: 'font-bold text-primary tabular-nums',
                    render: (tx) =>
                      tx.apartmentId ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedAdminApartmentId(tx.apartmentId!);
                            setManagementRoute('apartment-details');
                          }}
                          className="hover:underline cursor-pointer"
                        >
                          <bdi dir="ltr">
                            {formatApartmentCode(
                              tx.apartmentId,
                              tx.block === 'A' || tx.block === 'B' ? tx.block : null,
                              tx.unitNumber
                            )}
                          </bdi>
                        </button>
                      ) : (
                        t.common.all
                      ),
                  },
                  {
                    key: 'operation',
                    header: t.management.finances.colOperation,
                    cellClassName: 'text-on-surface',
                    render: (tx) => {
                      const isInactive = tx.status === 'voided' || tx.status === 'reversed';
                      return (
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={isInactive ? 'line-through text-on-surface-muted' : 'font-medium text-primary'}>
                              {getLocalizedLedgerTitle(tx)}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                isInactive
                                  ? 'bg-danger-surface text-danger'
                                  : 'bg-surface text-on-surface-muted border border-outline'
                              }`}
                            >
                              {t.management.finances.statusLabels[tx.status]}
                            </span>
                          </div>
                          {tx.originalCurrency !== 'TRY' && (
                            <div className="text-[11px] text-on-surface-muted tabular-nums">
                              <bdi dir="ltr">
                                {format(t.payments.originalAndTry, {
                                  original: formatMinorMoney(tx.originalAmountMinor, tx.originalCurrency),
                                  rate: formatRate(tx.exchangeRateMicros),
                                  tryAmount: formatMinorMoney(tx.amountTryKurus, 'TRY'),
                                })}
                              </bdi>
                            </div>
                          )}
                          {tx.reason && (
                            <div className="text-[11px] text-danger break-words">{tx.reason}</div>
                          )}
                        </div>
                      );
                    },
                  },
                  {
                    key: 'amount',
                    header: t.management.finances.colAmount,
                    align: 'end',
                    render: (tx) => {
                      const isInactive = tx.status === 'voided' || tx.status === 'reversed';
                      const signedMinor = tx.entryType === 'payment' ? tx.amountTryKurus : -tx.amountTryKurus;
                      return (
                        <span
                          className={`font-bold tabular-nums ${
                            isInactive
                              ? 'line-through text-on-surface-muted'
                              : tx.entryType === 'payment'
                              ? 'text-success'
                              : tx.entryType === 'expense'
                              ? 'text-danger'
                              : 'text-primary'
                          }`}
                        >
                          <bdi dir="ltr">{formatMinorMoney(signedMinor, 'TRY', { signed: true })}</bdi>
                        </span>
                      );
                    },
                  },
                  ...(isManager
                    ? [
                        {
                          key: 'actions',
                          header: '',
                          align: 'end' as const,
                          render: (tx: FinanceLedgerItem) =>
                            canReverseOrVoid(tx) ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openCorrectionModal(tx);
                                }}
                                className="px-2.5 py-1 rounded-lg border border-outline bg-surface hover:bg-danger-surface text-[11px] font-semibold text-danger inline-flex items-center gap-1 cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                {tx.entryType === 'charge'
                                  ? t.management.finances.voidBtn
                                  : t.management.finances.reverseBtn}
                              </button>
                            ) : null,
                        },
                      ]
                    : []),
                ]}
                renderMobileCard={(tx) => {
                  const isInactive = tx.status === 'voided' || tx.status === 'reversed';
                  const signedMinor = tx.entryType === 'payment' ? tx.amountTryKurus : -tx.amountTryKurus;
                  return (
                    <div className="space-y-2 text-xs min-w-0">
                      <div className="flex items-start justify-between gap-3 min-w-0">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-on-surface-muted tabular-nums">
                            <span className="font-mono"><bdi dir="ltr">{tx.code}</bdi></span>
                            <span>·</span>
                            <span>{formatDate(tx.date)}</span>
                            <span>·</span>
                            <span className="font-bold text-primary">
                              {tx.apartmentId ? (
                                <bdi dir="ltr">
                                  {formatApartmentCode(
                                    tx.apartmentId,
                                    tx.block === 'A' || tx.block === 'B' ? tx.block : null,
                                    tx.unitNumber
                                  )}
                                </bdi>
                              ) : (
                                t.common.all
                              )}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                isInactive
                                  ? 'bg-danger-surface text-danger'
                                  : 'bg-surface text-on-surface-muted border border-outline'
                              }`}
                            >
                              {t.management.finances.statusLabels[tx.status]}
                            </span>
                          </div>
                          <div className={`font-semibold break-words ${isInactive ? 'line-through text-on-surface-muted' : 'text-primary'}`}>
                            {getLocalizedLedgerTitle(tx)}
                          </div>
                          {tx.originalCurrency !== 'TRY' && (
                            <div className="text-[11px] text-on-surface-muted tabular-nums">
                              <bdi dir="ltr">
                                {format(t.payments.originalAndTry, {
                                  original: formatMinorMoney(tx.originalAmountMinor, tx.originalCurrency),
                                  rate: formatRate(tx.exchangeRateMicros),
                                  tryAmount: formatMinorMoney(tx.amountTryKurus, 'TRY'),
                                })}
                              </bdi>
                            </div>
                          )}
                          {tx.reason && <div className="text-[11px] text-danger break-words">{tx.reason}</div>}
                        </div>
                        <div
                          className={`text-sm font-bold tabular-nums shrink-0 ${
                            isInactive
                              ? 'line-through text-on-surface-muted'
                              : tx.entryType === 'payment'
                              ? 'text-success'
                              : tx.entryType === 'expense'
                              ? 'text-danger'
                              : 'text-primary'
                          }`}
                        >
                          <bdi dir="ltr">{formatMinorMoney(signedMinor, 'TRY', { signed: true })}</bdi>
                        </div>
                      </div>
                      {canReverseOrVoid(tx) && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => openCorrectionModal(tx)}
                            className="px-2.5 py-1.5 rounded-lg border border-outline bg-surface hover:bg-danger-surface text-[11px] font-semibold text-danger inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            {tx.entryType === 'charge'
                              ? t.management.finances.voidBtn
                              : t.management.finances.reverseBtn}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                }}
              />
            ) : (
              <AdaptiveDataView
                items={filteredDemoLedger}
                getRowKey={(tx) => tx.id}
                compactTableHeader
                ariaLabel={t.management.finances.ledgerTitle}
                columns={[
                  {
                    key: 'id',
                    header: t.management.finances.colId,
                    cellClassName: 'font-mono text-on-surface-muted',
                    render: (tx) => <bdi dir="ltr">{tx.id}</bdi>,
                  },
                  {
                    key: 'date',
                    header: t.management.finances.colDate,
                    cellClassName: 'tabular-nums text-on-surface-muted',
                    render: (tx) => formatDate(tx.date),
                  },
                  {
                    key: 'object',
                    header: t.management.finances.colObject,
                    cellClassName: 'font-bold text-primary tabular-nums',
                    render: (tx) =>
                      tx.apartmentId === 'Общий' ? (
                        t.common.all
                      ) : (
                        <bdi dir="ltr">{formatApartmentCode(tx.apartmentId)}</bdi>
                      ),
                  },
                  {
                    key: 'operation',
                    header: t.management.finances.colOperation,
                    cellClassName: 'text-on-surface',
                    render: (tx) => localizeTx(tx).title,
                  },
                  {
                    key: 'amount',
                    header: t.management.finances.colAmount,
                    align: 'end',
                    render: (tx) => (
                      <span
                        className={`font-bold tabular-nums ${
                          tx.kind === 'payment'
                            ? 'text-success'
                            : tx.kind === 'expense'
                            ? 'text-danger'
                            : 'text-primary'
                        }`}
                      >
                        <bdi dir="ltr">
                          {formatMoney(tx.kind === 'payment' ? tx.amount : -tx.amount, { signed: true })}
                        </bdi>
                      </span>
                    ),
                  },
                ]}
                renderMobileCard={(tx) => {
                  const txLoc = localizeTx(tx);
                  return (
                    <div className="flex items-start justify-between gap-3 text-xs min-w-0">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-on-surface-muted tabular-nums">
                          <span className="font-mono"><bdi dir="ltr">{tx.id}</bdi></span>
                          <span>·</span>
                          <span>{formatDate(tx.date)}</span>
                          <span>·</span>
                          <span className="font-bold text-primary">
                            {tx.apartmentId === 'Общий' ? (
                              t.common.all
                            ) : (
                              <bdi dir="ltr">{formatApartmentCode(tx.apartmentId)}</bdi>
                            )}
                          </span>
                        </div>
                        <div className="font-semibold text-primary break-words">{txLoc.title}</div>
                      </div>
                      <div
                        className={`text-sm font-bold tabular-nums shrink-0 ${
                          tx.kind === 'payment'
                            ? 'text-success'
                            : tx.kind === 'expense'
                            ? 'text-danger'
                            : 'text-primary'
                        }`}
                      >
                        <bdi dir="ltr">
                          {formatMoney(tx.kind === 'payment' ? tx.amount : -tx.amount, { signed: true })}
                        </bdi>
                      </div>
                    </div>
                  );
                }}
              />
            )}
          </div>
        </div>
      )}

      {activeTab === 'finances-payments' && (
        <div className="bg-surface-card border border-outline rounded-2xl overflow-hidden min-w-0">
          {isFinanceStaff ? (
            <AdaptiveDataView
              items={apiPayments}
              getRowKey={(tx) => tx.id}
              ariaLabel={t.management.finances.tabs.payments}
              onRowClick={(tx) => {
                if (tx.apartmentId) {
                  setSelectedAdminApartmentId(tx.apartmentId);
                  setManagementRoute('apartment-details');
                }
              }}
              columns={[
                {
                  key: 'receipt',
                  header: t.management.finances.colReceipt,
                  cellClassName: 'font-mono text-primary',
                  render: (tx) => <bdi dir="ltr">{tx.code}</bdi>,
                },
                {
                  key: 'apartment',
                  header: t.management.finances.colApartment,
                  cellClassName: 'font-bold text-primary tabular-nums',
                  render: (tx) => (
                    <bdi dir="ltr">
                      {tx.apartmentId
                        ? formatApartmentCode(
                            tx.apartmentId,
                            tx.block === 'A' || tx.block === 'B' ? tx.block : null,
                            tx.unitNumber
                          )
                        : t.common.all}
                    </bdi>
                  ),
                },
                {
                  key: 'date',
                  header: t.management.finances.colDate,
                  cellClassName: 'tabular-nums text-on-surface-muted',
                  render: (tx) => formatDate(tx.date),
                },
                {
                  key: 'period',
                  header: t.management.finances.colPeriod,
                  cellClassName: 'text-on-surface',
                  render: (tx) => (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span>{formatMonthYear(tx.periodKey)}</span>
                      {tx.status === 'reversed' && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-danger-surface text-danger">
                          {t.management.finances.statusLabels.reversed}
                        </span>
                      )}
                    </div>
                  ),
                },
                {
                  key: 'method',
                  header: t.management.finances.colMethod,
                  cellClassName: 'text-on-surface-muted',
                  render: (tx) =>
                    t.management.finances.methods[tx.method as FinancePaymentMethod] ?? tx.method,
                },
                {
                  key: 'amount',
                  header: t.management.finances.colAmount,
                  align: 'end',
                  render: (tx) => (
                    <div className="text-end tabular-nums">
                      <div
                        className={`font-bold ${
                          tx.status === 'reversed' ? 'line-through text-on-surface-muted' : 'text-success'
                        }`}
                      >
                        <bdi dir="ltr">{formatMinorMoney(tx.amountTryKurus, 'TRY', { signed: true })}</bdi>
                      </div>
                      {tx.originalCurrency !== 'TRY' && (
                        <div className="text-[10px] text-on-surface-muted">
                          <bdi dir="ltr">
                            {format(t.payments.originalAndTry, {
                              original: formatMinorMoney(tx.originalAmountMinor, tx.originalCurrency),
                              rate: formatRate(tx.exchangeRateMicros),
                              tryAmount: formatMinorMoney(tx.amountTryKurus, 'TRY'),
                            })}
                          </bdi>
                        </div>
                      )}
                    </div>
                  ),
                },
                ...(isManager
                  ? [
                      {
                        key: 'actions',
                        header: '',
                        align: 'end' as const,
                        render: (tx: FinanceLedgerItem) =>
                          tx.status === 'posted' ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openCorrectionModal(tx);
                              }}
                              className="px-2.5 py-1 rounded-lg border border-outline bg-surface hover:bg-danger-surface text-[11px] font-semibold text-danger inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              {t.management.finances.reverseBtn}
                            </button>
                          ) : null,
                      },
                    ]
                  : []),
              ]}
              renderMobileCard={(tx) => {
                const methodLabel =
                  t.management.finances.methods[tx.method as FinancePaymentMethod] ?? tx.method;
                return (
                  <div className="space-y-2 text-xs min-w-0">
                    <div className="flex items-start justify-between gap-3 min-w-0">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-primary tabular-nums">
                            {t.common.aptShort}{' '}
                            <bdi dir="ltr">
                              {tx.apartmentId
                                ? formatApartmentCode(
                                    tx.apartmentId,
                                    tx.block === 'A' || tx.block === 'B' ? tx.block : null,
                                    tx.unitNumber
                                  )
                                : t.common.all}
                            </bdi>
                          </span>
                          <span className="text-[11px] font-mono text-on-surface-muted">
                            · <bdi dir="ltr">{tx.code}</bdi>
                          </span>
                          {tx.status === 'reversed' && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-danger-surface text-danger">
                              {t.management.finances.statusLabels.reversed}
                            </span>
                          )}
                        </div>
                        <div className="text-on-surface font-medium">{formatMonthYear(tx.periodKey)}</div>
                        <div className="text-[11px] text-on-surface-muted tabular-nums">
                          {formatDate(tx.date)} · {methodLabel}
                        </div>
                      </div>
                      <div className="text-end shrink-0 tabular-nums">
                        <div
                          className={`text-sm font-bold ${
                            tx.status === 'reversed' ? 'line-through text-on-surface-muted' : 'text-success'
                          }`}
                        >
                          <bdi dir="ltr">{formatMinorMoney(tx.amountTryKurus, 'TRY', { signed: true })}</bdi>
                        </div>
                        {tx.originalCurrency !== 'TRY' && (
                          <div className="text-[10px] text-on-surface-muted">
                            <bdi dir="ltr">{formatMinorMoney(tx.originalAmountMinor, tx.originalCurrency)}</bdi>
                          </div>
                        )}
                      </div>
                    </div>
                    {isManager && tx.status === 'posted' && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openCorrectionModal(tx);
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-outline bg-surface hover:bg-danger-surface text-[11px] font-semibold text-danger inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          {t.management.finances.reverseBtn}
                        </button>
                      </div>
                    )}
                  </div>
                );
              }}
            />
          ) : (
            <AdaptiveDataView
              items={demoPaymentRegister}
              getRowKey={(tx) => tx.id}
              ariaLabel={t.management.finances.tabs.payments}
              onRowClick={(tx) => {
                setSelectedAdminApartmentId(tx.apartmentId);
                setManagementRoute('apartment-details');
              }}
              columns={[
                {
                  key: 'receipt',
                  header: t.management.finances.colReceipt,
                  cellClassName: 'font-mono text-primary',
                  render: (tx) => <bdi dir="ltr">{tx.id}</bdi>,
                },
                {
                  key: 'apartment',
                  header: t.management.finances.colApartment,
                  cellClassName: 'font-bold text-primary tabular-nums',
                  render: (tx) => <bdi dir="ltr">{formatApartmentCode(tx.apartmentId)}</bdi>,
                },
                {
                  key: 'date',
                  header: t.management.finances.colDate,
                  cellClassName: 'tabular-nums text-on-surface-muted',
                  render: (tx) => formatDate(tx.date),
                },
                {
                  key: 'period',
                  header: t.management.finances.colPeriod,
                  cellClassName: 'text-on-surface',
                  render: (tx) => localizeTx(tx).periodLabel,
                },
                {
                  key: 'method',
                  header: t.management.finances.colMethod,
                  cellClassName: 'text-on-surface-muted',
                  render: (tx) => localizeTx(tx).method,
                },
                {
                  key: 'amount',
                  header: t.management.finances.colAmount,
                  align: 'end',
                  cellClassName: 'font-bold text-success tabular-nums',
                  render: (tx) => <bdi dir="ltr">{formatMoney(tx.amount, { signed: true })}</bdi>,
                },
              ]}
              renderMobileCard={(tx) => {
                const txLoc = localizeTx(tx);
                return (
                  <div className="flex items-start justify-between gap-3 text-xs min-w-0">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-primary tabular-nums">
                          {t.common.aptShort} <bdi dir="ltr">{formatApartmentCode(tx.apartmentId)}</bdi>
                        </span>
                        <span className="text-[11px] font-mono text-on-surface-muted">
                          · <bdi dir="ltr">{tx.id}</bdi>
                        </span>
                      </div>
                      <div className="text-on-surface font-medium">{txLoc.periodLabel}</div>
                      <div className="text-[11px] text-on-surface-muted tabular-nums">
                        {formatDate(tx.date)} · {txLoc.method}
                      </div>
                    </div>
                    <div className="text-sm font-bold text-success tabular-nums shrink-0">
                      <bdi dir="ltr">{formatMoney(tx.amount, { signed: true })}</bdi>
                    </div>
                  </div>
                );
              }}
            />
          )}
        </div>
      )}

      {activeTab === 'finances-charges' && (
        <form onSubmit={handleSubmitCharge} className="max-w-xl bg-surface-card border border-outline rounded-2xl p-4 sm:p-6 space-y-4 min-w-0">
          <div className="flex items-center gap-2 text-primary font-bold text-base">
            <Zap className="w-4 h-4 text-accent shrink-0" />
            <span>{t.management.finances.bulkTitle}</span>
          </div>
          <p className="text-xs text-on-surface-muted">{t.management.finances.bulkDesc}</p>

          {chargeError && (
            <div className="p-3 rounded-xl bg-danger-surface border border-danger/30 text-danger text-xs flex items-start gap-2" role="alert">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words">{chargeError}</span>
            </div>
          )}

          {isFinanceStaff && (
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.finances.chargeTargetLabel}
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(['bulk', 'single'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      setChargeTarget(mode);
                      setChargeError(null);
                      setChargeIdemKey(createFinanceIdempotencyKey());
                    }}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer border abr1-touch-chip ${
                      chargeTarget === mode
                        ? 'bg-primary text-on-primary border-primary'
                        : 'bg-surface border-outline text-on-surface-muted hover:text-primary'
                    }`}
                  >
                    {mode === 'bulk'
                      ? t.management.finances.chargeTargetBulk
                      : t.management.finances.chargeTargetSingle}
                  </button>
                ))}
              </div>
            </div>
          )}

          {isFinanceStaff && chargeTarget === 'single' ? (
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.finances.apartmentLabel}
              </label>
              <select
                value={chargeSingleApt}
                onChange={(e) => {
                  setChargeSingleApt(e.target.value);
                  setChargeIdemKey(createFinanceIdempotencyKey());
                }}
                className="w-full min-w-0 max-w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              >
                {financeApartments.map((a) => (
                  <option key={a.apartmentId} value={a.apartmentId}>
                    {format(t.management.finances.payAptOption, {
                      id: formatApartmentCode(a.apartmentId, a.block, a.unitNumber),
                      owner: a.ownerName || t.management.apartments.noLinkedOwner,
                      balance: formatMinorMoney(a.balanceKurus, 'TRY'),
                    })}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.finances.scopeLabel}
              </label>
              <select
                value={chargeScope}
                onChange={(e) => {
                  setChargeScope(e.target.value as typeof chargeScope);
                  setChargeIdemKey(createFinanceIdempotencyKey());
                }}
                className="w-full min-w-0 max-w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              >
                <option value="all">
                  {format(t.management.finances.scopeAll, {
                    apartments: plural(totalApartmentsInScope.all, t.plurals.apartmentsShort),
                  })}
                </option>
                <option value="A">
                  {format(t.management.finances.scopeA, {
                    apartments: plural(totalApartmentsInScope.A, t.plurals.apartmentsShort),
                  })}
                </option>
                <option value="B">
                  {format(t.management.finances.scopeB, {
                    apartments: plural(totalApartmentsInScope.B, t.plurals.apartmentsShort),
                  })}
                </option>
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.finances.billingPeriodLabel}
              </label>
              <select
                value={chargePeriodKey}
                onChange={(e) => {
                  const nextPeriod = e.target.value;
                  setChargePeriodKey(nextPeriod);
                  setChargeDueDate(`${nextPeriod}-10`);
                  setChargeIdemKey(createFinanceIdempotencyKey());
                }}
                className="w-full min-w-0 max-w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              >
                {billingPeriodKeys.map((key) => (
                  <option key={key} value={key}>
                    {formatMonthYear(key)}
                  </option>
                ))}
              </select>
            </div>
            {isFinanceStaff && (
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-on-surface mb-1">
                  {t.management.finances.dueDateLabel}
                </label>
                <input
                  type="date"
                  dir="ltr"
                  value={chargeDueDate}
                  onChange={(e) => {
                    setChargeDueDate(e.target.value);
                    setChargeIdemKey(createFinanceIdempotencyKey());
                  }}
                  className="w-full min-w-0 px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.finances.amountPerAptLabel}
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                dir="ltr"
                value={chargeAmount}
                onChange={(e) => {
                  setChargeAmountTouched(true);
                  setChargeAmount(e.target.value);
                  setChargeIdemKey(createFinanceIdempotencyKey());
                }}
                className="w-full min-w-0 px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm font-bold text-primary tabular-nums text-start"
              />
            </div>
            {isFinanceStaff && (
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-on-surface mb-1">
                  {t.management.finances.currencyLabel}
                </label>
                <select
                  value={chargeCurrency}
                  onChange={(e) => {
                    const nextCurrency = e.target.value as FinanceCurrency;
                    setChargeCurrency(nextCurrency);
                    setChargeExchangeRate(getInitialFxRateInput(nextCurrency));
                    setChargeIdemKey(createFinanceIdempotencyKey());
                  }}
                  className="w-full min-w-0 max-w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm font-semibold text-primary"
                >
                  {API_CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {isFinanceStaff && chargeCurrency !== 'TRY' && (
            <div className="p-3 rounded-xl bg-surface border border-outline space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-on-surface mb-1">
                    {t.management.finances.exchangeRateLabel}
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    min="0.01"
                    dir="ltr"
                    placeholder={getInitialFxRateInput(chargeCurrency)}
                    value={chargeExchangeRate}
                    onChange={(e) => {
                      setChargeExchangeRate(e.target.value);
                      setChargeIdemKey(createFinanceIdempotencyKey());
                    }}
                    className="w-full min-w-0 px-3.5 py-2 rounded-xl border border-outline bg-surface-card text-sm font-bold text-primary tabular-nums"
                  />
                </div>
                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-on-surface mb-1">
                    {t.management.finances.fxRateDateLabel}
                  </label>
                  <input
                    type="date"
                    dir="ltr"
                    value={chargeFxRateDate}
                    onChange={(e) => {
                      setChargeFxRateDate(e.target.value);
                      setChargeIdemKey(createFinanceIdempotencyKey());
                    }}
                    className="w-full min-w-0 px-3.5 py-2 rounded-xl border border-outline bg-surface-card text-sm text-primary"
                  />
                </div>
                <div className="text-xs">
                  <div className="text-on-surface-muted">{t.management.finances.tryPreviewLabel}</div>
                  <div className="text-sm font-bold text-primary tabular-nums mt-0.5">
                    <bdi dir="ltr">
                      {chargeTryPreview !== null ? formatMoney(chargeTryPreview) : '—'}
                    </bdi>
                  </div>
                </div>
              </div>
              <p className="text-[11px] text-on-surface-muted">{t.management.finances.exchangeRateHint}</p>
            </div>
          )}

          <label className="flex items-center gap-2 text-xs font-semibold text-primary cursor-pointer min-h-[44px]">
            <input
              type="checkbox"
              checked={chargeSpecial}
              onChange={(e) => {
                setChargeSpecial(e.target.checked);
                setChargeIdemKey(createFinanceIdempotencyKey());
              }}
              className="w-4 h-4 rounded border-outline text-accent"
            />
            {t.management.finances.specialChargeLabel}
          </label>

          {(chargeSpecial || isFinanceStaff) && (
            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.finances.specialTitleLabel}
              </label>
              <input
                type="text"
                value={chargeTitle}
                onChange={(e) => {
                  setChargeTitle(e.target.value);
                  setChargeIdemKey(createFinanceIdempotencyKey());
                }}
                placeholder={t.management.finances.specialTitlePlaceholder}
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              />
            </div>
          )}

          {isFinanceStaff && (
            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.finances.commentLabel}
              </label>
              <input
                type="text"
                value={chargeComment}
                onChange={(e) => {
                  setChargeComment(e.target.value);
                  setChargeIdemKey(createFinanceIdempotencyKey());
                }}
                placeholder={t.management.finances.commentPlaceholder}
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={chargeSubmitting}
            className="w-full py-3 rounded-xl bg-primary hover:bg-secondary disabled:opacity-60 text-on-primary text-xs font-semibold cursor-pointer min-h-[44px] inline-flex items-center justify-center gap-2"
          >
            {chargeSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
            {t.management.finances.generateChargesBtn}
          </button>
        </form>
      )}

      {activeTab === 'finances-debts' && (
        <div className="bg-surface-card border border-outline rounded-2xl overflow-hidden min-w-0">
          {isFinanceStaff ? (
            apiDebtors.length === 0 ? (
              <div className="p-8 text-center text-sm text-success font-semibold">
                {t.management.finances.noDebts}
              </div>
            ) : (
              <div className="divide-y divide-outline">
                {apiDebtors.map((apt) => (
                  <div key={apt.apartmentId} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
                    <div className="min-w-0 space-y-1">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedAdminApartmentId(apt.apartmentId);
                          setManagementRoute('apartment-details');
                        }}
                        className="text-sm font-bold text-primary hover:underline tabular-nums cursor-pointer text-start break-words max-w-full min-h-[36px] inline-flex items-center"
                      >
                        <span>
                          {t.common.aptShort}{' '}
                          <bdi dir="ltr">{formatApartmentCode(apt.apartmentId, apt.block, apt.unitNumber)}</bdi> ·{' '}
                          {apt.ownerName || t.management.apartments.noLinkedOwner}
                        </span>
                      </button>
                      <div className="text-xs text-on-surface-muted tabular-nums">
                        {format(t.management.finances.debtorsOverviewMeta, {
                          charged: formatMinorMoney(apt.chargedTotalKurus, 'TRY'),
                          paid: formatMinorMoney(apt.paidTotalKurus, 'TRY'),
                          monthsText: plural(apt.overdueMonths, t.plurals.monthsShort),
                        })}
                      </div>
                      <div className="text-[11px] text-on-surface-muted tabular-nums">
                        {t.management.finances.lastReminderLabel}{' '}
                        {apt.lastReminderAt
                          ? formatDateTime(apt.lastReminderAt)
                          : t.management.finances.noReminderRecorded}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 shrink-0">
                      <span className="text-base font-bold text-danger tabular-nums">
                        <bdi dir="ltr">{formatMinorMoney(apt.balanceKurus, 'TRY')}</bdi>
                      </span>
                      <button
                        type="button"
                        onClick={() => openReminderModal(apt)}
                        className="px-3 py-2 rounded-lg border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer abr1-touch-chip"
                      >
                        <BellRing className="w-3.5 h-3.5 text-warning-text" />
                        {t.management.finances.remindBtn}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : demoDebtorApts.length === 0 ? (
            <div className="p-8 text-center text-sm text-success font-semibold">
              {t.management.finances.noDebts}
            </div>
          ) : (
            <div className="divide-y divide-outline">
              {demoDebtorApts.map((apt) => (
                <div key={apt.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAdminApartmentId(apt.id);
                        setManagementRoute('apartment-details');
                      }}
                      className="text-sm font-bold text-primary hover:underline tabular-nums cursor-pointer text-start break-words max-w-full min-h-[44px] inline-flex items-center"
                    >
                      <span>
                        {t.common.aptShort} <bdi dir="ltr">{formatApartmentCode(apt.id, apt.block)}</bdi> · {apt.ownerName}
                      </span>
                    </button>
                    <div className="text-xs text-on-surface-muted tabular-nums">
                      {format(t.management.finances.debtRowMeta, {
                        date: formatDate(apt.paidThrough),
                        monthsText: plural(apt.overdueMonths, t.plurals.monthsShort),
                      })}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3">
                    <span className="text-base font-bold text-danger tabular-nums">
                      <bdi dir="ltr">{formatMoney(apt.balance)}</bdi>
                    </span>
                    <button
                      type="button"
                      onClick={() => sendDebtReminder(apt.id)}
                      className="px-3 py-2 rounded-lg border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer abr1-touch-chip"
                    >
                      <BellRing className="w-3.5 h-3.5 text-warning-text" />
                      {t.management.finances.remindBtn}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'finances-expenses' && (
        <div className="space-y-5 min-w-0">
          {isFinanceStaff && (
            <form
              onSubmit={handleCreateExpense}
              className="bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 space-y-4 min-w-0"
            >
              <h2 className="abr1-section-title font-bold text-primary">{t.management.finances.expenseFormTitle}</h2>

              {expenseError && (
                <div className="p-3 rounded-xl bg-danger-surface border border-danger/30 text-danger text-xs flex items-start gap-2" role="alert">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="break-words">{expenseError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 min-w-0">
                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-on-surface mb-1">
                    {t.management.finances.expenseCategoryLabel}
                  </label>
                  <select
                    value={expenseCategory}
                    onChange={(e) => {
                      setExpenseCategory(e.target.value);
                      setExpenseIdemKey(createFinanceIdempotencyKey());
                    }}
                    className="w-full min-w-0 max-w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
                  >
                    {expenseCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {t.management.finances.expenseCategories[
                          cat as keyof typeof t.management.finances.expenseCategories
                        ] ?? cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-on-surface mb-1">
                    {t.management.finances.expenseDateLabel}
                  </label>
                  <input
                    type="date"
                    dir="ltr"
                    value={expenseDate}
                    onChange={(e) => {
                      setExpenseDate(e.target.value);
                      setExpenseIdemKey(createFinanceIdempotencyKey());
                    }}
                    className="w-full min-w-0 px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
                  />
                </div>

                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-on-surface mb-1">
                    {t.management.finances.colMethod}
                  </label>
                  <select
                    value={expenseMethod}
                    onChange={(e) => {
                      setExpenseMethod(e.target.value as FinancePaymentMethod);
                      setExpenseIdemKey(createFinanceIdempotencyKey());
                    }}
                    className="w-full min-w-0 max-w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
                  >
                    {API_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {t.management.finances.methods[m]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 min-w-0">
                <div className="sm:col-span-2 min-w-0">
                  <label className="block text-xs font-semibold text-on-surface mb-1">
                    {t.management.finances.expenseTitleLabel}
                  </label>
                  <input
                    type="text"
                    value={expenseTitle}
                    onChange={(e) => {
                      setExpenseTitle(e.target.value);
                      setExpenseIdemKey(createFinanceIdempotencyKey());
                    }}
                    placeholder={t.management.finances.expenseTitlePlaceholder}
                    className="w-full min-w-0 px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2 min-w-0">
                  <div className="min-w-0">
                    <label className="block text-xs font-semibold text-on-surface mb-1">
                      {t.management.finances.colAmount}
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      dir="ltr"
                      value={expenseAmount}
                      onChange={(e) => {
                        setExpenseAmount(e.target.value);
                        setExpenseIdemKey(createFinanceIdempotencyKey());
                      }}
                      className="w-full min-w-0 px-3 py-2.5 rounded-xl border border-outline bg-surface text-sm font-bold text-primary tabular-nums"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="block text-xs font-semibold text-on-surface mb-1">
                      {t.management.finances.currencyLabel}
                    </label>
                    <select
                      value={expenseCurrency}
                      onChange={(e) => {
                        const nextCurrency = e.target.value as FinanceCurrency;
                        setExpenseCurrency(nextCurrency);
                        setExpenseExchangeRate(getInitialFxRateInput(nextCurrency));
                        setExpenseIdemKey(createFinanceIdempotencyKey());
                      }}
                      className="w-full min-w-0 px-2.5 py-2.5 rounded-xl border border-outline bg-surface text-sm font-semibold text-primary"
                    >
                      {API_CURRENCIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {expenseCurrency !== 'TRY' && (
                <div className="p-3 rounded-xl bg-surface border border-outline grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <div className="min-w-0">
                    <label className="block text-xs font-semibold text-on-surface mb-1">
                      {t.management.finances.exchangeRateLabel}
                    </label>
                    <input
                      type="number"
                      step="0.0001"
                      min="0.01"
                      dir="ltr"
                      placeholder={getInitialFxRateInput(expenseCurrency)}
                      value={expenseExchangeRate}
                      onChange={(e) => {
                        setExpenseExchangeRate(e.target.value);
                        setExpenseIdemKey(createFinanceIdempotencyKey());
                      }}
                      className="w-full min-w-0 px-3.5 py-2 rounded-xl border border-outline bg-surface-card text-sm font-bold text-primary tabular-nums"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="block text-xs font-semibold text-on-surface mb-1">
                      {t.management.finances.fxRateDateLabel}
                    </label>
                    <input
                      type="date"
                      dir="ltr"
                      value={expenseFxRateDate}
                      onChange={(e) => {
                        setExpenseFxRateDate(e.target.value);
                        setExpenseIdemKey(createFinanceIdempotencyKey());
                      }}
                      className="w-full min-w-0 px-3.5 py-2 rounded-xl border border-outline bg-surface-card text-sm text-primary"
                    />
                  </div>
                  <div className="text-xs">
                    <div className="text-on-surface-muted">{t.management.finances.tryPreviewLabel}</div>
                    <div className="text-sm font-bold text-primary tabular-nums mt-0.5">
                      <bdi dir="ltr">
                        {expenseTryPreview !== null ? formatMoney(expenseTryPreview) : '—'}
                      </bdi>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                <div className="flex-1 min-w-0">
                  <label className="block text-xs font-semibold text-on-surface mb-1">
                    {t.management.finances.commentLabel}
                  </label>
                  <input
                    type="text"
                    value={expenseComment}
                    onChange={(e) => {
                      setExpenseComment(e.target.value);
                      setExpenseIdemKey(createFinanceIdempotencyKey());
                    }}
                    placeholder={t.management.finances.commentPlaceholder}
                    className="w-full min-w-0 px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
                  />
                </div>
                <button
                  type="submit"
                  disabled={expenseSubmitting}
                  className="px-5 py-2.5 rounded-xl bg-primary hover:bg-secondary disabled:opacity-60 text-on-primary text-xs font-semibold cursor-pointer min-h-[44px] inline-flex items-center justify-center gap-2 shrink-0"
                >
                  {expenseSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  {t.management.finances.recordExpenseBtn}
                </button>
              </div>
            </form>
          )}

          <div className="bg-surface-card border border-outline rounded-2xl overflow-hidden min-w-0">
            {isFinanceStaff ? (
              <AdaptiveDataView
                items={apiExpenses}
                getRowKey={(ex) => ex.id}
                ariaLabel={t.management.finances.tabs.expenses}
                columns={[
                  {
                    key: 'date',
                    header: t.management.finances.colDate,
                    cellClassName: 'tabular-nums text-on-surface-muted',
                    render: (ex) => formatDate(ex.date),
                  },
                  {
                    key: 'category',
                    header: t.management.finances.colCategory,
                    cellClassName: 'font-semibold text-secondary',
                    render: (ex) =>
                      t.management.finances.expenseCategories[
                        ex.categoryCode as keyof typeof t.management.finances.expenseCategories
                      ] ?? ex.categoryCode,
                  },
                  {
                    key: 'title',
                    header: t.management.finances.colExpenseItem,
                    cellClassName: 'font-semibold text-primary',
                    render: (ex) => (
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={ex.status === 'reversed' ? 'line-through text-on-surface-muted' : 'text-primary'}>
                            {ex.title}
                          </span>
                          {ex.status === 'reversed' && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-danger-surface text-danger">
                              {t.management.finances.statusLabels.reversed}
                            </span>
                          )}
                        </div>
                        {ex.reason && <div className="text-[11px] font-normal text-danger">{ex.reason}</div>}
                      </div>
                    ),
                  },
                  {
                    key: 'method',
                    header: t.management.finances.colMethod,
                    cellClassName: 'text-on-surface-muted',
                    render: (ex) =>
                      t.management.finances.methods[ex.method as FinancePaymentMethod] ?? ex.method,
                  },
                  {
                    key: 'amount',
                    header: t.management.finances.colAmount,
                    align: 'end',
                    render: (ex) => (
                      <div className="text-end tabular-nums">
                        <div className={`font-bold ${ex.status === 'reversed' ? 'line-through text-on-surface-muted' : 'text-danger'}`}>
                          <bdi dir="ltr">{formatMinorMoney(-ex.amountTryKurus, 'TRY', { signed: true })}</bdi>
                        </div>
                        {ex.originalCurrency !== 'TRY' && (
                          <div className="text-[10px] text-on-surface-muted">
                            <bdi dir="ltr">
                              {format(t.payments.originalAndTry, {
                                original: formatMinorMoney(ex.originalAmountMinor, ex.originalCurrency),
                                rate: formatRate(ex.exchangeRateMicros),
                                tryAmount: formatMinorMoney(ex.amountTryKurus, 'TRY'),
                              })}
                            </bdi>
                          </div>
                        )}
                      </div>
                    ),
                  },
                  ...(isManager
                    ? [
                        {
                          key: 'actions',
                          header: '',
                          align: 'end' as const,
                          render: (ex: FinanceLedgerItem) =>
                            ex.status === 'posted' ? (
                              <button
                                type="button"
                                onClick={() => openCorrectionModal(ex)}
                                className="px-2.5 py-1 rounded-lg border border-outline bg-surface hover:bg-danger-surface text-[11px] font-semibold text-danger inline-flex items-center gap-1 cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                {t.management.finances.reverseBtn}
                              </button>
                            ) : null,
                        },
                      ]
                    : []),
                ]}
                renderMobileCard={(ex) => {
                  const catLabel =
                    t.management.finances.expenseCategories[
                      ex.categoryCode as keyof typeof t.management.finances.expenseCategories
                    ] ?? ex.categoryCode;
                  const methodLabel =
                    t.management.finances.methods[ex.method as FinancePaymentMethod] ?? ex.method;
                  return (
                    <div className="space-y-2 text-xs min-w-0">
                      <div className="flex items-start justify-between gap-3 min-w-0">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-secondary">
                            <span>{catLabel}</span>
                            {ex.status === 'reversed' && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-danger-surface text-danger">
                                {t.management.finances.statusLabels.reversed}
                              </span>
                            )}
                          </div>
                          <div className={`font-semibold break-words ${ex.status === 'reversed' ? 'line-through text-on-surface-muted' : 'text-primary'}`}>
                            {ex.title}
                          </div>
                          <div className="text-[11px] text-on-surface-muted tabular-nums">
                            {formatDate(ex.date)} · {methodLabel}
                          </div>
                          {ex.reason && <div className="text-[11px] text-danger break-words">{ex.reason}</div>}
                        </div>
                        <div className="text-end shrink-0 tabular-nums">
                          <div className={`text-sm font-bold ${ex.status === 'reversed' ? 'line-through text-on-surface-muted' : 'text-danger'}`}>
                            <bdi dir="ltr">{formatMinorMoney(-ex.amountTryKurus, 'TRY', { signed: true })}</bdi>
                          </div>
                          {ex.originalCurrency !== 'TRY' && (
                            <div className="text-[10px] text-on-surface-muted">
                              <bdi dir="ltr">{formatMinorMoney(ex.originalAmountMinor, ex.originalCurrency)}</bdi>
                            </div>
                          )}
                        </div>
                      </div>
                      {isManager && ex.status === 'posted' && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => openCorrectionModal(ex)}
                            className="px-2.5 py-1.5 rounded-lg border border-outline bg-surface hover:bg-danger-surface text-[11px] font-semibold text-danger inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            {t.management.finances.reverseBtn}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                }}
              />
            ) : (
              <AdaptiveDataView
                items={demoExpenseRegister}
                getRowKey={(ex) => ex.id}
                ariaLabel={t.management.finances.tabs.expenses}
                columns={[
                  {
                    key: 'date',
                    header: t.management.finances.colDate,
                    cellClassName: 'tabular-nums text-on-surface-muted',
                    render: (ex) => formatDate(ex.date),
                  },
                  {
                    key: 'category',
                    header: t.management.finances.colCategory,
                    cellClassName: 'font-semibold text-secondary',
                    render: (ex) => localizeTx(ex).category,
                  },
                  {
                    key: 'title',
                    header: t.management.finances.colExpenseItem,
                    cellClassName: 'font-semibold text-primary',
                    render: (ex) => localizeTx(ex).title,
                  },
                  {
                    key: 'method',
                    header: t.management.finances.colMethod,
                    cellClassName: 'text-on-surface-muted',
                    render: (ex) => localizeTx(ex).method,
                  },
                  {
                    key: 'amount',
                    header: t.management.finances.colAmount,
                    align: 'end',
                    cellClassName: 'font-bold text-danger tabular-nums',
                    render: (ex) => <bdi dir="ltr">{formatMoney(-ex.amount, { signed: true })}</bdi>,
                  },
                ]}
                renderMobileCard={(ex) => {
                  const exLoc = localizeTx(ex);
                  return (
                    <div className="flex items-start justify-between gap-3 text-xs min-w-0">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-[11px] font-semibold text-secondary">{exLoc.category}</div>
                        <div className="font-semibold text-primary break-words">{exLoc.title}</div>
                        <div className="text-[11px] text-on-surface-muted tabular-nums">
                          {formatDate(ex.date)} · {exLoc.method}
                        </div>
                      </div>
                      <div className="text-sm font-bold text-danger tabular-nums shrink-0">
                        <bdi dir="ltr">{formatMoney(-ex.amount, { signed: true })}</bdi>
                      </div>
                    </div>
                  );
                }}
              />
            )}
          </div>
        </div>
      )}

      {/* Record Payment Modal */}
      <Modal
        open={payOpen}
        onClose={() => setPayOpen(false)}
        title={t.management.finances.payModalTitle}
      >
        <form onSubmit={handleRecordPayment} className="space-y-4 min-w-0">
          {payError && (
            <div className="p-3 rounded-xl bg-danger-surface border border-danger/30 text-danger text-xs flex items-start gap-2" role="alert">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words">{payError}</span>
            </div>
          )}

          <div className="min-w-0">
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.finances.colApartment}
            </label>
            <select
              value={payApt}
              onChange={(e) => {
                setPayApt(e.target.value);
                setPayIdemKey(createFinanceIdempotencyKey());
              }}
              className="w-full min-w-0 max-w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
            >
              {isFinanceStaff
                ? financeApartments.map((a) => (
                    <option key={a.apartmentId} value={a.apartmentId}>
                      {format(t.management.finances.payAptOption, {
                        id: formatApartmentCode(a.apartmentId, a.block, a.unitNumber),
                        owner: a.ownerName || t.management.apartments.noLinkedOwner,
                        balance: formatMinorMoney(a.balanceKurus, 'TRY'),
                      })}
                    </option>
                  ))
                : apartments.map((a) => (
                    <option key={a.id} value={a.id}>
                      {format(t.management.finances.payAptOption, {
                        id: formatApartmentCode(a.id, a.block),
                        owner: a.ownerName,
                        balance: formatMoney(a.balance),
                      })}
                    </option>
                  ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {isFinanceStaff ? t.management.finances.colAmount : t.management.aptDetails.amountTryLabel}
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                dir="ltr"
                value={payAmount}
                onChange={(e) => {
                  setPayAmount(e.target.value);
                  setPayIdemKey(createFinanceIdempotencyKey());
                }}
                className="w-full min-w-0 px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm font-bold text-primary tabular-nums text-start"
              />
            </div>

            {isFinanceStaff ? (
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-on-surface mb-1">
                  {t.management.finances.currencyLabel}
                </label>
                <select
                  value={payCurrency}
                  onChange={(e) => {
                    const nextCurrency = e.target.value as FinanceCurrency;
                    setPayCurrency(nextCurrency);
                    setPayExchangeRate(getInitialFxRateInput(nextCurrency));
                    setPayIdemKey(createFinanceIdempotencyKey());
                  }}
                  className="w-full min-w-0 max-w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm font-semibold text-primary"
                >
                  {API_CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-on-surface mb-1">
                  {t.management.finances.colMethod}
                </label>
                <select
                  value={payDemoMethod}
                  onChange={(e) => setPayDemoMethod(e.target.value)}
                  className="w-full min-w-0 max-w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
                >
                  {DEMO_PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {tDomain('paymentMethod', m)}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {isFinanceStaff && payCurrency !== 'TRY' && (
            <div className="p-3 rounded-xl bg-surface border border-outline space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-on-surface mb-1">
                    {t.management.finances.exchangeRateLabel}
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    min="0.01"
                    dir="ltr"
                    placeholder={getInitialFxRateInput(payCurrency)}
                    value={payExchangeRate}
                    onChange={(e) => {
                      setPayExchangeRate(e.target.value);
                      setPayIdemKey(createFinanceIdempotencyKey());
                    }}
                    className="w-full min-w-0 px-3.5 py-2 rounded-xl border border-outline bg-surface-card text-sm font-bold text-primary tabular-nums"
                  />
                </div>
                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-on-surface mb-1">
                    {t.management.finances.fxRateDateLabel}
                  </label>
                  <input
                    type="date"
                    dir="ltr"
                    value={payFxRateDate}
                    onChange={(e) => {
                      setPayFxRateDate(e.target.value);
                      setPayIdemKey(createFinanceIdempotencyKey());
                    }}
                    className="w-full min-w-0 px-3.5 py-2 rounded-xl border border-outline bg-surface-card text-sm text-primary"
                  />
                </div>
                <div className="text-xs">
                  <div className="text-on-surface-muted">{t.management.finances.tryPreviewLabel}</div>
                  <div className="text-sm font-bold text-primary tabular-nums mt-0.5">
                    <bdi dir="ltr">{payTryPreview !== null ? formatMoney(payTryPreview) : '—'}</bdi>
                  </div>
                </div>
              </div>
              <p className="text-[11px] text-on-surface-muted">{t.management.finances.exchangeRateHint}</p>
            </div>
          )}

          {isFinanceStaff && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-on-surface mb-1">
                  {t.management.finances.colMethod}
                </label>
                <select
                  value={payApiMethod}
                  onChange={(e) => {
                    setPayApiMethod(e.target.value as FinancePaymentMethod);
                    setPayIdemKey(createFinanceIdempotencyKey());
                  }}
                  className="w-full min-w-0 max-w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
                >
                  {API_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {t.management.finances.methods[m]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-on-surface mb-1">
                  {t.management.finances.paymentDateLabel}
                </label>
                <input
                  type="date"
                  dir="ltr"
                  value={payDate}
                  onChange={(e) => {
                    setPayDate(e.target.value);
                    setPayIdemKey(createFinanceIdempotencyKey());
                  }}
                  className="w-full min-w-0 px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
                />
              </div>
            </div>
          )}

          <div className="min-w-0">
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.finances.payPurposeLabel}
            </label>
            <select
              value={payPeriodKey}
              onChange={(e) => {
                setPayPeriodKey(e.target.value);
                setPayIdemKey(createFinanceIdempotencyKey());
              }}
              className="w-full min-w-0 max-w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
            >
              {billingPeriodKeys.map((key) => (
                <option key={key} value={key}>
                  {formatMonthYear(key)}
                </option>
              ))}
            </select>
          </div>

          {isFinanceStaff && (
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.finances.commentLabel}
              </label>
              <input
                type="text"
                value={payComment}
                onChange={(e) => {
                  setPayComment(e.target.value);
                  setPayIdemKey(createFinanceIdempotencyKey());
                }}
                placeholder={t.management.finances.commentPlaceholder}
                className="w-full min-w-0 px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={paySubmitting}
            className="w-full py-2.5 rounded-xl bg-primary disabled:opacity-60 text-on-primary text-xs font-semibold cursor-pointer min-h-[44px] inline-flex items-center justify-center gap-2"
          >
            {paySubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
            {t.management.finances.submitPaymentBtn}
          </button>
        </form>
      </Modal>

      {/* Void / Reverse Correction Modal (MANAGER ONLY) */}
      <Modal
        open={Boolean(correctionTarget)}
        onClose={() => setCorrectionTarget(null)}
        title={
          correctionTarget?.entryType === 'charge'
            ? t.management.finances.voidChargeTitle
            : correctionTarget?.entryType === 'payment'
            ? t.management.finances.reversePaymentTitle
            : t.management.finances.reverseExpenseTitle
        }
        subtitle={
          correctionTarget
            ? `${correctionTarget.code}${
                correctionTarget.apartmentId
                  ? ` · ${formatApartmentCode(
                      correctionTarget.apartmentId,
                      correctionTarget.block === 'A' || correctionTarget.block === 'B'
                        ? correctionTarget.block
                        : null,
                      correctionTarget.unitNumber
                    )}`
                  : ''
              }`
            : undefined
        }
      >
        {correctionTarget && (
          <form onSubmit={handleConfirmCorrection} className="space-y-4 min-w-0">
            <div className="p-3 rounded-xl bg-surface border border-outline text-xs space-y-1">
              <div className="font-bold text-primary">{getLocalizedLedgerTitle(correctionTarget)}</div>
              <div className="font-mono text-on-surface-muted tabular-nums">
                <bdi dir="ltr">{formatMinorMoney(correctionTarget.amountTryKurus, 'TRY')}</bdi>
                {correctionTarget.originalCurrency !== 'TRY' && (
                  <span>
                    {' · '}
                    <bdi dir="ltr">
                      {formatMinorMoney(correctionTarget.originalAmountMinor, correctionTarget.originalCurrency)}
                    </bdi>
                  </span>
                )}
              </div>
              <p className="text-[11px] text-on-surface-muted pt-1">
                {t.management.finances.correctionAuditNote}
              </p>
            </div>

            {correctionError && (
              <div className="p-3 rounded-xl bg-danger-surface border border-danger/30 text-danger text-xs flex items-start gap-2" role="alert">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="break-words">{correctionError}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.finances.reasonLabel}
              </label>
              <textarea
                rows={3}
                value={correctionReason}
                onChange={(e) => {
                  setCorrectionReason(e.target.value);
                  setCorrectionIdemKey(createFinanceIdempotencyKey());
                }}
                placeholder={t.management.finances.reasonPlaceholder}
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              />
            </div>

            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setCorrectionTarget(null)}
                className="px-4 py-2.5 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={correctionSubmitting}
                className="px-4 py-2.5 rounded-xl bg-danger text-white text-xs font-semibold cursor-pointer disabled:opacity-60 inline-flex items-center gap-2"
              >
                {correctionSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                {t.management.finances.confirmCorrectionBtn}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Debt Reminder Audit Modal */}
      <Modal
        open={Boolean(remindTarget)}
        onClose={() => setRemindTarget(null)}
        title={t.management.finances.reminderModalTitle}
        subtitle={
          remindTarget
            ? `${t.common.aptShort} ${formatApartmentCode(remindTarget.apartmentId, remindTarget.block, remindTarget.unitNumber)} · ${formatMinorMoney(remindTarget.balanceKurus, 'TRY')}`
            : undefined
        }
      >
        {remindTarget && (
          <form onSubmit={handleConfirmReminderAudit} className="space-y-4 min-w-0">
            <div className="p-3.5 rounded-xl bg-warning-surface border border-outline text-xs text-on-surface leading-relaxed">
              {t.management.finances.reminderAuditDisclaimer}
            </div>

            {remindError && (
              <div className="p-3 rounded-xl bg-danger-surface border border-danger/30 text-danger text-xs flex items-start gap-2" role="alert">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="break-words">{remindError}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.finances.reminderNoteLabel}
              </label>
              <textarea
                rows={3}
                value={remindNote}
                onChange={(e) => {
                  setRemindNote(e.target.value);
                  setRemindIdemKey(createFinanceIdempotencyKey());
                }}
                placeholder={t.management.finances.reminderNotePlaceholder}
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              />
            </div>

            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setRemindTarget(null)}
                className="px-4 py-2.5 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={remindSubmitting}
                className="px-4 py-2.5 rounded-xl bg-primary text-on-primary text-xs font-semibold cursor-pointer disabled:opacity-60 inline-flex items-center gap-2"
              >
                {remindSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                {t.management.finances.confirmReminderAuditBtn}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
