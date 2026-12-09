import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  Check,
  Copy,
  Edit3,
  History,
  KeyRound,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  ShieldOff,
  Trash2,
  UserX,
} from 'lucide-react';
import { SUPPORTED_LANGUAGES, TRANSLATIONS } from '../../i18n/translations';
import { useTranslation } from '../../i18n/useTranslation';
import {
  createAdminPerson,
  issueAdminActionToken,
  linkAdminPersonApartment,
  listAdminApartments,
  listAdminPeople,
  revokeAdminActionToken,
  revokeAdminPersonSessions,
  setAdminFinanceAccess,
  setAdminPersonRoles,
  setAdminPersonStatus,
  transferAdminApartmentLink,
  unlinkAdminPersonApartment,
  updateAdminPerson,
  updateAdminPersonApartment,
  type AdminActionTokenResult,
  type AdminApartmentOption,
  type AdminPersonApartmentLink,
  type AdminPersonRecord,
  type AdminPersonStatus,
} from '../../services/adminApi';
import { useAbr1 } from '../../store/abr1Store';
import {
  APARTMENT_OCCUPANCY_STATUSES,
  type ApartmentOccupancyStatus,
  type ApartmentRelationshipType,
  type LanguageCode,
  type SystemRole,
} from '../../types/abr1';
import { formatApartmentCode } from '../../utils/formatters';
import { Modal } from '../common/Modal';

const ALL_SYSTEM_ROLES: SystemRole[] = [
  'MANAGER',
  'ACCOUNTANT',
  'MAINTENANCE_STAFF',
  'PROPERTY_OWNER',
  'TENANT_RESIDENT',
];

const ALL_RELATIONSHIP_TYPES: ApartmentRelationshipType[] = [
  'owner',
  'co_owner',
  'tenant',
  'family_member',
  'authorized_representative',
];

const STAFF_ROLES: SystemRole[] = ['MANAGER', 'ACCOUNTANT', 'MAINTENANCE_STAFF'];

function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(iso.trim());
  return m ? m[1] : '';
}

export function ResidentsManagement() {
  const {
    handleApiUnauthorized,
    setSelectedAdminApartmentId,
    setManagementRoute,
    showToast,
  } = useAbr1();
  const { t, format, formatDate, formatDateTime, formatNumber } = useTranslation();

  const [people, setPeople] = useState<AdminPersonRecord[]>([]);
  const [apartments, setApartments] = useState<AdminApartmentOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [roleFilter, setRoleFilter] = useState<'all' | 'owner' | 'tenant' | 'staff'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | AdminPersonStatus>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Selected person role editor state
  const [draftRoles, setDraftRoles] = useState<SystemRole[]>([]);
  const [rolesSaving, setRolesSaving] = useState(false);
  const [rolesError, setRolesError] = useState<string | null>(null);

  // Apartment linking state
  const [linkAptId, setLinkAptId] = useState('');
  const [linkRelType, setLinkRelType] = useState<ApartmentRelationshipType>('tenant');
  const [linkPrimary, setLinkPrimary] = useState(false);
  const [linkFinance, setLinkFinance] = useState(false);
  const [linkSaving, setLinkSaving] = useState(false);
  const [apartmentActionKey, setApartmentActionKey] = useState<string | null>(null);
  const [apartmentsError, setApartmentsError] = useState<string | null>(null);

  // Edit relationship modal state
  const [editingLink, setEditingLink] = useState<AdminPersonApartmentLink | null>(null);
  const [editRelType, setEditRelType] = useState<ApartmentRelationshipType>('owner');
  const [editRelPrimary, setEditRelPrimary] = useState(false);
  const [editRelFinance, setEditRelFinance] = useState(false);
  const [editRelValidFrom, setEditRelValidFrom] = useState('');
  const [editRelValidTo, setEditRelValidTo] = useState('');
  const [editRelSaving, setEditRelSaving] = useState(false);
  const [editRelError, setEditRelError] = useState<string | null>(null);

  // Edit Person Modal state
  const [editPersonOpen, setEditPersonOpen] = useState(false);
  const [editPersonName, setEditPersonName] = useState('');
  const [editPersonEmail, setEditPersonEmail] = useState('');
  const [editPersonPhone, setEditPersonPhone] = useState('');
  const [editPersonLang, setEditPersonLang] = useState<LanguageCode>('ru');
  const [editPersonSaving, setEditPersonSaving] = useState(false);
  const [editPersonError, setEditPersonError] = useState<string | null>(null);

  // Transfer Apartment Modal state
  const [transferLink, setTransferLink] = useState<AdminPersonApartmentLink | null>(null);
  const [transferTargetAptId, setTransferTargetAptId] = useState('');
  const [transferRelType, setTransferRelType] = useState<ApartmentRelationshipType>('owner');
  const [transferPrimary, setTransferPrimary] = useState(false);
  const [transferFinance, setTransferFinance] = useState(false);
  const [transferDate, setTransferDate] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [transferSourceOcc, setTransferSourceOcc] = useState<'' | ApartmentOccupancyStatus>('');
  const [transferTargetOcc, setTransferTargetOcc] = useState<'' | ApartmentOccupancyStatus>('');
  const [transferSaving, setTransferSaving] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);

  // Security / token state
  const [securityBusy, setSecurityBusy] = useState<string | null>(null);
  const [securityError, setSecurityError] = useState<string | null>(null);
  const [issuedToken, setIssuedToken] = useState<AdminActionTokenResult | null>(null);
  const [tokenCopied, setTokenCopied] = useState(false);
  const [tokenRevoking, setTokenRevoking] = useState(false);
  const [tokenModalError, setTokenModalError] = useState<string | null>(null);

  // Create user modal state
  const [addOpen, setAddOpen] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createEmail, setCreateEmail] = useState('');
  const [createPhone, setCreatePhone] = useState('');
  const [createLang, setCreateLang] = useState<LanguageCode>('ru');
  const [createRoles, setCreateRoles] = useState<SystemRole[]>(['TENANT_RESIDENT']);
  const [attachInitialApt, setAttachInitialApt] = useState(false);
  const [createAptId, setCreateAptId] = useState('');
  const [createRelType, setCreateRelType] = useState<ApartmentRelationshipType>('tenant');
  const [createPrimary, setCreatePrimary] = useState(false);
  const [createFinance, setCreateFinance] = useState(false);
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const resolveErrorMessage = useCallback(
    (code?: string, fallback?: string): string => {
      if (code && t.management.residents.errorCodes[code]) {
        return t.management.residents.errorCodes[code];
      }
      if (fallback && fallback.trim()) {
        return fallback;
      }
      return t.management.residents.errorCodes.NETWORK_ERROR;
    },
    [t]
  );

  const loadDirectory = useCallback(
    async (opts?: { silent?: boolean; selectPersonId?: string }) => {
      if (opts?.silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setLoadError(null);

      try {
        const [peopleRes, aptsRes] = await Promise.all([
          listAdminPeople(),
          listAdminApartments(),
        ]);

        if (
          (!peopleRes.ok && peopleRes.status === 401) ||
          (!aptsRes.ok && aptsRes.status === 401)
        ) {
          handleApiUnauthorized();
          return;
        }

        if (!peopleRes.ok) {
          setLoadError(resolveErrorMessage(peopleRes.code, peopleRes.message));
          return;
        }
        if (!aptsRes.ok) {
          setLoadError(resolveErrorMessage(aptsRes.code, aptsRes.message));
          return;
        }

        const loadedPeople = peopleRes.data.people;
        const loadedApts = aptsRes.data.apartments;
        setPeople(loadedPeople);
        setApartments(loadedApts);

        if (loadedApts.length > 0) {
          setLinkAptId((prev) =>
            loadedApts.some((a) => a.apartmentId === prev) ? prev : loadedApts[0].apartmentId
          );
          setCreateAptId((prev) =>
            loadedApts.some((a) => a.apartmentId === prev) ? prev : loadedApts[0].apartmentId
          );
        }

        setSelectedId((prev) => {
          if (opts?.selectPersonId && loadedPeople.some((p) => p.personId === opts.selectPersonId)) {
            return opts.selectPersonId;
          }
          if (prev && loadedPeople.some((p) => p.personId === prev)) {
            return prev;
          }
          return loadedPeople[0]?.personId ?? null;
        });
      } catch {
        setLoadError(t.management.residents.errorCodes.NETWORK_ERROR);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [handleApiUnauthorized, resolveErrorMessage, t.management.residents.errorCodes.NETWORK_ERROR]
  );

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return people
      .filter((p) => {
        if (roleFilter === 'owner') return p.roles.includes('PROPERTY_OWNER');
        if (roleFilter === 'tenant') return p.roles.includes('TENANT_RESIDENT');
        if (roleFilter === 'staff') return p.roles.some((r) => STAFF_ROLES.includes(r));
        return true;
      })
      .filter((p) => (statusFilter === 'all' ? true : p.status === statusFilter))
      .filter((p) => {
        if (!q) return true;
        return (
          p.legalOriginalName.toLowerCase().includes(q) ||
          (p.email ?? '').toLowerCase().includes(q) ||
          (p.phone ?? '').toLowerCase().includes(q) ||
          p.personId.toLowerCase().includes(q) ||
          p.apartments.some(
            (a) =>
              a.apartmentId.toLowerCase().includes(q) ||
              formatApartmentCode(a.apartmentId, a.block, a.unitNumber).toLowerCase().includes(q)
          ) ||
          (p.apartmentHistory ?? []).some(
            (a) =>
              a.apartmentId.toLowerCase().includes(q) ||
              formatApartmentCode(a.apartmentId, a.block, a.unitNumber).toLowerCase().includes(q)
          )
        );
      });
  }, [people, roleFilter, statusFilter, search]);

  const activePerson = useMemo(() => {
    if (filtered.length === 0) return null;
    return filtered.find((p) => p.personId === selectedId) ?? filtered[0];
  }, [filtered, selectedId]);

  useEffect(() => {
    if (activePerson) {
      setDraftRoles(activePerson.roles);
    } else {
      setDraftRoles([]);
    }
    setRolesError(null);
    setApartmentsError(null);
    setSecurityError(null);
  }, [activePerson?.personId, activePerson?.roles]);

  const rolesDirty = useMemo(() => {
    if (!activePerson) return false;
    const a = [...activePerson.roles].sort().join(',');
    const b = [...draftRoles].sort().join(',');
    return a !== b;
  }, [activePerson, draftRoles]);

  const toggleDraftRole = (role: SystemRole) => {
    setRolesError(null);
    setDraftRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]
    );
  };

  const toggleCreateRole = (role: SystemRole) => {
    setCreateError(null);
    setCreateRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]
    );
  };

  const handleSaveRoles = async () => {
    if (!activePerson) return;
    if (draftRoles.length === 0) {
      setRolesError(t.management.residents.validationRoleRequired);
      return;
    }

    setRolesSaving(true);
    setRolesError(null);
    try {
      const res = await setAdminPersonRoles(activePerson.personId, draftRoles);
      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setRolesError(resolveErrorMessage(res.code, res.message));
        return;
      }
      showToast(t.management.residents.rolesSavedToast);
      await loadDirectory({ silent: true, selectPersonId: activePerson.personId });
    } catch {
      setRolesError(t.management.residents.errorCodes.NETWORK_ERROR);
    } finally {
      setRolesSaving(false);
    }
  };

  const handleLinkApartment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePerson) return;
    if (!linkAptId) {
      setApartmentsError(t.management.residents.validationApartmentRequired);
      return;
    }

    setLinkSaving(true);
    setApartmentsError(null);
    try {
      const res = await linkAdminPersonApartment(activePerson.personId, {
        apartmentId: linkAptId,
        relationshipType: linkRelType,
        isPrimaryContact: linkPrimary,
        canViewFinances: linkFinance,
      });
      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setApartmentsError(resolveErrorMessage(res.code, res.message));
        return;
      }
      setLinkPrimary(false);
      setLinkFinance(false);
      showToast(t.management.residents.apartmentLinkedToast);
      await loadDirectory({ silent: true, selectPersonId: activePerson.personId });
    } catch {
      setApartmentsError(t.management.residents.errorCodes.NETWORK_ERROR);
    } finally {
      setLinkSaving(false);
    }
  };

  const openEditLinkModal = (link: AdminPersonApartmentLink) => {
    setEditRelError(null);
    setEditingLink(link);
    setEditRelType(link.relationshipType);
    setEditRelPrimary(link.isPrimaryContact);
    setEditRelFinance(link.canViewFinances);
    setEditRelValidFrom(toDateInputValue(link.validFrom));
    setEditRelValidTo(toDateInputValue(link.validTo));
  };

  const handleSaveEditLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePerson || !editingLink) return;

    setEditRelSaving(true);
    setEditRelError(null);
    try {
      const res = await updateAdminPersonApartment(activePerson.personId, editingLink.relationshipId, {
        relationshipType: editRelType,
        isPrimaryContact: editRelPrimary,
        canViewFinances: editRelFinance,
        validFrom: editRelValidFrom || undefined,
        validTo: editRelValidTo.trim() ? editRelValidTo.trim() : null,
      });
      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setEditRelError(resolveErrorMessage(res.code, res.message));
        return;
      }
      setEditingLink(null);
      showToast(t.management.residents.relSavedToast);
      await loadDirectory({ silent: true, selectPersonId: activePerson.personId });
    } catch {
      setEditRelError(t.management.residents.errorCodes.NETWORK_ERROR);
    } finally {
      setEditRelSaving(false);
    }
  };

  const openEditPersonModal = () => {
    if (!activePerson) return;
    setEditPersonError(null);
    setEditPersonName(activePerson.legalOriginalName);
    setEditPersonEmail(activePerson.email ?? '');
    setEditPersonPhone(activePerson.phone ?? '');
    setEditPersonLang(activePerson.preferredLanguage);
    setEditPersonOpen(true);
  };

  const handleSaveEditPerson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePerson) return;
    const trimmedName = editPersonName.trim();
    const trimmedEmail = editPersonEmail.trim();
    if (!trimmedName || !trimmedEmail || !trimmedEmail.includes('@')) {
      setEditPersonError(t.management.residents.validationNameEmailRole);
      return;
    }

    setEditPersonSaving(true);
    setEditPersonError(null);
    try {
      const res = await updateAdminPerson(activePerson.personId, {
        legalOriginalName: trimmedName,
        email: trimmedEmail,
        phone: editPersonPhone.trim() || null,
        preferredLanguage: editPersonLang,
      });
      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setEditPersonError(resolveErrorMessage(res.code, res.message));
        return;
      }
      setEditPersonOpen(false);
      showToast(t.management.residents.personUpdatedToast);
      await loadDirectory({ silent: true, selectPersonId: activePerson.personId });
    } catch {
      setEditPersonError(t.management.residents.errorCodes.NETWORK_ERROR);
    } finally {
      setEditPersonSaving(false);
    }
  };

  const openTransferModal = (link: AdminPersonApartmentLink) => {
    setTransferError(null);
    setTransferLink(link);
    const candidates = apartments.filter((a) => a.apartmentId !== link.apartmentId);
    setTransferTargetAptId(candidates[0]?.apartmentId ?? '');
    setTransferRelType(link.relationshipType);
    setTransferPrimary(link.isPrimaryContact);
    setTransferFinance(link.canViewFinances);
    setTransferDate(new Date().toISOString().slice(0, 10));
    setTransferReason('');
    setTransferSourceOcc('');
    setTransferTargetOcc('');
  };

  const handleSaveTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePerson || !transferLink) return;
    if (!transferTargetAptId) {
      setTransferError(t.management.residents.validationApartmentRequired);
      return;
    }

    setTransferSaving(true);
    setTransferError(null);
    try {
      const res = await transferAdminApartmentLink({
        sourceRelationshipId: transferLink.relationshipId,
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
        setTransferError(resolveErrorMessage(res.code, res.message));
        return;
      }
      const nextCode = formatApartmentCode(
        res.data.targetApartmentId,
        res.data.block,
        res.data.unitNumber
      );
      setTransferLink(null);
      showToast(format(t.management.aptDetails.transferSavedToast, { target: nextCode }));
      await loadDirectory({ silent: true, selectPersonId: activePerson.personId });
    } catch {
      setTransferError(t.management.residents.errorCodes.NETWORK_ERROR);
    } finally {
      setTransferSaving(false);
    }
  };

  const handleUnlinkApartment = async (relationshipId: string) => {
    if (!activePerson) return;
    setApartmentActionKey(`unlink:${relationshipId}`);
    setApartmentsError(null);
    try {
      const res = await unlinkAdminPersonApartment(activePerson.personId, relationshipId);
      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setApartmentsError(resolveErrorMessage(res.code, res.message));
        return;
      }
      showToast(t.management.residents.apartmentUnlinkedToast);
      await loadDirectory({ silent: true, selectPersonId: activePerson.personId });
    } catch {
      setApartmentsError(t.management.residents.errorCodes.NETWORK_ERROR);
    } finally {
      setApartmentActionKey(null);
    }
  };

  const handleToggleFinance = async (
    apartmentId: string,
    nextCanViewFinances: boolean,
    relationshipId?: string
  ) => {
    if (!activePerson) return;
    setApartmentActionKey(`fin:${apartmentId}`);
    setApartmentsError(null);
    try {
      const res = await setAdminFinanceAccess(
        apartmentId,
        activePerson.personId,
        nextCanViewFinances,
        relationshipId
      );
      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setApartmentsError(resolveErrorMessage(res.code, res.message));
        return;
      }
      showToast(t.management.residents.financeUpdatedToast);
      await loadDirectory({ silent: true, selectPersonId: activePerson.personId });
    } catch {
      setApartmentsError(t.management.residents.errorCodes.NETWORK_ERROR);
    } finally {
      setApartmentActionKey(null);
    }
  };

  const handleStatusChange = async (nextStatus: 'suspended' | 'active') => {
    if (!activePerson) return;
    setSecurityBusy('status');
    setSecurityError(null);
    try {
      const res = await setAdminPersonStatus(activePerson.personId, nextStatus);
      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setSecurityError(resolveErrorMessage(res.code, res.message));
        return;
      }
      if (nextStatus === 'suspended') {
        showToast(
          format(t.management.residents.statusSuspendedToast, {
            count: formatNumber(res.data.revokedSessionsCount),
          })
        );
      } else {
        showToast(t.management.residents.statusReactivatedToast);
      }
      await loadDirectory({ silent: true, selectPersonId: activePerson.personId });
    } catch {
      setSecurityError(t.management.residents.errorCodes.NETWORK_ERROR);
    } finally {
      setSecurityBusy(null);
    }
  };

  const handleRevokeSessions = async () => {
    if (!activePerson) return;
    setSecurityBusy('sessions');
    setSecurityError(null);
    try {
      const res = await revokeAdminPersonSessions(activePerson.personId);
      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setSecurityError(resolveErrorMessage(res.code, res.message));
        return;
      }
      showToast(
        format(t.management.residents.sessionsRevokedToast, {
          count: formatNumber(res.data.revokedCount),
        })
      );
    } catch {
      setSecurityError(t.management.residents.errorCodes.NETWORK_ERROR);
    } finally {
      setSecurityBusy(null);
    }
  };

  const handleIssueToken = async (actionType: 'activation' | 'recovery') => {
    if (!activePerson) return;
    setSecurityBusy(`token:${actionType}`);
    setSecurityError(null);
    setTokenCopied(false);
    setTokenModalError(null);
    try {
      const res = await issueAdminActionToken(activePerson.personId, actionType);
      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setSecurityError(resolveErrorMessage(res.code, res.message));
        return;
      }
      setIssuedToken(res.data);
    } catch {
      setSecurityError(t.management.residents.errorCodes.NETWORK_ERROR);
    } finally {
      setSecurityBusy(null);
    }
  };

  const handleCopyToken = async () => {
    if (!issuedToken) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(issuedToken.token);
      }
      setTokenCopied(true);
      showToast(t.management.residents.tokenCopiedToast);
    } catch {
      setTokenModalError(t.management.residents.errorCodes.NETWORK_ERROR);
    }
  };

  const handleRevokeToken = async () => {
    if (!issuedToken) return;
    setTokenRevoking(true);
    setTokenModalError(null);
    try {
      const res = await revokeAdminActionToken(issuedToken.tokenId);
      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setTokenModalError(resolveErrorMessage(res.code, res.message));
        return;
      }
      setIssuedToken(null);
      showToast(t.management.residents.tokenRevokedToast);
    } catch {
      setTokenModalError(t.management.residents.errorCodes.NETWORK_ERROR);
    } finally {
      setTokenRevoking(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = createName.trim();
    const trimmedEmail = createEmail.trim();
    if (!trimmedName || !trimmedEmail || !trimmedEmail.includes('@') || createRoles.length === 0) {
      setCreateError(t.management.residents.validationNameEmailRole);
      return;
    }
    if (attachInitialApt && !createAptId) {
      setCreateError(t.management.residents.validationApartmentRequired);
      return;
    }

    setCreateSubmitting(true);
    setCreateError(null);
    try {
      const res = await createAdminPerson({
        legalOriginalName: trimmedName,
        email: trimmedEmail,
        phone: createPhone.trim() || undefined,
        preferredLanguage: createLang,
        roles: createRoles,
        apartments: attachInitialApt
          ? [
              {
                apartmentId: createAptId,
                relationshipType: createRelType,
                isPrimaryContact: createPrimary,
                canViewFinances: createFinance,
              },
            ]
          : undefined,
      });

      if (!res.ok) {
        if (res.status === 401) {
          handleApiUnauthorized();
          return;
        }
        setCreateError(resolveErrorMessage(res.code, res.message));
        return;
      }

      setAddOpen(false);
      setCreateName('');
      setCreateEmail('');
      setCreatePhone('');
      setCreateLang('ru');
      setCreateRoles(['TENANT_RESIDENT']);
      setAttachInitialApt(false);
      setCreatePrimary(false);
      setCreateFinance(false);
      setCreateError(null);
      showToast(t.toasts.personAdded);
      await loadDirectory({ silent: true, selectPersonId: res.data.personId });
    } catch {
      setCreateError(t.management.residents.errorCodes.NETWORK_ERROR);
    } finally {
      setCreateSubmitting(false);
    }
  };

  const formatRolesSummary = (roles: SystemRole[]) =>
    roles.map((r) => t.management.residents.systemRoleLabels[r]).join(', ');

  const statusColorClass = (status: AdminPersonStatus) => {
    if (status === 'active') return 'text-success';
    if (status === 'suspended') return 'text-danger';
    return 'text-warning-text';
  };

  const hasActiveFilters = Boolean(search.trim() || roleFilter !== 'all' || statusFilter !== 'all');

  return (
    <div className="space-y-5 min-w-0" data-testid="residents-management-root">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="abr1-page-title font-bold text-primary break-words">
            {t.management.residents.title}
          </h1>
          <p className="text-xs text-on-surface-muted mt-0.5 break-words">
            {t.management.residents.subtitle}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadDirectory({ silent: true })}
            disabled={loading || refreshing}
            className="px-3.5 py-2.5 rounded-xl border border-outline bg-surface-card hover:bg-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 abr1-touch-chip"
            data-testid="residents-refresh-btn"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {t.management.residents.refreshBtn}
          </button>
          <button
            type="button"
            onClick={() => {
              setCreateError(null);
              setAddOpen(true);
            }}
            className="px-4 py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 abr1-touch-chip"
            data-testid="residents-add-btn"
          >
            <Plus className="w-4 h-4" />
            {t.management.residents.addBtn}
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-surface-card border border-outline rounded-2xl p-4 space-y-3 min-w-0">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <div className="relative w-full sm:flex-1 min-w-0 sm:min-w-[200px]">
            <Search className="w-4 h-4 text-on-surface-muted absolute start-3 top-3 md:top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.management.residents.searchPlaceholder}
              className="w-full min-w-0 ps-9 pe-3 py-2 rounded-xl border border-outline bg-surface text-xs text-primary abr1-touch-chip"
              data-testid="residents-search-input"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | AdminPersonStatus)}
            aria-label={t.management.residents.portalAccessLabel}
            className="w-full sm:w-auto min-w-0 px-3 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary abr1-touch-chip"
            data-testid="residents-status-filter"
          >
            <option value="all">{t.management.residents.statusAll}</option>
            <option value="active">{t.management.residents.statusActive}</option>
            <option value="invited">{t.management.residents.statusInvited}</option>
            <option value="suspended">{t.management.residents.statusSuspended}</option>
          </select>
        </div>

        <div className="flex flex-wrap gap-1.5 w-full">
          {(
            [
              { id: 'all', label: t.management.residents.tabAll },
              { id: 'owner', label: t.management.residents.tabOwners },
              { id: 'tenant', label: t.management.residents.tabTenants },
              { id: 'staff', label: t.management.residents.tabStaff },
            ] as const
          ).map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setRoleFilter(r.id)}
              className={`px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer abr1-touch-chip ${
                roleFilter === r.id
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface border border-outline text-on-surface-muted hover:text-primary'
              }`}
              data-testid={`residents-tab-${r.id}`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {/* Loading / Error / Content */}
      {loading ? (
        <div
          className="bg-surface-card border border-outline rounded-2xl p-8 flex items-center justify-center gap-2.5 text-xs text-on-surface-muted"
          data-testid="residents-loading-state"
        >
          <Loader2 className="w-4 h-4 animate-spin text-secondary shrink-0" />
          <span>{t.management.residents.loadingList}</span>
        </div>
      ) : loadError ? (
        <div
          className="bg-danger-surface border border-danger/30 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
          role="alert"
          data-testid="residents-error-state"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertCircle className="w-4 h-4 text-danger shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-xs font-bold text-danger">
                {t.management.residents.loadErrorTitle}
              </div>
              <div className="text-xs text-danger/90 mt-0.5 break-words">{loadError}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadDirectory()}
            className="self-start sm:self-center px-3.5 py-2 rounded-xl bg-surface-card border border-danger/40 text-xs font-semibold text-danger hover:bg-danger hover:text-white cursor-pointer abr1-touch-chip shrink-0"
            data-testid="residents-retry-btn"
          >
            {t.management.residents.refreshBtn}
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div
          className="bg-surface-card border border-outline rounded-2xl p-8 text-center space-y-3"
          data-testid="residents-empty-state"
        >
          <div className="text-sm font-bold text-primary">{t.management.residents.emptyTitle}</div>
          <p className="text-xs text-on-surface-muted max-w-md mx-auto">
            {t.management.residents.emptySub}
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setRoleFilter('all');
                setStatusFilter('all');
              }}
              className="px-4 py-2 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary hover:bg-accent-surface cursor-pointer abr1-touch-chip"
              data-testid="residents-reset-filters-btn"
            >
              {t.management.residents.resetFiltersBtn}
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-w-0">
          {/* Directory List */}
          <div
            className="lg:col-span-7 min-w-0 bg-surface-card border border-outline rounded-2xl divide-y divide-outline overflow-hidden h-fit"
            data-testid="residents-list"
          >
            {filtered.map((p) => {
              const aptText =
                p.apartments.length > 0
                  ? p.apartments
                      .map((a) => formatApartmentCode(a.apartmentId, a.block, a.unitNumber))
                      .join(', ')
                  : t.management.residents.noApartments;
              const isSelected = activePerson?.personId === p.personId;
              return (
                <button
                  key={p.personId}
                  type="button"
                  onClick={() => setSelectedId(p.personId)}
                  className={`w-full p-4 flex flex-wrap items-start justify-between gap-2 sm:gap-3 text-start transition-colors cursor-pointer min-w-0 ${
                    isSelected ? 'bg-accent-surface/50' : 'hover:bg-surface/60'
                  }`}
                  data-testid={`resident-row-${p.personId}`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-sm font-bold text-primary break-words">
                      {p.legalOriginalName}
                    </div>
                    <div className="text-xs text-on-surface-muted break-words">
                      {formatRolesSummary(p.roles)}
                    </div>
                    <div className="text-[11px] text-on-surface-muted tabular-nums break-words">
                      <bdi dir="ltr">{aptText}</bdi> ·{' '}
                      <bdi dir="ltr">{p.email || t.management.residents.noEmail}</bdi>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-semibold shrink-0 ${statusColorClass(p.status)}`}
                    data-testid={`resident-status-${p.personId}`}
                  >
                    {t.management.residents.statusLabels[p.status]}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Detail Inspector */}
          {activePerson && (
            <div
              className="lg:col-span-5 min-w-0 bg-surface-card border border-outline rounded-2xl p-4 sm:p-5 space-y-5 h-fit"
              data-testid="resident-inspector"
            >
              <div className="flex items-start justify-between gap-2 min-w-0">
                <div className="min-w-0 flex-1">
                  <div className="text-xs text-on-surface-muted break-words">
                    {formatRolesSummary(activePerson.roles)}
                  </div>
                  <h2 className="text-lg font-bold text-primary mt-0.5 break-words">
                    {activePerson.legalOriginalName}
                  </h2>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                    <span className={`font-semibold ${statusColorClass(activePerson.status)}`}>
                      {t.management.residents.statusLabels[activePerson.status]}
                    </span>
                    <span className="text-on-surface-muted">·</span>
                    <span className="text-on-surface-muted tabular-nums">
                      <bdi dir="ltr">{activePerson.personId}</bdi>
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={openEditPersonModal}
                  data-testid="inspector-edit-person-btn"
                  className="px-3 py-2 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer shrink-0 min-h-[40px]"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{t.management.residents.editPersonBtn}</span>
                </button>
              </div>

              <dl className="space-y-2.5 text-xs pt-3 border-t border-outline min-w-0">
                <div className="flex flex-wrap justify-between gap-2 min-w-0">
                  <dt className="text-on-surface-muted">{t.management.residents.emailLabel}</dt>
                  <dd className="font-semibold text-primary min-w-0 break-all text-end">
                    <bdi dir="ltr">{activePerson.email || t.management.residents.noEmail}</bdi>
                  </dd>
                </div>
                <div className="flex flex-wrap justify-between gap-2 min-w-0">
                  <dt className="text-on-surface-muted">{t.management.residents.phoneLabel}</dt>
                  <dd className="font-semibold text-primary tabular-nums min-w-0 break-all text-end">
                    <bdi dir="ltr">{activePerson.phone || t.management.residents.noPhone}</bdi>
                  </dd>
                </div>
                <div className="flex flex-wrap justify-between gap-2 min-w-0">
                  <dt className="text-on-surface-muted">{t.management.residents.languageLabel}</dt>
                  <dd className="font-semibold text-primary text-end">
                    {TRANSLATIONS[activePerson.preferredLanguage]?.label ??
                      activePerson.preferredLanguage}
                  </dd>
                </div>
              </dl>

              {/* System Roles Section */}
              <div className="pt-4 border-t border-outline space-y-3 min-w-0">
                <div className="text-xs font-bold text-primary">
                  {t.management.residents.rolesSectionTitle}
                </div>
                <div className="grid grid-cols-1 gap-1.5 min-w-0">
                  {ALL_SYSTEM_ROLES.map((role) => {
                    const checked = draftRoles.includes(role);
                    return (
                      <label
                        key={role}
                        className="flex items-center gap-2.5 px-3 py-2 rounded-xl border border-outline bg-surface hover:bg-accent-surface/30 cursor-pointer min-h-[44px] min-w-0"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleDraftRole(role)}
                          className="w-4 h-4 accent-primary shrink-0"
                          data-testid={`inspector-role-checkbox-${role}`}
                        />
                        <span className="text-xs font-medium text-primary break-words min-w-0">
                          {t.management.residents.systemRoleLabels[role]}
                        </span>
                      </label>
                    );
                  })}
                </div>
                {rolesError && (
                  <div
                    className="p-2.5 rounded-xl bg-danger-surface text-danger text-xs break-words"
                    role="alert"
                    data-testid="inspector-roles-error"
                  >
                    {rolesError}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => void handleSaveRoles()}
                  disabled={rolesSaving || !rolesDirty}
                  className="w-full py-2.5 px-4 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold cursor-pointer disabled:opacity-50 min-h-[44px]"
                  data-testid="inspector-save-roles-btn"
                >
                  {rolesSaving
                    ? t.management.residents.savingLabel
                    : t.management.residents.saveRolesBtn}
                </button>
              </div>

              {/* Linked Apartments Section */}
              <div className="pt-4 border-t border-outline space-y-3 min-w-0">
                <div className="text-xs font-bold text-primary">
                  {t.management.residents.apartmentsLabel}
                </div>

                {activePerson.apartments.length === 0 ? (
                  <p className="text-xs text-on-surface-muted" data-testid="inspector-no-apartments">
                    {t.management.residents.noApartments}
                  </p>
                ) : (
                  <div className="space-y-2.5 min-w-0">
                    {activePerson.apartments.map((link) => {
                      const finBusy = apartmentActionKey === `fin:${link.apartmentId}`;
                      const unlinkBusy = apartmentActionKey === `unlink:${link.relationshipId}`;
                      const displayCode = formatApartmentCode(
                        link.apartmentId,
                        link.block,
                        link.unitNumber
                      );
                      return (
                        <div
                          key={link.relationshipId}
                          className="p-3 rounded-xl border border-outline bg-surface space-y-2 min-w-0"
                          data-testid={`inspector-apt-link-${link.apartmentId}`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedAdminApartmentId(link.apartmentId);
                                setManagementRoute('apartment-details');
                              }}
                              className="text-xs font-bold text-secondary hover:underline cursor-pointer tabular-nums"
                            >
                              <bdi dir="ltr">{displayCode}</bdi>
                            </button>
                            <span className="text-[11px] text-on-surface-muted break-words">
                              {t.management.residents.relationshipLabels[link.relationshipType]}
                              {link.isPrimaryContact
                                ? ` · ${t.management.residents.primaryContactLabel}`
                                : ''}
                            </span>
                          </div>

                          <div className="text-[11px] text-on-surface-muted">
                            {link.canViewFinances
                              ? t.management.residents.financeAllowed
                              : t.management.residents.financeRestricted}
                            {link.validFrom && (
                              <>
                                {' · '}
                                {format(t.management.residents.sinceLabel, {
                                  date: formatDate(link.validFrom),
                                })}
                              </>
                            )}
                          </div>

                          <div className="flex flex-wrap gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                void handleToggleFinance(
                                  link.apartmentId,
                                  !link.canViewFinances,
                                  link.relationshipId
                                )
                              }
                              disabled={Boolean(apartmentActionKey)}
                              className="flex-1 min-w-[120px] px-3 py-2 rounded-xl border border-outline bg-surface-card hover:bg-accent-surface text-[11px] font-semibold text-primary cursor-pointer disabled:opacity-50 min-h-[44px]"
                              data-testid={`toggle-finance-${link.apartmentId}`}
                            >
                              {finBusy
                                ? t.management.residents.savingLabel
                                : t.management.residents.toggleFinanceBtn}
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditLinkModal(link)}
                              disabled={Boolean(apartmentActionKey)}
                              className="px-3 py-2 rounded-xl border border-outline bg-surface-card hover:bg-accent-surface text-[11px] font-semibold text-primary inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 min-h-[44px]"
                              data-testid={`edit-rel-${link.apartmentId}`}
                            >
                              <Edit3 className="w-3.5 h-3.5 shrink-0" />
                              <span>{t.management.residents.editRelBtn}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openTransferModal(link)}
                              disabled={Boolean(apartmentActionKey) || apartments.length < 2}
                              className="px-3 py-2 rounded-xl border border-outline bg-surface-card hover:bg-accent-surface text-[11px] font-semibold text-primary inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 min-h-[44px]"
                              data-testid={`transfer-apt-${link.apartmentId}`}
                            >
                              <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" />
                              <span>{t.management.aptDetails.transferRelBtn}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleUnlinkApartment(link.relationshipId)}
                              disabled={Boolean(apartmentActionKey)}
                              className="px-3 py-2 rounded-xl border border-danger/30 bg-danger-surface/60 hover:bg-danger hover:text-white text-[11px] font-semibold text-danger inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 min-h-[44px]"
                              data-testid={`unlink-apt-${link.apartmentId}`}
                            >
                              <Trash2 className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                {unlinkBusy
                                  ? t.management.residents.savingLabel
                                  : t.management.residents.unlinkBtn}
                              </span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {apartmentsError && (
                  <div
                    className="p-2.5 rounded-xl bg-danger-surface text-danger text-xs break-words"
                    role="alert"
                    data-testid="inspector-apartments-error"
                  >
                    {apartmentsError}
                  </div>
                )}

                <form
                  onSubmit={handleLinkApartment}
                  className="p-3 rounded-xl border border-outline bg-surface space-y-2.5 min-w-0"
                  data-testid="inspector-link-apartment-form"
                >
                  <div className="text-xs font-semibold text-primary flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-secondary shrink-0" />
                    <span>{t.management.residents.linkApartmentTitle}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
                    <select
                      value={linkAptId}
                      onChange={(e) => setLinkAptId(e.target.value)}
                      aria-label={t.management.residents.apartmentLabel}
                      className="w-full min-w-0 px-2.5 py-2 rounded-xl border border-outline bg-surface-card text-xs text-primary min-h-[44px]"
                      data-testid="link-apartment-select"
                    >
                      {apartments.map((a) => (
                        <option key={a.apartmentId} value={a.apartmentId}>
                          {formatApartmentCode(a.apartmentId, a.block, a.unitNumber)}
                          {a.layout ? ` (${a.layout})` : ''}
                        </option>
                      ))}
                    </select>
                    <select
                      value={linkRelType}
                      onChange={(e) => setLinkRelType(e.target.value as ApartmentRelationshipType)}
                      aria-label={t.management.residents.relationshipTypeLabel}
                      className="w-full min-w-0 px-2.5 py-2 rounded-xl border border-outline bg-surface-card text-xs text-primary min-h-[44px]"
                      data-testid="link-relationship-select"
                    >
                      {ALL_RELATIONSHIP_TYPES.map((rt) => (
                        <option key={rt} value={rt}>
                          {t.management.residents.relationshipLabels[rt]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-wrap gap-3 text-xs">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer min-h-[36px]">
                      <input
                        type="checkbox"
                        checked={linkPrimary}
                        onChange={(e) => setLinkPrimary(e.target.checked)}
                        className="w-4 h-4 accent-primary"
                      />
                      <span className="text-on-surface">
                        {t.management.residents.primaryContactLabel}
                      </span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer min-h-[36px]">
                      <input
                        type="checkbox"
                        checked={linkFinance}
                        onChange={(e) => setLinkFinance(e.target.checked)}
                        className="w-4 h-4 accent-primary"
                        data-testid="link-finance-checkbox"
                      />
                      <span className="text-on-surface">
                        {t.management.residents.financeAccessLabel}
                      </span>
                    </label>
                  </div>
                  <button
                    type="submit"
                    disabled={linkSaving || apartments.length === 0}
                    className="w-full py-2 px-3 rounded-xl border border-outline bg-surface-card hover:bg-primary hover:text-on-primary text-xs font-semibold text-primary cursor-pointer disabled:opacity-50 min-h-[44px]"
                    data-testid="link-apartment-submit-btn"
                  >
                    {linkSaving
                      ? t.management.residents.savingLabel
                      : t.management.residents.linkApartmentBtn}
                  </button>
                </form>
              </div>

              {/* Relationship History Section */}
              <div
                className="pt-4 border-t border-outline space-y-2.5 min-w-0"
                data-testid="inspector-apartment-history"
              >
                <div className="text-xs font-bold text-primary flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-secondary shrink-0" />
                  <span>{t.management.residents.historyTitle}</span>
                </div>
                {(activePerson.apartmentHistory ?? []).length === 0 ? (
                  <p className="text-xs text-on-surface-muted">{t.management.residents.historyEmpty}</p>
                ) : (
                  <div className="space-y-2">
                    {(activePerson.apartmentHistory ?? []).map((hist) => (
                      <div
                        key={hist.relationshipId}
                        className="p-2.5 rounded-xl border border-outline bg-surface text-[11px] flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-primary tabular-nums">
                            <bdi dir="ltr">
                              {formatApartmentCode(hist.apartmentId, hist.block, hist.unitNumber)}
                            </bdi>
                          </span>
                          <span className="text-on-surface-muted">
                            · {t.management.residents.relationshipLabels[hist.relationshipType]}
                          </span>
                        </div>
                        <span className="text-on-surface-muted tabular-nums">
                          {format(t.management.residents.periodRange, {
                            from: formatDate(hist.validFrom),
                            to: hist.validTo
                              ? formatDate(hist.validTo)
                              : t.management.residents.endedLabel,
                          })}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Security & Tokens Section */}
              <div className="pt-4 border-t border-outline space-y-2.5 min-w-0">
                <div className="text-xs font-bold text-primary">
                  {t.management.residents.securityActionsTitle}
                </div>

                {securityError && (
                  <div
                    className="p-2.5 rounded-xl bg-danger-surface text-danger text-xs break-words"
                    role="alert"
                    data-testid="inspector-security-error"
                  >
                    {securityError}
                  </div>
                )}

                <button
                  type="button"
                  disabled={Boolean(securityBusy)}
                  onClick={() =>
                    void handleStatusChange(
                      activePerson.status === 'suspended' ? 'active' : 'suspended'
                    )
                  }
                  className={`w-full py-2.5 px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 min-h-[44px] ${
                    activePerson.status === 'suspended'
                      ? 'bg-success-surface text-success hover:bg-success hover:text-white'
                      : 'bg-danger-surface text-danger hover:bg-danger hover:text-white'
                  }`}
                  data-testid="inspector-toggle-status-btn"
                >
                  {activePerson.status === 'suspended' ? (
                    <>
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>{t.management.residents.activateAccessBtn}</span>
                    </>
                  ) : (
                    <>
                      <ShieldOff className="w-4 h-4 shrink-0" />
                      <span>{t.management.residents.suspendAccessBtn}</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={Boolean(securityBusy)}
                  onClick={() => void handleRevokeSessions()}
                  className="w-full py-2.5 px-4 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 min-h-[44px]"
                  data-testid="inspector-revoke-sessions-btn"
                >
                  <UserX className="w-4 h-4 shrink-0" />
                  <span>{t.management.residents.revokeSessionsBtn}</span>
                </button>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={Boolean(securityBusy) || activePerson.status === 'suspended'}
                    onClick={() => void handleIssueToken('activation')}
                    className="py-2.5 px-3 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed min-h-[44px]"
                    data-testid="inspector-issue-activation-btn"
                  >
                    <KeyRound className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {t.management.residents.issueActivationTokenBtn}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(securityBusy) || activePerson.status !== 'active'}
                    onClick={() => void handleIssueToken('recovery')}
                    className="py-2.5 px-3 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed min-h-[44px]"
                    data-testid="inspector-issue-recovery-btn"
                  >
                    <KeyRound className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {t.management.residents.issueRecoveryTokenBtn}
                    </span>
                  </button>
                </div>

                {activePerson.status === 'suspended' ? (
                  <p className="text-[11px] text-on-surface-muted break-words">
                    {t.management.residents.suspendedTokenBlockedHint}
                  </p>
                ) : activePerson.status === 'invited' ? (
                  <p className="text-[11px] text-on-surface-muted break-words">
                    {t.management.residents.recoveryActiveOnlyHint}
                  </p>
                ) : null}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Edit Relationship Modal */}
      <Modal
        open={Boolean(editingLink)}
        onClose={() => {
          if (!editRelSaving) setEditingLink(null);
        }}
        title={format(t.management.residents.editRelModalTitle, {
          apt: editingLink
            ? formatApartmentCode(editingLink.apartmentId, editingLink.block, editingLink.unitNumber)
            : '',
        })}
      >
        {editingLink && (
          <form onSubmit={handleSaveEditLink} className="space-y-4">
            {editRelError && (
              <div
                className="p-3 rounded-xl bg-danger-surface text-danger text-xs break-words"
                role="alert"
              >
                {editRelError}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.residents.relationshipTypeLabel}
              </label>
              <select
                value={editRelType}
                onChange={(e) => {
                  setEditRelError(null);
                  setEditRelType(e.target.value as ApartmentRelationshipType);
                }}
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              >
                {ALL_RELATIONSHIP_TYPES.map((rt) => (
                  <option key={rt} value={rt}>
                    {t.management.residents.relationshipLabels[rt]}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-on-surface mb-1">
                  {t.management.residents.validFromLabel}
                </label>
                <input
                  type="date"
                  dir="ltr"
                  value={editRelValidFrom}
                  onChange={(e) => {
                    setEditRelError(null);
                    setEditRelValidFrom(e.target.value);
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-on-surface mb-1">
                  {t.management.residents.validToLabel}
                </label>
                <input
                  type="date"
                  dir="ltr"
                  value={editRelValidTo}
                  onChange={(e) => {
                    setEditRelError(null);
                    setEditRelValidTo(e.target.value);
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-4 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editRelPrimary}
                  onChange={(e) => setEditRelPrimary(e.target.checked)}
                  className="w-4 h-4 accent-primary"
                />
                <span>{t.management.residents.primaryContactLabel}</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editRelFinance}
                  onChange={(e) => setEditRelFinance(e.target.checked)}
                  className="w-4 h-4 accent-primary"
                />
                <span>{t.management.residents.financeAccessLabel}</span>
              </label>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingLink(null)}
                disabled={editRelSaving}
                className="px-4 py-2.5 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={editRelSaving}
                className="px-4 py-2.5 rounded-xl bg-primary text-on-primary text-xs font-semibold cursor-pointer disabled:opacity-60 inline-flex items-center gap-2"
              >
                {editRelSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                {t.common.save}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Edit Person Modal */}
      <Modal
        open={editPersonOpen}
        onClose={() => {
          if (!editPersonSaving) setEditPersonOpen(false);
        }}
        title={t.management.residents.editPersonModalTitle}
      >
        <form onSubmit={handleSaveEditPerson} className="space-y-4" data-testid="edit-person-form">
          {editPersonError && (
            <div
              className="p-3 rounded-xl bg-danger-surface text-danger text-xs break-words"
              role="alert"
            >
              {editPersonError}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.residents.fullNameLabel}
            </label>
            <input
              type="text"
              value={editPersonName}
              onChange={(e) => {
                setEditPersonError(null);
                setEditPersonName(e.target.value);
              }}
              data-testid="edit-person-name"
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.residents.emailLabel}
              </label>
              <input
                type="email"
                dir="ltr"
                value={editPersonEmail}
                onChange={(e) => {
                  setEditPersonError(null);
                  setEditPersonEmail(e.target.value);
                }}
                data-testid="edit-person-email"
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary text-start"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.residents.phoneLabel}
              </label>
              <input
                type="text"
                dir="ltr"
                value={editPersonPhone}
                onChange={(e) => setEditPersonPhone(e.target.value)}
                data-testid="edit-person-phone"
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary text-start"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.residents.languageLabel}
            </label>
            <select
              value={editPersonLang}
              onChange={(e) => setEditPersonLang(e.target.value as LanguageCode)}
              data-testid="edit-person-lang"
              className="w-full px-3 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
            >
              {SUPPORTED_LANGUAGES.map((code) => (
                <option key={code} value={code}>
                  {TRANSLATIONS[code].label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditPersonOpen(false)}
              disabled={editPersonSaving}
              className="px-4 py-2.5 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary cursor-pointer"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={editPersonSaving}
              data-testid="edit-person-save-btn"
              className="px-4 py-2.5 rounded-xl bg-primary text-on-primary text-xs font-semibold cursor-pointer disabled:opacity-60 inline-flex items-center gap-2"
            >
              {editPersonSaving && <Loader2 className="w-4 h-4 animate-spin" />}
              {t.common.saveChanges}
            </button>
          </div>
        </form>
      </Modal>

      {/* Transfer Apartment Modal */}
      <Modal
        open={Boolean(transferLink)}
        onClose={() => {
          if (!transferSaving) setTransferLink(null);
        }}
        title={format(t.management.aptDetails.transferModalTitle, {
          name: activePerson?.legalOriginalName ?? '',
        })}
      >
        {transferLink && (
          <form onSubmit={handleSaveTransfer} className="space-y-4">
            <div className="p-3 rounded-xl bg-surface border border-outline text-xs text-on-surface-muted">
              {format(t.management.aptDetails.transferSubtitle, {
                apt: formatApartmentCode(
                  transferLink.apartmentId,
                  transferLink.block,
                  transferLink.unitNumber
                ),
              })}
            </div>

            {transferError && (
              <div
                className="p-3 rounded-xl bg-danger-surface text-danger text-xs break-words"
                role="alert"
              >
                {transferError}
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
                  data-testid="res-transfer-target-select"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
                >
                  {apartments
                    .filter((a) => a.apartmentId !== transferLink.apartmentId)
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
                  data-testid="res-transfer-reltype-select"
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
                  data-testid="res-transfer-reason"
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
                onClick={() => setTransferLink(null)}
                disabled={transferSaving}
                className="px-4 py-2.5 rounded-xl border border-outline bg-surface text-xs font-semibold text-primary cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={transferSaving || !transferTargetAptId}
                data-testid="res-transfer-submit-btn"
                className="px-4 py-2.5 rounded-xl bg-primary text-on-primary text-xs font-semibold cursor-pointer disabled:opacity-60 inline-flex items-center gap-2"
              >
                {transferSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                {t.management.aptDetails.transferSubmitBtn}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Create User Modal */}
      <Modal
        open={addOpen}
        onClose={() => {
          if (!createSubmitting) setAddOpen(false);
        }}
        title={t.management.residents.addModalTitle}
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4" data-testid="create-person-form">
          {createError && (
            <div
              className="p-3 rounded-xl bg-danger-surface text-danger text-xs break-words"
              role="alert"
              data-testid="create-person-error"
            >
              {createError}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.residents.fullNameLabel}
            </label>
            <input
              type="text"
              value={createName}
              onChange={(e) => {
                setCreateError(null);
                setCreateName(e.target.value);
              }}
              placeholder={t.management.residents.fullNamePlaceholder}
              className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              data-testid="create-person-name"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.residents.emailLabel}
              </label>
              <input
                type="email"
                dir="ltr"
                value={createEmail}
                onChange={(e) => {
                  setCreateError(null);
                  setCreateEmail(e.target.value);
                }}
                placeholder={t.management.residents.emailPlaceholder}
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary text-start"
                data-testid="create-person-email"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-on-surface mb-1">
                {t.management.residents.phoneLabel}
              </label>
              <input
                type="text"
                dir="ltr"
                value={createPhone}
                onChange={(e) => setCreatePhone(e.target.value)}
                placeholder={t.management.residents.phonePlaceholder}
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary text-start"
                data-testid="create-person-phone"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-on-surface mb-1">
              {t.management.residents.languageLabel}
            </label>
            <select
              value={createLang}
              onChange={(e) => setCreateLang(e.target.value as LanguageCode)}
              className="w-full px-3 py-2.5 rounded-xl border border-outline bg-surface text-sm text-primary"
              data-testid="create-person-lang"
            >
              {SUPPORTED_LANGUAGES.map((code) => (
                <option key={code} value={code}>
                  {TRANSLATIONS[code].label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="text-xs font-semibold text-on-surface mb-1.5">
              {t.management.residents.rolesSectionTitle}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {ALL_SYSTEM_ROLES.map((role) => (
                <label
                  key={role}
                  className="flex items-center gap-2 px-3 py-2 rounded-xl border border-outline bg-surface cursor-pointer min-h-[44px]"
                >
                  <input
                    type="checkbox"
                    checked={createRoles.includes(role)}
                    onChange={() => toggleCreateRole(role)}
                    className="w-4 h-4 accent-primary shrink-0"
                    data-testid={`create-role-checkbox-${role}`}
                  />
                  <span className="text-xs text-primary break-words">
                    {t.management.residents.systemRoleLabels[role]}
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div className="p-3 rounded-xl border border-outline bg-surface space-y-3">
            <label className="flex items-center gap-2 cursor-pointer min-h-[36px]">
              <input
                type="checkbox"
                checked={attachInitialApt}
                onChange={(e) => setAttachInitialApt(e.target.checked)}
                className="w-4 h-4 accent-primary"
                data-testid="create-attach-apartment-checkbox"
              />
              <span className="text-xs font-semibold text-primary">
                {t.management.residents.attachInitialApartmentLabel}
              </span>
            </label>

            {attachInitialApt && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    value={createAptId}
                    onChange={(e) => setCreateAptId(e.target.value)}
                    aria-label={t.management.residents.apartmentLabel}
                    className="w-full px-3 py-2 rounded-xl border border-outline bg-surface-card text-xs text-primary min-h-[44px]"
                    data-testid="create-person-apt"
                  >
                    {apartments.map((a) => (
                      <option key={a.apartmentId} value={a.apartmentId}>
                        {formatApartmentCode(a.apartmentId, a.block, a.unitNumber)}
                        {a.layout ? ` (${a.layout})` : ''}
                      </option>
                    ))}
                  </select>
                  <select
                    value={createRelType}
                    onChange={(e) =>
                      setCreateRelType(e.target.value as ApartmentRelationshipType)
                    }
                    aria-label={t.management.residents.relationshipTypeLabel}
                    className="w-full px-3 py-2 rounded-xl border border-outline bg-surface-card text-xs text-primary min-h-[44px]"
                    data-testid="create-person-rel"
                  >
                    {ALL_RELATIONSHIP_TYPES.map((rt) => (
                      <option key={rt} value={rt}>
                        {t.management.residents.relationshipLabels[rt]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-wrap gap-3 text-xs">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createPrimary}
                      onChange={(e) => setCreatePrimary(e.target.checked)}
                      className="w-4 h-4 accent-primary"
                    />
                    <span>{t.management.residents.primaryContactLabel}</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createFinance}
                      onChange={(e) => setCreateFinance(e.target.checked)}
                      className="w-4 h-4 accent-primary"
                    />
                    <span>{t.management.residents.financeAccessLabel}</span>
                  </label>
                </div>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={createSubmitting}
            className="w-full py-2.5 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold cursor-pointer disabled:opacity-50 min-h-[44px]"
            data-testid="create-person-submit-btn"
          >
            {createSubmitting
              ? t.management.residents.savingLabel
              : t.management.residents.createInviteBtn}
          </button>
        </form>
      </Modal>

      {/* One-Time Token Modal */}
      <Modal
        open={Boolean(issuedToken)}
        onClose={() => {
          if (!tokenRevoking) setIssuedToken(null);
        }}
        title={t.management.residents.tokenModalTitle}
      >
        {issuedToken && (
          <div className="space-y-4" data-testid="one-time-token-modal">
            <div className="p-3 rounded-xl bg-warning-surface text-warning-text text-xs break-words">
              {t.management.residents.tokenOneTimeWarning}
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="text-on-surface-muted">
                {issuedToken.actionType === 'activation'
                  ? t.management.residents.tokenActionActivation
                  : t.management.residents.tokenActionRecovery}
              </div>
              <div
                className="p-3 rounded-xl border border-outline bg-surface font-mono text-xs text-primary break-all select-all"
                data-testid="issued-token-value"
              >
                <bdi dir="ltr">{issuedToken.token}</bdi>
              </div>
              <div className="text-[11px] text-on-surface-muted tabular-nums">
                {t.management.residents.tokenExpiresLabel}:{' '}
                <bdi dir="ltr">{formatDateTime(issuedToken.expiresAt)}</bdi>
              </div>
            </div>

            {tokenModalError && (
              <div className="p-2.5 rounded-xl bg-danger-surface text-danger text-xs break-words">
                {tokenModalError}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleCopyToken()}
                className="flex-1 min-w-[140px] py-2.5 px-4 rounded-xl bg-primary hover:bg-secondary text-on-primary text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer min-h-[44px]"
                data-testid="copy-token-btn"
              >
                {tokenCopied ? (
                  <Check className="w-4 h-4 shrink-0" />
                ) : (
                  <Copy className="w-4 h-4 shrink-0" />
                )}
                <span>{t.management.residents.copyTokenBtn}</span>
              </button>
              <button
                type="button"
                disabled={tokenRevoking}
                onClick={() => void handleRevokeToken()}
                className="py-2.5 px-4 rounded-xl border border-danger/40 bg-danger-surface text-danger hover:bg-danger hover:text-white text-xs font-semibold cursor-pointer disabled:opacity-50 min-h-[44px]"
                data-testid="revoke-token-btn"
              >
                {tokenRevoking
                  ? t.management.residents.savingLabel
                  : t.management.residents.revokeTokenBtn}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
