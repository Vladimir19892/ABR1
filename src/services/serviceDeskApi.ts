import {
  apiRequest,
  getMemoryCsrfToken,
  getNativeApkAuthHeaders,
  resolveApiUrl,
  type ApiResponse,
} from './apiClient';
import type {
  ServiceDeskAttachmentItem,
  ServiceDeskCategory,
  ServiceDeskEventItem,
  ServiceDeskFeedItem,
  ServiceDeskInternalNoteItem,
  ServiceDeskLocationArea,
  ServiceDeskParticipantItem,
  ServiceDeskPriority,
  ServiceDeskRequestDetail,
  ServiceDeskRequestItem,
  ServiceDeskStaffMember,
  ServiceDeskStatus,
  ServiceDeskUpdateItem,
  ServiceDeskUpdateType,
  ServiceDeskVisibilityScope,
} from '../types/abr1';

export interface AdminPersonSummary {
  personId: string;
  email: string | null;
  legalOriginalName: string;
  preferredLanguage: string;
  status: string;
  roles: string[];
  apartments: Array<{
    apartmentId: string;
    relationshipType: string;
  }>;
}

export async function listServiceDeskRequests(params?: {
  status?: ServiceDeskStatus | '';
  category?: ServiceDeskCategory | '';
  block?: 'A' | 'B' | 'COMMON' | '';
  priority?: ServiceDeskPriority | '';
  assignedPersonId?: string;
  q?: string;
}): Promise<ApiResponse<{ requests: ServiceDeskRequestItem[] }>> {
  const qs = new URLSearchParams();
  if (params?.status) qs.set('status', params.status);
  if (params?.category) qs.set('category', params.category);
  if (params?.block) qs.set('block', params.block);
  if (params?.priority) qs.set('priority', params.priority);
  if (params?.assignedPersonId) qs.set('assignedPersonId', params.assignedPersonId);
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<{ requests: ServiceDeskRequestItem[] }>(`/api/v1/requests${suffix}`, {
    method: 'GET',
  });
}

export async function createServiceDeskRequest(payload: {
  scopeType: 'apartment' | 'common_area';
  apartmentId?: string | null;
  block?: 'A' | 'B' | 'COMMON';
  locationArea?: ServiceDeskLocationArea;
  locationDetail?: string;
  category: ServiceDeskCategory;
  title: string;
  description: string;
  priority?: 'NORMAL' | 'URGENT' | 'LOW' | 'HIGH';
}): Promise<ApiResponse<{ request: ServiceDeskRequestItem }>> {
  return apiRequest<{ request: ServiceDeskRequestItem }>('/api/v1/requests', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function getServiceDeskRequestDetail(
  id: string
): Promise<ApiResponse<ServiceDeskRequestDetail>> {
  return apiRequest<ServiceDeskRequestDetail>(
    `/api/v1/requests/${encodeURIComponent(id)}`,
    { method: 'GET' }
  );
}

export async function patchServiceDeskRequest(
  id: string,
  payload: {
    status?: ServiceDeskStatus;
    priority?: ServiceDeskPriority;
    visibilityScope?: ServiceDeskVisibilityScope;
    publicSummary?: string | null;
    resolutionSummary?: string | null;
  }
): Promise<ApiResponse<{ request: ServiceDeskRequestItem }>> {
  return apiRequest<{ request: ServiceDeskRequestItem }>(
    `/api/v1/requests/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

export async function postServiceDeskUpdate(
  id: string,
  payload: {
    message: string;
    updateType?: ServiceDeskUpdateType;
  }
): Promise<ApiResponse<{ update: ServiceDeskUpdateItem }>> {
  return apiRequest<{ update: ServiceDeskUpdateItem }>(
    `/api/v1/requests/${encodeURIComponent(id)}/updates`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export async function assignServiceDeskStaff(
  id: string,
  assignedPersonId: string | null
): Promise<ApiResponse<{ request: ServiceDeskRequestItem }>> {
  return apiRequest<{ request: ServiceDeskRequestItem }>(
    `/api/v1/requests/${encodeURIComponent(id)}/assign`,
    {
      method: 'POST',
      body: JSON.stringify({ assignedPersonId }),
    }
  );
}

export async function addServiceDeskParticipant(
  id: string,
  personId: string
): Promise<ApiResponse<{ participant: ServiceDeskParticipantItem }>> {
  return apiRequest<{ participant: ServiceDeskParticipantItem }>(
    `/api/v1/requests/${encodeURIComponent(id)}/participants`,
    {
      method: 'POST',
      body: JSON.stringify({ personId }),
    }
  );
}

export async function removeServiceDeskParticipant(
  id: string,
  personId: string
): Promise<ApiResponse<{ removed: boolean; personId: string }>> {
  return apiRequest<{ removed: boolean; personId: string }>(
    `/api/v1/requests/${encodeURIComponent(id)}/participants/${encodeURIComponent(personId)}`,
    {
      method: 'DELETE',
    }
  );
}

export async function listServiceDeskInternalNotes(
  id: string
): Promise<ApiResponse<{ notes: ServiceDeskInternalNoteItem[] }>> {
  return apiRequest<{ notes: ServiceDeskInternalNoteItem[] }>(
    `/api/v1/requests/${encodeURIComponent(id)}/internal-notes`,
    { method: 'GET' }
  );
}

export async function createServiceDeskInternalNote(
  id: string,
  note: string
): Promise<ApiResponse<{ note: ServiceDeskInternalNoteItem }>> {
  return apiRequest<{ note: ServiceDeskInternalNoteItem }>(
    `/api/v1/requests/${encodeURIComponent(id)}/internal-notes`,
    {
      method: 'POST',
      body: JSON.stringify({ note }),
    }
  );
}

export async function getOperationalFeed(params?: {
  category?: ServiceDeskCategory | '';
  block?: 'A' | 'B' | 'COMMON' | '';
}): Promise<ApiResponse<{ items: ServiceDeskFeedItem[] }>> {
  const qs = new URLSearchParams();
  if (params?.category) qs.set('category', params.category);
  if (params?.block) qs.set('block', params.block);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<{ items: ServiceDeskFeedItem[] }>(`/api/v1/service-desk/feed${suffix}`, {
    method: 'GET',
  });
}

export async function listServiceDeskStaff(): Promise<
  ApiResponse<{ staff: ServiceDeskStaffMember[] }>
> {
  return apiRequest<{ staff: ServiceDeskStaffMember[] }>('/api/v1/service-desk/staff', {
    method: 'GET',
  });
}

export async function listPeopleForManager(): Promise<
  ApiResponse<{ people: AdminPersonSummary[] }>
> {
  return apiRequest<{ people: AdminPersonSummary[] }>('/api/v1/admin/people', {
    method: 'GET',
  });
}

export async function listRequestAttachments(requestId: string): Promise<
  ApiResponse<{
    attachments: ServiceDeskAttachmentItem[];
    attachmentCount: number;
    maxAttachments: number;
    maxFileBytes: number;
  }>
> {
  return apiRequest(
    `/api/v1/requests/${encodeURIComponent(requestId)}/attachments`,
    { method: 'GET' }
  );
}

export function uploadRequestAttachment(
  requestId: string,
  file: File,
  onProgress?: (percent: number) => void
): Promise<ApiResponse<{ attachment: ServiceDeskAttachmentItem; attachmentCount: number }>> {
  return new Promise((resolve) => {
    const formData = new FormData();
    formData.append('file', file, file.name);

    const xhr = new XMLHttpRequest();
    xhr.open(
      'POST',
      resolveApiUrl(`/api/v1/requests/${encodeURIComponent(requestId)}/attachments`),
      true
    );
    xhr.withCredentials = true;
    xhr.setRequestHeader('Accept', 'application/json');

    const apkHeaders = getNativeApkAuthHeaders();
    for (const [k, v] of Object.entries(apkHeaders)) {
      xhr.setRequestHeader(k, v);
    }

    const csrfToken = getMemoryCsrfToken();
    if (csrfToken) {
      xhr.setRequestHeader('X-CSRF-Token', csrfToken);
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0 && onProgress) {
        onProgress(Math.min(100, Math.round((evt.loaded / evt.total) * 100)));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}') as {
          ok?: boolean;
          data?: { attachment: ServiceDeskAttachmentItem; attachmentCount: number };
          error?: { code: string; message: string; details?: Record<string, unknown> };
        };
        if (xhr.status >= 200 && xhr.status < 300 && parsed.ok && parsed.data) {
          resolve({ ok: true, status: xhr.status, data: parsed.data });
          return;
        }
        resolve({
          ok: false,
          status: xhr.status,
          code: parsed.error?.code ?? 'UPLOAD_FAILED',
          message: parsed.error?.message ?? 'Upload failed.',
          details: parsed.error?.details,
        });
      } catch {
        resolve({
          ok: false,
          status: xhr.status,
          code: 'NON_JSON_RESPONSE',
          message: 'API returned a non-JSON response.',
        });
      }
    };

    xhr.onerror = () => {
      resolve({
        ok: false,
        status: 0,
        code: 'NETWORK_ERROR',
        message: 'Unable to reach server.',
      });
    };

    xhr.send(formData);
  });
}

export async function fetchAttachmentBlob(
  requestId: string,
  attachmentId: string,
  download = false
): Promise<
  | { ok: true; blob: Blob; mimeType: string }
  | { ok: false; status: number; code: string; message: string }
> {
  const qs = download ? '?download=1' : '';
  try {
    const res = await fetch(
      resolveApiUrl(
        `/api/v1/requests/${encodeURIComponent(requestId)}/attachments/${encodeURIComponent(attachmentId)}/file${qs}`
      ),
      {
        method: 'GET',
        credentials: 'include',
        headers: getNativeApkAuthHeaders(),
      }
    );
    if (!res.ok) {
      try {
        const payload = (await res.json()) as {
          error?: { code?: string; message?: string };
        };
        return {
          ok: false,
          status: res.status,
          code: payload.error?.code ?? 'ATTACHMENT_LOAD_FAILED',
          message: payload.error?.message ?? 'Failed to load attachment.',
        };
      } catch {
        return {
          ok: false,
          status: res.status,
          code: 'ATTACHMENT_LOAD_FAILED',
          message: 'Failed to load attachment.',
        };
      }
    }

    const blob = await res.blob();
    const mimeType = res.headers.get('content-type') || blob.type || 'application/octet-stream';
    return { ok: true, blob, mimeType };
  } catch {
    return {
      ok: false,
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'Unable to reach server.',
    };
  }
}

export async function deleteRequestAttachment(
  requestId: string,
  attachmentId: string
): Promise<ApiResponse<{ deleted: boolean; attachmentId: string; attachmentCount: number }>> {
  return apiRequest(
    `/api/v1/requests/${encodeURIComponent(requestId)}/attachments/${encodeURIComponent(attachmentId)}`,
    { method: 'DELETE' }
  );
}

export type { ServiceDeskEventItem };
