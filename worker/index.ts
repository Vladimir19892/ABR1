import type { ExportedHandler } from '@cloudflare/workers-types';
import { jsonError, toErrorResponse } from './http/response';
import { routeApiV1 } from './routes/apiV1';
import type { Env, RequestContext } from './types';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const ctx: RequestContext = {
      requestId: crypto.randomUUID(),
      startedAtMs: Date.now(),
      url,
    };

    if (url.pathname === '/api/v1' || url.pathname.startsWith('/api/v1/')) {
      try {
        return await routeApiV1(request, env, ctx);
      } catch (err) {
        return toErrorResponse(err, env, ctx);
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
