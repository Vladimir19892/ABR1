import { useEffect, useMemo, useState } from 'react';
import { Columns, Lock, RefreshCw, Search, Table } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { listServiceDeskStaff } from '../../services/serviceDeskApi';
import { useAbr1 } from '../../store/abr1Store';
import {
  ServiceDeskCategory,
  ServiceDeskPriority,
  ServiceDeskStaffMember,
  ServiceDeskStatus,
} from '../../types/abr1';
import { formatApartmentCode } from '../../utils/formatters';
import { AdaptiveDataView } from '../common/AdaptiveDataView';
import { ServiceDeskPriorityLabel, ServiceDeskStatusLabel } from '../common/StatusLabel';

const CATEGORIES: ServiceDeskCategory[] = [
  'plumbing',
  'electrical',
  'elevator',
  'pool',
  'cleaning',
  'garden_territory',
  'pest_control',
  'building_structural',
  'other',
];

const PRIORITIES: ServiceDeskPriority[] = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];

const KANBAN_COLUMNS: ServiceDeskStatus[] = [
  'NEW',
  'ACCEPTED',
  'IN_PROGRESS',
  'WAITING',
  'RESOLVED',
  'CLOSED',
];

export function MaintenanceServiceDesk() {
  const {
    authUser,
    serviceDeskRequests,
    serviceDeskLoading,
    serviceDeskError,
    refreshServiceDeskRequests,
    setSelectedRequestId,
    setManagementRoute,
  } = useAbr1();

  const { t, formatNumber } = useTranslation();

  const isManager = Boolean(authUser?.roles.includes('MANAGER'));

  const [viewMode, setViewMode] = useState<'kanban' | 'table'>('kanban');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<ServiceDeskStatus | ''>('');
  const [catFilter, setCatFilter] = useState<ServiceDeskCategory | ''>('');
  const [blockFilter, setBlockFilter] = useState<'A' | 'B' | 'COMMON' | ''>('');
  const [priorityFilter, setPriorityFilter] = useState<ServiceDeskPriority | ''>('');
  const [assigneeFilter, setAssigneeFilter] = useState('');
  const [staffList, setStaffList] = useState<ServiceDeskStaffMember[]>([]);

  useEffect(() => {
    if (!isManager) return;
    let cancelled = false;
    (async () => {
      const res = await listServiceDeskStaff();
      if (!cancelled && res.ok) {
        setStaffList(res.data.staff);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isManager]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return serviceDeskRequests.filter((r) => {
      if (statusFilter && r.status !== statusFilter) return false;
      if (catFilter && r.category !== catFilter) return false;
      if (blockFilter && r.block !== blockFilter) return false;
      if (priorityFilter && r.priority !== priorityFilter) return false;
      if (isManager && assigneeFilter) {
        if (assigneeFilter === '__unassigned__') {
          if (r.assignedPersonId !== null) return false;
        } else if (r.assignedPersonId !== assigneeFilter) {
          return false;
        }
      }
      if (!q) return true;
      return (
        r.requestCode.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        (r.apartmentId ?? '').toLowerCase().includes(q) ||
        (r.apartmentId
          ? formatApartmentCode(r.apartmentId, r.apartmentBlock, r.apartmentUnitNumber).toLowerCase().includes(q)
          : false) ||
        (r.authorName ?? '').toLowerCase().includes(q)
      );
    });
  }, [
    serviceDeskRequests,
    statusFilter,
    catFilter,
    blockFilter,
    priorityFilter,
    assigneeFilter,
    isManager,
    search,
  ]);

  const openDetails = (id: string) => {
    setSelectedRequestId(id);
    setManagementRoute('maintenance-details');
  };

  return (
    <div className="space-y-5 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="abr1-page-title font-bold text-primary">
            {isManager ? t.serviceDesk.management.title : t.serviceDesk.management.staffTitle}
          </h1>
          <p className="text-xs text-on-surface-muted mt-0.5">
            {isManager ? t.serviceDesk.management.subtitle : t.serviceDesk.management.staffSubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start max-w-full">
          <button
            type="button"
            onClick={() => void refreshServiceDeskRequests()}
            className="px-3 py-2 rounded-xl border border-outline bg-surface-card hover:bg-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer abr1-touch-chip"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${serviceDeskLoading ? 'animate-spin' : ''}`} />
            {t.serviceDesk.resident.retryBtn}
          </button>

          <div className="inline-flex rounded-xl border border-outline bg-surface-card p-1 max-w-full">
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer abr1-touch-chip ${
                viewMode === 'kanban' ? 'bg-primary text-on-primary' : 'text-on-surface-muted'
              }`}
            >
              <Columns className="w-3.5 h-3.5" />
              {t.serviceDesk.management.kanbanView}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer abr1-touch-chip ${
                viewMode === 'table' ? 'bg-primary text-on-primary' : 'text-on-surface-muted'
              }`}
            >
              <Table className="w-3.5 h-3.5" />
              {t.serviceDesk.management.tableView}
            </button>
          </div>
        </div>
      </div>

      {!isManager && (
        <div className="bg-accent-surface/50 border border-outline rounded-2xl p-3.5 flex items-start gap-2.5 text-xs text-on-surface-muted min-w-0">
          <Lock className="w-4 h-4 text-secondary shrink-0 mt-0.5" />
          <span className="min-w-0 break-words">{t.serviceDesk.management.staffPrivacyNotice}</span>
        </div>
      )}

      {/* Filters */}
      <div className="bg-surface-card border border-outline rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 min-w-0">
        <div className="relative lg:col-span-2 min-w-0">
          <Search className="w-4 h-4 text-on-surface-muted absolute start-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.serviceDesk.management.searchPlaceholder}
            className="w-full min-w-0 ps-9 pe-3 py-2 rounded-xl border border-outline bg-surface text-xs text-primary focus:outline-none focus:border-accent"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as ServiceDeskStatus | '')}
          className="w-full min-w-0 px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary"
        >
          <option value="">{t.serviceDesk.management.allStatuses}</option>
          {Object.keys(t.serviceDesk.statuses).map((st) => (
            <option key={st} value={st}>
              {t.serviceDesk.statuses[st as ServiceDeskStatus]}
            </option>
          ))}
        </select>

        <select
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value as ServiceDeskCategory | '')}
          className="w-full min-w-0 px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary"
        >
          <option value="">{t.serviceDesk.management.allCategories}</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {t.serviceDesk.categories[c]}
            </option>
          ))}
        </select>

        <select
          value={blockFilter}
          onChange={(e) => setBlockFilter(e.target.value as 'A' | 'B' | 'COMMON' | '')}
          className="w-full min-w-0 px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary"
        >
          <option value="">{t.serviceDesk.management.allBlocks}</option>
          <option value="A">{t.serviceDesk.locations.blockA}</option>
          <option value="B">{t.serviceDesk.locations.blockB}</option>
          <option value="COMMON">{t.serviceDesk.locations.common}</option>
        </select>

        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value as ServiceDeskPriority | '')}
          className="w-full min-w-0 px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary"
        >
          <option value="">{t.serviceDesk.management.allPriorities}</option>
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {t.serviceDesk.priorities[p]}
            </option>
          ))}
        </select>

        {isManager && (
          <select
            value={assigneeFilter}
            onChange={(e) => setAssigneeFilter(e.target.value)}
            className="w-full min-w-0 px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary lg:col-span-2"
          >
            <option value="">{t.serviceDesk.management.allAssignees}</option>
            <option value="__unassigned__">{t.serviceDesk.management.unassignedOnly}</option>
            {staffList.map((s) => (
              <option key={s.personId} value={s.personId}>
                {s.legalOriginalName}
              </option>
            ))}
          </select>
        )}
      </div>

      {serviceDeskError ? (
        <div className="bg-danger-surface/60 border border-danger/30 rounded-2xl p-6 text-center text-xs text-danger font-semibold">
          {serviceDeskError}
        </div>
      ) : serviceDeskLoading && serviceDeskRequests.length === 0 ? (
        <div className="bg-surface-card border border-outline rounded-2xl p-8 text-center text-xs text-on-surface-muted">
          {t.serviceDesk.resident.loading}
        </div>
      ) : viewMode === 'kanban' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-start min-w-0">
          {KANBAN_COLUMNS.map((colStatus) => {
            const items = filtered.filter((r) => r.status === colStatus);
            return (
              <div
                key={colStatus}
                className="bg-surface-card border border-outline rounded-2xl p-3.5 space-y-2.5 min-w-0"
              >
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-bold text-primary">
                    {t.serviceDesk.statuses[colStatus]}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-surface border border-outline text-[11px] font-bold text-primary tabular-nums">
                    {formatNumber(items.length)}
                  </span>
                </div>

                {items.length === 0 ? (
                  <div className="p-4 rounded-xl bg-surface text-center text-xs text-on-surface-muted">
                    {t.serviceDesk.management.noRequests}
                  </div>
                ) : (
                  items.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => openDetails(r.id)}
                      className="w-full p-3.5 rounded-xl bg-surface hover:bg-accent-surface/50 border border-outline text-start space-y-2 transition-colors cursor-pointer min-w-0"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold text-secondary tabular-nums">
                          <bdi dir="ltr">{r.requestCode}</bdi>
                        </span>
                        <span className="font-semibold text-primary">
                          {r.apartmentId ? (
                            <>
                              {t.common.aptShort}{' '}
                              <bdi dir="ltr">
                                {formatApartmentCode(r.apartmentId, r.apartmentBlock, r.apartmentUnitNumber)}
                              </bdi>
                            </>
                          ) : (
                            t.serviceDesk.locations[r.locationArea]
                          )}
                        </span>
                      </div>
                      <div className="text-xs font-bold text-primary line-clamp-2 break-words">{r.title}</div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-on-surface-muted">
                        <span>{t.serviceDesk.categories[r.category]}</span>
                        <ServiceDeskPriorityLabel priority={r.priority} />
                      </div>
                      <div className="text-[11px] text-on-surface-muted truncate">
                        {r.assignedName ?? t.serviceDesk.resident.unassignedLabel}
                      </div>
                    </button>
                  ))
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-surface-card border border-outline rounded-2xl overflow-hidden min-w-0">
          <AdaptiveDataView
            items={filtered}
            getRowKey={(r) => r.id}
            onRowClick={(r) => openDetails(r.id)}
            ariaLabel={t.serviceDesk.management.tableView}
            emptyState={
              <div className="py-8 text-center text-xs text-on-surface-muted">
                {t.serviceDesk.management.noRequests}
              </div>
            }
            columns={[
              {
                key: 'code',
                header: t.serviceDesk.management.colCode,
                cellClassName: 'font-bold text-secondary tabular-nums whitespace-nowrap',
                render: (r) => <bdi dir="ltr">{r.requestCode}</bdi>,
              },
              {
                key: 'location',
                header: t.serviceDesk.management.colLocation,
                cellClassName: 'font-bold text-primary whitespace-nowrap',
                render: (r) =>
                  r.apartmentId ? (
                    <>
                      {t.common.aptShort}{' '}
                      <bdi dir="ltr">
                        {formatApartmentCode(r.apartmentId, r.apartmentBlock, r.apartmentUnitNumber)}
                      </bdi>
                    </>
                  ) : (
                    t.serviceDesk.locations[r.locationArea]
                  ),
              },
              {
                key: 'title',
                header: t.serviceDesk.management.colTitle,
                cellClassName: 'font-semibold text-primary',
                render: (r) => r.title,
              },
              {
                key: 'category',
                header: t.serviceDesk.management.colCategory,
                cellClassName: 'text-on-surface-muted',
                render: (r) => t.serviceDesk.categories[r.category],
              },
              {
                key: 'priority',
                header: t.serviceDesk.management.colPriority,
                render: (r) => <ServiceDeskPriorityLabel priority={r.priority} />,
              },
              {
                key: 'assignee',
                header: t.serviceDesk.management.colAssignee,
                cellClassName: 'text-on-surface',
                render: (r) => r.assignedName ?? t.serviceDesk.resident.unassignedLabel,
              },
              {
                key: 'status',
                header: t.serviceDesk.management.colStatus,
                render: (r) => <ServiceDeskStatusLabel status={r.status} />,
              },
            ]}
            renderMobileCard={(r) => (
              <div className="space-y-2 text-xs min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-secondary tabular-nums">
                    <bdi dir="ltr">{r.requestCode}</bdi>
                  </span>
                  <ServiceDeskStatusLabel status={r.status} />
                </div>
                <div className="text-sm font-bold text-primary break-words">{r.title}</div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-on-surface-muted">
                  <span>
                    {r.apartmentId ? (
                      <>
                        {t.common.aptShort}{' '}
                        <bdi dir="ltr">
                          {formatApartmentCode(r.apartmentId, r.apartmentBlock, r.apartmentUnitNumber)}
                        </bdi>
                      </>
                    ) : (
                      t.serviceDesk.locations[r.locationArea]
                    )}{' '}
                    · {t.serviceDesk.categories[r.category]}
                  </span>
                  <ServiceDeskPriorityLabel priority={r.priority} />
                </div>
                <div className="text-[11px] text-on-surface-muted truncate">
                  {r.assignedName ?? t.serviceDesk.resident.unassignedLabel}
                </div>
              </div>
            )}
          />
        </div>
      )}
    </div>
  );
}
