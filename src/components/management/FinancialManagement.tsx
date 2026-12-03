import React, { useMemo, useState } from 'react';
import { BellRing, Plus, Search, Zap } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import { ManagementRoute } from '../../types/abr1';
import { Modal } from '../common/Modal';
import { getAvailablePeriodKeys, getCurrentPeriodKey, shiftPeriodKey } from '../../utils/formatters';

const PAYMENT_METHODS = ['Банковский перевод', 'Наличные'] as const;

export function FinancialManagement() {
  const {
    managementRoute,
    setManagementRoute,
    apartments,
    transactions,
    recordPayment,
    createMonthlyCharge,
    sendDebtReminder,
    setSelectedAdminApartmentId,
  } = useAbr1();

  const {
    t,
    format,
    formatMoney,
    formatDate,
    formatMonthYear,
    formatNumber,
    plural,
    tDomain,
    localizeTx,
  } = useTranslation();

  const [payOpen, setPayOpen] = useState(false);
  const [payApt, setPayApt] = useState('B-12');
  const [payAmount, setPayAmount] = useState('2400');
  const [payMethod, setPayMethod] = useState('Банковский перевод');
  const [payPeriodKey, setPayPeriodKey] = useState<string>(() => getCurrentPeriodKey());

  const [chargePeriodKey, setChargePeriodKey] = useState<string>(() =>
    shiftPeriodKey(getCurrentPeriodKey(), 1)
  );
  const [chargeAmount, setChargeAmount] = useState('2400');
  const [chargeScope, setChargeScope] = useState<'all' | 'A' | 'B'>('all');
  const [chargeSpecial, setChargeSpecial] = useState(false);
  const [chargeTitle, setChargeTitle] = useState('');

  const [ledgerKind, setLedgerKind] = useState<'all' | 'payment' | 'charge' | 'additional' | 'expense'>('all');
  const [ledgerSearch, setLedgerSearch] = useState('');

  const activeTab: ManagementRoute =
    managementRoute === 'finances-payments' ||
    managementRoute === 'finances-charges' ||
    managementRoute === 'finances-debts' ||
    managementRoute === 'finances-expenses'
      ? managementRoute
      : 'finances';

  const totalDebt = apartments.reduce((s, a) => s + (a.balance > 0 ? a.balance : 0), 0);
  const totalCollected2026 = apartments.reduce((s, a) => s + a.paid2026, 0);
  const totalExpenses = transactions
    .filter((item) => item.kind === 'expense')
    .reduce((s, item) => s + item.amount, 0);

  const filteredLedger = useMemo(() => {
    return transactions
      .filter((item) => (ledgerKind === 'all' ? true : item.kind === ledgerKind))
      .filter((item) => {
        if (!ledgerSearch.trim()) return true;
        const q = ledgerSearch.toLowerCase();
        const loc = localizeTx(item);
        return (
          item.apartmentId.toLowerCase().includes(q) ||
          loc.title.toLowerCase().includes(q) ||
          item.title.toLowerCase().includes(q) ||
          item.id.toLowerCase().includes(q)
        );
      });
  }, [transactions, ledgerKind, ledgerSearch, localizeTx]);

  const billingPeriodKeys = useMemo(
    () => getAvailablePeriodKeys(transactions.map((item) => item.periodKey)),
    [transactions]
  );

  const paymentRegister = transactions.filter((item) => item.kind === 'payment');
  const expenseRegister = transactions.filter((item) => item.kind === 'expense');
  const debtorApts = apartments.filter((a) => a.balance > 0);

  const handleRecordPayment = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(payAmount);
    if (!amt || amt <= 0) return;
    recordPayment({
      apartmentId: payApt,
      amount: amt,
      method: payMethod,
      periodKey: payPeriodKey,
      periodLabel: formatMonthYear(payPeriodKey),
    });
    setPayOpen(false);
  };

  const handleBulkCharge = (e: React.FormEvent) => {
    e.preventDefault();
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
  };

  const yearFormatted = formatNumber(2026, { useGrouping: false });

  return (
    <div className="space-y-5 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-primary break-words">{t.management.finances.title}</h1>
          <p className="text-xs text-on-surface-muted mt-0.5">{t.management.finances.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => setPayOpen(true)}
          className="self-start px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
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
                count: formatNumber(debtorApts.length),
              }),
            },
            { id: 'finances-expenses', label: t.management.finances.tabs.expenses },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setManagementRoute(item.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
              activeTab === item.id
                ? 'bg-primary text-on-primary'
                : 'bg-surface-card border border-outline text-on-surface-muted hover:text-primary'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {activeTab === 'finances' && (
        <div className="space-y-5 min-w-0">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 min-w-0">
            <div className="bg-surface-card border border-outline rounded-2xl p-4 min-w-0">
              <div className="text-xs text-on-surface-muted">
                {format(t.management.finances.collectedYear, { year: yearFormatted })}
              </div>
              <div className="text-xl font-bold text-success mt-1 tabular-nums">
                <bdi dir="ltr">{formatMoney(totalCollected2026)}</bdi>
              </div>
            </div>
            <div className="bg-surface-card border border-outline rounded-2xl p-4 min-w-0">
              <div className="text-xs text-on-surface-muted">{t.management.finances.recordedExpenses}</div>
              <div className="text-xl font-bold text-primary mt-1 tabular-nums">
                <bdi dir="ltr">{formatMoney(totalExpenses)}</bdi>
              </div>
            </div>
            <div className="bg-surface-card border border-outline rounded-2xl p-4 min-w-0">
              <div className="text-xs text-on-surface-muted">{t.management.finances.accountsReceivable}</div>
              <div className="text-xl font-bold text-danger mt-1 tabular-nums">
                <bdi dir="ltr">{formatMoney(totalDebt)}</bdi>
              </div>
            </div>
          </div>

          <div className="bg-surface-card border border-outline rounded-2xl p-4 space-y-4 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
              <h2 className="text-base font-bold text-primary">{t.management.finances.ledgerTitle}</h2>
              <div className="flex flex-wrap gap-2 w-full sm:w-auto min-w-0">
                <div className="relative w-full sm:w-auto min-w-0">
                  <Search className="w-3.5 h-3.5 text-on-surface-muted absolute start-3 top-2.5" />
                  <input
                    type="text"
                    value={ledgerSearch}
                    onChange={(e) => setLedgerSearch(e.target.value)}
                    placeholder={t.management.finances.searchPlaceholder}
                    className="w-full sm:w-auto min-w-0 ps-8 pe-3 py-1.5 rounded-lg border border-outline bg-surface text-xs text-primary"
                  />
                </div>
                <select
                  value={ledgerKind}
                  onChange={(e) => setLedgerKind(e.target.value as typeof ledgerKind)}
                  className="w-full sm:w-auto max-w-full min-w-0 px-3 py-1.5 rounded-lg border border-outline bg-surface text-xs font-semibold text-primary"
                >
                  <option value="all">{t.management.finances.allTypes}</option>
                  <option value="payment">{t.management.finances.typePayment}</option>
                  <option value="charge">{t.management.finances.typeCharge}</option>
                  <option value="additional">{t.management.finances.typeAdditional}</option>
                  <option value="expense">{t.management.finances.typeExpense}</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto max-w-full">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-on-surface-muted border-b border-outline">
                    <th className="py-2.5 text-start font-semibold">{t.management.finances.colId}</th>
                    <th className="py-2.5 text-start font-semibold">{t.management.finances.colDate}</th>
                    <th className="py-2.5 text-start font-semibold">{t.management.finances.colObject}</th>
                    <th className="py-2.5 text-start font-semibold">{t.management.finances.colOperation}</th>
                    <th className="py-2.5 text-end font-semibold">{t.management.finances.colAmount}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline">
                  {filteredLedger.map((tx) => {
                    const txLoc = localizeTx(tx);
                    return (
                      <tr key={tx.id} className="hover:bg-surface/60">
                        <td className="py-2.5 font-mono text-on-surface-muted">
                          <bdi dir="ltr">{tx.id}</bdi>
                        </td>
                        <td className="py-2.5 tabular-nums text-on-surface-muted">{formatDate(tx.date)}</td>
                        <td className="py-2.5 font-bold text-primary tabular-nums">
                          {tx.apartmentId === 'Общий' ? (
                            t.common.all
                          ) : (
                            <bdi dir="ltr">{tx.apartmentId}</bdi>
                          )}
                        </td>
                        <td className="py-2.5 text-on-surface">{txLoc.title}</td>
                        <td
                          className={`py-2.5 text-end font-bold tabular-nums ${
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
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'finances-payments' && (
        <div className="bg-surface-card border border-outline rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-surface text-on-surface-muted border-b border-outline">
                  <th className="py-3 px-4 text-start font-semibold">{t.management.finances.colReceipt}</th>
                  <th className="py-3 px-4 text-start font-semibold">{t.management.finances.colApartment}</th>
                  <th className="py-3 px-4 text-start font-semibold">{t.management.finances.colDate}</th>
                  <th className="py-3 px-4 text-start font-semibold">{t.management.finances.colPeriod}</th>
                  <th className="py-3 px-4 text-start font-semibold">{t.management.finances.colMethod}</th>
                  <th className="py-3 px-4 text-end font-semibold">{t.management.finances.colAmount}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline">
                {paymentRegister.map((tx) => {
                  const txLoc = localizeTx(tx);
                  return (
                    <tr
                      key={tx.id}
                      onClick={() => {
                        setSelectedAdminApartmentId(tx.apartmentId);
                        setManagementRoute('apartment-details');
                      }}
                      className="hover:bg-surface/60 cursor-pointer"
                    >
                      <td className="py-3 px-4 font-mono text-primary">
                        <bdi dir="ltr">{tx.id}</bdi>
                      </td>
                      <td className="py-3 px-4 font-bold text-primary tabular-nums">
                        <bdi dir="ltr">{tx.apartmentId}</bdi>
                      </td>
                      <td className="py-3 px-4 tabular-nums text-on-surface-muted">{formatDate(tx.date)}</td>
                      <td className="py-3 px-4 text-on-surface">{txLoc.periodLabel}</td>
                      <td className="py-3 px-4 text-on-surface-muted">{txLoc.method}</td>
                      <td className="py-3 px-4 text-end font-bold text-success tabular-nums">
                        <bdi dir="ltr">{formatMoney(tx.amount, { signed: true })}</bdi>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'finances-charges' && (
        <form onSubmit={handleBulkCharge} className="max-w-xl bg-surface-card border border-outline rounded-2xl p-4 sm:p-6 space-y-4 min-w-0">
          <div className="flex items-center gap-2 text-primary font-bold text-base">
            <Zap className="w-4 h-4 text-accent shrink-0" />
            <span>{t.management.finances.bulkTitle}</span>
          </div>
          <p className="text-xs text-on-surface-muted">{t.management.finances.bulkDesc}</p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.finances.billingPeriodLabel}
              </label>
              <select
                value={chargePeriodKey}
                onChange={(e) => setChargePeriodKey(e.target.value)}
                className="w-full min-w-0 max-w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              >
                {billingPeriodKeys.map((key) => (
                  <option key={key} value={key}>
                    {formatMonthYear(key)}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.finances.amountPerAptLabel}
              </label>
              <input
                type="number"
                dir="ltr"
                value={chargeAmount}
                onChange={(e) => setChargeAmount(e.target.value)}
                className="w-full min-w-0 px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm font-bold text-primary tabular-nums text-start"
              />
            </div>
          </div>

          <div className="min-w-0">
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.finances.scopeLabel}
            </label>
            <select
              value={chargeScope}
              onChange={(e) => setChargeScope(e.target.value as typeof chargeScope)}
              className="w-full min-w-0 max-w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
            >
              <option value="all">
                {format(t.management.finances.scopeAll, {
                  apartments: plural(40, t.plurals.apartmentsShort),
                })}
              </option>
              <option value="A">
                {format(t.management.finances.scopeA, {
                  apartments: plural(20, t.plurals.apartmentsShort),
                })}
              </option>
              <option value="B">
                {format(t.management.finances.scopeB, {
                  apartments: plural(20, t.plurals.apartmentsShort),
                })}
              </option>
            </select>
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-primary cursor-pointer">
            <input
              type="checkbox"
              checked={chargeSpecial}
              onChange={(e) => setChargeSpecial(e.target.checked)}
              className="rounded border-outline text-accent"
            />
            {t.management.finances.specialChargeLabel}
          </label>

          {chargeSpecial && (
            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.finances.specialTitleLabel}
              </label>
              <input
                type="text"
                value={chargeTitle}
                onChange={(e) => setChargeTitle(e.target.value)}
                placeholder={t.management.finances.specialTitlePlaceholder}
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              />
            </div>
          )}

          <button
            type="submit"
            className="w-full py-3 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold cursor-pointer"
          >
            {t.management.finances.generateChargesBtn}
          </button>
        </form>
      )}

      {activeTab === 'finances-debts' && (
        <div className="bg-surface-card border border-outline rounded-2xl overflow-hidden min-w-0">
          {debtorApts.length === 0 ? (
            <div className="p-8 text-center text-sm text-success font-semibold">
              {t.management.finances.noDebts}
            </div>
          ) : (
            <div className="divide-y divide-outline">
              {debtorApts.map((apt) => (
                <div key={apt.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAdminApartmentId(apt.id);
                        setManagementRoute('apartment-details');
                      }}
                      className="text-sm font-bold text-primary hover:underline tabular-nums cursor-pointer text-start break-words max-w-full"
                    >
                      {t.common.aptShort} <bdi dir="ltr">{apt.id}</bdi> · {apt.ownerName}
                    </button>
                    <div className="text-xs text-on-surface-muted mt-0.5 tabular-nums">
                      {format(t.management.finances.debtRowMeta, {
                        date: formatDate(apt.paidThrough),
                        monthsText: plural(apt.overdueMonths, t.plurals.monthsShort),
                      })}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-base font-bold text-danger tabular-nums">
                      <bdi dir="ltr">{formatMoney(apt.balance)}</bdi>
                    </span>
                    <button
                      type="button"
                      onClick={() => sendDebtReminder(apt.id)}
                      className="px-3 py-1.5 rounded-lg border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer"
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
        <div className="bg-surface-card border border-outline rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-surface text-on-surface-muted border-b border-outline">
                  <th className="py-3 px-4 text-start font-semibold">{t.management.finances.colDate}</th>
                  <th className="py-3 px-4 text-start font-semibold">{t.management.finances.colCategory}</th>
                  <th className="py-3 px-4 text-start font-semibold">{t.management.finances.colExpenseItem}</th>
                  <th className="py-3 px-4 text-start font-semibold">{t.management.finances.colMethod}</th>
                  <th className="py-3 px-4 text-end font-semibold">{t.management.finances.colAmount}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline">
                {expenseRegister.map((ex) => {
                  const exLoc = localizeTx(ex);
                  return (
                    <tr key={ex.id}>
                      <td className="py-3 px-4 tabular-nums text-on-surface-muted">{formatDate(ex.date)}</td>
                      <td className="py-3 px-4 font-semibold text-secondary">{exLoc.category}</td>
                      <td className="py-3 px-4 font-semibold text-primary">{exLoc.title}</td>
                      <td className="py-3 px-4 text-on-surface-muted">{exLoc.method}</td>
                      <td className="py-3 px-4 text-end font-bold text-danger tabular-nums">
                        <bdi dir="ltr">{formatMoney(-ex.amount, { signed: true })}</bdi>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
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
          <div className="min-w-0">
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.finances.colApartment}
            </label>
            <select
              value={payApt}
              onChange={(e) => setPayApt(e.target.value)}
              className="w-full min-w-0 max-w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
            >
              {apartments.map((a) => (
                <option key={a.id} value={a.id}>
                  {format(t.management.finances.payAptOption, {
                    id: a.id,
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
                {t.management.aptDetails.amountTryLabel}
              </label>
              <input
                type="number"
                dir="ltr"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="w-full min-w-0 px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm font-bold text-primary tabular-nums text-start"
              />
            </div>
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.finances.colMethod}
              </label>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value)}
                className="w-full min-w-0 max-w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {tDomain('paymentMethod', m)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="min-w-0">
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.finances.payPurposeLabel}
            </label>
            <select
              value={payPeriodKey}
              onChange={(e) => setPayPeriodKey(e.target.value)}
              className="w-full min-w-0 max-w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
            >
              {billingPeriodKeys.map((key) => (
                <option key={key} value={key}>
                  {formatMonthYear(key)}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            className="w-full py-2.5 rounded-xl bg-primary text-on-primary text-xs font-semibold cursor-pointer"
          >
            {t.management.finances.submitPaymentBtn}
          </button>
        </form>
      </Modal>
    </div>
  );
}
