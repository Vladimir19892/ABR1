import { ApiHttpError, jsonSuccess } from '../http/response';
import { requireAuth } from '../security/rbac';
import {
  buildContentDisposition,
  buildR2ObjectKey,
  canDeleteAttachment,
  canUploadAttachment,
  listActiveAttachments,
  loadActiveAttachment,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_REQUEST,
  MAX_MULTIPART_BODY_BYTES,
  serializeAttachment,
  validateUploadedFile,
} from '../services/attachments';
import { writeAuditLog } from '../services/audit';
import {
  assertServiceDeskAccess,
  buildEventStatement,
  loadRequestById,
  resolveRequestAccess,
} from '../services/serviceDesk';
import type { Env, RequestContext } from '../types';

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

async function recordFailedUploadEvent(
  env: Env,
  params: {
    requestId: string;
    requestCode: string;
    actorPersonId: string;
    reasonCode: string;
    traceRequestId: string;
  }
): Promise<void> {
  const nowIso = new Date().toISOString();
  try {
    await env.DB.batch([
      buildEventStatement(env, {
        requestId: params.requestId,
        actorPersonId: params.actorPersonId,
        eventType: 'ATTACHMENT_UPLOAD_FAILED',
        toValue: params.reasonCode,
        metadata: {
          requestCode: params.requestCode,
          reasonCode: params.reasonCode,
        },
        traceRequestId: params.traceRequestId,
        createdAt: nowIso,
      }),
    ]);
    await writeAuditLog(env, {
      actorPersonId: params.actorPersonId,
      action: 'service_desk.attachment.upload_failed',
      targetKind: 'request',
      targetId: params.requestId,
      metadata: {
        requestCode: params.requestCode,
        reasonCode: params.reasonCode,
      },
      requestId: params.traceRequestId,
    });
  } catch {
    // Do not mask the primary upload error if failure logging fails.
  }
}

async function syncAttachmentCount(env: Env, requestId: string): Promise<number> {
  const row = await env.DB.prepare(
    'SELECT COUNT(*) AS cnt FROM request_attachments WHERE request_id = ? AND deleted_at IS NULL'
  )
    .bind(requestId)
    .first<{ cnt: number }>();
  return Number(row?.cnt ?? 0);
}

export async function handleListAttachments(
  request: Request,
  env: Env,
  ctx: RequestContext,
  requestId: string
): Promise<Response> {
  assertMethod(request, ['GET']);
  const actor = await requireAuth(request, env, ctx);
  assertServiceDeskAccess(actor);

  const row = await loadRequestById(env, requestId);
  if (!row) {
    throw new ApiHttpError(404, 'REQUEST_NOT_FOUND', 'Service request not found.');
  }

  const access = await resolveRequestAccess(env, actor, row);
  if (!access.canRead) {
    throw new ApiHttpError(
      403,
      'REQUEST_ACCESS_DENIED',
      'You are not authorized to view attachments for this request.'
    );
  }

  const attachments = await listActiveAttachments(env, row.id);
  return jsonSuccess(
    {
      attachments: attachments.map((att) => serializeAttachment(att, access)),
      attachmentCount: attachments.length,
      maxAttachments: MAX_ATTACHMENTS_PER_REQUEST,
      maxFileBytes: MAX_ATTACHMENT_BYTES,
    },
    env,
    ctx,
    200
  );
}

export async function handleUploadAttachment(
  request: Request,
  env: Env,
  ctx: RequestContext,
  requestId: string
): Promise<Response> {
  assertMethod(request, ['POST']);
  const actor = await requireAuth(request, env, ctx, { requireCsrf: true });
  assertServiceDeskAccess(actor);

  const row = await loadRequestById(env, requestId);
  if (!row) {
    throw new ApiHttpError(404, 'REQUEST_NOT_FOUND', 'Service request not found.');
  }

  const access = await resolveRequestAccess(env, actor, row);
  if (!access.canRead || !canUploadAttachment(access)) {
    throw new ApiHttpError(
      403,
      'ATTACHMENT_UPLOAD_FORBIDDEN',
      'Only management, the request author, or assigned maintenance staff can upload attachments.'
    );
  }

  if (row.status === 'CLOSED' || row.status === 'CANCELLED') {
    throw new ApiHttpError(
      409,
      'REQUEST_FINALIZED',
      'Cannot attach files to a closed or cancelled request.'
    );
  }

  if (!env.ATTACHMENTS_BUCKET) {
    throw new ApiHttpError(
      500,
      'ATTACHMENT_STORAGE_UNAVAILABLE',
      'Private attachment storage binding is not configured.'
    );
  }

  const contentType = (request.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('multipart/form-data')) {
    throw new ApiHttpError(
      415,
      'UNSUPPORTED_MEDIA_TYPE',
      'Attachment upload must use multipart/form-data.'
    );
  }

  const contentLengthRaw = request.headers.get('content-length');
  if (contentLengthRaw) {
    const contentLength = Number.parseInt(contentLengthRaw, 10);
    if (Number.isFinite(contentLength) && contentLength > MAX_MULTIPART_BODY_BYTES) {
      await recordFailedUploadEvent(env, {
        requestId: row.id,
        requestCode: row.request_code,
        actorPersonId: actor.personId,
        reasonCode: 'FILE_TOO_LARGE',
        traceRequestId: ctx.requestId,
      });
      throw new ApiHttpError(
        413,
        'FILE_TOO_LARGE',
        'Uploaded file exceeds the 10 MB maximum size limit.'
      );
    }
  }

  const currentCount = await syncAttachmentCount(env, row.id);
  if (currentCount >= MAX_ATTACHMENTS_PER_REQUEST) {
    await recordFailedUploadEvent(env, {
      requestId: row.id,
      requestCode: row.request_code,
      actorPersonId: actor.personId,
      reasonCode: 'ATTACHMENT_LIMIT_REACHED',
      traceRequestId: ctx.requestId,
    });
    throw new ApiHttpError(
      409,
      'ATTACHMENT_LIMIT_REACHED',
      `A maximum of ${MAX_ATTACHMENTS_PER_REQUEST} active attachments per request is allowed.`
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    await recordFailedUploadEvent(env, {
      requestId: row.id,
      requestCode: row.request_code,
      actorPersonId: actor.personId,
      reasonCode: 'INVALID_MULTIPART',
      traceRequestId: ctx.requestId,
    });
    throw new ApiHttpError(400, 'INVALID_MULTIPART', 'Malformed multipart upload payload.');
  }

  const fileEntry = formData.get('file');
  if (
    !fileEntry ||
    typeof fileEntry === 'string' ||
    typeof (fileEntry as Blob).arrayBuffer !== 'function'
  ) {
    await recordFailedUploadEvent(env, {
      requestId: row.id,
      requestCode: row.request_code,
      actorPersonId: actor.personId,
      reasonCode: 'FILE_REQUIRED',
      traceRequestId: ctx.requestId,
    });
    throw new ApiHttpError(400, 'FILE_REQUIRED', 'Multipart field "file" is required.');
  }

  const uploadedFile = fileEntry as unknown as {
    name?: string;
    type?: string;
    size: number;
    arrayBuffer: () => Promise<ArrayBuffer>;
  };

  if (uploadedFile.size === 0) {
    await recordFailedUploadEvent(env, {
      requestId: row.id,
      requestCode: row.request_code,
      actorPersonId: actor.personId,
      reasonCode: 'EMPTY_FILE',
      traceRequestId: ctx.requestId,
    });
    throw new ApiHttpError(400, 'EMPTY_FILE', 'Uploaded file cannot be empty.');
  }

  if (uploadedFile.size > MAX_ATTACHMENT_BYTES) {
    await recordFailedUploadEvent(env, {
      requestId: row.id,
      requestCode: row.request_code,
      actorPersonId: actor.personId,
      reasonCode: 'FILE_TOO_LARGE',
      traceRequestId: ctx.requestId,
    });
    throw new ApiHttpError(
      413,
      'FILE_TOO_LARGE',
      'Uploaded file exceeds the 10 MB maximum size limit.'
    );
  }

  const bytes = new Uint8Array(await uploadedFile.arrayBuffer());
  let validated: ReturnType<typeof validateUploadedFile>;
  try {
    validated = validateUploadedFile({
      filename: uploadedFile.name || 'attachment',
      declaredMime: uploadedFile.type || '',
      bytes,
    });
  } catch (err) {
    const code = err instanceof ApiHttpError ? err.code : 'VALIDATION_ERROR';
    await recordFailedUploadEvent(env, {
      requestId: row.id,
      requestCode: row.request_code,
      actorPersonId: actor.personId,
      reasonCode: code,
      traceRequestId: ctx.requestId,
    });
    throw err;
  }

  const attachmentId = crypto.randomUUID();
  const objectKey = buildR2ObjectKey(row.id);
  const nowIso = new Date().toISOString();

  try {
    await env.ATTACHMENTS_BUCKET.put(objectKey, bytes, {
      httpMetadata: {
        contentType: validated.mimeType,
        contentDisposition: buildContentDisposition(
          validated.mimeType,
          validated.safeFilename
        ),
      },
      customMetadata: {
        requestId: row.id,
        attachmentId,
      },
    });
  } catch {
    await recordFailedUploadEvent(env, {
      requestId: row.id,
      requestCode: row.request_code,
      actorPersonId: actor.personId,
      reasonCode: 'ATTACHMENT_STORAGE_ERROR',
      traceRequestId: ctx.requestId,
    });
    throw new ApiHttpError(
      502,
      'ATTACHMENT_STORAGE_ERROR',
      'Failed to store uploaded attachment safely.'
    );
  }

  try {
    const insertRes = await env.DB.prepare(
      `INSERT INTO request_attachments (
         id, request_id, uploaded_by_person_id, original_filename, object_key,
         mime_type, file_size, attachment_type, created_at
       )
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
       WHERE (
         SELECT COUNT(*)
         FROM request_attachments
         WHERE request_id = ? AND deleted_at IS NULL
       ) < ?`
    )
      .bind(
        attachmentId,
        row.id,
        actor.personId,
        validated.safeFilename,
        objectKey,
        validated.mimeType,
        validated.fileSize,
        validated.attachmentType,
        nowIso,
        row.id,
        MAX_ATTACHMENTS_PER_REQUEST
      )
      .run();

    if (Number(insertRes.meta?.changes ?? 0) !== 1) {
      await env.ATTACHMENTS_BUCKET.delete(objectKey).catch(() => {});
      await recordFailedUploadEvent(env, {
        requestId: row.id,
        requestCode: row.request_code,
        actorPersonId: actor.personId,
        reasonCode: 'ATTACHMENT_LIMIT_REACHED',
        traceRequestId: ctx.requestId,
      });
      throw new ApiHttpError(
        409,
        'ATTACHMENT_LIMIT_REACHED',
        `A maximum of ${MAX_ATTACHMENTS_PER_REQUEST} active attachments per request is allowed.`
      );
    }

    await env.DB.batch([
      env.DB.prepare(
        `UPDATE requests
         SET attachment_count = (
           SELECT COUNT(*)
           FROM request_attachments
           WHERE request_id = ? AND deleted_at IS NULL
         ),
         updated_at = ?
         WHERE id = ?`
      ).bind(row.id, nowIso, row.id),
      buildEventStatement(env, {
        requestId: row.id,
        actorPersonId: actor.personId,
        eventType: 'ATTACHMENT_UPLOADED',
        toValue: attachmentId,
        metadata: {
          requestCode: row.request_code,
          attachmentId,
          attachmentType: validated.attachmentType,
          mimeType: validated.mimeType,
          fileSize: validated.fileSize,
        },
        traceRequestId: ctx.requestId,
        createdAt: nowIso,
      }),
    ]);
  } catch (err) {
    if (err instanceof ApiHttpError) throw err;
    await env.ATTACHMENTS_BUCKET.delete(objectKey).catch(() => {});
    await recordFailedUploadEvent(env, {
      requestId: row.id,
      requestCode: row.request_code,
      actorPersonId: actor.personId,
      reasonCode: 'ATTACHMENT_METADATA_ERROR',
      traceRequestId: ctx.requestId,
    });
    throw new ApiHttpError(
      500,
      'ATTACHMENT_METADATA_ERROR',
      'Failed to record attachment metadata. Uploaded file was rolled back.'
    );
  }

  await writeAuditLog(env, {
    actorPersonId: actor.personId,
    action: 'service_desk.attachment.uploaded',
    targetKind: 'request',
    targetId: row.id,
    metadata: {
      requestCode: row.request_code,
      attachmentId,
      attachmentType: validated.attachmentType,
      mimeType: validated.mimeType,
      fileSize: validated.fileSize,
    },
    requestId: ctx.requestId,
  });

  const saved = await loadActiveAttachment(env, row.id, attachmentId);
  const attachmentCount = await syncAttachmentCount(env, row.id);

  if (!saved) {
    throw new ApiHttpError(
      500,
      'ATTACHMENT_METADATA_ERROR',
      'Attachment was saved but could not be reloaded.'
    );
  }

  return jsonSuccess(
    {
      attachment: serializeAttachment(saved, access),
      attachmentCount,
    },
    env,
    ctx,
    201
  );
}

export async function handleGetAttachmentFile(
  request: Request,
  env: Env,
  ctx: RequestContext,
  requestId: string,
  attachmentId: string
): Promise<Response> {
  assertMethod(request, ['GET']);
  const actor = await requireAuth(request, env, ctx);
  assertServiceDeskAccess(actor);

  const row = await loadRequestById(env, requestId);
  if (!row) {
    throw new ApiHttpError(404, 'REQUEST_NOT_FOUND', 'Service request not found.');
  }

  const access = await resolveRequestAccess(env, actor, row);
  if (!access.canRead) {
    throw new ApiHttpError(
      403,
      'REQUEST_ACCESS_DENIED',
      'You are not authorized to access attachments for this request.'
    );
  }

  const att = await loadActiveAttachment(env, row.id, attachmentId);
  if (!att) {
    throw new ApiHttpError(404, 'ATTACHMENT_NOT_FOUND', 'Attachment not found.');
  }

  if (!env.ATTACHMENTS_BUCKET) {
    throw new ApiHttpError(
      500,
      'ATTACHMENT_STORAGE_UNAVAILABLE',
      'Private attachment storage binding is not configured.'
    );
  }

  let object: Awaited<ReturnType<Env['ATTACHMENTS_BUCKET']['get']>>;
  try {
    object = await env.ATTACHMENTS_BUCKET.get(att.object_key);
  } catch {
    throw new ApiHttpError(
      502,
      'ATTACHMENT_STORAGE_ERROR',
      'Failed to retrieve attachment from private storage.'
    );
  }

  if (!object || !object.body) {
    throw new ApiHttpError(
      404,
      'ATTACHMENT_OBJECT_MISSING',
      'Attachment binary could not be found in private storage.'
    );
  }

  const forceDownload = ctx.url.searchParams.get('download') === '1';
  const headers = new Headers({
    'content-type': att.mime_type,
    'content-length': String(object.size ?? att.file_size),
    'content-disposition': buildContentDisposition(
      att.mime_type,
      att.original_filename,
      forceDownload
    ),
    'x-content-type-options': 'nosniff',
    'cache-control': 'private, no-store',
    'content-security-policy': "default-src 'none'; sandbox",
    'x-request-id': ctx.requestId,
  });

  return new Response(object.body as unknown as BodyInit, {
    status: 200,
    headers,
  });
}

export async function handleDeleteAttachment(
  request: Request,
  env: Env,
  ctx: RequestContext,
  requestId: string,
  attachmentId: string
): Promise<Response> {
  assertMethod(request, ['DELETE']);
  const actor = await requireAuth(request, env, ctx, { requireCsrf: true });
  assertServiceDeskAccess(actor);

  const row = await loadRequestById(env, requestId);
  if (!row) {
    throw new ApiHttpError(404, 'REQUEST_NOT_FOUND', 'Service request not found.');
  }

  const access = await resolveRequestAccess(env, actor, row);
  if (!access.canRead || !canDeleteAttachment(access)) {
    throw new ApiHttpError(
      403,
      'ATTACHMENT_DELETE_FORBIDDEN',
      'Only management, the request author, or assigned maintenance staff can remove attachments.'
    );
  }

  if (!access.isManager && (row.status === 'CLOSED' || row.status === 'CANCELLED')) {
    throw new ApiHttpError(
      409,
      'REQUEST_FINALIZED',
      'Cannot modify attachments on a closed or cancelled request.'
    );
  }

  const att = await loadActiveAttachment(env, row.id, attachmentId);
  if (!att) {
    throw new ApiHttpError(404, 'ATTACHMENT_NOT_FOUND', 'Attachment not found.');
  }

  if (!env.ATTACHMENTS_BUCKET) {
    throw new ApiHttpError(
      500,
      'ATTACHMENT_STORAGE_UNAVAILABLE',
      'Private attachment storage binding is not configured.'
    );
  }

  const nowIso = new Date().toISOString();
  const markDeleted = await env.DB.prepare(
    `UPDATE request_attachments
     SET deleted_at = ?, deleted_by_person_id = ?
     WHERE id = ? AND request_id = ? AND deleted_at IS NULL`
  )
    .bind(nowIso, actor.personId, att.id, row.id)
    .run();

  if (Number(markDeleted.meta?.changes ?? 0) === 0) {
    throw new ApiHttpError(404, 'ATTACHMENT_NOT_FOUND', 'Attachment not found.');
  }

  try {
    await env.ATTACHMENTS_BUCKET.delete(att.object_key);
  } catch {
    await env.DB.prepare(
      `UPDATE request_attachments
       SET deleted_at = NULL, deleted_by_person_id = NULL
       WHERE id = ? AND request_id = ?`
    )
      .bind(att.id, row.id)
      .run()
      .catch(() => {});

    throw new ApiHttpError(
      502,
      'ATTACHMENT_STORAGE_ERROR',
      'Failed to remove attachment from private storage.'
    );
  }

  await env.DB.batch([
    env.DB.prepare(
      `UPDATE requests
       SET attachment_count = (
         SELECT COUNT(*)
         FROM request_attachments
         WHERE request_id = ? AND deleted_at IS NULL
       ),
       updated_at = ?
       WHERE id = ?`
    ).bind(row.id, nowIso, row.id),
    buildEventStatement(env, {
      requestId: row.id,
      actorPersonId: actor.personId,
      eventType: 'ATTACHMENT_DELETED',
      fromValue: att.id,
      metadata: {
        requestCode: row.request_code,
        attachmentId: att.id,
        attachmentType: att.attachment_type,
      },
      traceRequestId: ctx.requestId,
      createdAt: nowIso,
    }),
  ]);

  await writeAuditLog(env, {
    actorPersonId: actor.personId,
    action: 'service_desk.attachment.deleted',
    targetKind: 'request',
    targetId: row.id,
    metadata: {
      requestCode: row.request_code,
      attachmentId: att.id,
      attachmentType: att.attachment_type,
    },
    requestId: ctx.requestId,
  });

  const attachmentCount = await syncAttachmentCount(env, row.id);
  return jsonSuccess(
    {
      deleted: true,
      attachmentId: att.id,
      attachmentCount,
    },
    env,
    ctx,
    200
  );
}
