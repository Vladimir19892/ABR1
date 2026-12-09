import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Download, FileSpreadsheet, FileText, Loader2 } from 'lucide-react';
import { localizeApartmentRef } from '../../i18n/translations';
import { useTranslation } from '../../i18n/useTranslation';
import { exportFinanceReport } from '../../services/financeApi';
import { useAbr1 } from '../../store/abr1Store';
import type {
  FinanceApartmentSummaryItem,
  FinanceChargeKind,
  FinanceLedgerItem,
} from '../../types/abr1';
import { formatApartmentCode, getAvailablePeriodKeys } from '../../utils/formatters';
import { AdaptiveDataView } from '../common/AdaptiveDataView';

export function ManagementReports() {
  const { authUser, apartments, transactions, financeVersion, handleApiUnauthorized, showToast } =
    useAbr1();
  const {
    t,
    lang,
    format,
    plural,
    formatMoney,
    formatMinorMoney,
    formatRate,
    formatDate,
    formatMonthYear,
    tDomain,
    localizeTx,
  } = useTranslation();

  const isFinanceStaff = Boolean(
    authUser && (authUser.roles.includes('MANAGER') || authUser.roles.includes('ACCOUNTANT'))
  );

  const [blockFilter, setBlockFilter] = useState<'all' | 'A' | 'B'>('all');
  const [periodFilter, setPeriodFilter] = useState<string>('all');
  const [reportType, setReportType] = useState<'apartments' | 'transactions'>('apartments');

  const [apiData, setApiData] = useState<{
    year: string;
    apartments: FinanceApartmentSummaryItem[];
    transactions: FinanceLedgerItem[];
  } | null>(null);
  const [loading, setLoading] = useState<boolean>(isFinanceStaff);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    if (!isFinanceStaff) {
      setLoading(false);
      setLoadError(null);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const res = await exportFinanceReport({
        block: blockFilter,
        periodKey: periodFilter,
      });
      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setLoadError(res.message || t.management.reports.loadError);
        return;
      }
      setApiData({
        year: res.data.year,
        apartments: res.data.apartments,
        transactions: res.data.transactions,
      });
    } catch {
      setLoadError(t.management.reports.loadError);
    } finally {
      setLoading(false);
    }
  }, [blockFilter, handleApiUnauthorized, isFinanceStaff, periodFilter, t.management.reports.loadError]);

  useEffect(() => {
    void loadReport();
  }, [loadReport, financeVersion]);

  const periodOptions = useMemo(
    () => getAvailablePeriodKeys([], { monthsBack: 11, monthsForward: 2, order: 'desc' }),
    []
  );

  // Fallback data for unauthenticated demo mode
  const scopedFallbackApts = useMemo(
    () => apartments.filter((a) => (blockFilter === 'all' ? true : a.block === blockFilter)),
    [apartments, blockFilter]
  );

  const scopedFallbackTxs = useMemo(
    () =>
      transactions.filter((tx) =>
        blockFilter === 'all' ? true : tx.block === blockFilter || tx.block === 'Комплекс'
      ),
    [transactions, blockFilter]
  );

  const apiApts = apiData?.apartments ?? [];
  const apiTxs = apiData?.transactions ?? [];
  const isPeriodFiltered = periodFilter !== 'all';

  const getAptChargedKurus = (a: FinanceApartmentSummaryItem) =>
    isPeriodFiltered ? (a.chargedPeriodKurus ?? a.chargedYearKurus) : a.chargedYearKurus;
  const getAptPaidKurus = (a: FinanceApartmentSummaryItem) =>
    isPeriodFiltered ? (a.paidPeriodKurus ?? a.paidYearKurus) : a.paidYearKurus;
  const getAptBalanceKurus = (a: FinanceApartmentSummaryItem) =>
    isPeriodFiltered ? (a.periodBalanceKurus ?? a.balanceKurus) : a.balanceKurus;

  const totalCharged = isFinanceStaff
    ? apiApts.reduce((s, a) => s + getAptChargedKurus(a), 0) / 100
    : scopedFallbackApts.reduce((s, a) => s + a.charged2026, 0);
  const totalPaid = isFinanceStaff
    ? apiApts.reduce((s, a) => s + getAptPaidKurus(a), 0) / 100
    : scopedFallbackApts.reduce((s, a) => s + a.paid2026, 0);
  const totalDebt = isFinanceStaff
    ? apiApts.reduce((s, a) => {
        const bal = getAptBalanceKurus(a);
        return s + (bal > 0 ? bal : 0);
      }, 0) / 100
    : scopedFallbackApts.reduce((s, a) => s + (a.balance > 0 ? a.balance : 0), 0);

  const scopeLabel =
    blockFilter === 'all'
      ? t.common.complexShort
      : blockFilter === 'A'
      ? t.common.blockA
      : t.common.blockB;

  const getApiTxLabel = (tx: FinanceLedgerItem) => {
    if (tx.entryType === 'payment') {
      return t.management.finances.typePayment;
    }
    if (tx.entryType === 'expense') {
      return `${tx.title} (${t.management.finances.expenseCategories[tx.categoryCode as keyof typeof t.management.finances.expenseCategories] ?? tx.categoryCode})`;
    }
    return tx.title;
  };

  const getApiTxCategoryLabel = (tx: FinanceLedgerItem) => {
    if (tx.entryType === 'payment') {
      return t.management.finances.typePayment;
    }
    if (tx.entryType === 'expense') {
      return (
        t.management.finances.expenseCategories[
          tx.categoryCode as keyof typeof t.management.finances.expenseCategories
        ] ?? tx.categoryCode
      );
    }
    return tx.chargeKind
      ? t.management.finances.chargeKinds[tx.chargeKind as FinanceChargeKind]
      : t.management.finances.typeCharge;
  };

  const handleDownloadCSV = () => {
    const escapeCsv = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
    let csvContent = '';

    if (isFinanceStaff && apiData) {
      if (reportType === 'apartments') {
        const header = t.management.reports.csvApartmentHeaders.map(escapeCsv);
        const rows = apiApts.map((a) => [
          escapeCsv(formatApartmentCode(a.apartmentId, a.block, a.unitNumber)),
          escapeCsv(a.block),
          escapeCsv(a.ownerName || t.management.apartments.noLinkedOwner),
          escapeCsv(a.occupantName || '—'),
          (getAptChargedKurus(a) / 100).toFixed(2),
          (getAptPaidKurus(a) / 100).toFixed(2),
          (getAptBalanceKurus(a) / 100).toFixed(2),
        ]);
        csvContent = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
      } else {
        const header = [
          ...t.management.reports.csvTransactionHeaders,
          t.management.reports.colCurrency,
          t.management.reports.colOriginalAmount,
          t.management.reports.colExchangeRate,
          t.management.reports.colFxRateDate,
          t.management.reports.colTryEquivalent,
          t.management.reports.colStatus,
        ].map(escapeCsv);
        const rows = apiTxs.map((tx) => [
          escapeCsv(tx.code),
          escapeCsv(formatDate(tx.date)),
          escapeCsv(
            tx.apartmentId
              ? formatApartmentCode(
                  tx.apartmentId,
                  tx.block === 'A' || tx.block === 'B' ? tx.block : null,
                  tx.unitNumber
                )
              : t.common.all
          ),
          escapeCsv(t.management.finances[tx.kind === 'payment' ? 'typePayment' : tx.kind === 'expense' ? 'typeExpense' : tx.kind === 'additional' ? 'typeAdditional' : 'typeCharge']),
          escapeCsv(getApiTxCategoryLabel(tx)),
          escapeCsv(getApiTxLabel(tx)),
          (tx.amountTryKurus / 100).toFixed(2),
          escapeCsv(tx.originalCurrency),
          (tx.originalAmountMinor / 100).toFixed(2),
          (tx.exchangeRateMicros / 1_000_000).toFixed(4),
          escapeCsv(tx.originalCurrency === 'TRY' ? '' : formatDate(tx.fxRateDate || tx.date)),
          (tx.amountTryKurus / 100).toFixed(2),
          escapeCsv(t.management.finances.statusLabels[tx.status]),
        ]);
        csvContent = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
      }
    } else if (reportType === 'apartments') {
      const header = t.management.reports.csvApartmentHeaders.map(escapeCsv);
      const rows = scopedFallbackApts.map((a) => [
        escapeCsv(formatApartmentCode(a.id, a.block)),
        a.block,
        escapeCsv(a.ownerName),
        escapeCsv(tDomain('occupancy', a.occupancy)),
        a.charged2026,
        a.paid2026,
        a.balance,
      ]);
      csvContent = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    } else {
      const header = t.management.reports.csvTransactionHeaders.map(escapeCsv);
      const rows = scopedFallbackTxs.map((tx) => {
        const loc = localizeTx(tx);
        return [
          tx.id,
          escapeCsv(formatDate(tx.date)),
          escapeCsv(localizeApartmentRef(tx.apartmentId, lang)),
          escapeCsv(tDomain('txKind', tx.kind)),
          escapeCsv(loc.category),
          escapeCsv(loc.title),
          tx.amount,
        ];
      });
      csvContent = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    }

    const fileName = `abr1-${reportType}-${blockFilter}-${periodFilter}.csv`;
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast(format(t.management.reports.toastCsv, { file: fileName }));
  };

  const rowCount = isFinanceStaff
    ? reportType === 'apartments'
      ? apiApts.length
      : apiTxs.length
    : reportType === 'apartments'
    ? scopedFallbackApts.length
    : scopedFallbackTxs.length;

  return (
    <div className="space-y-5 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="abr1-page-title font-bold text-primary break-words">{t.management.reports.title}</h1>
          <p className="text-xs text-on-surface-muted mt-0.5">
            {t.management.reports.subtitle}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleDownloadCSV}
            disabled={isFinanceStaff && (loading || !apiData)}
            className="px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 abr1-touch-chip"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            {t.management.reports.exportCsvBtn}
          </button>
          <button
            type="button"
            onClick={() => showToast(format(t.management.reports.toastPdf, { scope: scopeLabel }))}
            className="px-3.5 py-2.5 rounded-xl border border-outline bg-surface-card hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer abr1-touch-chip"
          >
            <FileText className="w-4 h-4 text-secondary" aria-hidden="true" />
            {t.management.reports.pdfBtn}
          </button>
          <button
            type="button"
            onClick={() => showToast(format(t.management.reports.toastXlsx, { scope: scopeLabel }))}
            className="px-3.5 py-2.5 rounded-xl border border-outline bg-surface-card hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer abr1-touch-chip"
          >
            <FileSpreadsheet className="w-4 h-4 text-success" aria-hidden="true" />
            {t.management.reports.xlsxBtn}
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-surface-card border border-outline rounded-2xl p-4 flex flex-wrap items-center gap-3 min-w-0">
        <select
          value={reportType}
          onChange={(e) => setReportType(e.target.value as typeof reportType)}
          aria-label={t.management.reports.title}
          className="w-full sm:w-auto max-w-full min-w-0 px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary abr1-touch-chip"
        >
          <option value="apartments">{t.management.reports.typeApartments}</option>
          <option value="transactions">{t.management.reports.typeTransactions}</option>
        </select>
        <select
          value={blockFilter}
          onChange={(e) => setBlockFilter(e.target.value as typeof blockFilter)}
          aria-label={t.common.block}
          className="w-full sm:w-auto max-w-full min-w-0 px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary abr1-touch-chip"
        >
          <option value="all">{t.management.reports.scopeAll}</option>
          <option value="A">{t.management.reports.scopeA}</option>
          <option value="B">{t.management.reports.scopeB}</option>
        </select>
        {isFinanceStaff && (
          <select
            value={periodFilter}
            onChange={(e) => setPeriodFilter(e.target.value)}
            aria-label={t.common.period}
            className="w-full sm:w-auto max-w-full min-w-0 px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary abr1-touch-chip"
          >
            <option value="all">{t.common.allPeriods}</option>
            {periodOptions.map((key) => (
              <option key={key} value={key}>
                {formatMonthYear(key)}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="bg-surface-card border border-outline rounded-2xl p-4">
          <div className="text-xs text-on-surface-muted">{t.management.reports.chargedPeriod}</div>
          <div className="abr1-kpi-value font-bold text-primary mt-1 tabular-nums">
            <bdi dir="ltr">{formatMoney(totalCharged)}</bdi>
          </div>
        </div>
        <div className="bg-surface-card border border-outline rounded-2xl p-4">
          <div className="text-xs text-on-surface-muted">{t.management.reports.paidResidents}</div>
          <div className="abr1-kpi-value font-bold text-success mt-1 tabular-nums">
            <bdi dir="ltr">{formatMoney(totalPaid)}</bdi>
          </div>
        </div>
        <div className="bg-surface-card border border-outline rounded-2xl p-4">
          <div className="text-xs text-on-surface-muted">{t.management.reports.debtLabel}</div>
          <div className="abr1-kpi-value font-bold text-danger mt-1 tabular-nums">
            <bdi dir="ltr">{formatMoney(totalDebt)}</bdi>
          </div>
        </div>
      </div>

      {/* Printable Preview Table */}
      <div className="bg-surface-card border border-outline rounded-2xl overflow-hidden min-w-0">
        <div className="px-4 sm:px-5 py-3.5 border-b border-outline flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-primary">
            {format(t.management.reports.previewTitle, {
              rowsText: plural(rowCount, t.plurals.rows),
            })}
          </span>
          <span className="text-[11px] text-on-surface-muted">
            <bdi dir="ltr">{t.common.complexShort}</bdi> · {t.common.location}
          </span>
        </div>

        {isFinanceStaff && loading ? (
          <div className="p-8 flex items-center justify-center gap-2 text-xs text-on-surface-muted">
            <Loader2 className="w-4 h-4 animate-spin text-secondary shrink-0" />
            <span>{t.management.reports.loading}</span>
          </div>
        ) : isFinanceStaff && loadError ? (
          <div
            className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-danger-surface/60 text-danger text-xs"
            role="alert"
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words">{loadError}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadReport()}
              className="self-start sm:self-center px-3.5 py-2 rounded-xl bg-surface-card border border-danger/30 font-semibold text-danger cursor-pointer abr1-touch-chip shrink-0"
            >
              {t.management.finances.retryBtn}
            </button>
          </div>
        ) : isFinanceStaff ? (
          reportType === 'apartments' ? (
            <AdaptiveDataView
              items={apiApts}
              getRowKey={(a) => a.apartmentId}
              tableScrollClassName="max-h-[420px]"
              ariaLabel={t.management.reports.typeApartments}
              columns={[
                {
                  key: 'apt',
                  header: t.management.reports.colApt,
                  cellClassName: 'font-bold text-primary tabular-nums',
                  render: (a) => <bdi dir="ltr">{formatApartmentCode(a.apartmentId, a.block, a.unitNumber)}</bdi>,
                },
                {
                  key: 'owner',
                  header: t.management.reports.colOwner,
                  cellClassName: 'text-on-surface',
                  render: (a) => a.ownerName || t.management.apartments.noLinkedOwner,
                },
                {
                  key: 'charged',
                  header: t.management.reports.colCharged,
                  align: 'end',
                  cellClassName: 'tabular-nums',
                  render: (a) => <bdi dir="ltr">{formatMinorMoney(getAptChargedKurus(a), 'TRY')}</bdi>,
                },
                {
                  key: 'paid',
                  header: t.management.reports.colPaid,
                  align: 'end',
                  cellClassName: 'tabular-nums text-success',
                  render: (a) => <bdi dir="ltr">{formatMinorMoney(getAptPaidKurus(a), 'TRY')}</bdi>,
                },
                {
                  key: 'balance',
                  header: t.management.reports.colBalance,
                  align: 'end',
                  render: (a) => {
                    const bal = getAptBalanceKurus(a);
                    return (
                      <span className={`font-bold tabular-nums ${bal > 0 ? 'text-danger' : 'text-primary'}`}>
                        <bdi dir="ltr">{formatMinorMoney(bal, 'TRY')}</bdi>
                      </span>
                    );
                  },
                },
              ]}
              renderMobileCard={(a) => {
                const chargedVal = getAptChargedKurus(a);
                const paidVal = getAptPaidKurus(a);
                const balVal = getAptBalanceKurus(a);
                return (
                  <div className="space-y-2 text-xs min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-bold text-primary tabular-nums">
                          <bdi dir="ltr">{formatApartmentCode(a.apartmentId, a.block, a.unitNumber)}</bdi>
                        </span>
                        <span className="text-on-surface-muted"> · </span>
                        <span className="font-semibold text-primary break-words">
                          {a.ownerName || t.management.apartments.noLinkedOwner}
                        </span>
                      </div>
                      <span
                        className={`font-bold tabular-nums shrink-0 ${
                          balVal > 0 ? 'text-danger' : 'text-primary'
                        }`}
                      >
                        <bdi dir="ltr">{formatMinorMoney(balVal, 'TRY')}</bdi>
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px] text-on-surface-muted tabular-nums">
                      <div>
                        {t.management.reports.colCharged}:{' '}
                        <span className="font-semibold text-primary">
                          <bdi dir="ltr">{formatMinorMoney(chargedVal, 'TRY')}</bdi>
                        </span>
                      </div>
                      <div className="text-end">
                        {t.management.reports.colPaid}:{' '}
                        <span className="font-semibold text-success">
                          <bdi dir="ltr">{formatMinorMoney(paidVal, 'TRY')}</bdi>
                        </span>
                      </div>
                    </div>
                  </div>
                );
              }}
            />
          ) : (
            <AdaptiveDataView
              items={apiTxs}
              getRowKey={(tx) => tx.id}
              tableScrollClassName="max-h-[420px]"
              ariaLabel={t.management.reports.typeTransactions}
              columns={[
                {
                  key: 'date',
                  header: t.management.reports.colDate,
                  cellClassName: 'tabular-nums text-on-surface-muted',
                  render: (tx) => formatDate(tx.date),
                },
                {
                  key: 'object',
                  header: t.management.reports.colObject,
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
                  key: 'operation',
                  header: t.management.reports.colOperation,
                  cellClassName: 'text-on-surface',
                  render: (tx) => (
                    <div className="min-w-0">
                      <div className="font-medium text-primary break-words">{getApiTxLabel(tx)}</div>
                      <div className="text-[11px] font-mono text-on-surface-muted">
                        <bdi dir="ltr">{tx.code}</bdi>
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'currency',
                  header: t.management.reports.colCurrency,
                  cellClassName: 'font-mono text-xs text-on-surface-muted',
                  render: (tx) => tx.originalCurrency,
                },
                {
                  key: 'original',
                  header: t.management.reports.colOriginalAmount,
                  align: 'end',
                  cellClassName: 'tabular-nums text-xs text-on-surface',
                  render: (tx) => (
                    <bdi dir="ltr">{formatMinorMoney(tx.originalAmountMinor, tx.originalCurrency)}</bdi>
                  ),
                },
                {
                  key: 'rate',
                  header: t.management.reports.colExchangeRate,
                  align: 'end',
                  cellClassName: 'tabular-nums text-xs text-on-surface-muted',
                  render: (tx) => <bdi dir="ltr">{formatRate(tx.exchangeRateMicros)}</bdi>,
                },
                {
                  key: 'fxRateDate',
                  header: t.management.reports.colFxRateDate,
                  cellClassName: 'tabular-nums text-xs text-on-surface-muted',
                  render: (tx) =>
                    tx.originalCurrency === 'TRY' ? '—' : formatDate(tx.fxRateDate || tx.date),
                },
                {
                  key: 'tryAmount',
                  header: t.management.reports.colTryEquivalent,
                  align: 'end',
                  cellClassName: 'font-bold tabular-nums',
                  render: (tx) => <bdi dir="ltr">{formatMinorMoney(tx.amountTryKurus, 'TRY')}</bdi>,
                },
                {
                  key: 'status',
                  header: t.management.reports.colStatus,
                  cellClassName: 'text-xs font-semibold text-on-surface-muted',
                  render: (tx) => t.management.finances.statusLabels[tx.status],
                },
              ]}
              renderMobileCard={(tx) => (
                <div className="flex items-start justify-between gap-3 text-xs min-w-0">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-[11px] text-on-surface-muted tabular-nums">
                      <span className="font-bold text-primary">
                        <bdi dir="ltr">
                          {tx.apartmentId
                            ? formatApartmentCode(
                                tx.apartmentId,
                                tx.block === 'A' || tx.block === 'B' ? tx.block : null,
                                tx.unitNumber
                              )
                            : t.common.all}
                        </bdi>
                      </span>{' '}
                      · {formatDate(tx.date)} · {t.management.finances.statusLabels[tx.status]}
                    </div>
                    <div className="font-semibold text-primary break-words">{getApiTxLabel(tx)}</div>
                    {tx.originalCurrency !== 'TRY' && (
                      <div className="text-[11px] text-on-surface-muted tabular-nums">
                        <bdi dir="ltr">
                          {format(t.payments.originalAndTry, {
                            original: formatMinorMoney(tx.originalAmountMinor, tx.originalCurrency),
                            rate: formatRate(tx.exchangeRateMicros),
                            tryAmount: formatMinorMoney(tx.amountTryKurus, 'TRY'),
                          })}
                        </bdi>
                        {' · '}
                        {t.management.reports.colFxRateDate}: {formatDate(tx.fxRateDate || tx.date)}
                      </div>
                    )}
                  </div>
                  <div className="text-sm font-bold text-primary tabular-nums shrink-0">
                    <bdi dir="ltr">{formatMinorMoney(tx.amountTryKurus, 'TRY')}</bdi>
                  </div>
                </div>
              )}
            />
          )
        ) : reportType === 'apartments' ? (
          <AdaptiveDataView
            items={scopedFallbackApts}
            getRowKey={(a) => a.id}
            tableScrollClassName="max-h-[420px]"
            ariaLabel={t.management.reports.typeApartments}
            columns={[
              {
                key: 'apt',
                header: t.management.reports.colApt,
                cellClassName: 'font-bold text-primary tabular-nums',
                render: (a) => <bdi dir="ltr">{formatApartmentCode(a.id, a.block)}</bdi>,
              },
              {
                key: 'owner',
                header: t.management.reports.colOwner,
                cellClassName: 'text-on-surface',
                render: (a) => a.ownerName,
              },
              {
                key: 'charged',
                header: t.management.reports.colCharged,
                align: 'end',
                cellClassName: 'tabular-nums',
                render: (a) => <bdi dir="ltr">{formatMoney(a.charged2026)}</bdi>,
              },
              {
                key: 'paid',
                header: t.management.reports.colPaid,
                align: 'end',
                cellClassName: 'tabular-nums text-success',
                render: (a) => <bdi dir="ltr">{formatMoney(a.paid2026)}</bdi>,
              },
              {
                key: 'balance',
                header: t.management.reports.colBalance,
                align: 'end',
                render: (a) => (
                  <span className={`font-bold tabular-nums ${a.balance > 0 ? 'text-danger' : 'text-primary'}`}>
                    <bdi dir="ltr">{formatMoney(a.balance)}</bdi>
                  </span>
                ),
              },
            ]}
            renderMobileCard={(a) => (
              <div className="space-y-2 text-xs min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-bold text-primary tabular-nums">
                      <bdi dir="ltr">{formatApartmentCode(a.id, a.block)}</bdi>
                    </span>
                    <span className="text-on-surface-muted"> · </span>
                    <span className="font-semibold text-primary break-words">{a.ownerName}</span>
                  </div>
                  <span
                    className={`font-bold tabular-nums shrink-0 ${
                      a.balance > 0 ? 'text-danger' : 'text-primary'
                    }`}
                  >
                    <bdi dir="ltr">{formatMoney(a.balance)}</bdi>
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px] text-on-surface-muted tabular-nums">
                  <div>
                    {t.management.reports.colCharged}:{' '}
                    <span className="font-semibold text-primary">
                      <bdi dir="ltr">{formatMoney(a.charged2026)}</bdi>
                    </span>
                  </div>
                  <div className="text-end">
                    {t.management.reports.colPaid}:{' '}
                    <span className="font-semibold text-success">
                      <bdi dir="ltr">{formatMoney(a.paid2026)}</bdi>
                    </span>
                  </div>
                </div>
              </div>
            )}
          />
        ) : (
          <AdaptiveDataView
            items={scopedFallbackTxs}
            getRowKey={(tx) => tx.id}
            tableScrollClassName="max-h-[420px]"
            ariaLabel={t.management.reports.typeTransactions}
            columns={[
              {
                key: 'date',
                header: t.management.reports.colDate,
                cellClassName: 'tabular-nums text-on-surface-muted',
                render: (tx) => formatDate(tx.date),
              },
              {
                key: 'object',
                header: t.management.reports.colObject,
                cellClassName: 'font-bold text-primary tabular-nums',
                render: (tx) => localizeApartmentRef(tx.apartmentId, lang),
              },
              {
                key: 'operation',
                header: t.management.reports.colOperation,
                cellClassName: 'text-on-surface',
                render: (tx) => localizeTx(tx).title,
              },
              {
                key: 'amount',
                header: t.management.reports.colAmount,
                align: 'end',
                cellClassName: 'font-bold tabular-nums',
                render: (tx) => <bdi dir="ltr">{formatMoney(tx.amount)}</bdi>,
              },
            ]}
            renderMobileCard={(tx) => {
              const loc = localizeTx(tx);
              return (
                <div className="flex items-start justify-between gap-3 text-xs min-w-0">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-[11px] text-on-surface-muted tabular-nums">
                      <span className="font-bold text-primary">
                        {localizeApartmentRef(tx.apartmentId, lang)}
                      </span>{' '}
                      · {formatDate(tx.date)}
                    </div>
                    <div className="font-semibold text-primary break-words">{loc.title}</div>
                  </div>
                  <div className="text-sm font-bold text-primary tabular-nums shrink-0">
                    <bdi dir="ltr">{formatMoney(tx.amount)}</bdi>
                  </div>
                </div>
              );
            }}
          />
        )}
      </div>
    </div>
  );
}
