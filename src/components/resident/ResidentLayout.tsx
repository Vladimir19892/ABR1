import React, { useEffect } from 'react';
import {
  Bell,
  Building2,
  CreditCard,
  Globe,
  Home,
  Megaphone,
  Search,
  User,
  Wrench,
} from 'lucide-react';
import { SUPPORTED_LANGUAGES, TRANSLATIONS } from '../../i18n/translations';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import { LanguageCode, ResidentRoute } from '../../types/abr1';
import { formatApartmentCode, getInitials } from '../../utils/formatters';
import { BrandMark } from '../common/BrandMark';

interface ResidentLayoutProps {
  children: React.ReactNode;
}

export function ResidentLayout({ children }: ResidentLayoutProps) {
  const {
    residentRoute,
    setResidentRoute,
    setPortalMode,
    apartments,
    activeApartmentId,
    authUser,
    canAccessManagement,
    canViewActiveApartmentFinances,
    announcements,
    liveAnnouncements,
  } = useAbr1();

  const { t, lang, setLanguage } = useTranslation();

  useEffect(() => {
    document.documentElement.dataset.abr1HasBottomNav = 'true';
    return () => {
      delete document.documentElement.dataset.abr1HasBottomNav;
    };
  }, []);
  const activeAptLink =
    authUser?.apartments.find((a) => a.apartmentId === activeApartmentId) ??
    authUser?.apartments[0] ??
    null;
  const demoApt = !authUser
    ? (apartments.find((a) => a.id === activeApartmentId) ?? apartments[0])
    : null;
  const displayAptCode =
    formatApartmentCode(
      activeAptLink?.apartmentId ?? (authUser ? activeApartmentId : demoApt?.id),
      activeAptLink?.block ?? demoApt?.block ?? null,
      activeAptLink?.unitNumber ?? null
    ) || '—';
  const activeBlock = authUser ? (activeAptLink?.block ?? null) : (demoApt?.block ?? 'A');
  const displayName = authUser?.legalOriginalName ?? displayAptCode;
  const activeBlockAudience = activeBlock === 'B' ? 'Блок B' : activeBlock === 'A' ? 'Блок A' : null;
  const unreadCount = authUser
    ? liveAnnouncements.filter(
        (a) =>
          a.status === 'published' &&
          (a.audience === 'all' || (activeBlock ? a.audience === activeBlock : true)) &&
          !a.readByMe
      ).length
    : announcements.filter(
        (a) =>
          a.status === 'Опубликовано' &&
          (a.audience === 'Все жильцы' || (activeBlockAudience !== null && a.audience === activeBlockAudience)) &&
          !a.readByResident
      ).length;

  const isPaymentsActive =
    residentRoute === 'payments' ||
    residentRoute === 'transaction-details' ||
    residentRoute === 'monthly-charges' ||
    residentRoute === 'payment-instructions';
  const isRequestsActive =
    residentRoute === 'requests' ||
    residentRoute === 'create-request' ||
    residentRoute === 'request-details';
  const isNewsActive =
    residentRoute === 'announcements' ||
    residentRoute === 'announcement-details' ||
    residentRoute === 'documents' ||
    residentRoute === 'document-details';

  const navItems: { id: ResidentRoute; label: string; Icon: typeof Home; active: boolean; badge?: number }[] = [
    { id: 'home', label: t.nav.home, Icon: Home, active: residentRoute === 'home' },
    ...(canViewActiveApartmentFinances
      ? [{ id: 'payments' as ResidentRoute, label: t.nav.payments, Icon: CreditCard, active: isPaymentsActive }]
      : []),
    { id: 'requests', label: t.nav.requests, Icon: Wrench, active: isRequestsActive },
    { id: 'announcements', label: t.nav.news, Icon: Megaphone, active: isNewsActive, badge: unreadCount },
    { id: 'profile', label: t.nav.profile, Icon: User, active: residentRoute === 'profile' },
  ];

  return (
    <div className="abr1-shell-min-h bg-surface text-on-surface flex flex-col min-w-0 overflow-x-clip">
      {/* Top Header */}
      <header className="sticky top-0 z-30 abr1-header-bar bg-surface-card/95 backdrop-blur-sm border-b border-outline flex items-center">
        <div className="max-w-5xl w-full mx-auto h-14 flex items-center justify-between gap-2 sm:gap-3 min-w-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setResidentRoute('home')}
              className="flex items-center gap-2.5 text-start cursor-pointer min-w-0 min-h-[44px] py-1"
            >
              <BrandMark size={32} />
              <div className="leading-tight min-w-0">
                <div className="font-display font-bold text-sm text-primary tracking-tight truncate">
                  <bdi dir="ltr">{t.common.complexShort}</bdi>
                </div>
                <div className="text-[11px] text-on-surface-muted tabular-nums truncate">
                  {t.common.aptShort} <bdi dir="ltr">{displayAptCode}</bdi>
                  {activeBlock ? ` · ${activeBlock === 'B' ? t.common.blockB : t.common.blockA}` : ''}
                </div>
              </div>
            </button>

            {/* Desktop Navigation */}
            <nav className="hidden lg:flex items-center gap-0.5 xl:gap-1 ms-1.5 xl:ms-3 min-w-0" aria-label={t.nav.residentNavAria}>
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setResidentRoute(item.id)}
                  className={`px-2 xl:px-3 py-1.5 min-h-[38px] rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    item.active
                      ? 'bg-accent-surface text-primary'
                      : 'text-on-surface-muted hover:text-primary hover:bg-surface'
                  }`}
                >
                  <item.Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                  {item.badge ? (
                    <span className="ms-0.5 px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-danger text-white tabular-nums">
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <div className="hidden md:flex items-center gap-1 px-2.5 py-1 min-h-[38px] rounded-xl border border-outline bg-surface">
              <Globe className="w-3.5 h-3.5 text-secondary shrink-0" aria-hidden="true" />
              <select
                value={lang}
                onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                aria-label={t.common.languageAria}
                className="bg-transparent text-xs font-semibold text-primary focus:outline-none cursor-pointer"
              >
                {SUPPORTED_LANGUAGES.map((code) => (
                  <option key={code} value={code}>
                    {TRANSLATIONS[code].label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => setResidentRoute('search')}
              className={`abr1-touch-target lg:min-w-[38px] lg:min-h-[38px] rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                residentRoute === 'search'
                  ? 'bg-accent-surface text-primary'
                  : 'text-on-surface-muted hover:bg-surface hover:text-primary'
              }`}
              aria-label={t.common.search}
              title={t.nav.searchTitle}
            >
              <Search className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setResidentRoute('announcements')}
              className="relative abr1-touch-target lg:min-w-[38px] lg:min-h-[38px] rounded-xl flex items-center justify-center text-on-surface-muted hover:bg-surface hover:text-primary transition-colors cursor-pointer"
              aria-label={t.nav.notificationsAria}
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute top-2.5 end-2.5 lg:top-1.5 lg:end-1.5 w-2 h-2 rounded-full bg-danger" />
              )}
            </button>

            {canAccessManagement && (
              <button
                type="button"
                onClick={() => setPortalMode('management')}
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 min-h-[44px] lg:min-h-[38px] py-1.5 rounded-xl border border-outline bg-surface hover:bg-accent-surface text-xs font-semibold text-primary transition-colors cursor-pointer whitespace-nowrap"
                title={t.nav.switchToManagementTitle}
              >
                <Building2 className="w-3.5 h-3.5 text-secondary shrink-0" />
                <span>{t.common.managementConsoleShort}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setResidentRoute('profile')}
              className="abr1-touch-target lg:min-w-[38px] lg:min-h-[38px] rounded-xl flex items-center justify-center cursor-pointer shrink-0 hover:bg-surface/70 transition-colors"
              aria-label={t.nav.profileAria}
            >
              <span className="w-8 h-8 rounded-full bg-primary text-on-primary text-xs font-bold flex items-center justify-center">
                {getInitials(displayName)}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full min-w-0 mx-auto abr1-resident-main abr1-cq">
        {children}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        className="lg:hidden z-30 bg-surface-card/98 backdrop-blur-sm border-t border-outline abr1-bottom-bar flex items-center justify-around gap-0.5"
        aria-label={t.nav.mobileMenuAria}
      >
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setResidentRoute(item.id)}
            className={`relative flex-1 min-w-0 min-h-[48px] flex flex-col items-center justify-center gap-0.5 px-1 py-1.5 rounded-xl text-[10px] sm:text-[11px] font-semibold transition-colors cursor-pointer ${
              item.active ? 'text-primary bg-accent-surface/55' : 'text-on-surface-muted hover:text-primary'
            }`}
          >
            <div className="relative">
              <item.Icon className={`w-5 h-5 ${item.active ? 'text-accent' : ''}`} />
              {item.badge ? (
                <span className="absolute -top-1 -end-1.5 min-w-[14px] h-[14px] px-1 rounded-full bg-danger text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                  {item.badge}
                </span>
              ) : null}
            </div>
            <span className="truncate max-w-full">{item.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
