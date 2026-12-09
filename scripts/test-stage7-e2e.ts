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

let TMP_WORK_DIR = '';
let PERSIST_DIR = '';
let RESTORE_PERSIST_DIR = '';
let BACKUP_SQL_PATH = '';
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

function runD1Sql(sql: string, persistDir = PERSIST_DIR): void {
  const tmpFile = path.join(os.tmpdir(), `abr1-s7-${Date.now()}-${randomBytes(4).toString('hex')}.sql`);
  fs.writeFileSync(tmpFile, sql, { encoding: 'utf8', mode: 0o600 });
  try {
    execFileSync(
      process.execPath,
      [WRANGLER_BIN, 'd1', 'execute', 'abr1-local', '--local', '--persist-to', persistDir, '--file', tmpFile],
      { stdio: 'pipe' }
    );
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
}

function queryD1Json<T = Record<string, unknown>>(sql: string, persistDir = PERSIST_DIR): T[] {
  const raw = execFileSync(
    process.execPath,
    [WRANGLER_BIN, 'd1', 'execute', 'abr1-local', '--local', '--persist-to', persistDir, '--json', '--command', sql],
    { encoding: 'utf8' }
  );
  const parsed = JSON.parse(raw) as Array<{ results?: T[] }>;
  return parsed[0]?.results ?? [];
}

function resetCleanMigrations(): void {
  if (TMP_WORK_DIR) {
    fs.rmSync(TMP_WORK_DIR, { recursive: true, force: true });
  }
  TMP_WORK_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'abr1-stage7-work-'));
  PERSIST_DIR = path.join(TMP_WORK_DIR, '.wrangler', 'state');
  fs.mkdirSync(PERSIST_DIR, { recursive: true });
  execFileSync(
    process.execPath,
    [WRANGLER_BIN, 'd1', 'migrations', 'apply', 'abr1-local', '--local', '--persist-to', PERSIST_DIR],
    { input: 'y\n', stdio: 'pipe' }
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
    bearerToken?: string;
    csrfToken?: string;
    origin?: string | null;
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
  if (options.origin !== undefined) {
    if (options.origin !== null) headers.Origin = options.origin;
  } else if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    headers.Origin = BASE_URL;
  }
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

async function loginAsApi(
  identifier: string,
  password: string,
  extraHeaders?: Record<string, string>,
  origin?: string
): Promise<{ cookie: string | null; bearerToken: string | null; csrfToken: string }> {
  const res = await apiCall<{ csrfToken: string; sessionToken?: string }>('/api/v1/auth/login', {
    method: 'POST',
    origin,
    extraHeaders,
    body: { identifier, password, rememberMe: true },
  });
  assert(
    res.status === 200 && res.json.ok && res.json.data?.csrfToken,
    `Login failed for ${identifier}: status=${res.status} ${JSON.stringify(res.json)}`
  );
  const setCookie = res.headers.get('set-cookie');
  return {
    cookie: setCookie ? extractSessionCookie(setCookie) : null,
    bearerToken: res.json.data.sessionToken ?? null,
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
  assert(res.overflowing.length === 0, `Overflowing controls on ${label}: ${JSON.stringify(res.overflowing)}`);
}

async function assertKeyboardResizeSafe(
  page: Page,
  focusSelector: string,
  label: string
): Promise<void> {
  // Simulate Android adjustResize IME shrinking viewport from 854 -> 470
  await page.setViewportSize({ width: 384, height: 470 });
  await page.locator(focusSelector).scrollIntoViewIfNeeded();
  await page.locator(focusSelector).focus();
  await page.waitForTimeout(120);

  const metrics = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!(el instanceof HTMLElement)) return null;
    const rect = el.getBoundingClientRect();
    const docHeight = document.documentElement.scrollHeight;
    const bodyHeight = document.body.getBoundingClientRect().height;
    const modalPanel = el.closest('.abr1-modal-panel');
    const modalRect = modalPanel ? modalPanel.getBoundingClientRect() : null;
    return {
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      innerHeight: window.innerHeight,
      docHeight,
      bodyHeight,
      elTop: rect.top,
      elBottom: rect.bottom,
      modalHeight: modalRect ? modalRect.height : null,
      modalBottom: modalRect ? modalRect.bottom : null,
    };
  }, focusSelector);

  assert(metrics, `Missing focused element metrics for ${label}`);
  assert(
    metrics.scrollWidth <= metrics.innerWidth,
    `[IME 384x470] Horizontal overflow on ${label}: ${metrics.scrollWidth} > ${metrics.innerWidth}`
  );
  assert(
    metrics.elTop >= -4 && metrics.elBottom <= metrics.innerHeight + 24,
    `[IME 384x470] Focused control outside usable IME viewport on ${label}: ${JSON.stringify(metrics)}`
  );
  if (metrics.modalBottom !== null) {
    assert(
      metrics.modalBottom <= metrics.innerHeight + 2,
      `[IME 384x470] Modal bottom exceeds shrunk IME viewport on ${label}: ${JSON.stringify(metrics)}`
    );
  }
  await page.setViewportSize({ width: 384, height: 854 });
}

function makePdfBytes(label = 'ABR1 Stage 7 Document'): Uint8Array {
  return new TextEncoder().encode(
    `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Title (${label}) >>\nendobj\n%%EOF\n`
  );
}

async function main(): Promise<void> {
  console.log('--- ABR1 Stage 7 Full-Stack E2E, Backup/Restore & Mobile IME Verification Suite ---');
  assert(fs.existsSync(CHROMIUM_EXECUTABLE), `Chromium binary missing at ${CHROMIUM_EXECUTABLE}`);

  console.log('  [PREP] Building frontend bundle via vite build...');
  execFileSync(process.execPath, [VITE_BIN, 'build'], { stdio: 'pipe' });

  resetCleanMigrations();

  const users = {
    mgr: { id: `per_mgr_${randomUUID().replace(/-/g, '')}`, email: `mgr.${randomBytes(3).toString('hex')}@abr1.test`, pass: randomSecret('MgrPass'), name: 'Master Yilmaz' },
    acc: { id: `per_acc_${randomUUID().replace(/-/g, '')}`, email: `acc.${randomBytes(3).toString('hex')}@abr1.test`, pass: randomSecret('AccPass'), name: 'Accountant Demir' },
    stf: { id: `per_stf_${randomUUID().replace(/-/g, '')}`, email: `stf.${randomBytes(3).toString('hex')}@abr1.test`, pass: randomSecret('StfPass'), name: 'Staff Emre' },
    ownA8: { id: `per_own_${randomUUID().replace(/-/g, '')}`, email: `own.a8.${randomBytes(3).toString('hex')}@abr1.test`, pass: randomSecret('OwnPass'), name: 'Owner A8 Smirnova' },
    tenA8: { id: `per_ten_${randomUUID().replace(/-/g, '')}`, email: `ten.a8.${randomBytes(3).toString('hex')}@abr1.test`, pass: randomSecret('TenPass'), name: 'Tenant A8 Litvinov' },
    famA8: { id: `per_fam_${randomUUID().replace(/-/g, '')}`, email: `fam.a8.${randomBytes(3).toString('hex')}@abr1.test`, pass: randomSecret('FamPass'), name: 'Family Member A8' },
    repA8: { id: `per_rep_${randomUUID().replace(/-/g, '')}`, email: `rep.a8.${randomBytes(3).toString('hex')}@abr1.test`, pass: randomSecret('RepPass'), name: 'Representative A8' },
  };

  const hashes = await Promise.all(Object.values(users).map((u) => makeHash(u.pass)));
  const nowIso = new Date().toISOString();

  const aptValues: string[] = [];
  for (const block of ['A', 'B'] as const) {
    for (let u = 1; u <= 20; u += 1) {
      const id = `${block}-${u}`;
      const floor = Math.ceil(u / 4);
      const layout = u % 3 === 0 ? '3+1' : u % 2 === 0 ? '2+1' : '1+1';
      aptValues.push(`(${sqlStr(id)}, ${sqlStr(block)}, ${u}, ${floor}, ${sqlStr(layout)}, 'unknown', ${sqlStr(nowIso)}, ${sqlStr(nowIso)})`);
    }
  }

  const userRows = Object.values(users).map((u, idx) =>
    `(${sqlStr(u.id)}, ${sqlStr(u.email)}, ${sqlStr(u.email.toLowerCase())}, '+90 555 100 00 0${idx}', ${sqlStr(u.name)}, 'en', 'active', ${sqlStr(hashes[idx])}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)})`
  );

  const relOwnA8Id = `pa_own_${randomUUID().replace(/-/g, '')}`;
  const relTenA8Id = `pa_ten_${randomUUID().replace(/-/g, '')}`;

  runD1Sql(`
    INSERT INTO apartments (id, block, unit_number, floor, layout, occupancy_status, created_at, updated_at)
    VALUES ${aptValues.join(',\n      ')};

    INSERT INTO people (id, email, email_normalized, phone, legal_original_name, preferred_language, status, password_hash, password_algo_version, password_updated_at, failed_login_count, created_at, updated_at)
    VALUES ${userRows.join(',\n      ')};

    INSERT INTO person_roles (id, person_id, role, is_active, granted_by_person_id, granted_at) VALUES
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.mgr.id)}, 'MANAGER', 1, NULL, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.acc.id)}, 'ACCOUNTANT', 1, ${sqlStr(users.mgr.id)}, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.stf.id)}, 'MAINTENANCE_STAFF', 1, ${sqlStr(users.mgr.id)}, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.ownA8.id)}, 'PROPERTY_OWNER', 1, ${sqlStr(users.mgr.id)}, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.tenA8.id)}, 'TENANT_RESIDENT', 1, ${sqlStr(users.mgr.id)}, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.famA8.id)}, 'TENANT_RESIDENT', 1, ${sqlStr(users.mgr.id)}, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.repA8.id)}, 'PROPERTY_OWNER', 1, ${sqlStr(users.mgr.id)}, ${sqlStr(nowIso)});

    INSERT INTO person_apartments (id, person_id, apartment_id, relationship_type, is_primary_contact, can_view_finances, is_active, valid_from, created_at, updated_at) VALUES
      (${sqlStr(relOwnA8Id)}, ${sqlStr(users.ownA8.id)}, 'A-8', 'owner', 1, 1, 1, '2026-01-01T00:00:00.000Z', ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(relTenA8Id)}, ${sqlStr(users.tenA8.id)}, 'A-8', 'tenant', 0, 0, 1, '2026-01-01T00:00:00.000Z', ${sqlStr(nowIso)}, ${sqlStr(nowIso)});
  `);

  const port = await getFreePort();
  BASE_URL = `http://127.0.0.1:${port}`;
  const workerLogs: string[] = [];
  const workerProc = spawn(
    process.execPath,
    [WRANGLER_BIN, 'dev', '--local', '--port', String(port), '--ip', '127.0.0.1', '--persist-to', PERSIST_DIR, '--show-interactive-dev-session=false'],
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

    const sessMgr = await loginAsApi(users.mgr.email, users.mgr.pass);
    const sessAcc = await loginAsApi(users.acc.email, users.acc.pass);
    const sessStf = await loginAsApi(users.stf.email, users.stf.pass);
    const sessOwn = await loginAsApi(users.ownA8.email, users.ownA8.pass);
    const sessTen = await loginAsApi(users.tenA8.email, users.tenA8.pass);

    // 1. Auth Transport & 5-Role RBAC Matrix
    await check('1. Auth transport (Web Cookie vs Android APK Bearer+CSRF) & 5-role 401/403 RBAC matrix', async () => {
      assert((await apiCall('/api/v1/finances/summary')).status === 401, 'Unauthenticated summary must return 401');
      assert((await apiCall('/api/v1/announcements')).status === 401, 'Unauthenticated announcements must return 401');
      assert((await apiCall('/api/v1/documents')).status === 401, 'Unauthenticated documents must return 401');

      const apkMgr = await loginAsApi(
        users.mgr.email,
        users.mgr.pass,
        { 'X-Client-Platform': 'android-apk' },
        'https://localhost'
      );
      assert(Boolean(apkMgr.bearerToken), 'Android APK login must return sessionToken for Bearer transport');
      const apkMe = await apiCall<{ user: { email: string } }>('/api/v1/me', {
        origin: 'https://localhost',
        bearerToken: apkMgr.bearerToken!,
      });
      assert(apkMe.status === 200 && apkMe.json.data?.user.email === users.mgr.email, 'APK Bearer /me failed');

      // RBAC checks across Accountant, Staff, Owner, Tenant
      assert((await apiCall('/api/v1/admin/people', { cookie: sessAcc.cookie! })).status === 403, 'Accountant denied admin/people');
      assert((await apiCall('/api/v1/service-desk/feed', { cookie: sessAcc.cookie! })).status === 403, 'Accountant denied service desk');
      assert((await apiCall('/api/v1/finances/summary', { cookie: sessStf.cookie! })).status === 403, 'Staff denied finances summary');
      assert((await apiCall('/api/v1/finances/summary', { cookie: sessOwn.cookie! })).status === 403, 'Owner denied management finance summary');
      assert((await apiCall('/api/v1/finances/apartments/A-8', { cookie: sessTen.cookie! })).status === 403, 'Tenant without canViewFinances denied A-8 finance detail');
      assert((await apiCall('/api/v1/finances/apartments/A-8', { cookie: sessOwn.cookie! })).status === 200, 'Owner with canViewFinances=1 reads A-8 finance detail');
    });

    // 2. Apartment Lifecycle, All 5 Relationship Types, Person Edit & Atomic Transfer Preserving Finances + Service Desk
    let createdAptId = '';
    let a8ChargeId = '';
    let a8PaymentId = '';
    let a8RequestId = '';
    await check('2. Apartment lifecycle, 5 relationships, person edit diff audit & atomic transfer preserving history', async () => {
      // Seed charge + payment + service desk request on A-8 BEFORE transfer
      const chgA8 = await apiCall<{ chargeId: string; amountTryKurus: number; fxRateDate: string }>('/api/v1/finances/charges', {
        method: 'POST',
        cookie: sessMgr.cookie!,
        csrfToken: sessMgr.csrfToken,
        body: {
          idempotencyKey: `s7-chg-a8-${randomUUID()}`,
          apartmentId: 'A-8',
          chargeKind: 'monthly_aidat',
          periodKey: '2026-10',
          dueDate: '2026-10-10',
          currency: 'EUR',
          exchangeRate: '38.5000',
          fxRateDate: '2026-10-09',
          amount: '100.00',
          title: 'October EUR Aidat A-8',
        },
      });
      assert(
        chgA8.status === 201 &&
          chgA8.json.data?.amountTryKurus === 385_000 &&
          chgA8.json.data.fxRateDate === '2026-10-09',
        `EUR charge failed: ${JSON.stringify(chgA8)}`
      );
      a8ChargeId = chgA8.json.data.chargeId;

      const payA8 = await apiCall<{ paymentId: string; amountTryKurus: number; allocatedTryKurus: number; fxRateDate: string }>('/api/v1/finances/payments', {
        method: 'POST',
        cookie: sessMgr.cookie!,
        csrfToken: sessMgr.csrfToken,
        body: {
          idempotencyKey: `s7-pay-a8-${randomUUID()}`,
          apartmentId: 'A-8',
          paymentDate: '2026-10-15',
          periodKey: '2026-10',
          method: 'bank_transfer',
          currency: 'USD',
          exchangeRate: '35.0000',
          fxRateDate: '2026-10-14',
          amount: '50.00',
          comment: 'Partial USD payment before tenant transfer',
        },
      });
      assert(
        payA8.status === 201 &&
          payA8.json.data?.amountTryKurus === 175_000 &&
          payA8.json.data.allocatedTryKurus === 175_000 &&
          payA8.json.data.fxRateDate === '2026-10-14',
        `USD payment failed: ${JSON.stringify(payA8)}`
      );
      a8PaymentId = payA8.json.data.paymentId;

      const reqA8 = await apiCall<{ request: { id: string } }>('/api/v1/requests', {
        method: 'POST',
        cookie: sessTen.cookie!,
        csrfToken: sessTen.csrfToken,
        body: {
          scopeType: 'apartment',
          apartmentId: 'A-8',
          category: 'plumbing',
          title: 'A-8 bathroom seal check',
          description: 'Request opened on A-8 prior to tenant transfer.',
        },
      });
      assert(reqA8.status === 201 && reqA8.json.data?.request.id, 'A-8 Service Desk seed request failed');
      a8RequestId = reqA8.json.data.request.id;

      // Create A-22 -> update params -> protected /unit A-22 -> B-26
      const aptCreate = await apiCall<{ apartment: { apartmentId: string; formattedCode: string } }>('/api/v1/admin/apartments', {
        method: 'POST',
        cookie: sessMgr.cookie!,
        csrfToken: sessMgr.csrfToken,
        body: { block: 'A', unitNumber: 22, floor: 6, layout: '2+1', occupancyStatus: 'vacant' },
      });
      assert(aptCreate.status === 201 && aptCreate.json.data?.apartment.apartmentId === 'A-22', 'Create apartment A-22 failed');
      createdAptId = aptCreate.json.data.apartment.apartmentId;

      const aptUnitPatch = await apiCall<{ apartment: { apartmentId: string; block: string; unitNumber: number; formattedCode: string } }>(
        `/api/v1/admin/apartments/${createdAptId}/unit`,
        {
          method: 'PATCH',
          cookie: sessMgr.cookie!,
          csrfToken: sessMgr.csrfToken,
          body: { block: 'B', unitNumber: 26, reason: 'Stage 7 renumbering check' },
        }
      );
      assert(
        aptUnitPatch.status === 200 &&
          aptUnitPatch.json.data?.apartment.block === 'B' &&
          aptUnitPatch.json.data?.apartment.unitNumber === 26,
        `Unit renumber failed: ${JSON.stringify(aptUnitPatch)}`
      );

      // Link co_owner, family_member, authorized_representative on A-8 so all 5 relationship types are exercised
      for (const rel of [
        { personId: users.mgr.id, relationshipType: 'co_owner' },
        { personId: users.famA8.id, relationshipType: 'family_member' },
        { personId: users.repA8.id, relationshipType: 'authorized_representative' },
      ]) {
        const linkRes = await apiCall(`/api/v1/admin/people/${rel.personId}/apartments`, {
          method: 'POST',
          cookie: sessMgr.cookie!,
          csrfToken: sessMgr.csrfToken,
          body: { apartmentId: 'A-8', relationshipType: rel.relationshipType, validFrom: '2026-02-01' },
        });
        assert(linkRes.status === 200, `Link ${rel.relationshipType} failed`);
      }

      // Edit person & inspect previousValues/newValues in audit_log
      const editPerson = await apiCall(`/api/v1/admin/people/${users.tenA8.id}`, {
        method: 'PATCH',
        cookie: sessMgr.cookie!,
        csrfToken: sessMgr.csrfToken,
        body: { legalOriginalName: 'Tenant A8 Litvinov Updated', phone: '+90 555 999 88 77', preferredLanguage: 'ru' },
      });
      assert(editPerson.status === 200, `Edit person failed: ${JSON.stringify(editPerson)}`);
      const personAudit = queryD1Json<{ metadata_json: string }>(
        `SELECT metadata_json FROM audit_log WHERE action = 'admin.person.updated' AND target_id = ${sqlStr(users.tenA8.id)} ORDER BY created_at DESC LIMIT 1;`
      );
      const parsedPersonMeta = JSON.parse(personAudit[0]?.metadata_json || '{}') as {
        previousValues?: { legalOriginalName?: string };
        newValues?: { legalOriginalName?: string; preferredLanguage?: string };
      };
      assert(
        parsedPersonMeta.previousValues?.legalOriginalName === 'Tenant A8 Litvinov' &&
          parsedPersonMeta.newValues?.legalOriginalName === 'Tenant A8 Litvinov Updated' &&
          parsedPersonMeta.newValues?.preferredLanguage === 'ru',
        `Expected previousValues/newValues in admin.person.updated: ${personAudit[0]?.metadata_json}`
      );

      // Atomic transfer of tenant A-8 -> B-26
      const xfer = await apiCall<{ transferred: boolean; sourceApartmentId: string; targetApartmentId: string; newRelationshipId: string }>(
        '/api/v1/admin/apartments/transfer',
        {
          method: 'POST',
          cookie: sessMgr.cookie!,
          csrfToken: sessMgr.csrfToken,
          body: {
            sourceRelationshipId: relTenA8Id,
            targetApartmentId: createdAptId,
            relationshipType: 'tenant',
            isPrimaryContact: true,
            canViewFinances: false,
            transferDate: '2026-11-01',
            reason: 'Moved from A-8 to renumbered B-26',
            sourceOccupancyStatus: 'owner_occupied',
            targetOccupancyStatus: 'rented',
          },
        }
      );
      assert(
        xfer.status === 200 &&
          xfer.json.data?.transferred &&
          xfer.json.data.sourceApartmentId === 'A-8' &&
          xfer.json.data.targetApartmentId === createdAptId,
        `Transfer failed: ${JSON.stringify(xfer)}`
      );

      // Assert A-8 finances and Service Desk request stayed attached to A-8 untouched
      const a8FinAfter = queryD1Json<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM charges WHERE apartment_id = 'A-8' AND status = 'active';"
      );
      const a8ReqAfter = queryD1Json<{ apartment_id: string }>(
        `SELECT apartment_id FROM requests WHERE id = ${sqlStr(a8RequestId)};`
      );
      assert(Number(a8FinAfter[0]?.cnt) === 1, 'A-8 active charge must remain on A-8');
      assert(a8ReqAfter[0]?.apartment_id === 'A-8', 'A-8 Service Desk request must remain on A-8');
    });

    // 3. Finance E2E: Idempotency, Overpayment Credit, Void/Reverse RBAC, FX Immutability & Report Parity
    await check('3. Finance TRY+FX immutability, overpayment FIFO, idempotency conflict, reversal RBAC & reports', async () => {
      const overIdemKey = `s7-overpay-${randomUUID()}`;
      const overPayload = {
        idempotencyKey: overIdemKey,
        apartmentId: 'A-8',
        paymentDate: '2026-11-10',
        periodKey: '2026-11',
        method: 'cash',
        currency: 'TRY',
        amount: '3000.00',
        comment: 'Clears remaining 2100 TRY + creates 900 TRY credit',
      };
      const over1 = await apiCall<{ allocatedTryKurus: number; unallocatedTryKurus: number }>('/api/v1/finances/payments', {
        method: 'POST',
        cookie: sessAcc.cookie!,
        csrfToken: sessAcc.csrfToken,
        body: overPayload,
      });
      assert(
        over1.status === 201 &&
          over1.json.data?.allocatedTryKurus === 210_000 &&
          over1.json.data?.unallocatedTryKurus === 90_000,
        `Overpayment FIFO split failed: ${JSON.stringify(over1)}`
      );

      // Idempotent replay with same key & payload returns same status/data without duplicate row
      const overReplay = await apiCall<{ allocatedTryKurus: number }>('/api/v1/finances/payments', {
        method: 'POST',
        cookie: sessAcc.cookie!,
        csrfToken: sessAcc.csrfToken,
        body: overPayload,
      });
      assert(overReplay.status === 201 && overReplay.json.data?.allocatedTryKurus === 210_000, 'Idempotency replay failed');

      // Different payload with same key returns 409
      const overMismatch = await apiCall('/api/v1/finances/payments', {
        method: 'POST',
        cookie: sessAcc.cookie!,
        csrfToken: sessAcc.csrfToken,
        body: { ...overPayload, amount: '3100.00' },
      });
      assert(overMismatch.status === 409, `Expected 409 idempotency mismatch, got ${overMismatch.status}`);

      // Accountant forbidden from reversing payment or voiding charge (MANAGER only)
      const accVoidDeny = await apiCall(`/api/v1/finances/charges/${a8ChargeId}/void`, {
        method: 'POST',
        cookie: sessAcc.cookie!,
        csrfToken: sessAcc.csrfToken,
        body: { idempotencyKey: `s7-void-acc-${randomUUID()}`, reason: 'Unauthorized accountant attempt' },
      });
      assert(accVoidDeny.status === 403, `Accountant void must return 403, got ${accVoidDeny.status}`);

      // Expense in GBP with fxRateDate + transaction detail verification
      const expRes = await apiCall<{ expenseId: string; amountTryKurus: number; fxRateDate: string }>('/api/v1/finances/expenses', {
        method: 'POST',
        cookie: sessMgr.cookie!,
        csrfToken: sessMgr.csrfToken,
        body: {
          idempotencyKey: `s7-exp-${randomUUID()}`,
          categoryCode: 'pool',
          title: 'Pool pump spare valve',
          expenseDate: '2026-11-12',
          periodKey: '2026-11',
          method: 'card',
          currency: 'GBP',
          exchangeRate: '44.0000',
          fxRateDate: '2026-11-11',
          amount: '10.00',
        },
      });
      assert(
        expRes.status === 201 && expRes.json.data?.amountTryKurus === 44_000 && expRes.json.data.fxRateDate === '2026-11-11',
        `GBP expense failed: ${JSON.stringify(expRes)}`
      );

      const txPayDetail = await apiCall<{ fxRateDate: string | null; amountTryKurus: number }>(
        `/api/v1/finances/transactions/payment/${a8PaymentId}`,
        { cookie: sessOwn.cookie! }
      );
      assert(
        txPayDetail.status === 200 &&
          txPayDetail.json.data?.fxRateDate === '2026-10-14' &&
          txPayDetail.json.data?.amountTryKurus === 175_000,
        `Payment detail FX check failed: ${JSON.stringify(txPayDetail)}`
      );

      // Report export verifies B-26 formattedCode and fxRateDate in ledger transactions
      const repRes = await apiCall<{
        apartments: Array<{ apartmentId: string; block: string; unitNumber: number }>;
        transactions: Array<{ id: string; fxRateDate?: string | null; amountTryKurus: number }>;
      }>('/api/v1/finances/reports/export?block=all&periodKey=all', { cookie: sessMgr.cookie! });
      assert(repRes.status === 200 && repRes.json.data, 'Report export failed');
      const movedAptRow = repRes.json.data.apartments.find((a) => a.apartmentId === createdAptId);
      assert(
        movedAptRow && movedAptRow.block === 'B' && movedAptRow.unitNumber === 26,
        `Expected renumbered unit B-26 in report export: ${JSON.stringify(movedAptRow)}`
      );
      const eurChargeInReport = repRes.json.data.transactions.find((tx) => tx.id === a8ChargeId);
      assert(
        eurChargeInReport?.fxRateDate === '2026-10-09' && eurChargeInReport.amountTryKurus === 385_000,
        'Historical EUR charge amountTryKurus & fxRateDate must remain immutable in report export'
      );
    });

    // 4. Announcements, Documents Upload/Validation/Download & Profile + Notification Prefs
    let docId = '';
    const pdfSample = makePdfBytes('ABR1 2026 Assembly Minutes');
    await check('4. Announcements audience/read, Documents upload/validation/download, Profile & Notifications persistence', async () => {
      const annCreate = await apiCall<{ announcement: { id: string; summary: string } }>('/api/v1/announcements', {
        method: 'POST',
        cookie: sessMgr.cookie!,
        csrfToken: sessMgr.csrfToken,
        body: {
          title: 'Block A Pool Maintenance Schedule',
          category: 'maintenance',
          audience: 'A',
          body: 'Pool circulation valves will be inspected on Tuesday morning between 09:00 and 11:00. All residents in Block A are advised accordingly.',
          important: true,
          status: 'published',
        },
      });
      assert(
        annCreate.status === 201 && Boolean(annCreate.json.data?.announcement.summary),
        `Announcement create failed: ${JSON.stringify(annCreate)}`
      );
      const annId = annCreate.json.data!.announcement.id;

      // Owner on A-8 sees announcement and marks it read; tenant transferred away from A-8 to B-26 does NOT see A-only announcement
      const ownAnns = await apiCall<{ announcements: Array<{ id: string; summary: string }> }>('/api/v1/announcements', {
        cookie: sessOwn.cookie!,
      });
      assert(ownAnns.json.data?.announcements.some((a) => a.id === annId && Boolean(a.summary)), 'A-8 owner should see Block A announcement with summary');

      const tenAnns = await apiCall<{ announcements: Array<{ id: string }> }>('/api/v1/announcements', {
        cookie: sessTen.cookie!,
      });
      assert(!tenAnns.json.data?.announcements.some((a) => a.id === annId), 'B-26 transferred tenant must not see Block A-only announcement');

      const markRead = await apiCall<{ readByMe: boolean }>(`/api/v1/announcements/${annId}/read`, {
        method: 'POST',
        cookie: sessOwn.cookie!,
        csrfToken: sessOwn.csrfToken,
        body: {},
      });
      assert(markRead.status === 200 && markRead.json.data?.readByMe === true, 'Mark announcement read failed');

      // Documents: reject spoofed SVG/HTML and spoofed PDF magic bytes
      const badForm = new FormData();
      badForm.append('title', 'Bad SVG');
      badForm.append('category', 'rules');
      badForm.append('visibility', 'all');
      badForm.append('file', new Blob([new TextEncoder().encode('<svg onload="alert(1)"/>')], { type: 'image/svg+xml' }), 'xss.svg');
      const badDocRes = await fetch(`${BASE_URL}/api/v1/documents`, {
        method: 'POST',
        headers: { Cookie: sessMgr.cookie!, 'X-CSRF-Token': sessMgr.csrfToken, Origin: BASE_URL },
        body: badForm,
      });
      assert(badDocRes.status === 415, `Expected 415 for blocked .svg document, got ${badDocRes.status}`);

      const spoofPdf = new FormData();
      spoofPdf.append('title', 'Spoofed PDF');
      spoofPdf.append('category', 'rules');
      spoofPdf.append('visibility', 'all');
      spoofPdf.append('file', new Blob([new TextEncoder().encode('<html>not a pdf</html>')], { type: 'application/pdf' }), 'spoof.pdf');
      const spoofRes = await fetch(`${BASE_URL}/api/v1/documents`, {
        method: 'POST',
        headers: { Cookie: sessMgr.cookie!, 'X-CSRF-Token': sessMgr.csrfToken, Origin: BASE_URL },
        body: spoofPdf,
      });
      assert(spoofRes.status === 400, `Expected 400 FILE_TYPE_MISMATCH for spoofed PDF, got ${spoofRes.status}`);

      // Valid PDF upload & download integrity
      const goodForm = new FormData();
      goodForm.append('title', 'ABR1 2026 Assembly Minutes');
      goodForm.append('category', 'protocols');
      goodForm.append('visibility', 'all');
      goodForm.append('summary', 'Annual assembly rules and aidat vote.');
      goodForm.append('file', new Blob([Uint8Array.from(pdfSample)], { type: 'application/pdf' }), 'assembly-2026.pdf');
      const upDoc = await fetch(`${BASE_URL}/api/v1/documents`, {
        method: 'POST',
        headers: { Cookie: sessMgr.cookie!, 'X-CSRF-Token': sessMgr.csrfToken, Origin: BASE_URL },
        body: goodForm,
      });
      const upDocJson = (await upDoc.json()) as { ok: boolean; data?: { document: { id: string; hasFile: boolean } } };
      assert(upDoc.status === 201 && upDocJson.data?.document.hasFile === true, `Document upload failed: ${JSON.stringify(upDocJson)}`);
      docId = upDocJson.data.document.id;

      const dlDoc = await fetch(`${BASE_URL}/api/v1/documents/${docId}/file`, {
        headers: { Cookie: sessOwn.cookie! },
      });
      assert(dlDoc.status === 200 && dlDoc.headers.get('content-type') === 'application/pdf', 'Document binary download failed');
      const downloadedBytes = new Uint8Array(await dlDoc.arrayBuffer());
      assert(Buffer.compare(Buffer.from(downloadedBytes), Buffer.from(pdfSample)) === 0, 'Downloaded document binary mismatch');

      // Profile & notification preferences update
      const notifPatch = await apiCall<{ notificationPrefs: { documents: boolean; charges: boolean } }>('/api/v1/me/notifications', {
        method: 'PATCH',
        cookie: sessOwn.cookie!,
        csrfToken: sessOwn.csrfToken,
        body: { documents: false, charges: true },
      });
      assert(
        notifPatch.status === 200 && notifPatch.json.data?.notificationPrefs.documents === false,
        `Notification preferences update failed: ${JSON.stringify(notifPatch)}`
      );
    });

    // 5. Real D1 Backup & Restore Verification into Fresh Isolated Persistence Directory
    await check('5. D1 Backup export & isolated SQL restore fidelity check', async () => {
      BACKUP_SQL_PATH = path.join(os.tmpdir(), `abr1-stage7-backup-${Date.now()}.sql`);
      RESTORE_PERSIST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'abr1-stage7-restore-'));

      const tmpWranglerCfg = {
        name: 'abr1-stage7-export',
        compatibility_date: '2026-11-28',
        d1_databases: [
          {
            binding: 'DB',
            database_name: 'abr1-local',
            database_id: '00000000-0000-0000-0000-000000000000',
            migrations_dir: path.resolve('migrations'),
            migrations_table: 'd1_migrations',
          },
        ],
      };
      fs.writeFileSync(path.join(TMP_WORK_DIR, 'wrangler.jsonc'), JSON.stringify(tmpWranglerCfg, null, 2), 'utf8');

      execFileSync(
        process.execPath,
        [WRANGLER_BIN, 'd1', 'export', 'abr1-local', '--local', '--output', BACKUP_SQL_PATH],
        { cwd: TMP_WORK_DIR, stdio: 'pipe' }
      );
      assert(fs.existsSync(BACKUP_SQL_PATH) && fs.statSync(BACKUP_SQL_PATH).size > 2000, 'D1 export file missing or unexpectedly small');

      // Strip Cloudflare internal d1_migrations / sqlite_sequence inserts if needed before executing into fresh sqlite file
      const rawSql = fs.readFileSync(BACKUP_SQL_PATH, 'utf8');
      const filteredSql = rawSql
        .split('\n')
        .filter((line) => !line.includes('INSERT INTO sqlite_sequence') && !line.includes('DELETE FROM sqlite_sequence'))
        .join('\n');
      const cleanRestoreSqlPath = `${BACKUP_SQL_PATH}.clean.sql`;
      fs.writeFileSync(cleanRestoreSqlPath, filteredSql, 'utf8');

      try {
        execFileSync(
          process.execPath,
          [WRANGLER_BIN, 'd1', 'execute', 'abr1-local', '--local', '--persist-to', RESTORE_PERSIST_DIR, '--file', cleanRestoreSqlPath],
          { stdio: 'pipe' }
        );
      } finally {
        fs.rmSync(cleanRestoreSqlPath, { force: true });
      }

      const [origPeople, restPeople] = [
        queryD1Json<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM people;', PERSIST_DIR),
        queryD1Json<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM people;', RESTORE_PERSIST_DIR),
      ];
      assert(
        origPeople[0]?.cnt === restPeople[0]?.cnt && Number(restPeople[0]?.cnt) === 7,
        `Restored people count mismatch: orig=${JSON.stringify(origPeople)} rest=${JSON.stringify(restPeople)} rawPeopleInserts=${rawSql.split('\n').filter((l) => l.includes('INSERT INTO people') || l.includes('INSERT INTO "people"')).length}`
      );

      const [origCharges, restCharges] = [
        queryD1Json<{ cnt: number; fx: string }>(`SELECT COUNT(*) AS cnt, MAX(fx_rate_date) AS fx FROM charges WHERE id = ${sqlStr(a8ChargeId)};`, PERSIST_DIR),
        queryD1Json<{ cnt: number; fx: string }>(`SELECT COUNT(*) AS cnt, MAX(fx_rate_date) AS fx FROM charges WHERE id = ${sqlStr(a8ChargeId)};`, RESTORE_PERSIST_DIR),
      ];
      assert(
        origCharges[0]?.cnt === 1 && restCharges[0]?.cnt === 1 && restCharges[0]?.fx === '2026-10-09',
        `Restored FX charge mismatch: ${JSON.stringify(restCharges)}`
      );

      const restDocs = queryD1Json<{ id: string; mime_type: string }>(
        `SELECT id, mime_type FROM documents WHERE id = ${sqlStr(docId)};`,
        RESTORE_PERSIST_DIR
      );
      assert(restDocs[0]?.id === docId && restDocs[0]?.mime_type === 'application/pdf', 'Restored document row mismatch');
    });

    // 6. Browser E2E: Profile reload, Financial Management fxRateDate UI, Responsive & Android IME Viewport Resize Checks, RTL
    browser = await chromium.launch({
      executablePath: CHROMIUM_EXECUTABLE,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    await check('6. Playwright Mobile IME resize (384x854 <-> 384x470), FX Date UI, Profile persistence & RTL', async () => {
      // 6a. Narrow 320px & Android IME 384x854 -> 384x470 on Auth Login + Resident Profile reload + Request form IME
      const mobCtx = await browser!.newContext({ viewport: { width: 320, height: 640 } });
      const mobPage = await mobCtx.newPage();
      await mobPage.goto(BASE_URL, { waitUntil: 'networkidle' });
      await assertNoHorizontalOverflow(mobPage, 'Login Screen (320px)');

      await mobPage.setViewportSize({ width: 384, height: 854 });
      await assertKeyboardResizeSafe(mobPage, '#login-password', 'Login Password IME');

      await loginInBrowser(mobPage, users.ownA8.email, users.ownA8.pass);
      await assertNoHorizontalOverflow(mobPage, 'Resident Home (384px)');

      // Verify Profile notification toggle persists across full browser reload
      await mobPage.click('nav[aria-label="Mobile menu"] button:has-text("Profile")');
      const docsSwitch = mobPage.locator('[data-testid="notif-toggle-documents"]');
      const beforeChecked = await docsSwitch.getAttribute('aria-checked');
      await Promise.all([
        mobPage.waitForResponse((r) => r.url().includes('/api/v1/me/notifications') && r.status() === 200),
        docsSwitch.click(),
      ]);
      await mobPage.reload({ waitUntil: 'networkidle' });
      await mobPage.click('nav[aria-label="Mobile menu"] button:has-text("Profile")');
      const afterChecked = await mobPage.locator('[data-testid="notif-toggle-documents"]').getAttribute('aria-checked');
      assert(beforeChecked !== afterChecked, 'Notification toggle did not persist across browser reload');

      // New Request form IME check at 384x470
      await mobPage.click('nav[aria-label="Mobile menu"] button:has-text("Requests")');
      await mobPage.click('button:has-text("New Request")');
      await assertKeyboardResizeSafe(mobPage, 'main textarea', 'Resident Create Request IME');

      // Switch to fa RTL & verify dir="rtl" + no horizontal overflow
      await mobPage.click('nav[aria-label="Mobile menu"] button:has-text("Profile")');
      await mobPage.selectOption('main select', 'fa');
      await mobPage.waitForTimeout(80);
      assert((await mobPage.evaluate(() => document.documentElement.dir)) === 'rtl', 'Expected RTL dir="rtl" for fa');
      await assertNoHorizontalOverflow(mobPage, 'Resident Profile (fa RTL 384px)');
      await mobCtx.close();

      // 6b. Manager FX Payment UI + IME Modal check at 384x470 + Desktop 1440px Report view (no raw UUID leaked)
      const mgrCtx = await browser!.newContext({ viewport: { width: 384, height: 854 } });
      const mgrPage = await mgrCtx.newPage();
      await loginInBrowser(mgrPage, users.mgr.email, users.mgr.pass);
      const openMenuCount = await mgrPage.locator('button[aria-label="Open menu"]').count();
      if (openMenuCount === 0) {
        await mgrPage.click('nav[aria-label="Mobile menu"] button:has-text("Profile")');
        await mgrPage.click('button:has-text("Management Console")');
        await mgrPage.waitForSelector('button[aria-label="Open menu"]', { timeout: 10000 });
      }
      await mgrPage.click('button[aria-label="Open menu"]');
      await mgrPage.click('div.fixed aside button:has-text("Finances")');
      await mgrPage.click('button:has-text("Record Payment")');
      const selects = mgrPage.locator('[role="dialog"] select');
      const selCount = await selects.count();
      for (let i = 0; i < selCount; i += 1) {
        const hasEur = await selects.nth(i).locator('option[value="EUR"]').count();
        if (hasEur > 0) {
          await selects.nth(i).selectOption('EUR');
          break;
        }
      }
      await mgrPage.waitForSelector('[role="dialog"] .bg-surface input[type="date"]', { timeout: 5000 });
      await assertKeyboardResizeSafe(mgrPage, '[role="dialog"] .bg-surface input[type="date"]', 'Finance Record Payment Modal IME');
      await mgrPage.keyboard.press('Escape');

      // Check 717px foldable and 1440px desktop viewports + verify B-26 unit code display in Apartments & Reports
      await mgrPage.setViewportSize({ width: 717, height: 840 });
      await assertNoHorizontalOverflow(mgrPage, 'Financial Management (717px)');

      await mgrPage.setViewportSize({ width: 1440, height: 900 });
      await mgrPage.click('aside.abr1-sidebar-desktop button:has-text("Reports")');
      await mgrPage.waitForTimeout(350);
      const reportBody = await mgrPage.locator('main').innerText();
      assert(reportBody.includes('B-26'), `Expected renamed B-26 code in Reports UI, got: ${reportBody.slice(0, 300)}`);
      await assertNoHorizontalOverflow(mgrPage, 'Management Reports (1440px)');
      await mgrCtx.close();
    });

    console.log(`\nALL STAGE 7 E2E CHECKS PASSED (${passed}/${passed}).`);
  } catch (err) {
    console.error('\n[ERROR] Stage 7 E2E suite failed:', err);
    if (workerLogs.length > 0) {
      console.error('--- Wrangler logs tail ---\n' + workerLogs.slice(-30).join(''));
    }
    throw err;
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    await killProcessTree(workerProc);
    if (TMP_WORK_DIR) {
      fs.rmSync(TMP_WORK_DIR, { recursive: true, force: true });
    }
    if (RESTORE_PERSIST_DIR) {
      fs.rmSync(RESTORE_PERSIST_DIR, { recursive: true, force: true });
    }
    if (BACKUP_SQL_PATH) {
      fs.rmSync(BACKUP_SQL_PATH, { force: true });
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
