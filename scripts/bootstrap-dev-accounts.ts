import { createHash, randomUUID } from 'node:crypto';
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

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const masterEmailRaw =
    typeof args['master-email'] === 'string' ? args['master-email'].trim() : 'bobgameak@gmail.com';
  const masterName =
    typeof args['master-name'] === 'string' ? args['master-name'].trim() : 'ABR1 Master Manager';
  const masterPassword =
    typeof args['master-password'] === 'string'
      ? args['master-password']
      : process.env.ABR1_MASTER_PASSWORD ?? '';

  const residentEmailRaw =
    typeof args['resident-email'] === 'string'
      ? args['resident-email'].trim()
      : 'volodya.litvinov.89@bk.ru';
  const residentName =
    typeof args['resident-name'] === 'string' ? args['resident-name'].trim() : 'Volodymyr Litvinov';
  const residentPassword =
    typeof args['resident-password'] === 'string'
      ? args['resident-password']
      : process.env.ABR1_RESIDENT_A20_PASSWORD ?? '';
  const residentApartmentId =
    typeof args['resident-apartment'] === 'string' ? args['resident-apartment'].trim() : 'A-20';

  const applyLocal = args['apply-local'] === true;
  const dbName = typeof args.db === 'string' ? args.db : 'abr1-local';
  const persistTo = typeof args['persist-to'] === 'string' ? args['persist-to'] : '';
  const sqlOut = typeof args['sql-out'] === 'string' ? args['sql-out'] : '';

  if (!masterPassword || !residentPassword) {
    console.error(
      'Usage: tsx scripts/bootstrap-dev-accounts.ts --master-password <pwd> --resident-password <pwd> [--apply-local] [--db abr1-local]'
    );
    process.exit(1);
  }

  for (const pwd of [masterPassword, residentPassword]) {
    if (pwd.length < 10 || pwd.length > 128) {
      console.error('Error: Passwords must be between 10 and 128 characters.');
      process.exit(1);
    }
  }

  const masterNormalized = masterEmailRaw.toLowerCase();
  const residentNormalized = residentEmailRaw.toLowerCase();
  if (masterNormalized === residentNormalized) {
    console.error('Error: Master and test resident accounts must use distinct emails.');
    process.exit(1);
  }

  const [masterHash, residentHash] = await Promise.all([
    hashPasswordArgon2id(masterPassword),
    hashPasswordArgon2id(residentPassword),
  ]);

  const nowIso = new Date().toISOString();
  const masterPersonId = `per_${randomUUID().replace(/-/g, '')}`;
  const residentPersonId = `per_${randomUUID().replace(/-/g, '')}`;
  const reqId = `cli_${createHash('sha256').update(nowIso + masterNormalized + residentNormalized).digest('hex').slice(0, 12)}`;

  const sql = `-- Idempotent ABR1 development accounts & apartments bootstrap generated at ${nowIso}
-- Never contains plaintext passwords (Argon2id PHC hashes only).

${buildApartmentsSeedSql(nowIso)}

-- 1. Master Account (${masterNormalized}) — preserve identity & existing relationships
INSERT INTO people (
  id, email, email_normalized, legal_original_name, preferred_language,
  status, password_hash, password_algo_version, password_updated_at,
  failed_login_count, locked_until, created_at, updated_at
)
VALUES (
  ${sqlString(masterPersonId)},
  ${sqlString(masterEmailRaw)},
  ${sqlString(masterNormalized)},
  ${sqlString(masterName)},
  'ru',
  'active',
  ${sqlString(masterHash)},
  ${sqlString(POLICY.algoVersion)},
  ${sqlString(nowIso)},
  0,
  NULL,
  ${sqlString(nowIso)},
  ${sqlString(nowIso)}
)
ON CONFLICT(email_normalized) DO UPDATE SET
  status = 'active',
  password_hash = excluded.password_hash,
  password_algo_version = excluded.password_algo_version,
  password_updated_at = excluded.password_updated_at,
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
  '{"source":"cli_bootstrap_dev_accounts"}',
  ${sqlString(reqId)},
  ${sqlString(nowIso)}
FROM people
WHERE email_normalized = ${sqlString(masterNormalized)};

-- 2. Test Resident Account (${residentNormalized}) — strictly TENANT_RESIDENT linked to ${residentApartmentId} with can_view_finances=0
INSERT INTO people (
  id, email, email_normalized, legal_original_name, preferred_language,
  status, password_hash, password_algo_version, password_updated_at,
  failed_login_count, locked_until, created_at, updated_at
)
VALUES (
  ${sqlString(residentPersonId)},
  ${sqlString(residentEmailRaw)},
  ${sqlString(residentNormalized)},
  ${sqlString(residentName)},
  'ru',
  'active',
  ${sqlString(residentHash)},
  ${sqlString(POLICY.algoVersion)},
  ${sqlString(nowIso)},
  0,
  NULL,
  ${sqlString(nowIso)},
  ${sqlString(nowIso)}
)
ON CONFLICT(email_normalized) DO UPDATE SET
  status = 'active',
  password_hash = excluded.password_hash,
  password_algo_version = excluded.password_algo_version,
  password_updated_at = excluded.password_updated_at,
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
  AND apartment_id != ${sqlString(residentApartmentId)}
  AND is_active = 1;

INSERT INTO person_apartments (
  id, person_id, apartment_id, relationship_type, is_primary_contact,
  can_view_finances, finance_access_granted_by, finance_access_granted_at,
  is_active, valid_from, valid_to, created_at, updated_at
)
SELECT
  ${sqlString(`pa_${randomUUID().replace(/-/g, '')}`)},
  id,
  ${sqlString(residentApartmentId)},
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
ON CONFLICT(person_id, apartment_id, relationship_type) DO UPDATE SET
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
  '{"source":"cli_bootstrap_dev_accounts","apartmentId":"A-20","canViewFinances":false}',
  ${sqlString(reqId)},
  ${sqlString(nowIso)}
FROM people
WHERE email_normalized = ${sqlString(residentNormalized)};
`;

  if (sqlOut) {
    fs.writeFileSync(sqlOut, sql, { encoding: 'utf8', mode: 0o600 });
    console.log(`Generated dev accounts SQL at ${sqlOut}.`);
  }

  if (applyLocal) {
    const tmpFile = path.join(os.tmpdir(), `abr1-dev-accounts-${Date.now()}.sql`);
    fs.writeFileSync(tmpFile, sql, { encoding: 'utf8', mode: 0o600 });
    try {
      const cmdArgs = ['wrangler', 'd1', 'execute', dbName, '--local'];
      if (persistTo) {
        cmdArgs.push('--persist-to', persistTo);
      }
      cmdArgs.push('--file', tmpFile);
      execFileSync('npx', cmdArgs, { stdio: 'inherit' });
      console.log(`Provisioned Master (${masterNormalized}) and Resident A-20 (${residentNormalized}) in "${dbName}".`);
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  } else if (!sqlOut) {
    process.stdout.write(sql);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
