import { apiRequest, type ApiResponse } from './apiClient';
import type {
  ApartmentOccupancyStatus,
  ApartmentRelationshipType,
  LanguageCode,
  SystemRole,
} from '../types/abr1';

export type AdminPersonStatus = 'invited' | 'active' | 'suspended';

export interface AdminPersonApartmentLink {
  relationshipId: string;
  apartmentId: string;
  block?: 'A' | 'B';
  unitNumber?: number;
  relationshipType: ApartmentRelationshipType;
  isPrimaryContact: boolean;
  canViewFinances: boolean;
  isActive?: boolean;
  validFrom: string;
  validTo: string | null;
}

export interface AdminPersonRecord {
  personId: string;
  email: string | null;
  phone: string | null;
  legalOriginalName: string;
  preferredLanguage: LanguageCode;
  status: AdminPersonStatus;
  roles: SystemRole[];
  apartments: AdminPersonApartmentLink[];
  apartmentHistory?: AdminPersonApartmentLink[];
  createdAt: string;
  updatedAt: string;
}

export interface AdminApartmentPersonLink {
  relationshipId: string;
  personId: string;
  legalOriginalName: string;
  email: string | null;
  phone: string | null;
  status: AdminPersonStatus;
  relationshipType: ApartmentRelationshipType;
  isPrimaryContact: boolean;
  canViewFinances: boolean;
  isActive?: boolean;
  validFrom: string;
  validTo: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminApartmentOption {
  apartmentId: string;
  block: 'A' | 'B';
  unitNumber: number;
  floor: number | null;
  layout: string | null;
  occupancyStatus?: ApartmentOccupancyStatus;
  createdAt?: string;
  updatedAt?: string;
  people?: AdminApartmentPersonLink[];
}

export interface AdminApartmentAuditEvent {
  id: string;
  actorPersonId: string | null;
  actorName: string | null;
  action: string;
  targetKind: string;
  targetId: string;
  metadata: Record<string, unknown>;
  requestId: string;
  createdAt: string;
}

export interface AdminApartmentDetailResponse {
  apartment: {
    apartmentId: string;
    block: 'A' | 'B';
    unitNumber: number;
    floor: number | null;
    layout: string | null;
    occupancyStatus: ApartmentOccupancyStatus;
    createdAt: string;
    updatedAt: string;
  };
  activeRelationships: AdminApartmentPersonLink[];
  historicalRelationships: AdminApartmentPersonLink[];
  auditHistory: AdminApartmentAuditEvent[];
  dependencies: {
    activeRelationshipsCount: number;
    financeRecordsCount: number;
    serviceDeskRequestsCount: number;
  };
}

export interface AdminApartmentHistoryResponse {
  apartmentId: string;
  relationships: AdminApartmentPersonLink[];
  auditEvents: AdminApartmentAuditEvent[];
}

export interface AdminComplexSettings {
  complexName: string;
  defaultAidat: number;
  bankRecipient: string;
  bankName: string;
  bankIban: string;
}

export interface AdminActionTokenResult {
  tokenId: string;
  personId: string;
  actionType: 'activation' | 'recovery';
  token: string;
  expiresAt: string;
}

export interface AdminAuditEntry {
  id: string;
  actorPersonId: string | null;
  action: string;
  targetKind: string;
  targetId: string;
  metadata: Record<string, unknown>;
  requestId: string;
  createdAt: string;
}

export async function listAdminPeople(params?: {
  q?: string;
  role?: SystemRole | '';
  status?: AdminPersonStatus | '';
}): Promise<ApiResponse<{ people: AdminPersonRecord[] }>> {
  const qs = new URLSearchParams();
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  if (params?.role) qs.set('role', params.role);
  if (params?.status) qs.set('status', params.status);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<{ people: AdminPersonRecord[] }>(`/api/v1/admin/people${suffix}`, {
    method: 'GET',
  });
}

export async function listAdminApartments(params?: {
  block?: 'A' | 'B' | '';
  occupancyStatus?: ApartmentOccupancyStatus | '';
  q?: string;
}): Promise<ApiResponse<{ apartments: AdminApartmentOption[] }>> {
  const qs = new URLSearchParams();
  if (params?.block) qs.set('block', params.block);
  if (params?.occupancyStatus) qs.set('occupancyStatus', params.occupancyStatus);
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<{ apartments: AdminApartmentOption[] }>(`/api/v1/admin/apartments${suffix}`, {
    method: 'GET',
  });
}

export async function createAdminApartment(payload: {
  block: 'A' | 'B';
  unitNumber: number;
  floor?: number | null;
  layout?: string | null;
  occupancyStatus?: ApartmentOccupancyStatus;
}): Promise<ApiResponse<{ apartment: AdminApartmentOption }>> {
  return apiRequest<{ apartment: AdminApartmentOption }>('/api/v1/admin/apartments', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function getAdminApartmentDetail(
  apartmentId: string
): Promise<ApiResponse<AdminApartmentDetailResponse>> {
  return apiRequest<AdminApartmentDetailResponse>(
    `/api/v1/admin/apartments/${encodeURIComponent(apartmentId)}`,
    { method: 'GET' }
  );
}

export async function updateAdminApartment(
  apartmentId: string,
  payload: {
    floor?: number | null;
    layout?: string | null;
    occupancyStatus?: ApartmentOccupancyStatus;
  }
): Promise<ApiResponse<{ apartment: AdminApartmentDetailResponse['apartment'] }>> {
  return apiRequest<{ apartment: AdminApartmentDetailResponse['apartment'] }>(
    `/api/v1/admin/apartments/${encodeURIComponent(apartmentId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

export async function updateAdminApartmentOccupancy(
  apartmentId: string,
  occupancyStatus: ApartmentOccupancyStatus
): Promise<ApiResponse<{ apartment: AdminApartmentDetailResponse['apartment'] }>> {
  return apiRequest<{ apartment: AdminApartmentDetailResponse['apartment'] }>(
    `/api/v1/admin/apartments/${encodeURIComponent(apartmentId)}/occupancy`,
    {
      method: 'PATCH',
      body: JSON.stringify({ occupancyStatus }),
    }
  );
}

export async function updateAdminApartmentUnit(
  apartmentId: string,
  payload: {
    block: 'A' | 'B';
    unitNumber: number;
    reason?: string;
  }
): Promise<ApiResponse<{ apartment: AdminApartmentDetailResponse['apartment'] }>> {
  return apiRequest<{ apartment: AdminApartmentDetailResponse['apartment'] }>(
    `/api/v1/admin/apartments/${encodeURIComponent(apartmentId)}/unit`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

export async function getAdminApartmentHistory(
  apartmentId: string
): Promise<ApiResponse<AdminApartmentHistoryResponse>> {
  return apiRequest<AdminApartmentHistoryResponse>(
    `/api/v1/admin/apartments/${encodeURIComponent(apartmentId)}/history`,
    { method: 'GET' }
  );
}

export async function createAdminPerson(payload: {
  legalOriginalName: string;
  email: string;
  phone?: string;
  preferredLanguage: LanguageCode;
  roles: SystemRole[];
  apartments?: Array<{
    apartmentId: string;
    relationshipType: ApartmentRelationshipType;
    isPrimaryContact?: boolean;
    canViewFinances?: boolean;
  }>;
}): Promise<
  ApiResponse<{
    personId: string;
    email: string;
    legalOriginalName: string;
    status: 'invited';
    roles: SystemRole[];
  }>
> {
  return apiRequest('/api/v1/admin/people', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function setAdminPersonRoles(
  personId: string,
  roles: SystemRole[]
): Promise<ApiResponse<{ personId: string; roles: SystemRole[] }>> {
  return apiRequest<{ personId: string; roles: SystemRole[] }>(
    `/api/v1/admin/people/${encodeURIComponent(personId)}/roles`,
    {
      method: 'PUT',
      body: JSON.stringify({ roles }),
    }
  );
}

export async function setAdminPersonStatus(
  personId: string,
  status: 'active' | 'suspended'
): Promise<
  ApiResponse<{
    personId: string;
    status: 'active' | 'suspended';
    revokedSessionsCount: number;
  }>
> {
  return apiRequest<{
    personId: string;
    status: 'active' | 'suspended';
    revokedSessionsCount: number;
  }>(`/api/v1/admin/people/${encodeURIComponent(personId)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export async function linkAdminPersonApartment(
  personId: string,
  payload: {
    apartmentId: string;
    relationshipType: ApartmentRelationshipType;
    isPrimaryContact?: boolean;
    canViewFinances?: boolean;
    validFrom?: string;
    validTo?: string | null;
  }
): Promise<
  ApiResponse<{
    relationshipId: string;
    personId: string;
    apartmentId: string;
    block?: 'A' | 'B';
    unitNumber?: number;
    relationshipType: ApartmentRelationshipType;
    isPrimaryContact: boolean;
    canViewFinances: boolean;
    validFrom: string;
    validTo: string | null;
  }>
> {
  return apiRequest(
    `/api/v1/admin/people/${encodeURIComponent(personId)}/apartments`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export async function updateAdminPersonApartment(
  personId: string,
  relationshipId: string,
  payload: {
    relationshipType?: ApartmentRelationshipType;
    isPrimaryContact?: boolean;
    canViewFinances?: boolean;
    validFrom?: string;
    validTo?: string | null;
  }
): Promise<
  ApiResponse<{
    relationshipId: string;
    previousRelationshipId?: string;
    personId: string;
    apartmentId: string;
    block?: 'A' | 'B';
    unitNumber?: number;
    relationshipType: ApartmentRelationshipType;
    isPrimaryContact: boolean;
    canViewFinances: boolean;
    validFrom: string;
    validTo: string | null;
  }>
> {
  return apiRequest(
    `/api/v1/admin/people/${encodeURIComponent(personId)}/apartments/${encodeURIComponent(relationshipId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

export async function unlinkAdminPersonApartment(
  personId: string,
  relationshipId: string,
  validTo?: string
): Promise<ApiResponse<{ revoked: boolean; relationshipId: string; apartmentId?: string; validTo?: string }>> {
  const qs = validTo ? `?validTo=${encodeURIComponent(validTo)}` : '';
  return apiRequest<{ revoked: boolean; relationshipId: string; apartmentId?: string; validTo?: string }>(
    `/api/v1/admin/people/${encodeURIComponent(personId)}/apartments/${encodeURIComponent(relationshipId)}${qs}`,
    {
      method: 'DELETE',
    }
  );
}

export async function setAdminFinanceAccess(
  apartmentId: string,
  personId: string,
  canViewFinances: boolean,
  relationshipId?: string
): Promise<
  ApiResponse<{
    apartmentId: string;
    personId: string;
    canViewFinances: boolean;
  }>
> {
  return apiRequest(
    `/api/v1/admin/apartments/${encodeURIComponent(apartmentId)}/people/${encodeURIComponent(personId)}/finance-access`,
    {
      method: 'PATCH',
      body: JSON.stringify(
        relationshipId ? { canViewFinances, relationshipId } : { canViewFinances }
      ),
    }
  );
}

export async function issueAdminActionToken(
  personId: string,
  actionType: 'activation' | 'recovery',
  ttlHours?: number
): Promise<ApiResponse<AdminActionTokenResult>> {
  return apiRequest<AdminActionTokenResult>(
    `/api/v1/admin/people/${encodeURIComponent(personId)}/tokens`,
    {
      method: 'POST',
      body: JSON.stringify(
        ttlHours !== undefined ? { actionType, ttlHours } : { actionType }
      ),
    }
  );
}

export async function revokeAdminActionToken(
  tokenId: string
): Promise<ApiResponse<{ revoked: boolean; tokenId: string }>> {
  return apiRequest<{ revoked: boolean; tokenId: string }>(
    `/api/v1/admin/tokens/${encodeURIComponent(tokenId)}`,
    {
      method: 'DELETE',
    }
  );
}

export async function revokeAdminPersonSessions(
  personId: string
): Promise<ApiResponse<{ personId: string; revokedCount: number }>> {
  return apiRequest<{ personId: string; revokedCount: number }>(
    `/api/v1/admin/people/${encodeURIComponent(personId)}/sessions/revoke`,
    {
      method: 'POST',
      body: JSON.stringify({}),
    }
  );
}

export async function listAdminAuditLog(
  limit = 200
): Promise<ApiResponse<{ entries: AdminAuditEntry[] }>> {
  const safeLimit = Math.min(200, Math.max(1, Math.floor(limit)));
  return apiRequest<{ entries: AdminAuditEntry[] }>(
    `/api/v1/admin/audit-log?limit=${safeLimit}`,
    {
      method: 'GET',
    }
  );
}

export async function getAdminSettings(): Promise<
  ApiResponse<{ settings: AdminComplexSettings; updatedAt: string | null }>
> {
  return apiRequest<{ settings: AdminComplexSettings; updatedAt: string | null }>(
    '/api/v1/admin/settings',
    {
      method: 'GET',
    }
  );
}

export async function updateAdminSettings(
  payload: Partial<AdminComplexSettings>
): Promise<ApiResponse<{ settings: AdminComplexSettings; updatedAt: string }>> {
  return apiRequest<{ settings: AdminComplexSettings; updatedAt: string }>(
    '/api/v1/admin/settings',
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

export async function transferAdminApartmentLink(payload: {
  sourceRelationshipId: string;
  targetApartmentId: string;
  relationshipType?: ApartmentRelationshipType;
  isPrimaryContact?: boolean;
  canViewFinances?: boolean;
  transferDate?: string;
  reason?: string;
  sourceOccupancyStatus?: ApartmentOccupancyStatus;
  targetOccupancyStatus?: ApartmentOccupancyStatus;
}): Promise<
  ApiResponse<{
    transferred: boolean;
    personId: string;
    sourceRelationshipId: string;
    sourceApartmentId: string;
    newRelationshipId: string;
    targetApartmentId: string;
    block: 'A' | 'B';
    unitNumber: number;
    relationshipType: ApartmentRelationshipType;
    isPrimaryContact: boolean;
    canViewFinances: boolean;
    transferDate: string;
  }>
> {
  return apiRequest('/api/v1/admin/apartments/transfer', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateAdminPerson(
  personId: string,
  payload: {
    legalOriginalName?: string;
    phone?: string | null;
    preferredLanguage?: LanguageCode;
    email?: string;
  }
): Promise<
  ApiResponse<{
    personId: string;
    legalOriginalName: string;
    phone: string | null;
    preferredLanguage: LanguageCode;
    email: string | null;
    updatedAt: string;
  }>
> {
  return apiRequest(`/api/v1/admin/people/${encodeURIComponent(personId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}
