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
    `abr1-apt-hist-${Date.now()}-${randomBytes(4).toString('hex')}.sql`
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
  PERSIST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'abr1-apt-hist-persist-'));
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
      // poll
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
  console.log('--- ABR1 Apartments, Ownership & Audit History 20-Scenario Verification Suite ---');
  assert(fs.existsSync(CHROMIUM_EXECUTABLE), `Chromium binary missing at ${CHROMIUM_EXECUTABLE}`);

  console.log('  [PREP] Building frontend bundle via vite build...');
  execFileSync(process.execPath, [VITE_BIN, 'build'], { stdio: 'pipe' });

  resetCleanMigrations();

  const users = {
    manager: {
      id: `per_mgr_${randomUUID().replace(/-/g, '')}`,
      email: `mgr.${randomBytes(3).toString('hex')}@abr1.test`,
      pass: randomSecret('MgrPass12'),
      name: 'Manager Yilmaz',
    },
    accountant: {
      id: `per_acc_${randomUUID().replace(/-/g, '')}`,
      email: `acc.${randomBytes(3).toString('hex')}@abr1.test`,
      pass: randomSecret('AccPass12'),
      name: 'Accountant Demir',
    },
    staff: {
      id: `per_stf_${randomUUID().replace(/-/g, '')}`,
      email: `stf.${randomBytes(3).toString('hex')}@abr1.test`,
      pass: randomSecret('StfPass12'),
      name: 'Technician Emre',
    },
    ownerA5: {
      id: `per_own5_${randomUUID().replace(/-/g, '')}`,
      email: `owner.a5.${randomBytes(3).toString('hex')}@abr1.test`,
      pass: randomSecret('Own5Pass12'),
      name: 'Owner A5 Kovaleva',
    },
    tenantA5: {
      id: `per_ten5_${randomUUID().replace(/-/g, '')}`,
      email: `tenant.a5.${randomBytes(3).toString('hex')}@abr1.test`,
      pass: randomSecret('Ten5Pass12'),
      name: 'Tenant A5 Orlov',
    },
    ownerAlpha: {
      id: `per_alpha_${randomUUID().replace(/-/g, '')}`,
      email: `alpha.${randomBytes(3).toString('hex')}@abr1.test`,
      pass: randomSecret('AlpPass12'),
      name: 'Alpha Owner One',
    },
    ownerBeta: {
      id: `per_beta_${randomUUID().replace(/-/g, '')}`,
      email: `beta.${randomBytes(3).toString('hex')}@abr1.test`,
      pass: randomSecret('BetPass12'),
      name: 'Beta CoOwner Two',
    },
    spouseOne: {
      id: `per_sp1_${randomUUID().replace(/-/g, '')}`,
      email: `spouse1.${randomBytes(3).toString('hex')}@abr1.test`,
      pass: randomSecret('Sp1Pass12'),
      name: 'Spouse Husband A1',
    },
    spouseTwo: {
      id: `per_sp2_${randomUUID().replace(/-/g, '')}`,
      email: `spouse2.${randomBytes(3).toString('hex')}@abr1.test`,
      pass: randomSecret('Sp2Pass12'),
      name: 'Spouse Wife A1',
    },
    tenantA1: {
      id: `per_ten1_${randomUUID().replace(/-/g, '')}`,
      email: `tenant.a1.${randomBytes(3).toString('hex')}@abr1.test`,
      pass: randomSecret('Ten1Pass12'),
      name: 'Tenant A1 Kara',
    },
  };

  const hashes = await Promise.all(
    Object.values(users).map((u) => makeHash(u.pass))
  );

  const nowIso = new Date().toISOString();
  const pastIso = '2025-01-01T00:00:00.000Z';

  const aptValues: string[] = [];
  for (const block of ['A', 'B'] as const) {
    for (let u = 1; u <= 20; u += 1) {
      const id = `${block}-${u}`;
      const floor = Math.ceil(u / 4);
      const layout = u % 3 === 0 ? '3+1' : u % 2 === 0 ? '2+1' : '1+1';
      aptValues.push(
        `(${sqlStr(id)}, ${sqlStr(block)}, ${u}, ${floor}, ${sqlStr(layout)}, 'unknown', ${sqlStr(nowIso)}, ${sqlStr(nowIso)})`
      );
    }
  }

  const userList = Object.values(users);
  const peopleValues = userList.map((u, idx) => {
    const phone = `+90 555 000 00 ${String(idx + 1).padStart(2, '0')}`;
    return `(${sqlStr(u.id)}, ${sqlStr(u.email)}, ${sqlStr(u.email.toLowerCase())}, ${sqlStr(phone)}, ${sqlStr(u.name)}, 'ru', 'active', ${sqlStr(hashes[idx])}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)})`;
  });

  const a5RelOwnerId = `pa_a5_own_${randomUUID().replace(/-/g, '')}`;
  const a5RelTenantId = `pa_a5_ten_${randomUUID().replace(/-/g, '')}`;
  const reqA5Id = `req_a5_${randomUUID().replace(/-/g, '')}`;

  runD1Sql(`
    INSERT INTO apartments (id, block, unit_number, floor, layout, occupancy_status, created_at, updated_at)
    VALUES ${aptValues.join(',\n      ')};

    INSERT INTO people (id, email, email_normalized, phone, legal_original_name, preferred_language, status, password_hash, password_algo_version, password_updated_at, failed_login_count, created_at, updated_at)
    VALUES ${peopleValues.join(',\n      ')};

    INSERT INTO person_roles (id, person_id, role, is_active, granted_by_person_id, granted_at) VALUES
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.manager.id)}, 'MANAGER', 1, NULL, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.accountant.id)}, 'ACCOUNTANT', 1, ${sqlStr(users.manager.id)}, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.staff.id)}, 'MAINTENANCE_STAFF', 1, ${sqlStr(users.manager.id)}, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.ownerA5.id)}, 'PROPERTY_OWNER', 1, ${sqlStr(users.manager.id)}, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.tenantA5.id)}, 'TENANT_RESIDENT', 1, ${sqlStr(users.manager.id)}, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.ownerAlpha.id)}, 'PROPERTY_OWNER', 1, ${sqlStr(users.manager.id)}, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.ownerBeta.id)}, 'PROPERTY_OWNER', 1, ${sqlStr(users.manager.id)}, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.spouseOne.id)}, 'PROPERTY_OWNER', 1, ${sqlStr(users.manager.id)}, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.spouseTwo.id)}, 'PROPERTY_OWNER', 1, ${sqlStr(users.manager.id)}, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.tenantA1.id)}, 'TENANT_RESIDENT', 1, ${sqlStr(users.manager.id)}, ${sqlStr(nowIso)});

    INSERT INTO person_apartments (id, person_id, apartment_id, relationship_type, is_primary_contact, can_view_finances, is_active, valid_from, valid_to, created_at, updated_at) VALUES
      (${sqlStr(a5RelOwnerId)}, ${sqlStr(users.ownerA5.id)}, 'A-5', 'owner', 1, 1, 1, ${sqlStr(pastIso)}, NULL, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(a5RelTenantId)}, ${sqlStr(users.tenantA5.id)}, 'A-5', 'tenant', 0, 0, 1, ${sqlStr(pastIso)}, NULL, ${sqlStr(nowIso)}, ${sqlStr(nowIso)});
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

    const sessMgr = await loginAsApi(users.manager.email, users.manager.pass);
    const sessAcc = await loginAsApi(users.accountant.email, users.accountant.pass);
    const sessStf = await loginAsApi(users.staff.email, users.staff.pass);
    const sessOwn5 = await loginAsApi(users.ownerA5.email, users.ownerA5.pass);
    const sessTen5 = await loginAsApi(users.tenantA5.email, users.tenantA5.pass);

    // Seed real Finance charge (2400 TRY) & partial payment (1000 TRY) on A-5 via real API before unit rename
    const chgRes = await apiCall<{ id: string }>('/api/v1/finances/charges', {
      method: 'POST',
      cookie: sessMgr.cookie,
      csrfToken: sessMgr.csrfToken,
      body: {
        idempotencyKey: `chg-a5-${randomUUID()}`,
        apartmentId: 'A-5',
        periodKey: '2026-11',
        chargeKind: 'monthly_aidat',
        title: 'November 2026 Aidat A-5',
        currency: 'TRY',
        amount: '2400.00',
        dueDate: '2026-11-15',
      },
    });
    assert(chgRes.status === 201 && chgRes.json.ok, `Seed charge on A-5 failed: ${JSON.stringify(chgRes)}`);

    const payRes = await apiCall<{ id: string; receiptCode: string }>('/api/v1/finances/payments', {
      method: 'POST',
      cookie: sessMgr.cookie,
      csrfToken: sessMgr.csrfToken,
      body: {
        idempotencyKey: `pay-a5-${randomUUID()}`,
        apartmentId: 'A-5',
        paymentDate: '2026-11-05',
        periodKey: '2026-11',
        method: 'bank_transfer',
        currency: 'TRY',
        amount: '1000.00',
        comment: 'Partial A-5 payment before unit change',
      },
    });
    assert(payRes.status === 201 && payRes.json.ok, `Seed payment on A-5 failed: ${JSON.stringify(payRes)}`);

    const reqCreateRes = await apiCall<{ request: { id: string } }>('/api/v1/requests', {
      method: 'POST',
      cookie: sessOwn5.cookie,
      csrfToken: sessOwn5.csrfToken,
      body: {
        scopeType: 'apartment',
        apartmentId: 'A-5',
        category: 'plumbing',
        priority: 'NORMAL',
        title: 'A5 Water Pressure Check',
        description: 'Initial request attached to apartment A-5 before unit rename',
      },
    });
    assert(
      reqCreateRes.status === 201 && reqCreateRes.json.ok && reqCreateRes.json.data?.request.id,
      `Seed Service Desk request on A-5 failed: ${JSON.stringify(reqCreateRes)}`
    );
    const createdReqA5Id = reqCreateRes.json.data.request.id;

    browser = await chromium.launch({
      executablePath: CHROMIUM_EXECUTABLE,
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    const consoleErrors: string[] = [];
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    await loginInBrowser(page, users.manager.email, users.manager.pass);

    // Scenario 1: Create new apartment via UI -> displays A-21, auto-creates finance state, survives reload
    await check('Scenario 1: Create new apartment (A-21) via UI & verify D1 + finance state + reload', async () => {
      await page.locator('aside nav button').nth(1).click();
      await page.waitForSelector('[data-testid="apartments-directory-root"]');
      await page.waitForSelector('[data-testid="apartments-create-btn"]');

      await page.click('[data-testid="apartments-create-btn"]');
      await page.waitForSelector('[data-testid="create-apartment-form"]');
      await page.selectOption('[data-testid="create-apt-block"]', 'A');
      await page.fill('[data-testid="create-apt-unit"]', '21');
      await page.fill('[data-testid="create-apt-floor"]', '6');
      await page.fill('[data-testid="create-apt-layout"]', '3+1');
      await page.selectOption('[data-testid="create-apt-occupancy"]', 'owner_occupied');

      await Promise.all([
        page.waitForResponse(
          (r) => r.url().includes('/api/v1/admin/apartments') && r.request().method() === 'POST' && r.status() === 201
        ),
        page.click('[data-testid="create-apt-submit"]'),
      ]);

      await page.waitForSelector('[data-testid="apartments-row-A-21"]');
      const rowText = (await page.locator('[data-testid="apartments-row-A-21"]').innerText()).trim();
      assert(rowText === 'A-21', `Expected A-21 display code, got ${rowText}`);

      // Verify finance state auto-initializes when queried
      const finList = await apiCall<{ apartments: Array<{ apartmentId: string; unitNumber: number }> }>(
        '/api/v1/finances/apartments',
        { cookie: sessMgr.cookie }
      );
      assert(
        finList.status === 200 && finList.json.data?.apartments.some((a) => a.apartmentId === 'A-21' && a.unitNumber === 21),
        'Expected A-21 in finance apartments'
      );

      // Survives page reload
      await page.reload({ waitUntil: 'networkidle' });
      await page.locator('aside nav button').nth(1).click();
      await page.waitForSelector('[data-testid="apartments-row-A-21"]');

      const auditRows = queryD1Json<{ action: string }>(
        "SELECT action FROM audit_log WHERE action = 'admin.apartment.created' AND target_id = 'A-21';"
      );
      assert(auditRows.length === 1, 'Expected admin.apartment.created audit entry for A-21');
    });

    // Scenario 2: Edit floor / layout / occupancyStatus -> persisted + audit_log diff
    await check('Scenario 2: Edit floor, layout & occupancyStatus via UI -> persisted in D1 & audit_log', async () => {
      await page.locator('[data-testid="apartments-row-A-21"]').click();
      await page.waitForSelector('[data-testid="apartment-details-root"]');
      await page.click('[data-testid="apt-edit-params-btn"]');
      await page.fill('[data-testid="apt-params-floor"]', '7');
      await page.fill('[data-testid="apt-params-layout"]', '4+1');
      await page.selectOption('[data-testid="apt-params-occupancy"]', 'under_renovation');

      await Promise.all([
        page.waitForResponse(
          (r) => r.url().includes('/api/v1/admin/apartments/A-21') && r.request().method() === 'PATCH' && r.status() === 200
        ),
        page.click('[data-testid="apt-params-save-btn"]'),
      ]);

      const dbRow = queryD1Json<{ floor: number; layout: string; occupancy_status: string }>(
        "SELECT floor, layout, occupancy_status FROM apartments WHERE id = 'A-21';"
      );
      assert(
        dbRow[0]?.floor === 7 && dbRow[0]?.layout === '4+1' && dbRow[0]?.occupancy_status === 'under_renovation',
        `Unexpected DB values after edit: ${JSON.stringify(dbRow)}`
      );

      const audits = queryD1Json<{ action: string }>(
        "SELECT action FROM audit_log WHERE target_id = 'A-21' AND action IN ('admin.apartment.updated', 'admin.apartment.occupancy_updated');"
      );
      assert(audits.length === 2, `Expected 2 audit events (updated + occupancy_updated), got ${audits.length}`);
    });

    // Scenario 3: Occupancy status update via /occupancy across canonical statuses
    await check('Scenario 3: Occupancy status update across canonical statuses + invalid status rejection', async () => {
      for (const st of ['vacant', 'rented', 'temporarily_unoccupied', 'under_renovation', 'owner_occupied'] as const) {
        const res = await apiCall<{ apartment: { occupancyStatus: string } }>(
          '/api/v1/admin/apartments/A-21/occupancy',
          {
            method: 'PATCH',
            cookie: sessMgr.cookie,
            csrfToken: sessMgr.csrfToken,
            body: { occupancyStatus: st },
          }
        );
        assert(
          res.status === 200 && res.json.data?.apartment.occupancyStatus === st,
          `Expected occupancy ${st}, got ${JSON.stringify(res)}`
        );
      }

      // Also test UI occupancy modal
      await page.click('[data-testid="apt-edit-occupancy-btn"]');
      await page.selectOption('[data-testid="apt-occupancy-select"]', 'rented');
      await Promise.all([
        page.waitForResponse(
          (r) => r.url().includes('/api/v1/admin/apartments/A-21/occupancy') && r.status() === 200
        ),
        page.click('[data-testid="apt-occupancy-save-btn"]'),
      ]);

      const badOcc = await apiCall('/api/v1/admin/apartments/A-21/occupancy', {
        method: 'PATCH',
        cookie: sessMgr.cookie,
        csrfToken: sessMgr.csrfToken,
        body: { occupancyStatus: 'not_a_real_status' },
      });
      assert(
        badOcc.status === 400 && badOcc.json.error?.code === 'INVALID_OCCUPANCY_STATUS',
        `Expected 400 INVALID_OCCUPANCY_STATUS, got ${JSON.stringify(badOcc)}`
      );
    });

    // Scenario 4: Duplicate (block, unitNumber) conflict -> 409 APARTMENT_UNIT_CONFLICT
    await check('Scenario 4: Duplicate (block, unitNumber) rejected with 409 APARTMENT_UNIT_CONFLICT', async () => {
      const dupCreate = await apiCall('/api/v1/admin/apartments', {
        method: 'POST',
        cookie: sessMgr.cookie,
        csrfToken: sessMgr.csrfToken,
        body: { block: 'A', unitNumber: 21, occupancyStatus: 'vacant' },
      });
      assert(
        dupCreate.status === 409 && dupCreate.json.error?.code === 'APARTMENT_UNIT_CONFLICT',
        `Expected 409 APARTMENT_UNIT_CONFLICT on create, got ${JSON.stringify(dupCreate)}`
      );

      // UI unit conflict check when editing unit to an existing (A, 1)
      await page.click('[data-testid="apt-edit-unit-btn"]');
      await page.selectOption('[data-testid="edit-unit-block"]', 'A');
      await page.fill('[data-testid="edit-unit-number"]', '1');
      await page.click('[data-testid="edit-unit-submit"]');
      await page.waitForSelector('[data-testid="edit-unit-error"]');
      await page.keyboard.press('Escape');
      await page.waitForSelector('[data-testid="edit-unit-error"]', { state: 'detached' }).catch(() => undefined);
    });

    // Scenario 5: Protected /unit change on A-5 -> B-25 preserves apartments.id='A-5' & dependencies
    await check('Scenario 5: Protected block/unit change (A-5 -> B-25) preserves internal PK & dependencies', async () => {
      // Standard PATCH /apartments/A-5 must reject block/unitNumber
      const rejectedStd = await apiCall('/api/v1/admin/apartments/A-5', {
        method: 'PATCH',
        cookie: sessMgr.cookie,
        csrfToken: sessMgr.csrfToken,
        body: { block: 'B', unitNumber: 25 },
      });
      assert(
        rejectedStd.status === 400 && rejectedStd.json.error?.code === 'USE_PROTECTED_UNIT_ENDPOINT',
        `Expected 400 USE_PROTECTED_UNIT_ENDPOINT, got ${JSON.stringify(rejectedStd)}`
      );

      // Navigate to A-5 in UI and change unit to B-25 via protected modal
      await page.locator('[data-testid="apartment-details-root"] button').first().click();
      await page.waitForSelector('[data-testid="apartments-row-A-5"]');
      await page.locator('[data-testid="apartments-row-A-5"]').click();
      await page.waitForSelector('[data-testid="apartment-details-root"]');

      await page.click('[data-testid="apt-edit-unit-btn"]');
      await page.selectOption('[data-testid="edit-unit-block"]', 'B');
      await page.fill('[data-testid="edit-unit-number"]', '25');
      await page.fill('[data-testid="edit-unit-reason"]', 'Renumbering A-05 to B-25');

      await Promise.all([
        page.waitForResponse(
          (r) => r.url().includes('/api/v1/admin/apartments/A-5/unit') && r.request().method() === 'PATCH' && r.status() === 200
        ),
        page.click('[data-testid="edit-unit-submit"]'),
      ]);

      await page.waitForFunction(() => document.body.innerText.includes('B-25'));

      const aptDb = queryD1Json<{ id: string; block: string; unit_number: number }>(
        "SELECT id, block, unit_number FROM apartments WHERE id = 'A-5';"
      );
      assert(
        aptDb.length === 1 && aptDb[0].id === 'A-5' && aptDb[0].block === 'B' && aptDb[0].unit_number === 25,
        `Unexpected A-5 row after unit change: ${JSON.stringify(aptDb)}`
      );

      const unitAudit = queryD1Json<{ metadata_json: string }>(
        "SELECT metadata_json FROM audit_log WHERE action = 'admin.apartment.unit_changed' AND target_id = 'A-5';"
      );
      assert(unitAudit.length === 1, 'Expected admin.apartment.unit_changed audit row');
      const parsedAudit = JSON.parse(unitAudit[0].metadata_json) as Record<string, unknown>;
      assert(
        parsedAudit.previousFormattedCode === 'A-05' &&
          parsedAudit.formattedCode === 'B-25' &&
          parsedAudit.reason === 'Renumbering A-05 to B-25',
        `Unexpected unit_changed metadata: ${unitAudit[0].metadata_json}`
      );
    });

    // Scenario 6: Link 1 active owner on A-21 via UI
    await check('Scenario 6: Link 1 active owner on A-21 via UI', async () => {
      await page.locator('[data-testid="apartment-details-root"] button').first().click();
      await page.waitForSelector('[data-testid="apartments-row-A-21"]');
      await page.locator('[data-testid="apartments-row-A-21"]').click();
      await page.waitForSelector('[data-testid="apartment-details-root"]');

      await page.click('[data-testid="apt-tab-people"]');
      await page.waitForSelector('[data-testid="apt-add-person-btn"]');
      await page.click('[data-testid="apt-add-person-btn"]');
      await page.selectOption('[data-testid="apt-rel-person-select"]', users.ownerAlpha.id);
      await page.selectOption('[data-testid="apt-rel-type-select"]', 'owner');
      await page.check('[data-testid="apt-rel-primary-checkbox"]');
      await page.check('[data-testid="apt-rel-finance-checkbox"]');

      await Promise.all([
        page.waitForResponse(
          (r) =>
            r.url().includes(`/api/v1/admin/people/${users.ownerAlpha.id}/apartments`) &&
            r.request().method() === 'POST' &&
            r.status() === 200
        ),
        page.click('[data-testid="apt-rel-save-btn"]'),
      ]);

      await page.waitForFunction(() => {
        const el = document.querySelector('[data-testid="apt-people-tab"]');
        return Boolean(el && el.textContent?.includes('Alpha Owner One'));
      });
    });

    // Scenario 7: Link 2 simultaneous active owners on A-21
    await check('Scenario 7: Link 2nd simultaneous active owner on A-21', async () => {
      await page.click('[data-testid="apt-add-person-btn"]');
      await page.selectOption('[data-testid="apt-rel-person-select"]', users.ownerBeta.id);
      await page.selectOption('[data-testid="apt-rel-type-select"]', 'owner');
      await Promise.all([
        page.waitForResponse(
          (r) =>
            r.url().includes(`/api/v1/admin/people/${users.ownerBeta.id}/apartments`) &&
            r.request().method() === 'POST' &&
            r.status() === 200
        ),
        page.click('[data-testid="apt-rel-save-btn"]'),
      ]);

      await page.waitForFunction(() => {
        const el = document.querySelector('[data-testid="apt-people-tab"]');
        return Boolean(
          el &&
            el.textContent?.includes('Alpha Owner One') &&
            el.textContent?.includes('Beta CoOwner Two')
        );
      });

      const activeOwners = queryD1Json<{ count: number }>(
        "SELECT COUNT(*) AS count FROM person_apartments WHERE apartment_id = 'A-21' AND relationship_type = 'owner' AND is_active = 1;"
      );
      assert(Number(activeOwners[0]?.count) === 2, 'Expected 2 active simultaneous owners on A-21');
    });

    // Scenario 8 & 9: Link owner + co_owner (spouses) + tenant on A-1 -> separated cleanly in UI
    let spouseTwoRelId = '';
    await check('Scenario 8: Link owner + co_owner (spouses) simultaneously on A-1', async () => {
      const r1 = await apiCall<{ relationshipId: string }>(
        `/api/v1/admin/people/${users.spouseOne.id}/apartments`,
        {
          method: 'POST',
          cookie: sessMgr.cookie,
          csrfToken: sessMgr.csrfToken,
          body: {
            apartmentId: 'A-1',
            relationshipType: 'owner',
            isPrimaryContact: true,
            canViewFinances: true,
            validFrom: '2025-02-01',
          },
        }
      );
      assert(r1.status === 200, `Expected 200 linking spouseOne, got ${JSON.stringify(r1)}`);

      const r2 = await apiCall<{ relationshipId: string }>(
        `/api/v1/admin/people/${users.spouseTwo.id}/apartments`,
        {
          method: 'POST',
          cookie: sessMgr.cookie,
          csrfToken: sessMgr.csrfToken,
          body: {
            apartmentId: 'A-1',
            relationshipType: 'co_owner',
            isPrimaryContact: false,
            canViewFinances: true,
            validFrom: '2025-02-01',
          },
        }
      );
      assert(r2.status === 200 && r2.json.data?.relationshipId, `Expected 200 linking spouseTwo, got ${JSON.stringify(r2)}`);
      spouseTwoRelId = r2.json.data.relationshipId;
    });

    let tenantA1RelId = '';
    await check('Scenario 9: Link tenant alongside owner + co_owner on A-1 -> sections separated cleanly', async () => {
      const r3 = await apiCall<{ relationshipId: string }>(
        `/api/v1/admin/people/${users.tenantA1.id}/apartments`,
        {
          method: 'POST',
          cookie: sessMgr.cookie,
          csrfToken: sessMgr.csrfToken,
          body: {
            apartmentId: 'A-1',
            relationshipType: 'tenant',
            isPrimaryContact: false,
            canViewFinances: false,
            validFrom: '2025-03-01',
          },
        }
      );
      assert(r3.status === 200 && r3.json.data?.relationshipId, 'Expected 200 linking tenantA1');
      tenantA1RelId = r3.json.data.relationshipId;

      await page.locator('[data-testid="apartment-details-root"] button').first().click();
      await page.waitForSelector('[data-testid="apartments-row-A-1"]');
      await page.locator('[data-testid="apartments-row-A-1"]').click();
      await page.waitForSelector('[data-testid="apartment-details-root"]');
      await page.click('[data-testid="apt-tab-people"]');
      await page.waitForSelector('[data-testid="apt-people-tab"]');

      const peopleTabText = await page.locator('[data-testid="apt-people-tab"]').innerText();
      assert(
        peopleTabText.includes('Spouse Husband A1') &&
          peopleTabText.includes('Spouse Wife A1') &&
          peopleTabText.includes('Tenant A1 Kara'),
        `Missing linked people on A-1: ${peopleTabText}`
      );
    });

    // Scenario 10: Terminate relationship -> soft-ended, removed from People tab, shown in History, person_roles preserved
    await check('Scenario 10: Terminate relationship via UI -> soft-ended, preserved in History & person_roles untouched', async () => {
      await Promise.all([
        page.waitForResponse(
          (r) =>
            r.url().includes(`/api/v1/admin/people/${users.spouseTwo.id}/apartments/${spouseTwoRelId}`) &&
            r.request().method() === 'DELETE' &&
            r.status() === 200
        ),
        page.click(`[data-testid="apt-end-rel-${spouseTwoRelId}"]`),
      ]);

      await page.waitForFunction(
        (relId) => !document.querySelector(`[data-testid="apt-person-row-${relId}"]`),
        spouseTwoRelId
      );

      const dbRow = queryD1Json<{ is_active: number; can_view_finances: number; valid_to: string | null }>(
        `SELECT is_active, can_view_finances, valid_to FROM person_apartments WHERE id = ${sqlStr(spouseTwoRelId)};`
      );
      assert(
        dbRow.length === 1 &&
          dbRow[0].is_active === 0 &&
          dbRow[0].can_view_finances === 0 &&
          Boolean(dbRow[0].valid_to),
        `Expected soft-ended row for spouseTwo: ${JSON.stringify(dbRow)}`
      );

      const rolesRows = queryD1Json<{ role: string }>(
        `SELECT role FROM person_roles WHERE person_id = ${sqlStr(users.spouseTwo.id)} AND is_active = 1;`
      );
      assert(
        rolesRows.some((r) => r.role === 'PROPERTY_OWNER'),
        'person_roles must be preserved when ending apartment relationship'
      );
    });

    // Scenario 11 & 12: Re-add former owner later + inspect active & historical periods cleanly in UI
    let spouseTwoReaddedRelId = '';
    await check('Scenario 11: Re-add former owner later -> 2 distinct rows (ended + active) in D1', async () => {
      const futureStart = new Date(Date.now() + 60_000).toISOString();
      // Wait: active relationship filter checks valid_from <= nowIso, so use 1 second after valid_to (or current nowIso)
      // Since valid_to was just set (~now), ensure old valid_to < new validFrom by setting validFrom 1ms after or updating? Better: pass validFrom = new Date(Date.now() + 2000) or query valid_to and add 1ms, wait 50ms, then add!
      const prevRow = queryD1Json<{ valid_to: string }>(
        `SELECT valid_to FROM person_apartments WHERE id = ${sqlStr(spouseTwoRelId)};`
      );
      const nextFromMs = Math.max(Date.now(), new Date(prevRow[0].valid_to).getTime() + 10);
      await new Promise((r) => setTimeout(r, Math.max(20, nextFromMs - Date.now() + 20)));

      const readd = await apiCall<{ relationshipId: string }>(
        `/api/v1/admin/people/${users.spouseTwo.id}/apartments`,
        {
          method: 'POST',
          cookie: sessMgr.cookie,
          csrfToken: sessMgr.csrfToken,
          body: {
            apartmentId: 'A-1',
            relationshipType: 'co_owner',
            isPrimaryContact: false,
            canViewFinances: true,
          },
        }
      );
      assert(
        readd.status === 200 && readd.json.data?.relationshipId && readd.json.data.relationshipId !== spouseTwoRelId,
        `Expected new relationshipId on re-add, got ${JSON.stringify(readd)} (${futureStart})`
      );
      spouseTwoReaddedRelId = readd.json.data.relationshipId;

      const allRows = queryD1Json<{ id: string; is_active: number }>(
        `SELECT id, is_active FROM person_apartments WHERE person_id = ${sqlStr(users.spouseTwo.id)} AND apartment_id = 'A-1';`
      );
      assert(allRows.length === 2, `Expected 2 distinct history rows, got ${allRows.length}`);
      assert(allRows.filter((r) => r.is_active === 1).length === 1, 'Expected 1 active row');
      assert(allRows.filter((r) => r.is_active === 0).length === 1, 'Expected 1 ended row');
    });

    await check('Scenario 12: Active & historical periods displayed cleanly in ApartmentDetails History & ResidentsManagement', async () => {
      await page.reload({ waitUntil: 'networkidle' });
      await page.locator('aside nav button').nth(1).click();
      await page.waitForSelector('[data-testid="apartments-row-A-1"]');
      await page.locator('[data-testid="apartments-row-A-1"]').click();
      await page.waitForSelector('[data-testid="apartment-details-root"]');
      await page.click('[data-testid="apt-tab-history"]');
      await page.waitForSelector('[data-testid="apt-history-tab"]');
      await page.waitForSelector(`[data-testid="apt-history-rel-${spouseTwoRelId}"]`);
      await page.waitForSelector(`[data-testid="apt-history-rel-${spouseTwoReaddedRelId}"]`);

      // Check ResidentsManagement inspector history for spouseTwo
      await page.locator('aside nav button').nth(2).click();
      await page.waitForSelector('[data-testid="residents-management-root"]');
      await page.fill('[data-testid="residents-search-input"]', 'Spouse Wife A1');
      await page.waitForSelector(`[data-testid="resident-row-${users.spouseTwo.id}"]`);
      await page.click(`[data-testid="resident-row-${users.spouseTwo.id}"]`);
      await page.waitForSelector('[data-testid="inspector-apartment-history"]');
      const histText = await page.locator('[data-testid="inspector-apartment-history"]').innerText();
      assert(histText.includes('A-01'), `Expected A-01 in inspector apartment history, got: ${histText}`);
      await page.fill('[data-testid="residents-search-input"]', '');
    });

    // Scenario 13: Duplicate active same (personId, apartmentId, relationshipType) rejected (409)
    await check('Scenario 13: Duplicate active relationship rejected with 409 ACTIVE_RELATIONSHIP_EXISTS', async () => {
      const dupRel = await apiCall(`/api/v1/admin/people/${users.spouseTwo.id}/apartments`, {
        method: 'POST',
        cookie: sessMgr.cookie,
        csrfToken: sessMgr.csrfToken,
        body: {
          apartmentId: 'A-1',
          relationshipType: 'co_owner',
          canViewFinances: true,
        },
      });
      assert(
        dupRel.status === 409 && dupRel.json.error?.code === 'ACTIVE_RELATIONSHIP_EXISTS',
        `Expected 409 ACTIVE_RELATIONSHIP_EXISTS, got ${JSON.stringify(dupRel)}`
      );

      // Also duplicate inside POST /api/v1/admin/people apartments array
      const dupCreate = await apiCall('/api/v1/admin/people', {
        method: 'POST',
        cookie: sessMgr.cookie,
        csrfToken: sessMgr.csrfToken,
        body: {
          legalOriginalName: 'Dup Link Test',
          email: `dup.${randomBytes(3).toString('hex')}@abr1.test`,
          roles: ['PROPERTY_OWNER'],
          apartments: [
            { apartmentId: 'A-1', relationshipType: 'owner' },
            { apartmentId: 'A-1', relationshipType: 'owner' },
          ],
        },
      });
      assert(
        dupCreate.status === 409 && dupCreate.json.error?.code === 'ACTIVE_RELATIONSHIP_EXISTS',
        `Expected 409 ACTIVE_RELATIONSHIP_EXISTS on create person, got ${JSON.stringify(dupCreate)}`
      );
    });

    // Scenario 14: Overlapping historical/active date period rejected (409 RELATIONSHIP_PERIOD_OVERLAP)
    await check('Scenario 14: Overlapping date period rejected with 409 RELATIONSHIP_PERIOD_OVERLAP', async () => {
      // End spouseOne active owner link on A-1 cleanly, or test adding spouseTwo co_owner overlapping with historical period [2025-02-01, valid_to]
      //Wait: spouseTwo currently has active co_owner, so first end spouseTwoReaddedRelId, then try to insert period overlapping [2025-02-01, end1]
      const endRes = await apiCall(
        `/api/v1/admin/people/${users.spouseTwo.id}/apartments/${spouseTwoReaddedRelId}`,
        { method: 'DELETE', cookie: sessMgr.cookie, csrfToken: sessMgr.csrfToken }
      );
      assert(endRes.status === 200, 'Failed ending spouseTwoReaddedRelId');

      const overlap = await apiCall(`/api/v1/admin/people/${users.spouseTwo.id}/apartments`, {
        method: 'POST',
        cookie: sessMgr.cookie,
        csrfToken: sessMgr.csrfToken,
        body: {
          apartmentId: 'A-1',
          relationshipType: 'co_owner',
          validFrom: '2025-06-01',
          validTo: '2025-12-01',
        },
      });
      assert(
        overlap.status === 409 && overlap.json.error?.code === 'RELATIONSHIP_PERIOD_OVERLAP',
        `Expected 409 RELATIONSHIP_PERIOD_OVERLAP, got ${JSON.stringify(overlap)}`
      );
    });

    // Scenario 15: Change relationshipType via PATCH -> old period closed, new active created, history preserved
    await check('Scenario 15: Change relationshipType via PATCH (tenant -> family_member) preserves history atomically', async () => {
      const patchRes = await apiCall<{ relationshipId: string; previousRelationshipId: string; relationshipType: string }>(
        `/api/v1/admin/people/${users.tenantA1.id}/apartments/${tenantA1RelId}`,
        {
          method: 'PATCH',
          cookie: sessMgr.cookie,
          csrfToken: sessMgr.csrfToken,
          body: {
            relationshipType: 'family_member',
            isPrimaryContact: false,
            canViewFinances: true,
          },
        }
      );
      assert(
        patchRes.status === 200 &&
          patchRes.json.data?.relationshipType === 'family_member' &&
          patchRes.json.data.previousRelationshipId === tenantA1RelId,
        `Unexpected PATCH relationshipType response: ${JSON.stringify(patchRes)}`
      );

      const oldRow = queryD1Json<{ is_active: number; can_view_finances: number; valid_to: string | null }>(
        `SELECT is_active, can_view_finances, valid_to FROM person_apartments WHERE id = ${sqlStr(tenantA1RelId)};`
      );
      assert(
        oldRow[0]?.is_active === 0 && oldRow[0]?.can_view_finances === 0 && Boolean(oldRow[0]?.valid_to),
        'Old period must be closed with can_view_finances=0'
      );

      const newRow = queryD1Json<{ is_active: number; relationship_type: string; can_view_finances: number }>(
        `SELECT is_active, relationship_type, can_view_finances FROM person_apartments WHERE id = ${sqlStr(patchRes.json.data.relationshipId)};`
      );
      assert(
        newRow[0]?.is_active === 1 && newRow[0]?.relationship_type === 'family_member' && newRow[0]?.can_view_finances === 1,
        'New active period not created properly'
      );
    });

    // Scenario 16: Toggle canViewFinances via PATCH -> atomic DB + audit_log
    await check('Scenario 16: Toggle canViewFinances atomically updates DB and audit_log', async () => {
      const grantRes = await apiCall<{ canViewFinances: boolean }>(
        `/api/v1/admin/apartments/A-5/people/${users.tenantA5.id}/finance-access`,
        {
          method: 'PATCH',
          cookie: sessMgr.cookie,
          csrfToken: sessMgr.csrfToken,
          body: { canViewFinances: true, relationshipId: a5RelTenantId },
        }
      );
      assert(grantRes.status === 200 && grantRes.json.data?.canViewFinances === true, 'Expected finance granted');

      const auditGrant = queryD1Json<{ metadata_json: string }>(
        "SELECT metadata_json FROM audit_log WHERE action = 'admin.finance_access.granted' AND target_id = 'A-5' ORDER BY created_at DESC LIMIT 1;"
      );
      assert(auditGrant.length === 1, 'Expected admin.finance_access.granted audit log');
      const m = JSON.parse(auditGrant[0].metadata_json) as { previousCanViewFinances: boolean; canViewFinances: boolean };
      assert(m.previousCanViewFinances === false && m.canViewFinances === true, 'Unexpected finance grant diff');
    });

    // Scenario 17: Strict RBAC (401 unauth + 403 for ACCOUNTANT, MAINTENANCE_STAFF, PROPERTY_OWNER, TENANT_RESIDENT)
    await check('Scenario 17: Strict RBAC (401 unauth & 403 for non-MANAGER roles across all apartment/relationship endpoints)', async () => {
      const endpoints: Array<{ method: string; path: string; body?: unknown }> = [
        { method: 'POST', path: '/api/v1/admin/apartments', body: { block: 'B', unitNumber: 99 } },
        { method: 'GET', path: '/api/v1/admin/apartments/A-1' },
        { method: 'PATCH', path: '/api/v1/admin/apartments/A-1', body: { floor: 2 } },
        { method: 'PATCH', path: '/api/v1/admin/apartments/A-1/occupancy', body: { occupancyStatus: 'vacant' } },
        { method: 'PATCH', path: '/api/v1/admin/apartments/A-1/unit', body: { block: 'A', unitNumber: 98 } },
        { method: 'GET', path: '/api/v1/admin/apartments/A-1/history' },
        {
          method: 'POST',
          path: `/api/v1/admin/people/${users.tenantA5.id}/apartments`,
          body: { apartmentId: 'A-2', relationshipType: 'tenant' },
        },
        {
          method: 'PATCH',
          path: `/api/v1/admin/people/${users.tenantA5.id}/apartments/${a5RelTenantId}`,
          body: { isPrimaryContact: true },
        },
        {
          method: 'DELETE',
          path: `/api/v1/admin/people/${users.tenantA5.id}/apartments/${a5RelTenantId}`,
        },
      ];

      for (const ep of endpoints) {
        const unauth = await apiCall(ep.path, { method: ep.method, body: ep.body });
        assert(unauth.status === 401, `Expected 401 on ${ep.method} ${ep.path}, got ${unauth.status}`);

        for (const [roleLabel, sess] of [
          ['ACCOUNTANT', sessAcc],
          ['MAINTENANCE_STAFF', sessStf],
          ['PROPERTY_OWNER', sessOwn5],
          ['TENANT_RESIDENT', sessTen5],
        ] as const) {
          const forbidden = await apiCall(ep.path, {
            method: ep.method,
            cookie: sess.cookie,
            csrfToken: sess.csrfToken,
            body: ep.body,
          });
          assert(
            forbidden.status === 403,
            `Expected 403 for ${roleLabel} on ${ep.method} ${ep.path}, got ${forbidden.status}`
          );
        }
      }
    });

    // Scenario 18: Unified A-01..B-20 & B-25 formatting across Management & Resident Portals
    await check('Scenario 18: Unified A-01..B-20 & renamed B-25 formatting across Management and Resident UI', async () => {
      // Check Management Finances (nth 3), Reports (nth 7) & Service Desk (nth 4) as Manager
      await page.locator('aside nav button').nth(3).click();
      await page.waitForFunction(() => document.body.innerText.includes('B-25'));

      await page.locator('aside nav button').nth(7).click();
      await page.waitForFunction(() => document.body.innerText.includes('B-25'));
      await page.waitForFunction(() => document.body.innerText.includes('A-01'));

      await page.locator('aside nav button').nth(4).click();
      await page.waitForFunction(() => document.body.innerText.includes('B-25'));

      // Log in as Owner of renamed A-5 (now B-25) and verify Resident Portal displays B-25 everywhere
      const ownCtx = await browser!.newContext({ viewport: { width: 1280, height: 900 } });
      const ownPage = await ownCtx.newPage();
      await loginInBrowser(ownPage, users.ownerA5.email, users.ownerA5.pass);
      await ownPage.waitForFunction(() => document.body.innerText.includes('B-25'));

      // Navigate to MyPayments (2nd header nav item) -> Payment Instructions button
      await ownPage.locator('header nav button').nth(1).click();
      await ownPage.waitForFunction(() => document.body.innerText.includes('B-25'));
      await ownPage.locator('main button.bg-primary').first().click();
      await ownPage.waitForFunction(() => document.body.innerText.includes('Aidat ABR1 B-25'));
      await ownCtx.close();
    });

    // Scenario 19: Financial ledger & FIFO allocations integrity before and after protected unit change
    await check('Scenario 19: Financial ledger & FIFO allocations remain intact after A-5 -> B-25 rename', async () => {
      const detail = await apiCall<{
        apartment: {
          apartmentId: string;
          block: string;
          unitNumber: number;
          chargedYearKurus: number;
          paidYearKurus: number;
          balanceKurus: number;
        };
        ledger: Array<{ code: string; allocatedKurus?: number }>;
      }>('/api/v1/finances/apartments/A-5', { cookie: sessOwn5.cookie });
      assert(detail.status === 200 && detail.json.ok, `Finance detail for A-5 failed: ${JSON.stringify(detail)}`);
      assert(
        detail.json.data?.apartment.apartmentId === 'A-5' &&
          detail.json.data.apartment.block === 'B' &&
          detail.json.data.apartment.unitNumber === 25 &&
          detail.json.data.apartment.chargedYearKurus === 240000 &&
          detail.json.data.apartment.paidYearKurus === 100000 &&
          detail.json.data.apartment.balanceKurus === 140000,
        `Unexpected A-5 finance balances after unit change: ${JSON.stringify(detail.json.data?.apartment)}`
      );

      const instr = await apiCall<{ apartmentId: string; block: string; unitNumber: number; reference: string }>(
        '/api/v1/finances/payment-instructions?apartmentId=A-5',
        { cookie: sessOwn5.cookie }
      );
      assert(
        instr.status === 200 && instr.json.data?.reference === 'Aidat ABR1 B-25',
        `Expected reference Aidat ABR1 B-25, got ${JSON.stringify(instr)}`
      );

      // Record second payment (2000 TRY) -> settles remaining 1400 + creates 600 advance credit (-60000 kurus)
      const pay2 = await apiCall('/api/v1/finances/payments', {
        method: 'POST',
        cookie: sessMgr.cookie,
        csrfToken: sessMgr.csrfToken,
        body: {
          idempotencyKey: `pay2-a5-${randomUUID()}`,
          apartmentId: 'A-5',
          paymentDate: '2026-11-10',
          periodKey: '2026-11',
          method: 'bank_transfer',
          currency: 'TRY',
          amount: '2000.00',
        },
      });
      assert(pay2.status === 201, `Second payment on A-5 failed: ${JSON.stringify(pay2)}`);

      const detailAfter = await apiCall<{ apartment: { balanceKurus: number } }>(
        '/api/v1/finances/apartments/A-5',
        { cookie: sessOwn5.cookie }
      );
      assert(
        detailAfter.json.data?.apartment.balanceKurus === -60000,
        `Expected -60000 kurus advance credit after FIFO settlement, got ${JSON.stringify(detailAfter.json.data)}`
      );
    });

    // Scenario 20: Service Desk integrity + 344px mobile layout + RTL (fa) + PRAGMA foreign_key_check
    await check('Scenario 20: Service Desk integrity, 344px responsive, RTL (fa) & PRAGMA foreign_key_check', async () => {
      const reqList = await apiCall<{
        requests: Array<{ id: string; apartmentId: string | null; apartmentBlock: string | null; apartmentUnitNumber: number | null }>;
      }>('/api/v1/requests', { cookie: sessOwn5.cookie });
      assert(reqList.status === 200, 'Expected 200 GET /api/v1/requests');
      const a5Req = reqList.json.data?.requests.find((r) => r.id === createdReqA5Id);
      assert(
        a5Req && a5Req.apartmentId === 'A-5' && a5Req.apartmentBlock === 'B' && a5Req.apartmentUnitNumber === 25,
        `Expected Service Desk request on A-5 to show updated B-25 metadata, got ${JSON.stringify(a5Req)}`
      );

      // Mobile 344px + RTL 'fa' check on ApartmentsDirectory and ApartmentDetails
      await page.setViewportSize({ width: 344, height: 760 });
      await page.locator('header button[aria-expanded]').first().click();
      await page.locator('[role="dialog"] nav button').nth(1).click();
      await page.waitForSelector('[data-testid="apartments-directory-root"]');

      const langSelect = page.locator('header select').first();
      await langSelect.selectOption('fa');
      await page.waitForTimeout(150);
      assert(
        (await page.evaluate(() => document.documentElement.dir)) === 'rtl',
        'Expected RTL dir for fa'
      );
      await assertNoHorizontalOverflow(page, 'ApartmentsDirectory@344px-fa');

      await page.locator('[data-testid="apartments-mobile-card-A-5"]').click();
      await page.waitForSelector('[data-testid="apartment-details-root"]');
      await assertNoHorizontalOverflow(page, 'ApartmentDetails@344px-fa');

      await page.click('[data-testid="apt-tab-history"]');
      await page.waitForSelector('[data-testid="apt-history-tab"]');
      await assertNoHorizontalOverflow(page, 'ApartmentDetails-History@344px-fa');

      const fkCheck = queryD1Json('PRAGMA foreign_key_check;');
      assert(fkCheck.length === 0, `Foreign key violations found: ${JSON.stringify(fkCheck)}`);
    });

    assert(consoleErrors.length === 0, `Uncaught page errors: ${consoleErrors.join('; ')}`);
    console.log(`\nALL ${passed} APARTMENTS, OWNERSHIP & HISTORY SCENARIOS PASSED!`);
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
