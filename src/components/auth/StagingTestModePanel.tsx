import { FlaskConical, RotateCcw } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';

export type StagingTestRole = 'MANAGER' | 'TENANT_RESIDENT';

interface StagingTestAccount {
  role: StagingTestRole;
  email: string;
  password: string;
}

const LOCAL_CREDENTIALS_ENABLED =
  import.meta.env.VITE_ABR1_STAGING_TEST_MODE === 'true' &&
  import.meta.env.VITE_ABR1_LOCAL_TEST_CREDENTIALS === 'true';

const STAGING_TEST_ACCOUNTS: readonly StagingTestAccount[] = [
  {
    role: 'MANAGER',
    email: LOCAL_CREDENTIALS_ENABLED
      ? String(import.meta.env.VITE_ABR1_TEST_MANAGER_EMAIL ?? 'bobgameak@gmail.com')
      : 'bobgameak@gmail.com',
    password: LOCAL_CREDENTIALS_ENABLED
      ? String(import.meta.env.VITE_ABR1_TEST_MANAGER_PASSWORD ?? '')
      : '',
  },
  {
    role: 'TENANT_RESIDENT',
    email: LOCAL_CREDENTIALS_ENABLED
      ? String(import.meta.env.VITE_ABR1_TEST_RESIDENT_EMAIL ?? 'volodya.litvinov.89@bk.ru')
      : 'volodya.litvinov.89@bk.ru',
    password: LOCAL_CREDENTIALS_ENABLED
      ? String(import.meta.env.VITE_ABR1_TEST_RESIDENT_PASSWORD ?? '')
      : '',
  },
];

interface StagingTestModePanelProps {
  selectedRole: StagingTestRole | null;
  onSelectRole: (role: StagingTestRole, email: string, password: string) => void;
  onClear: () => void;
  disabled?: boolean;
}

export function StagingTestModePanel({
  selectedRole,
  onSelectRole,
  onClear,
  disabled = false,
}: StagingTestModePanelProps) {
  if (import.meta.env.VITE_ABR1_STAGING_TEST_MODE !== 'true') {
    return null;
  }

  const { t } = useTranslation();

  return (
    <div
      data-testid="staging-test-mode-panel"
      className="mt-4 p-3 rounded-xl bg-warning-surface/70 border border-warning/40 text-start"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <FlaskConical className="w-3.5 h-3.5 text-warning-text shrink-0" />
          <span className="text-[11px] font-bold uppercase tracking-wide text-warning-text truncate">
            {t.auth.stagingTest.badge}
          </span>
        </div>
        <button
          type="button"
          onClick={onClear}
          disabled={disabled}
          data-testid="staging-test-clear"
          className="inline-flex items-center gap-1 min-h-[36px] px-2.5 py-1 rounded-lg border border-outline bg-surface-card text-[11px] font-semibold text-primary hover:bg-surface disabled:opacity-50 shrink-0 cursor-pointer"
        >
          <RotateCcw className="w-3 h-3 shrink-0" />
          <span>{t.auth.stagingTest.clearBtn}</span>
        </button>
      </div>

      <div className="mt-2.5 grid grid-cols-2 gap-2">
        {STAGING_TEST_ACCOUNTS.map((account) => {
          const isSelected = selectedRole === account.role;
          const roleLabel =
            account.role === 'MANAGER'
              ? t.auth.stagingTest.roleManager
              : t.auth.stagingTest.roleTenant;
          return (
            <button
              key={account.role}
              type="button"
              disabled={disabled}
              data-testid={`staging-role-${account.role}`}
              aria-pressed={isSelected}
              onClick={() => onSelectRole(account.role, account.email, account.password)}
              className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-start transition-colors cursor-pointer disabled:opacity-50 ${
                isSelected
                  ? 'border-primary bg-primary text-on-primary shadow-xs'
                  : 'border-outline bg-surface-card text-primary hover:border-secondary'
              }`}
            >
              <span className="block text-xs font-semibold leading-tight truncate">
                {roleLabel}
              </span>
              <span
                dir="ltr"
                className={`block text-[11px] font-mono leading-tight mt-0.5 truncate ${
                  isSelected ? 'text-white/85' : 'text-on-surface-muted'
                }`}
              >
                {account.email}
              </span>
            </button>
          );
        })}
      </div>

      <p className="mt-2 text-[11px] text-on-surface-muted leading-snug">
        {LOCAL_CREDENTIALS_ENABLED
          ? t.auth.stagingTest.localCredentialsHint
          : t.auth.stagingTest.manualPasswordHint}
      </p>
    </div>
  );
}
