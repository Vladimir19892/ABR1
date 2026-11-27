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
import { ResidentsManagement } from './ResidentsManagement';

export function ManagementPortal() {
  const { managementRoute } = useAbr1();

  const renderScreen = () => {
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
        return <MaintenanceServiceDesk />;
      case 'maintenance-details':
        return <MaintenanceRequestManagement />;
      case 'announcements':
        return <AnnouncementsCenter />;
      case 'documents':
        return <DocumentCenter />;
      case 'reports':
        return <ManagementReports />;
      case 'settings':
        return <ManagementSettings />;
      default:
        return <ManagementOverview />;
    }
  };

  return <ManagementLayout>{renderScreen()}</ManagementLayout>;
}
