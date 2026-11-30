import type { ExportedHandler } from '@cloudflare/workers-types';
import { jsonError, toErrorResponse } from './http/response';
import { routeApiV1 } from './routes/apiV1';
import { getAllowedCorsOrigin } from './security/session';
import type { Env, RequestContext } from './types';

function appendVaryOrigin(headers: Headers): void {
  const existing = headers.get('vary');
  if (!existing) {
    headers.set('vary', 'Origin');
    return;
  }
  const tokens = existing.split(',').map((t) => t.trim().toLowerCase());
  if (!tokens.includes('origin')) {
    headers.append('vary', 'Origin');
  }
}

function applyCorsHeaders(response: Response, request: Request, env: Env): Response {
  const allowedOrigin = getAllowedCorsOrigin(request, env);
  if (!allowedOrigin) {
    return response;
  }

  const headers = new Headers(response.headers);
  headers.set('access-control-allow-origin', allowedOrigin);
  headers.set('access-control-allow-credentials', 'true');
  headers.set(
    'access-control-allow-headers',
    'Content-Type, X-CSRF-Token, Authorization, X-Client-Platform, Accept'
  );
  headers.set('access-control-allow-methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  headers.set('access-control-expose-headers', 'Content-Disposition, X-Request-Id');
  appendVaryOrigin(headers);

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const ctx: RequestContext = {
      requestId: crypto.randomUUID(),
      startedAtMs: Date.now(),
      url,
    };

    if (url.pathname === '/api/v1' || url.pathname.startsWith('/api/v1/')) {
      if (request.method === 'OPTIONS') {
        const origin = request.headers.get('origin')?.trim();
        const allowedOrigin = getAllowedCorsOrigin(request, env);
        if (origin && !allowedOrigin) {
          return jsonError(
            403,
            'ORIGIN_NOT_ALLOWED',
            'Cross-origin preflight request rejected.',
            env,
            ctx
          );
        }
        const headers = new Headers({
          'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
          'access-control-allow-headers':
            'Content-Type, X-CSRF-Token, Authorization, X-Client-Platform, Accept',
          'access-control-max-age': '86400',
          'x-request-id': ctx.requestId,
        });
        if (allowedOrigin) {
          headers.set('access-control-allow-origin', allowedOrigin);
          headers.set('access-control-allow-credentials', 'true');
          appendVaryOrigin(headers);
        }
        return new Response(null, { status: 204, headers });
      }

      try {
        const res = await routeApiV1(request, env, ctx);
        return applyCorsHeaders(res, request, env);
      } catch (err) {
        return applyCorsHeaders(toErrorResponse(err, env, ctx), request, env);
      }
    }

    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return jsonError(
        404,
        'API_VERSION_NOT_FOUND',
        `Unsupported API path ${url.pathname}. Use /api/v1/*.`,
        env,
        ctx
      );
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Static assets binding ASSETS is not configured.', {
      status: 500,
    });
  },
} satisfies ExportedHandler<Env>;
