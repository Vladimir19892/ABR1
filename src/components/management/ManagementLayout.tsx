import React, { useState } from 'react';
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
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { SUPPORTED_LANGUAGES, TRANSLATIONS } from '../../i18n/translations';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import { LanguageCode, ManagementRoute } from '../../types/abr1';
import { getTodayFormatted } from '../../utils/formatters';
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
  ];

  const navItems = allNavItems.filter((item) => item.visible);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickSearch.trim().toLowerCase();
    if (!q) return;

    if (!isStaffOnly) {
      const aptMatch = apartments.find(
        (a) => a.id.toLowerCase() === q || a.ownerName.toLowerCase().includes(q)
      );
      if (aptMatch) {
        setSelectedAdminApartmentId(aptMatch.id);
        setManagementRoute('apartment-details');
        setQuickSearch('');
        return;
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

  const currentRouteTitle =
    managementRoute === 'apartments'
      ? format(t.management.routeTitles.apartments, { count: formatNumber(apartments.length) })
      : isStaffOnly && (managementRoute === 'maintenance' || managementRoute === 'maintenance-details')
      ? t.serviceDesk.management.staffTitle
      : t.management.routeTitles[managementRoute];

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="h-14 px-4 border-b border-outline flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <BrandMark size={30} />
          <div>
            <div className="font-display font-bold text-sm text-primary leading-none">
              {t.management.brandTitle}
            </div>
            <div className="text-[11px] text-on-surface-muted mt-0.5">{t.management.brandSub}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-on-surface-muted hover:text-primary cursor-pointer"
          aria-label={t.common.closeMenu}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label={t.management.navAria}>
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setManagementRoute(item.id);
              setMobileMenuOpen(false);
            }}
            className={`w-full px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer ${
              item.active
                ? 'bg-primary text-on-primary'
                : 'text-on-surface-muted hover:text-primary hover:bg-surface'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <item.Icon className="w-4 h-4 shrink-0" />
              <span>{item.label}</span>
            </span>
            {item.badge ? (
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${
                  item.active ? 'bg-white/20 text-white' : 'bg-warning-surface text-warning-text'
                }`}
              >
                {formatNumber(item.badge)}
              </span>
            ) : null}
          </button>
        ))}
      </nav>

      <div className="p-3 border-t border-outline space-y-2">
        {hasResidentPortalAccess && (
          <button
            type="button"
            onClick={() => {
              setResidentRoute('home');
              setPortalMode('resident');
            }}
            className="w-full px-3 py-2.5 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Home className="w-4 h-4 text-accent shrink-0" />
            {format(t.management.backToResident, { apt: activeApartmentId })}
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            void logoutWithApi();
          }}
          className="w-full px-3 py-2 rounded-xl border border-outline bg-surface hover:bg-danger-surface hover:text-danger text-xs font-semibold text-on-surface-muted flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5 rtl:rotate-180 shrink-0" />
          {t.profile.signOutBtn}
        </button>
        <div className="px-2 pt-1 text-[11px] text-on-surface-muted truncate">
          {authUser?.legalOriginalName ?? t.management.managerLine}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-surface text-on-surface flex min-w-0 overflow-x-clip">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-60 bg-surface-card border-e border-outline shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-primary/40 flex"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <aside className="w-64 max-w-[85vw] bg-surface-card h-full border-e border-outline shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-14 bg-surface-card/95 backdrop-blur-sm border-b border-outline px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-3 min-w-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden w-9 h-9 rounded-lg border border-outline flex items-center justify-center text-primary cursor-pointer shrink-0"
              aria-label={t.common.openMenu}
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-sm font-bold text-primary truncate min-w-0">
              {currentRouteTitle}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <form onSubmit={handleSearchSubmit} className="hidden sm:block relative w-48 md:w-64">
              <Search className="w-3.5 h-3.5 text-on-surface-muted absolute start-3 top-2.5" />
              <input
                type="text"
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                placeholder={t.management.searchPlaceholder}
                className="w-full ps-8 pe-3 py-1.5 rounded-lg border border-outline bg-surface text-xs text-primary focus:outline-none focus:border-accent focus:bg-surface-card"
              />
            </form>

            <div className="flex items-center gap-1 px-2 py-1 rounded-lg border border-outline bg-surface max-w-[118px] sm:max-w-none">
              <Globe className="w-3.5 h-3.5 text-secondary shrink-0" aria-hidden="true" />
              <select
                value={lang}
                onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                aria-label={t.common.languageAria}
                className="bg-transparent text-xs font-semibold text-primary focus:outline-none cursor-pointer min-w-0 max-w-full truncate"
              >
                {SUPPORTED_LANGUAGES.map((code) => (
                  <option key={code} value={code}>
                    {TRANSLATIONS[code].label}
                  </option>
                ))}
              </select>
            </div>

            <span className="hidden md:inline text-xs font-medium text-on-surface-muted tabular-nums">
              {formatDate(getTodayFormatted())}
            </span>
          </div>
        </header>

        <main className="flex-1 min-w-0 p-3 sm:p-6 max-w-[1200px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
