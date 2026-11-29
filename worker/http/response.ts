import type {
  ApiErrorEnvelope,
  ApiMeta,
  ApiSuccessEnvelope,
  AppEnvironment,
  Env,
  RequestContext,
} from '../types';

export class ApiHttpError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Record<string, unknown>;
  public readonly headers?: Record<string, string>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
    headers?: Record<string, string>
  ) {
    super(message);
    this.name = 'ApiHttpError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.headers = headers;
  }
}

function normalizeEnv(value: string | undefined): AppEnvironment {
  if (value === 'staging' || value === 'production' || value === 'local') {
    return value;
  }
  return 'local';
}

export function buildApiMeta(env: Partial<Env>, ctx: RequestContext): ApiMeta {
  return {
    requestId: ctx.requestId,
    timestamp: new Date().toISOString(),
    apiVersion: env.API_VERSION || 'v1',
    environment: normalizeEnv(env.APP_ENV),
  };
}

function baseApiHeaders(requestId: string, extra?: Record<string, string>): Headers {
  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'x-request-id': requestId,
  });

  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      headers.set(k, v);
    }
  }

  return headers;
}

export function jsonSuccess<T>(
  data: T,
  env: Partial<Env>,
  ctx: RequestContext,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  const payload: ApiSuccessEnvelope<T> = {
    ok: true,
    data,
    meta: buildApiMeta(env, ctx),
  };

  return new Response(JSON.stringify(payload), {
    status,
    headers: baseApiHeaders(ctx.requestId, extraHeaders),
  });
}

export function jsonError(
  status: number,
  code: string,
  message: string,
  env: Partial<Env>,
  ctx: RequestContext,
  details?: Record<string, unknown>,
  extraHeaders?: Record<string, string>
): Response {
  const payload: ApiErrorEnvelope = {
    ok: false,
    error: {
      code,
      message,
      ...(details ? { details } : {}),
    },
    meta: buildApiMeta(env, ctx),
  };

  return new Response(JSON.stringify(payload), {
    status,
    headers: baseApiHeaders(ctx.requestId, extraHeaders),
  });
}

export function toErrorResponse(
  err: unknown,
  env: Partial<Env>,
  ctx: RequestContext
): Response {
  if (err instanceof ApiHttpError) {
    return jsonError(
      err.status,
      err.code,
      err.message,
      env,
      ctx,
      err.details,
      err.headers
    );
  }

  console.error('Unhandled API error', {
    requestId: ctx.requestId,
    path: ctx.url.pathname,
    error: err instanceof Error ? err.message : String(err),
  });

  return jsonError(
    500,
    'INTERNAL_SERVER_ERROR',
    'An unexpected internal error occurred.',
    env,
    ctx
  );
}
