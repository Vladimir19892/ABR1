import { CheckCircle2, Loader2 } from 'lucide-react';
import { lazy, Suspense, useCallback } from 'react';
import { AuthPortal } from './components/auth/AuthPortal';
import { ManagementPortal } from './components/management/ManagementPortal';
import { ResidentPortal } from './components/resident/ResidentPortal';
import { useNativeCapacitorBridge } from './hooks/useNativeCapacitorBridge';
import { useViewportSafeAreaBridge } from './hooks/useViewportSafeAreaBridge';
import { useTranslation } from './i18n/useTranslation';
import { Abr1Provider, useAbr1 } from './store/abr1Store';

const SafeAreaDiagnosticsOverlay = import.meta.env.DEV
  ? lazy(() =>
      import('./components/common/SafeAreaDiagnosticsOverlay').then((m) => ({
        default: m.SafeAreaDiagnosticsOverlay,
      }))
    )
  : null;

function AppShell() {
  useViewportSafeAreaBridge();
  const {
    portalMode,
    authUser,
    authLoading,
    canAccessManagement,
    toastMessage,
    authRoute,
    setAuthRoute,
    residentRoute,
    setResidentRoute,
    managementRoute,
    setManagementRoute,
  } = useAbr1();
  const { t } = useTranslation();

  const showManagement = Boolean(authUser && portalMode === 'management' && canAccessManagement);
  const showResident = Boolean(authUser && portalMode === 'resident');
  const isAuthScreen = !authLoading && !showManagement && !showResident;

  const handleHardwareBack = useCallback((): boolean => {
    if (isAuthScreen) {
      if (authRoute !== 'login') {
        setAuthRoute('login');
        return true;
      }
      return false;
    }

    if (showResident) {
      if (
        residentRoute === 'payment-instructions' ||
        residentRoute === 'transaction-details' ||
        residentRoute === 'monthly-charges'
      ) {
        setResidentRoute('payments');
        return true;
      }
      if (residentRoute === 'create-request' || residentRoute === 'request-details') {
        setResidentRoute('requests');
        return true;
      }
      if (residentRoute === 'announcement-details') {
        setResidentRoute('announcements');
        return true;
      }
      if (residentRoute === 'document-details') {
        setResidentRoute('documents');
        return true;
      }
      if (residentRoute !== 'home') {
        setResidentRoute('home');
        return true;
      }
      return false;
    }

    if (showManagement) {
      if (managementRoute === 'apartment-details') {
        setManagementRoute('apartments');
        return true;
      }
      if (managementRoute === 'maintenance-details') {
        setManagementRoute('maintenance');
        return true;
      }
      if (managementRoute.startsWith('finances-')) {
        setManagementRoute('finances');
        return true;
      }
      if (managementRoute !== 'overview') {
        setManagementRoute('overview');
        return true;
      }
    }

    return false;
  }, [
    isAuthScreen,
    authRoute,
    setAuthRoute,
    showResident,
    residentRoute,
    setResidentRoute,
    showManagement,
    managementRoute,
    setManagementRoute,
  ]);

  useNativeCapacitorBridge({
    isAuthScreen,
    onNavigateBack: handleHardwareBack,
  });

  if (authLoading) {
    return (
      <div className="abr1-shell-min-h bg-surface abr1-auth-screen flex flex-col items-center justify-center gap-3 text-primary">
        <Loader2 className="w-6 h-6 animate-spin text-accent" />
        <p className="text-sm font-medium text-on-surface-muted">{t.auth.checkingSession}</p>
        {SafeAreaDiagnosticsOverlay && (
          <Suspense fallback={null}>
            <SafeAreaDiagnosticsOverlay />
          </Suspense>
        )}
      </div>
    );
  }

  return (
    <>
      {!showManagement && !showResident && <AuthPortal />}
      {showResident && <ResidentPortal />}
      {showManagement && <ManagementPortal />}
      {SafeAreaDiagnosticsOverlay && (
        <Suspense fallback={null}>
          <SafeAreaDiagnosticsOverlay />
        </Suspense>
      )}

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed abr1-toast left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-primary text-on-primary shadow-lg text-xs font-semibold flex items-center gap-2 border border-white/15"
        >
          <CheckCircle2 className="w-4 h-4 text-accent-surface shrink-0" />
          <span className="truncate">{toastMessage}</span>
        </div>
      )}
    </>
  );
}

export default function App() {
  return (
    <Abr1Provider>
      <AppShell />
    </Abr1Provider>
  );
}
