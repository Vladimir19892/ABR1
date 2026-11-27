import { useAbr1 } from '../../store/abr1Store';
import { AnnouncementDetails } from './AnnouncementDetails';
import { CreateRequest } from './CreateRequest';
import { DocumentDetails } from './DocumentDetails';
import { MaintenanceRequestDetails } from './MaintenanceRequestDetails';
import { MonthlyCharges } from './MonthlyCharges';
import { MyPayments } from './MyPayments';
import { MyRequests } from './MyRequests';
import { PaymentInstructions } from './PaymentInstructions';
import { ResidentAnnouncements } from './ResidentAnnouncements';
import { ResidentDocuments } from './ResidentDocuments';
import { ResidentHome } from './ResidentHome';
import { ResidentLayout } from './ResidentLayout';
import { ResidentProfile } from './ResidentProfile';
import { SearchExplore } from './SearchExplore';
import { TransactionDetails } from './TransactionDetails';

export function ResidentPortal() {
  const { residentRoute } = useAbr1();

  const renderScreen = () => {
    switch (residentRoute) {
      case 'home':
        return <ResidentHome />;
      case 'payments':
        return <MyPayments />;
      case 'transaction-details':
        return <TransactionDetails />;
      case 'monthly-charges':
        return <MonthlyCharges />;
      case 'payment-instructions':
        return <PaymentInstructions />;
      case 'requests':
        return <MyRequests />;
      case 'create-request':
        return <CreateRequest />;
      case 'request-details':
        return <MaintenanceRequestDetails />;
      case 'announcements':
        return <ResidentAnnouncements />;
      case 'announcement-details':
        return <AnnouncementDetails />;
      case 'documents':
        return <ResidentDocuments />;
      case 'document-details':
        return <DocumentDetails />;
      case 'search':
        return <SearchExplore />;
      case 'profile':
        return <ResidentProfile />;
      default:
        return <ResidentHome />;
    }
  };

  return <ResidentLayout>{renderScreen()}</ResidentLayout>;
}
