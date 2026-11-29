import { jsonError, jsonSuccess } from '../http/response';
import type { Env, RequestContext } from '../types';

interface HealthData {
  status: 'ok' | 'degraded';
  service: string;
  complexId: string;
  complexName: string;
  environment: string;
  defaultTimezone: string;
  supportedLanguages: string[];
  checks: {
    worker: {
      status: 'up';
    };
    d1: {
      status: 'up' | 'down';
      latencyMs: number;
      schemaInitialized: boolean;
      appliedMigrationsCount: number;
      foundationStage: string | null;
    };
  };
}

export async function handleHealthCheck(
  request: Request,
  env: Env,
  ctx: RequestContext
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return jsonError(
      405,
      'METHOD_NOT_ALLOWED',
      `Method ${request.method} is not allowed on /api/v1/health.`,
      env,
      ctx,
      undefined,
      { allow: 'GET, HEAD' }
    );
  }

  const d1Start = Date.now();
  const supportedLanguages = (env.SUPPORTED_LANGUAGES || 'ru,tr,en,uk,fa,bs')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  try {
    if (!env.DB) {
      throw new Error('D1 binding DB is missing');
    }

    const ping = await env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>();
    if (!ping || ping.ok !== 1) {
      throw new Error('D1 ping query returned unexpected result');
    }

    let schemaInitialized = false;
    let appliedMigrationsCount = 0;
    let foundationStage: string | null = null;

    const requiredCoreTables = [
      'system_metadata',
      'people',
      'person_roles',
      'apartments',
      'person_apartments',
    ];

    const tablesResult = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('system_metadata', 'people', 'person_roles', 'apartments', 'person_apartments', 'd1_migrations')"
    ).all<{ name: string }>();

    const tableNames = new Set((tablesResult.results ?? []).map((row) => row.name));
    schemaInitialized = requiredCoreTables.every((t) => tableNames.has(t));

    if (tableNames.has('system_metadata')) {
      const stageRow = await env.DB.prepare(
        "SELECT value FROM system_metadata WHERE key = 'foundation_stage' LIMIT 1"
      ).first<{ value: string }>();
      foundationStage = stageRow?.value ?? null;
    }

    if (tableNames.has('d1_migrations')) {
      const migRow = await env.DB.prepare(
        'SELECT COUNT(*) AS count FROM d1_migrations'
      ).first<{ count: number }>();
      appliedMigrationsCount = Number(migRow?.count ?? 0);
    }

    const latencyMs = Math.max(0, Date.now() - d1Start);

    const data: HealthData = {
      status: 'ok',
      service: 'abr1-portal',
      complexId: env.COMPLEX_ID || 'abr1',
      complexName: env.COMPLEX_NAME || 'Alanya Beach Resort 1',
      environment: env.APP_ENV || 'local',
      defaultTimezone: env.DEFAULT_TIMEZONE || 'Europe/Istanbul',
      supportedLanguages,
      checks: {
        worker: { status: 'up' },
        d1: {
          status: 'up',
          latencyMs,
          schemaInitialized,
          appliedMigrationsCount,
          foundationStage,
        },
      },
    };

    if (request.method === 'HEAD') {
      const res = jsonSuccess(data, env, ctx, 200);
      return new Response(null, { status: res.status, headers: res.headers });
    }

    return jsonSuccess(data, env, ctx, 200);
  } catch (err) {
    const latencyMs = Math.max(0, Date.now() - d1Start);
    console.error('Health check D1 failure', {
      requestId: ctx.requestId,
      error: err instanceof Error ? err.message : String(err),
    });

    return jsonError(
      503,
      'D1_UNAVAILABLE',
      'Database connectivity check failed.',
      env,
      ctx,
      {
        status: 'degraded',
        checks: {
          worker: { status: 'up' },
          d1: { status: 'down', latencyMs },
        },
      }
    );
  }
}
