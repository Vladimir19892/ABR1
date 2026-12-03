import { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { localizeApartmentRef } from '../../i18n/translations';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';

export function ManagementReports() {
  const { apartments, transactions, showToast } = useAbr1();
  const { t, lang, format, plural, formatMoney, formatDate, tDomain, localizeTx } = useTranslation();

  const [blockFilter, setBlockFilter] = useState<'all' | 'A' | 'B'>('all');
  const [reportType, setReportType] = useState<'apartments' | 'transactions'>('apartments');

  const scopedApartments = useMemo(
    () => apartments.filter((a) => (blockFilter === 'all' ? true : a.block === blockFilter)),
    [apartments, blockFilter]
  );

  const scopedTxs = useMemo(
    () =>
      transactions.filter((tx) =>
        blockFilter === 'all' ? true : tx.block === blockFilter || tx.block === 'Комплекс'
      ),
    [transactions, blockFilter]
  );

  const totalCharged = scopedApartments.reduce((s, a) => s + a.charged2026, 0);
  const totalPaid = scopedApartments.reduce((s, a) => s + a.paid2026, 0);
  const totalDebt = scopedApartments.reduce((s, a) => s + (a.balance > 0 ? a.balance : 0), 0);

  const scopeLabel =
    blockFilter === 'all'
      ? t.common.complexShort
      : blockFilter === 'A'
      ? t.common.blockA
      : t.common.blockB;

  const handleDownloadCSV = () => {
    const escapeCsv = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
    let csvContent = '';
    if (reportType === 'apartments') {
      const header = t.management.reports.csvApartmentHeaders.map(escapeCsv);
      const rows = scopedApartments.map((a) => [
        a.id,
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
      const rows = scopedTxs.map((tx) => {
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

    const fileName = `abr1-${reportType}-${blockFilter}.csv`;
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

  const rowCount = reportType === 'apartments' ? scopedApartments.length : scopedTxs.length;

  return (
    <div className="space-y-5 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-primary break-words">{t.management.reports.title}</h1>
          <p className="text-xs text-on-surface-muted mt-0.5">
            {t.management.reports.subtitle}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleDownloadCSV}
            className="px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            {t.management.reports.exportCsvBtn}
          </button>
          <button
            type="button"
            onClick={() => showToast(format(t.management.reports.toastPdf, { scope: scopeLabel }))}
            className="px-3.5 py-2.5 rounded-xl border border-outline bg-surface-card hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer"
          >
            <FileText className="w-4 h-4 text-secondary" aria-hidden="true" />
            {t.management.reports.pdfBtn}
          </button>
          <button
            type="button"
            onClick={() => showToast(format(t.management.reports.toastXlsx, { scope: scopeLabel }))}
            className="px-3.5 py-2.5 rounded-xl border border-outline bg-surface-card hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer"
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
          className="w-full sm:w-auto max-w-full min-w-0 px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary"
        >
          <option value="apartments">{t.management.reports.typeApartments}</option>
          <option value="transactions">{t.management.reports.typeTransactions}</option>
        </select>
        <select
          value={blockFilter}
          onChange={(e) => setBlockFilter(e.target.value as typeof blockFilter)}
          aria-label={t.common.block}
          className="w-full sm:w-auto max-w-full min-w-0 px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary"
        >
          <option value="all">{t.management.reports.scopeAll}</option>
          <option value="A">{t.management.reports.scopeA}</option>
          <option value="B">{t.management.reports.scopeB}</option>
        </select>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="bg-surface-card border border-outline rounded-2xl p-4">
          <div className="text-xs text-on-surface-muted">{t.management.reports.chargedPeriod}</div>
          <div className="text-xl font-bold text-primary mt-1 tabular-nums">
            <bdi dir="ltr">{formatMoney(totalCharged)}</bdi>
          </div>
        </div>
        <div className="bg-surface-card border border-outline rounded-2xl p-4">
          <div className="text-xs text-on-surface-muted">{t.management.reports.paidResidents}</div>
          <div className="text-xl font-bold text-success mt-1 tabular-nums">
            <bdi dir="ltr">{formatMoney(totalPaid)}</bdi>
          </div>
        </div>
        <div className="bg-surface-card border border-outline rounded-2xl p-4">
          <div className="text-xs text-on-surface-muted">{t.management.reports.debtLabel}</div>
          <div className="text-xl font-bold text-danger mt-1 tabular-nums">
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
        <div className="overflow-x-auto max-w-full max-h-[420px]">
          {reportType === 'apartments' ? (
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-surface text-on-surface-muted border-b border-outline">
                  <th className="py-2.5 px-4 text-start font-semibold">{t.management.reports.colApt}</th>
                  <th className="py-2.5 px-4 text-start font-semibold">{t.management.reports.colOwner}</th>
                  <th className="py-2.5 px-4 text-end font-semibold">{t.management.reports.colCharged}</th>
                  <th className="py-2.5 px-4 text-end font-semibold">{t.management.reports.colPaid}</th>
                  <th className="py-2.5 px-4 text-end font-semibold">{t.management.reports.colBalance}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline">
                {scopedApartments.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2.5 px-4 font-bold text-primary tabular-nums">
                      <bdi dir="ltr">{a.id}</bdi>
                    </td>
                    <td className="py-2.5 px-4 text-on-surface">{a.ownerName}</td>
                    <td className="py-2.5 px-4 text-end tabular-nums">
                      <bdi dir="ltr">{formatMoney(a.charged2026)}</bdi>
                    </td>
                    <td className="py-2.5 px-4 text-end tabular-nums text-success">
                      <bdi dir="ltr">{formatMoney(a.paid2026)}</bdi>
                    </td>
                    <td className={`py-2.5 px-4 text-end font-bold tabular-nums ${a.balance > 0 ? 'text-danger' : 'text-primary'}`}>
                      <bdi dir="ltr">{formatMoney(a.balance)}</bdi>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-surface text-on-surface-muted border-b border-outline">
                  <th className="py-2.5 px-4 text-start font-semibold">{t.management.reports.colDate}</th>
                  <th className="py-2.5 px-4 text-start font-semibold">{t.management.reports.colObject}</th>
                  <th className="py-2.5 px-4 text-start font-semibold">{t.management.reports.colOperation}</th>
                  <th className="py-2.5 px-4 text-end font-semibold">{t.management.reports.colAmount}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline">
                {scopedTxs.map((tx) => {
                  const loc = localizeTx(tx);
                  return (
                    <tr key={tx.id}>
                      <td className="py-2.5 px-4 tabular-nums text-on-surface-muted">{formatDate(tx.date)}</td>
                      <td className="py-2.5 px-4 font-bold text-primary tabular-nums">
                        {localizeApartmentRef(tx.apartmentId, lang)}
                      </td>
                      <td className="py-2.5 px-4 text-on-surface">{loc.title}</td>
                      <td className="py-2.5 px-4 text-end font-bold tabular-nums">
                        <bdi dir="ltr">{formatMoney(tx.amount)}</bdi>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
