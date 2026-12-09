import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  buildInitialApartments,
  INITIAL_ANNOUNCEMENTS,
  INITIAL_AUDIT_LOG,
  INITIAL_DOCUMENTS,
  INITIAL_NOTIFICATION_PREFS,
  INITIAL_PEOPLE,
  INITIAL_REQUESTS,
  INITIAL_SETTINGS,
  INITIAL_TRANSACTIONS,
  SINK_PHOTO_2,
} from '../data/seedData';
import {
  detectBrowserLanguage,
  getDictionary,
  interpolate,
  isValidLanguageCode,
  localizePeriodLabel,
  translateDomainKey,
} from '../i18n/translations';
import { App as CapacitorApp } from '@capacitor/app';
import {
  Announcement,
  Apartment,
  AuditLogEntry,
  AuthRoute,
  AuthUser,
  BackendNotificationPrefs,
  ComplexDocument,
  ComplexSettings,
  LanguageCode,
  LiveAnnouncementAudience,
  LiveAnnouncementItem,
  LiveAnnouncementStatus,
  LiveDocumentCategory,
  LiveDocumentItem,
  LiveDocumentVisibility,
  MaintenanceRequest,
  ManagementRoute,
  NotificationPrefs,
  OccupancyStatus,
  Person,
  PortalMode,
  RequestPriority,
  RequestStatus,
  ResidentRoute,
  ServiceDeskRequestItem,
  SystemRole,
  Transaction,
} from '../types/abr1';
import {
  activateAccount,
  changeAccountPassword,
  clearMemoryAuthTokens,
  completeAccountRecovery,
  fetchAuthSession,
  isNativeApkShell,
  loginAccount,
  logoutAccount,
  requestAccountRecovery,
  updateMyNotificationPrefs,
  updateMyProfile,
} from '../services/apiClient';
import {
  createAnnouncementApi,
  deleteDocumentApi,
  listAnnouncementsApi,
  listDocumentsApi,
  markAnnouncementReadApi,
  publishDocumentApi,
  updateAnnouncementApi,
  uploadDocumentApi,
} from '../services/commsApi';
import { listServiceDeskRequests } from '../services/serviceDeskApi';
import { formatApartmentCode, formatMonthYearForLocale, formatTRY, getNowFormatted, getTodayFormatted } from '../utils/formatters';

const DEFAULT_BACKEND_NOTIFICATION_PREFS: BackendNotificationPrefs = {
  charges: true,
  payments: true,
  requests: true,
  announcements: true,
  documents: true,
};

interface PersistedState {
  apartments: Apartment[];
  people: Person[];
  transactions: Transaction[];
  requests: MaintenanceRequest[];
  announcements: Announcement[];
  documents: ComplexDocument[];
  auditLog: AuditLogEntry[];
  notificationPrefs: NotificationPrefs;
  settings: ComplexSettings;
  language: LanguageCode;
}

const STORAGE_KEY = 'abr1_portal_state_v1';

function loadInitialState(): PersistedState {
  const detectedLang = detectBrowserLanguage();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      return {
        apartments: parsed.apartments ?? buildInitialApartments(),
        people: parsed.people ?? INITIAL_PEOPLE,
        transactions: parsed.transactions ?? INITIAL_TRANSACTIONS,
        requests: parsed.requests ?? INITIAL_REQUESTS,
        announcements: parsed.announcements ?? INITIAL_ANNOUNCEMENTS,
        documents: parsed.documents ?? INITIAL_DOCUMENTS,
        auditLog: parsed.auditLog ?? INITIAL_AUDIT_LOG,
        notificationPrefs: parsed.notificationPrefs ?? INITIAL_NOTIFICATION_PREFS,
        settings: parsed.settings ?? INITIAL_SETTINGS,
        language: isValidLanguageCode(parsed.language) ? parsed.language : detectedLang,
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    apartments: buildInitialApartments(),
    people: INITIAL_PEOPLE,
    transactions: INITIAL_TRANSACTIONS,
    requests: INITIAL_REQUESTS,
    announcements: INITIAL_ANNOUNCEMENTS,
    documents: INITIAL_DOCUMENTS,
    auditLog: INITIAL_AUDIT_LOG,
    notificationPrefs: INITIAL_NOTIFICATION_PREFS,
    settings: INITIAL_SETTINGS,
    language: detectedLang,
  };
}

interface Abr1ContextValue extends PersistedState {
  portalMode: PortalMode;
  setPortalMode: (mode: PortalMode) => void;
  residentRoute: ResidentRoute;
  setResidentRoute: (route: ResidentRoute) => void;
  managementRoute: ManagementRoute;
  setManagementRoute: (route: ManagementRoute) => void;
  authRoute: AuthRoute;
  setAuthRoute: (route: AuthRoute) => void;

  authUser: AuthUser | null;
  authLoading: boolean;
  canAccessManagement: boolean;
  canViewActiveApartmentFinances: boolean;
  loginWithApi: (
    identifier: string,
    password: string,
    rememberMe: boolean
  ) => Promise<{ ok: true; user: AuthUser } | { ok: false; status: number; code: string; message: string }>;
  logoutWithApi: () => Promise<void>;
  changePasswordWithApi: (
    currentPassword: string,
    newPassword: string
  ) => Promise<{ ok: true } | { ok: false; status: number; code: string; message: string }>;
  activateWithApi: (
    identifier: string,
    token: string,
    newPassword: string
  ) => Promise<{ ok: true; user: AuthUser } | { ok: false; status: number; code: string; message: string }>;
  requestRecoveryWithApi: (
    identifier: string
  ) => Promise<{ ok: boolean; status: number; code?: string; message?: string }>;
  completeRecoveryWithApi: (
    identifier: string,
    token: string,
    newPassword: string
  ) => Promise<{ ok: true } | { ok: false; status: number; code: string; message: string }>;

  activeApartmentId: string;
  selectedTransactionId: string;
  setSelectedTransactionId: (id: string) => void;
  selectedTransactionKind: 'charge' | 'payment' | 'expense';
  setSelectedTransactionKind: (kind: 'charge' | 'payment' | 'expense') => void;
  financeVersion: number;
  bumpFinanceVersion: () => void;
  selectedRequestId: string;
  setSelectedRequestId: (id: string) => void;
  selectedAnnouncementId: string;
  setSelectedAnnouncementId: (id: string) => void;
  selectedDocumentId: string;
  setSelectedDocumentId: (id: string) => void;
  selectedAdminApartmentId: string;
  setSelectedAdminApartmentId: (id: string) => void;

  serviceDeskRequests: ServiceDeskRequestItem[];
  serviceDeskLoading: boolean;
  serviceDeskError: string | null;
  hasServiceDeskAccess: boolean;
  refreshServiceDeskRequests: () => Promise<void>;
  handleApiUnauthorized: () => void;

  // Stage 7: Live announcements, documents, profile & backend notification preferences
  liveAnnouncements: LiveAnnouncementItem[];
  announcementsLoading: boolean;
  announcementsError: string | null;
  refreshAnnouncements: () => Promise<void>;
  liveDocuments: LiveDocumentItem[];
  documentsLoading: boolean;
  documentsError: string | null;
  refreshDocuments: () => Promise<void>;
  backendNotificationPrefs: BackendNotificationPrefs;
  updateProfileWithApi: (payload: {
    legalOriginalName?: string;
    phone?: string | null;
    preferredLanguage?: LanguageCode;
  }) => Promise<{ ok: true } | { ok: false; message: string }>;
  toggleBackendNotificationPrefWithApi: (
    key: keyof BackendNotificationPrefs
  ) => Promise<{ ok: true } | { ok: false; message: string }>;
  publishAnnouncementWithApi: (payload: {
    title: string;
    category: string;
    audience: LiveAnnouncementAudience;
    body: string;
    important: boolean;
    status: LiveAnnouncementStatus;
    responsibleName?: string;
    workWindow?: string;
    attachmentName?: string;
  }) => Promise<{ ok: true; announcement: LiveAnnouncementItem } | { ok: false; message: string }>;
  updateAnnouncementWithApi: (
    id: string,
    payload: {
      title?: string;
      category?: string;
      audience?: LiveAnnouncementAudience;
      body?: string;
      important?: boolean;
      status?: LiveAnnouncementStatus;
    }
  ) => Promise<boolean>;
  markLiveAnnouncementRead: (id: string) => Promise<void>;
  uploadLiveDocumentWithApi: (payload: {
    title: string;
    category: LiveDocumentCategory;
    visibility: LiveDocumentVisibility;
    summary?: string;
    bodyText?: string;
    file?: File | null;
  }) => Promise<{ ok: true; document: LiveDocumentItem } | { ok: false; message: string }>;
  publishLiveDocumentWithApi: (
    id: string,
    visibility?: LiveDocumentVisibility
  ) => Promise<boolean>;
  deleteLiveDocumentWithApi: (id: string) => Promise<boolean>;

  toastMessage: string | null;
  showToast: (msg: string) => void;

  setLanguage: (lang: LanguageCode) => void;
  updateResidentProfile: (data: { fullName: string; email: string; phone: string }) => void;
  toggleNotificationPref: (key: keyof NotificationPrefs) => void;

  // Finance actions
  recordPayment: (payload: {
    apartmentId: string;
    amount: number;
    method: string;
    periodLabel: string;
    periodKey?: string;
  }) => void;
  createMonthlyCharge: (payload: {
    periodLabel: string;
    periodKey?: string;
    amount: number;
    scope: 'all' | 'A' | 'B';
    title?: string;
    isSpecial?: boolean;
  }) => void;
  sendDebtReminder: (apartmentId: string) => void;

  // Request actions
  createMaintenanceRequest: (payload: {
    category: string;
    title: string;
    description: string;
    preferredContact: string;
    priority: RequestPriority;
    photos: string[];
  }) => string;
  updateRequestStatus: (requestId: string, status: RequestStatus) => void;
  updateRequestDetailsAdmin: (
    requestId: string,
    updates: { assignee?: string; priority?: RequestPriority; status?: RequestStatus }
  ) => void;
  sendRequestMessage: (requestId: string, role: 'resident' | 'management', text: string) => void;
  addRequestInternalNote: (requestId: string, text: string) => void;
  recordRequestMaterialExpense: (requestId: string, amount: number) => void;
  appendRequestDescription: (requestId: string, extra: string) => void;
  addRequestPhoto: (requestId: string, photoUrl?: string) => void;
  cancelRequest: (requestId: string) => void;
  confirmRequestResolution: (requestId: string) => void;
  reopenRequest: (requestId: string) => void;

  // Announcement & Document actions
  publishAnnouncement: (payload: {
    title: string;
    category: string;
    audience: 'Все жильцы' | 'Блок A' | 'Блок B';
    body: string;
    important: boolean;
    status: 'Опубликовано' | 'Черновик' | 'Запланировано';
  }) => void;
  markAnnouncementRead: (id: string) => void;
  uploadDocument: (payload: {
    title: string;
    category: string;
    visibility: ComplexDocument['visibility'];
  }) => void;
  publishDocument: (id: string) => void;

  // People & Apartment & Settings actions
  addPerson: (payload: { fullName: string; role: 'owner' | 'tenant'; apartmentId: string; phone?: string; email?: string }) => void;
  togglePersonAccess: (personId: string) => void;
  updateApartmentOccupancy: (apartmentId: string, occupancy: OccupancyStatus) => void;
  syncComplexSettings: (nextSettings: ComplexSettings) => void;
  updateComplexSettings: (updates: Partial<ComplexSettings>) => void;
  resetDemoData: () => void;
}

const Abr1Context = createContext<Abr1ContextValue | null>(null);

const MANAGEMENT_ROLES: SystemRole[] = ['MANAGER', 'ACCOUNTANT', 'MAINTENANCE_STAFF'];
const SERVICE_DESK_ROLES: SystemRole[] = ['MANAGER', 'MAINTENANCE_STAFF', 'PROPERTY_OWNER', 'TENANT_RESIDENT'];

function resolveLandingPortal(user: AuthUser): PortalMode {
  const hasResidentAccess =
    user.apartments.length > 0 ||
    user.roles.includes('PROPERTY_OWNER') ||
    user.roles.includes('TENANT_RESIDENT');
  if (hasResidentAccess) return 'resident';
  if (user.roles.some((r) => MANAGEMENT_ROLES.includes(r))) return 'management';
  return 'resident';
}

function resolveDefaultManagementRoute(user: AuthUser): ManagementRoute {
  if (user.roles.includes('MANAGER')) return 'overview';
  if (user.roles.includes('ACCOUNTANT')) return 'finances';
  if (user.roles.includes('MAINTENANCE_STAFF')) return 'maintenance';
  return 'overview';
}

export function Abr1Provider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<PersistedState>(loadInitialState);
  const [portalMode, setPortalModeState] = useState<PortalMode>('auth');
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [residentRoute, setResidentRoute] = useState<ResidentRoute>('home');
  const [managementRoute, setManagementRoute] = useState<ManagementRoute>('overview');
  const [authRoute, setAuthRoute] = useState<AuthRoute>('login');

  const primaryApartment =
    authUser?.apartments.find((a) => a.isPrimary || a.isPrimaryContact) ??
    authUser?.apartments[0] ??
    null;
  const activeApartmentId = primaryApartment?.apartmentId ?? (authUser ? '' : 'A-8');
  const canAccessManagement = Boolean(
    authUser && authUser.roles.some((role) => MANAGEMENT_ROLES.includes(role))
  );
  const canViewActiveApartmentFinances = Boolean(
    authUser &&
      (authUser.roles.includes('MANAGER') ||
        authUser.roles.includes('ACCOUNTANT') ||
        primaryApartment?.canViewFinances)
  );
  const hasServiceDeskAccess = Boolean(
    authUser && authUser.roles.some((role) => SERVICE_DESK_ROLES.includes(role))
  );

  const [selectedTransactionId, setSelectedTransactionId] = useState<string>('');
  const [selectedTransactionKind, setSelectedTransactionKind] = useState<'charge' | 'payment' | 'expense'>('payment');
  const [financeVersion, setFinanceVersion] = useState<number>(0);
  const bumpFinanceVersion = useCallback(() => {
    setFinanceVersion((v) => v + 1);
  }, []);
  const [selectedRequestId, setSelectedRequestId] = useState<string>('');
  const [selectedAnnouncementId, setSelectedAnnouncementId] = useState<string>('');
  const [selectedDocumentId, setSelectedDocumentId] = useState<string>('');
  const [selectedAdminApartmentId, setSelectedAdminApartmentId] = useState<string>('');
  const [serviceDeskRequests, setServiceDeskRequests] = useState<ServiceDeskRequestItem[]>([]);
  const [serviceDeskLoading, setServiceDeskLoading] = useState<boolean>(false);
  const [serviceDeskError, setServiceDeskError] = useState<string | null>(null);
  const [liveAnnouncements, setLiveAnnouncements] = useState<LiveAnnouncementItem[]>([]);
  const [announcementsLoading, setAnnouncementsLoading] = useState<boolean>(false);
  const [announcementsError, setAnnouncementsError] = useState<string | null>(null);
  const [liveDocuments, setLiveDocuments] = useState<LiveDocumentItem[]>([]);
  const [documentsLoading, setDocumentsLoading] = useState<boolean>(false);
  const [documentsError, setDocumentsError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const resetPortalSelections = useCallback((nextUser?: AuthUser | null) => {
    setSelectedTransactionId('');
    setSelectedTransactionKind('payment');
    setSelectedRequestId('');
    setSelectedAnnouncementId('');
    setSelectedDocumentId('');
    setSelectedAdminApartmentId(nextUser?.apartments[0]?.apartmentId ?? '');
    setResidentRoute('home');
    setManagementRoute(nextUser ? resolveDefaultManagementRoute(nextUser) : 'overview');
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetchAuthSession();
      if (cancelled) return;
      if (res.ok && res.data.authenticated && res.data.user) {
        setAuthUser(res.data.user);
        resetPortalSelections(res.data.user);
        const landing = resolveLandingPortal(res.data.user);
        setPortalModeState(landing);
        setManagementRoute(resolveDefaultManagementRoute(res.data.user));
      } else {
        setAuthUser(null);
        resetPortalSelections(null);
        setPortalModeState('auth');
      }
      setAuthLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [resetPortalSelections]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore
    }
  }, [state]);

  useEffect(() => {
    const bundle = getDictionary(state.language);
    document.documentElement.lang = state.language;
    document.documentElement.dir = bundle.dir;
    document.title = bundle.meta.title;

    const setMetaContent = (selector: string, content: string) => {
      const el = document.querySelector<HTMLMetaElement>(selector);
      if (el) el.setAttribute('content', content);
    };
    setMetaContent('meta[name="description"]', bundle.meta.description);
    setMetaContent('meta[property="og:title"]', bundle.meta.ogTitle);
    setMetaContent('meta[property="og:description"]', bundle.meta.ogDescription);
  }, [state.language]);

  const languageRef = useRef<LanguageCode>(state.language);
  languageRef.current = state.language;

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 2800);
  }, []);

  const handleSessionExpired = useCallback(() => {
    clearMemoryAuthTokens();
    setAuthUser(null);
    setServiceDeskRequests([]);
    setLiveAnnouncements([]);
    setLiveDocuments([]);
    resetPortalSelections(null);
    setAuthRoute('login');
    setPortalModeState('auth');
    showToast(getDictionary(languageRef.current).auth.sessionExpired);
  }, [resetPortalSelections, showToast]);

  const refreshServiceDeskRequests = async () => {
    if (!authUser || !authUser.roles.some((role) => SERVICE_DESK_ROLES.includes(role))) {
      setServiceDeskRequests([]);
      setServiceDeskError(null);
      return;
    }
    setServiceDeskLoading(true);
    setServiceDeskError(null);
    const res = await listServiceDeskRequests();
    if (!res.ok) {
      if (res.status === 401) {
        setServiceDeskLoading(false);
        handleSessionExpired();
        return;
      }
      setServiceDeskError(res.message);
      setServiceDeskLoading(false);
      return;
    }
    setServiceDeskRequests(res.data.requests);
    setServiceDeskLoading(false);
  };

  const refreshAnnouncements = useCallback(async () => {
    if (!authUser) {
      setLiveAnnouncements([]);
      setAnnouncementsError(null);
      return;
    }
    setAnnouncementsLoading(true);
    setAnnouncementsError(null);
    const res = await listAnnouncementsApi();
    if (!res.ok) {
      if (res.status === 401) {
        setAnnouncementsLoading(false);
        handleSessionExpired();
        return;
      }
      setAnnouncementsError(res.message);
      setAnnouncementsLoading(false);
      return;
    }
    setLiveAnnouncements(res.data.announcements);
    setAnnouncementsLoading(false);
  }, [authUser, handleSessionExpired]);

  const refreshDocuments = useCallback(async () => {
    if (!authUser) {
      setLiveDocuments([]);
      setDocumentsError(null);
      return;
    }
    setDocumentsLoading(true);
    setDocumentsError(null);
    const res = await listDocumentsApi();
    if (!res.ok) {
      if (res.status === 401) {
        setDocumentsLoading(false);
        handleSessionExpired();
        return;
      }
      setDocumentsError(res.message);
      setDocumentsLoading(false);
      return;
    }
    setLiveDocuments(res.data.documents);
    setDocumentsLoading(false);
  }, [authUser, handleSessionExpired]);

  useEffect(() => {
    if (authUser && authUser.roles.some((role) => SERVICE_DESK_ROLES.includes(role))) {
      void refreshServiceDeskRequests();
    } else {
      setServiceDeskRequests([]);
      setServiceDeskError(null);
    }
    if (authUser) {
      void refreshAnnouncements();
      void refreshDocuments();
    } else {
      setLiveAnnouncements([]);
      setAnnouncementsError(null);
      setLiveDocuments([]);
      setDocumentsError(null);
    }
  }, [authUser, refreshAnnouncements, refreshDocuments]);

  // Re-validate session when Capacitor app or browser tab resumes from background
  const authUserRef = useRef<AuthUser | null>(authUser);
  authUserRef.current = authUser;
  useEffect(() => {
    let removeAppListener: (() => void) | null = null;
    const checkResumeSession = async () => {
      if (!authUserRef.current) return;
      const res = await fetchAuthSession();
      if (res.ok && !res.data.authenticated) {
        handleSessionExpired();
      } else if (res.ok && res.data.authenticated && res.data.user) {
        setAuthUser(res.data.user);
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void checkResumeSession();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    if (isNativeApkShell()) {
      try {
        void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
          if (isActive) {
            void checkResumeSession();
          }
        }).then((handle) => {
          removeAppListener = () => {
            void handle.remove();
          };
        });
      } catch {
        // Ignore Capacitor listener errors in non-native environments
      }
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (removeAppListener) removeAppListener();
    };
  }, [handleSessionExpired]);

  const setPortalMode = (mode: PortalMode) => {
    if (mode === 'auth') {
      setPortalModeState('auth');
      return;
    }
    if (!authUser) {
      setPortalModeState('auth');
      return;
    }
    if (mode === 'management') {
      if (!authUser.roles.some((r) => MANAGEMENT_ROLES.includes(r))) {
        showToast(getDictionary(state.language).auth.unauthorizedRole);
        return;
      }
      setManagementRoute((prev) => {
        if (authUser.roles.includes('MANAGER')) return prev;
        if (authUser.roles.includes('ACCOUNTANT')) {
          return prev.startsWith('finances') || prev === 'reports' || prev === 'overview' || prev === 'profile'
            ? prev
            : 'finances';
        }
        return prev === 'maintenance' || prev === 'maintenance-details' || prev === 'profile'
          ? prev
          : 'maintenance';
      });
    }
    setPortalModeState(mode);
  };

  const loginWithApi = async (
    identifier: string,
    password: string,
    rememberMe: boolean
  ): Promise<{ ok: true; user: AuthUser } | { ok: false; status: number; code: string; message: string }> => {
    const res = await loginAccount({ identifier, password, rememberMe });
    if (!res.ok) {
      return { ok: false, status: res.status, code: res.code, message: res.message };
    }
    if (!res.data.authenticated || !res.data.user) {
      return {
        ok: false,
        status: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'Authentication failed.',
      };
    }
    setServiceDeskRequests([]);
    setLiveAnnouncements([]);
    setLiveDocuments([]);
    resetPortalSelections(res.data.user);
    setAuthUser(res.data.user);
    const landing = resolveLandingPortal(res.data.user);
    setPortalModeState(landing);
    if (landing === 'resident') setResidentRoute('home');
    else if (landing === 'management') setManagementRoute(resolveDefaultManagementRoute(res.data.user));
    return { ok: true, user: res.data.user };
  };

  const logoutWithApi = async () => {
    await logoutAccount();
    setAuthUser(null);
    setServiceDeskRequests([]);
    setLiveAnnouncements([]);
    setLiveDocuments([]);
    resetPortalSelections(null);
    setAuthRoute('login');
    setPortalModeState('auth');
  };

  const changePasswordWithApi = async (
    currentPassword: string,
    newPassword: string
  ): Promise<{ ok: true } | { ok: false; status: number; code: string; message: string }> => {
    const res = await changeAccountPassword({ currentPassword, newPassword });
    if (!res.ok) {
      if (res.status === 401 && res.code !== 'INVALID_CURRENT_PASSWORD') {
        handleSessionExpired();
      }
      return { ok: false, status: res.status, code: res.code, message: res.message };
    }
    return { ok: true };
  };

  const activateWithApi = async (
    identifier: string,
    token: string,
    newPassword: string
  ): Promise<{ ok: true; user: AuthUser } | { ok: false; status: number; code: string; message: string }> => {
    const res = await activateAccount({ identifier, token, newPassword });
    if (!res.ok) {
      return { ok: false, status: res.status, code: res.code, message: res.message };
    }
    setAuthUser(res.data.user);
    return { ok: true, user: res.data.user };
  };

  const requestRecoveryWithApi = async (identifier: string) => {
    const res = await requestAccountRecovery(identifier);
    if (!res.ok) {
      return { ok: false, status: res.status, code: res.code, message: res.message };
    }
    return { ok: true, status: res.status };
  };

  const completeRecoveryWithApi = async (
    identifier: string,
    token: string,
    newPassword: string
  ): Promise<{ ok: true } | { ok: false; status: number; code: string; message: string }> => {
    const res = await completeAccountRecovery({ identifier, token, newPassword });
    if (!res.ok) {
      return { ok: false, status: res.status, code: res.code, message: res.message };
    }
    setAuthUser(null);
    return { ok: true };
  };

  const setLanguage = (language: LanguageCode) => {
    setState((prev) => ({ ...prev, language }));
    const nextBundle = getDictionary(language);
    showToast(interpolate(nextBundle.toasts.languageChanged, { label: nextBundle.label }));
    if (authUserRef.current) {
      void updateMyProfile({ preferredLanguage: language }).then((res) => {
        if (res.ok) {
          setAuthUser(res.data.user);
        } else if (res.status === 401) {
          handleSessionExpired();
        }
      });
    }
  };

  const backendNotificationPrefs: BackendNotificationPrefs =
    authUser?.notificationPrefs ?? DEFAULT_BACKEND_NOTIFICATION_PREFS;

  const updateProfileWithApi = async (payload: {
    legalOriginalName?: string;
    phone?: string | null;
    preferredLanguage?: LanguageCode;
  }): Promise<{ ok: true } | { ok: false; message: string }> => {
    if (!authUser) {
      return { ok: false, message: 'Not authenticated.' };
    }
    const res = await updateMyProfile(payload);
    if (!res.ok) {
      if (res.status === 401) {
        handleSessionExpired();
      }
      return { ok: false, message: res.message };
    }
    setAuthUser(res.data.user);
    showToast(getDictionary(languageRef.current).toasts.profileUpdated);
    return { ok: true };
  };

  const toggleBackendNotificationPrefWithApi = async (
    key: keyof BackendNotificationPrefs
  ): Promise<{ ok: true } | { ok: false; message: string }> => {
    if (!authUser) {
      return { ok: false, message: 'Not authenticated.' };
    }
    const currentVal = backendNotificationPrefs[key];
    const res = await updateMyNotificationPrefs({ [key]: !currentVal });
    if (!res.ok) {
      if (res.status === 401) {
        handleSessionExpired();
      }
      return { ok: false, message: res.message };
    }
    setAuthUser(res.data.user);
    showToast(getDictionary(languageRef.current).toasts.notificationsSaved);
    return { ok: true };
  };

  const publishAnnouncementWithApi = async (payload: {
    title: string;
    category: string;
    audience: LiveAnnouncementAudience;
    body: string;
    important: boolean;
    status: LiveAnnouncementStatus;
    responsibleName?: string;
    workWindow?: string;
    attachmentName?: string;
  }): Promise<{ ok: true; announcement: LiveAnnouncementItem } | { ok: false; message: string }> => {
    const res = await createAnnouncementApi(payload);
    if (!res.ok) {
      if (res.status === 401) handleSessionExpired();
      return { ok: false, message: res.message };
    }
    await refreshAnnouncements();
    const dict = getDictionary(languageRef.current);
    showToast(
      payload.status === 'published'
        ? dict.toasts.announcementPublished
        : payload.status === 'draft'
        ? dict.toasts.announcementDraftSaved
        : dict.toasts.announcementScheduled
    );
    return { ok: true, announcement: res.data.announcement };
  };

  const updateAnnouncementWithApi = async (
    id: string,
    payload: {
      title?: string;
      category?: string;
      audience?: LiveAnnouncementAudience;
      body?: string;
      important?: boolean;
      status?: LiveAnnouncementStatus;
    }
  ): Promise<boolean> => {
    const res = await updateAnnouncementApi(id, payload);
    if (!res.ok) {
      if (res.status === 401) handleSessionExpired();
      return false;
    }
    await refreshAnnouncements();
    if (payload.status === 'published') {
      showToast(getDictionary(languageRef.current).toasts.announcementPublished);
    }
    return true;
  };

  const markLiveAnnouncementRead = async (id: string): Promise<void> => {
    if (!authUser) return;
    const res = await markAnnouncementReadApi(id);
    if (!res.ok) {
      if (res.status === 401) handleSessionExpired();
      return;
    }
    setLiveAnnouncements((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, readByMe: true, readAt: res.data.readAt } : item
      )
    );
    showToast(getDictionary(languageRef.current).toasts.announcementRead);
  };

  const uploadLiveDocumentWithApi = async (payload: {
    title: string;
    category: LiveDocumentCategory;
    visibility: LiveDocumentVisibility;
    summary?: string;
    bodyText?: string;
    file?: File | null;
  }): Promise<{ ok: true; document: LiveDocumentItem } | { ok: false; message: string }> => {
    const res = await uploadDocumentApi(payload);
    if (!res.ok) {
      if (res.status === 401) handleSessionExpired();
      return { ok: false, message: res.message };
    }
    await refreshDocuments();
    showToast(getDictionary(languageRef.current).toasts.documentUploaded);
    return { ok: true, document: res.data.document };
  };

  const publishLiveDocumentWithApi = async (
    id: string,
    visibility: LiveDocumentVisibility = 'all'
  ): Promise<boolean> => {
    const res = await publishDocumentApi(id, visibility);
    if (!res.ok) {
      if (res.status === 401) handleSessionExpired();
      return false;
    }
    await refreshDocuments();
    showToast(getDictionary(languageRef.current).toasts.documentPublished);
    return true;
  };

  const deleteLiveDocumentWithApi = async (id: string): Promise<boolean> => {
    const res = await deleteDocumentApi(id);
    if (!res.ok) {
      if (res.status === 401) handleSessionExpired();
      return false;
    }
    await refreshDocuments();
    return true;
  };

  const updateResidentProfile = (data: { fullName: string; email: string; phone: string }) => {
    setState((prev) => ({
      ...prev,
      people: prev.people.map((p) =>
        p.id === 'P-1' ? { ...p, fullName: data.fullName, email: data.email, phone: data.phone } : p
      ),
      apartments: prev.apartments.map((a) =>
        a.id === activeApartmentId
          ? {
              ...a,
              ownerName: data.fullName,
              tenantName: a.occupancy === 'Проживает собственник' ? data.fullName : a.tenantName,
            }
          : a
      ),
    }));
    showToast(getDictionary(state.language).toasts.profileUpdated);
  };

  const toggleNotificationPref = (key: keyof NotificationPrefs) => {
    setState((prev) => ({
      ...prev,
      notificationPrefs: {
        ...prev.notificationPrefs,
        [key]: !prev.notificationPrefs[key],
      },
    }));
    showToast(getDictionary(state.language).toasts.notificationsSaved);
  };

  const recordPayment = (payload: {
    apartmentId: string;
    amount: number;
    method: string;
    periodLabel: string;
    periodKey?: string;
  }) => {
    const today = getTodayFormatted();
    const now = getNowFormatted();
    const periodKey = payload.periodKey && /^\d{4}-\d{2}$/.test(payload.periodKey) ? payload.periodKey : '2026-11';
    const canonicalPeriodLabel = payload.periodLabel || formatMonthYearForLocale(periodKey, 'ru');
    setState((prev) => {
      const apt = prev.apartments.find((a) => a.id === payload.apartmentId);
      if (!apt) return prev;
      const oldBalance = apt.balance;
      const newBalance = oldBalance - payload.amount;
      const newPaid = apt.paid2026 + payload.amount;
      const newOverdue = newBalance <= 0 ? 0 : Math.ceil(newBalance / apt.monthlyAidat);
      const trxId = `TRX-2026-${Date.now().toString().slice(-4)}-${apt.id.replace('-', '')}`;
      const isAdvance = newBalance < 0 && oldBalance <= 0;

      const newTx: Transaction = {
        id: trxId,
        apartmentId: apt.id,
        block: apt.block,
        date: today,
        periodKey,
        periodLabel: canonicalPeriodLabel,
        kind: 'payment',
        category: 'Айдат',
        title: `Оплата (${canonicalPeriodLabel})`,
        description: `${payload.method} · Кв. ${apt.id}`,
        amount: payload.amount,
        method: payload.method,
        registeredBy: 'М. Йылмаз',
        statusLabel: 'Зачислен',
        receiptAvailable: true,
      };

      const auditEntry: AuditLogEntry = {
        id: `AUD-${Date.now()}`,
        timestamp: now,
        user: 'М. Йылмаз',
        action: isAdvance ? 'Регистрация аванса' : 'Регистрация платежа',
        target: `Кв. ${apt.id}`,
        change: `Баланс ${formatTRY(oldBalance)} → ${formatTRY(newBalance)}`,
        event: {
          type: 'PAYMENT_REGISTERED',
          apartmentId: apt.id,
          oldBalance,
          newBalance,
          isAdvance,
        },
      };

      return {
        ...prev,
        apartments: prev.apartments.map((a) =>
          a.id === apt.id
            ? {
                ...a,
                paid2026: newPaid,
                balance: newBalance,
                overdueMonths: newOverdue,
                paidThrough: newBalance <= 0 ? '30.11.2026' : a.paidThrough,
              }
            : a
        ),
        transactions: [newTx, ...prev.transactions],
        auditLog: [auditEntry, ...prev.auditLog],
      };
    });
    const aptRel = authUser?.apartments.find((a) => a.apartmentId === payload.apartmentId);
    showToast(interpolate(getDictionary(state.language).toasts.paymentRecorded, {
      apt: formatApartmentCode(payload.apartmentId, aptRel?.block, aptRel?.unitNumber),
    }));
  };

  const createMonthlyCharge = (payload: {
    periodLabel: string;
    periodKey?: string;
    amount: number;
    scope: 'all' | 'A' | 'B';
    title?: string;
    isSpecial?: boolean;
  }) => {
    const today = getTodayFormatted();
    const now = getNowFormatted();
    const periodKey = payload.periodKey && /^\d{4}-\d{2}$/.test(payload.periodKey) ? payload.periodKey : '2026-12';
    const canonicalPeriodLabel = payload.periodLabel || formatMonthYearForLocale(periodKey, 'ru');
    setState((prev) => {
      const targetApts = prev.apartments.filter((a) => payload.scope === 'all' || a.block === payload.scope);
      const newTxs: Transaction[] = targetApts.map((a) => ({
        id: `${payload.isSpecial ? 'ADD' : 'CHG'}-${Date.now().toString().slice(-4)}-${a.id}`,
        apartmentId: a.id,
        block: a.block,
        date: today,
        periodKey,
        periodLabel: canonicalPeriodLabel,
        kind: payload.isSpecial ? 'additional' : 'charge',
        category: payload.isSpecial ? 'Доп. взнос' : 'Айдат',
        title: payload.title || `Ежемесячный айдат (${canonicalPeriodLabel})`,
        description: `Период: ${canonicalPeriodLabel} · Кв. ${a.id}`,
        amount: payload.amount,
        method: 'Начисление',
        registeredBy: 'М. Йылмаз',
        statusLabel: payload.isSpecial ? 'Доп. сбор' : 'Начислено',
      }));

      const auditEntry: AuditLogEntry = {
        id: `AUD-${Date.now()}`,
        timestamp: now,
        user: 'М. Йылмаз',
        action: 'Массовое начисление',
        target: `${targetApts.length} кв. (${payload.scope === 'all' ? 'ABR1' : `Блок ${payload.scope}`})`,
        change: `+${formatTRY(payload.amount)} / кв. (${canonicalPeriodLabel})`,
        event: {
          type: 'MONTHLY_CHARGE_CREATED',
          count: targetApts.length,
          scope: payload.scope,
          amount: payload.amount,
          periodKey,
          periodLabel: canonicalPeriodLabel,
        },
      };

      return {
        ...prev,
        apartments: prev.apartments.map((a) => {
          if (payload.scope !== 'all' && a.block !== payload.scope) return a;
          const nextBal = a.balance + payload.amount;
          return {
            ...a,
            charged2026: a.charged2026 + payload.amount,
            balance: nextBal,
            overdueMonths: nextBal > 0 ? Math.max(1, Math.ceil(nextBal / a.monthlyAidat)) : 0,
          };
        }),
        transactions: [...newTxs.slice(0, 6), ...prev.transactions],
        auditLog: [auditEntry, ...prev.auditLog],
      };
    });
    const localizedPeriod = localizePeriodLabel(periodKey, canonicalPeriodLabel, state.language);
    showToast(interpolate(getDictionary(state.language).toasts.chargesGenerated, { period: localizedPeriod }));
  };

  const sendDebtReminder = (apartmentId: string) => {
    setState((prev) => ({
      ...prev,
      auditLog: [
        {
          id: `AUD-${Date.now()}`,
          timestamp: getNowFormatted(),
          user: 'М. Йылмаз',
          action: 'Напоминание о долге',
          target: `Кв. ${apartmentId}`,
          change: 'Отправлено уведомление собственнику',
          event: {
            type: 'DEBT_REMINDER_SENT',
            apartmentId,
          },
        },
        ...prev.auditLog,
      ],
    }));
    const aptRel = authUser?.apartments.find((a) => a.apartmentId === apartmentId);
    showToast(interpolate(getDictionary(state.language).toasts.reminderSent, {
      apt: formatApartmentCode(apartmentId, aptRel?.block, aptRel?.unitNumber),
    }));
  };

  const createMaintenanceRequest = (payload: {
    category: string;
    title: string;
    description: string;
    preferredContact: string;
    priority: RequestPriority;
    photos: string[];
  }): string => {
    const num = 250 + state.requests.length + 1;
    const newId = `#ABR1-00${num}`;
    const now = getNowFormatted();
    const resident = state.people.find((p) => p.id === 'P-1')?.fullName ?? 'Елена Ковалёва';

    const newReq: MaintenanceRequest = {
      id: newId,
      apartmentId: activeApartmentId,
      residentName: resident,
      category: payload.category,
      title: payload.title,
      description: payload.description,
      preferredContact: payload.preferredContact,
      priority: payload.priority,
      status: 'Новая',
      createdAt: now,
      updatedAt: now,
      periodKey: '2026-11',
      assignee: 'На рассмотрении УК',
      photos: payload.photos,
      timeline: [{ label: 'Заявка создана', timestamp: now, completed: true, current: true }],
      messages: [],
      internalNotes: [],
    };

    setState((prev) => ({
      ...prev,
      requests: [newReq, ...prev.requests],
    }));
    setSelectedRequestId(newId);
    showToast(interpolate(getDictionary(state.language).toasts.requestSent, { id: newId }));
    return newId;
  };

  const updateRequestStatus = (requestId: string, status: RequestStatus) => {
    const now = getNowFormatted();
    setState((prev) => ({
      ...prev,
      requests: prev.requests.map((r) => {
        if (r.id !== requestId) return r;
        return {
          ...r,
          status,
          updatedAt: now,
          completionComment:
            status === 'Выполнена' && !r.completionComment
              ? 'Работы выполнены специалистом комплекса, проверка проведена.'
              : r.completionComment,
          timeline: [
            ...r.timeline.map((s) => ({ ...s, completed: true, current: false })),
            { label: `Статус: ${status}`, timestamp: now, completed: status === 'Выполнена' || status === 'Закрыта', current: true },
          ],
        };
      }),
      auditLog: [
        {
          id: `AUD-${Date.now()}`,
          timestamp: now,
          user: 'М. Йылмаз',
          action: 'Обновление заявки',
          target: requestId,
          change: `Новый статус: ${status}`,
          event: {
            type: 'REQUEST_STATUS_UPDATED',
            requestId,
            status,
          },
        },
        ...prev.auditLog,
      ],
    }));
    const localizedStatus = translateDomainKey(state.language, 'requestStatus', status);
    showToast(interpolate(getDictionary(state.language).toasts.requestStatusUpdated, { id: requestId, status: localizedStatus }));
  };

  const updateRequestDetailsAdmin = (
    requestId: string,
    updates: { assignee?: string; priority?: RequestPriority; status?: RequestStatus }
  ) => {
    const now = getNowFormatted();
    setState((prev) => ({
      ...prev,
      requests: prev.requests.map((r) =>
        r.id === requestId
          ? {
              ...r,
              assignee: updates.assignee ?? r.assignee,
              priority: updates.priority ?? r.priority,
              status: updates.status ?? r.status,
              updatedAt: now,
            }
          : r
      ),
    }));
    const dict = getDictionary(state.language);
    if (updates.status) {
      const localizedStatus = translateDomainKey(state.language, 'requestStatus', updates.status);
      showToast(interpolate(dict.toasts.statusUpdated, { status: localizedStatus }));
    } else {
      showToast(dict.toasts.requestParamsUpdated);
    }
  };

  const sendRequestMessage = (requestId: string, role: 'resident' | 'management', text: string) => {
    const now = getNowFormatted().slice(0, 5) + ', ' + getNowFormatted().slice(-5);
    setState((prev) => ({
      ...prev,
      requests: prev.requests.map((r) =>
        r.id === requestId
          ? {
              ...r,
              updatedAt: getNowFormatted(),
              messages: [
                ...r.messages,
                {
                  id: `MSG-${Date.now()}`,
                  senderRole: role,
                  senderName:
                    role === 'resident'
                      ? `Вы (Кв. ${r.apartmentId})`
                      : 'Управляющая компания ABR1',
                  timestamp: now,
                  text,
                },
              ],
            }
          : r
      ),
    }));
    const dict = getDictionary(state.language);
    showToast(role === 'resident' ? dict.toasts.msgSentToManager : dict.toasts.msgSentToResident);
  };

  const addRequestInternalNote = (requestId: string, text: string) => {
    setState((prev) => ({
      ...prev,
      requests: prev.requests.map((r) =>
        r.id === requestId
          ? {
              ...r,
              internalNotes: [
                ...r.internalNotes,
                {
                  id: `IN-${Date.now()}`,
                  author: 'М. Йылмаз',
                  timestamp: getNowFormatted(),
                  text,
                },
              ],
            }
          : r
      ),
    }));
    showToast(getDictionary(state.language).toasts.internalNoteSaved);
  };

  const recordRequestMaterialExpense = (requestId: string, amount: number) => {
    const today = getTodayFormatted();
    setState((prev) => {
      const req = prev.requests.find((r) => r.id === requestId);
      const expTx: Transaction = {
        id: `EXP-REQ-${Date.now().toString().slice(-4)}`,
        apartmentId: 'Общий',
        block: 'Комплекс',
        date: today,
        periodKey: '2026-11',
        periodLabel: 'Ноябрь 2026',
        kind: 'expense',
        category: req?.category ?? 'Сантехника',
        title: `Материалы по заявке ${requestId}`,
        description: `Заявка ${requestId} (Кв. ${req?.apartmentId ?? 'A-8'})`,
        amount,
        method: 'Касса / УК',
        registeredBy: 'М. Йылмаз',
        statusLabel: 'Оплачен',
      };
      return {
        ...prev,
        requests: prev.requests.map((r) => (r.id === requestId ? { ...r, materialCost: amount } : r)),
        transactions: [expTx, ...prev.transactions],
      };
    });
    showToast(getDictionary(state.language).toasts.materialExpenseRecorded);
  };

  const appendRequestDescription = (requestId: string, extra: string) => {
    setState((prev) => ({
      ...prev,
      requests: prev.requests.map((r) =>
        r.id === requestId
          ? { ...r, description: `${r.description} Дополнение: ${extra}`, updatedAt: getNowFormatted() }
          : r
      ),
    }));
    showToast(getDictionary(state.language).toasts.requestDescUpdated);
  };

  const addRequestPhoto = (requestId: string, photoUrl = SINK_PHOTO_2) => {
    setState((prev) => ({
      ...prev,
      requests: prev.requests.map((r) =>
        r.id === requestId ? { ...r, photos: [...r.photos, photoUrl], updatedAt: getNowFormatted() } : r
      ),
    }));
    showToast(getDictionary(state.language).toasts.photoAdded);
  };

  const cancelRequest = (requestId: string) => {
    updateRequestStatus(requestId, 'Отменена');
  };

  const confirmRequestResolution = (requestId: string) => {
    updateRequestStatus(requestId, 'Закрыта');
    showToast(getDictionary(state.language).toasts.requestClosedConfirmed);
  };

  const reopenRequest = (requestId: string) => {
    updateRequestStatus(requestId, 'В работе');
    showToast(getDictionary(state.language).toasts.requestReopened);
  };

  const publishAnnouncement = (payload: {
    title: string;
    category: string;
    audience: 'Все жильцы' | 'Блок A' | 'Блок B';
    body: string;
    important: boolean;
    status: 'Опубликовано' | 'Черновик' | 'Запланировано';
  }) => {
    const newAnn: Announcement = {
      id: `ANN-${Date.now()}`,
      title: payload.title,
      category: payload.category,
      audience: payload.audience,
      date: getTodayFormatted(),
      summary: payload.body.slice(0, 140) + (payload.body.length > 140 ? '…' : ''),
      body: payload.body,
      important: payload.important,
      readByResident: false,
      responsible: 'М. Йылмаз (Управляющий)',
      status: payload.status,
    };
    setState((prev) => ({
      ...prev,
      announcements: [newAnn, ...prev.announcements],
    }));
    const dict = getDictionary(state.language);
    showToast(
      payload.status === 'Опубликовано'
        ? dict.toasts.announcementPublished
        : payload.status === 'Черновик'
        ? dict.toasts.announcementDraftSaved
        : dict.toasts.announcementScheduled
    );
  };

  const markAnnouncementRead = (id: string) => {
    setState((prev) => ({
      ...prev,
      announcements: prev.announcements.map((a) => (a.id === id ? { ...a, readByResident: true } : a)),
    }));
    showToast(getDictionary(state.language).toasts.announcementRead);
  };

  const uploadDocument = (payload: {
    title: string;
    category: string;
    visibility: ComplexDocument['visibility'];
  }) => {
    const dict = getDictionary(state.language);
    const localizedCategory = translateDomainKey(state.language, 'documentCategory', payload.category);
    const localizedVisibility = translateDomainKey(state.language, 'documentVisibility', payload.visibility);
    const newDoc: ComplexDocument = {
      id: `DOC-${Date.now()}`,
      title: payload.title,
      category: payload.category,
      date: getTodayFormatted(),
      format: 'PDF',
      size: '960 KB',
      visibility: payload.visibility,
      systemTemplate: 'uploaded_default',
      summary: interpolate(dict.domain.documentTemplates.uploadedSummary, {
        title: payload.title,
        category: localizedCategory,
      }),
      previewParagraphs: [
        {
          heading: dict.domain.documentTemplates.uploadedHeading,
          text: interpolate(dict.domain.documentTemplates.uploadedBody, {
            title: payload.title,
            visibility: localizedVisibility,
          }),
        },
      ],
    };
    setState((prev) => ({
      ...prev,
      documents: [newDoc, ...prev.documents],
    }));
    showToast(dict.toasts.documentUploaded);
  };

  const publishDocument = (id: string) => {
    setState((prev) => ({
      ...prev,
      documents: prev.documents.map((d) => (d.id === id ? { ...d, visibility: 'Все жильцы' } : d)),
    }));
    showToast(getDictionary(state.language).toasts.documentPublished);
  };

  const addPerson = (payload: {
    fullName: string;
    role: 'owner' | 'tenant';
    apartmentId: string;
    phone?: string;
    email?: string;
  }) => {
    const newPerson: Person = {
      id: `P-${Date.now()}`,
      fullName: payload.fullName,
      apartments: [payload.apartmentId],
      role: payload.role,
      roleLabel: payload.role === 'owner' ? 'Собственник' : 'Арендатор',
      phone: payload.phone || '+90 555 010 00 99',
      email: payload.email || 'resident@demo-abr1.tr',
      status: 'Ожидает',
      portalActive: false,
    };
    setState((prev) => ({
      ...prev,
      people: [newPerson, ...prev.people],
    }));
    showToast(getDictionary(state.language).toasts.personAdded);
  };

  const togglePersonAccess = (personId: string) => {
    setState((prev) => {
      const target = prev.people.find((p) => p.id === personId);
      const nextActive = !(target?.portalActive ?? true);
      return {
        ...prev,
        people: prev.people.map((p) =>
          p.id === personId
            ? { ...p, portalActive: nextActive, status: nextActive ? 'Активен' : 'Приостановлен' }
            : p
        ),
        auditLog: [
          {
            id: `AUD-${Date.now()}`,
            timestamp: getNowFormatted(),
            user: 'М. Йылмаз',
            action: nextActive ? 'Восстановление доступа' : 'Приостановка доступа',
            target: target?.fullName ?? personId,
            change: nextActive ? 'Доступ активен' : 'Доступ приостановлен',
            event: {
              type: 'PERSON_ACCESS_TOGGLED',
              personName: target?.fullName ?? personId,
              active: nextActive,
            },
          },
          ...prev.auditLog,
        ],
      };
    });
    showToast(getDictionary(state.language).toasts.accessUpdatedAudit);
  };

  const updateApartmentOccupancy = (apartmentId: string, occupancy: OccupancyStatus) => {
    setState((prev) => ({
      ...prev,
      apartments: prev.apartments.map((a) => (a.id === apartmentId ? { ...a, occupancy } : a)),
    }));
    const aptRel = authUser?.apartments.find((a) => a.apartmentId === apartmentId);
    showToast(interpolate(getDictionary(state.language).toasts.apartmentUpdated, {
      apt: formatApartmentCode(apartmentId, aptRel?.block, aptRel?.unitNumber),
    }));
  };

  const syncComplexSettings = useCallback((nextSettings: ComplexSettings) => {
    setState((prev) => ({
      ...prev,
      settings: nextSettings,
    }));
  }, []);

  const updateComplexSettings = (updates: Partial<ComplexSettings>) => {
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...updates },
      auditLog: [
        {
          id: `AUD-${Date.now()}`,
          timestamp: getNowFormatted(),
          user: 'М. Йылмаз',
          action: 'Изменение настроек',
          target: 'ABR1 Settings',
          change: 'Параметры комплекса сохранены',
          event: {
            type: 'COMPLEX_SETTINGS_UPDATED',
          },
        },
        ...prev.auditLog,
      ],
    }));
    showToast(getDictionary(state.language).toasts.settingsSavedAudit);
  };

  const resetDemoData = () => {
    localStorage.removeItem(STORAGE_KEY);
    setState((prev) => ({
      apartments: buildInitialApartments(),
      people: INITIAL_PEOPLE,
      transactions: INITIAL_TRANSACTIONS,
      requests: INITIAL_REQUESTS,
      announcements: INITIAL_ANNOUNCEMENTS,
      documents: INITIAL_DOCUMENTS,
      auditLog: INITIAL_AUDIT_LOG,
      notificationPrefs: INITIAL_NOTIFICATION_PREFS,
      settings: INITIAL_SETTINGS,
      language: prev.language,
    }));
    showToast(getDictionary(state.language).toasts.demoReset);
  };

  return (
    <Abr1Context.Provider
      value={{
        ...state,
        portalMode,
        setPortalMode,
        residentRoute,
        setResidentRoute,
        managementRoute,
        setManagementRoute,
        authRoute,
        setAuthRoute,
        authUser,
        authLoading,
        canAccessManagement,
        canViewActiveApartmentFinances,
        loginWithApi,
        logoutWithApi,
        changePasswordWithApi,
        activateWithApi,
        requestRecoveryWithApi,
        completeRecoveryWithApi,
        activeApartmentId,
        selectedTransactionId,
        setSelectedTransactionId,
        selectedTransactionKind,
        setSelectedTransactionKind,
        financeVersion,
        bumpFinanceVersion,
        selectedRequestId,
        setSelectedRequestId,
        selectedAnnouncementId,
        setSelectedAnnouncementId,
        selectedDocumentId,
        setSelectedDocumentId,
        selectedAdminApartmentId,
        setSelectedAdminApartmentId,
        serviceDeskRequests,
        serviceDeskLoading,
        serviceDeskError,
        hasServiceDeskAccess,
        refreshServiceDeskRequests,
        handleApiUnauthorized: handleSessionExpired,
        liveAnnouncements,
        announcementsLoading,
        announcementsError,
        refreshAnnouncements,
        liveDocuments,
        documentsLoading,
        documentsError,
        refreshDocuments,
        backendNotificationPrefs,
        updateProfileWithApi,
        toggleBackendNotificationPrefWithApi,
        publishAnnouncementWithApi,
        updateAnnouncementWithApi,
        markLiveAnnouncementRead,
        uploadLiveDocumentWithApi,
        publishLiveDocumentWithApi,
        deleteLiveDocumentWithApi,
        toastMessage,
        showToast,
        setLanguage,
        updateResidentProfile,
        toggleNotificationPref,
        recordPayment,
        createMonthlyCharge,
        sendDebtReminder,
        createMaintenanceRequest,
        updateRequestStatus,
        updateRequestDetailsAdmin,
        sendRequestMessage,
        addRequestInternalNote,
        recordRequestMaterialExpense,
        appendRequestDescription,
        addRequestPhoto,
        cancelRequest,
        confirmRequestResolution,
        reopenRequest,
        publishAnnouncement,
        markAnnouncementRead,
        uploadDocument,
        publishDocument,
        addPerson,
        togglePersonAccess,
        updateApartmentOccupancy,
        syncComplexSettings,
        updateComplexSettings,
        resetDemoData,
      }}
    >
      {children}
    </Abr1Context.Provider>
  );
}

export function useAbr1() {
  const ctx = useContext(Abr1Context);
  if (!ctx) throw new Error('useAbr1 must be used inside Abr1Provider');
  return ctx;
}
