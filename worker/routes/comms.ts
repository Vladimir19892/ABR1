import { parseJsonBody } from '../http/request';
import { ApiHttpError, jsonSuccess } from '../http/response';
import { requireAnyRole, requireAuth, type AuthenticatedActor } from '../security/rbac';
import { isSameOriginAllowed } from '../security/session';
import { detectMagicMime, sanitizeFilename } from '../services/attachments';
import { prepareAuditLogStatement, writeAuditLog } from '../services/audit';
import type { Env, RequestContext } from '../types';

const VALID_AUDIENCES = new Set(['all', 'A', 'B'] as const);
const VALID_ANNOUNCEMENT_STATUSES = new Set(['published', 'draft', 'scheduled'] as const);
const VALID_DOC_CATEGORIES = new Set(['rules', 'protocols', 'tariffs', 'contracts', 'forms'] as const);
const VALID_DOC_VISIBILITY = new Set(['all', 'owners', 'A', 'B', 'management'] as const);

const MAX_DOC_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_D1_FALLBACK_BYTES = 700 * 1024; // 700 KB safe D1 row ceiling when R2 unavailable

const BLOCKED_DOC_EXTENSIONS = new Set([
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

const DOC_MIME_BY_EXT: Record<string, { mime: string; format: string }> = {
  pdf: { mime: 'application/pdf', format: 'PDF' },
  jpg: { mime: 'image/jpeg', format: 'IMAGE' },
  jpeg: { mime: 'image/jpeg', format: 'IMAGE' },
  png: { mime: 'image/png', format: 'IMAGE' },
  webp: { mime: 'image/webp', format: 'IMAGE' },
  txt: { mime: 'text/plain; charset=utf-8', format: 'TXT' },
  md: { mime: 'text/markdown; charset=utf-8', format: 'MD' },
  csv: { mime: 'text/csv; charset=utf-8', format: 'CSV' },
  doc: { mime: 'application/msword', format: 'DOC' },
  docx: {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    format: 'DOCX',
  },
  xls: { mime: 'application/vnd.ms-excel', format: 'XLS' },
  xlsx: {
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    format: 'XLSX',
  },
};

function assertMethod(request: Request, allowed: string[]): void {
  if (!allowed.includes(request.method)) {
    throw new ApiHttpError(
      405,
      'METHOD_NOT_ALLOWED',
      `Method ${request.method} is not allowed on ${new URL(request.url).pathname}.`,
      undefined,
      { allow: allowed.join(', ') }
    );
  }
}

function isStaffMember(actor: AuthenticatedActor): boolean {
  return (
    actor.roles.includes('MANAGER') ||
    actor.roles.includes('ACCOUNTANT') ||
    actor.roles.includes('MAINTENANCE_STAFF')
  );
}

function isOwnerMember(actor: AuthenticatedActor): boolean {
  return (
    actor.roles.includes('PROPERTY_OWNER') ||
    actor.apartments.some(
      (a) => a.relationshipType === 'owner' || a.relationshipType === 'co_owner'
    )
  );
}

function getActorBlocks(actor: AuthenticatedActor): Set<'A' | 'B'> {
  return new Set(actor.apartments.map((a) => a.block));
}

function canViewAnnouncement(
  actor: AuthenticatedActor,
  ann: { status: string; audience: string }
): boolean {
  if (actor.roles.includes('MANAGER')) return true;
  if (ann.status !== 'published') return false;
  if (ann.audience === 'all') return true;
  if (isStaffMember(actor) && actor.apartments.length === 0) return true;
  return getActorBlocks(actor).has(ann.audience as 'A' | 'B');
}

function canViewDocument(
  actor: AuthenticatedActor,
  doc: { visibility: string }
): boolean {
  if (isStaffMember(actor)) return true;
  if (doc.visibility === 'management') return false;
  if (doc.visibility === 'all') return true;
  if (doc.visibility === 'owners') return isOwnerMember(actor);
  if (doc.visibility === 'A' || doc.visibility === 'B') {
    return getActorBlocks(actor).has(doc.visibility);
  }
  return false;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function buildMinimalPdfBytes(title: string, summary: string, paragraphs: string[]): Uint8Array {
  const safeAscii = (input: string) =>
    input
      .replace(/[^\x20-\x7e]/g, ' ')
      .replace(/[()\\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 90);

  const lines = [
    'ABR1 Alanya Beach Resort 1 - Document Archive',
    safeAscii(title) || 'ABR1 Document',
    summary ? safeAscii(summary) : '',
    ...paragraphs.slice(0, 12).map((p) => safeAscii(p)),
  ].filter(Boolean);

  let streamContent = 'BT\n/F1 12 Tf\n48 760 Td\n18 TL\n';
  for (const line of lines) {
    streamContent += `(${line}) Tj\nT*\n`;
  }
  streamContent += 'ET\n';

  const encoder = new TextEncoder();
  const objs = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${encoder.encode(streamContent).length} >>\nstream\n${streamContent}endstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objs) {
    offsets.push(encoder.encode(pdf).length);
    pdf += obj;
  }
  const xrefOffset = encoder.encode(pdf).length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return encoder.encode(pdf);
}

function buildSafeDocumentContentDisposition(mimeType: string, filename: string, forceDownload: boolean): string {
  const mode = forceDownload || mimeType === 'application/pdf' ? 'attachment' : 'inline';
  const asciiFallback =
    filename
      .replace(/[^\x20-\x7e]/g, '_')
      .replace(/["\\/;]/g, '_')
      .trim() || 'document.pdf';
  return `${mode}; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

interface AnnouncementRow {
  id: string;
  title: string;
  category: string;
  audience: 'all' | 'A' | 'B';
  body: string;
  important: number;
  status: 'published' | 'draft' | 'scheduled';
  author_person_id: string | null;
  author_name: string | null;
  responsible_name: string | null;
  work_window: string | null;
  attachment_name: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  read_at: string | null;
  read_count: number;
}

function buildAnnouncementSummary(body: string): string {
  const normalized = body.replace(/\s+/g, ' ').trim();
  if (normalized.length <= 140) return normalized;
  return `${normalized.slice(0, 140)}…`;
}

function serializeAnnouncement(row: AnnouncementRow, includeReadCount: boolean) {
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    audience: row.audience,
    summary: buildAnnouncementSummary(row.body),
    body: row.body,
    important: row.important === 1,
    status: row.status,
    authorPersonId: row.author_person_id,
    authorName: row.author_name ?? row.responsible_name ?? 'ABR1 Management',
    responsibleName: row.responsible_name,
    workWindow: row.work_window,
    attachmentName: row.attachment_name,
    publishedAt: row.published_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    readByMe: Boolean(row.read_at),
    readAt: row.read_at,
    ...(includeReadCount ? { readCount: Number(row.read_count ?? 0) } : {}),
  };
}

export async function handleListAnnouncements(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertMethod(request, ['GET']);
  const actor = await requireAuth(request, env, ctx);

  const res = await env.DB.prepare(
    `SELECT
       a.id, a.title, a.category, a.audience, a.body, a.important, a.status,
       a.author_person_id, p.legal_original_name AS author_name,
       a.responsible_name, a.work_window, a.attachment_name,
       a.published_at, a.created_at, a.updated_at,
       ar.read_at,
       (SELECT COUNT(*) FROM announcement_reads ar2 WHERE ar2.announcement_id = a.id) AS read_count
     FROM announcements a
     LEFT JOIN people p ON p.id = a.author_person_id
     LEFT JOIN announcement_reads ar ON ar.announcement_id = a.id AND ar.person_id = ?
     ORDER BY a.important DESC, COALESCE(a.published_at, a.created_at) DESC, a.created_at DESC`
  )
    .bind(actor.personId)
    .all<AnnouncementRow>();

  const isManager = actor.roles.includes('MANAGER');
  const announcements = (res.results ?? [])
    .filter((row) => canViewAnnouncement(actor, row))
    .map((row) => serializeAnnouncement(row, isManager));

  return jsonSuccess({ announcements }, env, ctx, 200);
}

export async function handleCreateAnnouncement(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertMethod(request, ['POST']);
  if (!isSameOriginAllowed(request, env)) {
    throw new ApiHttpError(403, 'ORIGIN_NOT_ALLOWED', 'Cross-origin request denied.');
  }
  const manager = await requireAuth(request, env, ctx);
  requireAnyRole(manager, ['MANAGER']);

  const body = await parseJsonBody<{
    title?: unknown;
    category?: unknown;
    audience?: unknown;
    body?: unknown;
    important?: unknown;
    status?: unknown;
    responsibleName?: unknown;
    workWindow?: unknown;
    attachmentName?: unknown;
  }>(request);

  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const textBody = typeof body.body === 'string' ? body.body.trim() : '';
  const category =
    typeof body.category === 'string' && body.category.trim()
      ? body.category.trim().slice(0, 40)
      : 'maintenance';
  const audience =
    typeof body.audience === 'string' && VALID_AUDIENCES.has(body.audience as 'all' | 'A' | 'B')
      ? (body.audience as 'all' | 'A' | 'B')
      : 'all';
  const status =
    typeof body.status === 'string' &&
    VALID_ANNOUNCEMENT_STATUSES.has(body.status as 'published' | 'draft' | 'scheduled')
      ? (body.status as 'published' | 'draft' | 'scheduled')
      : 'published';
  const important = Boolean(body.important);
  const responsibleName =
    typeof body.responsibleName === 'string' && body.responsibleName.trim()
      ? body.responsibleName.trim().slice(0, 120)
      : manager.legalOriginalName;
  const workWindow =
    typeof body.workWindow === 'string' && body.workWindow.trim()
      ? body.workWindow.trim().slice(0, 120)
      : null;
  const attachmentName =
    typeof body.attachmentName === 'string' && body.attachmentName.trim()
      ? body.attachmentName.trim().slice(0, 120)
      : null;

  if (title.length < 3 || title.length > 180) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'Announcement title must be between 3 and 180 characters.'
    );
  }
  if (textBody.length < 3 || textBody.length > 8000) {
    throw new ApiHttpError(
      400,
      'VALIDATION_ERROR',
      'Announcement body must be between 3 and 8000 characters.'
    );
  }

  const nowIso = new Date().toISOString();
  const id = `ann_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const publishedAt = status === 'published' ? nowIso : null;

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO announcements (
         id, title, category, audience, body, important, status,
         author_person_id, responsible_name, work_window, attachment_name,
         published_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      id,
      title,
      category,
      audience,
      textBody,
      important ? 1 : 0,
      status,
      manager.personId,
      responsibleName,
      workWindow,
      attachmentName,
      publishedAt,
      nowIso,
      nowIso
    ),
    env.DB.prepare(
      'INSERT OR IGNORE INTO announcement_reads (announcement_id, person_id, read_at) VALUES (?, ?, ?)'
    ).bind(id, manager.personId, nowIso),
    prepareAuditLogStatement(env, {
      actorPersonId: manager.personId,
      action: 'comms.announcement.created',
      targetKind: 'announcement',
      targetId: id,
      metadata: { title, category, audience, status, important },
      requestId: ctx.requestId,
      createdAt: nowIso,
    }),
  ]);

  return jsonSuccess(
    {
      announcement: {
        id,
        title,
        category,
        audience,
        summary: buildAnnouncementSummary(textBody),
        body: textBody,
        important,
        status,
        authorPersonId: manager.personId,
        authorName: manager.legalOriginalName,
        responsibleName,
        workWindow,
        attachmentName,
        publishedAt,
        createdAt: nowIso,
        updatedAt: nowIso,
        readByMe: true,
        readAt: nowIso,
        readCount: 1,
      },
    },
    env,
    ctx,
    201
  );
}

export async function handlePatchAnnouncement(
  request: Request,
  env: Env,
  ctx: RequestContext,
  announcementId: string
): Promise<Response> {
  assertMethod(request, ['PATCH']);
  if (!isSameOriginAllowed(request, env)) {
    throw new ApiHttpError(403, 'ORIGIN_NOT_ALLOWED', 'Cross-origin request denied.');
  }
  const manager = await requireAuth(request, env, ctx);
  requireAnyRole(manager, ['MANAGER']);

  const existing = await env.DB.prepare('SELECT * FROM announcements WHERE id = ? LIMIT 1')
    .bind(announcementId)
    .first<AnnouncementRow>();

  if (!existing) {
    throw new ApiHttpError(404, 'ANNOUNCEMENT_NOT_FOUND', 'Announcement not found.');
  }

  const body = await parseJsonBody<{
    title?: unknown;
    category?: unknown;
    audience?: unknown;
    body?: unknown;
    important?: unknown;
    status?: unknown;
    responsibleName?: unknown;
    workWindow?: unknown;
  }>(request);

  const nextTitle =
    body.title !== undefined ? String(body.title).trim() : existing.title;
  const nextBody =
    body.body !== undefined ? String(body.body).trim() : existing.body;
  if (nextTitle.length < 3 || nextTitle.length > 180) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'title must be 3-180 characters.');
  }
  if (nextBody.length < 3 || nextBody.length > 8000) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'body must be 3-8000 characters.');
  }

  const nextCategory =
    body.category !== undefined && typeof body.category === 'string' && body.category.trim()
      ? body.category.trim().slice(0, 40)
      : existing.category;
  const nextAudience =
    body.audience !== undefined
      ? VALID_AUDIENCES.has(body.audience as 'all' | 'A' | 'B')
        ? (body.audience as 'all' | 'A' | 'B')
        : (() => {
            throw new ApiHttpError(400, 'VALIDATION_ERROR', 'audience must be all, A, or B.');
          })()
      : existing.audience;
  const nextStatus =
    body.status !== undefined
      ? VALID_ANNOUNCEMENT_STATUSES.has(body.status as 'published' | 'draft' | 'scheduled')
        ? (body.status as 'published' | 'draft' | 'scheduled')
        : (() => {
            throw new ApiHttpError(
              400,
              'VALIDATION_ERROR',
              'status must be published, draft, or scheduled.'
            );
          })()
      : existing.status;
  const nextImportant =
    body.important !== undefined ? (body.important ? 1 : 0) : existing.important;
  const nextResponsible =
    body.responsibleName !== undefined
      ? typeof body.responsibleName === 'string' && body.responsibleName.trim()
        ? body.responsibleName.trim().slice(0, 120)
        : null
      : existing.responsible_name;
  const nextWorkWindow =
    body.workWindow !== undefined
      ? typeof body.workWindow === 'string' && body.workWindow.trim()
        ? body.workWindow.trim().slice(0, 120)
        : null
      : existing.work_window;

  const nowIso = new Date().toISOString();
  const nextPublishedAt =
    nextStatus === 'published' ? existing.published_at ?? nowIso : existing.published_at;

  await env.DB.batch([
    env.DB.prepare(
      `UPDATE announcements
       SET title = ?, category = ?, audience = ?, body = ?, important = ?, status = ?,
           responsible_name = ?, work_window = ?, published_at = ?, updated_at = ?
       WHERE id = ?`
    ).bind(
      nextTitle,
      nextCategory,
      nextAudience,
      nextBody,
      nextImportant,
      nextStatus,
      nextResponsible,
      nextWorkWindow,
      nextPublishedAt,
      nowIso,
      announcementId
    ),
    prepareAuditLogStatement(env, {
      actorPersonId: manager.personId,
      action: 'comms.announcement.updated',
      targetKind: 'announcement',
      targetId: announcementId,
      metadata: {
        previousStatus: existing.status,
        status: nextStatus,
        audience: nextAudience,
        previousValues: {
          title: existing.title,
          category: existing.category,
          audience: existing.audience,
          status: existing.status,
          important: existing.important === 1,
          responsibleName: existing.responsible_name,
          workWindow: existing.work_window,
        },
        newValues: {
          title: nextTitle,
          category: nextCategory,
          audience: nextAudience,
          status: nextStatus,
          important: nextImportant === 1,
          responsibleName: nextResponsible,
          workWindow: nextWorkWindow,
        },
      },
      requestId: ctx.requestId,
      createdAt: nowIso,
    }),
  ]);

  return jsonSuccess(
    {
      announcement: {
        id: announcementId,
        title: nextTitle,
        category: nextCategory,
        audience: nextAudience,
        summary: buildAnnouncementSummary(nextBody),
        body: nextBody,
        important: nextImportant === 1,
        status: nextStatus,
        authorPersonId: existing.author_person_id,
        responsibleName: nextResponsible,
        workWindow: nextWorkWindow,
        attachmentName: existing.attachment_name,
        publishedAt: nextPublishedAt,
        createdAt: existing.created_at,
        updatedAt: nowIso,
      },
    },
    env,
    ctx,
    200
  );
}

export async function handleMarkAnnouncementRead(
  request: Request,
  env: Env,
  ctx: RequestContext,
  announcementId: string
): Promise<Response> {
  assertMethod(request, ['POST']);
  const actor = await requireAuth(request, env, ctx);

  const ann = await env.DB.prepare(
    'SELECT id, status, audience FROM announcements WHERE id = ? LIMIT 1'
  )
    .bind(announcementId)
    .first<{ id: string; status: string; audience: string }>();

  if (!ann) {
    throw new ApiHttpError(404, 'ANNOUNCEMENT_NOT_FOUND', 'Announcement not found.');
  }
  if (!canViewAnnouncement(actor, ann)) {
    throw new ApiHttpError(403, 'FORBIDDEN', 'You do not have access to this announcement.');
  }

  const nowIso = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO announcement_reads (announcement_id, person_id, read_at)
     VALUES (?, ?, ?)
     ON CONFLICT(announcement_id, person_id) DO NOTHING`
  )
    .bind(announcementId, actor.personId, nowIso)
    .run();

  const readRow = await env.DB.prepare(
    'SELECT read_at FROM announcement_reads WHERE announcement_id = ? AND person_id = ? LIMIT 1'
  )
    .bind(announcementId, actor.personId)
    .first<{ read_at: string }>();

  return jsonSuccess(
    {
      announcementId,
      readByMe: true,
      readAt: readRow?.read_at ?? nowIso,
    },
    env,
    ctx,
    200
  );
}

interface DocumentRow {
  id: string;
  title: string;
  category: 'rules' | 'protocols' | 'tariffs' | 'contracts' | 'forms';
  visibility: 'all' | 'owners' | 'A' | 'B' | 'management';
  summary: string | null;
  body_paragraphs_json: string;
  file_format: string;
  mime_type: string;
  file_size_bytes: number;
  r2_key?: string | null;
  content_fallback_base64?: string | null;
  has_file?: number;
  original_filename: string;
  uploaded_by_person_id: string | null;
  uploaded_by_name?: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

function serializeDocument(row: DocumentRow) {
  let bodyParagraphs: string[] = [];
  try {
    const parsed = JSON.parse(row.body_paragraphs_json || '[]');
    if (Array.isArray(parsed)) {
      bodyParagraphs = parsed.filter((item): item is string => typeof item === 'string');
    }
  } catch {
    bodyParagraphs = [];
  }
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    visibility: row.visibility,
    summary: row.summary ?? '',
    bodyParagraphs,
    fileFormat: row.file_format,
    mimeType: row.mime_type,
    fileSizeBytes: Number(row.file_size_bytes ?? 0),
    hasFile:
      Boolean(row.has_file) ||
      Boolean(row.r2_key) ||
      Boolean(row.content_fallback_base64) ||
      Number(row.file_size_bytes ?? 0) > 0,
    originalFilename: row.original_filename,
    uploadedByPersonId: row.uploaded_by_person_id,
    uploadedByName: row.uploaded_by_name ?? 'ABR1 Management',
    publishedAt: row.published_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function handleListDocuments(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertMethod(request, ['GET']);
  const actor = await requireAuth(request, env, ctx);

  const res = await env.DB.prepare(
    `SELECT
       d.id, d.title, d.category, d.visibility, d.summary, d.body_paragraphs_json,
       d.file_format, d.mime_type, d.file_size_bytes, d.original_filename,
       CASE WHEN d.r2_key IS NOT NULL OR d.content_fallback_base64 IS NOT NULL OR d.file_size_bytes > 0 THEN 1 ELSE 0 END AS has_file,
       d.uploaded_by_person_id, p.legal_original_name AS uploaded_by_name,
       d.published_at, d.created_at, d.updated_at
     FROM documents d
     LEFT JOIN people p ON p.id = d.uploaded_by_person_id
     ORDER BY COALESCE(d.published_at, d.created_at) DESC, d.created_at DESC`
  ).all<DocumentRow>();

  const documents = (res.results ?? [])
    .filter((doc) => canViewDocument(actor, doc))
    .map(serializeDocument);

  return jsonSuccess({ documents }, env, ctx, 200);
}

export async function handleUploadDocument(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  assertMethod(request, ['POST']);
  if (!isSameOriginAllowed(request, env)) {
    throw new ApiHttpError(403, 'ORIGIN_NOT_ALLOWED', 'Cross-origin request denied.');
  }
  const manager = await requireAuth(request, env, ctx);
  requireAnyRole(manager, ['MANAGER']);

  const contentType = (request.headers.get('content-type') || '').toLowerCase();

  let title = '';
  let categoryRaw = 'rules';
  let visibilityRaw = 'all';
  let summary = '';
  let bodyParagraphs: string[] = [];
  let originalFilename = '';
  let fileFormat = 'PDF';
  let mimeType = 'application/pdf';
  let fileBytes: Uint8Array | null = null;

  if (contentType.includes('multipart/form-data')) {
    const formData = await request.formData();
    title = String(formData.get('title') ?? '').trim();
    categoryRaw = String(formData.get('category') ?? 'rules').trim();
    visibilityRaw = String(formData.get('visibility') ?? 'all').trim();
    summary = String(formData.get('summary') ?? '').trim();
    const rawParagraphs = String(formData.get('bodyText') ?? '').trim();
    if (rawParagraphs) {
      bodyParagraphs = rawParagraphs
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean);
    }

    const fileEntry = formData.get('file');
    if (fileEntry && typeof fileEntry !== 'string' && typeof (fileEntry as Blob).arrayBuffer === 'function') {
      const uploaded = fileEntry as unknown as {
        name?: string;
        type?: string;
        size: number;
        arrayBuffer: () => Promise<ArrayBuffer>;
      };
      if (uploaded.size <= 0) {
        throw new ApiHttpError(400, 'EMPTY_FILE', 'Uploaded file cannot be empty.');
      }
      if (uploaded.size > MAX_DOC_BYTES) {
        throw new ApiHttpError(413, 'FILE_TOO_LARGE', 'Document exceeds 10 MB maximum size.');
      }
      const { safeName, extension } = sanitizeFilename(uploaded.name || 'document.pdf');
      if (BLOCKED_DOC_EXTENSIONS.has(extension)) {
        throw new ApiHttpError(415, 'UNSUPPORTED_FILE_TYPE', 'File extension is not permitted.');
      }
      const meta = extension ? DOC_MIME_BY_EXT[extension] : undefined;
      if (!meta) {
        throw new ApiHttpError(
          415,
          'UNSUPPORTED_FILE_TYPE',
          'Supported formats: PDF, JPG, PNG, WebP, TXT, CSV, DOC, DOCX, XLS, XLSX.'
        );
      }
      fileBytes = new Uint8Array(await uploaded.arrayBuffer());
      // Verify magic bytes for PDF/image uploads to prevent spoofed binary uploads
      if (extension === 'pdf' || extension === 'jpg' || extension === 'jpeg' || extension === 'png' || extension === 'webp') {
        const magic = detectMagicMime(fileBytes);
        const expectedMagic =
          extension === 'pdf'
            ? 'application/pdf'
            : extension === 'png'
            ? 'image/png'
            : extension === 'webp'
            ? 'image/webp'
            : 'image/jpeg';
        if (magic !== expectedMagic) {
          throw new ApiHttpError(
            400,
            'FILE_TYPE_MISMATCH',
            'File signature does not match the declared document extension.'
          );
        }
      }
      originalFilename = safeName;
      mimeType = meta.mime;
      fileFormat = meta.format;
    }
  } else {
    const body = await parseJsonBody<{
      title?: unknown;
      category?: unknown;
      visibility?: unknown;
      summary?: unknown;
      bodyParagraphs?: unknown;
      bodyText?: unknown;
      fileFormat?: unknown;
      originalFilename?: unknown;
      contentText?: unknown;
    }>(request);

    title = typeof body.title === 'string' ? body.title.trim() : '';
    categoryRaw = typeof body.category === 'string' ? body.category.trim() : 'rules';
    visibilityRaw = typeof body.visibility === 'string' ? body.visibility.trim() : 'all';
    summary = typeof body.summary === 'string' ? body.summary.trim() : '';
    if (Array.isArray(body.bodyParagraphs)) {
      bodyParagraphs = body.bodyParagraphs
        .filter((item): item is string => typeof item === 'string')
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (typeof body.bodyText === 'string' && body.bodyText.trim()) {
      bodyParagraphs = body.bodyText
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean);
    }
    if (typeof body.originalFilename === 'string' && body.originalFilename.trim()) {
      const { safeName, extension } = sanitizeFilename(body.originalFilename.trim());
      if (BLOCKED_DOC_EXTENSIONS.has(extension)) {
        throw new ApiHttpError(415, 'UNSUPPORTED_FILE_TYPE', 'File extension is not permitted.');
      }
      originalFilename = safeName;
      if (extension && DOC_MIME_BY_EXT[extension]) {
        mimeType = DOC_MIME_BY_EXT[extension].mime;
        fileFormat = DOC_MIME_BY_EXT[extension].format;
      }
    }
    if (typeof body.contentText === 'string' && body.contentText.trim()) {
      const encoded = new TextEncoder().encode(body.contentText.trim());
      if (encoded.byteLength > MAX_DOC_BYTES) {
        throw new ApiHttpError(413, 'FILE_TOO_LARGE', 'Document content exceeds 10 MB.');
      }
      fileBytes = encoded;
      if (!originalFilename) {
        originalFilename = `${sanitizeFilename(title || 'document').safeName}.txt`;
      }
      if (!mimeType || mimeType === 'application/pdf') {
        mimeType = 'text/plain; charset=utf-8';
        fileFormat = 'TXT';
      }
    }
  }

  if (title.length < 3 || title.length > 180) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Document title must be 3-180 characters.');
  }
  if (!VALID_DOC_CATEGORIES.has(categoryRaw as DocumentRow['category'])) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Invalid document category.');
  }
  if (!VALID_DOC_VISIBILITY.has(visibilityRaw as DocumentRow['visibility'])) {
    throw new ApiHttpError(400, 'VALIDATION_ERROR', 'Invalid document visibility.');
  }

  const category = categoryRaw as DocumentRow['category'];
  const visibility = visibilityRaw as DocumentRow['visibility'];

  if (!fileBytes) {
    // Synthesize a valid downloadable PDF from title + summary + paragraphs
    fileBytes = buildMinimalPdfBytes(
      title,
      summary,
      bodyParagraphs.length > 0 ? bodyParagraphs : [summary || title]
    );
    mimeType = 'application/pdf';
    fileFormat = 'PDF';
    if (!originalFilename) {
      const stem = sanitizeFilename(title).safeName.replace(/\.[a-z0-9]+$/i, '') || 'abr1-document';
      originalFilename = `${stem}.pdf`;
    }
  } else if (!originalFilename) {
    originalFilename = 'abr1-document.pdf';
  }

  const docId = `doc_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const nowIso = new Date().toISOString();
  const publishedAt = visibility === 'management' ? null : nowIso;

  let r2Key: string | null = null;
  let fallbackBase64: string | null = null;

  if (env.ATTACHMENTS_BUCKET) {
    const candidateKey = `documents/${docId}/${crypto.randomUUID()}`;
    try {
      await env.ATTACHMENTS_BUCKET.put(candidateKey, fileBytes, {
        httpMetadata: {
          contentType: mimeType,
          contentDisposition: buildSafeDocumentContentDisposition(mimeType, originalFilename, true),
        },
        customMetadata: { documentId: docId },
      });
      r2Key = candidateKey;
    } catch {
      r2Key = null;
    }
  }

  if (!r2Key) {
    if (fileBytes.byteLength > MAX_D1_FALLBACK_BYTES) {
      throw new ApiHttpError(
        503,
        'DOCUMENT_STORAGE_UNAVAILABLE',
        'Large file storage bucket is not configured.'
      );
    }
    fallbackBase64 = toBase64(fileBytes);
  }

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO documents (
         id, title, category, visibility, summary, body_paragraphs_json,
         file_format, mime_type, file_size_bytes, r2_key, content_fallback_base64,
         original_filename, uploaded_by_person_id, published_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      docId,
      title,
      category,
      visibility,
      summary.slice(0, 600),
      JSON.stringify(bodyParagraphs),
      fileFormat,
      mimeType,
      fileBytes.byteLength,
      r2Key,
      fallbackBase64,
      originalFilename,
      manager.personId,
      publishedAt,
      nowIso,
      nowIso
    ),
    prepareAuditLogStatement(env, {
      actorPersonId: manager.personId,
      action: 'comms.document.uploaded',
      targetKind: 'document',
      targetId: docId,
      metadata: {
        title,
        category,
        visibility,
        fileFormat,
        fileSizeBytes: fileBytes.byteLength,
        storedInR2: Boolean(r2Key),
      },
      requestId: ctx.requestId,
      createdAt: nowIso,
    }),
  ]);

  return jsonSuccess(
    {
      document: {
        id: docId,
        title,
        category,
        visibility,
        summary: summary.slice(0, 600),
        bodyParagraphs,
        fileFormat,
        mimeType,
        fileSizeBytes: fileBytes.byteLength,
        hasFile: true,
        originalFilename,
        uploadedByPersonId: manager.personId,
        uploadedByName: manager.legalOriginalName,
        publishedAt,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    },
    env,
    ctx,
    201
  );
}

export async function handlePublishDocument(
  request: Request,
  env: Env,
  ctx: RequestContext,
  documentId: string
): Promise<Response> {
  assertMethod(request, ['PATCH']);
  if (!isSameOriginAllowed(request, env)) {
    throw new ApiHttpError(403, 'ORIGIN_NOT_ALLOWED', 'Cross-origin request denied.');
  }
  const manager = await requireAuth(request, env, ctx);
  requireAnyRole(manager, ['MANAGER']);

  const body = await parseJsonBody<{ visibility?: unknown }>(request);
  const nextVisibility =
    typeof body.visibility === 'string' && VALID_DOC_VISIBILITY.has(body.visibility as DocumentRow['visibility'])
      ? (body.visibility as DocumentRow['visibility'])
      : 'all';

  const existing = await env.DB.prepare(
    'SELECT id, visibility, published_at FROM documents WHERE id = ? LIMIT 1'
  )
    .bind(documentId)
    .first<{ id: string; visibility: DocumentRow['visibility']; published_at: string | null }>();

  if (!existing) {
    throw new ApiHttpError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
  }

  const nowIso = new Date().toISOString();
  const nextPublishedAt = nextVisibility === 'management' ? null : existing.published_at ?? nowIso;

  await env.DB.batch([
    env.DB.prepare(
      'UPDATE documents SET visibility = ?, published_at = ?, updated_at = ? WHERE id = ?'
    ).bind(nextVisibility, nextPublishedAt, nowIso, documentId),
    prepareAuditLogStatement(env, {
      actorPersonId: manager.personId,
      action: 'comms.document.published',
      targetKind: 'document',
      targetId: documentId,
      metadata: { previousVisibility: existing.visibility, visibility: nextVisibility },
      requestId: ctx.requestId,
      createdAt: nowIso,
    }),
  ]);

  return jsonSuccess(
    {
      documentId,
      visibility: nextVisibility,
      publishedAt: nextPublishedAt,
      updatedAt: nowIso,
    },
    env,
    ctx,
    200
  );
}

export async function handleDeleteDocument(
  request: Request,
  env: Env,
  ctx: RequestContext,
  documentId: string
): Promise<Response> {
  assertMethod(request, ['DELETE']);
  if (!isSameOriginAllowed(request, env)) {
    throw new ApiHttpError(403, 'ORIGIN_NOT_ALLOWED', 'Cross-origin request denied.');
  }
  const manager = await requireAuth(request, env, ctx);
  requireAnyRole(manager, ['MANAGER']);

  const existing = await env.DB.prepare(
    'SELECT id, title, r2_key FROM documents WHERE id = ? LIMIT 1'
  )
    .bind(documentId)
    .first<{ id: string; title: string; r2_key: string | null }>();

  if (!existing) {
    throw new ApiHttpError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
  }

  if (existing.r2_key && env.ATTACHMENTS_BUCKET) {
    await env.ATTACHMENTS_BUCKET.delete(existing.r2_key).catch(() => {});
  }

  await env.DB.batch([
    env.DB.prepare('DELETE FROM documents WHERE id = ?').bind(documentId),
    prepareAuditLogStatement(env, {
      actorPersonId: manager.personId,
      action: 'comms.document.deleted',
      targetKind: 'document',
      targetId: documentId,
      metadata: { title: existing.title },
      requestId: ctx.requestId,
    }),
  ]);

  return jsonSuccess({ deleted: true, documentId }, env, ctx, 200);
}

export async function handleDownloadDocumentFile(
  request: Request,
  env: Env,
  ctx: RequestContext,
  documentId: string
): Promise<Response> {
  assertMethod(request, ['GET']);
  const actor = await requireAuth(request, env, ctx);

  const doc = await env.DB.prepare('SELECT * FROM documents WHERE id = ? LIMIT 1')
    .bind(documentId)
    .first<DocumentRow>();

  if (!doc) {
    throw new ApiHttpError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
  }
  if (!canViewDocument(actor, doc)) {
    throw new ApiHttpError(403, 'DOCUMENT_ACCESS_DENIED', 'You do not have access to this document.');
  }

  const forceDownload = ctx.url.searchParams.get('download') !== '0';

  if (doc.r2_key && env.ATTACHMENTS_BUCKET) {
    const object = await env.ATTACHMENTS_BUCKET.get(doc.r2_key);
    if (object && object.body) {
      return new Response(object.body as unknown as BodyInit, {
        status: 200,
        headers: {
          'content-type': doc.mime_type,
          'content-length': String(object.size ?? doc.file_size_bytes),
          'content-disposition': buildSafeDocumentContentDisposition(
            doc.mime_type,
            doc.original_filename,
            forceDownload
          ),
          'x-content-type-options': 'nosniff',
          'cache-control': 'private, no-store',
          'content-security-policy': "default-src 'none'; sandbox",
          'x-request-id': ctx.requestId,
        },
      });
    }
  }

  let bytes: Uint8Array;
  if (doc.content_fallback_base64) {
    bytes = fromBase64(doc.content_fallback_base64);
  } else {
    let paragraphs: string[] = [];
    try {
      paragraphs = JSON.parse(doc.body_paragraphs_json || '[]') as string[];
    } catch {
      paragraphs = [];
    }
    bytes = buildMinimalPdfBytes(doc.title, doc.summary ?? '', paragraphs);
  }

  return new Response(bytes as unknown as BodyInit, {
    status: 200,
    headers: {
      'content-type': doc.mime_type || 'application/pdf',
      'content-length': String(bytes.byteLength),
      'content-disposition': buildSafeDocumentContentDisposition(
        doc.mime_type || 'application/pdf',
        doc.original_filename || 'document.pdf',
        forceDownload
      ),
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store',
      'content-security-policy': "default-src 'none'; sandbox",
      'x-request-id': ctx.requestId,
    },
  });
}
