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
    `abr1-phase1a-${Date.now()}-${randomBytes(4).toString('hex')}.sql`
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
  PERSIST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'abr1-phase1a-persist-'));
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
  } = {}
): Promise<{
  status: number;
  headers: Headers;
  json: { ok: boolean; data?: T; error?: { code: string; message: string } };
}> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.cookie) headers.Cookie = options.cookie;
  if (options.csrfToken) headers['X-CSRF-Token'] = options.csrfToken;
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) headers.Origin = BASE_URL;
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
  console.log('--- ABR1 Phase 1A Admin API, Concurrency & UI Verification Suite ---');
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
    mgr2: {
      id: `per_mgr2_${randomUUID().replace(/-/g, '')}`,
      email: `mgr2.${randomBytes(3).toString('hex')}@abr1.test`,
      pass: randomSecret('Mgr2Pass12'),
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
    invitedNoPwd: {
      id: `per_inv_${randomUUID().replace(/-/g, '')}`,
      email: `invited.${randomBytes(3).toString('hex')}@abr1.test`,
    },
  };

  const hashes = await Promise.all([
    makeHash(users.master.pass),
    makeHash(users.mgr2.pass),
    makeHash(users.accountant.pass),
    makeHash(users.staff.pass),
    makeHash(users.ownerA8.pass),
  ]);

  const nowIso = new Date().toISOString();

  // Seed apartments A-1..A-20 and B-1..B-20 (40 real apartments) + people + roles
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
      (${sqlStr(users.mgr2.id)}, ${sqlStr(users.mgr2.email)}, ${sqlStr(users.mgr2.email.toLowerCase())}, '+90 555 000 00 02', 'Deputy Manager Kaya', 'en', 'active', ${sqlStr(hashes[1])}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(users.accountant.id)}, ${sqlStr(users.accountant.email)}, ${sqlStr(users.accountant.email.toLowerCase())}, '+90 555 000 00 03', 'Accountant Demir', 'tr', 'active', ${sqlStr(hashes[2])}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(users.staff.id)}, ${sqlStr(users.staff.email)}, ${sqlStr(users.staff.email.toLowerCase())}, '+90 555 000 00 04', 'Technician Emre', 'tr', 'active', ${sqlStr(hashes[3])}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(users.ownerA8.id)}, ${sqlStr(users.ownerA8.email)}, ${sqlStr(users.ownerA8.email.toLowerCase())}, '+90 555 000 00 08', 'Owner A8 Sokolov', 'ru', 'active', ${sqlStr(hashes[4])}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)});

    INSERT INTO people (id, email, email_normalized, phone, legal_original_name, preferred_language, status, password_hash, failed_login_count, created_at, updated_at)
    VALUES
      (${sqlStr(users.invitedNoPwd.id)}, ${sqlStr(users.invitedNoPwd.email)}, ${sqlStr(users.invitedNoPwd.email.toLowerCase())}, '+90 555 000 00 09', 'Invited User Without Password', 'en', 'invited', NULL, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)});

    INSERT INTO person_roles (id, person_id, role, is_active, granted_by_person_id, granted_at) VALUES
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.master.id)}, 'MANAGER', 1, NULL, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.mgr2.id)}, 'MANAGER', 1, ${sqlStr(users.master.id)}, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.accountant.id)}, 'ACCOUNTANT', 1, ${sqlStr(users.master.id)}, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.staff.id)}, 'MAINTENANCE_STAFF', 1, ${sqlStr(users.master.id)}, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.ownerA8.id)}, 'PROPERTY_OWNER', 1, ${sqlStr(users.master.id)}, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.invitedNoPwd.id)}, 'TENANT_RESIDENT', 1, ${sqlStr(users.master.id)}, ${sqlStr(nowIso)});

    INSERT INTO person_apartments (id, person_id, apartment_id, relationship_type, is_primary_contact, can_view_finances, is_active, valid_from, created_at, updated_at) VALUES
      (${sqlStr(`pa_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.ownerA8.id)}, 'A-8', 'owner', 1, 1, 1, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}, ${sqlStr(nowIso)});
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
    const sessMgr2 = await loginAsApi(users.mgr2.email, users.mgr2.pass);
    const sessAcc = await loginAsApi(users.accountant.email, users.accountant.pass);
    const sessStaff = await loginAsApi(users.staff.email, users.staff.pass);
    const sessOwner = await loginAsApi(users.ownerA8.email, users.ownerA8.pass);

    // 1. GET /api/v1/admin/apartments RBAC + D1 parity
    await check('GET /api/v1/admin/apartments RBAC (401/403) and D1 parity (40 units)', async () => {
      const unauth = await apiCall('/api/v1/admin/apartments');
      assert(unauth.status === 401, `Expected 401 unauthenticated, got ${unauth.status}`);

      for (const [roleName, sess] of [
        ['ACCOUNTANT', sessAcc],
        ['MAINTENANCE_STAFF', sessStaff],
        ['PROPERTY_OWNER', sessOwner],
      ] as const) {
        const forbidden = await apiCall('/api/v1/admin/apartments', { cookie: sess.cookie });
        assert(
          forbidden.status === 403,
          `Expected 403 for ${roleName} on GET /admin/apartments, got ${forbidden.status}`
        );
      }

      const okRes = await apiCall<{ apartments: Array<{ apartmentId: string; block: string; unitNumber: number }> }>(
        '/api/v1/admin/apartments',
        { cookie: sessMaster.cookie }
      );
      assert(okRes.status === 200 && okRes.json.ok, 'Expected 200 for MANAGER GET /admin/apartments');
      const list = okRes.json.data?.apartments ?? [];
      assert(list.length === 40, `Expected 40 D1 apartments, got ${list.length}`);
      assert(list[0].apartmentId === 'A-1' && list[39].apartmentId === 'B-20', 'Apartment ordering mismatch');
    });

    // 2. PATCH /api/v1/admin/people/:personId/status guards, RBAC, CSRF, suspend/reactivate effects
    await check('PATCH /status RBAC, CSRF, 404, 409 guards, session & token revocation, reactivation', async () => {
      const forbiddenAcc = await apiCall(`/api/v1/admin/people/${users.ownerA8.id}/status`, {
        method: 'PATCH',
        cookie: sessAcc.cookie,
        csrfToken: sessAcc.csrfToken,
        body: { status: 'suspended' },
      });
      assert(forbiddenAcc.status === 403, `Expected 403 for ACCOUNTANT, got ${forbiddenAcc.status}`);

      const noCsrf = await apiCall(`/api/v1/admin/people/${users.ownerA8.id}/status`, {
        method: 'PATCH',
        cookie: sessMaster.cookie,
        body: { status: 'suspended' },
      });
      assert(noCsrf.status === 403, `Expected 403 without CSRF token, got ${noCsrf.status}`);

      const notFound = await apiCall('/api/v1/admin/people/nonexistent-person-999/status', {
        method: 'PATCH',
        cookie: sessMaster.cookie,
        csrfToken: sessMaster.csrfToken,
        body: { status: 'suspended' },
      });
      assert(notFound.status === 404 && notFound.json.error?.code === 'PERSON_NOT_FOUND', 'Expected 404 PERSON_NOT_FOUND');

      const selfSuspend = await apiCall(`/api/v1/admin/people/${users.master.id}/status`, {
        method: 'PATCH',
        cookie: sessMaster.cookie,
        csrfToken: sessMaster.csrfToken,
        body: { status: 'suspended' },
      });
      assert(
        selfSuspend.status === 409 && selfSuspend.json.error?.code === 'CANNOT_SELF_SUSPEND',
        `Expected 409 CANNOT_SELF_SUSPEND, got ${selfSuspend.status} ${selfSuspend.json.error?.code}`
      );

      const masterProtect = await apiCall(`/api/v1/admin/people/${users.master.id}/status`, {
        method: 'PATCH',
        cookie: sessMgr2.cookie,
        csrfToken: sessMgr2.csrfToken,
        body: { status: 'suspended' },
      });
      assert(
        masterProtect.status === 409 && masterProtect.json.error?.code === 'CANNOT_SUSPEND_PROTECTED_MASTER',
        `Expected 409 CANNOT_SUSPEND_PROTECTED_MASTER, got ${masterProtect.status} ${masterProtect.json.error?.code}`
      );

      // Issue activation token for invited user, verify cannot activate without password
      const invActivateFail = await apiCall(`/api/v1/admin/people/${users.invitedNoPwd.id}/status`, {
        method: 'PATCH',
        cookie: sessMaster.cookie,
        csrfToken: sessMaster.csrfToken,
        body: { status: 'active' },
      });
      assert(
        invActivateFail.status === 409 && invActivateFail.json.error?.code === 'ACCOUNT_NOT_ACTIVATED',
        `Expected 409 ACCOUNT_NOT_ACTIVATED, got ${invActivateFail.status} ${invActivateFail.json.error?.code}`
      );

      // Issue token for ownerA8 (recovery), plus create 2 active sessions for ownerA8 to verify exact revocation count
      const ownerSess2 = await loginAsApi(users.ownerA8.email, users.ownerA8.pass);
      const tokenRes = await apiCall<{ tokenId: string; token: string }>(
        `/api/v1/admin/people/${users.ownerA8.id}/tokens`,
        {
          method: 'POST',
          cookie: sessMaster.cookie,
          csrfToken: sessMaster.csrfToken,
          body: { actionType: 'recovery' },
        }
      );
      assert(tokenRes.status === 201 && tokenRes.json.data?.tokenId, 'Failed to issue recovery token for ownerA8');
      const recoveryToken = tokenRes.json.data.token;

      const suspendOwner = await apiCall<{ personId: string; status: string; revokedSessionsCount: number }>(
        `/api/v1/admin/people/${users.ownerA8.id}/status`,
        {
          method: 'PATCH',
          cookie: sessMaster.cookie,
          csrfToken: sessMaster.csrfToken,
          body: { status: 'suspended' },
        }
      );
      assert(suspendOwner.status === 200 && suspendOwner.json.data, 'Failed to suspend ownerA8');
      assert(
        suspendOwner.json.data.status === 'suspended' && suspendOwner.json.data.revokedSessionsCount === 2,
        `Expected revokedSessionsCount=2, got ${suspendOwner.json.data.revokedSessionsCount}`
      );

      // Old sessions must now return 401
      const oldSessionMe = await apiCall('/api/v1/me', { cookie: sessOwner.cookie });
      assert(oldSessionMe.status === 401, `Expected suspended session 1 -> 401, got ${oldSessionMe.status}`);
      const oldSession2Me = await apiCall('/api/v1/me', { cookie: ownerSess2.cookie });
      assert(oldSession2Me.status === 401, `Expected suspended session 2 -> 401, got ${oldSession2Me.status}`);

      // Revoked token must fail recovery completion
      const useRevokedToken = await apiCall('/api/v1/auth/recovery', {
        method: 'POST',
        body: {
          mode: 'complete',
          identifier: users.ownerA8.email,
          token: recoveryToken,
          newPassword: 'NewOwnerPass-2026!',
        },
      });
      assert(
        useRevokedToken.status === 400 && useRevokedToken.json.error?.code === 'INVALID_OR_EXPIRED_TOKEN',
        `Expected 400 INVALID_OR_EXPIRED_TOKEN for revoked recovery token, got ${useRevokedToken.status} ${useRevokedToken.json.error?.code}`
      );

      // Suspended login rejected
      const suspendedLogin = await apiCall('/api/v1/auth/login', {
        method: 'POST',
        body: { identifier: users.ownerA8.email, password: users.ownerA8.pass, rememberMe: false },
      });
      assert(suspendedLogin.status === 401 || suspendedLogin.status === 403, 'Suspended user login must fail');

      // Simulate failed_login_count / locked_until before reactivation
      const futureLock = new Date(Date.now() + 600_000).toISOString();
      runD1Sql(
        `UPDATE people SET failed_login_count = 4, locked_until = ${sqlStr(futureLock)} WHERE id = ${sqlStr(users.ownerA8.id)};`
      );

      // Reactivate ownerA8
      const reactivateOwner = await apiCall<{ personId: string; status: string; revokedSessionsCount: number }>(
        `/api/v1/admin/people/${users.ownerA8.id}/status`,
        {
          method: 'PATCH',
          cookie: sessMaster.cookie,
          csrfToken: sessMaster.csrfToken,
          body: { status: 'active' },
        }
      );
      assert(
        reactivateOwner.status === 200 && reactivateOwner.json.data?.status === 'active',
        'Reactivation failed'
      );

      // Old revoked sessions STILL do not work
      const oldStillDead = await apiCall('/api/v1/me', { cookie: sessOwner.cookie });
      assert(oldStillDead.status === 401, 'Old session must remain revoked after reactivation');

      // failed_login_count and locked_until cleared in D1, fresh login succeeds
      const ownerDbRow = queryD1Json<{ status: string; failed_login_count: number; locked_until: string | null }>(
        `SELECT status, failed_login_count, locked_until FROM people WHERE id = ${sqlStr(users.ownerA8.id)};`
      )[0];
      assert(
        ownerDbRow?.status === 'active' && ownerDbRow.failed_login_count === 0 && ownerDbRow.locked_until === null,
        `Expected cleared lock/count after reactivation, got ${JSON.stringify(ownerDbRow)}`
      );

      const freshOwnerSess = await loginAsApi(users.ownerA8.email, users.ownerA8.pass);
      assert(Boolean(freshOwnerSess.cookie), 'Fresh login after reactivation must succeed');

      // Audit entries recorded for suspended & reactivated
      const auditRows = queryD1Json<{ action: string; metadata_json: string }>(
        `SELECT action, metadata_json FROM audit_log WHERE target_id = ${sqlStr(users.ownerA8.id)} ORDER BY created_at ASC;`
      );
      const actions = auditRows.map((r) => r.action);
      assert(actions.includes('admin.person.suspended'), 'Missing admin.person.suspended audit entry');
      assert(actions.includes('admin.person.reactivated'), 'Missing admin.person.reactivated audit entry');
    });

    // 3. Concurrency Race Test on LAST_MANAGER_REQUIRED (single non-Master manager + 2-manager simultaneous race)
    await check('Atomic LAST_MANAGER_REQUIRED guard (sequential + concurrent Promise.all race)', async () => {
      // Create an isolated temporary scenario:
      // Temporarily demote master & test mgr2 as last manager, then test concurrent race between M3 & M4 (with granted_by_person_id != NULL)
      const m3Id = `per_m3_${randomUUID().replace(/-/g, '')}`;
      const m4Id = `per_m4_${randomUUID().replace(/-/g, '')}`;
      const m3Email = `m3.${randomBytes(3).toString('hex')}@abr1.test`;
      const m4Email = `m4.${randomBytes(3).toString('hex')}@abr1.test`;
      const m3Pass = randomSecret('M3Pass12');
      const m4Pass = randomSecret('M4Pass12');
      const [m3Hash, m4Hash] = await Promise.all([makeHash(m3Pass), makeHash(m4Pass)]);

      runD1Sql(`
        INSERT INTO people (id, email, email_normalized, legal_original_name, preferred_language, status, password_hash, password_algo_version, password_updated_at, failed_login_count, created_at, updated_at)
        VALUES
          (${sqlStr(m3Id)}, ${sqlStr(m3Email)}, ${sqlStr(m3Email)}, 'Race Manager 3', 'en', 'active', ${sqlStr(m3Hash)}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
          (${sqlStr(m4Id)}, ${sqlStr(m4Email)}, ${sqlStr(m4Email)}, 'Race Manager 4', 'en', 'active', ${sqlStr(m4Hash)}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)});

        INSERT INTO person_roles (id, person_id, role, is_active, granted_by_person_id, granted_at) VALUES
          (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(m3Id)}, 'MANAGER', 1, ${sqlStr(users.master.id)}, ${sqlStr(nowIso)}),
          (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(m4Id)}, 'MANAGER', 1, ${sqlStr(users.master.id)}, ${sqlStr(nowIso)});

        -- Temporarily deactivate master & mgr2 MANAGER roles so ONLY m3 and m4 are active MANAGERs (neither is primaryMaster)
        UPDATE person_roles SET is_active = 0, revoked_at = ${sqlStr(nowIso)}
        WHERE person_id IN (${sqlStr(users.master.id)}, ${sqlStr(users.mgr2.id)}) AND role = 'MANAGER';
      `);

      const sessM3 = await loginAsApi(m3Email, m3Pass);
      const sessM4 = await loginAsApi(m4Email, m4Pass);

      // Simultaneous race: M3 tries to suspend M4 while M4 simultaneously tries to suspend M3
      const [resA, resB] = await Promise.all([
        apiCall(`/api/v1/admin/people/${m4Id}/status`, {
          method: 'PATCH',
          cookie: sessM3.cookie,
          csrfToken: sessM3.csrfToken,
          body: { status: 'suspended' },
        }),
        apiCall(`/api/v1/admin/people/${m3Id}/status`, {
          method: 'PATCH',
          cookie: sessM4.cookie,
          csrfToken: sessM4.csrfToken,
          body: { status: 'suspended' },
        }),
      ]);

      const statuses = [resA.status, resB.status].sort((a, b) => a - b);
      const loser = resA.status === 200 ? resB : resA;
      const validLoser =
        (loser.status === 409 && loser.json.error?.code === 'LAST_MANAGER_REQUIRED') ||
        (loser.status === 401 && loser.json.error?.code === 'UNAUTHORIZED');
      assert(
        statuses[0] === 200 && validLoser,
        `Concurrent last-manager race must allow exactly one 200 and reject the other with 409 LAST_MANAGER_REQUIRED or 401 UNAUTHORIZED, got ${JSON.stringify([
          { s: resA.status, e: resA.json.error?.code },
          { s: resB.status, e: resB.json.error?.code },
        ])}`
      );

      // Verify in D1 that at least 1 active MANAGER remains
      const remainingManagers = queryD1Json<{ count: number }>(
        `SELECT COUNT(*) AS count
         FROM person_roles pr
         INNER JOIN people p ON p.id = pr.person_id
         WHERE pr.role = 'MANAGER' AND pr.is_active = 1 AND pr.revoked_at IS NULL AND p.status = 'active';`
      )[0];
      assert(
        Number(remainingManagers?.count ?? 0) === 1,
        `Expected exactly 1 active MANAGER after race, got ${remainingManagers?.count}`
      );

      // Restore master & mgr2 MANAGER roles and clean up temporary race managers for clean UI checks
      runD1Sql(`
        UPDATE person_roles SET is_active = 1, revoked_at = NULL
        WHERE person_id IN (${sqlStr(users.master.id)}, ${sqlStr(users.mgr2.id)}) AND role = 'MANAGER';
        DELETE FROM sessions WHERE person_id IN (${sqlStr(m3Id)}, ${sqlStr(m4Id)});
        DELETE FROM people WHERE id IN (${sqlStr(m3Id)}, ${sqlStr(m4Id)});
      `);
    });

    // 4. Playwright UI Verification (Desktop + 344px Fold 4 + RTL 'fa' + 6 languages)
    browser = await chromium.launch({
      executablePath: CHROMIUM_EXECUTABLE,
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    const page = await context.newPage();
    const consoleErrors: string[] = [];
    page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`));

    await check('UI Login & Navigation to ResidentsManagement (Real D1 Users & Apartments)', async () => {
      await loginInBrowser(page, users.master.email, users.master.pass);

      // Verify Reset Demo Data button is NOT present anywhere
      const navResidentsBtn = page.locator('aside nav button').nth(2);
      await navResidentsBtn.click();
      await page.waitForSelector('[data-testid="residents-management-root"]');
      await page.waitForSelector('[data-testid="residents-list"]');

      // Real D1 users visible (Master Yilmaz, Accountant Demir, Invited User Without Password)
      const listText = await page.locator('[data-testid="residents-list"]').innerText();
      assert(listText.includes('Master Yilmaz'), 'Master Yilmaz missing from ResidentsManagement list');
      assert(listText.includes('Accountant Demir'), 'Accountant Demir missing from ResidentsManagement list');
      assert(listText.includes('Invited User Without Password'), 'Invited user missing from list');

      // Real D1 apartments populated in link dropdown (40 options)
      const aptCount = await page.locator('[data-testid="link-apartment-select"] option').count();
      assert(aptCount === 40, `Expected 40 real D1 apartment options in link dropdown, got ${aptCount}`);
    });

    const createdEmail = `new.resident.${randomBytes(3).toString('hex')}@abr1.test`;
    const createdName = 'New Phase1A Resident';

    await check('UI Create User Validation + Real D1 Creation + Activation Token Issue & Revoke', async () => {
      await page.click('[data-testid="residents-add-btn"]');
      await page.waitForSelector('[data-testid="create-person-form"]');

      // Client validation error when empty
      await page.click('[data-testid="create-person-submit-btn"]');
      await page.waitForSelector('[data-testid="create-person-error"]');

      await page.fill('[data-testid="create-person-name"]', createdName);
      await page.fill('[data-testid="create-person-email"]', createdEmail);
      await page.fill('[data-testid="create-person-phone"]', '+90 555 777 88 99');
      await page.check('[data-testid="create-attach-apartment-checkbox"]');
      await page.selectOption('[data-testid="create-person-apt"]', 'B-12');
      await page.selectOption('[data-testid="create-person-rel"]', 'owner');

      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/v1/admin/people') && r.request().method() === 'POST' && r.status() === 201),
        page.click('[data-testid="create-person-submit-btn"]'),
      ]);

      await page.waitForSelector('[data-testid="residents-list"]');
      const createdRow = page.locator('[data-testid="residents-list"]', { hasText: createdName });
      assert((await createdRow.count()) > 0, 'Created user did not appear in ResidentsManagement list');

      // Verify in D1
      const d1Created = queryD1Json<{ id: string; status: string }>(
        `SELECT id, status FROM people WHERE email_normalized = ${sqlStr(createdEmail.toLowerCase())};`
      );
      assert(d1Created.length === 1 && d1Created[0].status === 'invited', 'Created user missing in D1');
      const createdPersonId = d1Created[0].id;

      // Issue activation token via UI -> verify modal -> revoke token
      await page.click(`[data-testid="resident-row-${createdPersonId}"]`);
      const recoveryDisabled = await page.isDisabled('[data-testid="inspector-issue-recovery-btn"]');
      assert(recoveryDisabled, 'Recovery button must be disabled for invited user');

      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/tokens') && r.status() === 201),
        page.click('[data-testid="inspector-issue-activation-btn"]'),
      ]);
      await page.waitForSelector('[data-testid="one-time-token-modal"]');
      const issuedTok = (await page.locator('[data-testid="issued-token-value"]').innerText()).trim();
      assert(issuedTok.length > 20, 'Issued token value looks empty');

      // Revoke issued token from modal
      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/v1/admin/tokens/') && r.request().method() === 'DELETE' && r.status() === 200),
        page.click('[data-testid="revoke-token-btn"]'),
      ]);
      await page.waitForSelector('[data-testid="one-time-token-modal"]', { state: 'detached' });
    });

    await check('UI Edit Roles + Link/Finance/Unlink Apartment + Suspend/Reactivate + Error Mapping', async () => {
      // Select created user
      const createdRow = queryD1Json<{ id: string }>(
        `SELECT id FROM people WHERE email_normalized = ${sqlStr(createdEmail.toLowerCase())};`
      )[0];
      const pid = createdRow.id;

      await page.click(`[data-testid="resident-row-${pid}"]`);

      // Add PROPERTY_OWNER role
      await page.check('[data-testid="inspector-role-checkbox-PROPERTY_OWNER"]');
      await Promise.all([
        page.waitForResponse((r) => r.url().includes(`/api/v1/admin/people/${pid}/roles`) && r.status() === 200),
        page.click('[data-testid="inspector-save-roles-btn"]'),
      ]);

      // Link another apartment A-5 with finance access false -> toggle finance -> unlink A-5 (tests relationshipId!)
      await page.selectOption('[data-testid="link-apartment-select"]', 'A-5');
      await page.selectOption('[data-testid="link-relationship-select"]', 'tenant');
      await Promise.all([
        page.waitForResponse((r) => r.url().includes(`/api/v1/admin/people/${pid}/apartments`) && r.status() === 200),
        page.click('[data-testid="link-apartment-submit-btn"]'),
      ]);
      await page.waitForSelector('[data-testid="inspector-apt-link-A-5"]');

      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/finance-access') && r.status() === 200),
        page.click('[data-testid="toggle-finance-A-5"]'),
      ]);

      await Promise.all([
        page.waitForResponse((r) => r.url().includes(`/api/v1/admin/people/${pid}/apartments/`) && r.request().method() === 'DELETE' && r.status() === 200),
        page.click('[data-testid="unlink-apt-A-5"]'),
      ]);
      await page.waitForSelector('[data-testid="inspector-apt-link-A-5"]', { state: 'detached' });

      // Trying to reactivate invited user without password shows inline ACCOUNT_NOT_ACTIVATED after suspending
      await Promise.all([
        page.waitForResponse((r) => r.url().includes(`/api/v1/admin/people/${pid}/status`) && r.status() === 200),
        page.click('[data-testid="inspector-toggle-status-btn"]'),
      ]);
      await Promise.all([
        page.waitForResponse((r) => r.url().includes(`/api/v1/admin/people/${pid}/status`) && r.status() === 409),
        page.click('[data-testid="inspector-toggle-status-btn"]'),
      ]);
      await page.waitForSelector('[data-testid="inspector-security-error"]');

      // Protected Master error in UI when Master tries to suspend self
      await page.click(`[data-testid="resident-row-${users.master.id}"]`);
      await Promise.all([
        page.waitForResponse((r) => r.url().includes(`/api/v1/admin/people/${users.master.id}/status`) && r.status() === 409),
        page.click('[data-testid="inspector-toggle-status-btn"]'),
      ]);
      await page.waitForSelector('[data-testid="inspector-security-error"]');

      // Suspend & reactivate real active user ownerA8
      await page.click(`[data-testid="resident-row-${users.ownerA8.id}"]`);
      await Promise.all([
        page.waitForResponse((r) => r.url().includes(`/api/v1/admin/people/${users.ownerA8.id}/status`) && r.status() === 200),
        page.click('[data-testid="inspector-toggle-status-btn"]'),
      ]);
      await Promise.all([
        page.waitForResponse((r) => r.url().includes(`/api/v1/admin/people/${users.ownerA8.id}/status`) && r.status() === 200),
        page.click('[data-testid="inspector-toggle-status-btn"]'),
      ]);

      // Empty filter + Reset filters check
      await page.fill('[data-testid="residents-search-input"]', 'zzz-no-such-user-999');
      await page.waitForSelector('[data-testid="residents-empty-state"]');
      await page.click('[data-testid="residents-reset-filters-btn"]');
      await page.waitForSelector('[data-testid="residents-list"]');
    });

    await check('UI Error State + Retry on ResidentsManagement (via route intercept)', async () => {
      let failOnce = true;
      await page.route('**/api/v1/admin/people*', async (route) => {
        if (failOnce && route.request().method() === 'GET') {
          failOnce = false;
          await route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({
              ok: false,
              error: { code: 'INTERNAL_ERROR', message: 'Simulated 500 failure' },
            }),
          });
          return;
        }
        await route.continue();
      });

      await page.click('[data-testid="residents-refresh-btn"]');
      await page.waitForSelector('[data-testid="residents-error-state"]');
      await page.click('[data-testid="residents-retry-btn"]');
      await page.waitForSelector('[data-testid="residents-list"]');
      await page.unroute('**/api/v1/admin/people*');
    });

    await check('UI ManagementSettings: No Reset Demo Button, Real D1 Staff & Real Audit Log', async () => {
      // Navigate to Settings (last item in sidebar nav)
      await page.locator('aside nav button').last().click();
      await page.waitForSelector('[data-testid="management-settings-root"]');
      await page.waitForSelector('[data-testid="settings-staff-list"]');
      await page.waitForSelector('[data-testid="settings-audit-card"]');

      // Confirm Reset Demo Data button is completely removed
      const bodyText = await page.locator('[data-testid="management-settings-root"]').innerText();
      assert(!/reset demo|сбросить демо|demo verisini/i.test(bodyText), 'Reset Demo button/text must not exist');

      // Real D1 staff visible
      const staffText = await page.locator('[data-testid="settings-staff-list"]').innerText();
      assert(staffText.includes('Master Yilmaz'), 'Master Yilmaz missing from Settings staff');
      assert(staffText.includes('Accountant Demir'), 'Accountant Demir missing from Settings staff');
      assert(staffText.includes('Technician Emre'), 'Technician Emre missing from Settings staff');
      assert(!staffText.includes('Owner A8 Sokolov'), 'Non-staff resident must not appear in staff card');

      // Real D1 audit entries visible with mapped actor names
      const auditText = await page.locator('[data-testid="settings-audit-card"]').innerText();
      assert(auditText.includes('admin.person.suspended'), 'Expected admin.person.suspended in real audit log');
      assert(auditText.includes('admin.person.reactivated'), 'Expected admin.person.reactivated in real audit log');
      assert(auditText.includes('Master Yilmaz'), 'Expected actorPersonId mapped to Master Yilmaz');

      // Audit local search empty state + clear
      await page.fill('[data-testid="settings-audit-search"]', 'zzz-missing-audit');
      await page.waitForSelector('[data-testid="settings-audit-empty"]');
      await page.fill('[data-testid="settings-audit-search"]', '');
      await page.waitForSelector('[data-testid="settings-audit-card"] [data-adaptive-view="table"]');
    });

    await check('Responsive 344px Galaxy Z Fold 4 & RTL (fa) + 6-language check', async () => {
      await page.setViewportSize({ width: 344, height: 760 });
      await page.waitForTimeout(150);
      await assertNoHorizontalOverflow(page, 'ManagementSettings@344px');

      // Switch to Residents via mobile drawer
      const menuBtn = page.locator('header button[aria-expanded]').first();
      await menuBtn.click();
      await page.locator('[role="dialog"] nav button').nth(2).click();
      await page.waitForSelector('[data-testid="residents-management-root"]');
      await assertNoHorizontalOverflow(page, 'ResidentsManagement@344px');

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
        await assertNoHorizontalOverflow(page, `ResidentsManagement@344px-${langCode}`);
      }
    });

    assert(consoleErrors.length === 0, `Uncaught page errors: ${consoleErrors.join('; ')}`);
    console.log(`\nALL ${passed} PHASE 1A CHECKS PASSED!`);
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
