import { randomUUID, createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { argon2id } from 'argon2-wasm-edge';

const POLICY = {
  memorySize: 19456,
  iterations: 2,
  parallelism: 1,
  hashLength: 32,
  algoVersion: 'argon2id-v1',
};

function parseArgs(argv: string[]) {
  const args: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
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

export async function hashPasswordArgon2id(password: string): Promise<string> {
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

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const emailRaw = typeof args.email === 'string' ? args.email.trim() : '';
  const name = typeof args.name === 'string' ? args.name.trim() : '';
  const lang = typeof args.lang === 'string' ? args.lang.trim() : 'en';
  const password =
    typeof args.password === 'string'
      ? args.password
      : process.env.ABR1_BOOTSTRAP_PASSWORD ?? '';
  const applyLocal = args['apply-local'] === true;
  const dbName = typeof args.db === 'string' ? args.db : 'abr1-local';
  const sqlOut = typeof args['sql-out'] === 'string' ? args['sql-out'] : '';

  if (!emailRaw || !name || !password) {
    console.error(
      'Usage: tsx scripts/bootstrap-manager.ts --email <email> --name "<Full Name>" [--lang ru|tr|en|uk|fa|bs] [--password "<min 10 chars>" | env ABR1_BOOTSTRAP_PASSWORD] [--apply-local] [--db abr1-local] [--sql-out path.sql]'
    );
    process.exit(1);
  }

  if (password.length < 10 || password.length > 128) {
    console.error('Error: Password must be between 10 and 128 characters.');
    process.exit(1);
  }

  if (!['ru', 'tr', 'en', 'uk', 'fa', 'bs'].includes(lang)) {
    console.error('Error: --lang must be one of ru, tr, en, uk, fa, bs.');
    process.exit(1);
  }

  const emailNormalized = emailRaw.toLowerCase();
  const hash = await hashPasswordArgon2id(password);
  const nowIso = new Date().toISOString();
  const personId = `per_${randomUUID().replace(/-/g, '')}`;
  const roleId = `rol_${randomUUID().replace(/-/g, '')}`;
  const auditId = `aud_${randomUUID().replace(/-/g, '')}`;
  const reqId = `cli_${createHash('sha256').update(nowIso + emailNormalized).digest('hex').slice(0, 12)}`;

  const sql = `-- Idempotent initial MANAGER bootstrap generated at ${nowIso}
INSERT INTO people (
  id, email, email_normalized, legal_original_name, preferred_language,
  status, password_hash, password_algo_version, password_updated_at,
  failed_login_count, locked_until, created_at, updated_at
)
VALUES (
  ${sqlString(personId)},
  ${sqlString(emailRaw)},
  ${sqlString(emailNormalized)},
  ${sqlString(name)},
  ${sqlString(lang)},
  'active',
  ${sqlString(hash)},
  ${sqlString(POLICY.algoVersion)},
  ${sqlString(nowIso)},
  0,
  NULL,
  ${sqlString(nowIso)},
  ${sqlString(nowIso)}
)
ON CONFLICT(email_normalized) DO UPDATE SET
  legal_original_name = excluded.legal_original_name,
  preferred_language = excluded.preferred_language,
  status = 'active',
  password_hash = excluded.password_hash,
  password_algo_version = excluded.password_algo_version,
  password_updated_at = excluded.password_updated_at,
  failed_login_count = 0,
  locked_until = NULL,
  updated_at = excluded.updated_at;

INSERT OR IGNORE INTO person_roles (id, person_id, role, is_active, granted_at)
SELECT ${sqlString(roleId)}, id, 'MANAGER', 1, ${sqlString(nowIso)}
FROM people
WHERE email_normalized = ${sqlString(emailNormalized)};

INSERT INTO audit_log (id, actor_person_id, action, target_kind, target_id, metadata_json, request_id, created_at)
SELECT
  ${sqlString(auditId)},
  id,
  'bootstrap.manager.created',
  'person',
  id,
  '{"source":"cli_bootstrap"}',
  ${sqlString(reqId)},
  ${sqlString(nowIso)}
FROM people
WHERE email_normalized = ${sqlString(emailNormalized)};
`;

  if (sqlOut) {
    fs.writeFileSync(sqlOut, sql, { encoding: 'utf8', mode: 0o600 });
    console.log(`Generated bootstrap SQL at ${sqlOut} (contains Argon2id hash, not plaintext password).`);
  }

  if (applyLocal) {
    const tmpFile = path.join(os.tmpdir(), `abr1-bootstrap-${Date.now()}.sql`);
    fs.writeFileSync(tmpFile, sql, { encoding: 'utf8', mode: 0o600 });
    try {
      execFileSync('npx', ['wrangler', 'd1', 'execute', dbName, '--local', '--file', tmpFile], {
        stdio: 'inherit',
      });
      console.log(`Bootstrapped MANAGER account (${emailNormalized}) in local D1 database "${dbName}".`);
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  } else if (!sqlOut) {
    process.stdout.write(sql);
  }
}

const isDirectEntry =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isDirectEntry) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
