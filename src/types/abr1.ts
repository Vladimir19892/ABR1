export type PortalMode = 'resident' | 'management' | 'auth';

export type ResidentRoute =
  | 'home'
  | 'payments'
  | 'transaction-details'
  | 'monthly-charges'
  | 'payment-instructions'
  | 'requests'
  | 'create-request'
  | 'request-details'
  | 'announcements'
  | 'announcement-details'
  | 'documents'
  | 'document-details'
  | 'search'
  | 'profile';

export type ManagementRoute =
  | 'overview'
  | 'apartments'
  | 'apartment-details'
  | 'residents'
  | 'finances'
  | 'finances-payments'
  | 'finances-charges'
  | 'finances-debts'
  | 'finances-expenses'
  | 'maintenance'
  | 'maintenance-details'
  | 'announcements'
  | 'documents'
  | 'reports'
  | 'settings';

export type AuthRoute = 'login' | 'activation' | 'recovery';

export type SystemRole =
  | 'MANAGER'
  | 'ACCOUNTANT'
  | 'MAINTENANCE_STAFF'
  | 'PROPERTY_OWNER'
  | 'TENANT_RESIDENT';

export type ApartmentRelationshipType =
  | 'owner'
  | 'co_owner'
  | 'tenant'
  | 'family_member'
  | 'authorized_representative';

export interface AuthApartmentLink {
  apartmentId: string;
  block: 'A' | 'B';
  unitNumber: number;
  floor: number | null;
  layout: string | null;
  relationshipType: ApartmentRelationshipType;
  isPrimary: boolean;
  canViewFinances: boolean;
}

export interface AuthUser {
  personId: string;
  email: string | null;
  legalOriginalName: string;
  preferredLanguage: LanguageCode;
  status: 'invited' | 'active' | 'suspended';
  roles: SystemRole[];
  apartments: AuthApartmentLink[];
}

export type LanguageCode = 'ru' | 'tr' | 'en' | 'uk' | 'fa' | 'bs';

export type OccupancyStatus = 'Проживает собственник' | 'Сдана в аренду' | 'Свободна';

export interface Apartment {
  id: string; // e.g. 'A-8'
  block: 'A' | 'B';
  floor: number;
  layout: string;
  ownerName: string;
  tenantName: string;
  occupancy: OccupancyStatus;
  monthlyAidat: number;
  charged2026: number;
  paid2026: number;
  balance: number; // positive = debt, 0 = clear, negative = credit/overpaid
  paidThrough: string;
  nextPaymentDate: string;
  overdueMonths: number;
}

export interface Person {
  id: string;
  fullName: string;
  apartments: string[];
  role: 'owner' | 'tenant';
  roleLabel: string;
  phone: string;
  email: string;
  status: 'Активен' | 'Ожидает' | 'Приостановлен';
  portalActive: boolean;
}

export type TransactionKind = 'payment' | 'charge' | 'additional' | 'expense';

export interface Transaction {
  id: string;
  apartmentId: string; // 'A-8' or 'Общий'
  block: 'A' | 'B' | 'Комплекс';
  date: string; // '05.11.2026'
  periodKey: string; // '2026-11'
  periodLabel: string; // 'Ноябрь 2026'
  kind: TransactionKind;
  category: string;
  title: string;
  description: string;
  amount: number; // positive for income/payment, negative or charge amount stored explicitly
  method: string;
  registeredBy: string;
  statusLabel: string;
  receiptAvailable?: boolean;
}

export type RequestStatus =
  | 'Новая'
  | 'Принята'
  | 'В работе'
  | 'Ожидает материалов'
  | 'Выполнена'
  | 'Закрыта'
  | 'Отменена';

export type RequestPriority = 'Обычная' | 'Средний' | 'Высокий' | 'Срочная';

export interface RequestTimelineStep {
  label: string;
  timestamp: string;
  completed: boolean;
  current?: boolean;
}

export interface RequestMessage {
  id: string;
  senderRole: 'resident' | 'management';
  senderName: string;
  timestamp: string;
  text: string;
}

export interface InternalNote {
  id: string;
  author: string;
  timestamp: string;
  text: string;
}

export interface MaintenanceRequest {
  id: string; // '#ABR1-00245'
  apartmentId: string;
  residentName: string;
  category: string;
  title: string;
  description: string;
  preferredContact: string;
  priority: RequestPriority;
  status: RequestStatus;
  createdAt: string;
  updatedAt: string;
  periodKey: string;
  assignee: string;
  photos: string[];
  timeline: RequestTimelineStep[];
  messages: RequestMessage[];
  internalNotes: InternalNote[];
  completionComment?: string;
  materialCost?: number;
}

export interface Announcement {
  id: string;
  title: string;
  category: string;
  audience: 'Все жильцы' | 'Блок A' | 'Блок B';
  date: string;
  summary: string;
  body: string;
  important: boolean;
  readByResident: boolean;
  responsible: string;
  workWindow?: string;
  attachmentName?: string;
  attachmentSize?: string;
  status: 'Опубликовано' | 'Черновик' | 'Запланировано';
}

export interface ComplexDocument {
  id: string;
  title: string;
  category: string;
  date: string;
  format: string;
  size: string;
  visibility: 'Все жильцы' | 'Собственники' | 'Блок A' | 'Блок B' | 'Только УК';
  summary: string;
  previewParagraphs: { heading: string; text: string }[];
  systemTemplate?: 'uploaded_default';
}

export type AuditEvent =
  | {
      type: 'PAYMENT_REGISTERED';
      apartmentId: string;
      oldBalance: number;
      newBalance: number;
      isAdvance?: boolean;
    }
  | {
      type: 'MONTHLY_CHARGE_CREATED';
      count: number;
      scope: 'all' | 'A' | 'B';
      amount: number;
      periodKey: string;
      periodLabel?: string;
    }
  | {
      type: 'DEBT_REMINDER_SENT';
      apartmentId: string;
    }
  | {
      type: 'REQUEST_STATUS_UPDATED';
      requestId: string;
      status: RequestStatus;
    }
  | {
      type: 'PERSON_ACCESS_TOGGLED';
      personName: string;
      active: boolean;
    }
  | {
      type: 'COMPLEX_SETTINGS_UPDATED';
    };

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  user: string;
  action: string;
  target: string;
  change: string;
  event?: AuditEvent;
}

export interface NotificationPrefs {
  paymentReminders: boolean;
  newCharges: boolean;
  paymentConfirmations: boolean;
  requestStatuses: boolean;
  announcements: boolean;
}

export interface ComplexSettings {
  complexName: string;
  defaultAidat: number;
  bankRecipient: string;
  bankName: string;
  bankIban: string;
}

// Stage 3: Service Desk API types
export type ServiceDeskCategory =
  | 'plumbing'
  | 'electrical'
  | 'elevator'
  | 'pool'
  | 'cleaning'
  | 'garden_territory'
  | 'pest_control'
  | 'building_structural'
  | 'other';

export type ServiceDeskStatus =
  | 'NEW'
  | 'ACCEPTED'
  | 'IN_PROGRESS'
  | 'WAITING'
  | 'RESOLVED'
  | 'CLOSED'
  | 'CANCELLED';

export type ServiceDeskPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';

export type ServiceDeskLocationArea =
  | 'apartment'
  | 'block_a_common'
  | 'block_b_common'
  | 'elevator'
  | 'pool'
  | 'garden_territory'
  | 'parking'
  | 'roof_facade'
  | 'entrance_gate'
  | 'other_common';

export type ServiceDeskVisibilityScope = 'PRIVATE' | 'COMPLEX_OPERATIONAL_FEED';

export type ServiceDeskUpdateType =
  | 'comment'
  | 'work_progress'
  | 'resident_followup'
  | 'resolution_note';

export type ServiceDeskEventType =
  | 'CREATED'
  | 'STATUS_CHANGED'
  | 'PRIORITY_CHANGED'
  | 'ASSIGNED'
  | 'UNASSIGNED'
  | 'PARTICIPANT_ADDED'
  | 'PARTICIPANT_REMOVED'
  | 'PUBLIC_SUMMARY_UPDATED'
  | 'VISIBILITY_CHANGED'
  | 'RESOLVED'
  | 'CLOSED'
  | 'CANCELLED'
  | 'ATTACHMENT_UPLOADED'
  | 'ATTACHMENT_DELETED'
  | 'ATTACHMENT_UPLOAD_FAILED';

export interface ServiceDeskRequestItem {
  id: string;
  requestCode: string;
  authorPersonId: string;
  authorName: string | null;
  apartmentId: string | null;
  scopeType: 'apartment' | 'common_area';
  block: 'A' | 'B' | 'COMMON' | null;
  locationArea: ServiceDeskLocationArea;
  locationDetail: string | null;
  category: ServiceDeskCategory;
  title: string;
  description: string;
  status: ServiceDeskStatus;
  priority: ServiceDeskPriority;
  assignedPersonId: string | null;
  assignedName: string | null;
  visibilityScope: ServiceDeskVisibilityScope;
  isSensitive: boolean;
  publicSummary: string | null;
  attachmentCount: number;
  resolutionSummary: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  closedAt: string | null;
  cancelledAt: string | null;
  permissions: {
    isManager: boolean;
    isAuthor: boolean;
    isAssignedStaff: boolean;
    isParticipant: boolean;
    canReadInternalNotes: boolean;
    canManageAttachments?: boolean;
  };
}

export interface ServiceDeskAttachmentItem {
  id: string;
  requestId: string;
  uploadedByPersonId: string;
  uploadedByName: string | null;
  originalFilename: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
  fileSize: number;
  attachmentType: 'image' | 'document';
  createdAt: string;
  canDelete: boolean;
}

export interface ServiceDeskUpdateItem {
  id: string;
  requestId: string;
  authorPersonId: string;
  authorName: string;
  updateType: ServiceDeskUpdateType;
  message: string;
  createdAt: string;
}

export interface ServiceDeskEventItem {
  id: string;
  requestId: string;
  actorPersonId: string | null;
  actorName: string | null;
  eventType: ServiceDeskEventType;
  fromValue: string | null;
  toValue: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface ServiceDeskParticipantItem {
  personId: string;
  legalOriginalName: string;
  addedByPersonId: string;
  createdAt: string;
}

export interface ServiceDeskInternalNoteItem {
  id: string;
  requestId: string;
  authorPersonId: string;
  authorName: string;
  note: string;
  createdAt: string;
}

export interface ServiceDeskRequestDetail {
  request: ServiceDeskRequestItem;
  updates: ServiceDeskUpdateItem[];
  events: ServiceDeskEventItem[];
  participants: ServiceDeskParticipantItem[];
}

export interface ServiceDeskFeedItem {
  requestCode: string;
  category: ServiceDeskCategory;
  block: 'A' | 'B' | 'COMMON';
  locationArea: string;
  status: ServiceDeskStatus;
  publicSummary: string;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceDeskStaffMember {
  personId: string;
  legalOriginalName: string;
  roles: string[];
}
