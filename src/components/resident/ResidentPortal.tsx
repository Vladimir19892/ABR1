import { useEffect } from 'react';
import { Lock } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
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
  const { residentRoute, setResidentRoute, canViewActiveApartmentFinances } = useAbr1();
  const { t } = useTranslation();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [residentRoute]);

  const renderFinanceRestricted = () => (
    <div className="bg-surface-card border border-outline rounded-2xl p-6 max-w-lg mx-auto text-center space-y-4">
      <div className="w-11 h-11 rounded-full bg-warning-surface text-warning-text flex items-center justify-center mx-auto">
        <Lock className="w-5 h-5" />
      </div>
      <p className="text-sm font-medium text-primary">{t.auth.unauthorizedRole}</p>
      <button
        type="button"
        onClick={() => setResidentRoute('home')}
        className="px-4 py-2 rounded-xl bg-primary text-on-primary text-xs font-semibold hover:bg-secondary cursor-pointer"
      >
        {t.nav.home}
      </button>
    </div>
  );

  const renderScreen = () => {
    switch (residentRoute) {
      case 'home':
        return <ResidentHome />;
      case 'payments':
        return canViewActiveApartmentFinances ? <MyPayments /> : renderFinanceRestricted();
      case 'transaction-details':
        return canViewActiveApartmentFinances ? <TransactionDetails /> : renderFinanceRestricted();
      case 'monthly-charges':
        return canViewActiveApartmentFinances ? <MonthlyCharges /> : renderFinanceRestricted();
      case 'payment-instructions':
        return canViewActiveApartmentFinances ? <PaymentInstructions /> : renderFinanceRestricted();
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
