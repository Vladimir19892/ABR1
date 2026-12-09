import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRightLeft,
  CreditCard,
  Download,
  Edit3,
  FileText,
  History,
  Loader2,
  Plus,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import {
  getAdminApartmentDetail,
  linkAdminPersonApartment,
  listAdminApartments,
  listAdminPeople,
  setAdminFinanceAccess,
  transferAdminApartmentLink,
  unlinkAdminPersonApartment,
  updateAdminApartment,
  updateAdminApartmentOccupancy,
  updateAdminApartmentUnit,
  updateAdminPersonApartment,
  type AdminApartmentAuditEvent,
  type AdminApartmentDetailResponse,
  type AdminApartmentOption,
  type AdminApartmentPersonLink,
  type AdminPersonRecord,
} from '../../services/adminApi';
import { downloadDocumentFileBlob } from '../../services/commsApi';
import {
  createFinanceIdempotencyKey,
  getFinanceApartmentDetail,
  getFinanceApartments,
  recordFinancePayment,
  reverseFinancePayment,
  voidFinanceCharge,
} from '../../services/financeApi';
import { useAbr1 } from '../../store/abr1Store';
import {
  APARTMENT_OCCUPANCY_STATUSES,
  type ApartmentOccupancyStatus,
  type ApartmentRelationshipType,
  type FinanceApartmentDetailResponse,
  type FinanceApartmentLedgerRow,
  type FinanceApartmentSummaryItem,
  type FinanceCurrency,
  type FinancePaymentMethod,
  type LiveDocumentItem,
  type OccupancyStatus,
} from '../../types/abr1';
import { AdaptiveDataView } from '../common/AdaptiveDataView';
import { Modal } from '../common/Modal';
import { ServiceDeskStatusLabel } from '../common/StatusLabel';
import {
  formatApartmentCode,
  formatFileBytes,
  getCurrentPeriodKey,
  getInitialFxRateInput,
} from '../../utils/formatters';

const LEGACY_OCCUPANCY_OPTIONS: OccupancyStatus[] = [
  'Проживает собственник',
  'Сдана в аренду',
  'Свободна',
];

const ALL_RELATIONSHIP_TYPES: ApartmentRelationshipType[] = [
  'owner',
  'co_owner',
  'tenant',
  'family_member',
  'authorized_representative',
];

const DEMO_PAYMENT_METHODS = ['Банковский перевод', 'Наличные'] as const;
const API_CURRENCIES: FinanceCurrency[] = ['TRY', 'USD', 'EUR', 'GBP'];
const API_METHODS: FinancePaymentMethod[] = ['bank_transfer', 'cash', 'card', 'other'];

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
  return `${map.year ?? '2026'}-${map.month ?? '12'}-${map.day ?? '06'}`;
}

function computeTryPreview(amountStr: string, currency: FinanceCurrency, rateStr: string): number | null {
  const amt = Number(amountStr.replace(',', '.').trim());
  if (!Number.isFinite(amt) || amt <= 0) return null;
  if (currency === 'TRY') return Math.round(amt * 100) / 100;
  const rate = Number(rateStr.replace(',', '.').trim());
  if (!Number.isFinite(rate) || rate <= 0) return null;
  return Math.round(amt * rate * 100) / 100;
}

function mapLegacyOccupancy(legacy: OccupancyStatus | undefined): ApartmentOccupancyStatus {
  if (legacy === 'Проживает собственник') return 'owner_occupied';
  if (legacy === 'Сдана в аренду') return 'rented';
  if (legacy === 'Свободна') return 'vacant';
  return 'unknown';
}

function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(iso.trim());
  return m ? m[1] : '';
}

export function ApartmentDetails() {
  const {
    apartments,
    authUser,
    financeVersion,
    bumpFinanceVersion,
    handleApiUnauthorized,
    selectedAdminApartmentId,
    transactions,
    people,
    serviceDeskRequests,
    hasServiceDeskAccess,
    documents,
    liveDocuments,
    documentsLoading,
    documentsError,
    refreshDocuments,
    setManagementRoute,
    setSelectedRequestId,
    updateApartmentOccupancy,
    recordPayment,
    showToast,
  } = useAbr1();

  const {
    lang,
    t,
    format,
    formatMoney,
    formatMinorMoney,
    formatRate,
    formatDate,
    formatDateTime,
    formatMonthYear,
    formatNumber,
    tDomain,
    localizeTx,
    localizeDoc,
  } = useTranslation();

  const isManager = Boolean(authUser?.roles.includes('MANAGER'));
  const isFinanceStaff = Boolean(
    authUser && (authUser.roles.includes('MANAGER') || authUser.roles.includes('ACCOUNTANT'))
  );

  const targetAptId = selectedAdminApartmentId || apartments[0]?.id || 'A-1';
  const legacyApt = useMemo(
    () => apartments.find((a) => a.id === targetAptId) ?? null,
    [apartments, targetAptId]
  );

  const [d1Detail, setD1Detail] = useState<AdminApartmentDetailResponse | null>(null);
  const [d1Loading, setD1Loading] = useState<boolean>(isManager);
  const [d1Error, setD1Error] = useState<string | null>(null);

  const [financeDetail, setFinanceDetail] = useState<FinanceApartmentDetailResponse | null>(null);
  const [financeAptSummary, setFinanceAptSummary] = useState<FinanceApartmentSummaryItem | null>(null);
  const [financeLoading, setFinanceLoading] = useState<boolean>(isFinanceStaff);
  const [financeError, setFinanceError] = useState<string | null>(null);

  const [tab, setTab] = useState<'overview' | 'finance' | 'people' | 'requests' | 'docs' | 'history'>('overview');

  // Occupancy Modal State
  const [editOccOpen, setEditOccOpen] = useState(false);
  const [d1OccValue, setD1OccValue] = useState<ApartmentOccupancyStatus>('unknown');
  const [legacyOccValue, setLegacyOccValue] = useState<OccupancyStatus>('Свободна');
  const [occSubmitting, setOccSubmitting] = useState(false);
  const [occError, setOccError] = useState<string | null>(null);

  // Edit Parameters Modal State (MANAGER)
  const [editParamsOpen, setEditParamsOpen] = useState(false);
  const [paramFloor, setParamFloor] = useState('');
  const [paramLayout, setParamLayout] = useState('');
  const [paramOcc, setParamOcc] = useState<ApartmentOccupancyStatus>('unknown');
  const [paramsSubmitting, setParamsSubmitting] = useState(false);
  const [paramsError, setParamsError] = useState<string | null>(null);

  // Protected Unit Change Modal State (MANAGER)
  const [editUnitOpen, setEditUnitOpen] = useState(false);
  const [unitBlock, setUnitBlock] = useState<'A' | 'B'>('A');
  const [unitNumberInput, setUnitNumberInput] = useState('1');
  const [unitReason, setUnitReason] = useState('');
  const [unitSubmitting, setUnitSubmitting] = useState(false);
  const [unitError, setUnitError] = useState<string | null>(null);

  // Add / Edit Relationship Modal State (MANAGER)
  const [adminPeopleOptions, setAdminPeopleOptions] = useState<AdminPersonRecord[]>([]);
  const [peopleOptionsLoaded, setPeopleOptionsLoaded] = useState(false);
  const [relModalMode, setRelModalMode] = useState<'add' | 'edit' | null>(null);
  const [editingRel, setEditingRel] = useState<AdminApartmentPersonLink | null>(null);
  const [relPersonId, setRelPersonId] = useState('');
  const [relType, setRelType] = useState<ApartmentRelationshipType>('owner');
  const [relPrimary, setRelPrimary] = useState(false);
  const [relFinance, setRelFinance] = useState(false);
  const [relValidFrom, setRelValidFrom] = useState(() => getIstanbulTodayIsoClient());
  const [relValidTo, setRelValidTo] = useState('');
  const [relSubmitting, setRelSubmitting] = useState(false);
  const [relModalError, setRelModalError] = useState<string | null>(null);
  const [relRowBusyKey, setRelRowBusyKey] = useState<string | null>(null);
  const [relRowError, setRelRowError] = useState<string | null>(null);

  // Transfer Relationship Modal State (MANAGER)
  const [adminApartmentsOptions, setAdminApartmentsOptions] = useState<AdminApartmentOption[]>([]);
  const [aptsOptionsLoaded, setAptsOptionsLoaded] = useState(false);
  const [transferRel, setTransferRel] = useState<AdminApartmentPersonLink | null>(null);
  const [transferTargetAptId, setTransferTargetAptId] = useState('');
  const [transferRelType, setTransferRelType] = useState<ApartmentRelationshipType>('owner');
  const [transferPrimary, setTransferPrimary] = useState(false);
  const [transferFinance, setTransferFinance] = useState(false);
  const [transferDate, setTransferDate] = useState(() => getIstanbulTodayIsoClient());
  const [transferReason, setTransferReason] = useState('');
  const [transferSourceOcc, setTransferSourceOcc] = useState<'' | ApartmentOccupancyStatus>('');
  const [transferTargetOcc, setTransferTargetOcc] = useState<'' | ApartmentOccupancyStatus>('');
  const [transferSubmitting, setTransferSubmitting] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);
  const [docDownloadId, setDocDownloadId] = useState<string | null>(null);

  // Payment Modal State
  const [payOpen, setPayOpen] = useState(false);
  const [payAmount, setPayAmount] = useState('2400');
  const [payCurrency, setPayCurrency] = useState<FinanceCurrency>('TRY');
  const [payExchangeRate, setPayExchangeRate] = useState('');
  const [payFxRateDate, setPayFxRateDate] = useState<string>(() => getIstanbulTodayIsoClient());
  const [payDate, setPayDate] = useState<string>(() => getIstanbulTodayIsoClient());
  const [payPeriodKey, setPayPeriodKey] = useState<string>(() => getCurrentPeriodKey());
  const [payApiMethod, setPayApiMethod] = useState<FinancePaymentMethod>('bank_transfer');
  const [payDemoMethod, setPayDemoMethod] = useState('Банковский перевод');
  const [payComment, setPayComment] = useState('');
  const [payIdemKey, setPayIdemKey] = useState<string>(() => createFinanceIdempotencyKey());
  const [paySubmitting, setPaySubmitting] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);

  // Void / Reverse Correction modal (MANAGER ONLY)
  const [correctionTarget, setCorrectionTarget] = useState<FinanceApartmentLedgerRow | null>(null);
  const [correctionReason, setCorrectionReason] = useState('');
  const [correctionIdemKey, setCorrectionIdemKey] = useState<string>(() => createFinanceIdempotencyKey());
  const [correctionSubmitting, setCorrectionSubmitting] = useState(false);
  const [correctionError, setCorrectionError] = useState<string | null>(null);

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

  const mapAdminError = useCallback(
    (code: string | undefined, fallbackMessage?: string): string => {
      if (code && t.management.residents.errorCodes[code]) {
        return t.management.residents.errorCodes[code];
      }
      return fallbackMessage || t.management.residents.errorCodes.NETWORK_ERROR;
    },
    [t.management.residents.errorCodes]
  );

  const loadApartmentData = useCallback(async () => {
    if (!isManager) {
      setD1Loading(false);
      setD1Error(null);
      return;
    }
    setD1Loading(true);
    setD1Error(null);
    try {
      const res = await getAdminApartmentDetail(targetAptId);
      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setD1Detail(null);
        setD1Error(mapAdminError(res.code, res.message));
        return;
      }
      setD1Detail(res.data);
    } catch {
      setD1Error(t.management.aptDetails.peopleLoadError);
    } finally {
      setD1Loading(false);
    }
  }, [handleApiUnauthorized, isManager, mapAdminError, targetAptId, t.management.aptDetails.peopleLoadError]);

  const loadFinanceData = useCallback(async () => {
    if (!isFinanceStaff) {
      setFinanceLoading(false);
      setFinanceError(null);
      return;
    }
    setFinanceLoading(true);
    setFinanceError(null);
    try {
      const [detailRes, listRes] = await Promise.all([
        getFinanceApartmentDetail(targetAptId),
        getFinanceApartments(),
      ]);

      if (!detailRes.ok) {
        if (detailRes.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setFinanceError(detailRes.message || t.management.aptDetails.financeLoadError);
        return;
      }

      if (!listRes.ok && listRes.status === 401) {
        handleApiUnauthorized();
        return;
      }

      setFinanceDetail(detailRes.data);
      if (listRes.ok) {
        setFinanceAptSummary(
          listRes.data.apartments.find((a) => a.apartmentId === targetAptId) ?? null
        );
      }
    } catch {
      setFinanceError(t.management.aptDetails.financeLoadError);
    } finally {
      setFinanceLoading(false);
    }
  }, [targetAptId, handleApiUnauthorized, isFinanceStaff, t.management.aptDetails.financeLoadError]);

  useEffect(() => {
    void loadApartmentData();
  }, [loadApartmentData]);

  useEffect(() => {
    void loadFinanceData();
  }, [loadFinanceData, financeVersion]);

  const ensureAdminPeopleLoaded = useCallback(async () => {
    if (!isManager || peopleOptionsLoaded) return;
    try {
      const res = await listAdminPeople();
      if (res.ok) {
        setAdminPeopleOptions(res.data.people);
        setPeopleOptionsLoaded(true);
        if (res.data.people.length > 0 && !relPersonId) {
          setRelPersonId(res.data.people[0].personId);
        }
      }
    } catch {
      // handled on submit if missing
    }
  }, [isManager, peopleOptionsLoaded, relPersonId]);

  const ensureAdminApartmentsLoaded = useCallback(async (): Promise<AdminApartmentOption[]> => {
    if (!isManager) return [];
    if (aptsOptionsLoaded) return adminApartmentsOptions;
    try {
      const res = await listAdminApartments();
      if (res.ok) {
        setAdminApartmentsOptions(res.data.apartments);
        setAptsOptionsLoaded(true);
        return res.data.apartments;
      }
    } catch {
      // handled on submit if missing
    }
    return adminApartmentsOptions;
  }, [adminApartmentsOptions, aptsOptionsLoaded, isManager]);

  const d1Apartment = d1Detail?.apartment ?? null;
  const activeRelationships = d1Detail?.activeRelationships ?? [];
  const historicalRelationships = d1Detail?.historicalRelationships ?? [];
  const auditHistory = d1Detail?.auditHistory ?? [];

  const legacyUnitMatch = /^([ABab])-(\d{1,3})$/.exec(targetAptId);
  const displayBlock: 'A' | 'B' | null =
    d1Apartment?.block ??
    financeDetail?.apartment.block ??
    financeAptSummary?.block ??
    legacyApt?.block ??
    (legacyUnitMatch ? (legacyUnitMatch[1].toUpperCase() as 'A' | 'B') : null);

  const displayUnitNumber: number | null =
    d1Apartment?.unitNumber ??
    financeDetail?.apartment.unitNumber ??
    financeAptSummary?.unitNumber ??
    (legacyUnitMatch ? Number(legacyUnitMatch[2]) : null);

  const displayCode = formatApartmentCode(targetAptId, displayBlock, displayUnitNumber) || '—';

  const displayFloor: number | null =
    d1Apartment?.floor ?? financeDetail?.apartment.floor ?? legacyApt?.floor ?? null;
  const displayLayout: string =
    d1Apartment?.layout ?? financeDetail?.apartment.layout ?? legacyApt?.layout ?? '2+1';

  const displayOccupancyStatus: ApartmentOccupancyStatus =
    d1Apartment?.occupancyStatus ??
    financeDetail?.apartment.occupancyStatus ??
    financeAptSummary?.occupancyStatus ??
    mapLegacyOccupancy(legacyApt?.occupancy);

  const displayOccupancyLabel = d1Apartment || financeDetail || financeAptSummary
    ? t.management.apartments.occupancyLabels[displayOccupancyStatus]
    : tDomain('occupancy', legacyApt?.occupancy ?? 'Свободна');

  const d1Owners = activeRelationships.filter(
    (p) => p.relationshipType === 'owner' || p.relationshipType === 'co_owner'
  );
  const d1Occupants = activeRelationships.filter(
    (p) => p.relationshipType === 'tenant' || p.relationshipType === 'family_member'
  );

  const ownerDisplay = isManager
    ? d1Apartment
      ? d1Owners.length > 0
        ? d1Owners.map((p) => p.legalOriginalName).join(', ')
        : t.management.aptDetails.noLinkedOwner
      : financeAptSummary?.ownerName || t.management.aptDetails.noLinkedOwner
    : isFinanceStaff
    ? financeAptSummary?.ownerName || t.management.aptDetails.noLinkedOwner
    : legacyApt?.ownerName || t.management.aptDetails.noLinkedOwner;

  const residentDisplay = isManager
    ? d1Occupants.length > 0
      ? d1Occupants.map((p) => p.legalOriginalName).join(', ')
      : displayOccupancyStatus === 'vacant'
      ? t.management.apartments.occupancyLabels.vacant
      : d1Owners.length > 0
      ? ownerDisplay
      : t.management.aptDetails.noLinkedOwner
    : isFinanceStaff
    ? financeAptSummary?.occupantName || ownerDisplay
    : legacyApt?.tenantName === 'Пустует'
    ? tDomain('occupancy', 'Свободна')
    : legacyApt?.tenantName === 'Собственник'
    ? t.common.owner
    : legacyApt?.tenantName || t.management.aptDetails.noLinkedOwner;

  const aptTxs = transactions.filter((item) => item.apartmentId === targetAptId);
  const aptPeople = people.filter((p) => p.apartments.includes(targetAptId));
  const aptReqs = hasServiceDeskAccess
    ? serviceDeskRequests.filter((r) => r.apartmentId === targetAptId)
    : [];
  const aptDocs = documents.filter(
    (d) =>
      d.visibility === 'Все жильцы' ||
      d.visibility === 'Собственники' ||
      (displayBlock ? d.visibility === `Блок ${displayBlock}` : false)
  );
  const liveAptDocs = useMemo(
    () =>
      liveDocuments.filter(
        (d) =>
          d.visibility === 'all' ||
          d.visibility === 'owners' ||
          (displayBlock ? d.visibility === displayBlock : false) ||
          (isManager && d.visibility === 'management')
      ),
    [displayBlock, isManager, liveDocuments]
  );

  const handleDownloadLiveDoc = async (doc: LiveDocumentItem) => {
    setDocDownloadId(doc.id);
    try {
      const res = await downloadDocumentFileBlob(doc.id, true);
      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        showToast(res.message || t.documents.downloadFailed);
        return;
      }
      const objectUrl = URL.createObjectURL(res.blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = res.filename || doc.originalFilename || `${doc.title}.${doc.fileFormat.toLowerCase()}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
      showToast(
        format(t.documents.toastDownloaded, {
          title: doc.title,
          ext: doc.fileFormat.toLowerCase(),
        })
      );
    } finally {
      setDocDownloadId(null);
    }
  };

  const fallbackLedgerRows = (() => {
    const sorted = [...aptTxs].reverse();
    let running = 0;
    return sorted
      .map((tx) => {
        if (tx.kind === 'payment') {
          running -= tx.amount;
        } else {
          running += tx.amount;
        }
        return { ...tx, runningBalance: running };
      })
      .reverse();
  })();

  const financeApt = financeDetail?.apartment ?? null;
  const tariffDisplay = financeApt
    ? financeApt.defaultAidatKurus / 100
    : legacyApt?.monthlyAidat ?? 2400;
  const chargedYearDisplay = financeApt
    ? financeApt.chargedYearKurus / 100
    : legacyApt?.charged2026 ?? 0;
  const paidYearDisplay = financeApt
    ? financeApt.paidYearKurus / 100
    : legacyApt?.paid2026 ?? 0;
  const balanceDisplay = financeApt
    ? financeApt.balanceKurus / 100
    : legacyApt?.balance ?? 0;
  const paidThroughDisplay = financeApt
    ? financeApt.lastPaymentDate
      ? formatDate(financeApt.lastPaymentDate)
      : '—'
    : legacyApt?.paidThrough
    ? formatDate(legacyApt.paidThrough)
    : '—';

  const yearFormatted = formatNumber(2026, { useGrouping: false });
  const payTryPreview = useMemo(
    () => computeTryPreview(payAmount, payCurrency, payExchangeRate),
    [payAmount, payCurrency, payExchangeRate]
  );

  const openQuickPaymentModal = () => {
    setPayError(null);
    setPayIdemKey(createFinanceIdempotencyKey());
    if (financeApt && financeApt.defaultAidatKurus > 0) {
      setPayAmount(String(financeApt.defaultAidatKurus / 100));
    } else {
      setPayAmount(String(legacyApt?.monthlyAidat ?? 2400));
    }
    setPayOpen(true);
  };

  const handleSaveOccupancy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isManager) {
      updateApartmentOccupancy(targetAptId, legacyOccValue);
      setEditOccOpen(false);
      return;
    }

    setOccSubmitting(true);
    setOccError(null);
    try {
      const res = await updateAdminApartmentOccupancy(targetAptId, d1OccValue);
      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setOccError(mapAdminError(res.code, res.message));
        return;
      }
      setEditOccOpen(false);
      showToast(t.management.aptDetails.occupancySavedToast);
      await loadApartmentData();
      bumpFinanceVersion();
    } catch {
      setOccError(t.management.residents.errorCodes.NETWORK_ERROR);
    } finally {
      setOccSubmitting(false);
    }
  };

  const handleSaveParameters = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isManager) return;

    let floorVal: number | null = null;
    if (paramFloor.trim()) {
      const parsed = Number(paramFloor.trim());
      if (!Number.isInteger(parsed) || parsed < -5 || parsed > 100) {
        setParamsError(t.management.apartments.errorValidation);
        return;
      }
      floorVal = parsed;
    }

    setParamsSubmitting(true);
    setParamsError(null);
    try {
      const res = await updateAdminApartment(targetAptId, {
        floor: floorVal,
        layout: paramLayout.trim() || null,
        occupancyStatus: paramOcc,
      });
      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setParamsError(mapAdminError(res.code, res.message));
        return;
      }
      setEditParamsOpen(false);
      showToast(t.management.aptDetails.paramsSavedToast);
      await loadApartmentData();
      bumpFinanceVersion();
    } catch {
      setParamsError(t.management.residents.errorCodes.NETWORK_ERROR);
    } finally {
      setParamsSubmitting(false);
    }
  };

  const handleSaveUnitChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isManager) return;

    const unitNum = Number(unitNumberInput.trim());
    if (!Number.isInteger(unitNum) || unitNum < 1 || unitNum > 999) {
      setUnitError(t.management.apartments.errorValidation);
      return;
    }

    setUnitSubmitting(true);
    setUnitError(null);
    try {
      const res = await updateAdminApartmentUnit(targetAptId, {
        block: unitBlock,
        unitNumber: unitNum,
        reason: unitReason.trim() || undefined,
      });
      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setUnitError(mapAdminError(res.code, res.message));
        return;
      }
      const nextCode = formatApartmentCode(
        res.data.apartment.apartmentId,
        res.data.apartment.block,
        res.data.apartment.unitNumber
      );
      setEditUnitOpen(false);
      setUnitReason('');
      showToast(format(t.management.aptDetails.unitSavedToast, { code: nextCode }));
      await loadApartmentData();
      bumpFinanceVersion();
    } catch {
      setUnitError(t.management.residents.errorCodes.NETWORK_ERROR);
    } finally {
      setUnitSubmitting(false);
    }
  };

  const openAddRelationshipModal = () => {
    setRelModalError(null);
    setEditingRel(null);
    setRelType('owner');
    setRelPrimary(false);
    setRelFinance(false);
    setRelValidFrom(getIstanbulTodayIsoClient());
    setRelValidTo('');
    if (adminPeopleOptions.length > 0 && !relPersonId) {
      setRelPersonId(adminPeopleOptions[0].personId);
    }
    setRelModalMode('add');
    void ensureAdminPeopleLoaded();
  };

  const openEditRelationshipModal = (rel: AdminApartmentPersonLink) => {
    setRelModalError(null);
    setEditingRel(rel);
    setRelPersonId(rel.personId);
    setRelType(rel.relationshipType);
    setRelPrimary(rel.isPrimaryContact);
    setRelFinance(rel.canViewFinances);
    setRelValidFrom(toDateInputValue(rel.validFrom) || getIstanbulTodayIsoClient());
    setRelValidTo(toDateInputValue(rel.validTo));
    setRelModalMode('edit');
  };

  const handleSubmitRelationship = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isManager) return;

    setRelSubmitting(true);
    setRelModalError(null);
    try {
      if (relModalMode === 'add') {
        if (!relPersonId) {
          setRelModalError(t.management.residents.validationApartmentRequired);
          return;
        }
        const res = await linkAdminPersonApartment(relPersonId, {
          apartmentId: targetAptId,
          relationshipType: relType,
          isPrimaryContact: relPrimary,
          canViewFinances: relFinance,
          validFrom: relValidFrom || undefined,
          validTo: relValidTo || null,
        });
        if (!res.ok) {
          if (res.status === 401) {
            handleApiUnauthorized();
            return;
          }
          setRelModalError(mapAdminError(res.code, res.message));
          return;
        }
      } else if (relModalMode === 'edit' && editingRel) {
        const res = await updateAdminPersonApartment(editingRel.personId, editingRel.relationshipId, {
          relationshipType: relType,
          isPrimaryContact: relPrimary,
          canViewFinances: relFinance,
          validFrom: relValidFrom || undefined,
          validTo: relValidTo.trim() ? relValidTo.trim() : null,
        });
        if (!res.ok) {
          if (res.status === 401) {
            handleApiUnauthorized();
            return;
          }
          setRelModalError(mapAdminError(res.code, res.message));
          return;
        }
      }

      setRelModalMode(null);
      setEditingRel(null);
      showToast(t.management.aptDetails.relSavedToast);
      await loadApartmentData();
      bumpFinanceVersion();
    } catch {
      setRelModalError(t.management.residents.errorCodes.NETWORK_ERROR);
    } finally {
      setRelSubmitting(false);
    }
  };

  const handleEndRelationship = async (rel: AdminApartmentPersonLink) => {
    if (!isManager) return;
    setRelRowBusyKey(`end:${rel.relationshipId}`);
    setRelRowError(null);
    try {
      const res = await unlinkAdminPersonApartment(rel.personId, rel.relationshipId);
      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setRelRowError(mapAdminError(res.code, res.message));
        return;
      }
      showToast(t.management.aptDetails.relEndedToast);
      await loadApartmentData();
      bumpFinanceVersion();
    } catch {
      setRelRowError(t.management.residents.errorCodes.NETWORK_ERROR);
    } finally {
      setRelRowBusyKey(null);
    }
  };

  const handleToggleRelFinance = async (rel: AdminApartmentPersonLink) => {
    if (!isManager) return;
    setRelRowBusyKey(`fin:${rel.relationshipId}`);
    setRelRowError(null);
    try {
      const res = await setAdminFinanceAccess(
        targetAptId,
        rel.personId,
        !rel.canViewFinances,
        rel.relationshipId
      );
      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setRelRowError(mapAdminError(res.code, res.message));
        return;
      }
      showToast(t.management.residents.financeUpdatedToast);
      await loadApartmentData();
    } catch {
      setRelRowError(t.management.residents.errorCodes.NETWORK_ERROR);
    } finally {
      setRelRowBusyKey(null);
    }
  };

  const openTransferModal = async (rel: AdminApartmentPersonLink) => {
    setTransferError(null);
    setTransferRel(rel);
    setTransferRelType(rel.relationshipType);
    setTransferPrimary(rel.isPrimaryContact);
    setTransferFinance(rel.canViewFinances);
    setTransferDate(getIstanbulTodayIsoClient());
    setTransferReason('');
    setTransferSourceOcc('');
    setTransferTargetOcc('');
    const loadedApts = await ensureAdminApartmentsLoaded();
    const candidates = loadedApts.filter((a) => a.apartmentId !== targetAptId);
    setTransferTargetAptId(candidates[0]?.apartmentId ?? '');
  };

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isManager || !transferRel) return;
    if (!transferTargetAptId) {
      setTransferError(t.management.residents.validationApartmentRequired);
      return;
    }

    setTransferSubmitting(true);
    setTransferError(null);
    try {
      const res = await transferAdminApartmentLink({
        sourceRelationshipId: transferRel.relationshipId,
        targetApartmentId: transferTargetAptId,
        relationshipType: transferRelType,
        isPrimaryContact: transferPrimary,
        canViewFinances: transferFinance,
        transferDate: transferDate || undefined,
        reason: transferReason.trim() || undefined,
        sourceOccupancyStatus: transferSourceOcc || undefined,
        targetOccupancyStatus: transferTargetOcc || undefined,
      });
      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setTransferError(mapAdminError(res.code, res.message));
        return;
      }
      const nextCode = formatApartmentCode(
        res.data.targetApartmentId,
        res.data.block,
        res.data.unitNumber
      );
      setTransferRel(null);
      showToast(format(t.management.aptDetails.transferSavedToast, { target: nextCode }));
      await loadApartmentData();
      bumpFinanceVersion();
    } catch {
      setTransferError(t.management.residents.errorCodes.NETWORK_ERROR);
    } finally {
      setTransferSubmitting(false);
    }
  };

  const handleQuickPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFinanceStaff) {
      const amt = Number(payAmount);
      if (!amt || amt <= 0) return;
      recordPayment({
        apartmentId: targetAptId,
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
        apartmentId: targetAptId,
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
        if (res.code === 'FINANCE_CONFLICT') void loadFinanceData();
        setPayError(mapFinanceError(res.code, res.message));
        return;
      }

      setPayOpen(false);
      setPayComment('');
      setPayExchangeRate('');
      setPayFxRateDate(payDate);
      setPayCurrency('TRY');
      setPayIdemKey(createFinanceIdempotencyKey());
      showToast(
        format(t.management.finances.toasts.paymentSaved, {
          code: res.data.receiptCode,
          apt: displayCode,
        })
      );
      bumpFinanceVersion();
    } catch {
      setPayError(t.management.finances.errors.NETWORK_ERROR);
    } finally {
      setPaySubmitting(false);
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
      } else {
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

  const getApiRowOperationTitle = (row: FinanceApartmentLedgerRow) => {
    if (row.entryType === 'payment') {
      return `${t.management.finances.typePayment} · ${formatMonthYear(row.periodKey)}`;
    }
    if (row.kind === 'charge') {
      return `${t.management.finances.chargeKinds.monthly_aidat} · ${formatMonthYear(row.periodKey)}`;
    }
    return row.title;
  };

  const formatAuditMetadata = useCallback(
    (ev: AdminApartmentAuditEvent): string => {
      const m = ev.metadata ?? {};
      const parts: string[] = [];

      if (ev.action === 'admin.apartment.occupancy_updated') {
        const prev = m.previousOccupancyStatus as ApartmentOccupancyStatus | undefined;
        const next = m.occupancyStatus as ApartmentOccupancyStatus | undefined;
        if (prev && next) {
          const prevLbl = t.management.apartments.occupancyLabels[prev] ?? prev;
          const nextLbl = t.management.apartments.occupancyLabels[next] ?? next;
          parts.push(`${prevLbl} → ${nextLbl}`);
        }
      } else if (ev.action === 'admin.apartment.unit_changed') {
        const prevBlock = m.previousBlock as 'A' | 'B' | undefined;
        const prevUnit = typeof m.previousUnitNumber === 'number' ? m.previousUnitNumber : undefined;
        const nextBlock = (m.block ?? m.newBlock) as 'A' | 'B' | undefined;
        const nextUnit =
          typeof m.unitNumber === 'number'
            ? m.unitNumber
            : typeof m.newUnitNumber === 'number'
            ? m.newUnitNumber
            : undefined;
        if (prevBlock && prevUnit && nextBlock && nextUnit) {
          parts.push(
            `${formatApartmentCode(targetAptId, prevBlock, prevUnit)} → ${formatApartmentCode(
              targetAptId,
              nextBlock,
              nextUnit
            )}`
          );
        }
        if (typeof m.reason === 'string' && m.reason.trim()) {
          parts.push(m.reason.trim());
        }
      } else if (ev.action === 'admin.apartment.updated') {
        const prevVals = (m.previousValues as Record<string, unknown> | undefined) ?? {};
        const nextVals = (m.newValues as Record<string, unknown> | undefined) ?? {};
        const prevFloor = prevVals.floor !== undefined ? prevVals.floor : m.previousFloor;
        const nextFloor = nextVals.floor !== undefined ? nextVals.floor : m.floor;
        if (prevFloor !== nextFloor) {
          parts.push(
            `${t.management.aptDetails.floorLabel}: ${String(prevFloor ?? '—')} → ${String(
              nextFloor ?? '—'
            )}`
          );
        }
        const prevLayout = prevVals.layout !== undefined ? prevVals.layout : m.previousLayout;
        const nextLayout = nextVals.layout !== undefined ? nextVals.layout : m.layout;
        if (prevLayout !== nextLayout) {
          parts.push(
            `${t.management.aptDetails.layoutLabel}: ${String(prevLayout ?? '—')} → ${String(
              nextLayout ?? '—'
            )}`
          );
        }
        if (m.previousOccupancyStatus && m.occupancyStatus && m.previousOccupancyStatus !== m.occupancyStatus) {
          const prevLbl =
            t.management.apartments.occupancyLabels[m.previousOccupancyStatus as ApartmentOccupancyStatus] ??
            String(m.previousOccupancyStatus);
          const nextLbl =
            t.management.apartments.occupancyLabels[m.occupancyStatus as ApartmentOccupancyStatus] ??
            String(m.occupancyStatus);
          parts.push(`${prevLbl} → ${nextLbl}`);
        }
      } else if (ev.action === 'admin.apartment.created') {
        const blk = m.block as 'A' | 'B' | undefined;
        const unit = typeof m.unitNumber === 'number' ? m.unitNumber : undefined;
        if (blk && unit) {
          parts.push(formatApartmentCode(targetAptId, blk, unit));
        }
        if (typeof m.layout === 'string' && m.layout) parts.push(m.layout);
      } else if (
        ev.action === 'admin.apartment_relationship.created' ||
        ev.action === 'admin.apartment_relationship.updated' ||
        ev.action === 'admin.apartment_relationship.ended'
      ) {
        const prevObj = (m.previous as Record<string, unknown> | undefined) ?? {};
        const nextObj = (m.next as Record<string, unknown> | undefined) ?? {};
        const prevRelT = prevObj.relationshipType as ApartmentRelationshipType | undefined;
        const nextRelT = (nextObj.relationshipType ?? m.newRelationshipType ?? m.relationshipType) as
          | ApartmentRelationshipType
          | undefined;
        if (prevRelT && nextRelT && prevRelT !== nextRelT) {
          parts.push(
            `${t.management.residents.relationshipLabels[prevRelT] ?? prevRelT} → ${
              t.management.residents.relationshipLabels[nextRelT] ?? nextRelT
            }`
          );
        } else if (nextRelT && t.management.residents.relationshipLabels[nextRelT]) {
          parts.push(t.management.residents.relationshipLabels[nextRelT]);
        }
        const vFrom = (nextObj.validFrom ?? m.validFrom) as string | undefined;
        const vTo = (nextObj.validTo ?? m.validTo) as string | undefined;
        if (typeof vFrom === 'string') {
          parts.push(formatDate(vFrom));
        }
        if (typeof vTo === 'string') {
          parts.push(`→ ${formatDate(vTo)}`);
        }
      } else if (ev.action === 'admin.apartment_relationship.transferred') {
        const srcCode =
          typeof m.sourceFormattedCode === 'string'
            ? m.sourceFormattedCode
            : typeof m.sourceApartmentId === 'string'
            ? formatApartmentCode(m.sourceApartmentId)
            : '';
        const tgtCode =
          typeof m.targetFormattedCode === 'string'
            ? m.targetFormattedCode
            : typeof m.targetApartmentId === 'string'
            ? formatApartmentCode(m.targetApartmentId)
            : '';
        if (srcCode && tgtCode) {
          parts.push(`${srcCode} → ${tgtCode}`);
        }
        const relT = m.relationshipType as ApartmentRelationshipType | undefined;
        if (relT && t.management.residents.relationshipLabels[relT]) {
          parts.push(t.management.residents.relationshipLabels[relT]);
        }
        if (typeof m.reason === 'string' && m.reason.trim()) {
          parts.push(m.reason.trim());
        }
      } else if (
        ev.action === 'admin.finance_access.granted' ||
        ev.action === 'admin.finance_access.revoked'
      ) {
        parts.push(
          m.canViewFinances
            ? t.management.residents.financeAllowed
            : t.management.residents.financeRestricted
        );
      }

      return parts.join(' · ');
    },
    [formatDate, t, targetAptId]
  );

  const combinedHistoryRelationships = useMemo(() => {
    const all = [...activeRelationships, ...historicalRelationships];
    return all.sort((a, b) => {
      const aActive = a.isActive ? 1 : 0;
      const bActive = b.isActive ? 1 : 0;
      if (aActive !== bActive) return bActive - aActive;
      return (b.validFrom || '').localeCompare(a.validFrom || '');
    });
  }, [activeRelationships, historicalRelationships]);

  if (isManager && !d1Loading && d1Error && !d1Apartment && !legacyApt) {
    return (
      <div className="space-y-4 min-w-0" data-testid="apartment-details-root">
        <button
          type="button"
          onClick={() => setManagementRoute('apartments')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-secondary hover:text-primary cursor-pointer min-h-[44px]"
        >
          <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
          {t.management.aptDetails.backToList}
        </button>
        <div className="bg-surface-card border border-outline rounded-2xl p-6 space-y-2">
          <div className="text-sm font-bold text-primary">{t.management.aptDetails.notFoundTitle}</div>
          <p className="text-xs text-on-surface-muted">{d1Error || t.management.aptDetails.notFoundBody}</p>
        </div>
      </div>
    );
  }

  const renderRelationshipRow = (p: AdminApartmentPersonLink) => {
    const finBusy = relRowBusyKey === `fin:${p.relationshipId}`;
    const endBusy = relRowBusyKey === `end:${p.relationshipId}`;
    return (
      <div
        key={p.relationshipId}
        className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs min-w-0"
        data-testid={`apt-person-row-${p.relationshipId}`}
      >
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-primary text-sm break-words">{p.legalOriginalName}</span>
            <span className="px-2 py-0.5 rounded bg-surface border border-outline text-[11px] font-semibold text-primary">
              {t.management.residents.relationshipLabels[p.relationshipType]}
            </span>
            {p.isPrimaryContact && (
              <span className="px-2 py-0.5 rounded bg-accent-surface text-accent text-[11px] font-semibold">
                {t.management.aptDetails.primaryBadge}
              </span>
            )}
            <span
              className={`text-[11px] font-semibold ${
                p.status === 'active'
                  ? 'text-success'
                  : p.status === 'suspended'
                  ? 'text-danger'
                  : 'text-warning-text'
              }`}
            >
              {t.management.residents.statusLabels[p.status]}
            </span>
          </div>
          <div className="text-on-surface-muted break-words">
            <span className={p.canViewFinances ? 'text-accent font-semibold' : ''}>
              {p.canViewFinances
                ? t.management.aptDetails.financeBadgeOn
                : t.management.aptDetails.financeBadgeOff}
            </span>
            {p.validFrom && (
              <>
                {' · '}
                {format(t.management.residents.sinceLabel, { date: formatDate(p.validFrom) })}
              </>
            )}
          </div>
          <div className="text-[11px] text-on-surface-muted break-all">
            <bdi dir="ltr">{p.phone || t.management.residents.noPhone}</bdi>
            {' · '}
            <bdi dir="ltr">{p.email || t.management.residents.noEmail}</bdi>
          </div>
        </div>

        {isManager && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={Boolean(relRowBusyKey)}
              onClick={() => void handleToggleRelFinance(p)}
              data-testid={`apt-toggle-finance-${p.relationshipId}`}
              className="px-2.5 py-2 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-[11px] font-semibold text-primary cursor-pointer disabled:opacity-50 min-h-[38px]"
            >
              {finBusy ? t.management.residents.savingLabel : t.management.residents.toggleFinanceBtn}
            </button>
            <button
              type="button"
              disabled={Boolean(relRowBusyKey)}
              onClick={() => void openTransferModal(p)}
              data-testid={`apt-transfer-rel-${p.relationshipId}`}
              className="px-2.5 py-2 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-[11px] font-semibold text-primary inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 min-h-[38px]"
            >
              <ArrowRightLeft className="w-3 h-3" />
              <span>{t.management.aptDetails.transferRelBtn}</span>
            </button>
            <button
              type="button"
              disabled={Boolean(relRowBusyKey)}
              onClick={() => openEditRelationshipModal(p)}
              data-testid={`apt-edit-rel-${p.relationshipId}`}
              className="px-2.5 py-2 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-[11px] font-semibold text-primary inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 min-h-[38px]"
            >
              <Edit3 className="w-3 h-3" />
              <span>{t.management.aptDetails.editRelBtn}</span>
            </button>
            <button
              type="button"
              disabled={Boolean(relRowBusyKey)}
              onClick={() => void handleEndRelationship(p)}
              data-testid={`apt-end-rel-${p.relationshipId}`}
              className="px-2.5 py-2 rounded-xl border border-danger/30 bg-danger-surface/60 hover:bg-danger hover:text-white text-[11px] font-semibold text-danger inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 min-h-[38px]"
            >
              <Trash2 className="w-3 h-3" />
              <span>{endBusy ? t.management.residents.savingLabel : t.management.aptDetails.endRelBtn}</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5 min-w-0" data-testid="apartment-details-root">
      <button
        type="button"
        onClick={() => setManagementRoute('apartments')}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-secondary hover:text-primary cursor-pointer min-h-[44px]"
      >
        <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
        {t.management.aptDetails.backToList}
      </button>

      {/* Header & Financial Summary Strip */}
      <div className="bg-surface-card border border-outline rounded-2xl p-4 sm:p-6 space-y-5 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 min-w-0">
          <div className="min-w-0">
            <div className="text-xs text-on-surface-muted tabular-nums">
              {format(t.management.aptDetails.metaLine, {
                block: displayBlock ?? '—',
                floor: displayFloor !== null ? formatNumber(displayFloor) : '—',
                layout: displayLayout || '—',
              })}
            </div>
            <h1 className="abr1-page-title font-bold text-primary mt-0.5 tabular-nums break-words">
              {format(t.management.aptDetails.titleLine, { apt: displayCode, owner: ownerDisplay })}
            </h1>
            <p className="text-xs text-on-surface-muted mt-0.5" data-testid="apt-occupancy-status-line">
              {format(t.management.aptDetails.statusLine, {
                status: displayOccupancyLabel,
              })}
            </p>
          </div>

          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setOccError(null);
                setD1OccValue(displayOccupancyStatus);
                setLegacyOccValue(legacyApt?.occupancy ?? 'Свободна');
                setEditOccOpen(true);
              }}
              data-testid="apt-edit-occupancy-btn"
              className="px-3.5 py-2 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer abr1-touch-chip"
            >
              <Edit3 className="w-3.5 h-3.5" />
              {t.management.aptDetails.occupancyBtn}
            </button>

            {isManager && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setParamsError(null);
                    setParamFloor(displayFloor !== null ? String(displayFloor) : '');
                    setParamLayout(displayLayout);
                    setParamOcc(displayOccupancyStatus);
                    setEditParamsOpen(true);
                  }}
                  data-testid="apt-edit-params-btn"
                  className="px-3.5 py-2 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer abr1-touch-chip"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  {t.management.aptDetails.editParamsBtn}
                </button>
                <button
                  type="button"
                  disabled={!d1Apartment}
                  onClick={() => {
                    setUnitError(null);
                    setUnitBlock(displayBlock ?? 'A');
                    setUnitNumberInput(displayUnitNumber !== null ? String(displayUnitNumber) : '');
                    setUnitReason('');
                    setEditUnitOpen(true);
                  }}
                  data-testid="apt-edit-unit-btn"
                  className="px-3.5 py-2 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 abr1-touch-chip"
                >
                  <Shield className="w-3.5 h-3.5" />
                  {t.management.aptDetails.editUnitBtn}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={openQuickPaymentModal}
              className="px-4 py-2 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer abr1-touch-chip"
            >
              <CreditCard className="w-3.5 h-3.5" />
              {t.management.aptDetails.recordPaymentBtn}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-outline min-w-0">
          <div>
            <div className="text-xs text-on-surface-muted">{t.management.aptDetails.tariffLabel}</div>
            <div className="text-base font-bold text-primary mt-0.5 tabular-nums">
              <bdi dir="ltr">{formatMoney(tariffDisplay)}</bdi>
            </div>
          </div>
          <div>
            <div className="text-xs text-on-surface-muted">
              {format(t.management.aptDetails.chargedLabel, { year: yearFormatted })}
            </div>
            <div className="text-base font-bold text-primary mt-0.5 tabular-nums">
              <bdi dir="ltr">{formatMoney(chargedYearDisplay)}</bdi>
            </div>
          </div>
          <div>
            <div className="text-xs text-on-surface-muted">
              {format(t.management.aptDetails.paidLabel, { year: yearFormatted })}
            </div>
            <div className="text-base font-bold text-success mt-0.5 tabular-nums">
              <bdi dir="ltr">{formatMoney(paidYearDisplay)}</bdi>
            </div>
          </div>
          <div>
            <div className="text-xs text-on-surface-muted">{t.management.aptDetails.balanceLabel}</div>
            <div
              className={`text-base font-bold mt-0.5 tabular-nums ${
                balanceDisplay > 0 ? 'text-danger' : balanceDisplay < 0 ? 'text-accent' : 'text-success'
              }`}
            >
              <bdi dir="ltr">{formatMoney(balanceDisplay)}</bdi>
            </div>
          </div>
        </div>
      </div>

      {/* 6 Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'overview', label: t.management.aptDetails.tabs.overview },
            { id: 'finance', label: t.management.aptDetails.tabs.finance },
            { id: 'people', label: t.management.aptDetails.tabs.people },
            {
              id: 'requests',
              label: format(t.management.aptDetails.tabs.requests, { count: formatNumber(aptReqs.length) }),
            },
            { id: 'docs', label: t.management.aptDetails.tabs.docs },
            ...(isManager ? [{ id: 'history' as const, label: t.management.aptDetails.tabs.history }] : []),
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            data-testid={`apt-tab-${item.id}`}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer abr1-touch-chip ${
              tab === item.id
                ? 'bg-primary text-on-primary'
                : 'bg-surface-card border border-outline text-on-surface-muted hover:text-primary'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="bg-surface-card border border-outline rounded-2xl p-5 space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="text-on-surface-muted">{t.management.aptDetails.ownerLabel}</div>
              <div className="font-bold text-primary text-sm mt-0.5 break-words">{ownerDisplay}</div>
            </div>
            <div>
              <div className="text-on-surface-muted">{t.management.aptDetails.residentLabel}</div>
              <div className="font-bold text-primary text-sm mt-0.5 break-words">{residentDisplay}</div>
            </div>
            <div>
              <div className="text-on-surface-muted">{t.management.aptDetails.paidThroughLabel}</div>
              <div className="font-semibold text-primary mt-0.5 tabular-nums">{paidThroughDisplay}</div>
            </div>
            <div>
              <div className="text-on-surface-muted">{t.management.aptDetails.nextChargeLabel}</div>
              <div className="font-semibold text-primary mt-0.5 tabular-nums">
                {legacyApt?.nextPaymentDate ? formatDate(legacyApt.nextPaymentDate) : '—'}
              </div>
            </div>
          </div>

          {isManager && (
            <div className="pt-3 border-t border-outline flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] text-on-surface-muted">
                {format(t.management.aptDetails.unitDependenciesSummary, {
                  people: formatNumber(d1Detail?.dependencies.activeRelationshipsCount ?? 0),
                  finance: formatNumber(d1Detail?.dependencies.financeRecordsCount ?? 0),
                  requests: formatNumber(d1Detail?.dependencies.serviceDeskRequestsCount ?? 0),
                })}
              </div>
              <button
                type="button"
                onClick={() => setTab('history')}
                data-testid="apt-open-history-btn"
                className="px-3 py-2 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <History className="w-3.5 h-3.5" />
                <span>{t.management.aptDetails.openHistoryBtn}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {tab === 'finance' && (
        <div className="bg-surface-card border border-outline rounded-2xl overflow-hidden min-w-0">
          {isFinanceStaff ? (
            financeLoading && !financeDetail ? (
              <div className="p-6 flex items-center justify-center gap-2 text-xs text-on-surface-muted">
                <Loader2 className="w-4 h-4 animate-spin text-secondary shrink-0" />
                <span>{t.management.aptDetails.financeLoading}</span>
              </div>
            ) : financeError ? (
              <div
                className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-danger-surface/60 text-danger text-xs"
                role="alert"
              >
                <div className="flex items-start gap-2 min-w-0">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="break-words">{financeError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void loadFinanceData()}
                  className="self-start sm:self-center px-3.5 py-2 rounded-xl bg-surface-card border border-danger/30 font-semibold text-danger cursor-pointer abr1-touch-chip shrink-0"
                >
                  {t.management.finances.retryBtn}
                </button>
              </div>
            ) : (
              <AdaptiveDataView
                items={financeDetail?.ledger ?? []}
                getRowKey={(row) => `${row.entryType}-${row.id}`}
                ariaLabel={t.management.aptDetails.tabs.finance}
                emptyState={
                  <div className="p-6 text-center text-xs text-on-surface-muted">
                    {format(t.management.aptDetails.noLedgerRows, { apt: displayCode })}
                  </div>
                }
                columns={[
                  {
                    key: 'date',
                    header: t.management.aptDetails.colDate,
                    cellClassName: 'tabular-nums text-on-surface-muted',
                    render: (row) => (
                      <div>
                        <div>{formatDate(row.date)}</div>
                        <div className="text-[10px] font-mono text-on-surface-muted">
                          <bdi dir="ltr">{row.code}</bdi>
                        </div>
                      </div>
                    ),
                  },
                  {
                    key: 'operation',
                    header: t.management.aptDetails.colOperation,
                    cellClassName: 'font-semibold text-primary',
                    render: (row) => {
                      const isInactive = row.status === 'voided' || row.status === 'reversed';
                      const badgeKey =
                        row.derivedState in t.management.finances.statusLabels
                          ? (row.derivedState as keyof typeof t.management.finances.statusLabels)
                          : (row.status as keyof typeof t.management.finances.statusLabels);
                      return (
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={isInactive ? 'line-through text-on-surface-muted' : 'text-primary'}>
                              {getApiRowOperationTitle(row)}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                isInactive
                                  ? 'bg-danger-surface text-danger'
                                  : row.derivedState === 'paid'
                                  ? 'bg-success-surface text-success'
                                  : 'bg-surface text-on-surface-muted border border-outline'
                              }`}
                            >
                              {t.management.finances.statusLabels[badgeKey] ?? row.status}
                            </span>
                          </div>
                          {row.originalCurrency !== 'TRY' && (
                            <div className="text-[11px] font-normal text-on-surface-muted tabular-nums">
                              <bdi dir="ltr">
                                {format(t.payments.originalAndTry, {
                                  original: formatMinorMoney(row.originalAmountMinor, row.originalCurrency),
                                  rate: formatRate(row.exchangeRateMicros),
                                  tryAmount: formatMinorMoney(row.amountTryKurus, 'TRY'),
                                })}
                              </bdi>
                            </div>
                          )}
                        </div>
                      );
                    },
                  },
                  {
                    key: 'method',
                    header: t.management.aptDetails.colMethod,
                    cellClassName: 'text-on-surface-muted',
                    render: (row) =>
                      row.entryType === 'payment'
                        ? t.management.finances.methods[row.method as FinancePaymentMethod] ?? row.method
                        : t.management.finances.typeCharge,
                  },
                  {
                    key: 'amount',
                    header: t.management.aptDetails.colAmount,
                    align: 'end',
                    render: (row) => {
                      const isInactive = row.status === 'voided' || row.status === 'reversed';
                      const signed = row.entryType === 'payment' ? row.amountTryKurus : -row.amountTryKurus;
                      return (
                        <span
                          className={`font-bold tabular-nums ${
                            isInactive
                              ? 'line-through text-on-surface-muted'
                              : row.entryType === 'payment'
                              ? 'text-success'
                              : 'text-primary'
                          }`}
                        >
                          <bdi dir="ltr">{formatMinorMoney(signed, 'TRY', { signed: true })}</bdi>
                        </span>
                      );
                    },
                  },
                  {
                    key: 'balance',
                    header: t.management.aptDetails.colRunningBalance,
                    align: 'end',
                    cellClassName: 'font-mono tabular-nums text-on-surface',
                    render: (row) => <bdi dir="ltr">{formatMinorMoney(row.runningBalanceKurus, 'TRY')}</bdi>,
                  },
                  ...(isManager
                    ? [
                        {
                          key: 'actions',
                          header: '',
                          align: 'end' as const,
                          render: (row: FinanceApartmentLedgerRow) => {
                            const canModify =
                              (row.entryType === 'charge' && row.status === 'active') ||
                              (row.entryType === 'payment' && row.status === 'posted');
                            if (!canModify) return null;
                            return (
                              <button
                                type="button"
                                onClick={() => {
                                  setCorrectionTarget(row);
                                  setCorrectionReason('');
                                  setCorrectionError(null);
                                  setCorrectionIdemKey(createFinanceIdempotencyKey());
                                }}
                                className="px-2.5 py-1 rounded-lg border border-outline bg-surface hover:bg-danger-surface text-[11px] font-semibold text-danger inline-flex items-center gap-1 cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                {row.entryType === 'charge'
                                  ? t.management.aptDetails.voidBtn
                                  : t.management.aptDetails.reverseBtn}
                              </button>
                            );
                          },
                        },
                      ]
                    : []),
                ]}
                renderMobileCard={(row) => {
                  const isInactive = row.status === 'voided' || row.status === 'reversed';
                  const signed = row.entryType === 'payment' ? row.amountTryKurus : -row.amountTryKurus;
                  const canModify =
                    isManager &&
                    ((row.entryType === 'charge' && row.status === 'active') ||
                      (row.entryType === 'payment' && row.status === 'posted'));
                  const methodLabel =
                    row.entryType === 'payment'
                      ? t.management.finances.methods[row.method as FinancePaymentMethod] ?? row.method
                      : t.management.finances.typeCharge;
                  return (
                    <div className="space-y-2 text-xs min-w-0">
                      <div className="flex items-start justify-between gap-3 min-w-0">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className={`font-semibold break-words ${isInactive ? 'line-through text-on-surface-muted' : 'text-primary'}`}>
                            {getApiRowOperationTitle(row)}
                          </div>
                          <div className="text-[11px] text-on-surface-muted tabular-nums">
                            <bdi dir="ltr">{row.code}</bdi> · {formatDate(row.date)} · {methodLabel}
                          </div>
                          {row.originalCurrency !== 'TRY' && (
                            <div className="text-[11px] text-on-surface-muted tabular-nums">
                              <bdi dir="ltr">
                                {format(t.payments.originalAndTry, {
                                  original: formatMinorMoney(row.originalAmountMinor, row.originalCurrency),
                                  rate: formatRate(row.exchangeRateMicros),
                                  tryAmount: formatMinorMoney(row.amountTryKurus, 'TRY'),
                                })}
                              </bdi>
                            </div>
                          )}
                        </div>
                        <div className="text-end shrink-0 space-y-0.5 tabular-nums">
                          <div
                            className={`text-sm font-bold ${
                              isInactive
                                ? 'line-through text-on-surface-muted'
                                : row.entryType === 'payment'
                                ? 'text-success'
                                : 'text-primary'
                            }`}
                          >
                            <bdi dir="ltr">{formatMinorMoney(signed, 'TRY', { signed: true })}</bdi>
                          </div>
                          <div className="text-[11px] font-mono text-on-surface-muted">
                            <bdi dir="ltr">{formatMinorMoney(row.runningBalanceKurus, 'TRY')}</bdi>
                          </div>
                        </div>
                      </div>
                      {canModify && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              setCorrectionTarget(row);
                              setCorrectionReason('');
                              setCorrectionError(null);
                              setCorrectionIdemKey(createFinanceIdempotencyKey());
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-outline bg-surface hover:bg-danger-surface text-[11px] font-semibold text-danger inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            {row.entryType === 'charge'
                              ? t.management.aptDetails.voidBtn
                              : t.management.aptDetails.reverseBtn}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                }}
              />
            )
          ) : (
            <AdaptiveDataView
              items={fallbackLedgerRows}
              getRowKey={(row) => row.id}
              ariaLabel={t.management.aptDetails.tabs.finance}
              emptyState={
                <div className="p-6 text-center text-xs text-on-surface-muted">
                  {format(t.management.aptDetails.noLedgerRows, { apt: displayCode })}
                </div>
              }
              columns={[
                {
                  key: 'date',
                  header: t.management.aptDetails.colDate,
                  cellClassName: 'tabular-nums text-on-surface-muted',
                  render: (row) => formatDate(row.date),
                },
                {
                  key: 'operation',
                  header: t.management.aptDetails.colOperation,
                  cellClassName: 'font-semibold text-primary',
                  render: (row) => localizeTx(row).title,
                },
                {
                  key: 'method',
                  header: t.management.aptDetails.colMethod,
                  cellClassName: 'text-on-surface-muted',
                  render: (row) => localizeTx(row).method,
                },
                {
                  key: 'amount',
                  header: t.management.aptDetails.colAmount,
                  align: 'end',
                  render: (row) => (
                    <span className={`font-bold tabular-nums ${row.kind === 'payment' ? 'text-success' : 'text-primary'}`}>
                      <bdi dir="ltr">
                        {formatMoney(row.kind === 'payment' ? row.amount : -row.amount, { signed: true })}
                      </bdi>
                    </span>
                  ),
                },
                {
                  key: 'balance',
                  header: t.management.aptDetails.colRunningBalance,
                  align: 'end',
                  cellClassName: 'font-mono tabular-nums text-on-surface',
                  render: (row) => <bdi dir="ltr">{formatMoney(row.runningBalance)}</bdi>,
                },
              ]}
              renderMobileCard={(row) => {
                const rowLoc = localizeTx(row);
                return (
                  <div className="flex items-start justify-between gap-3 text-xs min-w-0">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="font-semibold text-primary break-words">{rowLoc.title}</div>
                      <div className="text-[11px] text-on-surface-muted tabular-nums">
                        {formatDate(row.date)} · {rowLoc.method}
                      </div>
                    </div>
                    <div className="text-end shrink-0 space-y-0.5 tabular-nums">
                      <div className={`text-sm font-bold ${row.kind === 'payment' ? 'text-success' : 'text-primary'}`}>
                        <bdi dir="ltr">
                          {formatMoney(row.kind === 'payment' ? row.amount : -row.amount, { signed: true })}
                        </bdi>
                      </div>
                      <div className="text-[11px] font-mono text-on-surface-muted">
                        <bdi dir="ltr">{formatMoney(row.runningBalance)}</bdi>
                      </div>
                    </div>
                  </div>
                );
              }}
            />
          )}
        </div>
      )}

      {tab === 'people' && (
        <div
          className="bg-surface-card border border-outline rounded-2xl overflow-hidden min-w-0"
          data-testid="apt-people-tab"
        >
          {isManager ? (
            d1Loading && !d1Detail ? (
              <div
                className="p-6 flex items-center justify-center gap-2 text-xs text-on-surface-muted"
                data-testid="apt-people-loading"
              >
                <Loader2 className="w-4 h-4 animate-spin text-secondary shrink-0" />
                <span>{t.management.aptDetails.peopleLoading}</span>
              </div>
            ) : d1Error ? (
              <div
                className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-danger-surface/60 text-danger text-xs"
                role="alert"
                data-testid="apt-people-error"
              >
                <div className="flex items-start gap-2 min-w-0">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="break-words">{d1Error}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void loadApartmentData()}
                  data-testid="apt-people-retry-btn"
                  className="self-start sm:self-center px-3.5 py-2 rounded-xl bg-surface-card border border-danger/30 font-semibold text-danger cursor-pointer abr1-touch-chip shrink-0"
                >
                  {t.management.settings.auditRetryBtn}
                </button>
              </div>
            ) : (
              <div>
                <div className="px-4 py-3 border-b border-outline flex flex-wrap items-center justify-between gap-2 bg-surface/40">
                  <div className="text-xs font-bold text-primary">
                    {t.management.aptDetails.tabs.people}
                  </div>
                  <button
                    type="button"
                    onClick={openAddRelationshipModal}
                    data-testid="apt-add-person-btn"
                    className="px-3 py-1.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t.management.aptDetails.addPersonBtn}</span>
                  </button>
                </div>

                {relRowError && (
                  <div
                    className="m-4 p-3 rounded-xl bg-danger-surface border border-danger/30 text-danger text-xs flex items-start gap-2"
                    role="alert"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="break-words">{relRowError}</span>
                  </div>
                )}

                {activeRelationships.length === 0 ? (
                  <div
                    className="p-6 text-center text-xs text-on-surface-muted"
                    data-testid="apt-people-empty"
                  >
                    {t.management.aptDetails.noLinkedPeople}
                  </div>
                ) : (
                  <div className="divide-y divide-outline">
                    {activeRelationships
                      .filter(
                        (p) =>
                          p.relationshipType === 'owner' ||
                          p.relationshipType === 'co_owner' ||
                          p.relationshipType === 'authorized_representative'
                      )
                      .length > 0 && (
                      <div>
                        <div className="px-4 py-2 bg-surface text-[11px] font-bold uppercase tracking-wide text-on-surface-muted">
                          {t.management.aptDetails.ownersSectionTitle}
                        </div>
                        <div className="divide-y divide-outline">
                          {activeRelationships
                            .filter(
                              (p) =>
                                p.relationshipType === 'owner' ||
                                p.relationshipType === 'co_owner' ||
                                p.relationshipType === 'authorized_representative'
                            )
                            .map(renderRelationshipRow)}
                        </div>
                      </div>
                    )}

                    {activeRelationships.filter(
                      (p) => p.relationshipType === 'tenant' || p.relationshipType === 'family_member'
                    ).length > 0 && (
                      <div>
                        <div className="px-4 py-2 bg-surface text-[11px] font-bold uppercase tracking-wide text-on-surface-muted">
                          {t.management.aptDetails.occupantsSectionTitle}
                        </div>
                        <div className="divide-y divide-outline">
                          {activeRelationships
                            .filter(
                              (p) => p.relationshipType === 'tenant' || p.relationshipType === 'family_member'
                            )
                            .map(renderRelationshipRow)}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          ) : isFinanceStaff ? (
            <div className="p-5 text-xs text-on-surface-muted">
              {format(t.management.aptDetails.primaryOwnerFallback, {
                name: ownerDisplay,
                occupancy: displayOccupancyLabel,
              })}
            </div>
          ) : aptPeople.length === 0 ? (
            <div className="p-5 text-xs text-on-surface-muted">
              {format(t.management.aptDetails.primaryOwnerFallback, {
                name: legacyApt?.ownerName ?? t.management.aptDetails.noLinkedOwner,
                occupancy: displayOccupancyLabel,
              })}
            </div>
          ) : (
            <div className="divide-y divide-outline">
              {aptPeople.map((p) => {
                const roleLabel =
                  p.apartments.length > 1 && p.role === 'owner'
                    ? format(t.domain.personRoleMultiOwner, { count: formatNumber(p.apartments.length) })
                    : tDomain('personRole', p.role);
                return (
                  <div key={p.id} className="p-4 flex flex-wrap items-center justify-between gap-2 sm:gap-3 text-xs min-w-0">
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-primary text-sm break-words">{p.fullName}</div>
                      <div className="text-on-surface-muted mt-0.5 break-all">
                        {roleLabel} · <bdi dir="ltr">{p.phone}</bdi> · <bdi dir="ltr">{p.email}</bdi>
                      </div>
                    </div>
                    <span className="font-semibold text-accent shrink-0">{tDomain('personStatus', p.status)}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'requests' && (
        <div className="bg-surface-card border border-outline rounded-2xl divide-y divide-outline min-w-0">
          {!hasServiceDeskAccess ? (
            <div className="p-6 text-center text-xs text-on-surface-muted">
              {t.serviceDesk.management.noDeskAccessBody}
            </div>
          ) : aptReqs.length === 0 ? (
            <div className="p-6 text-center text-xs text-on-surface-muted">
              {format(t.management.aptDetails.noRequests, { apt: displayCode })}
            </div>
          ) : (
            aptReqs.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  setSelectedRequestId(r.id);
                  setManagementRoute('maintenance-details');
                }}
                className="w-full p-4 flex flex-wrap items-center justify-between gap-2 sm:gap-3 text-start hover:bg-surface/60 cursor-pointer min-w-0"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-mono text-on-surface-muted tabular-nums">
                    <bdi dir="ltr">{r.requestCode}</bdi> · {formatDateTime(r.createdAt)}
                  </div>
                  <div className="text-sm font-bold text-primary mt-0.5 break-words">{r.title}</div>
                </div>
                <ServiceDeskStatusLabel status={r.status} />
              </button>
            ))
          )}
        </div>
      )}

      {tab === 'docs' && (
        <div className="bg-surface-card border border-outline rounded-2xl divide-y divide-outline min-w-0">
          {authUser ? (
            documentsLoading && liveAptDocs.length === 0 ? (
              <div className="p-6 flex items-center justify-center gap-2 text-xs text-on-surface-muted">
                <Loader2 className="w-4 h-4 animate-spin text-secondary shrink-0" />
                <span>{t.documents.loading}</span>
              </div>
            ) : documentsError ? (
              <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-danger-surface/60 text-danger text-xs">
                <div className="flex items-start gap-2 min-w-0">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="break-words">{documentsError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void refreshDocuments()}
                  className="self-start sm:self-center px-3.5 py-2 rounded-xl bg-surface-card border border-danger/30 font-semibold text-danger cursor-pointer abr1-touch-chip"
                >
                  {t.documents.retryBtn}
                </button>
              </div>
            ) : liveAptDocs.length === 0 ? (
              <div className="p-6 text-center text-xs text-on-surface-muted">
                {t.management.documentCenter.emptyList}
              </div>
            ) : (
              liveAptDocs.map((d) => (
                <div key={d.id} className="p-4 flex flex-wrap items-center justify-between gap-2 sm:gap-3 text-xs min-w-0">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <FileText className="w-4 h-4 text-secondary shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-primary break-words">{d.title}</div>
                      <div className="text-on-surface-muted mt-0.5 tabular-nums">
                        {t.documents.categories[d.category]} · {formatDate(d.publishedAt || d.createdAt)} ·{' '}
                        {t.documents.visibilities[d.visibility]}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-on-surface-muted">
                      <bdi dir="ltr">
                        {d.fileFormat} · {formatFileBytes(d.fileSizeBytes, formatNumber)}
                      </bdi>
                    </span>
                    {d.hasFile && (
                      <button
                        type="button"
                        disabled={docDownloadId === d.id}
                        onClick={() => void handleDownloadLiveDoc(d)}
                        className="px-2.5 py-1.5 rounded-lg border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{t.management.documentCenter.downloadBtn}</span>
                      </button>
                    )}
                  </div>
                </div>
              ))
            )
          ) : (
            aptDocs.map((d) => {
              const dLoc = localizeDoc(d);
              return (
                <div key={d.id} className="p-4 flex flex-wrap items-center justify-between gap-2 sm:gap-3 text-xs min-w-0">
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-primary break-words">{dLoc.title}</div>
                    <div className="text-on-surface-muted mt-0.5">
                      {dLoc.category} · {formatDate(d.date)} · {dLoc.visibility}
                    </div>
                  </div>
                  <span className="font-mono text-on-surface-muted shrink-0">{d.format}</span>
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === 'history' && isManager && (
        <div className="space-y-4 min-w-0" data-testid="apt-history-tab">
          <div className="bg-surface-card border border-outline rounded-2xl overflow-hidden min-w-0">
            <div className="px-4 py-3 border-b border-outline bg-surface/40 text-xs font-bold text-primary">
              {t.management.aptDetails.historyRelationshipsTitle}
            </div>
            {combinedHistoryRelationships.length === 0 ? (
              <div className="p-6 text-center text-xs text-on-surface-muted">
                {t.management.aptDetails.historyRelationshipsEmpty}
              </div>
            ) : (
              <div className="divide-y divide-outline">
                {combinedHistoryRelationships.map((rel) => (
                  <div
                    key={rel.relationshipId}
                    data-testid={`apt-history-rel-${rel.relationshipId}`}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs min-w-0"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-primary break-words">
                          {rel.legalOriginalName}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-surface border border-outline text-[11px] font-semibold text-primary">
                          {t.management.residents.relationshipLabels[rel.relationshipType]}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                            rel.isActive
                              ? 'bg-success-surface text-success'
                              : 'bg-surface text-on-surface-muted border border-outline'
                          }`}
                        >
                          {rel.isActive
                            ? t.management.aptDetails.activePeriodBadge
                            : t.management.aptDetails.endedPeriodBadge}
                        </span>
                      </div>
                      <div className="text-[11px] text-on-surface-muted tabular-nums">
                        {format(t.management.aptDetails.periodRangeLabel, {
                          from: formatDate(rel.validFrom),
                          to: rel.validTo
                            ? formatDate(rel.validTo)
                            : t.management.aptDetails.presentLabel,
                        })}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-surface-card border border-outline rounded-2xl overflow-hidden min-w-0">
            <div className="px-4 py-3 border-b border-outline bg-surface/40 text-xs font-bold text-primary">
              {t.management.aptDetails.historyAuditTitle}
            </div>
            {auditHistory.length === 0 ? (
              <div className="p-6 text-center text-xs text-on-surface-muted">
                {t.management.aptDetails.historyAuditEmpty}
              </div>
            ) : (
              <div className="divide-y divide-outline">
                {auditHistory.map((ev) => {
                  const summary = formatAuditMetadata(ev);
                  return (
                    <div
                      key={ev.id}
                      data-testid={`apt-history-audit-${ev.id}`}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs min-w-0"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="font-semibold text-primary break-words">
                          {t.domain.auditActions[ev.action] ?? ev.action}
                        </div>
                        {summary && (
                          <div className="text-[11px] text-on-surface break-words">{summary}</div>
                        )}
                        <div className="text-[11px] text-on-surface-muted">
                          {ev.actorName || t.management.settings.auditActorSystem}
                        </div>
                      </div>
                      <div className="text-[11px] text-on-surface-muted tabular-nums shrink-0">
                        <bdi dir="ltr">{formatDateTime(ev.createdAt)}</bdi>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Edit Occupancy Modal */}
      <Modal
        open={editOccOpen}
        onClose={() => {
          if (!occSubmitting) setEditOccOpen(false);
        }}
        title={format(t.management.aptDetails.occModalTitle, { apt: displayCode })}
      >
        <form onSubmit={handleSaveOccupancy} className="space-y-4">
          {occError && (
            <div
              className="p-3 rounded-xl bg-danger-surface border border-danger/30 text-danger text-xs flex items-start gap-2"
              role="alert"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words">{occError}</span>
            </div>
          )}

          {isManager ? (
            <select
              value={d1OccValue}
              onChange={(e) => setD1OccValue(e.target.value as ApartmentOccupancyStatus)}
              data-testid="apt-occupancy-select"
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
            >
              {APARTMENT_OCCUPANCY_STATUSES.map((opt) => (
                <option key={opt} value={opt}>
                  {t.management.apartments.occupancyLabels[opt]}
                </option>
              ))}
            </select>
          ) : (
            <select
              value={legacyOccValue}
              onChange={(e) => setLegacyOccValue(e.target.value as OccupancyStatus)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
            >
              {LEGACY_OCCUPANCY_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {tDomain('occupancy', opt)}
                </option>
              ))}
            </select>
          )}
          <button
            type="submit"
            disabled={occSubmitting}
            data-testid="apt-occupancy-save-btn"
            className="w-full py-2.5 rounded-xl bg-primary text-on-primary text-xs font-semibold cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-2"
          >
            {occSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
            {t.management.aptDetails.saveStatusBtn}
          </button>
        </form>
      </Modal>

      {/* Edit Parameters Modal (MANAGER) */}
      <Modal
        open={editParamsOpen}
        onClose={() => {
          if (!paramsSubmitting) setEditParamsOpen(false);
        }}
        title={format(t.management.aptDetails.editParamsModalTitle, { apt: displayCode })}
      >
        <form onSubmit={handleSaveParameters} className="space-y-4">
          {paramsError && (
            <div
              className="p-3 rounded-xl bg-danger-surface border border-danger/30 text-danger text-xs flex items-start gap-2"
              role="alert"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words">{paramsError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.aptDetails.floorLabel}
              </label>
              <input
                type="number"
                min={-5}
                max={100}
                dir="ltr"
                value={paramFloor}
                onChange={(e) => setParamFloor(e.target.value)}
                data-testid="apt-params-floor"
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary tabular-nums text-start"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.aptDetails.layoutLabel}
              </label>
              <input
                type="text"
                maxLength={40}
                dir="ltr"
                value={paramLayout}
                onChange={(e) => setParamLayout(e.target.value)}
                data-testid="apt-params-layout"
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary text-start"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.apartments.occupancyLabel}
            </label>
            <select
              value={paramOcc}
              onChange={(e) => setParamOcc(e.target.value as ApartmentOccupancyStatus)}
              data-testid="apt-params-occupancy"
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
            >
              {APARTMENT_OCCUPANCY_STATUSES.map((opt) => (
                <option key={opt} value={opt}>
                  {t.management.apartments.occupancyLabels[opt]}
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditParamsOpen(false)}
              disabled={paramsSubmitting}
              className="px-4 py-2.5 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary cursor-pointer"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={paramsSubmitting}
              data-testid="apt-params-save-btn"
              className="px-4 py-2.5 rounded-xl bg-primary text-on-primary text-xs font-semibold cursor-pointer disabled:opacity-60 inline-flex items-center gap-2"
            >
              {paramsSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {t.common.saveChanges}
            </button>
          </div>
        </form>
      </Modal>

      {/* Protected Block / Unit Change Modal (MANAGER) */}
      <Modal
        open={editUnitOpen}
        onClose={() => {
          if (!unitSubmitting) setEditUnitOpen(false);
        }}
        title={format(t.management.aptDetails.editUnitModalTitle, { apt: displayCode })}
      >
        <form onSubmit={handleSaveUnitChange} className="space-y-4">
          <div className="p-3 rounded-xl bg-warning-surface text-warning-text text-xs space-y-1">
            <div>{format(t.management.aptDetails.editUnitWarning, { id: targetAptId })}</div>
            <div className="text-[11px] opacity-90">
              {format(t.management.aptDetails.unitDependenciesSummary, {
                people: formatNumber(d1Detail?.dependencies.activeRelationshipsCount ?? 0),
                finance: formatNumber(d1Detail?.dependencies.financeRecordsCount ?? 0),
                requests: formatNumber(d1Detail?.dependencies.serviceDeskRequestsCount ?? 0),
              })}
            </div>
          </div>

          {unitError && (
            <div
              className="p-3 rounded-xl bg-danger-surface border border-danger/30 text-danger text-xs flex items-start gap-2"
              role="alert"
              data-testid="edit-unit-error"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words">{unitError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.aptDetails.blockLabel}
              </label>
              <select
                value={unitBlock}
                onChange={(e) => {
                  setUnitError(null);
                  setUnitBlock(e.target.value as 'A' | 'B');
                }}
                data-testid="edit-unit-block"
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              >
                <option value="A">{t.common.blockA}</option>
                <option value="B">{t.common.blockB}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.aptDetails.unitNumberLabel}
              </label>
              <input
                type="number"
                min={1}
                max={999}
                dir="ltr"
                value={unitNumberInput}
                onChange={(e) => {
                  setUnitError(null);
                  setUnitNumberInput(e.target.value);
                }}
                data-testid="edit-unit-number"
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm font-bold text-primary tabular-nums text-start"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.aptDetails.unitReasonLabel}
            </label>
            <input
              type="text"
              maxLength={300}
              value={unitReason}
              onChange={(e) => setUnitReason(e.target.value)}
              placeholder={t.management.aptDetails.unitReasonPlaceholder}
              data-testid="edit-unit-reason"
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditUnitOpen(false)}
              disabled={unitSubmitting}
              className="px-4 py-2.5 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary cursor-pointer"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={unitSubmitting}
              data-testid="edit-unit-submit"
              className="px-4 py-2.5 rounded-xl bg-primary text-on-primary text-xs font-semibold cursor-pointer disabled:opacity-60 inline-flex items-center gap-2"
            >
              {unitSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {t.common.saveChanges}
            </button>
          </div>
        </form>
      </Modal>

      {/* Add / Edit Relationship Modal (MANAGER) */}
      <Modal
        open={relModalMode !== null}
        onClose={() => {
          if (!relSubmitting) {
            setRelModalMode(null);
            setEditingRel(null);
          }
        }}
        title={
          relModalMode === 'edit'
            ? format(t.management.aptDetails.relModalEditTitle, { apt: displayCode })
            : format(t.management.aptDetails.relModalAddTitle, { apt: displayCode })
        }
      >
        <form onSubmit={handleSubmitRelationship} className="space-y-4">
          {relModalError && (
            <div
              className="p-3 rounded-xl bg-danger-surface border border-danger/30 text-danger text-xs flex items-start gap-2"
              role="alert"
              data-testid="apt-rel-modal-error"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words">{relModalError}</span>
            </div>
          )}

          {relModalMode === 'add' ? (
            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.aptDetails.personLabel}
              </label>
              <select
                value={relPersonId}
                onChange={(e) => {
                  setRelModalError(null);
                  setRelPersonId(e.target.value);
                }}
                data-testid="apt-rel-person-select"
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              >
                <option value="">{t.management.aptDetails.selectPersonPlaceholder}</option>
                {adminPeopleOptions.map((person) => (
                  <option key={person.personId} value={person.personId}>
                    {person.legalOriginalName}
                    {person.email ? ` (${person.email})` : ''}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="text-xs font-bold text-primary">
              {editingRel?.legalOriginalName}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.residents.relationshipTypeLabel}
            </label>
            <select
              value={relType}
              onChange={(e) => {
                setRelModalError(null);
                setRelType(e.target.value as ApartmentRelationshipType);
              }}
              data-testid="apt-rel-type-select"
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
            >
              {ALL_RELATIONSHIP_TYPES.map((rt) => (
                <option key={rt} value={rt}>
                  {t.management.residents.relationshipLabels[rt]}
                </option>
              ))}
            </select>
            {relModalMode === 'edit' && editingRel && relType !== editingRel.relationshipType && (
              <p className="text-[11px] text-on-surface-muted mt-1">
                {t.management.aptDetails.relTypeChangeHint}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.aptDetails.validFromLabel}
              </label>
              <input
                type="date"
                dir="ltr"
                value={relValidFrom}
                onChange={(e) => {
                  setRelModalError(null);
                  setRelValidFrom(e.target.value);
                }}
                data-testid="apt-rel-valid-from"
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.aptDetails.validToLabel}
              </label>
              <input
                type="date"
                dir="ltr"
                value={relValidTo}
                onChange={(e) => {
                  setRelModalError(null);
                  setRelValidTo(e.target.value);
                }}
                data-testid="apt-rel-valid-to"
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-4 text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={relPrimary}
                onChange={(e) => setRelPrimary(e.target.checked)}
                data-testid="apt-rel-primary-checkbox"
                className="w-4 h-4 accent-primary"
              />
              <span>{t.management.residents.primaryContactLabel}</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={relFinance}
                onChange={(e) => setRelFinance(e.target.checked)}
                data-testid="apt-rel-finance-checkbox"
                className="w-4 h-4 accent-primary"
              />
              <span>{t.management.residents.financeAccessLabel}</span>
            </label>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setRelModalMode(null);
                setEditingRel(null);
              }}
              disabled={relSubmitting}
              className="px-4 py-2.5 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary cursor-pointer"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={relSubmitting}
              data-testid="apt-rel-save-btn"
              className="px-4 py-2.5 rounded-xl bg-primary text-on-primary text-xs font-semibold cursor-pointer disabled:opacity-60 inline-flex items-center gap-2"
            >
              {relSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {t.common.save}
            </button>
          </div>
        </form>
      </Modal>

      {/* Transfer Relationship Modal (MANAGER) */}
      <Modal
        open={Boolean(transferRel)}
        onClose={() => {
          if (!transferSubmitting) setTransferRel(null);
        }}
        title={format(t.management.aptDetails.transferModalTitle, {
          name: transferRel?.legalOriginalName ?? '',
        })}
      >
        {transferRel && (
          <form onSubmit={handleTransferSubmit} className="space-y-4">
            <div className="p-3 rounded-xl bg-surface border border-outline text-xs text-on-surface-muted">
              {format(t.management.aptDetails.transferSubtitle, { apt: displayCode })}
            </div>

            {transferError && (
              <div
                className="p-3 rounded-xl bg-danger-surface border border-danger/30 text-danger text-xs flex items-start gap-2"
                role="alert"
                data-testid="apt-transfer-error"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="break-words">{transferError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-on-surface mb-1">
                  {t.management.aptDetails.transferTargetAptLabel}
                </label>
                <select
                  value={transferTargetAptId}
                  onChange={(e) => {
                    setTransferError(null);
                    setTransferTargetAptId(e.target.value);
                  }}
                  data-testid="apt-transfer-target-select"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
                >
                  {adminApartmentsOptions
                    .filter((a) => a.apartmentId !== targetAptId)
                    .map((a) => (
                      <option key={a.apartmentId} value={a.apartmentId}>
                        {formatApartmentCode(a.apartmentId, a.block, a.unitNumber)}
                        {a.layout ? ` (${a.layout})` : ''}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-on-surface mb-1">
                  {t.management.residents.relationshipTypeLabel}
                </label>
                <select
                  value={transferRelType}
                  onChange={(e) => setTransferRelType(e.target.value as ApartmentRelationshipType)}
                  data-testid="apt-transfer-reltype-select"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
                >
                  {ALL_RELATIONSHIP_TYPES.map((rt) => (
                    <option key={rt} value={rt}>
                      {t.management.residents.relationshipLabels[rt]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-on-surface mb-1">
                  {t.management.aptDetails.transferDateLabel}
                </label>
                <input
                  type="date"
                  dir="ltr"
                  value={transferDate}
                  onChange={(e) => setTransferDate(e.target.value)}
                  data-testid="apt-transfer-date"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-on-surface mb-1">
                  {t.management.aptDetails.transferReasonLabel}
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={transferReason}
                  onChange={(e) => setTransferReason(e.target.value)}
                  placeholder={t.management.aptDetails.transferReasonPlaceholder}
                  data-testid="apt-transfer-reason"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-on-surface mb-1">
                  {t.management.aptDetails.transferSourceOccLabel}
                </label>
                <select
                  value={transferSourceOcc}
                  onChange={(e) => setTransferSourceOcc(e.target.value as '' | ApartmentOccupancyStatus)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-xs text-primary"
                >
                  <option value="">{t.management.aptDetails.keepOccupancyOption}</option>
                  {APARTMENT_OCCUPANCY_STATUSES.map((opt) => (
                    <option key={opt} value={opt}>
                      {t.management.apartments.occupancyLabels[opt]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-on-surface mb-1">
                  {t.management.aptDetails.transferTargetOccLabel}
                </label>
                <select
                  value={transferTargetOcc}
                  onChange={(e) => setTransferTargetOcc(e.target.value as '' | ApartmentOccupancyStatus)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-xs text-primary"
                >
                  <option value="">{t.management.aptDetails.keepOccupancyOption}</option>
                  {APARTMENT_OCCUPANCY_STATUSES.map((opt) => (
                    <option key={opt} value={opt}>
                      {t.management.apartments.occupancyLabels[opt]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap gap-4 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={transferPrimary}
                  onChange={(e) => setTransferPrimary(e.target.checked)}
                  className="w-4 h-4 accent-primary"
                />
                <span>{t.management.residents.primaryContactLabel}</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={transferFinance}
                  onChange={(e) => setTransferFinance(e.target.checked)}
                  className="w-4 h-4 accent-primary"
                />
                <span>{t.management.residents.financeAccessLabel}</span>
              </label>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTransferRel(null)}
                disabled={transferSubmitting}
                className="px-4 py-2.5 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={transferSubmitting || !transferTargetAptId}
                data-testid="apt-transfer-submit-btn"
                className="px-4 py-2.5 rounded-xl bg-primary text-on-primary text-xs font-semibold cursor-pointer disabled:opacity-60 inline-flex items-center gap-2"
              >
                {transferSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                {t.management.aptDetails.transferSubmitBtn}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Quick Record Payment Modal */}
      <Modal
        open={payOpen}
        onClose={() => setPayOpen(false)}
        title={format(t.management.aptDetails.payModalTitle, { apt: displayCode })}
      >
        <form onSubmit={handleQuickPayment} className="space-y-4">
          {payError && (
            <div className="p-3 rounded-xl bg-danger-surface border border-danger/30 text-danger text-xs flex items-start gap-2" role="alert">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words">{payError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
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
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm font-bold text-primary tabular-nums text-start"
              />
            </div>
            {isFinanceStaff && (
              <div>
                <label className="block text-xs font-semibold text-on-surface mb-1">
                  {t.management.aptDetails.currencyLabel}
                </label>
                <select
                  value={payCurrency}
                  onChange={(e) => {
                    const nextCurrency = e.target.value as FinanceCurrency;
                    setPayCurrency(nextCurrency);
                    setPayExchangeRate(getInitialFxRateInput(nextCurrency));
                    setPayIdemKey(createFinanceIdempotencyKey());
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm font-semibold text-primary"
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

          {isFinanceStaff && payCurrency !== 'TRY' && (
            <div className="p-3 rounded-xl bg-surface border border-outline grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-xs font-semibold text-on-surface mb-1">
                  {t.management.aptDetails.rateLabel}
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
                  className="w-full px-3.5 py-2 rounded-xl border border-outline bg-surface-card text-sm font-bold text-primary tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-on-surface mb-1">
                  {t.management.aptDetails.fxRateDateLabel}
                </label>
                <input
                  type="date"
                  dir="ltr"
                  value={payFxRateDate}
                  onChange={(e) => {
                    setPayFxRateDate(e.target.value);
                    setPayIdemKey(createFinanceIdempotencyKey());
                  }}
                  className="w-full px-3.5 py-2 rounded-xl border border-outline bg-surface-card text-sm text-primary"
                />
              </div>
              <div className="text-xs">
                <div className="text-on-surface-muted">{t.management.finances.tryPreviewLabel}</div>
                <div className="text-sm font-bold text-primary tabular-nums mt-0.5">
                  <bdi dir="ltr">{payTryPreview !== null ? formatMoney(payTryPreview) : '—'}</bdi>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.aptDetails.payMethodLabel}
              </label>
              {isFinanceStaff ? (
                <select
                  value={payApiMethod}
                  onChange={(e) => {
                    setPayApiMethod(e.target.value as FinancePaymentMethod);
                    setPayIdemKey(createFinanceIdempotencyKey());
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
                >
                  {API_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {t.management.finances.methods[m]}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  value={payDemoMethod}
                  onChange={(e) => setPayDemoMethod(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
                >
                  {DEMO_PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {tDomain('paymentMethod', m)}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {isFinanceStaff && (
              <div>
                <label className="block text-xs font-semibold text-on-surface mb-1">
                  {t.management.finances.paymentDateLabel}
                </label>
                <input
                  type="date"
                  dir="ltr"
                  value={payDate}
                  onChange={(e) => {
                    setPayDate(e.target.value);
                    setPayPeriodKey(e.target.value.slice(0, 7));
                    setPayIdemKey(createFinanceIdempotencyKey());
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
                />
              </div>
            )}
          </div>

          {isFinanceStaff && (
            <div>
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
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={paySubmitting}
            className="w-full py-2.5 rounded-xl bg-primary disabled:opacity-60 text-on-primary text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-2"
          >
            {paySubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
            {t.management.aptDetails.creditPaymentBtn}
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
            : t.management.finances.reversePaymentTitle
        }
        subtitle={correctionTarget ? `${correctionTarget.code} · ${displayCode}` : undefined}
      >
        {correctionTarget && (
          <form onSubmit={handleConfirmCorrection} className="space-y-4">
            <div className="p-3 rounded-xl bg-surface border border-outline text-xs space-y-1">
              <div className="font-bold text-primary">{getApiRowOperationTitle(correctionTarget)}</div>
              <div className="font-mono text-on-surface-muted tabular-nums">
                <bdi dir="ltr">{formatMinorMoney(correctionTarget.amountTryKurus, 'TRY')}</bdi>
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
    </div>
  );
}
