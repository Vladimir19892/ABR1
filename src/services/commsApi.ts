import {
  apiRequest,
  getNativeApkAuthHeaders,
  resolveApiUrl,
  type ApiResponse,
} from './apiClient';
import type {
  LiveAnnouncementAudience,
  LiveAnnouncementItem,
  LiveAnnouncementStatus,
  LiveDocumentCategory,
  LiveDocumentItem,
  LiveDocumentVisibility,
} from '../types/abr1';

export async function listAnnouncementsApi(): Promise<
  ApiResponse<{ announcements: LiveAnnouncementItem[] }>
> {
  return apiRequest<{ announcements: LiveAnnouncementItem[] }>('/api/v1/announcements', {
    method: 'GET',
  });
}

export async function createAnnouncementApi(payload: {
  title: string;
  category: string;
  audience: LiveAnnouncementAudience;
  body: string;
  important: boolean;
  status: LiveAnnouncementStatus;
  responsibleName?: string;
  workWindow?: string;
  attachmentName?: string;
}): Promise<ApiResponse<{ announcement: LiveAnnouncementItem }>> {
  return apiRequest<{ announcement: LiveAnnouncementItem }>('/api/v1/announcements', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateAnnouncementApi(
  announcementId: string,
  payload: {
    title?: string;
    category?: string;
    audience?: LiveAnnouncementAudience;
    body?: string;
    important?: boolean;
    status?: LiveAnnouncementStatus;
    responsibleName?: string | null;
    workWindow?: string | null;
  }
): Promise<ApiResponse<{ announcement: LiveAnnouncementItem }>> {
  return apiRequest<{ announcement: LiveAnnouncementItem }>(
    `/api/v1/announcements/${encodeURIComponent(announcementId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

export async function markAnnouncementReadApi(announcementId: string): Promise<
  ApiResponse<{
    announcementId: string;
    readByMe: boolean;
    readAt: string;
  }>
> {
  return apiRequest<{
    announcementId: string;
    readByMe: boolean;
    readAt: string;
  }>(`/api/v1/announcements/${encodeURIComponent(announcementId)}/read`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function listDocumentsApi(): Promise<
  ApiResponse<{ documents: LiveDocumentItem[] }>
> {
  return apiRequest<{ documents: LiveDocumentItem[] }>('/api/v1/documents', {
    method: 'GET',
  });
}

export async function uploadDocumentApi(payload: {
  title: string;
  category: LiveDocumentCategory;
  visibility: LiveDocumentVisibility;
  summary?: string;
  bodyText?: string;
  file?: File | null;
}): Promise<ApiResponse<{ document: LiveDocumentItem }>> {
  if (payload.file) {
    const formData = new FormData();
    formData.set('title', payload.title);
    formData.set('category', payload.category);
    formData.set('visibility', payload.visibility);
    if (payload.summary) formData.set('summary', payload.summary);
    if (payload.bodyText) formData.set('bodyText', payload.bodyText);
    formData.set('file', payload.file);

    return apiRequest<{ document: LiveDocumentItem }>('/api/v1/documents', {
      method: 'POST',
      body: formData,
    });
  }

  return apiRequest<{ document: LiveDocumentItem }>('/api/v1/documents', {
    method: 'POST',
    body: JSON.stringify({
      title: payload.title,
      category: payload.category,
      visibility: payload.visibility,
      summary: payload.summary,
      bodyText: payload.bodyText,
    }),
  });
}

export async function publishDocumentApi(
  documentId: string,
  visibility: LiveDocumentVisibility = 'all'
): Promise<
  ApiResponse<{
    documentId: string;
    visibility: LiveDocumentVisibility;
    publishedAt: string | null;
    updatedAt: string;
  }>
> {
  return apiRequest<{
    documentId: string;
    visibility: LiveDocumentVisibility;
    publishedAt: string | null;
    updatedAt: string;
  }>(`/api/v1/documents/${encodeURIComponent(documentId)}/publish`, {
    method: 'PATCH',
    body: JSON.stringify({ visibility }),
  });
}

export async function deleteDocumentApi(
  documentId: string
): Promise<ApiResponse<{ deleted: boolean; documentId: string }>> {
  return apiRequest<{ deleted: boolean; documentId: string }>(
    `/api/v1/documents/${encodeURIComponent(documentId)}`,
    {
      method: 'DELETE',
    }
  );
}

export async function downloadDocumentFileBlob(
  documentId: string,
  download = true
): Promise<
  | { ok: true; blob: Blob; contentType: string; filename: string | null }
  | { ok: false; status: number; code: string; message: string }
> {
  try {
    const url = resolveApiUrl(
      `/api/v1/documents/${encodeURIComponent(documentId)}/file?download=${download ? '1' : '0'}`
    );
    const response = await fetch(url, {
      method: 'GET',
      headers: getNativeApkAuthHeaders(),
      credentials: 'include',
    });

    if (!response.ok) {
      let code = 'DOWNLOAD_FAILED';
      let message = 'Unable to download document.';
      try {
        const json = (await response.json()) as {
          error?: { code?: string; message?: string };
        };
        code = json.error?.code ?? code;
        message = json.error?.message ?? message;
      } catch {
        // ignore JSON parse fallback
      }
      return { ok: false, status: response.status, code, message };
    }

    const blob = await response.blob();
    const contentType = response.headers.get('content-type') || 'application/octet-stream';
    const disposition = response.headers.get('content-disposition') || '';
    const utfMatch = disposition.match(/filename\*=UTF-8''([^;]+)/i);
    const asciiMatch = disposition.match(/filename="([^"]+)"/i);
    const filename = utfMatch?.[1]
      ? decodeURIComponent(utfMatch[1])
      : asciiMatch?.[1] || null;

    return { ok: true, blob, contentType, filename };
  } catch {
    return {
      ok: false,
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'Unable to reach server.',
    };
  }
}
