import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowRight, Loader2, RefreshCw, Search } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import {
  listAdminApartments,
  type AdminApartmentOption,
} from '../../services/adminApi';
import { getFinanceApartments } from '../../services/financeApi';
import { useAbr1 } from '../../store/abr1Store';
import type { FinanceApartmentSummaryItem, OccupancyStatus } from '../../types/abr1';
import { AdaptiveDataView } from '../common/AdaptiveDataView';

interface ApartmentDirectoryRow {
  id: string;
  block: 'A' | 'B';
  floor: number;
  layout: string;
  ownerDisplay: string;
  hasLinkedOwner: boolean;
  searchHaystack: string;
  occupancy: OccupancyStatus;
  monthlyAidat: number;
  balance: number;
}

export function ApartmentsDirectory() {
  const {
    apartments,
    authUser,
    financeVersion,
    handleApiUnauthorized,
    setSelectedAdminApartmentId,
    setManagementRoute,
  } = useAbr1();
  const { t, format, formatMoney, formatNumber, tDomain } = useTranslation();

  const isManager = Boolean(authUser?.roles.includes('MANAGER'));
  const isFinanceStaff = Boolean(
    authUser && (authUser.roles.includes('MANAGER') || authUser.roles.includes('ACCOUNTANT'))
  );

  const [d1Apartments, setD1Apartments] = useState<AdminApartmentOption[]>([]);
  const [financeApartments, setFinanceApartments] = useState<FinanceApartmentSummaryItem[]>([]);
  const [loading, setLoading] = useState<boolean>(isFinanceStaff || isManager);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [blockFilter, setBlockFilter] = useState<'all' | 'A' | 'B'>('all');
  const [balanceFilter, setBalanceFilter] = useState<'all' | 'debt' | 'clear' | 'credit'>('all');
  const [search, setSearch] = useState('');

  const loadApartments = useCallback(async () => {
    if (!isFinanceStaff && !isManager) {
      setLoading(false);
      setLoadError(null);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [finRes, adminRes] = await Promise.all([
        isFinanceStaff ? getFinanceApartments() : Promise.resolve(null),
        isManager ? listAdminApartments() : Promise.resolve(null),
      ]);

      if (finRes && !finRes.ok) {
        if (finRes.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setLoadError(finRes.message || t.management.apartments.loadErrorTitle);
        return;
      }

      if (adminRes && !adminRes.ok) {
        if (adminRes.status === 401) {
          handleApiUnauthorized();
          return;
        }
        if (!finRes) {
          setLoadError(
            t.management.residents.errorCodes[adminRes.code] ??
              adminRes.message ??
              t.management.apartments.loadErrorTitle
          );
          return;
        }
      }

      if (finRes?.ok) {
        setFinanceApartments(finRes.data.apartments);
      }
      if (adminRes?.ok) {
        setD1Apartments(adminRes.data.apartments);
      }
    } catch {
      setLoadError(t.management.apartments.loadErrorTitle);
    } finally {
      setLoading(false);
    }
  }, [handleApiUnauthorized, isFinanceStaff, isManager, t]);

  useEffect(() => {
    void loadApartments();
  }, [loadApartments, financeVersion]);

  const rows = useMemo<ApartmentDirectoryRow[]>(() => {
    const storeById = new Map(apartments.map((a) => [a.id, a]));
    const adminById = new Map(d1Apartments.map((a) => [a.apartmentId, a]));

    if (isFinanceStaff && financeApartments.length > 0) {
      return financeApartments.map((fin) => {
        const storeApt = storeById.get(fin.apartmentId);
        const adminApt = adminById.get(fin.apartmentId);
        const linkedPeople = adminApt?.people ?? [];

        const hasLinkedOwner = Boolean(fin.ownerName && fin.ownerName.trim());
        const ownerDisplay = hasLinkedOwner
          ? (fin.ownerName as string)
          : t.management.apartments.noLinkedOwner;

        const searchParts = [
          fin.apartmentId,
          fin.ownerName ?? '',
          fin.occupantName ?? '',
          ...linkedPeople.flatMap((p) => [p.legalOriginalName, p.email ?? '', p.phone ?? '']),
        ];

        return {
          id: fin.apartmentId,
          block: fin.block,
          floor: fin.floor ?? storeApt?.floor ?? 1,
          layout: fin.layout ?? storeApt?.layout ?? '2+1',
          ownerDisplay,
          hasLinkedOwner,
          searchHaystack: searchParts.join(' ').toLowerCase(),
          occupancy: storeApt?.occupancy ?? 'Свободна',
          monthlyAidat: fin.defaultAidatKurus / 100,
          balance: fin.balanceKurus / 100,
        };
      });
    }

    if (isManager && d1Apartments.length > 0) {
      return d1Apartments.map((d1) => {
        const storeApt = storeById.get(d1.apartmentId);
        const linkedPeople = d1.people ?? [];
        const owners = linkedPeople
          .filter((p) => p.relationshipType === 'owner' || p.relationshipType === 'co_owner')
          .sort((a, b) => {
            if (a.isPrimaryContact !== b.isPrimaryContact) return a.isPrimaryContact ? -1 : 1;
            if (a.relationshipType !== b.relationshipType) {
              return a.relationshipType === 'owner' ? -1 : 1;
            }
            return a.legalOriginalName.localeCompare(b.legalOriginalName);
          });

        const hasLinkedOwner = owners.length > 0;
        const ownerDisplay = hasLinkedOwner
          ? owners.map((p) => p.legalOriginalName).join(', ')
          : t.management.apartments.noLinkedOwner;

        const searchParts = [
          d1.apartmentId,
          ...linkedPeople.flatMap((p) => [p.legalOriginalName, p.email ?? '', p.phone ?? '']),
        ];

        return {
          id: d1.apartmentId,
          block: d1.block,
          floor: d1.floor ?? storeApt?.floor ?? 1,
          layout: d1.layout ?? storeApt?.layout ?? '2+1',
          ownerDisplay,
          hasLinkedOwner,
          searchHaystack: searchParts.join(' ').toLowerCase(),
          occupancy: storeApt?.occupancy ?? 'Свободна',
          monthlyAidat: storeApt?.monthlyAidat ?? 2400,
          balance: storeApt?.balance ?? 0,
        };
      });
    }

    return apartments.map((a) => ({
      id: a.id,
      block: a.block,
      floor: a.floor,
      layout: a.layout,
      ownerDisplay: a.ownerName,
      hasLinkedOwner: true,
      searchHaystack: `${a.id} ${a.ownerName} ${a.tenantName}`.toLowerCase(),
      occupancy: a.occupancy,
      monthlyAidat: a.monthlyAidat,
      balance: a.balance,
    }));
  }, [apartments, d1Apartments, financeApartments, isFinanceStaff, isManager, t.management.apartments.noLinkedOwner]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .filter((a) => (blockFilter === 'all' ? true : a.block === blockFilter))
      .filter((a) => {
        if (balanceFilter === 'debt') return a.balance > 0;
        if (balanceFilter === 'clear') return a.balance === 0;
        if (balanceFilter === 'credit') return a.balance < 0;
        return true;
      })
      .filter((a) => (!q ? true : a.searchHaystack.includes(q)));
  }, [rows, blockFilter, balanceFilter, search]);

  const totalCount = rows.length;

  return (
    <div className="space-y-5 min-w-0" data-testid="apartments-directory-root">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="abr1-page-title font-bold text-primary break-words">
            {format(t.management.apartments.title, { count: formatNumber(totalCount) })}
          </h1>
          <p className="text-xs text-on-surface-muted mt-0.5">{t.management.apartments.subtitle}</p>
        </div>

        {(isFinanceStaff || isManager) && (
          <button
            type="button"
            onClick={() => void loadApartments()}
            disabled={loading}
            data-testid="apartments-refresh-btn"
            className="self-start sm:self-center px-3 py-2 rounded-xl border border-outline bg-surface-card hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 abr1-touch-chip shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t.management.residents.refreshBtn}</span>
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="bg-surface-card border border-outline rounded-2xl p-4 flex flex-wrap items-center gap-3 min-w-0">
        <div className="relative w-full sm:flex-1 min-w-0 sm:min-w-[200px]">
          <Search className="w-4 h-4 text-on-surface-muted absolute start-3 top-3 md:top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.management.apartments.searchPlaceholder}
            data-testid="apartments-search-input"
            className="w-full min-w-0 ps-9 pe-3 py-2 rounded-xl border border-outline bg-surface text-xs text-primary focus:outline-none focus:border-accent focus:bg-surface-card abr1-touch-chip"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
          {(['all', 'A', 'B'] as const).map((blk) => (
            <button
              key={blk}
              type="button"
              onClick={() => setBlockFilter(blk)}
              data-testid={`apartments-block-filter-${blk}`}
              className={`px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer abr1-touch-chip ${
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
          data-testid="apartments-balance-filter"
          className="w-full sm:w-auto min-w-0 max-w-full px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary abr1-touch-chip"
        >
          <option value="all">{t.management.apartments.filterAllBalance}</option>
          <option value="debt">{t.management.apartments.filterDebt}</option>
          <option value="clear">
            {format(t.management.apartments.filterClear, { zero: formatMoney(0) })}
          </option>
          <option value="credit">{t.management.apartments.filterCredit}</option>
        </select>
      </div>

      {/* Adaptive Table / Mobile Cards */}
      <div className="bg-surface-card border border-outline rounded-2xl overflow-hidden min-w-0">
        {loading ? (
          <div
            className="p-8 flex items-center justify-center gap-2 text-xs text-on-surface-muted"
            data-testid="apartments-loading"
          >
            <Loader2 className="w-4 h-4 animate-spin text-secondary shrink-0" />
            <span>{t.management.apartments.loadingList}</span>
          </div>
        ) : loadError ? (
          <div
            className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-danger-surface/60 text-danger text-xs"
            role="alert"
            data-testid="apartments-load-error"
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words">{loadError}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadApartments()}
              data-testid="apartments-retry-btn"
              className="self-start sm:self-center px-3.5 py-2 rounded-xl bg-surface-card border border-danger/30 font-semibold text-danger cursor-pointer abr1-touch-chip shrink-0"
            >
              {t.management.settings.auditRetryBtn}
            </button>
          </div>
        ) : (
          <AdaptiveDataView
            items={filtered}
            getRowKey={(apt) => apt.id}
            ariaLabel={format(t.management.apartments.title, { count: formatNumber(totalCount) })}
            emptyState={
              <div
                className="p-8 text-center text-xs text-on-surface-muted"
                data-testid="apartments-empty-state"
              >
                {t.management.apartments.emptyFiltered}
              </div>
            }
            onRowClick={(apt) => {
              setSelectedAdminApartmentId(apt.id);
              setManagementRoute('apartment-details');
            }}
            columns={[
              {
                key: 'apt',
                header: t.management.apartments.colApt,
                cellClassName: 'font-bold text-primary tabular-nums',
                render: (apt) => (
                  <span data-testid={`apartments-row-${apt.id}`}>
                    <bdi dir="ltr">{apt.id}</bdi>
                  </span>
                ),
              },
              {
                key: 'meta',
                header: t.management.apartments.colBlockFloor,
                cellClassName: 'text-on-surface-muted tabular-nums',
                render: (apt) =>
                  format(t.management.apartments.rowMeta, {
                    block: apt.block,
                    floor: formatNumber(apt.floor),
                    layout: apt.layout,
                  }),
              },
              {
                key: 'owner',
                header: t.management.apartments.colOwner,
                cellClassName: 'font-semibold text-primary',
                render: (apt) => (
                  <span
                    data-testid={`apartments-owner-${apt.id}`}
                    className={apt.hasLinkedOwner ? 'text-primary' : 'text-on-surface-muted font-normal'}
                  >
                    {apt.ownerDisplay}
                  </span>
                ),
              },
              {
                key: 'occupancy',
                header: t.management.apartments.colOccupancy,
                cellClassName: 'text-on-surface-muted',
                render: (apt) => tDomain('occupancy', apt.occupancy),
              },
              {
                key: 'aidat',
                header: t.management.apartments.colAidat,
                align: 'end',
                cellClassName: 'tabular-nums text-on-surface',
                render: (apt) => <bdi dir="ltr">{formatMoney(apt.monthlyAidat)}</bdi>,
              },
              {
                key: 'balance',
                header: t.management.apartments.colBalance,
                align: 'end',
                render: (apt) => (
                  <span
                    className={`font-bold tabular-nums ${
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
                  </span>
                ),
              },
              {
                key: 'arrow',
                header: '',
                align: 'end',
                render: () => <ArrowRight className="w-4 h-4 text-on-surface-muted inline rtl:rotate-180" />,
              },
            ]}
            renderMobileCard={(apt) => (
              <div
                className="flex items-start justify-between gap-3 text-xs min-w-0"
                data-testid={`apartments-mobile-card-${apt.id}`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold text-primary text-sm tabular-nums">
                      <bdi dir="ltr">{apt.id}</bdi>
                    </span>
                    <span className="text-[11px] text-on-surface-muted tabular-nums">
                      ·{' '}
                      {format(t.management.apartments.rowMeta, {
                        block: apt.block,
                        floor: formatNumber(apt.floor),
                        layout: apt.layout,
                      })}
                    </span>
                  </div>
                  <div
                    className={`font-semibold break-words ${
                      apt.hasLinkedOwner ? 'text-primary' : 'text-on-surface-muted font-normal'
                    }`}
                  >
                    {apt.ownerDisplay}
                  </div>
                  <div className="text-[11px] text-on-surface-muted">
                    {tDomain('occupancy', apt.occupancy)} · <bdi dir="ltr">{formatMoney(apt.monthlyAidat)}</bdi>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`font-bold tabular-nums text-end ${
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
                  </span>
                  <ArrowRight className="w-4 h-4 text-on-surface-muted shrink-0 rtl:rotate-180" />
                </div>
              </div>
            )}
          />
        )}
      </div>
    </div>
  );
}
