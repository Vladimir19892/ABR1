import { apiRequest, type ApiResponse } from './apiClient';
import type { ApartmentRelationshipType, LanguageCode, SystemRole } from '../types/abr1';

export type AdminPersonStatus = 'invited' | 'active' | 'suspended';

export interface AdminPersonApartmentLink {
  relationshipId: string;
  apartmentId: string;
  relationshipType: ApartmentRelationshipType;
  isPrimaryContact: boolean;
  canViewFinances: boolean;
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
  validFrom: string;
  validTo: string | null;
}

export interface AdminApartmentOption {
  apartmentId: string;
  block: 'A' | 'B';
  unitNumber: number;
  floor: number | null;
  layout: string | null;
  people?: AdminApartmentPersonLink[];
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

export async function listAdminApartments(): Promise<
  ApiResponse<{ apartments: AdminApartmentOption[] }>
> {
  return apiRequest<{ apartments: AdminApartmentOption[] }>('/api/v1/admin/apartments', {
    method: 'GET',
  });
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
  }
): Promise<
  ApiResponse<{
    personId: string;
    apartmentId: string;
    relationshipType: ApartmentRelationshipType;
    canViewFinances: boolean;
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

export async function unlinkAdminPersonApartment(
  personId: string,
  relationshipId: string
): Promise<ApiResponse<{ revoked: boolean; relationshipId: string }>> {
  return apiRequest<{ revoked: boolean; relationshipId: string }>(
    `/api/v1/admin/people/${encodeURIComponent(personId)}/apartments/${encodeURIComponent(relationshipId)}`,
    {
      method: 'DELETE',
    }
  );
}

export async function setAdminFinanceAccess(
  apartmentId: string,
  personId: string,
  canViewFinances: boolean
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
      body: JSON.stringify({ canViewFinances }),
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
