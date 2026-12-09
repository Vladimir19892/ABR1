import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { argon2id } from 'argon2-wasm-edge';
import { chromium, type Browser, type Page } from 'playwright-core';

const WRANGLER_BIN = path.resolve('node_modules/wrangler/bin/wrangler.js');
const VITE_BIN = path.resolve('node_modules/vite/bin/vite.js');
const CHROMIUM_EXECUTABLE =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
  '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell';

let PERSIST_DIR = '';
let BASE_URL = '';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

function sqlStr(val: string): string {
  return `'${val.replace(/'/g, "''")}'`;
}

function randomSecret(prefix: string): string {
  return `${prefix}-${randomBytes(12).toString('base64url')}`;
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
  const tmpFile = path.join(
    os.tmpdir(),
    `abr1-phase1b-${Date.now()}-${randomBytes(4).toString('hex')}.sql`
  );
  fs.writeFileSync(tmpFile, sql, { encoding: 'utf8', mode: 0o600 });
  try {
    execFileSync(
      process.execPath,
      [
        WRANGLER_BIN,
        'd1',
        'execute',
        'abr1-local',
        '--local',
        '--persist-to',
        PERSIST_DIR,
        '--file',
        tmpFile,
      ],
      { stdio: 'pipe' }
    );
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
}

function queryD1Json<T = Record<string, unknown>>(sql: string): T[] {
  const raw = execFileSync(
    process.execPath,
    [
      WRANGLER_BIN,
      'd1',
      'execute',
      'abr1-local',
      '--local',
      '--persist-to',
      PERSIST_DIR,
      '--json',
      '--command',
      sql,
    ],
    { encoding: 'utf8' }
  );
  const parsed = JSON.parse(raw) as Array<{ results?: T[] }>;
  return parsed[0]?.results ?? [];
}

function resetCleanMigrations(): void {
  if (PERSIST_DIR) {
    fs.rmSync(PERSIST_DIR, { recursive: true, force: true });
  }
  PERSIST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'abr1-phase1b-persist-'));
  execFileSync(
    process.execPath,
    [WRANGLER_BIN, 'd1', 'migrations', 'apply', 'abr1-local', '--local', '--persist-to', PERSIST_DIR],
    {
      input: 'y\n',
      stdio: 'pipe',
    }
  );
}

async function waitForServerReady(url = BASE_URL): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${url}/api/v1/health`);
      if (res.ok) return;
    } catch {
      // keep polling
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for wrangler dev server at ${url}`);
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
    csrfToken?: string;
    origin?: string | null;
  } = {}
): Promise<{
  status: number;
  headers: Headers;
  json: { ok: boolean; data?: T; error?: { code: string; message: string; details?: Record<string, string> } };
}> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.cookie) headers.Cookie = options.cookie;
  if (options.csrfToken) headers['X-CSRF-Token'] = options.csrfToken;
  if (options.origin !== undefined) {
    if (options.origin !== null) headers.Origin = options.origin;
  } else if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    headers.Origin = BASE_URL;
  }
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${BASE_URL}${pathname}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  return {
    status: res.status,
    headers: res.headers,
    json: JSON.parse(text),
  };
}

async function loginAsApi(
  identifier: string,
  password: string
): Promise<{ cookie: string; csrfToken: string }> {
  const res = await apiCall<{ csrfToken: string }>('/api/v1/auth/login', {
    method: 'POST',
    body: { identifier, password, rememberMe: false },
  });
  assert(
    res.status === 200 && res.json.ok && res.json.data?.csrfToken,
    `API login failed for ${identifier}: status=${res.status} ${JSON.stringify(res.json)}`
  );
  return {
    cookie: extractSessionCookie(res.headers.get('set-cookie')),
    csrfToken: res.json.data.csrfToken,
  };
}

async function loginInBrowser(page: Page, email: string, password: string): Promise<void> {
  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  await page.fill('#login-identifier', email);
  await page.fill('#login-password', password);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/auth/login') && r.status() === 200),
    page.click('button[type="submit"]'),
  ]);
  await page.waitForTimeout(300);
}

async function assertNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  await page.waitForTimeout(80);
  const res = await page.evaluate(() => {
    const innerWidth = window.innerWidth;
    const scrollWidth = document.documentElement.scrollWidth;
    const overflowing: Array<{ tag: string; text: string; left: number; right: number }> = [];

    for (const el of document.querySelectorAll('button, input, select, textarea, a')) {
      if (!(el instanceof HTMLElement)) continue;
      if (el.closest('.overflow-x-auto')) continue;
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (el.closest('aside') && rect.right <= 0) continue;
      if (rect.left < -1 || rect.right > innerWidth + 1) {
        overflowing.push({
          tag: el.tagName.toLowerCase(),
          text: (el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 50),
          left: Math.round(rect.left),
          right: Math.round(rect.right),
        });
      }
    }
    return { innerWidth, scrollWidth, overflowing };
  });
  assert(
    res.scrollWidth <= res.innerWidth,
    `Horizontal overflow on ${label}: scrollWidth=${res.scrollWidth} > innerWidth=${res.innerWidth}`
  );
  assert(
    res.overflowing.length === 0,
    `Overflowing controls on ${label}: ${JSON.stringify(res.overflowing)}`
  );
}

async function main(): Promise<void> {
  console.log('--- ABR1 Phase 1B Complex Settings & Apartments D1 Verification Suite ---');
  assert(fs.existsSync(CHROMIUM_EXECUTABLE), `Chromium binary missing at ${CHROMIUM_EXECUTABLE}`);

  console.log('  [PREP] Building frontend bundle via vite build...');
  execFileSync(process.execPath, [VITE_BIN, 'build'], { stdio: 'pipe' });

  resetCleanMigrations();

  const users = {
    master: {
      id: `per_master_${randomUUID().replace(/-/g, '')}`,
      email: `master.${randomBytes(3).toString('hex')}@abr1.test`,
      pass: randomSecret('MstPass12'),
    },
    accountant: {
      id: `per_acc_${randomUUID().replace(/-/g, '')}`,
      email: `acc.${randomBytes(3).toString('hex')}@abr1.test`,
      pass: randomSecret('AccPass12'),
    },
    staff: {
      id: `per_stf_${randomUUID().replace(/-/g, '')}`,
      email: `staff.${randomBytes(3).toString('hex')}@abr1.test`,
      pass: randomSecret('StfPass12'),
    },
    ownerA8: {
      id: `per_own_${randomUUID().replace(/-/g, '')}`,
      email: `owner.a8.${randomBytes(3).toString('hex')}@abr1.test`,
      pass: randomSecret('OwnPass12'),
    },
    tenantA8: {
      id: `per_ten_${randomUUID().replace(/-/g, '')}`,
      email: `tenant.a8.${randomBytes(3).toString('hex')}@abr1.test`,
      pass: randomSecret('TenPass12'),
    },
    expiredA8: {
      id: `per_exp_${randomUUID().replace(/-/g, '')}`,
      email: `expired.a8.${randomBytes(3).toString('hex')}@abr1.test`,
      pass: randomSecret('ExpPass12'),
    },
  };

  const hashes = await Promise.all([
    makeHash(users.master.pass),
    makeHash(users.accountant.pass),
    makeHash(users.staff.pass),
    makeHash(users.ownerA8.pass),
    makeHash(users.tenantA8.pass),
    makeHash(users.expiredA8.pass),
  ]);

  const nowIso = new Date().toISOString();
  const pastIso = '2025-01-01T00:00:00.000Z';

  const aptValues: string[] = [];
  for (const block of ['A', 'B'] as const) {
    for (let u = 1; u <= 20; u += 1) {
      const id = `${block}-${u}`;
      const floor = Math.ceil(u / 4);
      const layout = u % 3 === 0 ? '3+1' : u % 2 === 0 ? '2+1' : '1+1';
      aptValues.push(
        `(${sqlStr(id)}, ${sqlStr(block)}, ${u}, ${floor}, ${sqlStr(layout)}, ${sqlStr(nowIso)}, ${sqlStr(nowIso)})`
      );
    }
  }

  runD1Sql(`
    INSERT INTO apartments (id, block, unit_number, floor, layout, created_at, updated_at)
    VALUES ${aptValues.join(',\n      ')};

    INSERT INTO people (id, email, email_normalized, phone, legal_original_name, preferred_language, status, password_hash, password_algo_version, password_updated_at, failed_login_count, created_at, updated_at)
    VALUES
      (${sqlStr(users.master.id)}, ${sqlStr(users.master.email)}, ${sqlStr(users.master.email.toLowerCase())}, '+90 555 000 00 01', 'Master Yilmaz', 'ru', 'active', ${sqlStr(hashes[0])}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(users.accountant.id)}, ${sqlStr(users.accountant.email)}, ${sqlStr(users.accountant.email.toLowerCase())}, '+90 555 000 00 03', 'Accountant Demir', 'tr', 'active', ${sqlStr(hashes[1])}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(users.staff.id)}, ${sqlStr(users.staff.email)}, ${sqlStr(users.staff.email.toLowerCase())}, '+90 555 000 00 04', 'Technician Emre', 'tr', 'active', ${sqlStr(hashes[2])}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(users.ownerA8.id)}, ${sqlStr(users.ownerA8.email)}, ${sqlStr(users.ownerA8.email.toLowerCase())}, '+90 555 000 00 08', 'Owner A8 Sokolov', 'ru', 'active', ${sqlStr(hashes[3])}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(users.tenantA8.id)}, ${sqlStr(users.tenantA8.email)}, ${sqlStr(users.tenantA8.email.toLowerCase())}, '+90 555 000 00 18', 'Tenant A8 Vlasova', 'ru', 'active', ${sqlStr(hashes[4])}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(users.expiredA8.id)}, ${sqlStr(users.expiredA8.email)}, ${sqlStr(users.expiredA8.email.toLowerCase())}, '+90 555 000 00 28', 'Expired A8 Ghost', 'en', 'active', ${sqlStr(hashes[5])}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)});

    INSERT INTO person_roles (id, person_id, role, is_active, granted_by_person_id, granted_at) VALUES
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.master.id)}, 'MANAGER', 1, NULL, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.accountant.id)}, 'ACCOUNTANT', 1, ${sqlStr(users.master.id)}, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.staff.id)}, 'MAINTENANCE_STAFF', 1, ${sqlStr(users.master.id)}, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.ownerA8.id)}, 'PROPERTY_OWNER', 1, ${sqlStr(users.master.id)}, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.tenantA8.id)}, 'TENANT_RESIDENT', 1, ${sqlStr(users.master.id)}, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.expiredA8.id)}, 'TENANT_RESIDENT', 1, ${sqlStr(users.master.id)}, ${sqlStr(nowIso)});

    INSERT INTO person_apartments (id, person_id, apartment_id, relationship_type, is_primary_contact, can_view_finances, is_active, valid_from, valid_to, created_at, updated_at) VALUES
      (${sqlStr(`pa_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.ownerA8.id)}, 'A-8', 'owner', 1, 1, 1, ${sqlStr(pastIso)}, NULL, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(`pa_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.tenantA8.id)}, 'A-8', 'tenant', 0, 0, 1, ${sqlStr(pastIso)}, NULL, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(`pa_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.expiredA8.id)}, 'A-8', 'co_owner', 0, 1, 1, ${sqlStr(pastIso)}, ${sqlStr(pastIso)}, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(`pa_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.ownerA8.id)}, 'A-8', 'authorized_representative', 0, 0, 0, ${sqlStr(pastIso)}, NULL, ${sqlStr(nowIso)}, ${sqlStr(nowIso)});
  `);

  const port = await getFreePort();
  BASE_URL = `http://127.0.0.1:${port}`;
  const workerLogs: string[] = [];
  const workerProc = spawn(
    process.execPath,
    [WRANGLER_BIN, 'dev', '--local', '--port', String(port), '--persist-to', PERSIST_DIR],
    { stdio: ['ignore', 'pipe', 'pipe'], detached: true }
  );
  workerProc.stdout?.on('data', (c) => workerLogs.push(String(c)));
  workerProc.stderr?.on('data', (c) => workerLogs.push(String(c)));

  let browser: Browser | null = null;
  let passed = 0;
  const check = async (label: string, fn: () => Promise<void>) => {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${label}`);
  };

  try {
    await waitForServerReady();

    const sessMaster = await loginAsApi(users.master.email, users.master.pass);
    const sessAcc = await loginAsApi(users.accountant.email, users.accountant.pass);
    const sessStaff = await loginAsApi(users.staff.email, users.staff.pass);
    const sessOwner = await loginAsApi(users.ownerA8.email, users.ownerA8.pass);

    // 1. GET/PATCH /api/v1/admin/settings RBAC, Origin, CSRF, Validation, Persistence & Audit Log
    await check('GET/PATCH /api/v1/admin/settings RBAC (401/403), Origin, CSRF & 405 checks', async () => {
      const unauthGet = await apiCall('/api/v1/admin/settings');
      assert(unauthGet.status === 401, `Expected 401 unauth GET settings, got ${unauthGet.status}`);

      const unauthPatch = await apiCall('/api/v1/admin/settings', {
        method: 'PATCH',
        body: { defaultAidat: 2600 },
      });
      assert(unauthPatch.status === 401, `Expected 401 unauth PATCH settings, got ${unauthPatch.status}`);

      const badMethod = await apiCall('/api/v1/admin/settings', {
        method: 'POST',
        cookie: sessMaster.cookie,
        csrfToken: sessMaster.csrfToken,
        body: {},
      });
      assert(badMethod.status === 405, `Expected 405 POST settings, got ${badMethod.status}`);

      for (const [roleName, sess] of [
        ['ACCOUNTANT', sessAcc],
        ['MAINTENANCE_STAFF', sessStaff],
        ['PROPERTY_OWNER', sessOwner],
      ] as const) {
        const forbiddenGet = await apiCall('/api/v1/admin/settings', { cookie: sess.cookie });
        assert(forbiddenGet.status === 403, `Expected 403 GET settings for ${roleName}, got ${forbiddenGet.status}`);

        const forbiddenPatch = await apiCall('/api/v1/admin/settings', {
          method: 'PATCH',
          cookie: sess.cookie,
          csrfToken: sess.csrfToken,
          body: { defaultAidat: 2900 },
        });
        assert(forbiddenPatch.status === 403, `Expected 403 PATCH settings for ${roleName}, got ${forbiddenPatch.status}`);
      }

      const badOrigin = await apiCall('/api/v1/admin/settings', {
        method: 'PATCH',
        cookie: sessMaster.cookie,
        csrfToken: sessMaster.csrfToken,
        origin: 'https://evil-attacker.example',
        body: { defaultAidat: 3000 },
      });
      assert(
        badOrigin.status === 403 && badOrigin.json.error?.code === 'ORIGIN_NOT_ALLOWED',
        `Expected 403 ORIGIN_NOT_ALLOWED, got ${badOrigin.status} ${JSON.stringify(badOrigin.json)}`
      );

      const noCsrf = await apiCall('/api/v1/admin/settings', {
        method: 'PATCH',
        cookie: sessMaster.cookie,
        body: { defaultAidat: 3000 },
      });
      assert(
        noCsrf.status === 403 && noCsrf.json.error?.code === 'CSRF_VALIDATION_FAILED',
        `Expected 403 CSRF_VALIDATION_FAILED without CSRF token, got ${noCsrf.status} ${JSON.stringify(noCsrf.json)}`
      );

      const badCsrf = await apiCall('/api/v1/admin/settings', {
        method: 'PATCH',
        cookie: sessMaster.cookie,
        csrfToken: 'invalid-csrf-token-12345',
        body: { defaultAidat: 3000 },
      });
      assert(badCsrf.status === 403, `Expected 403 for invalid CSRF token, got ${badCsrf.status}`);
    });

    await check('GET/PATCH /api/v1/admin/settings Validation, D1 persistence & audit_log', async () => {
      const initialGet = await apiCall<{
        settings: {
          complexName: string;
          defaultAidat: number;
          bankRecipient: string;
          bankName: string;
          bankIban: string;
        };
      }>('/api/v1/admin/settings', { cookie: sessMaster.cookie });
      assert(initialGet.status === 200 && initialGet.json.ok, 'Expected 200 GET /admin/settings');
      assert(initialGet.json.data?.settings.defaultAidat === 2400, 'Expected default_aidat 2400 from migration');
      assert(
        initialGet.json.data?.settings.bankIban.startsWith('TR42'),
        'Expected seeded bank_iban from migration'
      );

      // Invalid payloads -> 400 VALIDATION_ERROR
      for (const invalidBody of [
        {},
        { defaultAidat: 0 },
        { defaultAidat: -500 },
        { defaultAidat: '2500' },
        { complexName: 'A' },
        { bankIban: 'NOT-AN-IBAN' },
        { bankIban: 'TR12345' },
      ]) {
        const res = await apiCall('/api/v1/admin/settings', {
          method: 'PATCH',
          cookie: sessMaster.cookie,
          csrfToken: sessMaster.csrfToken,
          body: invalidBody,
        });
        assert(
          res.status === 400 && res.json.error?.code === 'VALIDATION_ERROR',
          `Expected 400 VALIDATION_ERROR for ${JSON.stringify(invalidBody)}, got ${res.status}`
        );
      }

      // Valid PATCH -> persists to system_metadata & audit_log
      const patchRes = await apiCall<{
        settings: {
          complexName: string;
          defaultAidat: number;
          bankRecipient: string;
          bankName: string;
          bankIban: string;
        };
        updatedAt: string;
      }>('/api/v1/admin/settings', {
        method: 'PATCH',
        cookie: sessMaster.cookie,
        csrfToken: sessMaster.csrfToken,
        body: {
          complexName: 'Alanya Beach Resort 1 · Phase 1B',
          defaultAidat: 2750,
          bankRecipient: 'ABR1 Site Yönetimi Resmi',
          bankName: 'Garanti BBVA · Alanya Şubesi',
          bankIban: 'tr120006200000000629999999',
        },
      });
      assert(patchRes.status === 200 && patchRes.json.ok, `Expected 200 PATCH settings, got ${patchRes.status}`);
      assert(patchRes.json.data?.settings.defaultAidat === 2750, 'Expected updated defaultAidat 2750');
      assert(
        patchRes.json.data?.settings.bankIban === 'TR12 0006 2000 0000 0629 9999 99',
        `Expected grouped uppercase IBAN, got ${patchRes.json.data?.settings.bankIban}`
      );

      const metaRows = queryD1Json<{ key: string; value: string }>(
        "SELECT key, value FROM system_metadata WHERE key IN ('complex_name','default_aidat','bank_iban');"
      );
      const metaMap = new Map(metaRows.map((r) => [r.key, r.value]));
      assert(metaMap.get('default_aidat') === '2750', 'system_metadata.default_aidat not persisted');
      assert(
        metaMap.get('bank_iban') === 'TR12 0006 2000 0000 0629 9999 99',
        'system_metadata.bank_iban not persisted'
      );

      const auditRows = queryD1Json<{ action: string; target_kind: string; target_id: string; metadata_json: string }>(
        "SELECT action, target_kind, target_id, metadata_json FROM audit_log WHERE action = 'admin.settings.updated' ORDER BY created_at DESC LIMIT 1;"
      );
      assert(auditRows.length === 1, 'Expected admin.settings.updated audit row');
      assert(auditRows[0].target_kind === 'system_metadata', 'Unexpected audit target_kind');
      const parsedMeta = JSON.parse(auditRows[0].metadata_json) as { updatedKeys?: string[] };
      assert(
        Array.isArray(parsedMeta.updatedKeys) && parsedMeta.updatedKeys.includes('defaultAidat'),
        'Expected updatedKeys metadata in audit_log'
      );
    });

    // 2. GET /api/v1/admin/apartments includes active person_apartments links and excludes expired/inactive
    await check('GET /api/v1/admin/apartments returns 40 units + active person_apartments links', async () => {
      const res = await apiCall<{
        apartments: Array<{
          apartmentId: string;
          block: string;
          unitNumber: number;
          floor: number | null;
          layout: string | null;
          people: Array<{
            relationshipId: string;
            personId: string;
            legalOriginalName: string;
            relationshipType: string;
            isPrimaryContact: boolean;
            canViewFinances: boolean;
          }>;
        }>;
      }>('/api/v1/admin/apartments', { cookie: sessMaster.cookie });
      assert(res.status === 200 && res.json.ok, 'Expected 200 GET /admin/apartments');
      const apts = res.json.data?.apartments ?? [];
      assert(apts.length === 40, `Expected 40 apartments, got ${apts.length}`);

      const a8 = apts.find((a) => a.apartmentId === 'A-8');
      assert(a8, 'Apartment A-8 missing');
      assert(a8.people.length === 2, `Expected 2 active people links on A-8, got ${a8.people.length}`);
      assert(
        a8.people.some((p) => p.personId === users.ownerA8.id && p.relationshipType === 'owner' && p.isPrimaryContact),
        'Expected Owner A8 Sokolov active link on A-8'
      );
      assert(
        a8.people.some((p) => p.personId === users.tenantA8.id && p.relationshipType === 'tenant' && !p.canViewFinances),
        'Expected Tenant A8 Vlasova active link on A-8'
      );
      assert(
        !a8.people.some((p) => p.personId === users.expiredA8.id),
        'Expired A-8 link must be filtered out'
      );

      const a1 = apts.find((a) => a.apartmentId === 'A-1');
      assert(a1 && a1.people.length === 0, 'Expected 0 linked people on A-1');
    });

    // 3. Browser / Playwright checks
    browser = await chromium.launch({
      executablePath: CHROMIUM_EXECUTABLE,
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    const page = await context.newPage();
    const consoleErrors: string[] = [];
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    await loginInBrowser(page, users.master.email, users.master.pass);

    await check('UI ManagementSettings: loads D1 values, validates, saves, persists across reload & logs audit', async () => {
      // Navigate to Settings
      await page.locator('aside nav [data-testid="mgmt-nav-settings"]').click();
      await page.waitForSelector('[data-testid="management-settings-root"]');
      await page.waitForSelector('[data-testid="settings-complex-name"]');

      const loadedAidat = await page.inputValue('[data-testid="settings-default-aidat"]');
      assert(loadedAidat === '2750', `Expected D1-loaded defaultAidat 2750 in UI, got ${loadedAidat}`);

      // Client-side validation error when defaultAidat = 0
      await page.fill('[data-testid="settings-default-aidat"]', '0');
      await page.click('[data-testid="settings-save-btn"]');
      await page.waitForSelector('[data-testid="settings-form-error"]');

      // Save updated valid settings
      await page.fill('[data-testid="settings-complex-name"]', 'Alanya Beach Resort 1 Verified');
      await page.fill('[data-testid="settings-default-aidat"]', '3100');
      await page.fill('[data-testid="settings-bank-iban"]', 'TR880001002148000084125099');

      await Promise.all([
        page.waitForResponse(
          (r) => r.url().includes('/api/v1/admin/settings') && r.request().method() === 'PATCH' && r.status() === 200
        ),
        page.click('[data-testid="settings-save-btn"]'),
      ]);

      await page.waitForSelector('[data-testid="settings-form-error"]', { state: 'detached' });

      // Audit log automatically refreshes and contains admin.settings.updated
      await page.waitForFunction(() => {
        const el = document.querySelector('[data-testid="settings-audit-card"]');
        return Boolean(el && el.textContent && el.textContent.includes('admin.settings.updated'));
      });

      // Reload page cleanly -> verify values rehydrate from D1 (not stale localStorage defaults)
      await page.reload({ waitUntil: 'networkidle' });
      await page.locator('aside nav [data-testid="mgmt-nav-settings"]').click();
      await page.waitForSelector('[data-testid="settings-complex-name"]');
      assert(
        (await page.inputValue('[data-testid="settings-complex-name"]')) === 'Alanya Beach Resort 1 Verified',
        'Expected updated complexName after browser reload'
      );
      assert(
        (await page.inputValue('[data-testid="settings-default-aidat"]')) === '3100',
        'Expected updated defaultAidat 3100 after browser reload'
      );
      assert(
        (await page.inputValue('[data-testid="settings-bank-iban"]')) === 'TR88 0001 0021 4800 0084 1250 99',
        'Expected grouped updated IBAN after browser reload'
      );
    });

    await check('UI ManagementSettings: GET error state + Retry works', async () => {
      let failOnce = true;
      await page.route('**/api/v1/admin/settings', async (route) => {
        if (failOnce && route.request().method() === 'GET') {
          failOnce = false;
          await route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({
              ok: false,
              error: { code: 'INTERNAL_ERROR', message: 'Simulated settings 500' },
            }),
          });
          return;
        }
        await route.continue();
      });

      await page.click('[data-testid="settings-form-refresh-btn"]');
      await page.waitForSelector('[data-testid="settings-form-load-error"]');
      await page.click('[data-testid="settings-form-retry-btn"]');
      await page.waitForSelector('[data-testid="settings-complex-name"]');
      await page.unroute('**/api/v1/admin/settings');
    });

    await check('UI ApartmentsDirectory: real 40 D1 apartments & real D1 owners (no fake seed owners)', async () => {
      // Navigate to Apartments (2nd item in aside nav)
      await page.locator('aside nav button').nth(1).click();
      await page.waitForSelector('[data-testid="apartments-directory-root"]');
      await page.waitForSelector('[data-testid="apartments-row-A-1"]');
      await page.waitForSelector('[data-testid="apartments-row-A-8"]');

      const a8OwnerText = (await page.locator('[data-testid="apartments-owner-A-8"]').innerText()).trim();
      assert(
        a8OwnerText.includes('Owner A8 Sokolov'),
        `Expected real D1 owner on A-8, got "${a8OwnerText}"`
      );
      assert(!a8OwnerText.includes('Ковалёва'), 'Fake seed owner must not appear for A-8');

      const a1OwnerText = (await page.locator('[data-testid="apartments-owner-A-1"]').innerText()).trim();
      assert(
        !a1OwnerText.includes('Иван Соколов'),
        `Unlinked A-1 must not show fake seed owner, got "${a1OwnerText}"`
      );

      // Search by D1 tenant name finds A-8
      await page.fill('[data-testid="apartments-search-input"]', 'Tenant A8 Vlasova');
      await page.waitForSelector('[data-testid="apartments-row-A-8"]');
      assert((await page.locator('[data-testid="apartments-row-A-1"]').count()) === 0, 'Search filter failed');
      await page.fill('[data-testid="apartments-search-input"]', '');
      await page.waitForSelector('[data-testid="apartments-row-A-1"]');
    });

    await check('UI ApartmentDetails: People tab renders real D1 person_apartments links & empty state on A-1', async () => {
      // Open A-8
      await page.locator('[data-testid="apartments-row-A-8"]').click();
      await page.waitForSelector('[data-testid="apartment-details-root"]');
      await page.click('[data-testid="apt-tab-people"]');
      await page.waitForSelector('[data-testid="apt-people-tab"]');

      await page.waitForFunction(() => {
        const el = document.querySelector('[data-testid="apt-people-tab"]');
        return Boolean(el && el.textContent && el.textContent.includes('Owner A8 Sokolov'));
      });

      const a8PeopleText = await page.locator('[data-testid="apt-people-tab"]').innerText();
      assert(a8PeopleText.includes('Owner A8 Sokolov'), 'Owner A8 Sokolov missing in People tab');
      assert(a8PeopleText.includes('Tenant A8 Vlasova'), 'Tenant A8 Vlasova missing in People tab');
      assert(!a8PeopleText.includes('Expired A8 Ghost'), 'Expired link must not appear in People tab');

      // Back to list and open unlinked A-1 -> verifies real empty state (no fake fallback)
      await page.click('[data-testid="apartments-directory-root"]', { timeout: 100 }).catch(async () => {
        await page.locator('[data-testid="apartment-details-root"] button').first().click();
      });
      await page.waitForSelector('[data-testid="apartments-row-A-1"]');
      await page.locator('[data-testid="apartments-row-A-1"]').click();
      await page.waitForSelector('[data-testid="apartment-details-root"]');
      await page.click('[data-testid="apt-tab-people"]');
      await page.waitForSelector('[data-testid="apt-people-empty"]');

      // Verify error + retry on apartments endpoint in Directory
      await page.locator('[data-testid="apartment-details-root"] button').first().click();
      await page.waitForSelector('[data-testid="apartments-directory-root"]');

      let failOnce = true;
      await page.route('**/api/v1/admin/apartments', async (route) => {
        if (failOnce && route.request().method() === 'GET') {
          failOnce = false;
          await route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({
              ok: false,
              error: { code: 'INTERNAL_ERROR', message: 'Simulated apartments 500' },
            }),
          });
          return;
        }
        await route.continue();
      });

      await page.click('[data-testid="apartments-refresh-btn"]');
      await page.waitForSelector('[data-testid="apartments-load-error"]');
      await page.click('[data-testid="apartments-retry-btn"]');
      await page.waitForSelector('[data-testid="apartments-row-A-8"]');
      await page.unroute('**/api/v1/admin/apartments');
    });

    await check('Responsive 344px Galaxy Z Fold 4 & RTL (fa) across Settings, Apartments & ApartmentDetails', async () => {
      await page.setViewportSize({ width: 344, height: 760 });
      await page.waitForTimeout(150);

      // ApartmentsDirectory@344px
      await assertNoHorizontalOverflow(page, 'ApartmentsDirectory@344px');

      // Open A-8 mobile card -> ApartmentDetails@344px + RTL 'fa'
      await page.locator('[data-testid="apartments-mobile-card-A-8"]').click();
      await page.waitForSelector('[data-testid="apartment-details-root"]');
      await page.click('[data-testid="apt-tab-people"]');
      await page.waitForSelector('[data-testid="apt-people-tab"]');
      await assertNoHorizontalOverflow(page, 'ApartmentDetails-People@344px');

      // Navigate to Settings via mobile drawer
      const menuBtn = page.locator('header button[aria-expanded]').first();
      await menuBtn.click();
      await page.locator('[role="dialog"] nav [data-testid="mgmt-nav-settings"]').click();
      await page.waitForSelector('[data-testid="management-settings-root"]');
      await assertNoHorizontalOverflow(page, 'ManagementSettings@344px');

      // Test all 6 languages including RTL 'fa'
      const langSelect = page.locator('header select').first();
      for (const langCode of ['en', 'tr', 'uk', 'bs', 'fa', 'ru'] as const) {
        await langSelect.selectOption(langCode);
        await page.waitForTimeout(100);
        const docDir = await page.evaluate(() => document.documentElement.dir);
        assert(
          docDir === (langCode === 'fa' ? 'rtl' : 'ltr'),
          `Expected dir=${langCode === 'fa' ? 'rtl' : 'ltr'} for ${langCode}, got ${docDir}`
        );
        await assertNoHorizontalOverflow(page, `ManagementSettings@344px-${langCode}`);
      }
    });

    assert(consoleErrors.length === 0, `Uncaught page errors: ${consoleErrors.join('; ')}`);
    console.log(`\nALL ${passed} PHASE 1B CHECKS PASSED!`);
  } finally {
    if (browser) await browser.close();
    await killProcessTree(workerProc);
    if (PERSIST_DIR) {
      fs.rmSync(PERSIST_DIR, { recursive: true, force: true });
    }
    if (workerLogs.length > 0 && process.env.DEBUG_WORKER_LOGS === '1') {
      console.log(workerLogs.join(''));
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
