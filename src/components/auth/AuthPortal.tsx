import { useAbr1 } from '../../store/abr1Store';
import { AccountActivation } from './AccountActivation';
import { PasswordRecovery } from './PasswordRecovery';
import { ResidentLogin } from './ResidentLogin';

export function AuthPortal() {
  const { authRoute } = useAbr1();

  if (authRoute === 'activation') return <AccountActivation />;
  if (authRoute === 'recovery') return <PasswordRecovery />;
  return <ResidentLogin />;
}
