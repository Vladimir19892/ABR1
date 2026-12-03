import { useMemo, useState } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';

export function ApartmentsDirectory() {
  const { apartments, setSelectedAdminApartmentId, setManagementRoute } = useAbr1();
  const { t, format, formatMoney, formatNumber, tDomain } = useTranslation();

  const [blockFilter, setBlockFilter] = useState<'all' | 'A' | 'B'>('all');
  const [balanceFilter, setBalanceFilter] = useState<'all' | 'debt' | 'clear' | 'credit'>('all');
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    return apartments
      .filter((a) => (blockFilter === 'all' ? true : a.block === blockFilter))
      .filter((a) => {
        if (balanceFilter === 'debt') return a.balance > 0;
        if (balanceFilter === 'clear') return a.balance === 0;
        if (balanceFilter === 'credit') return a.balance < 0;
        return true;
      })
      .filter((a) => {
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
          a.id.toLowerCase().includes(q) ||
          a.ownerName.toLowerCase().includes(q) ||
          a.tenantName.toLowerCase().includes(q)
        );
      });
  }, [apartments, blockFilter, balanceFilter, search]);

  return (
    <div className="space-y-5 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-primary break-words">
            {format(t.management.apartments.title, { count: formatNumber(apartments.length) })}
          </h1>
          <p className="text-xs text-on-surface-muted mt-0.5">{t.management.apartments.subtitle}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-surface-card border border-outline rounded-2xl p-4 flex flex-wrap items-center gap-3 min-w-0">
        <div className="relative w-full sm:flex-1 min-w-0 sm:min-w-[200px]">
          <Search className="w-4 h-4 text-on-surface-muted absolute start-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.management.apartments.searchPlaceholder}
            className="w-full min-w-0 ps-9 pe-3 py-2 rounded-xl border border-outline bg-surface text-xs text-primary focus:outline-none focus:border-accent focus:bg-surface-card"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
          {(['all', 'A', 'B'] as const).map((blk) => (
            <button
              key={blk}
              type="button"
              onClick={() => setBlockFilter(blk)}
              className={`px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                blockFilter === blk
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface border border-outline text-on-surface-muted hover:text-primary'
              }`}
            >
              {blk === 'all'
                ? t.management.apartments.allBlocks
                : blk === 'A'
                ? t.common.blockA
                : t.common.blockB}
            </button>
          ))}
        </div>

        <select
          value={balanceFilter}
          onChange={(e) => setBalanceFilter(e.target.value as typeof balanceFilter)}
          aria-label={t.management.apartments.balanceFilterAria}
          className="w-full sm:w-auto min-w-0 max-w-full px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary"
        >
          <option value="all">{t.management.apartments.filterAllBalance}</option>
          <option value="debt">{t.management.apartments.filterDebt}</option>
          <option value="clear">
            {format(t.management.apartments.filterClear, { zero: formatMoney(0) })}
          </option>
          <option value="credit">{t.management.apartments.filterCredit}</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-surface-card border border-outline rounded-2xl overflow-hidden min-w-0">
        <div className="overflow-x-auto max-w-full">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-surface text-on-surface-muted border-b border-outline">
                <th className="py-3 px-4 font-semibold text-start">{t.management.apartments.colApt}</th>
                <th className="py-3 px-4 font-semibold text-start">{t.management.apartments.colBlockFloor}</th>
                <th className="py-3 px-4 font-semibold text-start">{t.management.apartments.colOwner}</th>
                <th className="py-3 px-4 font-semibold text-start">{t.management.apartments.colOccupancy}</th>
                <th className="py-3 px-4 font-semibold text-end">{t.management.apartments.colAidat}</th>
                <th className="py-3 px-4 font-semibold text-end">{t.management.apartments.colBalance}</th>
                <th className="py-3 px-4 font-semibold text-end" />
              </tr>
            </thead>
            <tbody className="divide-y divide-outline">
              {filtered.map((apt) => (
                <tr
                  key={apt.id}
                  onClick={() => {
                    setSelectedAdminApartmentId(apt.id);
                    setManagementRoute('apartment-details');
                  }}
                  className="hover:bg-surface/70 transition-colors cursor-pointer"
                >
                  <td className="py-3 px-4 font-bold text-primary tabular-nums">
                    <bdi dir="ltr">{apt.id}</bdi>
                  </td>
                  <td className="py-3 px-4 text-on-surface-muted tabular-nums">
                    {format(t.management.apartments.rowMeta, {
                      block: apt.block,
                      floor: formatNumber(apt.floor),
                      layout: apt.layout,
                    })}
                  </td>
                  <td className="py-3 px-4 font-semibold text-primary">{apt.ownerName}</td>
                  <td className="py-3 px-4 text-on-surface-muted">
                    {tDomain('occupancy', apt.occupancy)}
                  </td>
                  <td className="py-3 px-4 text-end tabular-nums text-on-surface">
                    <bdi dir="ltr">{formatMoney(apt.monthlyAidat)}</bdi>
                  </td>
                  <td
                    className={`py-3 px-4 text-end font-bold tabular-nums ${
                      apt.balance > 0
                        ? 'text-danger'
                        : apt.balance < 0
                        ? 'text-accent'
                        : 'text-success'
                    }`}
                  >
                    {apt.balance > 0 ? (
                      format(t.management.apartments.debtBadge, { amount: formatMoney(apt.balance) })
                    ) : apt.balance < 0 ? (
                      format(t.management.apartments.creditBadge, {
                        amount: formatMoney(Math.abs(apt.balance)),
                      })
                    ) : (
                      <bdi dir="ltr">{formatMoney(0)}</bdi>
                    )}
                  </td>
                  <td className="py-3 px-4 text-end">
                    <ArrowRight className="w-4 h-4 text-on-surface-muted inline rtl:rotate-180" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
