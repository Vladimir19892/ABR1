import type { D1PreparedStatement } from '@cloudflare/workers-types';
import type { Env } from '../types';

export interface AuditInput {
  actorPersonId: string | null;
  action: string;
  targetKind: string;
  targetId: string;
  metadata?: Record<string, unknown>;
  requestId: string;
  createdAt?: string;
}

export interface AuditGuardCondition {
  conditionSql: string;
  bindings: unknown[];
}

const REDACTED_KEYS = new Set([
  'password',
  'currentPassword',
  'newPassword',
  'passwordHash',
  'password_hash',
  'token',
  'rawToken',
  'tokenHash',
  'token_hash',
  'csrfToken',
  'cookie',
  'authorization',
]);

function sanitizeMetadata(input?: Record<string, unknown>): Record<string, unknown> {
  if (!input) return {};
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (REDACTED_KEYS.has(k)) continue;
    clean[k] = v;
  }
  return clean;
}

export function prepareAuditLogStatement(
  env: Env,
  entry: AuditInput,
  guard?: AuditGuardCondition
): D1PreparedStatement {
  const id = crypto.randomUUID();
  const now = entry.createdAt ?? new Date().toISOString();
  const safeMeta = JSON.stringify(sanitizeMetadata(entry.metadata));

  if (guard) {
    return env.DB.prepare(
      `INSERT INTO audit_log (id, actor_person_id, action, target_kind, target_id, metadata_json, request_id, created_at)
       VALUES (?, ?, ?, ?, CASE WHEN (${guard.conditionSql}) THEN ? ELSE NULL END, ?, ?, ?)`
    ).bind(
      id,
      entry.actorPersonId,
      entry.action,
      entry.targetKind,
      ...guard.bindings,
      entry.targetId,
      safeMeta,
      entry.requestId,
      now
    );
  }

  return env.DB.prepare(
    `INSERT INTO audit_log (id, actor_person_id, action, target_kind, target_id, metadata_json, request_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    id,
    entry.actorPersonId,
    entry.action,
    entry.targetKind,
    entry.targetId,
    safeMeta,
    entry.requestId,
    now
  );
}

export async function writeAuditLog(env: Env, entry: AuditInput): Promise<void> {
  await prepareAuditLogStatement(env, entry).run();
}
