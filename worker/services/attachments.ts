import { ApiHttpError } from '../http/response';
import type { Env } from '../types';
import type { RequestAccessResolution } from './serviceDesk';

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_MULTIPART_BODY_BYTES = 11 * 1024 * 1024; // 10 MB + multipart boundary overhead
export const MAX_ATTACHMENTS_PER_REQUEST = 5;

export const ALLOWED_ATTACHMENT_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export type AllowedAttachmentMime = (typeof ALLOWED_ATTACHMENT_MIMES)[number];
export type AttachmentKind = 'image' | 'document';

export interface AttachmentRow {
  id: string;
  request_id: string;
  uploaded_by_person_id: string;
  uploaded_by_name?: string | null;
  original_filename: string;
  object_key: string;
  mime_type: AllowedAttachmentMime;
  file_size: number;
  attachment_type: AttachmentKind;
  created_at: string;
  deleted_at: string | null;
  deleted_by_person_id: string | null;
}

const MIME_BY_EXTENSION: Record<string, AllowedAttachmentMime> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
};

const DEFAULT_EXT_BY_MIME: Record<AllowedAttachmentMime, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

const BLOCKED_EXTENSIONS = new Set([
  'html',
  'htm',
  'xhtml',
  'svg',
  'svgz',
  'xml',
  'js',
  'mjs',
  'cjs',
  'ts',
  'tsx',
  'jsx',
  'exe',
  'dll',
  'msi',
  'bat',
  'cmd',
  'sh',
  'bash',
  'ps1',
  'php',
  'py',
  'rb',
  'pl',
  'jar',
  'apk',
  'dmg',
  'iso',
  'wasm',
]);

export function canUploadAttachment(access: RequestAccessResolution): boolean {
  return access.isManager || access.isAuthor || access.isAssignedStaff;
}

export function canDeleteAttachment(access: RequestAccessResolution): boolean {
  return access.isManager || access.isAuthor || access.isAssignedStaff;
}

export function sanitizeFilename(rawName: string): {
  safeName: string;
  extension: string;
} {
  // Take only the terminal path segment to prevent traversal.
  const baseSegment = rawName.split(/[/\\]/).pop() ?? '';
  // Strip ASCII control characters, bidi controls, quotes, angle brackets, and semicolons.
  const cleaned = baseSegment
    .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069"';<>|*?`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '');

  const dotIdx = cleaned.lastIndexOf('.');
  const rawExt = dotIdx > 0 ? cleaned.slice(dotIdx + 1).toLowerCase() : '';
  const stemRaw = dotIdx > 0 ? cleaned.slice(0, dotIdx) : cleaned;
  const stem = stemRaw.trim().slice(0, 96) || 'attachment';
  const safeName = rawExt ? `${stem}.${rawExt}` : stem;

  return {
    safeName: safeName.slice(0, 120),
    extension: rawExt,
  };
}

export function detectMagicMime(bytes: Uint8Array): AllowedAttachmentMime | null {
  if (bytes.length < 4) {
    return null;
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  // PDF: %PDF-
  if (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return 'application/pdf';
  }

  return null;
}

export function validateUploadedFile(input: {
  filename: string;
  declaredMime: string;
  bytes: Uint8Array;
}): {
  safeFilename: string;
  mimeType: AllowedAttachmentMime;
  attachmentType: AttachmentKind;
  fileSize: number;
} {
  const fileSize = input.bytes.byteLength;
  if (fileSize === 0) {
    throw new ApiHttpError(400, 'EMPTY_FILE', 'Uploaded file cannot be empty.');
  }
  if (fileSize > MAX_ATTACHMENT_BYTES) {
    throw new ApiHttpError(
      413,
      'FILE_TOO_LARGE',
      'Uploaded file exceeds the 10 MB maximum size limit.',
      { maxBytes: MAX_ATTACHMENT_BYTES, actualBytes: fileSize }
    );
  }

  const { safeName, extension } = sanitizeFilename(input.filename);
  if (BLOCKED_EXTENSIONS.has(extension)) {
    throw new ApiHttpError(
      415,
      'UNSUPPORTED_FILE_TYPE',
      'This file extension is not permitted for security reasons.'
    );
  }

  const normalizedMime = input.declaredMime.split(';')[0].trim().toLowerCase();
  if (
    normalizedMime &&
    normalizedMime !== 'application/octet-stream' &&
    !ALLOWED_ATTACHMENT_MIMES.includes(normalizedMime as AllowedAttachmentMime)
  ) {
    throw new ApiHttpError(
      415,
      'UNSUPPORTED_FILE_TYPE',
      'Only JPEG, PNG, WebP images and PDF documents are supported.'
    );
  }

  const expectedMimeFromExt = extension ? MIME_BY_EXTENSION[extension] : undefined;
  if (extension && !expectedMimeFromExt) {
    throw new ApiHttpError(
      415,
      'UNSUPPORTED_FILE_TYPE',
      'Only .jpg, .jpeg, .png, .webp, and .pdf files are supported.'
    );
  }
  if (!expectedMimeFromExt && !ALLOWED_ATTACHMENT_MIMES.includes(normalizedMime as AllowedAttachmentMime)) {
    throw new ApiHttpError(
      415,
      'UNSUPPORTED_FILE_TYPE',
      'File must have a valid extension and supported content type.'
    );
  }

  if (
    expectedMimeFromExt &&
    normalizedMime &&
    normalizedMime !== 'application/octet-stream' &&
    expectedMimeFromExt !== normalizedMime
  ) {
    throw new ApiHttpError(
      400,
      'FILE_TYPE_MISMATCH',
      'File extension does not match declared file content type.'
    );
  }

  const magicMime = detectMagicMime(input.bytes);
  const candidateMime =
    expectedMimeFromExt ?? (normalizedMime as AllowedAttachmentMime);

  if (!magicMime || magicMime !== candidateMime) {
    throw new ApiHttpError(
      400,
      'FILE_TYPE_MISMATCH',
      'File signature does not match an allowed image or PDF format.'
    );
  }

  const finalFilename = extension
    ? safeName
    : `${safeName}.${DEFAULT_EXT_BY_MIME[magicMime]}`;

  return {
    safeFilename: finalFilename,
    mimeType: magicMime,
    attachmentType: magicMime === 'application/pdf' ? 'document' : 'image',
    fileSize,
  };
}

export function buildR2ObjectKey(requestId: string): string {
  return `requests/${requestId}/${crypto.randomUUID()}`;
}

export function buildContentDisposition(
  mimeType: AllowedAttachmentMime,
  safeFilename: string,
  forceDownload = false
): string {
  const mode = forceDownload || mimeType === 'application/pdf' ? 'attachment' : 'inline';
  const asciiFallback =
    safeFilename
      .replace(/[^\x20-\x7e]/g, '_')
      .replace(/["\\/;]/g, '_')
      .trim() || `file.${DEFAULT_EXT_BY_MIME[mimeType]}`;
  const encoded = encodeURIComponent(safeFilename);
  return `${mode}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

export function serializeAttachment(
  row: AttachmentRow,
  access: RequestAccessResolution
) {
  return {
    id: row.id,
    requestId: row.request_id,
    uploadedByPersonId: row.uploaded_by_person_id,
    uploadedByName: row.uploaded_by_name ?? null,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    fileSize: row.file_size,
    attachmentType: row.attachment_type,
    createdAt: row.created_at,
    canDelete: canDeleteAttachment(access),
  };
}

export async function loadActiveAttachment(
  env: Env,
  requestId: string,
  attachmentId: string
): Promise<AttachmentRow | null> {
  const row = await env.DB.prepare(
    `SELECT
       a.*,
       p.legal_original_name AS uploaded_by_name
     FROM request_attachments a
     INNER JOIN people p ON p.id = a.uploaded_by_person_id
     WHERE a.id = ?
       AND a.request_id = ?
       AND a.deleted_at IS NULL
     LIMIT 1`
  )
    .bind(attachmentId, requestId)
    .first<AttachmentRow>();
  return row ?? null;
}

export async function listActiveAttachments(
  env: Env,
  requestId: string
): Promise<AttachmentRow[]> {
  const res = await env.DB.prepare(
    `SELECT
       a.*,
       p.legal_original_name AS uploaded_by_name
     FROM request_attachments a
     INNER JOIN people p ON p.id = a.uploaded_by_person_id
     WHERE a.request_id = ?
       AND a.deleted_at IS NULL
     ORDER BY a.created_at ASC`
  )
    .bind(requestId)
    .all<AttachmentRow>();

  return res.results ?? [];
}
