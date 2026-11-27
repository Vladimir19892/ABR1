import { CheckCircle2 } from 'lucide-react';
import { AuthPortal } from './components/auth/AuthPortal';
import { ManagementPortal } from './components/management/ManagementPortal';
import { ResidentPortal } from './components/resident/ResidentPortal';
import { Abr1Provider, useAbr1 } from './store/abr1Store';

function AppShell() {
  const { portalMode, toastMessage } = useAbr1();

  return (
    <>
      {portalMode === 'auth' && <AuthPortal />}
      {portalMode === 'resident' && <ResidentPortal />}
      {portalMode === 'management' && <ManagementPortal />}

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
