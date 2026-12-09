import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { argon2id } from 'argon2-wasm-edge';

const STAGING_TARGET = {
  env: 'staging',
  dbName: 'abr1-staging',
  r2BucketName: 'abr1-attachments-staging',
} as const;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ZERO_UUID = '00000000-0000-0000-0000-000000000000';
const LOCAL_DEFAULT_MASTER_EMAIL = 'manager@abr1.local';
const LOCAL_DEFAULT_RESIDENT_EMAIL = 'resident-a20@abr1.local';
const DEFAULT_RESIDENT_NAME = 'ABR1 Test Resident A-20';
const RESIDENT_APARTMENT_ID = 'A-20';

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  const localMask = local.length <= 2 ? `${local[0] ?? '*'}*` : `${local.slice(0, 2)}***`;
  return `${localMask}@${domain}`;
}

const POLICY = {
  memorySize: 19456,
  iterations: 2,
  parallelism: 1,
  hashLength: 32,
  algoVersion: 'argon2id-v1',
};

const COMMON_BLOCKED_PASSWORDS = new Set([
  '1234567890',
  '123456789012',
  'password123',
  'password1234',
  'qwerty12345',
  'abr1-demo-2026',
  'alanya12345',
  'admin123456',
]);

function parseArgs(argv: string[]) {
  const args: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const eqIdx = token.indexOf('=');
    if (eqIdx !== -1) {
      const k = token.slice(2, eqIdx);
      const v = token.slice(eqIdx + 1);
      args[k] = v;
      continue;
    }
    const key = token.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      args[key] = true;
    } else {
      args[key] = next;
      i += 1;
    }
  }
  return args;
}

function sqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function validatePasswordStrength(password: string, email: string): string | null {
  if (password.length < 10 || password.length > 128) {
    return 'Password must be between 10 and 128 characters.';
  }
  const normalized = password.trim().toLowerCase();
  if (COMMON_BLOCKED_PASSWORDS.has(normalized)) {
    return 'Password is too common or blocked. Choose a unique staging password.';
  }
  const localPart = email.trim().toLowerCase().split('@')[0];
  if (localPart && localPart.length >= 4 && normalized.includes(localPart)) {
    return 'Password must not contain the account email identifier.';
  }
  return null;
}

async function hashPasswordArgon2id(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  return argon2id({
    password,
    salt,
    memorySize: POLICY.memorySize,
    iterations: POLICY.iterations,
    parallelism: POLICY.parallelism,
    hashLength: POLICY.hashLength,
    outputType: 'encoded',
  });
}

function buildApartmentsSeedSql(nowIso: string): string {
  const values: string[] = [];
  for (const block of ['A', 'B'] as const) {
    for (let unit = 1; unit <= 20; unit += 1) {
      const id = `${block}-${unit}`;
      const floor = Math.ceil(unit / 4);
      const layout = unit % 3 === 0 ? '1+1' : '2+1';
      values.push(
        `(${sqlString(id)}, ${sqlString(block)}, ${unit}, ${floor}, ${sqlString(layout)}, ${sqlString(nowIso)}, ${sqlString(nowIso)})`
      );
    }
  }
  return `INSERT OR IGNORE INTO apartments (id, block, unit_number, floor, layout, created_at, updated_at)
VALUES
  ${values.join(',\n  ')};`;
}

export function stripJsoncComments(raw: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    const next = raw[i + 1];

    if (inLineComment) {
      if (ch === '\n' || ch === '\r') {
        inLineComment = false;
        out += ch;
      }
      continue;
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 1;
      }
      continue;
    }

    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }

    if (ch === '/' && next === '/') {
      inLineComment = true;
      i += 1;
      continue;
    }

    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 1;
      continue;
    }

    out += ch;
  }

  return out;
}

export function verifyStagingWranglerConfig(
  wranglerPath = path.resolve('wrangler.jsonc'),
  expectedDbId = process.env.ABR1_STAGING_D1_ID?.trim()
): {
  workerName: string;
  dbName: string;
  dbId: string;
  r2BucketName: string;
  appEnv: string;
} {
  if (!fs.existsSync(wranglerPath)) {
    throw new Error(`wrangler.jsonc not found at ${wranglerPath}`);
  }
  const raw = fs.readFileSync(wranglerPath, 'utf8');
  const parsed = JSON.parse(stripJsoncComments(raw)) as {
    env?: {
      staging?: {
        name?: string;
        vars?: { APP_ENV?: string };
        d1_databases?: Array<{ binding?: string; database_name?: string; database_id?: string }>;
        r2_buckets?: Array<{ binding?: string; bucket_name?: string }>;
      };
    };
  };

  const staging = parsed.env?.staging;
  if (!staging) {
    throw new Error('wrangler.jsonc is missing env.staging configuration.');
  }

  const appEnv = staging.vars?.APP_ENV ?? '';
  if (appEnv !== STAGING_TARGET.env) {
    throw new Error(
      `Refusing Staging operation: env.staging.vars.APP_ENV is "${appEnv}", expected "${STAGING_TARGET.env}".`
    );
  }

  const dbBinding = staging.d1_databases?.find(
    (db) => db.database_name === STAGING_TARGET.dbName || db.binding === 'DB'
  );
  if (!dbBinding) {
    throw new Error(`env.staging.d1_databases does not define "${STAGING_TARGET.dbName}".`);
  }
  if (dbBinding.database_name !== STAGING_TARGET.dbName) {
    throw new Error(
      `Refusing Staging operation: env.staging database_name is "${dbBinding.database_name}", expected "${STAGING_TARGET.dbName}".`
    );
  }
  const dbId = (dbBinding.database_id ?? '').trim();
  if (!dbId || dbId.startsWith('REPLACE_WITH_') || dbId === ZERO_UUID || !UUID_REGEX.test(dbId)) {
    throw new Error(
      `Refusing Staging operation: env.staging database_id "${dbBinding.database_id ?? ''}" is not a valid Staging D1 UUID.`
    );
  }
  if (expectedDbId && dbId !== expectedDbId) {
    throw new Error(
      `Refusing Staging operation: env.staging database_id is "${dbId}", expected "${expectedDbId}".`
    );
  }

  const r2Binding = staging.r2_buckets?.find(
    (b) => b.binding === 'ATTACHMENTS_BUCKET' || b.bucket_name === STAGING_TARGET.r2BucketName
  );
  if (r2Binding && r2Binding.bucket_name !== STAGING_TARGET.r2BucketName) {
    throw new Error(
      `Refusing Staging operation: env.staging R2 bucket is "${r2Binding.bucket_name}", expected "${STAGING_TARGET.r2BucketName}".`
    );
  }

  return {
    workerName: staging.name ?? 'abr1-portal-staging',
    dbName: dbBinding.database_name,
    dbId,
    r2BucketName: r2Binding?.bucket_name ?? STAGING_TARGET.r2BucketName,
    appEnv,
  };
}

function getWranglerCliArgsPrefix(): string[] {
  const localWrangler = path.resolve('node_modules/wrangler/bin/wrangler.js');
  if (fs.existsSync(localWrangler)) {
    return [process.execPath, localWrangler];
  }
  return ['npx', 'wrangler'];
}

function runStagingD1QueryJson<T = Record<string, unknown>>(sql: string): T[] {
  const [cmd, ...prefix] = getWranglerCliArgsPrefix();
  const raw = execFileSync(
    cmd,
    [
      ...prefix,
      'd1',
      'execute',
      STAGING_TARGET.dbName,
      '--remote',
      '--env',
      STAGING_TARGET.env,
      '--json',
      '--command',
      sql,
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  );
  const parsed = JSON.parse(raw) as Array<{ results?: T[] }>;
  return parsed[0]?.results ?? [];
}

function verifyRemoteStagingD1Metadata(expectedDbId: string): void {
  const [cmd, ...prefix] = getWranglerCliArgsPrefix();
  const raw = execFileSync(
    cmd,
    [...prefix, 'd1', 'info', STAGING_TARGET.dbName, '--env', STAGING_TARGET.env, '--json'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  );
  const info = JSON.parse(raw) as {
    uuid?: string;
    id?: string;
    database_id?: string;
    name?: string;
  };
  const remoteId = info.uuid || info.database_id || info.id || '';
  if (!remoteId) {
    throw new Error('Remote D1 metadata did not return a database UUID.');
  }
  if (remoteId !== expectedDbId) {
    throw new Error(
      `Remote D1 verification failed: expected ID "${expectedDbId}", got "${remoteId}".`
    );
  }
  if (info.name && info.name !== STAGING_TARGET.dbName) {
    throw new Error(
      `Remote D1 verification failed: expected name "${STAGING_TARGET.dbName}", got "${info.name}".`
    );
  }
}

interface ExistingAccountSnapshot {
  personId: string;
  emailNormalized: string;
  status: string;
  hasPassword: boolean;
  roles: string[];
  apartments: Array<{ apartmentId: string; relationshipType: string; canViewFinances: boolean }>;
}

function inspectStagingAccount(emailNormalized: string): ExistingAccountSnapshot | null {
  const people = runStagingD1QueryJson<{
    id: string;
    email_normalized: string;
    status: string;
    has_password: number;
  }>(
    `SELECT id, email_normalized, status, CASE WHEN password_hash IS NOT NULL AND TRIM(password_hash) != '' THEN 1 ELSE 0 END AS has_password
     FROM people
     WHERE email_normalized = ${sqlString(emailNormalized)};`
  );

  if (people.length === 0) return null;
  if (people.length > 1) {
    throw new Error(`Integrity violation: multiple rows found in Staging for ${emailNormalized}`);
  }

  const p = people[0];
  const roles = runStagingD1QueryJson<{ role: string }>(
    `SELECT role FROM person_roles WHERE person_id = ${sqlString(p.id)} AND is_active = 1 AND revoked_at IS NULL;`
  ).map((r) => r.role);

  const apartments = runStagingD1QueryJson<{
    apartment_id: string;
    relationship_type: string;
    can_view_finances: number;
  }>(
    `SELECT apartment_id, relationship_type, can_view_finances
     FROM person_apartments
     WHERE person_id = ${sqlString(p.id)} AND is_active = 1;`
  ).map((a) => ({
    apartmentId: a.apartment_id,
    relationshipType: a.relationship_type,
    canViewFinances: a.can_view_finances === 1,
  }));

  return {
    personId: p.id,
    emailNormalized: p.email_normalized,
    status: p.status,
    hasPassword: p.has_password === 1,
    roles,
    apartments,
  };
}

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(new Error('Non-interactive shell: set password environment variables instead.'));
      return;
    }

    const stdin = process.stdin;
    const stdout = process.stdout;
    stdout.write(question);

    let value = '';
    const wasRaw = stdin.isRaw;
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    const cleanup = () => {
      stdin.removeListener('data', onData);
      stdin.setRawMode?.(Boolean(wasRaw));
      stdin.pause();
    };

    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          cleanup();
          stdout.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          cleanup();
          stdout.write('\n');
          reject(new Error('Aborted by user.'));
          return;
        }
        if (ch === '\u007f' || ch === '\b') {
          if (value.length > 0) value = value.slice(0, -1);
          continue;
        }
        value += ch;
      }
    };

    stdin.on('data', onData);
  });
}

async function resolvePasswordForAccount(params: {
  label: string;
  email: string;
  envNames: string[];
  cliPassword?: string;
  required: boolean;
}): Promise<string | null> {
  let raw = params.cliPassword;
  if (!raw) {
    for (const envName of params.envNames) {
      if (process.env[envName]) {
        raw = process.env[envName];
        break;
      }
    }
  }
  if (!raw && params.required) {
    if (process.stdin.isTTY) {
      raw = await promptHidden(`Enter password for ${params.label} (${params.email}): `);
    }
  }
  if (!raw) {
    if (params.required) {
      throw new Error(
        `Missing password for ${params.label} (${params.email}). Set ${params.envNames.join(' or ')} or run interactively.`
      );
    }
    return null;
  }

  const strengthErr = validatePasswordStrength(raw, params.email);
  if (strengthErr) {
    throw new Error(`Invalid password for ${params.label} (${params.email}): ${strengthErr}`);
  }
  return raw;
}

export interface BootstrapSqlOptions {
  masterEmailRaw: string;
  masterName: string;
  masterPasswordHash: string | null;
  residentEmailRaw: string;
  residentName: string;
  residentPasswordHash: string | null;
  residentApartmentId: string;
  preserveExistingPasswords: boolean;
  sourceTag: string;
}

export function buildBootstrapSql(opts: BootstrapSqlOptions): string {
  const masterNormalized = opts.masterEmailRaw.trim().toLowerCase();
  const residentNormalized = opts.residentEmailRaw.trim().toLowerCase();
  const nowIso = new Date().toISOString();
  const masterPersonId = `per_${randomUUID().replace(/-/g, '')}`;
  const residentPersonId = `per_${randomUUID().replace(/-/g, '')}`;
  const reqId = `cli_${createHash('sha256')
    .update(nowIso + masterNormalized + residentNormalized)
    .digest('hex')
    .slice(0, 12)}`;

  const masterHashExpr = opts.masterPasswordHash ? sqlString(opts.masterPasswordHash) : 'NULL';
  const residentHashExpr = opts.residentPasswordHash ? sqlString(opts.residentPasswordHash) : 'NULL';

  const masterPasswordUpdateSql = opts.preserveExistingPasswords
    ? `password_hash = CASE
    WHEN people.password_hash IS NOT NULL AND TRIM(people.password_hash) != '' THEN people.password_hash
    ELSE COALESCE(excluded.password_hash, people.password_hash)
  END,
  password_algo_version = CASE
    WHEN people.password_hash IS NOT NULL AND TRIM(people.password_hash) != '' THEN people.password_algo_version
    ELSE COALESCE(excluded.password_algo_version, people.password_algo_version)
  END,
  password_updated_at = CASE
    WHEN people.password_hash IS NOT NULL AND TRIM(people.password_hash) != '' THEN people.password_updated_at
    ELSE COALESCE(excluded.password_updated_at, people.password_updated_at)
  END,`
    : `password_hash = COALESCE(excluded.password_hash, people.password_hash),
  password_algo_version = COALESCE(excluded.password_algo_version, people.password_algo_version),
  password_updated_at = COALESCE(excluded.password_updated_at, people.password_updated_at),`;

  const residentPasswordUpdateSql = masterPasswordUpdateSql;

  return `-- Idempotent ABR1 accounts & apartments bootstrap generated at ${nowIso}
-- Never contains plaintext passwords (Argon2id PHC hashes only).

${buildApartmentsSeedSql(nowIso)}

-- 1. Master Account (${masterNormalized}) — preserve identity, existing apartments & password unless missing/explicit reset
INSERT INTO people (
  id, email, email_normalized, legal_original_name, preferred_language,
  status, password_hash, password_algo_version, password_updated_at,
  failed_login_count, locked_until, created_at, updated_at
)
VALUES (
  ${sqlString(masterPersonId)},
  ${sqlString(opts.masterEmailRaw)},
  ${sqlString(masterNormalized)},
  ${sqlString(opts.masterName)},
  'ru',
  'active',
  ${masterHashExpr},
  ${opts.masterPasswordHash ? sqlString(POLICY.algoVersion) : 'NULL'},
  ${opts.masterPasswordHash ? sqlString(nowIso) : 'NULL'},
  0,
  NULL,
  ${sqlString(nowIso)},
  ${sqlString(nowIso)}
)
ON CONFLICT(email_normalized) DO UPDATE SET
  status = 'active',
  ${masterPasswordUpdateSql}
  failed_login_count = 0,
  locked_until = NULL,
  updated_at = excluded.updated_at;

INSERT INTO person_roles (id, person_id, role, is_active, granted_at, revoked_at)
SELECT ${sqlString(`rol_${randomUUID().replace(/-/g, '')}`)}, id, 'MANAGER', 1, ${sqlString(nowIso)}, NULL
FROM people
WHERE email_normalized = ${sqlString(masterNormalized)}
ON CONFLICT(person_id, role) DO UPDATE SET
  is_active = 1,
  revoked_at = NULL;

INSERT INTO audit_log (id, actor_person_id, action, target_kind, target_id, metadata_json, request_id, created_at)
SELECT
  ${sqlString(`aud_${randomUUID().replace(/-/g, '')}`)},
  id,
  'bootstrap.master.verified',
  'person',
  id,
  ${sqlString(JSON.stringify({ source: opts.sourceTag }))},
  ${sqlString(reqId)},
  ${sqlString(nowIso)}
FROM people
WHERE email_normalized = ${sqlString(masterNormalized)};

-- 2. Test Resident Account (${residentNormalized}) — strictly TENANT_RESIDENT linked to ${opts.residentApartmentId} with can_view_finances=0
INSERT INTO people (
  id, email, email_normalized, legal_original_name, preferred_language,
  status, password_hash, password_algo_version, password_updated_at,
  failed_login_count, locked_until, created_at, updated_at
)
VALUES (
  ${sqlString(residentPersonId)},
  ${sqlString(opts.residentEmailRaw)},
  ${sqlString(residentNormalized)},
  ${sqlString(opts.residentName)},
  'ru',
  'active',
  ${residentHashExpr},
  ${opts.residentPasswordHash ? sqlString(POLICY.algoVersion) : 'NULL'},
  ${opts.residentPasswordHash ? sqlString(nowIso) : 'NULL'},
  0,
  NULL,
  ${sqlString(nowIso)},
  ${sqlString(nowIso)}
)
ON CONFLICT(email_normalized) DO UPDATE SET
  status = 'active',
  ${residentPasswordUpdateSql}
  failed_login_count = 0,
  locked_until = NULL,
  updated_at = excluded.updated_at;

UPDATE person_roles
SET is_active = 0, revoked_at = ${sqlString(nowIso)}
WHERE person_id = (SELECT id FROM people WHERE email_normalized = ${sqlString(residentNormalized)})
  AND role != 'TENANT_RESIDENT'
  AND is_active = 1;

INSERT INTO person_roles (id, person_id, role, is_active, granted_at, revoked_at)
SELECT ${sqlString(`rol_${randomUUID().replace(/-/g, '')}`)}, id, 'TENANT_RESIDENT', 1, ${sqlString(nowIso)}, NULL
FROM people
WHERE email_normalized = ${sqlString(residentNormalized)}
ON CONFLICT(person_id, role) DO UPDATE SET
  is_active = 1,
  revoked_at = NULL;

UPDATE person_apartments
SET is_active = 0, can_view_finances = 0, valid_to = ${sqlString(nowIso)}, updated_at = ${sqlString(nowIso)}
WHERE person_id = (SELECT id FROM people WHERE email_normalized = ${sqlString(residentNormalized)})
  AND (apartment_id != ${sqlString(opts.residentApartmentId)} OR relationship_type != 'tenant')
  AND is_active = 1;

INSERT INTO person_apartments (
  id, person_id, apartment_id, relationship_type, is_primary_contact,
  can_view_finances, finance_access_granted_by, finance_access_granted_at,
  is_active, valid_from, valid_to, created_at, updated_at
)
SELECT
  ${sqlString(`pa_${randomUUID().replace(/-/g, '')}`)},
  id,
  ${sqlString(opts.residentApartmentId)},
  'tenant',
  1,
  0,
  NULL,
  NULL,
  1,
  ${sqlString(nowIso)},
  NULL,
  ${sqlString(nowIso)},
  ${sqlString(nowIso)}
FROM people
WHERE email_normalized = ${sqlString(residentNormalized)}
ON CONFLICT(person_id, apartment_id, relationship_type) WHERE is_active = 1 DO UPDATE SET
  is_primary_contact = 1,
  can_view_finances = 0,
  finance_access_granted_by = NULL,
  finance_access_granted_at = NULL,
  is_active = 1,
  valid_to = NULL,
  updated_at = excluded.updated_at;

INSERT INTO audit_log (id, actor_person_id, action, target_kind, target_id, metadata_json, request_id, created_at)
SELECT
  ${sqlString(`aud_${randomUUID().replace(/-/g, '')}`)},
  id,
  'bootstrap.test_resident.verified',
  'person',
  id,
  ${sqlString(JSON.stringify({ source: opts.sourceTag, apartmentId: opts.residentApartmentId, canViewFinances: false }))},
  ${sqlString(reqId)},
  ${sqlString(nowIso)}
FROM people
WHERE email_normalized = ${sqlString(residentNormalized)};
`;
}

function assertNotProductionRequested(args: Record<string, string | boolean>): void {
  const envArg = typeof args.env === 'string' ? args.env.trim().toLowerCase() : '';
  const dbArg = typeof args.db === 'string' ? args.db.trim().toLowerCase() : '';
  if (
    args.production === true ||
    args['apply-production'] === true ||
    envArg === 'production' ||
    envArg === 'prod' ||
    dbArg.includes('production') ||
    dbArg.includes('prod')
  ) {
    throw new Error('SECURITY BLOCK: Production target is strictly prohibited in this script.');
  }
}

async function runStagingInspectAndMaybeApply(args: Record<string, string | boolean>): Promise<void> {
  const inspectOnly = args['inspect-staging'] === true;
  const applyStaging = args['apply-staging'] === true;
  const resetExistingPasswords = args['reset-existing-passwords'] === true;

  if (args['apply-local'] === true || args['persist-to'] || args['sql-out']) {
    throw new Error('Staging mode cannot be combined with --apply-local, --persist-to, or --sql-out.');
  }
  if (typeof args.env === 'string' && args.env !== STAGING_TARGET.env) {
    throw new Error(`Staging mode requires --env ${STAGING_TARGET.env}.`);
  }
  if (typeof args.db === 'string' && args.db !== STAGING_TARGET.dbName) {
    throw new Error(`Staging mode requires --db ${STAGING_TARGET.dbName}.`);
  }
  if (typeof args['master-password'] === 'string' || typeof args['resident-password'] === 'string') {
    throw new Error(
      'SECURITY BLOCK: Do not pass Staging passwords via CLI flags. Use ABR1_STAGING_MASTER_PASSWORD / ABR1_STAGING_RESIDENT_PASSWORD env vars or hidden interactive prompts.'
    );
  }

  const masterEmail = (
    typeof args['master-email'] === 'string'
      ? args['master-email']
      : process.env.ABR1_STAGING_MASTER_EMAIL ?? ''
  ).trim();
  const residentEmail = (
    typeof args['resident-email'] === 'string'
      ? args['resident-email']
      : process.env.ABR1_STAGING_RESIDENT_EMAIL ?? ''
  ).trim();
  const residentName = (
    typeof args['resident-name'] === 'string'
      ? args['resident-name']
      : process.env.ABR1_STAGING_RESIDENT_NAME ?? DEFAULT_RESIDENT_NAME
  ).trim();

  if (!masterEmail || !residentEmail) {
    throw new Error(
      'Staging mode requires ABR1_STAGING_MASTER_EMAIL and ABR1_STAGING_RESIDENT_EMAIL (or --master-email and --resident-email).'
    );
  }
  if (masterEmail.toLowerCase() === residentEmail.toLowerCase()) {
    throw new Error('Staging Master and Resident accounts must use distinct email addresses.');
  }

  const cfg = verifyStagingWranglerConfig();
  console.log(
    `Verified wrangler.jsonc Staging target: worker=${cfg.workerName}, db=${cfg.dbName}, r2=${cfg.r2BucketName}, env=${cfg.appEnv}.`
  );

  verifyRemoteStagingD1Metadata(cfg.dbId);
  console.log(`Verified remote Cloudflare D1 target "${STAGING_TARGET.dbName}".`);

  const migCountRows = runStagingD1QueryJson<{ count: number }>('SELECT COUNT(*) AS count FROM d1_migrations;');
  const migCount = Number(migCountRows[0]?.count ?? 0);
  if (migCount < 5) {
    throw new Error(`Expected >= 5 applied D1 migrations in Staging, found ${migCount}.`);
  }
  console.log(`Staging D1 schema check passed (${migCount} applied migrations).`);

  const beforeMaster = inspectStagingAccount(masterEmail.toLowerCase());
  const beforeResident = inspectStagingAccount(residentEmail.toLowerCase());

  console.log('Pre-provisioning Staging account state (no secrets or raw emails printed):');
  console.log(
    JSON.stringify(
      {
        master: beforeMaster
          ? { ...beforeMaster, emailNormalized: maskEmail(beforeMaster.emailNormalized) }
          : { emailNormalized: maskEmail(masterEmail.toLowerCase()), exists: false },
        resident: beforeResident
          ? { ...beforeResident, emailNormalized: maskEmail(beforeResident.emailNormalized) }
          : { emailNormalized: maskEmail(residentEmail.toLowerCase()), exists: false },
      },
      null,
      2
    )
  );

  if (inspectOnly && !applyStaging) {
    return;
  }

  const masterNeedsPassword = !beforeMaster?.hasPassword || resetExistingPasswords;
  const residentNeedsPassword = !beforeResident?.hasPassword || resetExistingPasswords;

  const masterPassword = await resolvePasswordForAccount({
    label: 'Staging Master (MANAGER)',
    email: masterEmail,
    envNames: ['ABR1_STAGING_MASTER_PASSWORD', 'ABR1_MASTER_PASSWORD'],
    required: masterNeedsPassword,
  });

  const residentPassword = await resolvePasswordForAccount({
    label: 'Staging Resident (A-20)',
    email: residentEmail,
    envNames: ['ABR1_STAGING_RESIDENT_PASSWORD', 'ABR1_RESIDENT_A20_PASSWORD'],
    required: residentNeedsPassword,
  });

  if (masterPassword && residentPassword && masterPassword === residentPassword) {
    throw new Error('Master and Resident Staging accounts must use distinct passwords.');
  }

  const [masterHash, residentHash] = await Promise.all([
    masterPassword ? hashPasswordArgon2id(masterPassword) : Promise.resolve(null),
    residentPassword ? hashPasswordArgon2id(residentPassword) : Promise.resolve(null),
  ]);

  const sql = buildBootstrapSql({
    masterEmailRaw: masterEmail,
    masterName: 'ABR1 Master Manager',
    masterPasswordHash: masterHash,
    residentEmailRaw: residentEmail,
    residentName,
    residentPasswordHash: residentHash,
    residentApartmentId: RESIDENT_APARTMENT_ID,
    preserveExistingPasswords: !resetExistingPasswords,
    sourceTag: 'cli_bootstrap_staging_accounts',
  });

  const tmpFile = path.join(os.tmpdir(), `abr1-staging-accounts-${Date.now()}-${process.pid}.sql`);
  fs.writeFileSync(tmpFile, sql, { encoding: 'utf8', mode: 0o600 });
  try {
    const [cmd, ...prefix] = getWranglerCliArgsPrefix();
    execFileSync(
      cmd,
      [
        ...prefix,
        'd1',
        'execute',
        STAGING_TARGET.dbName,
        '--remote',
        '--env',
        STAGING_TARGET.env,
        '--yes',
        '--file',
        tmpFile,
      ],
      { stdio: 'inherit' }
    );
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }

  const afterMaster = inspectStagingAccount(masterEmail.toLowerCase());
  const afterResident = inspectStagingAccount(residentEmail.toLowerCase());
  console.log('Post-provisioning Staging verification:');
  console.log(
    JSON.stringify(
      {
        master: afterMaster
          ? { ...afterMaster, emailNormalized: maskEmail(afterMaster.emailNormalized) }
          : null,
        resident: afterResident
          ? { ...afterResident, emailNormalized: maskEmail(afterResident.emailNormalized) }
          : null,
      },
      null,
      2
    )
  );

  if (!afterMaster || afterMaster.status !== 'active' || !afterMaster.roles.includes('MANAGER') || !afterMaster.hasPassword) {
    throw new Error('Post-provisioning verification failed for Master account in Staging.');
  }
  if (
    !afterResident ||
    afterResident.status !== 'active' ||
    afterResident.roles.length !== 1 ||
    afterResident.roles[0] !== 'TENANT_RESIDENT' ||
    afterResident.apartments.length !== 1 ||
    afterResident.apartments[0].apartmentId !== RESIDENT_APARTMENT_ID ||
    afterResident.apartments[0].relationshipType !== 'tenant' ||
    afterResident.apartments[0].canViewFinances !== false ||
    !afterResident.hasPassword
  ) {
    throw new Error('Post-provisioning verification failed for Resident A-20 account in Staging.');
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  assertNotProductionRequested(args);

  if (args['apply-staging'] === true || args['inspect-staging'] === true) {
    await runStagingInspectAndMaybeApply(args);
    return;
  }

  const masterEmailRaw =
    typeof args['master-email'] === 'string'
      ? args['master-email'].trim()
      : (process.env.ABR1_MASTER_EMAIL ?? LOCAL_DEFAULT_MASTER_EMAIL).trim();
  const masterName =
    typeof args['master-name'] === 'string' ? args['master-name'].trim() : 'ABR1 Master Manager';
  const masterPassword =
    typeof args['master-password'] === 'string'
      ? args['master-password']
      : process.env.ABR1_MASTER_PASSWORD ?? '';

  const residentEmailRaw =
    typeof args['resident-email'] === 'string'
      ? args['resident-email'].trim()
      : (process.env.ABR1_RESIDENT_EMAIL ?? LOCAL_DEFAULT_RESIDENT_EMAIL).trim();
  const residentName =
    typeof args['resident-name'] === 'string' ? args['resident-name'].trim() : DEFAULT_RESIDENT_NAME;
  const residentPassword =
    typeof args['resident-password'] === 'string'
      ? args['resident-password']
      : process.env.ABR1_RESIDENT_A20_PASSWORD ?? '';
  const residentApartmentId =
    typeof args['resident-apartment'] === 'string'
      ? args['resident-apartment'].trim()
      : RESIDENT_APARTMENT_ID;

  const applyLocal = args['apply-local'] === true;
  const dbName = typeof args.db === 'string' ? args.db : 'abr1-local';
  const persistTo = typeof args['persist-to'] === 'string' ? args['persist-to'] : '';
  const sqlOut = typeof args['sql-out'] === 'string' ? args['sql-out'] : '';
  const preserveExistingPasswords = args['preserve-existing-passwords'] === true;

  if (!masterPassword || !residentPassword) {
    console.error(
      'Usage:\n' +
        '  Local:   tsx scripts/bootstrap-dev-accounts.ts --master-password <pwd> --resident-password <pwd> [--apply-local] [--db abr1-local]\n' +
        '  Staging: ABR1_STAGING_MASTER_PASSWORD=... ABR1_STAGING_RESIDENT_PASSWORD=... tsx scripts/bootstrap-dev-accounts.ts --apply-staging [--reset-existing-passwords]\n' +
        '  Inspect: tsx scripts/bootstrap-dev-accounts.ts --inspect-staging'
    );
    process.exit(1);
  }

  const masterNormalized = masterEmailRaw.toLowerCase();
  const residentNormalized = residentEmailRaw.toLowerCase();
  if (masterNormalized === residentNormalized) {
    console.error('Error: Master and test resident accounts must use distinct emails.');
    process.exit(1);
  }

  for (const [label, pwd, email] of [
    ['Master', masterPassword, masterNormalized],
    ['Resident', residentPassword, residentNormalized],
  ] as const) {
    const err = validatePasswordStrength(pwd, email);
    if (err) {
      console.error(`Error (${label}): ${err}`);
      process.exit(1);
    }
  }

  const [masterHash, residentHash] = await Promise.all([
    hashPasswordArgon2id(masterPassword),
    hashPasswordArgon2id(residentPassword),
  ]);

  const sql = buildBootstrapSql({
    masterEmailRaw,
    masterName,
    masterPasswordHash: masterHash,
    residentEmailRaw,
    residentName,
    residentPasswordHash: residentHash,
    residentApartmentId,
    preserveExistingPasswords,
    sourceTag: 'cli_bootstrap_dev_accounts',
  });

  if (sqlOut) {
    fs.writeFileSync(sqlOut, sql, { encoding: 'utf8', mode: 0o600 });
    console.log(`Generated dev accounts SQL at ${sqlOut}.`);
  }

  if (applyLocal) {
    const tmpFile = path.join(os.tmpdir(), `abr1-dev-accounts-${Date.now()}.sql`);
    fs.writeFileSync(tmpFile, sql, { encoding: 'utf8', mode: 0o600 });
    try {
      const [cmd, ...prefix] = getWranglerCliArgsPrefix();
      const cmdArgs = [...prefix, 'd1', 'execute', dbName, '--local'];
      if (persistTo) {
        cmdArgs.push('--persist-to', persistTo);
      }
      cmdArgs.push('--file', tmpFile);
      execFileSync(cmd, cmdArgs, { stdio: 'inherit' });
      console.log(
        `Provisioned Master (${masterNormalized}) and Resident ${residentApartmentId} (${residentNormalized}) in "${dbName}".`
      );
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  } else if (!sqlOut) {
    process.stdout.write(sql);
  }
}

const isDirectEntry =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectEntry) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
