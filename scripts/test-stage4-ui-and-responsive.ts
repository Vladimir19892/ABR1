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
  const tmpFile = path.join(os.tmpdir(), `abr1-ui-${Date.now()}-${randomBytes(4).toString('hex')}.sql`);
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
  PERSIST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'abr1-ui-stage4-persist-'));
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

async function uploadAttachmentCall<T = unknown>(
  pathname: string,
  file: { name: string; type: string; bytes: Uint8Array },
  options: { cookie: string; csrfToken: string }
): Promise<{
  status: number;
  json: { ok: boolean; data?: T; error?: { code: string; message: string } };
}> {
  const form = new FormData();
  const blob = new Blob([Uint8Array.from(file.bytes)], { type: file.type });
  form.append('file', blob, file.name);

  const res = await fetch(`${BASE_URL}${pathname}`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      Origin: BASE_URL,
      Cookie: options.cookie,
      'X-CSRF-Token': options.csrfToken,
    },
    body: form,
  });
  return {
    status: res.status,
    json: JSON.parse(await res.text()),
  };
}

async function loginAsApi(identifier: string, password: string): Promise<{ cookie: string; csrfToken: string }> {
  const res = await apiCall<{ csrfToken: string }>('/api/v1/auth/login', {
    method: 'POST',
    body: { identifier, password, rememberMe: false },
  });
  assert(res.status === 200 && res.json.ok && res.json.data?.csrfToken, `API login failed for ${identifier}`);
  return {
    cookie: extractSessionCookie(res.headers.get('set-cookie')),
    csrfToken: res.json.data.csrfToken,
  };
}

// 1x1 PNG valid binary
function makeValidPng(): Uint8Array {
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64'
  );
}

function makePdfBytes(): Uint8Array {
  return new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');
}

interface ViewportCheckResult {
  scrollWidth: number;
  innerWidth: number;
  overflowingControls: Array<{ tag: string; text: string; left: number; right: number; width: number }>;
}

async function assertNoHorizontalOverflow(page: Page, screenLabel: string, viewportName: string): Promise<void> {
  // Allow layout / paint to settle briefly
  await page.waitForTimeout(80);
  const res = await page.evaluate<ViewportCheckResult>(() => {
    const innerWidth = window.innerWidth;
    const scrollWidth = document.documentElement.scrollWidth;
    const overflowingControls: Array<{
      tag: string;
      text: string;
      left: number;
      right: number;
      width: number;
    }> = [];

    const controls = document.querySelectorAll('button, input, select, textarea, a');
    for (const el of controls) {
      if (!(el instanceof HTMLElement)) continue;
      // Skip hidden inputs / off-screen decorative links / elements inside horizontally scrollable table wrappers
      if (el.closest('.overflow-x-auto')) continue;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      // Ignore mobile drawer buttons off-screen when drawer is closed
      if (el.closest('aside') && rect.right <= 0) continue;

      if (rect.left < -1 || rect.right > innerWidth + 1) {
        overflowingControls.push({
          tag: el.tagName.toLowerCase(),
          text: (el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').trim().slice(0, 60),
          left: Math.round(rect.left),
          right: Math.round(rect.right),
          width: Math.round(rect.width),
        });
      }
    }

    return { scrollWidth, innerWidth, overflowingControls };
  });

  assert(
    res.scrollWidth <= res.innerWidth,
    `[${viewportName}] Horizontal page overflow on ${screenLabel}: scrollWidth=${res.scrollWidth} > innerWidth=${res.innerWidth}`
  );
  assert(
    res.overflowingControls.length === 0,
    `[${viewportName}] Clipped/overflowing controls on ${screenLabel} (innerWidth=${res.innerWidth}): ${JSON.stringify(
      res.overflowingControls
    )}`
  );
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

async function main(): Promise<void> {
  console.log('--- ABR1 Stage 4 UI, Attachments & Responsive Verification Suite ---');
  assert(fs.existsSync(CHROMIUM_EXECUTABLE), `Chromium binary missing at ${CHROMIUM_EXECUTABLE}`);

  console.log('  [PREP] Building frontend bundle via vite build...');
  execFileSync(process.execPath, [VITE_BIN, 'build'], { stdio: 'pipe' });

  resetCleanMigrations();

  const users = {
    mgr: { id: `per_${randomUUID().replace(/-/g, '')}`, email: 'bobgameak@gmail.com', pass: randomSecret('MgrPass12') },
    tenantA20: { id: `per_${randomUUID().replace(/-/g, '')}`, email: 'volodya.litvinov.89@bk.ru', pass: randomSecret('ResPass12') },
    ownerB1: { id: `per_${randomUUID().replace(/-/g, '')}`, email: `owner.b1.${randomBytes(3).toString('hex')}@abr1.test`, pass: randomSecret('OwnB1Pass') },
  };

  const hashes = await Promise.all([
    makeHash(users.mgr.pass),
    makeHash(users.tenantA20.pass),
    makeHash(users.ownerB1.pass),
  ]);

  const nowIso = new Date().toISOString();
  runD1Sql(`
    INSERT INTO apartments (id, block, unit_number, floor, layout, created_at, updated_at)
    VALUES
      ('A-20', 'A', 20, 5, '2+1', ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      ('B-1', 'B', 1, 1, '1+1', ${sqlStr(nowIso)}, ${sqlStr(nowIso)});

    INSERT INTO people (id, email, email_normalized, legal_original_name, preferred_language, status, password_hash, password_algo_version, password_updated_at, failed_login_count, created_at, updated_at)
    VALUES
      (${sqlStr(users.mgr.id)}, ${sqlStr(users.mgr.email)}, ${sqlStr(users.mgr.email.toLowerCase())}, 'Vladimir Manager', 'en', 'active', ${sqlStr(hashes[0])}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(users.tenantA20.id)}, ${sqlStr(users.tenantA20.email)}, ${sqlStr(users.tenantA20.email.toLowerCase())}, 'Volodya Resident A20', 'en', 'active', ${sqlStr(hashes[1])}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(users.ownerB1.id)}, ${sqlStr(users.ownerB1.email)}, ${sqlStr(users.ownerB1.email.toLowerCase())}, 'Elena Owner B1', 'en', 'active', ${sqlStr(hashes[2])}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)});

    INSERT INTO person_roles (id, person_id, role, is_active, granted_at) VALUES
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.mgr.id)}, 'MANAGER', 1, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.tenantA20.id)}, 'TENANT_RESIDENT', 1, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.ownerB1.id)}, 'PROPERTY_OWNER', 1, ${sqlStr(nowIso)});

    INSERT INTO person_apartments (id, person_id, apartment_id, relationship_type, is_primary_contact, can_view_finances, is_active, valid_from, created_at, updated_at) VALUES
      (${sqlStr(`pa_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.tenantA20.id)}, 'A-20', 'tenant', 1, 0, 1, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(`pa_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.ownerB1.id)}, 'B-1', 'owner', 1, 1, 1, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}, ${sqlStr(nowIso)});
  `);

  const port = await getFreePort();
  BASE_URL = `http://127.0.0.1:${port}`;
  const workerLogs: string[] = [];
  const workerProc = spawn(
    process.execPath,
    [WRANGLER_BIN, 'dev', '--local', '--port', String(port), '--persist-to', PERSIST_DIR],
    {
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    }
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

    // Seed Service Desk request + R2 attachments using TENANT_RESIDENT
    const sessMgr = await loginAsApi(users.mgr.email, users.mgr.pass);
    const sessTenant = await loginAsApi(users.tenantA20.email, users.tenantA20.pass);
    const sessOtherB1 = await loginAsApi(users.ownerB1.email, users.ownerB1.pass);

    const createReqRes = await apiCall<{ request: { id: string; requestCode: string } }>(
      '/api/v1/requests',
      {
        method: 'POST',
        cookie: sessTenant.cookie,
        csrfToken: sessTenant.csrfToken,
        body: {
          scopeType: 'apartment',
          apartmentId: 'A-20',
          locationArea: 'apartment',
          category: 'plumbing',
          title: 'Bathroom valve leak on A-20 balcony connection with a long descriptive title for wrapping check',
          description:
            'Water pressure drops and valve drips continuously near the balcony utility cabinet. Needs seal replacement.',
          priority: 'URGENT',
        },
      }
    );
    assert(createReqRes.status === 201 && createReqRes.json.data?.request.id, 'Failed to create A-20 request');
    const requestId = createReqRes.json.data.request.id;

    const pngBytes = makeValidPng();
    const pdfBytes = makePdfBytes();

    const up1 = await uploadAttachmentCall<{ attachment: { id: string } }>(
      `/api/v1/requests/${requestId}/attachments`,
      { name: 'balcony-valve-photo-with-long-filename-check.png', type: 'image/png', bytes: pngBytes },
      { cookie: sessTenant.cookie, csrfToken: sessTenant.csrfToken }
    );
    assert(up1.status === 201 && up1.json.data?.attachment.id, 'PNG upload failed');
    const attPngId = up1.json.data.attachment.id;

    const up2 = await uploadAttachmentCall<{ attachment: { id: string } }>(
      `/api/v1/requests/${requestId}/attachments`,
      { name: 'inspection-report-2026.pdf', type: 'application/pdf', bytes: pdfBytes },
      { cookie: sessTenant.cookie, csrfToken: sessTenant.csrfToken }
    );
    assert(up2.status === 201 && up2.json.data?.attachment.id, 'PDF upload failed');
    const attPdfId = up2.json.data.attachment.id;

    await check('API & D1/R2 attachment consistency + RBAC authorization & 403 isolation', async () => {
      // Authorized list for TENANT_RESIDENT and MANAGER
      const listRes = await apiCall<{ attachments: unknown[]; attachmentCount: number }>(
        `/api/v1/requests/${requestId}/attachments`,
        { cookie: sessTenant.cookie }
      );
      assert(listRes.status === 200 && listRes.json.data?.attachmentCount === 2, 'Tenant attachment list failed');

      const mgrListRes = await apiCall<{ attachments: unknown[]; attachmentCount: number }>(
        `/api/v1/requests/${requestId}/attachments`,
        { cookie: sessMgr.cookie }
      );
      assert(mgrListRes.status === 200 && mgrListRes.json.data?.attachmentCount === 2, 'Manager attachment list failed');

      // Unauthorized resident B-1 denied 403 on list & file
      const unauthList = await apiCall(`/api/v1/requests/${requestId}/attachments`, {
        cookie: sessOtherB1.cookie,
      });
      assert(unauthList.status === 403, `Expected 403 for B-1 list, got ${unauthList.status}`);

      const unauthFile = await fetch(`${BASE_URL}/api/v1/requests/${requestId}/attachments/${attPngId}/file`, {
        headers: { Cookie: sessOtherB1.cookie },
      });
      assert(unauthFile.status === 403, `Expected 403 for B-1 file download, got ${unauthFile.status}`);

      // Authorized R2 bytes retrieval
      const mgrFile = await fetch(`${BASE_URL}/api/v1/requests/${requestId}/attachments/${attPdfId}/file?download=1`, {
        headers: { Cookie: sessMgr.cookie },
      });
      assert(mgrFile.status === 200, `Expected 200 for Manager PDF download, got ${mgrFile.status}`);
      const downloaded = new Uint8Array(await mgrFile.arrayBuffer());
      assert(Buffer.compare(Buffer.from(downloaded), Buffer.from(pdfBytes)) === 0, 'PDF bytes mismatch with R2');

      // D1 consistency
      const d1Rows = queryD1Json<{ attachment_count: number }>(
        `SELECT attachment_count FROM requests WHERE id = ${sqlStr(requestId)};`
      );
      assert(d1Rows[0]?.attachment_count === 2, `Expected D1 attachment_count=2, got ${d1Rows[0]?.attachment_count}`);
      const d1AttCount = queryD1Json<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM request_attachments WHERE request_id = ${sqlStr(requestId)} AND deleted_at IS NULL;`
      );
      assert(d1AttCount[0]?.cnt === 2, `Expected 2 active rows in request_attachments, got ${d1AttCount[0]?.cnt}`);
    });

    browser = await chromium.launch({
      executablePath: CHROMIUM_EXECUTABLE,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    await check('Bug 2 UI (Resident): attachments list resolves without infinite loading loop + preview modal works', async () => {
      const context = await browser!.newContext({ viewport: { width: 344, height: 882 } });
      const page = await context.newPage();
      const pageErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));

      let attachmentsFetchCount = 0;
      page.on('request', (req) => {
        if (req.url().includes(`/api/v1/requests/${requestId}/attachments`) && req.method() === 'GET' && !req.url().includes('/file')) {
          attachmentsFetchCount += 1;
        }
      });

      await loginInBrowser(page, users.tenantA20.email, users.tenantA20.pass);
      await page.click('nav[aria-label="Mobile menu"] button:has-text("Requests")');
      await page.waitForSelector('button:has-text("balcony connection")', { timeout: 10000 });
      await page.click('button:has-text("balcony connection")');

      // Wait for loading text to resolve and attachments to appear
      await page.waitForSelector('text=balcony-valve-photo-with-long-filename-check.png', { timeout: 10000 });
      await page.waitForSelector('text=inspection-report-2026.pdf', { timeout: 10000 });

      // Wait 600ms and ensure NOT stuck in loading & NOT looping requests
      await page.waitForTimeout(600);
      const loadingVisible = await page.locator('text=Loading attachments').isVisible();
      assert(!loadingVisible, 'Resident attachments remained in loading state');
      assert(
        attachmentsFetchCount <= 2,
        `Detected attachment fetch loop in Resident view! Expected <= 2 fetches, got ${attachmentsFetchCount}`
      );
      assert(pageErrors.length === 0, `Page errors occurred: ${pageErrors.join('; ')}`);

      await assertNoHorizontalOverflow(page, 'Resident Request Details (344px)', 'Fold4-Cover');

      // Open and close image preview modal
      await page.locator('section button:has-text("Preview")').first().click();
      await page.waitForSelector('button:has-text("Close")', { timeout: 10000 });
      await assertNoHorizontalOverflow(page, 'Resident Attachment Preview Modal (344px)', 'Fold4-Cover');
      await page.locator('button:has-text("Close")').first().click();
      await context.close();
    });

    await check('Bug 2 UI Error & Retry Flow: explicit error box renders on 500 and Retry recovers cleanly', async () => {
      const context = await browser!.newContext({ viewport: { width: 360, height: 800 } });
      const page = await context.newPage();

      await loginInBrowser(page, users.tenantA20.email, users.tenantA20.pass);

      // Intercept attachment list endpoint with 500 BEFORE navigating to details
      let failNext = true;
      await page.route(`**/api/v1/requests/${requestId}/attachments`, async (route) => {
        if (failNext && route.request().method() === 'GET') {
          await route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({
              ok: false,
              error: { code: 'ATTACHMENT_STORAGE_ERROR', message: 'Simulated temporary failure' },
            }),
          });
          return;
        }
        await route.continue();
      });

      await page.click('nav[aria-label="Mobile menu"] button:has-text("Requests")');
      await page.waitForSelector('button:has-text("balcony connection")');
      await page.click('button:has-text("balcony connection")');

      // Assert loading disappears and explicit error + Retry button render
      const alertBox = page.locator('section [role="alert"]');
      await alertBox.waitFor({ state: 'visible', timeout: 10000 });
      const retryBtn = alertBox.locator('button:has-text("Retry")');
      await retryBtn.waitFor({ state: 'visible', timeout: 5000 });
      assert(!(await page.locator('text=Loading attachments').isVisible()), 'Loading spinner did not stop on error');

      // Switch off simulated failure and click Retry
      failNext = false;
      await retryBtn.click();

      await page.waitForSelector('text=balcony-valve-photo-with-long-filename-check.png', { timeout: 10000 });
      await page.waitForSelector('text=inspection-report-2026.pdf', { timeout: 10000 });
      assert(!(await alertBox.isVisible()), 'Error alert should disappear after Retry succeeds');

      await assertNoHorizontalOverflow(page, 'Resident Request Details after Retry', 'Android-360');
      await context.close();
    });

    await check('Bug 2 UI (Manager): attachments resolve cleanly + Post Update button is never clipped', async () => {
      const context = await browser!.newContext({ viewport: { width: 344, height: 882 } });
      const page = await context.newPage();
      let mgrFetchCount = 0;
      page.on('request', (req) => {
        if (req.url().includes(`/api/v1/requests/${requestId}/attachments`) && req.method() === 'GET' && !req.url().includes('/file')) {
          mgrFetchCount += 1;
        }
      });

      await loginInBrowser(page, users.mgr.email, users.mgr.pass);

      // Open mobile drawer on 344px to reach Service Desk (nav label: "Requests")
      await page.click('button[aria-label="Open menu"]');
      await page.click('div.fixed aside button:has-text("Requests")');
      await page.waitForSelector('button:has-text("balcony connection")');
      await page.click('button:has-text("balcony connection")');

      await page.waitForSelector('text=balcony-valve-photo-with-long-filename-check.png', { timeout: 10000 });
      await page.waitForSelector('text=inspection-report-2026.pdf', { timeout: 10000 });
      await page.waitForTimeout(500);

      assert(!(await page.locator('text=Loading attachments').isVisible()), 'Manager attachments remained in loading state');
      assert(mgrFetchCount <= 2, `Detected attachment fetch loop in Manager view! count=${mgrFetchCount}`);

      // Verify "Post Update" button is visible and completely inside 344px viewport
      const postUpdateBtn = page.locator('button[type="submit"]:has-text("Post Update")');
      await postUpdateBtn.waitFor({ state: 'visible' });
      const box = await postUpdateBtn.boundingBox();
      assert(box && box.width > 40, 'Post Update button has invalid bounding box');
      assert(
        box.x >= 0 && box.x + box.width <= 344,
        `Post Update button clipped at 344px! x=${box.x}, right=${box.x + box.width}`
      );

      await assertNoHorizontalOverflow(page, 'Management Request Details (344px)', 'Fold4-Cover');
      await context.close();
    });

    const viewports = [
      { name: 'Fold4-Cover', width: 344, height: 882 },
      { name: 'Android-360', width: 360, height: 800 },
      { name: 'Mobile-390', width: 390, height: 844 },
      { name: 'Mobile-430', width: 430, height: 932 },
      { name: 'Fold4-Unfolded', width: 717, height: 840 },
      { name: 'Tablet-768', width: 768, height: 1024 },
      { name: 'Laptop-1024', width: 1024, height: 768 },
      { name: 'Desktop-1440', width: 1440, height: 900 },
    ];

    await check('Bug 1 Responsive Matrix: zero horizontal overflow & zero clipped controls across 8 viewports', async () => {
      for (const vp of viewports) {
        const context = await browser!.newContext({ viewport: { width: vp.width, height: vp.height } });
        const page = await context.newPage();

        // 1. Login screen
        await page.goto(BASE_URL, { waitUntil: 'networkidle' });
        await assertNoHorizontalOverflow(page, 'Login Screen', vp.name);

        // 2. Owner B1 Resident Portal (has Home, Payments, Requests, News, Profile)
        await loginInBrowser(page, users.ownerB1.email, users.ownerB1.pass);
        await assertNoHorizontalOverflow(page, 'Resident Home', vp.name);

        // Payments + Payment Instructions
        const navSelector = vp.width >= 1024 ? 'header nav' : 'nav[aria-label="Mobile menu"]';
        await page.click(`${navSelector} button:has-text("Payments")`);
        await assertNoHorizontalOverflow(page, 'My Payments', vp.name);

        await page.click('button:has-text("Payment Details")');
        await assertNoHorizontalOverflow(page, 'Payment Instructions', vp.name);

        // Announcements
        await page.click(`${navSelector} button:has-text("Announcements")`);
        await assertNoHorizontalOverflow(page, 'Resident Announcements', vp.name);

        // Create Request
        await page.click(`${navSelector} button:has-text("Requests")`);
        await assertNoHorizontalOverflow(page, 'My Requests', vp.name);
        await page.click('button:has-text("New Request")');
        await assertNoHorizontalOverflow(page, 'Create Request', vp.name);

        // Profile
        await page.click(`${navSelector} button:has-text("Profile")`);
        await assertNoHorizontalOverflow(page, 'Resident Profile', vp.name);

        // Sign out via Profile modal
        await page.click('button:has-text("Sign out")');
        await page.locator('[role="dialog"] button:has-text("Sign out")').click();
        await page.waitForSelector('#login-identifier', { timeout: 10000 });

        // 3. Manager Portal across main routes + Service Request Management
        await loginInBrowser(page, users.mgr.email, users.mgr.pass);
        await assertNoHorizontalOverflow(page, 'Management Overview', vp.name);

        const navViaSidebar = async (label: string, screenTitle: string) => {
          if (vp.width < 1024) {
            await page.click('button[aria-label="Open menu"]');
            await page.click(`div.fixed aside button:has-text("${label}")`);
          } else {
            await page.click(`aside button:has-text("${label}")`);
          }
          await assertNoHorizontalOverflow(page, screenTitle, vp.name);
        };

        await navViaSidebar('Apartments', 'Apartments Directory');
        await navViaSidebar('Residents', 'Residents Management');
        await navViaSidebar('Finances', 'Financial Management');
        await navViaSidebar('Announcements', 'Announcements Center');
        await navViaSidebar('Documents', 'Document Center');
        await navViaSidebar('Reports', 'Management Reports');
        await navViaSidebar('Settings', 'Management Settings');
        await navViaSidebar('Requests', 'Management Service Desk');

        // Open A-20 Service Request Details in Management
        await page.waitForSelector('button:has-text("balcony connection")');
        await page.click('button:has-text("balcony connection")');
        await page.waitForSelector('text=balcony-valve-photo-with-long-filename-check.png', { timeout: 10000 });
        await assertNoHorizontalOverflow(page, 'Management Request Details', vp.name);

        // Explicitly check "Post Update" button bounds at this viewport
        const postBtn = page.locator('button[type="submit"]:has-text("Post Update")');
        const box = await postBtn.boundingBox();
        assert(box && box.width > 0 && box.x >= 0 && box.x + box.width <= vp.width + 1, `[${vp.name}] Post Update button clipped!`);

        // On Fold 4 viewports (344px & 717px), also verify long Russian labels ("Опубликовать обновление") without overflow
        if (vp.width === 344 || vp.width === 717) {
          await page.selectOption('select[aria-label="Select language"]', 'ru');
          const ruPostBtn = page.locator('button[type="submit"]:has-text("Опубликовать обновление")');
          await ruPostBtn.waitFor({ state: 'visible', timeout: 5000 });
          const ruBox = await ruPostBtn.boundingBox();
          assert(
            ruBox && ruBox.width > 0 && ruBox.x >= 0 && ruBox.x + ruBox.width <= vp.width + 1,
            `[${vp.name}] Russian "Опубликовать обновление" button clipped!`
          );
          assert(!(await page.locator('text=Загрузка списка вложений').isVisible()), `[${vp.name}] Russian attachments showed loading state!`);
          await assertNoHorizontalOverflow(page, 'Management Request Details (RU)', vp.name);
        }

        await context.close();
      }
    });

    console.log(`\nALL STAGE 4 UI & RESPONSIVE CHECKS PASSED (${passed}/${passed}).`);
  } catch (err) {
    console.error('\n[ERROR] Stage 4 UI & Responsive test failed.');
    console.error('Worker logs tail:\n' + workerLogs.slice(-30).join(''));
    throw err;
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    await killProcessTree(workerProc);
    if (PERSIST_DIR) {
      fs.rmSync(PERSIST_DIR, { recursive: true, force: true });
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
