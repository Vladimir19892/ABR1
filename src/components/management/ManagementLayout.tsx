import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Building2,
  CreditCard,
  FileText,
  Globe,
  Home,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Search,
  Settings,
  User,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { SUPPORTED_LANGUAGES, TRANSLATIONS } from '../../i18n/translations';
import { useTranslation } from '../../i18n/useTranslation';
import { getFinanceApartments } from '../../services/financeApi';
import { useAbr1 } from '../../store/abr1Store';
import type { FinanceApartmentSummaryItem, LanguageCode, ManagementRoute } from '../../types/abr1';
import { formatApartmentCode, getTodayFormatted } from '../../utils/formatters';
import { BrandMark } from '../common/BrandMark';

export function ManagementLayout({ children }: { children: React.ReactNode }) {
  const {
    managementRoute,
    setManagementRoute,
    setPortalMode,
    setResidentRoute,
    authUser,
    activeApartmentId,
    logoutWithApi,
    apartments,
    financeVersion,
    serviceDeskRequests,
    hasServiceDeskAccess,
    setSelectedAdminApartmentId,
    setSelectedRequestId,
  } = useAbr1();

  const { t, lang, setLanguage, format, formatDate, formatNumber } = useTranslation();

  const isManager = Boolean(authUser?.roles.includes('MANAGER'));
  const isAccountant = Boolean(authUser?.roles.includes('ACCOUNTANT'));
  const isStaffOnly = Boolean(
    authUser &&
      authUser.roles.includes('MAINTENANCE_STAFF') &&
      !isManager &&
      !isAccountant
  );

  const hasResidentPortalAccess = Boolean(
    authUser &&
      (authUser.apartments.length > 0 ||
        authUser.roles.includes('PROPERTY_OWNER') ||
        authUser.roles.includes('TENANT_RESIDENT'))
  );

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickSearch, setQuickSearch] = useState('');
  const [liveApartments, setLiveApartments] = useState<FinanceApartmentSummaryItem[] | null>(null);

  useEffect(() => {
    if (!authUser || (!isManager && !isAccountant)) {
      setLiveApartments(null);
      return;
    }
    let cancelled = false;
    void getFinanceApartments().then((res) => {
      if (!cancelled && res.ok) {
        setLiveApartments(res.data.apartments);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [authUser, financeVersion, isAccountant, isManager]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  const openRequestsCount = serviceDeskRequests.filter(
    (r) => r.status !== 'CLOSED' && r.status !== 'CANCELLED'
  ).length;

  const isFinanceActive =
    managementRoute === 'finances' ||
    managementRoute === 'finances-payments' ||
    managementRoute === 'finances-charges' ||
    managementRoute === 'finances-debts' ||
    managementRoute === 'finances-expenses';

  const allNavItems: {
    id: ManagementRoute;
    label: string;
    Icon: typeof LayoutDashboard;
    active: boolean;
    badge?: number;
    visible: boolean;
  }[] = [
    {
      id: 'overview',
      label: t.management.nav.overview,
      Icon: LayoutDashboard,
      active: managementRoute === 'overview',
      visible: isManager || isAccountant,
    },
    {
      id: 'apartments',
      label: t.management.nav.apartments,
      Icon: Building2,
      active: managementRoute === 'apartments' || managementRoute === 'apartment-details',
      visible: isManager || isAccountant,
    },
    {
      id: 'residents',
      label: t.management.nav.residents,
      Icon: Users,
      active: managementRoute === 'residents',
      visible: isManager,
    },
    {
      id: 'finances',
      label: t.management.nav.finances,
      Icon: CreditCard,
      active: isFinanceActive,
      visible: isManager || isAccountant,
    },
    {
      id: 'maintenance',
      label: isStaffOnly ? t.serviceDesk.management.staffTitle : t.management.nav.maintenance,
      Icon: Wrench,
      active: managementRoute === 'maintenance' || managementRoute === 'maintenance-details',
      badge: openRequestsCount,
      visible: hasServiceDeskAccess && (isManager || Boolean(authUser?.roles.includes('MAINTENANCE_STAFF'))),
    },
    {
      id: 'announcements',
      label: t.management.nav.announcements,
      Icon: Megaphone,
      active: managementRoute === 'announcements',
      visible: isManager,
    },
    {
      id: 'documents',
      label: t.management.nav.documents,
      Icon: FileText,
      active: managementRoute === 'documents',
      visible: isManager,
    },
    {
      id: 'reports',
      label: t.management.nav.reports,
      Icon: BarChart3,
      active: managementRoute === 'reports',
      visible: isManager || isAccountant,
    },
    {
      id: 'settings',
      label: t.management.nav.settings,
      Icon: Settings,
      active: managementRoute === 'settings',
      visible: isManager,
    },
    {
      id: 'profile',
      label: t.nav.profile,
      Icon: User,
      active: managementRoute === 'profile',
      visible: Boolean(authUser),
    },
  ];

  const navItems = allNavItems.filter((item) => item.visible);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickSearch.trim().toLowerCase();
    if (!q) return;

    if (!isStaffOnly) {
      if (liveApartments) {
        const aptMatch = liveApartments.find(
          (a) =>
            a.apartmentId.toLowerCase() === q ||
            formatApartmentCode(a.apartmentId, a.block, a.unitNumber).toLowerCase() === q ||
            (a.ownerName ?? '').toLowerCase().includes(q) ||
            (a.occupantName ?? '').toLowerCase().includes(q)
        );
        if (aptMatch) {
          setSelectedAdminApartmentId(aptMatch.apartmentId);
          setManagementRoute('apartment-details');
          setQuickSearch('');
          return;
        }
      } else if (!authUser) {
        const aptMatch = apartments.find(
          (a) =>
            a.id.toLowerCase() === q ||
            formatApartmentCode(a.id, a.block).toLowerCase() === q ||
            a.ownerName.toLowerCase().includes(q)
        );
        if (aptMatch) {
          setSelectedAdminApartmentId(aptMatch.id);
          setManagementRoute('apartment-details');
          setQuickSearch('');
          return;
        }
      }
    }

    if (hasServiceDeskAccess && (isManager || authUser?.roles.includes('MAINTENANCE_STAFF'))) {
      const reqMatch = serviceDeskRequests.find(
        (r) =>
          r.requestCode.toLowerCase().includes(q) ||
          r.title.toLowerCase().includes(q) ||
          r.description.toLowerCase().includes(q)
      );
      if (reqMatch) {
        setSelectedRequestId(reqMatch.id);
        setManagementRoute('maintenance-details');
        setQuickSearch('');
        return;
      }
    }

    if (isStaffOnly) {
      setManagementRoute('maintenance');
    } else {
      setManagementRoute('apartments');
    }
  };

  const apartmentRouteCount = authUser ? liveApartments?.length : apartments.length;
  const currentRouteTitle =
    managementRoute === 'apartments'
      ? apartmentRouteCount !== undefined
        ? format(t.management.routeTitles.apartments, { count: formatNumber(apartmentRouteCount) })
        : t.management.apartments.title
      : isStaffOnly && (managementRoute === 'maintenance' || managementRoute === 'maintenance-details')
      ? t.serviceDesk.management.staffTitle
      : t.management.routeTitles[managementRoute];

  const sidebarContent = (isMobileDrawer: boolean) => (
    <div className="flex flex-col h-full min-w-0">
      <div
        className={`${
          isMobileDrawer ? 'abr1-drawer-header' : 'h-14 px-4'
        } border-b border-outline flex items-center justify-between gap-2 min-w-0`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandMark size={30} />
          <div className="min-w-0">
            <div className="font-display font-bold text-sm text-primary leading-none truncate">
              {t.management.brandTitle}
            </div>
            <div className="text-[11px] text-on-surface-muted mt-0.5 truncate">{t.management.brandSub}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden abr1-touch-target rounded-xl flex items-center justify-center text-on-surface-muted hover:text-primary hover:bg-surface cursor-pointer shrink-0"
          aria-label={t.common.closeMenu}
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav
        className={`flex-1 ${isMobileDrawer ? 'abr1-drawer-nav py-3' : 'p-3'} space-y-1 overflow-y-auto`}
        aria-label={t.management.navAria}
      >
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            data-testid={`mgmt-nav-${item.id}`}
            onClick={() => {
              setManagementRoute(item.id);
              setMobileMenuOpen(false);
            }}
            className={`w-full min-h-[44px] px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer ${
              item.active
                ? 'bg-primary text-on-primary'
                : 'text-on-surface-muted hover:text-primary hover:bg-surface'
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <item.Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </span>
            {item.badge ? (
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums shrink-0 ${
                  item.active ? 'bg-white/20 text-white' : 'bg-warning-surface text-warning-text'
                }`}
              >
                {formatNumber(item.badge)}
              </span>
            ) : null}
          </button>
        ))}
      </nav>

      <div
        className={`${isMobileDrawer ? 'abr1-drawer-footer pt-3' : 'p-3'} border-t border-outline space-y-2`}
      >
        {hasResidentPortalAccess && (() => {
          const activeLink =
            authUser?.apartments.find((a) => a.apartmentId === activeApartmentId) ??
            authUser?.apartments[0];
          const formattedActiveApt =
            formatApartmentCode(
              activeLink?.apartmentId ?? activeApartmentId,
              activeLink?.block,
              activeLink?.unitNumber
            ) || '—';
          return (
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setResidentRoute('home');
                setPortalMode('resident');
              }}
              className="w-full min-h-[44px] px-3 py-2.5 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Home className="w-4 h-4 text-accent shrink-0" />
              <span className="truncate">{format(t.management.backToResident, { apt: formattedActiveApt })}</span>
            </button>
          );
        })()}
        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            void logoutWithApi();
          }}
          className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-outline bg-surface hover:bg-danger-surface hover:text-danger text-xs font-semibold text-on-surface-muted flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5 rtl:rotate-180 shrink-0" />
          <span className="truncate">{t.profile.signOutBtn}</span>
        </button>
        <div className="px-2 pt-1 text-[11px] text-on-surface-muted truncate">
          {authUser?.legalOriginalName ?? t.management.managerLine}
        </div>
      </div>
    </div>
  );

  return (
    <div className="abr1-shell-min-h bg-surface text-on-surface flex min-w-0 overflow-x-clip">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-60 bg-surface-card border-e border-outline shrink-0 sticky top-0 abr1-sidebar-desktop">
        {sidebarContent(false)}
      </aside>

      {/* Mobile & Tablet Drawer */}
      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-primary/40 backdrop-blur-[1px] flex"
          role="dialog"
          aria-modal="true"
          aria-label={t.management.navAria}
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <aside className="w-72 max-w-[85vw] bg-surface-card h-full border-e border-outline shadow-xl">
            {sidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 abr1-header-bar bg-surface-card/95 backdrop-blur-sm border-b border-outline flex items-center justify-between gap-2.5 sm:gap-3 min-w-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-expanded={mobileMenuOpen}
              className="lg:hidden abr1-touch-primary rounded-xl border border-outline bg-surface hover:bg-accent-surface/60 flex items-center justify-center text-primary cursor-pointer shrink-0 transition-colors"
              aria-label={t.common.openMenu}
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm sm:text-base font-bold text-primary truncate min-w-0">
              {currentRouteTitle}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <form onSubmit={handleSearchSubmit} className="hidden md:block relative w-48 lg:w-64">
              <Search className="w-3.5 h-3.5 text-on-surface-muted absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                placeholder={t.management.searchPlaceholder}
                className="w-full min-h-[38px] ps-8 pe-3 py-1.5 rounded-xl border border-outline bg-surface text-xs text-primary focus:outline-none focus:border-accent focus:bg-surface-card"
              />
            </form>

            <div className="flex items-center gap-1 min-h-[44px] md:min-h-[38px] px-2.5 rounded-xl border border-outline bg-surface max-w-[116px] sm:max-w-none shrink-0">
              <Globe className="w-3.5 h-3.5 text-secondary shrink-0" aria-hidden="true" />
              <select
                value={lang}
                onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                aria-label={t.common.languageAria}
                className="bg-transparent text-xs font-semibold text-primary focus:outline-none cursor-pointer min-w-0 max-w-full truncate min-h-[44px] md:min-h-[38px]"
              >
                {SUPPORTED_LANGUAGES.map((code) => (
                  <option key={code} value={code}>
                    {TRANSLATIONS[code].label}
                  </option>
                ))}
              </select>
            </div>

            <span className="hidden xl:inline text-xs font-medium text-on-surface-muted tabular-nums whitespace-nowrap">
              {formatDate(getTodayFormatted())}
            </span>
          </div>
        </header>

        <main className="flex-1 min-w-0 abr1-management-main max-w-[1200px] w-full mx-auto abr1-cq">
          {children}
        </main>
      </div>
    </div>
  );
}
