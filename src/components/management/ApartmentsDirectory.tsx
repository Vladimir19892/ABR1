import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowRight, Loader2, Plus, RefreshCw, Search } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import {
  createAdminApartment,
  listAdminApartments,
  type AdminApartmentOption,
} from '../../services/adminApi';
import { getFinanceApartments } from '../../services/financeApi';
import { useAbr1 } from '../../store/abr1Store';
import {
  APARTMENT_OCCUPANCY_STATUSES,
  type ApartmentOccupancyStatus,
  type FinanceApartmentSummaryItem,
  type OccupancyStatus,
} from '../../types/abr1';
import { formatApartmentCode } from '../../utils/formatters';
import { AdaptiveDataView } from '../common/AdaptiveDataView';
import { Modal } from '../common/Modal';

interface ApartmentDirectoryRow {
  id: string;
  block: 'A' | 'B';
  unitNumber: number;
  displayCode: string;
  floor: number | null;
  layout: string;
  ownerDisplay: string;
  hasLinkedOwner: boolean;
  searchHaystack: string;
  occupancyStatus: ApartmentOccupancyStatus;
  monthlyAidat: number;
  balance: number;
}

function mapLegacyOccupancy(legacy: OccupancyStatus | undefined): ApartmentOccupancyStatus {
  if (legacy === 'Проживает собственник') return 'owner_occupied';
  if (legacy === 'Сдана в аренду') return 'rented';
  if (legacy === 'Свободна') return 'vacant';
  return 'unknown';
}

export function ApartmentsDirectory() {
  const {
    apartments,
    authUser,
    bumpFinanceVersion,
    financeVersion,
    handleApiUnauthorized,
    setSelectedAdminApartmentId,
    setManagementRoute,
    showToast,
  } = useAbr1();
  const { t, format, formatMoney, formatNumber } = useTranslation();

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
  const [occupancyFilter, setOccupancyFilter] = useState<'all' | ApartmentOccupancyStatus>('all');
  const [search, setSearch] = useState('');

  // Create Apartment modal (MANAGER only)
  const [createOpen, setCreateOpen] = useState(false);
  const [createBlock, setCreateBlock] = useState<'A' | 'B'>('A');
  const [createUnitNumber, setCreateUnitNumber] = useState('21');
  const [createFloor, setCreateFloor] = useState('1');
  const [createLayout, setCreateLayout] = useState('2+1');
  const [createOccupancy, setCreateOccupancy] = useState<ApartmentOccupancyStatus>('vacant');
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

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
        setLoadError(
          t.management.residents.errorCodes[adminRes.code] ??
            adminRes.message ??
            t.management.apartments.loadErrorTitle
        );
        return;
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
        const unitNumber = adminApt?.unitNumber ?? fin.unitNumber;
        const block = adminApt?.block ?? fin.block;
        const displayCode = formatApartmentCode(fin.apartmentId, block, unitNumber);

        const hasLinkedOwner = Boolean(fin.ownerName && fin.ownerName.trim());
        const ownerDisplay = hasLinkedOwner
          ? (fin.ownerName as string)
          : t.management.apartments.noLinkedOwner;

        const searchParts = [
          fin.apartmentId,
          displayCode,
          fin.ownerName ?? '',
          fin.occupantName ?? '',
          ...linkedPeople.flatMap((p) => [p.legalOriginalName, p.email ?? '', p.phone ?? '']),
        ];

        const occupancyStatus: ApartmentOccupancyStatus =
          adminApt?.occupancyStatus ??
          fin.occupancyStatus ??
          mapLegacyOccupancy(storeApt?.occupancy);

        return {
          id: fin.apartmentId,
          block,
          unitNumber,
          displayCode,
          floor: adminApt?.floor ?? fin.floor ?? storeApt?.floor ?? null,
          layout: adminApt?.layout ?? fin.layout ?? storeApt?.layout ?? '2+1',
          ownerDisplay,
          hasLinkedOwner,
          searchHaystack: searchParts.join(' ').toLowerCase(),
          occupancyStatus,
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

        const displayCode = formatApartmentCode(d1.apartmentId, d1.block, d1.unitNumber);
        const searchParts = [
          d1.apartmentId,
          displayCode,
          ...linkedPeople.flatMap((p) => [p.legalOriginalName, p.email ?? '', p.phone ?? '']),
        ];

        return {
          id: d1.apartmentId,
          block: d1.block,
          unitNumber: d1.unitNumber,
          displayCode,
          floor: d1.floor ?? storeApt?.floor ?? null,
          layout: d1.layout ?? storeApt?.layout ?? '2+1',
          ownerDisplay,
          hasLinkedOwner,
          searchHaystack: searchParts.join(' ').toLowerCase(),
          occupancyStatus: d1.occupancyStatus ?? mapLegacyOccupancy(storeApt?.occupancy),
          monthlyAidat: storeApt?.monthlyAidat ?? 2400,
          balance: storeApt?.balance ?? 0,
        };
      });
    }

    if (authUser) {
      return [];
    }

    return apartments.map((a) => {
      const unitNumMatch = /^[ABab]-(\d{1,3})$/.exec(a.id);
      const parsedUnit = unitNumMatch ? Number(unitNumMatch[1]) : null;
      const displayCode = formatApartmentCode(a.id, a.block, parsedUnit) || '—';
      return {
        id: a.id,
        block: a.block,
        unitNumber: parsedUnit ?? 0,
        displayCode,
        floor: a.floor,
        layout: a.layout,
        ownerDisplay: a.ownerName,
        hasLinkedOwner: true,
        searchHaystack: `${a.id} ${displayCode} ${a.ownerName} ${a.tenantName}`.toLowerCase(),
        occupancyStatus: mapLegacyOccupancy(a.occupancy),
        monthlyAidat: a.monthlyAidat,
        balance: a.balance,
      };
    });
  }, [apartments, authUser, d1Apartments, financeApartments, isFinanceStaff, isManager, t.management.apartments.noLinkedOwner]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .filter((a) => (blockFilter === 'all' ? true : a.block === blockFilter))
      .filter((a) => (occupancyFilter === 'all' ? true : a.occupancyStatus === occupancyFilter))
      .filter((a) => {
        if (balanceFilter === 'debt') return a.balance > 0;
        if (balanceFilter === 'clear') return a.balance === 0;
        if (balanceFilter === 'credit') return a.balance < 0;
        return true;
      })
      .filter((a) => (!q ? true : a.searchHaystack.includes(q)));
  }, [rows, blockFilter, occupancyFilter, balanceFilter, search]);

  const totalCount = rows.length;

  const handleCreateApartment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isManager) return;

    const unitNum = Number(createUnitNumber.trim());
    if (!Number.isInteger(unitNum) || unitNum < 1 || unitNum > 999) {
      setCreateError(t.management.apartments.errorValidation);
      return;
    }

    let floorVal: number | null = null;
    if (createFloor.trim()) {
      const parsedFloor = Number(createFloor.trim());
      if (!Number.isInteger(parsedFloor) || parsedFloor < -5 || parsedFloor > 100) {
        setCreateError(t.management.apartments.errorValidation);
        return;
      }
      floorVal = parsedFloor;
    }

    setCreateSubmitting(true);
    setCreateError(null);
    try {
      const res = await createAdminApartment({
        block: createBlock,
        unitNumber: unitNum,
        floor: floorVal,
        layout: createLayout.trim() || null,
        occupancyStatus: createOccupancy,
      });

      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        if (res.code === 'APARTMENT_UNIT_CONFLICT') {
          setCreateError(t.management.apartments.errorUnitConflict);
        } else {
          setCreateError(
            t.management.residents.errorCodes[res.code] ??
              res.message ??
              t.management.apartments.errorValidation
          );
        }
        return;
      }

      const createdCode = formatApartmentCode(
        res.data.apartment.apartmentId,
        res.data.apartment.block,
        res.data.apartment.unitNumber
      );
      setCreateOpen(false);
      showToast(format(t.management.apartments.createdToast, { code: createdCode }));
      await loadApartments();
      bumpFinanceVersion();
    } catch {
      setCreateError(t.management.residents.errorCodes.NETWORK_ERROR);
    } finally {
      setCreateSubmitting(false);
    }
  };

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
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-center shrink-0">
            <button
              type="button"
              onClick={() => void loadApartments()}
              disabled={loading}
              data-testid="apartments-refresh-btn"
              className="px-3 py-2 rounded-xl border border-outline bg-surface-card hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 abr1-touch-chip shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{t.management.residents.refreshBtn}</span>
            </button>

            {isManager && (
              <button
                type="button"
                onClick={() => {
                  setCreateError(null);
                  setCreateOpen(true);
                }}
                data-testid="apartments-create-btn"
                className="px-3.5 py-2 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer abr1-touch-chip shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t.management.apartments.addBtn}</span>
              </button>
            )}
          </div>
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
          value={occupancyFilter}
          onChange={(e) => setOccupancyFilter(e.target.value as 'all' | ApartmentOccupancyStatus)}
          aria-label={t.management.apartments.occupancyFilterAria}
          data-testid="apartments-occupancy-filter"
          className="w-full sm:w-auto min-w-0 max-w-full px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary abr1-touch-chip"
        >
          <option value="all">{t.management.apartments.allOccupancy}</option>
          {APARTMENT_OCCUPANCY_STATUSES.map((st) => (
            <option key={st} value={st}>
              {t.management.apartments.occupancyLabels[st]}
            </option>
          ))}
        </select>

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
                    <bdi dir="ltr">{apt.displayCode}</bdi>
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
                    floor: apt.floor !== null ? formatNumber(apt.floor) : '—',
                    layout: apt.layout || '—',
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
                render: (apt) => (
                  <span data-testid={`apartments-occupancy-${apt.id}`}>
                    {t.management.apartments.occupancyLabels[apt.occupancyStatus]}
                  </span>
                ),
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
                      <bdi dir="ltr">{apt.displayCode}</bdi>
                    </span>
                    <span className="text-[11px] text-on-surface-muted tabular-nums">
                      ·{' '}
                      {format(t.management.apartments.rowMeta, {
                        block: apt.block,
                        floor: apt.floor !== null ? formatNumber(apt.floor) : '—',
                        layout: apt.layout || '—',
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
                    {t.management.apartments.occupancyLabels[apt.occupancyStatus]} ·{' '}
                    <bdi dir="ltr">{formatMoney(apt.monthlyAidat)}</bdi>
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

      {/* Create Apartment Modal (MANAGER only) */}
      <Modal
        open={createOpen}
        onClose={() => {
          if (!createSubmitting) setCreateOpen(false);
        }}
        title={t.management.apartments.createModalTitle}
      >
        <form onSubmit={handleCreateApartment} className="space-y-4" data-testid="create-apartment-form">
          {createError && (
            <div
              className="p-3 rounded-xl bg-danger-surface border border-danger/30 text-danger text-xs flex items-start gap-2"
              role="alert"
              data-testid="create-apt-error"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words">{createError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.apartments.blockLabel}
              </label>
              <select
                value={createBlock}
                onChange={(e) => {
                  setCreateError(null);
                  setCreateBlock(e.target.value as 'A' | 'B');
                }}
                data-testid="create-apt-block"
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              >
                <option value="A">{t.common.blockA}</option>
                <option value="B">{t.common.blockB}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.apartments.unitNumberLabel}
              </label>
              <input
                type="number"
                min={1}
                max={999}
                dir="ltr"
                value={createUnitNumber}
                onChange={(e) => {
                  setCreateError(null);
                  setCreateUnitNumber(e.target.value);
                }}
                data-testid="create-apt-unit"
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm font-bold text-primary tabular-nums text-start"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.apartments.floorLabel}
              </label>
              <input
                type="number"
                min={-5}
                max={100}
                dir="ltr"
                value={createFloor}
                onChange={(e) => setCreateFloor(e.target.value)}
                data-testid="create-apt-floor"
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary tabular-nums text-start"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.apartments.layoutLabel}
              </label>
              <input
                type="text"
                maxLength={40}
                dir="ltr"
                value={createLayout}
                onChange={(e) => setCreateLayout(e.target.value)}
                data-testid="create-apt-layout"
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary text-start"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.apartments.occupancyLabel}
            </label>
            <select
              value={createOccupancy}
              onChange={(e) => setCreateOccupancy(e.target.value as ApartmentOccupancyStatus)}
              data-testid="create-apt-occupancy"
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
            >
              {APARTMENT_OCCUPANCY_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {t.management.apartments.occupancyLabels[st]}
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              disabled={createSubmitting}
              className="px-4 py-2.5 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary cursor-pointer"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={createSubmitting}
              data-testid="create-apt-submit"
              className="px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {createSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {createSubmitting
                  ? t.management.apartments.creatingLabel
                  : t.management.apartments.createBtn}
              </span>
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
