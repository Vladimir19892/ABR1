import { useEffect } from 'react';
import { ShieldAlert } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { useAbr1 } from '../../store/abr1Store';
import { AnnouncementsCenter } from './AnnouncementsCenter';
import { ApartmentDetails } from './ApartmentDetails';
import { ApartmentsDirectory } from './ApartmentsDirectory';
import { DocumentCenter } from './DocumentCenter';
import { FinancialManagement } from './FinancialManagement';
import { MaintenanceRequestManagement } from './MaintenanceRequestManagement';
import { MaintenanceServiceDesk } from './MaintenanceServiceDesk';
import { ManagementLayout } from './ManagementLayout';
import { ManagementOverview } from './ManagementOverview';
import { ManagementReports } from './ManagementReports';
import { ManagementSettings } from './ManagementSettings';
import { ResidentProfile } from '../resident/ResidentProfile';
import { ResidentsManagement } from './ResidentsManagement';

export function ManagementPortal() {
  const { managementRoute, authUser, hasServiceDeskAccess } = useAbr1();
  const { t } = useTranslation();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [managementRoute]);

  const isManager = Boolean(authUser?.roles.includes('MANAGER'));
  const isAccountant = Boolean(authUser?.roles.includes('ACCOUNTANT'));
  const isStaff = Boolean(authUser?.roles.includes('MAINTENANCE_STAFF'));
  const isStaffOnly = isStaff && !isManager && !isAccountant;
  const canOpenServiceDesk = hasServiceDeskAccess && (isManager || isStaff);

  const renderUnauthorizedDesk = () => (
    <div className="bg-surface-card border border-outline rounded-2xl p-8 text-center max-w-lg mx-auto my-8">
      <ShieldAlert className="w-8 h-8 text-danger mx-auto mb-3" />
      <h2 className="text-base font-bold text-primary">{t.serviceDesk.management.noDeskAccessTitle}</h2>
      <p className="text-xs text-on-surface-muted mt-1.5 leading-relaxed">
        {t.serviceDesk.management.noDeskAccessBody}
      </p>
    </div>
  );

  const renderScreen = () => {
    if (managementRoute === 'profile') {
      return <ResidentProfile />;
    }

    if (isStaffOnly && managementRoute !== 'maintenance' && managementRoute !== 'maintenance-details') {
      return <MaintenanceServiceDesk />;
    }

    switch (managementRoute) {
      case 'overview':
        return <ManagementOverview />;
      case 'apartments':
        return <ApartmentsDirectory />;
      case 'apartment-details':
        return <ApartmentDetails />;
      case 'residents':
        return <ResidentsManagement />;
      case 'finances':
      case 'finances-payments':
      case 'finances-charges':
      case 'finances-debts':
      case 'finances-expenses':
        return <FinancialManagement />;
      case 'maintenance':
        return canOpenServiceDesk ? <MaintenanceServiceDesk /> : renderUnauthorizedDesk();
      case 'maintenance-details':
        return canOpenServiceDesk ? <MaintenanceRequestManagement /> : renderUnauthorizedDesk();
      case 'announcements':
        return <AnnouncementsCenter />;
      case 'documents':
        return <DocumentCenter />;
      case 'reports':
        return <ManagementReports />;
      case 'settings':
        return <ManagementSettings />;
      default:
        return isStaffOnly ? <MaintenanceServiceDesk /> : <ManagementOverview />;
    }
  };

  return <ManagementLayout>{renderScreen()}</ManagementLayout>;
}
