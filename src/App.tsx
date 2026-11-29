import { CheckCircle2, Loader2 } from 'lucide-react';
import { AuthPortal } from './components/auth/AuthPortal';
import { ManagementPortal } from './components/management/ManagementPortal';
import { ResidentPortal } from './components/resident/ResidentPortal';
import { useTranslation } from './i18n/useTranslation';
import { Abr1Provider, useAbr1 } from './store/abr1Store';

function AppShell() {
  const { portalMode, authUser, authLoading, canAccessManagement, toastMessage } = useAbr1();
  const { t } = useTranslation();

  if (authLoading) {
    return (
      <div className="min-h-screen bg-surface flex flex-col items-center justify-center gap-3 p-6 text-primary">
        <Loader2 className="w-6 h-6 animate-spin text-accent" />
        <p className="text-sm font-medium text-on-surface-muted">{t.auth.checkingSession}</p>
      </div>
    );
  }

  const showManagement = Boolean(authUser && portalMode === 'management' && canAccessManagement);
  const showResident = Boolean(authUser && portalMode === 'resident');

  return (
    <>
      {!showManagement && !showResident && <AuthPortal />}
      {showResident && <ResidentPortal />}
      {showManagement && <ManagementPortal />}

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-primary text-on-primary shadow-lg text-xs font-semibold flex items-center gap-2 border border-white/15 max-w-[90vw]"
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
