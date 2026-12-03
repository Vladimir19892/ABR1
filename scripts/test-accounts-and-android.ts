import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { argon2id } from 'argon2-wasm-edge';
import { resolveApiUrl } from '../src/services/apiClient';
import { buildSetSessionCookie } from '../worker/security/session';
import { verifyStagingWranglerConfig } from './bootstrap-dev-accounts';
import { verifyStagingAccountsAgainstUrl } from './verify-staging-accounts';

const WRANGLER_BIN = path.resolve('node_modules/wrangler/bin/wrangler.js');
let BASE_URL = 'http://127.0.0.1:8794';
let PERSIST_DIR = '';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

function randomSecret(prefix: string): string {
  return `${prefix}-${randomBytes(12).toString('base64url')}`;
}

function sqlStr(val: string): string {
  return `'${val.replace(/'/g, "''")}'`;
}

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (addr && typeof addr === 'object') {
        const port = addr.port;
        srv.close(() => resolve(port));
      } else {
        srv.close(() => reject(new Error('Failed to get free port')));
      }
    });
  });
}

async function killProcessTree(proc: ChildProcess): Promise<void> {
  if (!proc.pid) return;
  try {
    process.kill(-proc.pid, 'SIGTERM');
  } catch {
    try {
      proc.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
  await new Promise((r) => setTimeout(r, 350));
  try {
    process.kill(-proc.pid, 'SIGKILL');
  } catch {
    try {
      if (!proc.killed) proc.kill('SIGKILL');
    } catch {
      // ignore
    }
  }
}

function runD1Sql(sql: string): void {
  const tmpFile = path.join(os.tmpdir(), `abr1-acct-${Date.now()}-${randomBytes(4).toString('hex')}.sql`);
  fs.writeFileSync(tmpFile, sql, { encoding: 'utf8', mode: 0o600 });
  try {
    execFileSync(
      process.execPath,
      [WRANGLER_BIN, 'd1', 'execute', 'abr1-local', '--local', '--persist-to', PERSIST_DIR, '--file', tmpFile],
      { stdio: 'pipe' }
    );
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
}

function queryD1Json<T = Record<string, unknown>>(sql: string): T[] {
  const raw = execFileSync(
    process.execPath,
    [WRANGLER_BIN, 'd1', 'execute', 'abr1-local', '--local', '--persist-to', PERSIST_DIR, '--json', '--command', sql],
    { encoding: 'utf8' }
  );
  const parsed = JSON.parse(raw) as Array<{ results?: T[] }>;
  return parsed[0]?.results ?? [];
}

function resetCleanMigrations(): void {
  if (PERSIST_DIR) {
    fs.rmSync(PERSIST_DIR, { recursive: true, force: true });
  }
  PERSIST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'abr1-acct-android-persist-'));
  execFileSync(
    process.execPath,
    [WRANGLER_BIN, 'd1', 'migrations', 'apply', 'abr1-local', '--local', '--persist-to', PERSIST_DIR],
    { input: 'y\n', stdio: 'pipe' }
  );
}

function extractSessionCookie(setCookieHeader: string | null): string {
  assert(setCookieHeader, 'Expected Set-Cookie header');
  const match = setCookieHeader.match(/((?:__Host-)?abr1_session=[^;]+)/);
  assert(match, `Missing session cookie in Set-Cookie: ${setCookieHeader}`);
  return match[1];
}

async function apiCall<T = unknown>(
  pathname: string,
  options: {
    method?: string;
    body?: unknown;
    cookie?: string;
    bearerToken?: string;
    csrfToken?: string;
    origin?: string;
    extraHeaders?: Record<string, string>;
  } = {}
): Promise<{
  status: number;
  headers: Headers;
  json: { ok: boolean; data?: T; error?: { code: string; message: string; details?: unknown } };
}> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(options.extraHeaders ?? {}),
  };
  if (options.cookie) headers.Cookie = options.cookie;
  if (options.bearerToken) headers.Authorization = `Bearer ${options.bearerToken}`;
  if (options.csrfToken) headers['X-CSRF-Token'] = options.csrfToken;
  if (options.origin) headers.Origin = options.origin;
  else if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) headers.Origin = BASE_URL;

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${BASE_URL}${pathname}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let json: { ok: boolean; data?: T; error?: { code: string; message: string; details?: unknown } };
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`Expected JSON from ${method} ${pathname} (${res.status}), got: ${text.slice(0, 200)}`);
  }
  return { status: res.status, headers: res.headers, json };
}

async function waitForServerReady(url = BASE_URL): Promise<void> {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${url}/api/v1/health`);
      if (res.ok) return;
    } catch {
      // keep polling
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error('Timed out waiting for wrangler dev server at ' + url);
}

async function makeHash(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  return argon2id({
    password,
    salt,
    memorySize: 19456,
    iterations: 2,
    parallelism: 1,
    hashLength: 32,
    outputType: 'encoded',
  });
}

function runUnitChecks() {
  console.log('\n--- 1. Unit Checks: API URL Resolution, Cookies & Release Marker ---');
  assert(resolveApiUrl('/api/v1/auth/login', '/api/v1') === '/api/v1/auth/login', 'Web default relative base failed');
  assert(
    resolveApiUrl('/api/v1/auth/login', 'https://abr1-portal-production.example.workers.dev/api/v1') ===
      'https://abr1-portal-production.example.workers.dev/api/v1/auth/login',
    'Absolute API base ending with /api/v1 duplicated prefix'
  );
  assert(
    resolveApiUrl('/api/v1/requests/123/attachments', 'https://abr1-portal-staging.example.workers.dev/') ===
      'https://abr1-portal-staging.example.workers.dev/api/v1/requests/123/attachments',
    'Absolute worker root URL resolution failed'
  );

  const webProdReq = new Request('https://abr1.example/api/v1/auth/login', {
    method: 'POST',
    headers: { Origin: 'https://abr1.example' },
  });
  const webProdCookie = buildSetSessionCookie(webProdReq, { APP_ENV: 'production' }, 'tok123', 3600);
  assert(webProdCookie.includes('SameSite=Lax'), 'Same-origin web production must keep SameSite=Lax');

  const apkProdReq = new Request('https://abr1.example/api/v1/auth/login', {
    method: 'POST',
    headers: { Origin: 'https://localhost', 'X-Client-Platform': 'android-apk' },
  });
  const apkProdCookie = buildSetSessionCookie(apkProdReq, { APP_ENV: 'production' }, 'tok123', 3600);
  assert(
    apkProdCookie.includes('SameSite=None') && apkProdCookie.includes('Secure') && apkProdCookie.includes('Partitioned'),
    `Cross-origin APK production cookie must include SameSite=None; Secure; Partitioned, got: ${apkProdCookie}`
  );

  for (const file of [
    'worker/security/devMasterEmergency.ts',
    'worker/routes/apiV1.ts',
    'worker/types.ts',
    '.dev.vars.example',
  ]) {
    const content = fs.readFileSync(path.resolve(file), 'utf8');
    assert(
      content.includes('TEMPORARY_DEV_ONLY_REMOVE_BEFORE_RELEASE'),
      `Missing TEMPORARY_DEV_ONLY_REMOVE_BEFORE_RELEASE marker in ${file}`
    );
  }

  // Staging wrangler config guard & Production rejection checks
  const tmpWranglerDir = fs.mkdtempSync(path.join(os.tmpdir(), 'abr1-wrangler-check-'));
  try {
    const validWranglerPath = path.join(tmpWranglerDir, 'wrangler.valid.jsonc');
    fs.writeFileSync(
      validWranglerPath,
      `{
        // JSONC comment with https://example.com URL inside comment
        "env": {
          "staging": {
            "name": "abr1-portal-staging",
            "vars": { "APP_ENV": "staging" },
            "d1_databases": [{ "binding": "DB", "database_name": "abr1-staging", "database_id": "2478e584-b990-401a-a640-80f4a2a6e47a" }]
          }
        }
      }`
    );
    const verified = verifyStagingWranglerConfig(validWranglerPath);
    assert(
      verified.dbId === '2478e584-b990-401a-a640-80f4a2a6e47a' && verified.dbName === 'abr1-staging',
      'Valid staging wrangler config check failed'
    );

    const wrongIdPath = path.join(tmpWranglerDir, 'wrangler.wrong.jsonc');
    fs.writeFileSync(
      wrongIdPath,
      JSON.stringify({
        env: {
          staging: {
            vars: { APP_ENV: 'staging' },
            d1_databases: [{ binding: 'DB', database_name: 'abr1-staging', database_id: 'WRONG-ID' }],
          },
        },
      })
    );
    let wrongIdRejected = false;
    try {
      verifyStagingWranglerConfig(wrongIdPath);
    } catch {
      wrongIdRejected = true;
    }
    assert(wrongIdRejected, 'Mismatched Staging D1 database_id must be rejected');
  } finally {
    fs.rmSync(tmpWranglerDir, { recursive: true, force: true });
  }

  let prodBlocked = false;
  try {
    execFileSync('npx', ['tsx', 'scripts/bootstrap-dev-accounts.ts', '--apply-staging', '--env', 'production'], {
      stdio: 'pipe',
    });
  } catch {
    prodBlocked = true;
  }
  assert(prodBlocked, 'bootstrap-dev-accounts must reject --env production');
  console.log('Unit checks PASSED.');
}

async function runIntegrationSuite() {
  console.log('\n--- 2. Master Account, Resident A-20, Emergency Access & Android APK Integration Suite ---');
  resetCleanMigrations();

  const masterPass = randomSecret('MasterDev');
  const residentA20Pass = randomSecret('ResA20');
  const secondMgrPass = randomSecret('MgrTwo');
  const otherResPass = randomSecret('OtherB3');
  const staffPass = randomSecret('Staff');
  const acctPass = randomSecret('Acct');
  const emergencyKey = randomBytes(24).toString('hex');

  // Seed via bootstrap-dev-accounts CLI script into isolated PERSIST_DIR
  execFileSync(
    'npx',
    [
      'tsx',
      'scripts/bootstrap-dev-accounts.ts',
      '--master-email',
      'bobgameak@gmail.com',
      '--master-password',
      masterPass,
      '--resident-email',
      'volodya.litvinov.89@bk.ru',
      '--resident-password',
      residentA20Pass,
      '--apply-local',
      '--persist-to',
      PERSIST_DIR,
    ],
    { stdio: 'pipe' }
  );

  // Re-run bootstrap to verify idempotency and zero duplicates
  execFileSync(
    'npx',
    [
      'tsx',
      'scripts/bootstrap-dev-accounts.ts',
      '--master-email',
      'bobgameak@gmail.com',
      '--master-password',
      masterPass,
      '--resident-email',
      'volodya.litvinov.89@bk.ru',
      '--resident-password',
      residentA20Pass,
      '--apply-local',
      '--persist-to',
      PERSIST_DIR,
    ],
    { stdio: 'pipe' }
  );

  const [secondMgrId, otherResId, staffId, acctId] = [
    `per_${randomUUID().replace(/-/g, '')}`,
    `per_${randomUUID().replace(/-/g, '')}`,
    `per_${randomUUID().replace(/-/g, '')}`,
    `per_${randomUUID().replace(/-/g, '')}`,
  ];
  const [hMgr2, hOther, hStaff, hAcct] = await Promise.all([
    makeHash(secondMgrPass),
    makeHash(otherResPass),
    makeHash(staffPass),
    makeHash(acctPass),
  ]);
  const nowIso = new Date().toISOString();
  runD1Sql(`
    INSERT INTO people (id, email, email_normalized, legal_original_name, preferred_language, status, password_hash, password_algo_version, password_updated_at, failed_login_count, created_at, updated_at)
    VALUES
      (${sqlStr(secondMgrId)}, 'mgr2@abr1.test', 'mgr2@abr1.test', 'Second Manager', 'en', 'active', ${sqlStr(hMgr2)}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(otherResId)}, 'otherb3@abr1.test', 'otherb3@abr1.test', 'Other Resident B3', 'en', 'active', ${sqlStr(hOther)}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(staffId)}, 'staff@abr1.test', 'staff@abr1.test', 'Tech Staff', 'tr', 'active', ${sqlStr(hStaff)}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(acctId)}, 'acct@abr1.test', 'acct@abr1.test', 'Finance Accountant', 'tr', 'active', ${sqlStr(hAcct)}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)});

    INSERT INTO person_roles (id, person_id, role, is_active, granted_at) VALUES
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(secondMgrId)}, 'MANAGER', 1, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(otherResId)}, 'PROPERTY_OWNER', 1, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(staffId)}, 'MAINTENANCE_STAFF', 1, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(acctId)}, 'ACCOUNTANT', 1, ${sqlStr(nowIso)});

    INSERT INTO person_apartments (id, person_id, apartment_id, relationship_type, is_primary_contact, can_view_finances, is_active, valid_from, created_at, updated_at)
    VALUES
      (${sqlStr(`pa_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(otherResId)}, 'B-3', 'owner', 1, 1, 1, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}, ${sqlStr(nowIso)});
  `);

  // Verify DB invariants: no duplicates, exact roles & A-20 link
  const masterRows = queryD1Json<{ id: string; status: string }>(
    "SELECT id, status FROM people WHERE email_normalized = 'bobgameak@gmail.com'"
  );
  assert(masterRows.length === 1 && masterRows[0].status === 'active', 'Master account must exist once and be active');
  const masterId = masterRows[0].id;

  const resRows = queryD1Json<{ id: string; status: string }>(
    "SELECT id, status FROM people WHERE email_normalized = 'volodya.litvinov.89@bk.ru'"
  );
  assert(resRows.length === 1 && resRows[0].status === 'active', 'Resident A20 account must exist once and be active');
  const residentA20Id = resRows[0].id;

  const resApts = queryD1Json<{ apartment_id: string; can_view_finances: number }>(
    `SELECT apartment_id, can_view_finances FROM person_apartments WHERE person_id = ${sqlStr(residentA20Id)} AND is_active = 1`
  );
  assert(
    resApts.length === 1 && resApts[0].apartment_id === 'A-20' && resApts[0].can_view_finances === 0,
    'Resident A20 must be linked strictly to A-20 with can_view_finances = 0'
  );

  // Start isolated Worker (local env with DEV_MASTER_EMERGENCY_KEY binding)
  const port = await getFreePort();
  BASE_URL = `http://127.0.0.1:${port}`;
  const workerLogs: string[] = [];
  const workerProc = spawn(
    process.execPath,
    [
      WRANGLER_BIN,
      'dev',
      '--local',
      '--port',
      String(port),
      '--ip',
      '127.0.0.1',
      '--persist-to',
      PERSIST_DIR,
      '--var',
      `DEV_MASTER_EMERGENCY_KEY:${emergencyKey}`,
      '--show-interactive-dev-session=false',
    ],
    { detached: true, stdio: ['ignore', 'pipe', 'pipe'] }
  );
  workerProc.stdout?.on('data', (c) => workerLogs.push(String(c)));
  workerProc.stderr?.on('data', (c) => workerLogs.push(String(c)));

  try {
    await waitForServerReady();

    // 2.1 Web login for Master Account
    const wrongMaster = await apiCall('/api/v1/auth/login', {
      method: 'POST',
      body: { identifier: 'bobgameak@gmail.com', password: 'WrongPassword123', rememberMe: false },
    });
    assert(wrongMaster.status === 401, 'Wrong master password must fail with 401');

    const masterLogin = await apiCall<{
      authenticated: boolean;
      csrfToken: string;
      sessionToken?: string;
      user: { email: string; roles: string[]; apartments: unknown[] };
    }>('/api/v1/auth/login', {
      method: 'POST',
      body: { identifier: 'bobgameak@gmail.com', password: masterPass, rememberMe: true },
    });
    assert(masterLogin.status === 200 && masterLogin.json.data?.authenticated, 'Master web login failed');
    assert(!masterLogin.json.data?.sessionToken, 'Web login must NOT expose raw sessionToken in JSON');
    assert(masterLogin.json.data!.user.roles.includes('MANAGER'), 'Master must hold MANAGER role');
    let masterCookie = extractSessionCookie(masterLogin.headers.get('set-cookie'));
    let masterCsrf = masterLogin.json.data!.csrfToken;

    // Master legitimate management functions
    assert((await apiCall('/api/v1/admin/people', { cookie: masterCookie })).status === 200, 'Master must list people');
    assert((await apiCall('/api/v1/admin/audit-log', { cookie: masterCookie })).status === 200, 'Master must read audit log');
    assert((await apiCall('/api/v1/service-desk/staff', { cookie: masterCookie })).status === 200, 'Master must list staff');
    assert((await apiCall('/api/v1/requests', { cookie: masterCookie })).status === 200, 'Master must list requests');
    assert((await apiCall('/api/v1/apartments/A-20/access', { cookie: masterCookie })).status === 200, 'Master must check apartment access');

    // Verify Master Account cannot be demoted even by another MANAGER
    const mgr2Login = await apiCall<{ csrfToken: string }>('/api/v1/auth/login', {
      method: 'POST',
      body: { identifier: 'mgr2@abr1.test', password: secondMgrPass, rememberMe: false },
    });
    const mgr2Cookie = extractSessionCookie(mgr2Login.headers.get('set-cookie'));
    const mgr2Csrf = mgr2Login.json.data!.csrfToken;
    const demoteMaster = await apiCall(`/api/v1/admin/people/${masterId}/roles`, {
      method: 'PUT',
      cookie: mgr2Cookie,
      csrfToken: mgr2Csrf,
      body: { roles: ['TENANT_RESIDENT'] },
    });
    assert(
      demoteMaster.status === 409 && demoteMaster.json.error?.code === 'CANNOT_DEMOTE_PROTECTED_MASTER',
      `Protected Master Account must reject demotion, got ${demoteMaster.status}`
    );

    // Other resident creates a private request in B-3
    const otherLogin = await apiCall<{ csrfToken: string }>('/api/v1/auth/login', {
      method: 'POST',
      body: { identifier: 'otherb3@abr1.test', password: otherResPass, rememberMe: false },
    });
    const otherCookie = extractSessionCookie(otherLogin.headers.get('set-cookie'));
    const otherCsrf = otherLogin.json.data!.csrfToken;
    const b3Req = await apiCall<{ request: { id: string } }>('/api/v1/requests', {
      method: 'POST',
      cookie: otherCookie,
      csrfToken: otherCsrf,
      body: {
        scopeType: 'apartment',
        apartmentId: 'B-3',
        category: 'plumbing',
        title: 'Private B-3 issue',
        description: 'Should never be visible to A-20 resident',
      },
    });
    assert(b3Req.status === 201, 'B-3 owner should create private request');
    const b3ReqId = b3Req.json.data!.request.id;

    // Master adds internal note & assigns staff on B-3 request
    assert(
      (
        await apiCall(`/api/v1/requests/${b3ReqId}/internal-notes`, {
          method: 'POST',
          cookie: masterCookie,
          csrfToken: masterCsrf,
          body: { note: 'Confidential management inspection note' },
        })
      ).status === 201,
      'Master must create internal notes'
    );
    assert(
      (
        await apiCall(`/api/v1/requests/${b3ReqId}/assign`, {
          method: 'POST',
          cookie: masterCookie,
          csrfToken: masterCsrf,
          body: { assignedPersonId: staffId },
        })
      ).status === 200,
      'Master must assign request'
    );

    // Master logout & revocation check
    const masterLogout = await apiCall('/api/v1/auth/logout', {
      method: 'POST',
      cookie: masterCookie,
      csrfToken: masterCsrf,
      body: {},
    });
    assert(masterLogout.status === 200, 'Master logout must succeed');
    assert((await apiCall('/api/v1/me', { cookie: masterCookie })).status === 401, 'Revoked master cookie must return 401');

    // 2.2 Resident A-20 tests (strict isolation)
    const resLogin = await apiCall<{
      authenticated: boolean;
      csrfToken: string;
      user: { roles: string[]; apartments: Array<{ apartmentId: string; canViewFinances: boolean }> };
    }>('/api/v1/auth/login', {
      method: 'POST',
      body: { identifier: 'volodya.litvinov.89@bk.ru', password: residentA20Pass, rememberMe: false },
    });
    assert(resLogin.status === 200 && resLogin.json.data?.authenticated, 'Resident A20 login failed');
    assert(
      resLogin.json.data!.user.roles.length === 1 && resLogin.json.data!.user.roles[0] === 'TENANT_RESIDENT',
      'Resident A20 must hold ONLY TENANT_RESIDENT role'
    );
    assert(
      resLogin.json.data!.user.apartments.length === 1 &&
        resLogin.json.data!.user.apartments[0].apartmentId === 'A-20' &&
        resLogin.json.data!.user.apartments[0].canViewFinances === false,
      'Resident A20 must see ONLY apartment A-20 with canViewFinances=false'
    );
    const resCookie = extractSessionCookie(resLogin.headers.get('set-cookie'));
    const resCsrf = resLogin.json.data!.csrfToken;

    // Allowed checks for A-20
    const a20Access = await apiCall<{ access: { canViewFinances: boolean } }>('/api/v1/apartments/A-20/access', {
      cookie: resCookie,
    });
    assert(a20Access.status === 200 && a20Access.json.data?.access.canViewFinances === false, 'A-20 access must succeed without finance permission');

    const a20Req = await apiCall<{ request: { id: string } }>('/api/v1/requests', {
      method: 'POST',
      cookie: resCookie,
      csrfToken: resCsrf,
      body: {
        scopeType: 'apartment',
        apartmentId: 'A-20',
        category: 'electrical',
        title: 'A-20 balcony light',
        description: 'Need check on balcony light switch',
      },
    });
    assert(a20Req.status === 201, 'Resident A20 must create Service Desk request for A-20');
    const a20ReqId = a20Req.json.data!.request.id;
    assert((await apiCall(`/api/v1/requests/${a20ReqId}`, { cookie: resCookie })).status === 200, 'Resident A20 must view own request');
    assert((await apiCall('/api/v1/service-desk/feed', { cookie: resCookie })).status === 200, 'Resident A20 must view operational feed');

    // Denied checks for A-20
    assert((await apiCall('/api/v1/apartments/A-20/finance-permissions', { cookie: resCookie })).status === 403, 'Resident A20 must be denied finance records');
    assert((await apiCall('/api/v1/apartments/A-8/access', { cookie: resCookie })).status === 403, 'Resident A20 must be denied A-8');
    assert((await apiCall('/api/v1/apartments/B-3/access', { cookie: resCookie })).status === 403, 'Resident A20 must be denied B-3');
    assert((await apiCall(`/api/v1/requests/${b3ReqId}`, { cookie: resCookie })).status === 403, 'Resident A20 must be denied B-3 private request');
    assert((await apiCall(`/api/v1/requests/${a20ReqId}/internal-notes`, { cookie: resCookie })).status === 403, 'Resident A20 must be denied internal notes');
    assert((await apiCall('/api/v1/admin/people', { cookie: resCookie })).status === 403, 'Resident A20 must be denied admin/people');
    assert((await apiCall('/api/v1/admin/audit-log', { cookie: resCookie })).status === 403, 'Resident A20 must be denied audit log');
    assert((await apiCall('/api/v1/service-desk/staff', { cookie: resCookie })).status === 403, 'Resident A20 must be denied staff directory');
    assert(
      (
        await apiCall(`/api/v1/requests/${a20ReqId}/assign`, {
          method: 'POST',
          cookie: resCookie,
          csrfToken: resCsrf,
          body: { assignedPersonId: staffId },
        })
      ).status === 403,
      'Resident A20 must be denied request assignment'
    );
    assert(
      (
        await apiCall(`/api/v1/requests/${a20ReqId}/participants`, {
          method: 'POST',
          cookie: resCookie,
          csrfToken: resCsrf,
          body: { personId: otherResId },
        })
      ).status === 403,
      'Resident A20 must be denied participant management'
    );
    assert(
      (
        await apiCall(`/api/v1/admin/people/${residentA20Id}/roles`, {
          method: 'PUT',
          cookie: resCookie,
          csrfToken: resCsrf,
          body: { roles: ['MANAGER'] },
        })
      ).status === 403,
      'Resident A20 must not elevate own roles'
    );
    assert(
      (
        await apiCall(`/api/v1/admin/people/${residentA20Id}/apartments`, {
          method: 'POST',
          cookie: resCookie,
          csrfToken: resCsrf,
          body: { apartmentId: 'B-3', relationshipType: 'tenant' },
        })
      ).status === 403,
      'Resident A20 must not link self to other apartments'
    );

    // CSRF missing must fail on resident mutation
    assert(
      (
        await apiCall('/api/v1/requests', {
          method: 'POST',
          cookie: resCookie,
          body: { scopeType: 'common_area', block: 'COMMON', locationArea: 'pool', category: 'pool', title: 'No CSRF', description: 'Should fail' },
        })
      ).status === 403,
      'Missing CSRF token must be rejected'
    );

    assert(
      (await apiCall('/api/v1/auth/logout', { method: 'POST', cookie: resCookie, csrfToken: resCsrf, body: {} })).status === 200,
      'Resident A20 logout must succeed'
    );
    assert((await apiCall('/api/v1/me', { cookie: resCookie })).status === 401, 'Logged-out resident cookie must return 401');

    // 2.3 Temporary Emergency Access tests (TEMPORARY_DEV_ONLY_REMOVE_BEFORE_RELEASE)
    assert(
      (
        await apiCall('/api/v1/auth/dev-master-emergency', {
          method: 'POST',
          body: { identifier: 'volodya.litvinov.89@bk.ru', emergencyKey },
        })
      ).status === 403,
      'Emergency access must reject TENANT_RESIDENT'
    );
    assert(
      (
        await apiCall('/api/v1/auth/dev-master-emergency', {
          method: 'POST',
          body: { identifier: 'acct@abr1.test', emergencyKey },
        })
      ).status === 403,
      'Emergency access must reject ACCOUNTANT'
    );
    assert(
      (
        await apiCall('/api/v1/auth/dev-master-emergency', {
          method: 'POST',
          body: { identifier: 'bobgameak@gmail.com', emergencyKey: 'wrong-key-value-123456' },
        })
      ).status === 403,
      'Emergency access must reject invalid key'
    );

    const emergencyLogin = await apiCall<{ authenticated: boolean; csrfToken: string; user: { roles: string[] } }>(
      '/api/v1/auth/dev-master-emergency',
      {
        method: 'POST',
        body: { identifier: 'bobgameak@gmail.com', emergencyKey, rememberMe: false },
      }
    );
    assert(emergencyLogin.status === 200 && emergencyLogin.json.data?.authenticated, 'Emergency access must work for Master in local dev');
    assert(emergencyLogin.json.data!.user.roles.includes('MANAGER'), 'Emergency session must load Master MANAGER role');
    const emgCookie = extractSessionCookie(emergencyLogin.headers.get('set-cookie'));
    const emgCsrf = emergencyLogin.json.data!.csrfToken;

    // CSRF still enforced on emergency session
    assert(
      (await apiCall('/api/v1/auth/logout', { method: 'POST', cookie: emgCookie, body: {} })).status === 403,
      'Emergency session must still require CSRF on mutations'
    );
    assert(
      (await apiCall('/api/v1/auth/logout', { method: 'POST', cookie: emgCookie, csrfToken: emgCsrf, body: {} })).status === 200,
      'Emergency session logout with CSRF must succeed'
    );

    // Verify emergency access does NOT expose secrets in logs or audit_log
    const emergencyAudits = queryD1Json<{ metadata_json: string }>(
      "SELECT metadata_json FROM audit_log WHERE action LIKE 'auth.dev_master_emergency.%'"
    );
    assert(emergencyAudits.length >= 2, 'Expected emergency access audit entries');
    for (const row of emergencyAudits) {
      assert(!row.metadata_json.includes(emergencyKey), 'Emergency key must never appear in audit_log');
    }

    // 2.4 Android APK Cross-Origin Preflight, CORS, Cookie & Bearer Session Flow
    for (const apkOrigin of ['https://localhost', 'capacitor://localhost', 'https://appassets.androidplatform.net']) {
      const preflight = await fetch(`${BASE_URL}/api/v1/auth/login`, {
        method: 'OPTIONS',
        headers: {
          Origin: apkOrigin,
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'Content-Type, X-CSRF-Token, X-Client-Platform',
        },
      });
      assert(preflight.status === 204, `APK preflight for ${apkOrigin} must return 204, got ${preflight.status}`);
      assert(
        preflight.headers.get('access-control-allow-origin') === apkOrigin,
        `Preflight must echo allowlisted APK origin ${apkOrigin}`
      );
      assert(
        preflight.headers.get('access-control-allow-credentials') === 'true',
        'Preflight must allow credentials'
      );
    }

    const attackerPreflight = await fetch(`${BASE_URL}/api/v1/auth/login`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://attacker.example', 'Access-Control-Request-Method': 'POST' },
    });
    assert(attackerPreflight.status === 403, 'Untrusted cross-origin preflight must return 403');
    assert(!attackerPreflight.headers.get('access-control-allow-origin'), 'Untrusted origin must not receive CORS header');

    const attackerLogin = await apiCall('/api/v1/auth/login', {
      method: 'POST',
      origin: 'https://attacker.example',
      body: { identifier: 'bobgameak@gmail.com', password: masterPass },
    });
    assert(attackerLogin.status === 403 && attackerLogin.json.error?.code === 'ORIGIN_NOT_ALLOWED', 'Attacker origin login must fail with 403 ORIGIN_NOT_ALLOWED');

    // Simulated Capacitor Android APK login without cookie jar (Bearer + CSRF flow)
    const apkLogin = await apiCall<{
      authenticated: boolean;
      csrfToken: string;
      sessionToken?: string;
      user: { email: string; roles: string[] };
    }>('/api/v1/auth/login', {
      method: 'POST',
      origin: 'https://localhost',
      extraHeaders: { 'X-Client-Platform': 'android-apk' },
      body: { identifier: 'volodya.litvinov.89@bk.ru', password: residentA20Pass, rememberMe: true },
    });
    assert(apkLogin.status === 200 && apkLogin.json.data?.authenticated, 'Android APK login failed');
    assert(
      apkLogin.headers.get('access-control-allow-origin') === 'https://localhost',
      'APK login response must include Access-Control-Allow-Origin'
    );
    const apkCookieHeader = apkLogin.headers.get('set-cookie') ?? '';
    assert(
      apkCookieHeader.includes('SameSite=None') && apkCookieHeader.includes('Secure'),
      `APK login Set-Cookie must use SameSite=None; Secure, got: ${apkCookieHeader}`
    );
    assert(Boolean(apkLogin.json.data?.sessionToken), 'Native APK origin must receive sessionToken for WebView Bearer transport');
    const apkBearer = apkLogin.json.data!.sessionToken!;
    const apkCsrf = apkLogin.json.data!.csrfToken;

    // Protected GET using ONLY Bearer token (simulating Android WebView third-party cookie rejection)
    const apkMe = await apiCall<{ user: { email: string; apartments: Array<{ apartmentId: string }> } }>('/api/v1/me', {
      origin: 'https://localhost',
      bearerToken: apkBearer,
    });
    assert(
      apkMe.status === 200 &&
        apkMe.json.data?.user.email === 'volodya.litvinov.89@bk.ru' &&
        apkMe.json.data.user.apartments[0]?.apartmentId === 'A-20',
      'Android APK authenticated GET via Bearer failed'
    );

    // Protected mutation with Bearer + CSRF
    const apkReqNoCsrf = await apiCall('/api/v1/requests', {
      method: 'POST',
      origin: 'https://localhost',
      bearerToken: apkBearer,
      body: { scopeType: 'apartment', apartmentId: 'A-20', category: 'other', title: 'Missing CSRF', description: 'Should fail' },
    });
    assert(apkReqNoCsrf.status === 403, 'APK Bearer session must STILL enforce X-CSRF-Token');

    const apkReqOk = await apiCall<{ request: { id: string } }>('/api/v1/requests', {
      method: 'POST',
      origin: 'https://localhost',
      bearerToken: apkBearer,
      csrfToken: apkCsrf,
      body: { scopeType: 'apartment', apartmentId: 'A-20', category: 'plumbing', title: 'APK request test', description: 'Submitted from Android APK flow' },
    });
    assert(apkReqOk.status === 201, 'Android APK protected mutation with Bearer + CSRF failed');

    // APK Logout invalidates Bearer session
    assert(
      (
        await apiCall('/api/v1/auth/logout', {
          method: 'POST',
          origin: 'https://localhost',
          bearerToken: apkBearer,
          csrfToken: apkCsrf,
          body: {},
        })
      ).status === 200,
      'Android APK logout failed'
    );
    assert(
      (await apiCall('/api/v1/me', { origin: 'https://localhost', bearerToken: apkBearer })).status === 401,
      'Revoked Android APK Bearer session must return 401'
    );

    console.log('Integration suite PASSED: Master Account, Resident A-20, Emergency Access (local-only), Web & Android APK auth verified.');
  } finally {
    await killProcessTree(workerProc);
    if (PERSIST_DIR) {
      fs.rmSync(PERSIST_DIR, { recursive: true, force: true });
    }
  }
}

async function runStagingAndProductionCorsAndEmergencySuite() {
  console.log('\n--- 3. Staging & Production CORS Preflight, Auth & Emergency Guard Suite ---');
  const stgPersist = fs.mkdtempSync(path.join(os.tmpdir(), 'abr1-stg-cors-persist-'));
  execFileSync(
    process.execPath,
    [WRANGLER_BIN, 'd1', 'migrations', 'apply', 'abr1-local', '--local', '--persist-to', stgPersist],
    { input: 'y\n', stdio: 'pipe' }
  );

  const stgResPass = randomSecret('StgResA20');
  const stgMgrPass = randomSecret('StgMgr');
  execFileSync(
    'npx',
    [
      'tsx',
      'scripts/bootstrap-dev-accounts.ts',
      '--master-password',
      stgMgrPass,
      '--resident-password',
      stgResPass,
      '--apply-local',
      '--db',
      'abr1-local',
      '--persist-to',
      stgPersist,
    ],
    { stdio: 'pipe' }
  );

  const stgPort = await getFreePort();
  const stgUrl = `http://127.0.0.1:${stgPort}`;
  const stgProc = spawn(
    process.execPath,
    [
      WRANGLER_BIN,
      'dev',
      '--local',
      '--port',
      String(stgPort),
      '--ip',
      '127.0.0.1',
      '--persist-to',
      stgPersist,
      '--var',
      'APP_ENV:staging',
      '--var',
      `DEV_MASTER_EMERGENCY_KEY:${randomBytes(24).toString('hex')}`,
      '--show-interactive-dev-session=false',
    ],
    { detached: true, stdio: ['ignore', 'pipe', 'pipe'] }
  );

  try {
    await waitForServerReady(stgUrl);

    // A & B. Allowed Android native origins on OPTIONS /api/v1/auth/login
    const allowedNativeOrigins = [
      'https://localhost',
      'http://localhost',
      'capacitor://localhost',
      'https://appassets.androidplatform.net',
    ];
    for (const apkOrigin of allowedNativeOrigins) {
      const preflight = await fetch(`${stgUrl}/api/v1/auth/login`, {
        method: 'OPTIONS',
        headers: {
          Origin: apkOrigin,
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'content-type,authorization,x-csrf-token,x-client-platform',
        },
      });
      assert(preflight.status === 204, `Staging OPTIONS for ${apkOrigin} must return 204, got ${preflight.status}`);
      assert(
        preflight.headers.get('access-control-allow-origin') === apkOrigin,
        `Staging OPTIONS must return exact Access-Control-Allow-Origin=${apkOrigin}`
      );
      assert(
        preflight.headers.get('access-control-allow-origin') !== '*',
        'Staging OPTIONS must never return wildcard *'
      );
      assert(
        preflight.headers.get('access-control-allow-credentials') === 'true',
        'Staging OPTIONS must return Access-Control-Allow-Credentials: true'
      );
      const allowMethods = (preflight.headers.get('access-control-allow-methods') ?? '').toUpperCase();
      assert(allowMethods.includes('POST') && allowMethods.includes('OPTIONS'), 'Allowed methods must include POST and OPTIONS');
      const allowHeaders = (preflight.headers.get('access-control-allow-headers') ?? '').toLowerCase();
      for (const reqHeader of ['content-type', 'authorization', 'x-csrf-token', 'x-client-platform']) {
        assert(allowHeaders.includes(reqHeader), `Access-Control-Allow-Headers must include ${reqHeader}`);
      }
      assert(
        (preflight.headers.get('vary') ?? '').toLowerCase().includes('origin'),
        'Staging OPTIONS must include Vary: Origin'
      );
    }

    // C. Unknown origin rejected with no wildcard CORS
    const unknownPreflight = await fetch(`${stgUrl}/api/v1/auth/login`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://unknown-attacker.example',
        'Access-Control-Request-Method': 'POST',
      },
    });
    assert(unknownPreflight.status === 403, `Unknown origin OPTIONS must return 403, got ${unknownPreflight.status}`);
    assert(!unknownPreflight.headers.get('access-control-allow-origin'), 'Unknown origin OPTIONS must not return Allow-Origin');

    const unknownPost = await fetch(`${stgUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://unknown-attacker.example' },
      body: JSON.stringify({ identifier: 'bobgameak@gmail.com', password: stgMgrPass }),
    });
    assert(unknownPost.status === 403, 'Unknown origin POST login must return 403');
    assert(!unknownPost.headers.get('access-control-allow-origin'), 'Unknown origin POST must not return Allow-Origin');

    // D & E. Session + Login (invalid + valid) with credentialed CORS & RBAC in staging
    const unauthSess = await fetch(`${stgUrl}/api/v1/auth/session`, {
      headers: { Origin: 'https://localhost' },
    });
    const unauthJson = (await unauthSess.json()) as { ok: boolean; data?: { authenticated: boolean } };
    assert(
      unauthSess.status === 200 &&
        unauthJson.ok &&
        unauthJson.data?.authenticated === false &&
        unauthSess.headers.get('access-control-allow-origin') === 'https://localhost' &&
        unauthSess.headers.get('access-control-allow-credentials') === 'true',
      'Staging unauthenticated session with allowed origin must return 200 and CORS headers'
    );

    const invalidLogin = await fetch(`${stgUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://localhost',
        'X-Client-Platform': 'android-apk',
      },
      body: JSON.stringify({ identifier: 'volodya.litvinov.89@bk.ru', password: 'WrongPassword123!' }),
    });
    assert(
      invalidLogin.status === 401 &&
        invalidLogin.headers.get('access-control-allow-origin') === 'https://localhost' &&
        invalidLogin.headers.get('access-control-allow-credentials') === 'true',
      'Staging error responses must still include credentialed CORS headers for allowed origins'
    );

    const stgApkLogin = await fetch(`${stgUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://localhost',
        'X-Client-Platform': 'android-apk',
      },
      body: JSON.stringify({ identifier: 'volodya.litvinov.89@bk.ru', password: stgResPass, rememberMe: true }),
    });
    const stgLoginJson = (await stgApkLogin.json()) as {
      ok: boolean;
      data?: { authenticated: boolean; csrfToken: string; sessionToken?: string };
    };
    assert(
      stgApkLogin.status === 200 &&
        stgLoginJson.ok &&
        stgLoginJson.data?.authenticated &&
        Boolean(stgLoginJson.data?.sessionToken) &&
        stgApkLogin.headers.get('access-control-allow-origin') === 'https://localhost' &&
        stgApkLogin.headers.get('access-control-allow-credentials') === 'true',
      'Staging Android APK login failed'
    );

    const stgBearer = stgLoginJson.data!.sessionToken!;
    const stgCsrf = stgLoginJson.data!.csrfToken;
    const stgAuthSess = await fetch(`${stgUrl}/api/v1/auth/session`, {
      headers: { Origin: 'https://localhost', Authorization: `Bearer ${stgBearer}` },
    });
    const stgAuthJson = (await stgAuthSess.json()) as {
      ok: boolean;
      data?: { authenticated: boolean; csrfToken?: string; user?: { email: string; roles: string[] } };
    };
    assert(
      stgAuthSess.status === 200 &&
        stgAuthJson.data?.authenticated === true &&
        Boolean(stgAuthJson.data.csrfToken) &&
        stgAuthJson.data.user?.email === 'volodya.litvinov.89@bk.ru' &&
        stgAuthJson.data.user.roles[0] === 'TENANT_RESIDENT',
      'Staging authenticated Bearer session must return A20 resident and fresh CSRF token'
    );
    const activeStgCsrf = stgAuthJson.data!.csrfToken!;

    const stgAdminDeny = await fetch(`${stgUrl}/api/v1/admin/people`, {
      headers: { Origin: 'https://localhost', Authorization: `Bearer ${stgBearer}` },
    });
    assert(stgAdminDeny.status === 403, 'Staging Android auth must preserve RBAC denial on admin routes');

    const stgStaleCsrfDeny = await fetch(`${stgUrl}/api/v1/auth/logout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://localhost',
        Authorization: `Bearer ${stgBearer}`,
        'X-CSRF-Token': stgCsrf,
      },
      body: '{}',
    });
    assert(stgStaleCsrfDeny.status === 403, 'Pre-rotation CSRF token must return 403 after /auth/session rotation');

    const stgNoCsrfDeny = await fetch(`${stgUrl}/api/v1/auth/logout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://localhost',
        Authorization: `Bearer ${stgBearer}`,
      },
      body: '{}',
    });
    assert(stgNoCsrfDeny.status === 403, 'Staging Android logout without CSRF must return 403');

    const stgLogoutOk = await fetch(`${stgUrl}/api/v1/auth/logout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://localhost',
        Authorization: `Bearer ${stgBearer}`,
        'X-CSRF-Token': activeStgCsrf,
      },
      body: '{}',
    });
    assert(stgLogoutOk.status === 200, `Staging Android logout with Bearer + CSRF must succeed, got ${stgLogoutOk.status}`);

    // F. Emergency endpoint disabled in staging
    const stgEmergency = await fetch(`${stgUrl}/api/v1/auth/dev-master-emergency`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: stgUrl },
      body: JSON.stringify({ identifier: 'bobgameak@gmail.com', emergencyKey: 'anything-here-123456' }),
    });
    const stgEmergencyJson = (await stgEmergency.json()) as { ok: boolean; error?: { code: string } };
    assert(
      stgEmergency.status === 404 && stgEmergencyJson.error?.code === 'ENDPOINT_DISABLED',
      `Emergency endpoint must return 404 ENDPOINT_DISABLED in staging, got ${stgEmergency.status} ${stgEmergencyJson.error?.code}`
    );
    // G. Run full Staging verification helper against Staging worker + verify password preservation
    execFileSync(
      'npx',
      [
        'tsx',
        'scripts/bootstrap-dev-accounts.ts',
        '--master-password',
        'DifferentNeverUsed99!',
        '--resident-password',
        'DifferentNeverUsed88!',
        '--preserve-existing-passwords',
        '--apply-local',
        '--db',
        'abr1-local',
        '--persist-to',
        stgPersist,
      ],
      { stdio: 'pipe' }
    );
    await verifyStagingAccountsAgainstUrl({
      baseUrl: stgUrl,
      masterPassword: stgMgrPass,
      residentPassword: stgResPass,
    });
    console.log('Staging CORS preflight, auth, RBAC, password preservation, and emergency guard PASSED.');
  } finally {
    await killProcessTree(stgProc);
    fs.rmSync(stgPersist, { recursive: true, force: true });
  }

  // Verify Production also disables emergency endpoint (404 ENDPOINT_DISABLED)
  const prodPort = await getFreePort();
  const prodUrl = `http://127.0.0.1:${prodPort}`;
  const prodProc = spawn(
    process.execPath,
    [
      WRANGLER_BIN,
      'dev',
      '--local',
      '--port',
      String(prodPort),
      '--ip',
      '127.0.0.1',
      '--var',
      'APP_ENV:production',
      '--var',
      `DEV_MASTER_EMERGENCY_KEY:${randomBytes(24).toString('hex')}`,
      '--show-interactive-dev-session=false',
    ],
    { detached: true, stdio: ['ignore', 'pipe', 'pipe'] }
  );

  try {
    await waitForServerReady(prodUrl);
    const prodEmergency = await fetch(`${prodUrl}/api/v1/auth/dev-master-emergency`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: prodUrl },
      body: JSON.stringify({ identifier: 'bobgameak@gmail.com', emergencyKey: 'anything-here-123456' }),
    });
    const prodEmergencyJson = (await prodEmergency.json()) as { ok: boolean; error?: { code: string } };
    assert(
      prodEmergency.status === 404 && prodEmergencyJson.error?.code === 'ENDPOINT_DISABLED',
      `Emergency endpoint must return 404 ENDPOINT_DISABLED in production, got ${prodEmergency.status} ${prodEmergencyJson.error?.code}`
    );
    console.log('Production emergency guard check PASSED (404 ENDPOINT_DISABLED).');
  } finally {
    await killProcessTree(prodProc);
  }
}

async function main() {
  runUnitChecks();
  await runIntegrationSuite();
  await runStagingAndProductionCorsAndEmergencySuite();
  console.log('\nALL ACCOUNT, RBAC, EMERGENCY & ANDROID AUTH CHECKS PASSED.');
}

main().catch((err) => {
  console.error('\nTEST FAILURE:', err);
  process.exit(1);
});
