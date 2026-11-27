import { useMemo, useState } from 'react';
import { ArrowLeft, ChevronDown, ChevronUp, CheckCircle2 } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';

export function MonthlyCharges() {
  const { transactions, activeApartmentId, setResidentRoute, setSelectedTransactionId } = useAbr1();
  const { t, format, formatMoney, formatDate, formatMonthYear, localizeTx } = useTranslation();

  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    '2026-11': true,
    '2026-10': true,
    '2026-09': false,
  });

  const months = useMemo(() => {
    const aptTxs = transactions.filter((item) => item.apartmentId === activeApartmentId);
    const map = new Map<string, { periodKey: string; periodLabel: string; items: typeof aptTxs }>();
    aptTxs.forEach((tx) => {
      const curr = map.get(tx.periodKey) ?? { periodKey: tx.periodKey, periodLabel: tx.periodLabel, items: [] };
      curr.items.push(tx);
      map.set(tx.periodKey, curr);
    });
    return Array.from(map.values()).sort((a, b) => b.periodKey.localeCompare(a.periodKey));
  }, [transactions, activeApartmentId]);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <button
            type="button"
            onClick={() => setResidentRoute('payments')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-secondary hover:text-primary mb-2 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
            {t.monthlyCharges.backToPayments}
          </button>
          <h1 className="text-xl font-bold text-primary">
            {format(t.monthlyCharges.title, { apt: activeApartmentId })}
          </h1>
        </div>
      </div>

      <div className="space-y-3">
        {months.map((m) => {
          const charged = m.items
            .filter((i) => i.kind === 'charge' || i.kind === 'additional')
            .reduce((sum, i) => sum + i.amount, 0);
          const paid = m.items
            .filter((i) => i.kind === 'payment')
            .reduce((sum, i) => sum + i.amount, 0);
          const balance = charged - paid;
          const isOpen = !!expanded[m.periodKey];

          return (
            <div key={m.periodKey} className="bg-surface-card border border-outline rounded-2xl overflow-hidden">
              <button
                type="button"
                onClick={() => setExpanded((prev) => ({ ...prev, [m.periodKey]: !prev[m.periodKey] }))}
                className="w-full p-4 sm:p-5 flex items-center justify-between gap-4 text-start hover:bg-surface/50 transition-colors cursor-pointer"
              >
                <div>
                  <div className="flex items-center gap-2.5">
                    <span className="text-base font-bold text-primary">{formatMonthYear(m.periodKey)}</span>
                    {balance <= 0 ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-success">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {t.monthlyCharges.closed}
                      </span>
                    ) : (
                      <span className="text-xs font-semibold text-danger tabular-nums">
                        {format(t.monthlyCharges.debtAmount, { amount: formatMoney(balance) })}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-on-surface-muted mt-1 tabular-nums">
                    {format(t.monthlyCharges.summaryLine, {
                      charged: formatMoney(charged),
                      paid: formatMoney(paid),
                    })}
                  </div>
                </div>
                {isOpen ? (
                  <ChevronUp className="w-5 h-5 text-on-surface-muted shrink-0" />
                ) : (
                  <ChevronDown className="w-5 h-5 text-on-surface-muted shrink-0" />
                )}
              </button>

              {isOpen && (
                <div className="border-t border-outline bg-surface/40 divide-y divide-outline">
                  {m.items.map((item) => {
                    const isPay = item.kind === 'payment';
                    const itemLoc = localizeTx(item);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setSelectedTransactionId(item.id);
                          setResidentRoute('transaction-details');
                        }}
                        className="w-full px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-start hover:bg-surface transition-colors cursor-pointer"
                      >
                        <div>
                          <div className="text-sm font-semibold text-primary">{itemLoc.title}</div>
                          <div className="text-xs text-on-surface-muted mt-0.5 tabular-nums">
                            {formatDate(item.date)} · {itemLoc.category} · {itemLoc.method}
                          </div>
                        </div>
                        <div className={`text-sm font-bold tabular-nums ${isPay ? 'text-success' : 'text-primary'}`}>
                          <bdi dir="ltr">
                            {formatMoney(isPay ? item.amount : -item.amount, { signed: true })}
                          </bdi>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
