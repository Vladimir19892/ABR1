import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Globe,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Users,
  Wrench,
} from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { getOperationalFeed } from '../../services/serviceDeskApi';
import { useAbr1 } from '../../store/abr1Store';
import {
  ServiceDeskCategory,
  ServiceDeskFeedItem,
  ServiceDeskLocationArea,
  ServiceDeskStatus,
} from '../../types/abr1';
import { formatApartmentCode } from '../../utils/formatters';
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

const STATUSES: ServiceDeskStatus[] = [
  'NEW',
  'ACCEPTED',
  'IN_PROGRESS',
  'WAITING',
  'RESOLVED',
  'CLOSED',
  'CANCELLED',
];

export function MyRequests() {
  const {
    serviceDeskRequests,
    serviceDeskLoading,
    serviceDeskError,
    hasServiceDeskAccess,
    refreshServiceDeskRequests,
    handleApiUnauthorized,
    setResidentRoute,
    setSelectedRequestId,
  } = useAbr1();

  const { t, formatDateTime } = useTranslation();

  const [tab, setTab] = useState<'my' | 'feed'>('my');
  const [statusFilter, setStatusFilter] = useState<ServiceDeskStatus | ''>('');
  const [categoryFilter, setCategoryFilter] = useState<ServiceDeskCategory | ''>('');
  const [blockFilter, setBlockFilter] = useState<'A' | 'B' | 'COMMON' | ''>('');
  const [searchQuery, setSearchQuery] = useState('');

  const [feedItems, setFeedItems] = useState<ServiceDeskFeedItem[]>([]);
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);

  const loadFeed = async (category: ServiceDeskCategory | '', block: 'A' | 'B' | 'COMMON' | '') => {
    setFeedLoading(true);
    setFeedError(null);
    const res = await getOperationalFeed({ category, block });
    if (!res.ok) {
      if (res.status === 401) {
        setFeedLoading(false);
        handleApiUnauthorized();
        return;
      }
      setFeedError(res.message || t.serviceDesk.resident.loadError);
      setFeedLoading(false);
      return;
    }
    setFeedItems(res.data.items);
    setFeedLoading(false);
  };

  useEffect(() => {
    if (tab === 'feed' && hasServiceDeskAccess) {
      void loadFeed(categoryFilter, blockFilter);
    }
  }, [tab, categoryFilter, blockFilter, hasServiceDeskAccess]);

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return serviceDeskRequests.filter((r) => {
      if (statusFilter && r.status !== statusFilter) return false;
      if (categoryFilter && r.category !== categoryFilter) return false;
      if (blockFilter && r.block !== blockFilter) return false;
      if (!q) return true;
      return (
        r.requestCode.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        (r.apartmentId ?? '').toLowerCase().includes(q) ||
        (r.apartmentId
          ? formatApartmentCode(r.apartmentId, r.apartmentBlock, r.apartmentUnitNumber).toLowerCase().includes(q)
          : false) ||
        (r.locationDetail ?? '').toLowerCase().includes(q)
      );
    });
  }, [serviceDeskRequests, statusFilter, categoryFilter, blockFilter, searchQuery]);

  const localizeLoc = (area: string): string => {
    const dict = t.serviceDesk.locations as Record<string, string>;
    return dict[area] ?? area;
  };

  const localizeBlock = (block: 'A' | 'B' | 'COMMON' | null): string => {
    if (block === 'A') return t.serviceDesk.locations.blockA;
    if (block === 'B') return t.serviceDesk.locations.blockB;
    return t.serviceDesk.locations.common;
  };

  if (!hasServiceDeskAccess) {
    return (
      <div className="bg-surface-card border border-outline rounded-2xl p-8 text-center max-w-lg mx-auto my-8">
        <ShieldAlert className="w-8 h-8 text-danger mx-auto mb-3" />
        <h2 className="text-base font-bold text-primary">{t.serviceDesk.management.noDeskAccessTitle}</h2>
        <p className="text-xs text-on-surface-muted mt-1.5 leading-relaxed">
          {t.serviceDesk.management.noDeskAccessBody}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="abr1-page-title font-bold text-primary">{t.serviceDesk.resident.title}</h1>
          <p className="text-xs text-on-surface-muted mt-0.5">{t.serviceDesk.resident.subtitle}</p>
        </div>

        <button
          type="button"
          onClick={() => setResidentRoute('create-request')}
          className="self-start px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer shrink-0 abr1-touch-chip"
        >
          <Plus className="w-4 h-4" />
          {t.serviceDesk.resident.createBtn}
        </button>
      </div>

      {/* Tabs + Filters */}
      <div className="bg-surface-card border border-outline rounded-2xl p-4 space-y-3 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setTab('my')}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer abr1-touch-chip ${
                tab === 'my'
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface border border-outline text-on-surface-muted hover:text-primary'
              }`}
            >
              <Lock className="w-3.5 h-3.5 shrink-0" />
              {t.serviceDesk.resident.tabMyRequests}
            </button>
            <button
              type="button"
              onClick={() => setTab('feed')}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer abr1-touch-chip ${
                tab === 'feed'
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface border border-outline text-on-surface-muted hover:text-primary'
              }`}
            >
              <Globe className="w-3.5 h-3.5 shrink-0" />
              {t.serviceDesk.resident.tabOperationalFeed}
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              if (tab === 'my') {
                void refreshServiceDeskRequests();
              } else {
                void loadFeed(categoryFilter, blockFilter);
              }
            }}
            className="px-3 py-1.5 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer shrink-0 abr1-touch-chip"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${(serviceDeskLoading || feedLoading) ? 'animate-spin' : ''}`} />
            {t.serviceDesk.resident.retryBtn}
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 flex-wrap min-w-0">
          {tab === 'my' && (
            <div className="relative w-full sm:flex-1 min-w-0 sm:min-w-[200px]">
              <Search className="w-4 h-4 text-on-surface-muted absolute start-3 top-3 md:top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.serviceDesk.resident.searchPlaceholder}
                className="w-full min-w-0 ps-9 pe-3 py-2 rounded-xl border border-outline bg-surface text-xs sm:text-sm text-primary focus:outline-none focus:border-accent abr1-touch-chip"
              />
            </div>
          )}

          {tab === 'my' && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as ServiceDeskStatus | '')}
              className="w-full sm:w-auto min-w-0 max-w-full px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary abr1-touch-chip"
            >
              <option value="">{t.serviceDesk.resident.filterAllStatuses}</option>
              {STATUSES.map((st) => (
                <option key={st} value={st}>
                  {t.serviceDesk.statuses[st]}
                </option>
              ))}
            </select>
          )}

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as ServiceDeskCategory | '')}
            className="w-full sm:w-auto min-w-0 max-w-full px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary abr1-touch-chip"
          >
            <option value="">{t.serviceDesk.resident.filterAllCategories}</option>
            {CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {t.serviceDesk.categories[cat]}
              </option>
            ))}
          </select>

          <select
            value={blockFilter}
            onChange={(e) => setBlockFilter(e.target.value as 'A' | 'B' | 'COMMON' | '')}
            className="w-full sm:w-auto min-w-0 max-w-full px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary abr1-touch-chip"
          >
            <option value="">{t.serviceDesk.resident.filterAllBlocks}</option>
            <option value="A">{t.serviceDesk.locations.blockA}</option>
            <option value="B">{t.serviceDesk.locations.blockB}</option>
            <option value="COMMON">{t.serviceDesk.locations.common}</option>
          </select>
        </div>
      </div>

      {/* Tab 1: My Private & Shared Requests */}
      {tab === 'my' && (
        <>
          {serviceDeskLoading && serviceDeskRequests.length === 0 ? (
            <div className="bg-surface-card border border-outline rounded-2xl p-8 text-center text-xs text-on-surface-muted">
              {t.serviceDesk.resident.loading}
            </div>
          ) : serviceDeskError ? (
            <div className="bg-danger-surface/60 border border-danger/30 rounded-2xl p-6 text-center space-y-3">
              <AlertCircle className="w-6 h-6 text-danger mx-auto" />
              <div className="text-sm font-bold text-primary">{t.serviceDesk.resident.loadError}</div>
              <div className="text-xs text-on-surface-muted">{serviceDeskError}</div>
              <button
                type="button"
                onClick={() => void refreshServiceDeskRequests()}
                className="px-4 py-2 rounded-xl bg-primary text-on-primary text-xs font-semibold cursor-pointer"
              >
                {t.serviceDesk.resident.retryBtn}
              </button>
            </div>
          ) : filteredRequests.length === 0 ? (
            <div className="bg-surface-card border border-outline rounded-2xl p-10 text-center">
              <Wrench className="w-8 h-8 text-on-surface-muted mx-auto mb-2" />
              <div className="text-sm font-bold text-primary">{t.serviceDesk.resident.myEmptyTitle}</div>
              <p className="text-xs text-on-surface-muted mt-1">{t.serviceDesk.resident.myEmptySub}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 min-w-0">
              {filteredRequests.map((req) => (
                <button
                  key={req.id}
                  type="button"
                  onClick={() => {
                    setSelectedRequestId(req.id);
                    setResidentRoute('request-details');
                  }}
                  className="bg-surface-card border border-outline hover:border-secondary rounded-2xl p-4 text-start transition-colors cursor-pointer flex flex-col justify-between gap-3 min-w-0 w-full"
                >
                  <div className="min-w-0 w-full">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <span className="text-xs font-bold text-secondary tabular-nums">
                        <bdi dir="ltr">{req.requestCode}</bdi>
                      </span>
                      <ServiceDeskStatusLabel status={req.status} />
                    </div>

                    <h2 className="text-sm sm:text-base font-bold text-primary mt-2 line-clamp-1 break-words">
                      {req.title}
                    </h2>
                    <p className="text-xs text-on-surface-muted mt-1 line-clamp-2 leading-relaxed break-words">
                      {req.description}
                    </p>

                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      {!req.permissions.isAuthor && req.permissions.isParticipant && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-accent-surface text-secondary text-[11px] font-semibold">
                          <Users className="w-3 h-3" />
                          {t.serviceDesk.resident.sharedParticipantBadge}
                        </span>
                      )}
                      {req.isSensitive && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-warning-surface text-warning-text text-[11px] font-semibold">
                          <Lock className="w-3 h-3" />
                          {t.serviceDesk.resident.sensitiveBadge}
                        </span>
                      )}
                      {req.visibilityScope === 'COMPLEX_OPERATIONAL_FEED' && !req.isSensitive && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-success-surface text-success text-[11px] font-semibold">
                          <Globe className="w-3 h-3" />
                          {t.serviceDesk.resident.publicFeedBadge}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-outline flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-muted tabular-nums">
                    <div className="flex flex-wrap items-center gap-2">
                      <span>{t.serviceDesk.categories[req.category]}</span>
                      <span>·</span>
                      <span>
                        {req.apartmentId ? (
                          <>
                            {t.common.aptShort}{' '}
                            <bdi dir="ltr">
                              {formatApartmentCode(req.apartmentId, req.apartmentBlock, req.apartmentUnitNumber)}
                            </bdi>
                          </>
                        ) : (
                          localizeLoc(req.locationArea as ServiceDeskLocationArea)
                        )}
                      </span>
                      <span>·</span>
                      <ServiceDeskPriorityLabel priority={req.priority} />
                    </div>
                    <span className="text-[11px]">
                      {req.assignedName
                        ? `${t.serviceDesk.resident.assignedPrefix} ${req.assignedName}`
                        : formatDateTime(req.createdAt)}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {/* Tab 2: Anonymized Complex Operational Feed */}
      {tab === 'feed' && (
        <div className="space-y-4">
          <div className="bg-accent-surface/50 border border-outline rounded-2xl p-4 flex items-start gap-3">
            <Globe className="w-5 h-5 text-secondary shrink-0 mt-0.5" />
            <div>
              <h2 className="text-xs sm:text-sm font-bold text-primary">
                {t.serviceDesk.resident.feedNoticeTitle}
              </h2>
              <p className="text-xs text-on-surface-muted mt-1 leading-relaxed">
                {t.serviceDesk.resident.feedNoticeBody}
              </p>
            </div>
          </div>

          {feedLoading ? (
            <div className="bg-surface-card border border-outline rounded-2xl p-8 text-center text-xs text-on-surface-muted">
              {t.serviceDesk.resident.loading}
            </div>
          ) : feedError ? (
            <div className="bg-danger-surface/60 border border-danger/30 rounded-2xl p-6 text-center space-y-2">
              <div className="text-sm font-bold text-primary">{t.serviceDesk.resident.loadError}</div>
              <div className="text-xs text-on-surface-muted">{feedError}</div>
            </div>
          ) : feedItems.length === 0 ? (
            <div className="bg-surface-card border border-outline rounded-2xl p-10 text-center">
              <Globe className="w-8 h-8 text-on-surface-muted mx-auto mb-2" />
              <div className="text-sm font-bold text-primary">{t.serviceDesk.resident.feedEmptyTitle}</div>
              <p className="text-xs text-on-surface-muted mt-1">{t.serviceDesk.resident.feedEmptySub}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {feedItems.map((item) => (
                <article
                  key={item.requestCode}
                  className="bg-surface-card border border-outline rounded-2xl p-4 flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-bold text-secondary tabular-nums">
                        <bdi dir="ltr">{item.requestCode}</bdi>
                      </span>
                      <ServiceDeskStatusLabel status={item.status} />
                    </div>
                    <p className="text-sm font-semibold text-primary mt-2 leading-relaxed">
                      {item.publicSummary}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-outline flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-muted tabular-nums">
                    <div className="flex flex-wrap items-center gap-2">
                      <span>{t.serviceDesk.categories[item.category]}</span>
                      <span>·</span>
                      <span>{localizeBlock(item.block)}</span>
                      <span>·</span>
                      <span>{localizeLoc(item.locationArea)}</span>
                    </div>
                    <span className="text-[11px]">{formatDateTime(item.updatedAt)}</span>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
