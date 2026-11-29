import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { argon2id } from 'argon2-wasm-edge';
import {
  handleGetAttachmentFile,
  handleUploadAttachment,
} from '../worker/routes/attachments';
import type { Env, RequestContext } from '../worker/types';

const WRANGLER_BIN = path.resolve('node_modules/wrangler/bin/wrangler.js');
let BASE_URL = 'http://127.0.0.1:8792';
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
  const tmpFile = path.join(os.tmpdir(), `abr1-s4-${Date.now()}-${randomBytes(4).toString('hex')}.sql`);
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
  PERSIST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'abr1-stage4-persist-'));
  execFileSync(
    process.execPath,
    [WRANGLER_BIN, 'd1', 'migrations', 'apply', 'abr1-local', '--local', '--persist-to', PERSIST_DIR],
    {
      input: 'y\n',
      stdio: 'pipe',
    }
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
    csrfToken?: string;
    origin?: string;
  } = {}
): Promise<{
  status: number;
  headers: Headers;
  json: { ok: boolean; data?: T; error?: { code: string; message: string; details?: unknown } };
}> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.cookie) headers.Cookie = options.cookie;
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

async function uploadAttachmentCall<T = unknown>(
  pathname: string,
  file: { name: string; type: string; bytes: Uint8Array },
  options: {
    cookie?: string;
    csrfToken?: string;
    origin?: string;
  } = {}
): Promise<{
  status: number;
  headers: Headers;
  json: { ok: boolean; data?: T; error?: { code: string; message: string; details?: unknown } };
}> {
  const form = new FormData();
  const blob = new Blob([Uint8Array.from(file.bytes)], { type: file.type });
  form.append('file', blob, file.name);

  const headers: Record<string, string> = {
    Accept: 'application/json',
    Origin: options.origin ?? BASE_URL,
  };
  if (options.cookie) headers.Cookie = options.cookie;
  if (options.csrfToken) headers['X-CSRF-Token'] = options.csrfToken;

  const res = await fetch(`${BASE_URL}${pathname}`, {
    method: 'POST',
    headers,
    body: form,
  });

  const text = await res.text();
  let json: { ok: boolean; data?: T; error?: { code: string; message: string; details?: unknown } };
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`Expected JSON from POST ${pathname} (${res.status}), got: ${text.slice(0, 200)}`);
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

async function loginAs(identifier: string, password: string): Promise<{ cookie: string; csrfToken: string }> {
  const res = await apiCall<{ csrfToken: string }>('/api/v1/auth/login', {
    method: 'POST',
    body: { identifier, password, rememberMe: false },
  });
  assert(res.status === 200 && res.json.ok && res.json.data?.csrfToken, `Login failed for ${identifier}`);
  return {
    cookie: extractSessionCookie(res.headers.get('set-cookie')),
    csrfToken: res.json.data.csrfToken,
  };
}

// Valid test binary fixtures
function makeJpegBytes(extraLen = 32): Uint8Array {
  const buf = new Uint8Array(4 + extraLen);
  buf[0] = 0xff;
  buf[1] = 0xd8;
  buf[2] = 0xff;
  buf[3] = 0xe0;
  for (let i = 4; i < buf.length; i += 1) buf[i] = (i * 17) & 0xff;
  return buf;
}

function makePngBytes(): Uint8Array {
  return new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  ]);
}

function makeWebpBytes(): Uint8Array {
  return new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00,
    0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
    0x18, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  ]);
}

function makePdfBytes(): Uint8Array {
  return new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');
}

async function runRollbackAndMissingObjectInProcessTests(): Promise<void> {
  const rawToken = randomSecret('Tok');
  const csrfToken = randomSecret('Csrf');
  const csrfHash = createHash('sha256').update(csrfToken).digest('hex');

  const storedObjects = new Map<string, Uint8Array>();
  const deletedKeys: string[] = [];

  const mockR2 = {
    async put(key: string, value: ArrayBuffer | ArrayBufferView) {
      const bytes =
        value instanceof Uint8Array
          ? new Uint8Array(value)
          : ArrayBuffer.isView(value)
          ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
          : new Uint8Array(value);
      storedObjects.set(key, bytes);
      return null;
    },
    async get(key: string) {
      const bytes = storedObjects.get(key);
      if (!bytes) return null;
      return {
        size: bytes.byteLength,
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(bytes);
            controller.close();
          },
        }),
      };
    },
    async delete(key: string | string[]) {
      const list = Array.isArray(key) ? key : [key];
      for (const k of list) {
        storedObjects.delete(k);
        deletedKeys.push(k);
      }
    },
  };

  function createMockD1(options: { failAttachmentInsert: boolean; missingR2AttachmentRow?: boolean }) {
    const nowIso = new Date().toISOString();
    const requestRow = {
      id: 'req_rollback_1',
      request_code: 'REQ-999999',
      author_person_id: 'per_mgr_test',
      apartment_id: null,
      scope_type: 'common_area',
      block: 'COMMON',
      location_area: 'pool',
      location_detail: null,
      category: 'pool',
      title: 'Rollback Test Ticket',
      description: 'Testing D1 rollback when attachment insert fails',
      status: 'NEW',
      priority: 'NORMAL',
      assigned_person_id: null,
      visibility_scope: 'PRIVATE',
      is_sensitive: 0,
      public_summary: null,
      attachment_count: 0,
      resolution_summary: null,
      created_at: nowIso,
      updated_at: nowIso,
      resolved_at: null,
      closed_at: null,
      cancelled_at: null,
      author_name: 'Test Manager',
      assigned_name: null,
    };

    return {
      prepare(sql: string) {
        const stmt = {
          args: [] as unknown[],
          bind(...args: unknown[]) {
            stmt.args = args;
            return stmt;
          },
          async first<T = unknown>(): Promise<T | null> {
            if (sql.includes('FROM sessions s') && sql.includes('people p')) {
              return {
                id: 'ses_1',
                person_id: 'per_mgr_test',
                csrf_token_hash: csrfHash,
                expires_at: new Date(Date.now() + 3600_000).toISOString(),
                last_activity_at: nowIso,
                revoked_at: null,
                person_status: 'active',
              } as T;
            }
            if (sql.includes('FROM people') && sql.includes('WHERE id = ?')) {
              return {
                id: 'per_mgr_test',
                email: 'mgr@abr1.test',
                legal_original_name: 'Test Manager',
                preferred_language: 'en',
                status: 'active',
              } as T;
            }
            if (sql.includes('FROM requests r') && sql.includes('WHERE r.id = ?')) {
              return requestRow as T;
            }
            if (sql.includes('FROM request_participants')) {
              return null;
            }
            if (sql.includes('SELECT COUNT(*) AS cnt FROM request_attachments')) {
              return { cnt: 0 } as T;
            }
            if (sql.includes('FROM request_attachments') && !sql.includes('COUNT(*)') && options.missingR2AttachmentRow) {
              return {
                id: 'att_missing_1',
                request_id: requestRow.id,
                uploaded_by_person_id: 'per_mgr_test',
                uploaded_by_name: 'Test Manager',
                original_filename: 'missing.png',
                object_key: 'requests/req_rollback_1/does-not-exist',
                mime_type: 'image/png',
                file_size: 24,
                attachment_type: 'image',
                created_at: nowIso,
              } as T;
            }
            return null;
          },
          async all<T = unknown>() {
            if (sql.includes('FROM person_roles')) {
              return { results: [{ role: 'MANAGER' }] as T[] };
            }
            if (sql.includes('FROM person_apartments')) {
              return { results: [] as T[] };
            }
            return { results: [] as T[] };
          },
          async run() {
            if (sql.includes('INSERT INTO request_attachments') && options.failAttachmentInsert) {
              throw new Error('SIMULATED_D1_INSERT_FAILURE');
            }
            return { meta: { changes: 1 } };
          },
        };
        return stmt;
      },
      async batch() {
        return [];
      },
    };
  }

  // Test 1: D1 insert failure rolls back R2 object cleanly (zero orphan objects)
  {
    const env = {
      APP_ENV: 'local',
      DB: createMockD1({ failAttachmentInsert: true }),
      ATTACHMENTS_BUCKET: mockR2,
    } as unknown as Env;

    const form = new FormData();
    form.append('file', new Blob([Uint8Array.from(makePngBytes())], { type: 'image/png' }), 'rollback.png');

    const uploadReq = new Request('http://127.0.0.1/api/v1/requests/req_rollback_1/attachments', {
      method: 'POST',
      headers: {
        Cookie: `abr1_session=${rawToken}`,
        'X-CSRF-Token': csrfToken,
        Origin: 'http://127.0.0.1',
      },
      body: form,
    });

    const ctx: RequestContext = {
      requestId: randomUUID(),
      url: new URL(uploadReq.url),
      startedAtMs: Date.now(),
    };

    let threwCode = '';
    try {
      await handleUploadAttachment(uploadReq, env, ctx, 'req_rollback_1');
    } catch (err) {
      threwCode = (err as { code?: string }).code ?? '';
    }
    assert(threwCode === 'ATTACHMENT_METADATA_ERROR', `Expected ATTACHMENT_METADATA_ERROR on D1 failure, got ${threwCode}`);
    assert(storedObjects.size === 0, `Expected R2 bucket to be empty after rollback, had ${storedObjects.size} objects`);
    assert(deletedKeys.length === 1, `Expected 1 R2 delete rollback call, got ${deletedKeys.length}`);
  }

  // Test 2: Missing R2 object returns 404 ATTACHMENT_OBJECT_MISSING
  {
    const env = {
      APP_ENV: 'local',
      DB: createMockD1({ failAttachmentInsert: false, missingR2AttachmentRow: true }),
      ATTACHMENTS_BUCKET: mockR2,
    } as unknown as Env;

    const getReq = new Request('http://127.0.0.1/api/v1/requests/req_rollback_1/attachments/att_missing_1/file', {
      method: 'GET',
      headers: {
        Cookie: `abr1_session=${rawToken}`,
      },
    });
    const ctx: RequestContext = {
      requestId: randomUUID(),
      url: new URL(getReq.url),
      startedAtMs: Date.now(),
    };

    let threwStatus = 0;
    let threwCode = '';
    try {
      await handleGetAttachmentFile(getReq, env, ctx, 'req_rollback_1', 'att_missing_1');
    } catch (err) {
      threwStatus = (err as { status?: number }).status ?? 0;
      threwCode = (err as { code?: string }).code ?? '';
    }
    assert(
      threwStatus === 404 && threwCode === 'ATTACHMENT_OBJECT_MISSING',
      `Expected 404 ATTACHMENT_OBJECT_MISSING when R2 object missing, got ${threwStatus} ${threwCode}`
    );
  }
}

async function runStage4Tests(): Promise<void> {
  console.log('--- Stage 4 R2 Attachments Integration Suite ---');
  let passed = 0;
  const check = (label: string, fn: () => void | Promise<void>) =>
    Promise.resolve(fn()).then(() => {
      passed += 1;
      console.log(`  [PASS] ${label}`);
    });

  // Run rollback & missing-object unit integration checks first
  await check('D1 failure rollback deletes orphaned R2 object & missing R2 object returns 404 ATTACHMENT_OBJECT_MISSING', async () => {
    await runRollbackAndMissingObjectInProcessTests();
  });

  resetCleanMigrations();

  const users = {
    mgr: { id: `per_${randomUUID().replace(/-/g, '')}`, email: `mgr.${randomBytes(4).toString('hex')}@abr1.test`, pass: randomSecret('Mgr') },
    ownerA: { id: `per_${randomUUID().replace(/-/g, '')}`, email: `ownera.${randomBytes(4).toString('hex')}@abr1.test`, pass: randomSecret('OwnA') },
    coResA: { id: `per_${randomUUID().replace(/-/g, '')}`, email: `coresa.${randomBytes(4).toString('hex')}@abr1.test`, pass: randomSecret('CoA') },
    staff1: { id: `per_${randomUUID().replace(/-/g, '')}`, email: `staff1.${randomBytes(4).toString('hex')}@abr1.test`, pass: randomSecret('Stf1') },
    staff2: { id: `per_${randomUUID().replace(/-/g, '')}`, email: `staff2.${randomBytes(4).toString('hex')}@abr1.test`, pass: randomSecret('Stf2') },
    acct: { id: `per_${randomUUID().replace(/-/g, '')}`, email: `acct.${randomBytes(4).toString('hex')}@abr1.test`, pass: randomSecret('Acct') },
  };

  const hashes = await Promise.all([
    makeHash(users.mgr.pass),
    makeHash(users.ownerA.pass),
    makeHash(users.coResA.pass),
    makeHash(users.staff1.pass),
    makeHash(users.staff2.pass),
    makeHash(users.acct.pass),
  ]);

  const nowIso = new Date().toISOString();
  runD1Sql(`
    INSERT INTO apartments (id, block, unit_number, floor, layout, created_at, updated_at)
    VALUES
      ('A-8', 'A', 8, 2, '2+1', ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      ('B-3', 'B', 3, 1, '1+1', ${sqlStr(nowIso)}, ${sqlStr(nowIso)});

    INSERT INTO people (id, email, email_normalized, legal_original_name, preferred_language, status, password_hash, password_algo_version, password_updated_at, failed_login_count, created_at, updated_at)
    VALUES
      (${sqlStr(users.mgr.id)}, ${sqlStr(users.mgr.email)}, ${sqlStr(users.mgr.email.toLowerCase())}, 'Yilmaz Manager', 'en', 'active', ${sqlStr(hashes[0])}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(users.ownerA.id)}, ${sqlStr(users.ownerA.email)}, ${sqlStr(users.ownerA.email.toLowerCase())}, 'Elena Owner A8', 'ru', 'active', ${sqlStr(hashes[1])}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(users.coResA.id)}, ${sqlStr(users.coResA.email)}, ${sqlStr(users.coResA.email.toLowerCase())}, 'Olga CoResident A8', 'ru', 'active', ${sqlStr(hashes[2])}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(users.staff1.id)}, ${sqlStr(users.staff1.email)}, ${sqlStr(users.staff1.email.toLowerCase())}, 'Murat Plumber', 'tr', 'active', ${sqlStr(hashes[3])}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(users.staff2.id)}, ${sqlStr(users.staff2.email)}, ${sqlStr(users.staff2.email.toLowerCase())}, 'Kemal Electrician', 'tr', 'active', ${sqlStr(hashes[4])}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(users.acct.id)}, ${sqlStr(users.acct.email)}, ${sqlStr(users.acct.email.toLowerCase())}, 'Ali Accountant', 'tr', 'active', ${sqlStr(hashes[5])}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)});

    INSERT INTO person_roles (id, person_id, role, is_active, granted_at) VALUES
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.mgr.id)}, 'MANAGER', 1, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.ownerA.id)}, 'PROPERTY_OWNER', 1, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.coResA.id)}, 'TENANT_RESIDENT', 1, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.staff1.id)}, 'MAINTENANCE_STAFF', 1, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.staff2.id)}, 'MAINTENANCE_STAFF', 1, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.acct.id)}, 'ACCOUNTANT', 1, ${sqlStr(nowIso)});

    INSERT INTO person_apartments (id, person_id, apartment_id, relationship_type, is_primary_contact, can_view_finances, is_active, valid_from, created_at, updated_at) VALUES
      (${sqlStr(`pa_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.ownerA.id)}, 'A-8', 'owner', 1, 1, 1, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(`pa_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(users.coResA.id)}, 'A-8', 'tenant', 1, 0, 1, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}, ${sqlStr(nowIso)});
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
  workerProc.stdout?.on('data', (chunk) => workerLogs.push(String(chunk)));
  workerProc.stderr?.on('data', (chunk) => workerLogs.push(String(chunk)));

  try {
    await waitForServerReady();

    const sessMgr = await loginAs(users.mgr.email, users.mgr.pass);
    const sessOwnerA = await loginAs(users.ownerA.email, users.ownerA.pass);
    const sessCoResA = await loginAs(users.coResA.email, users.coResA.pass);
    const sessStaff1 = await loginAs(users.staff1.email, users.staff1.pass);
    const sessStaff2 = await loginAs(users.staff2.email, users.staff2.pass);
    const sessAcct = await loginAs(users.acct.email, users.acct.pass);

    // Create two requests: Request A (private apartment A-8) & Request B (common area)
    const createReqARes = await apiCall<{ request: { id: string; requestCode: string } }>(
      '/api/v1/requests',
      {
        method: 'POST',
        cookie: sessOwnerA.cookie,
        csrfToken: sessOwnerA.csrfToken,
        body: {
          scopeType: 'apartment',
          apartmentId: 'A-8',
          locationArea: 'apartment',
          category: 'plumbing',
          title: 'Kitchen pipe leak under sink',
          description: 'Water dripping steadily under kitchen cabinet pipe.',
          priority: 'URGENT',
        },
      }
    );
    assert(createReqARes.status === 201 && createReqARes.json.data?.request.id, 'Failed to create Request A');
    const requestAId = createReqARes.json.data.request.id;

    const createReqBRes = await apiCall<{ request: { id: string; requestCode: string } }>(
      '/api/v1/requests',
      {
        method: 'POST',
        cookie: sessMgr.cookie,
        csrfToken: sessMgr.csrfToken,
        body: {
          scopeType: 'common_area',
          block: 'A',
          locationArea: 'block_a_common',
          category: 'elevator',
          title: 'Block A elevator calibration check',
          description: 'Scheduled elevator level alignment and safety check.',
          priority: 'NORMAL',
        },
      }
    );
    assert(createReqBRes.status === 201 && createReqBRes.json.data?.request.id, 'Failed to create Request B');
    const requestBId = createReqBRes.json.data.request.id;

    const jpegBytes = makeJpegBytes(40);
    const pngBytes = makePngBytes();
    const webpBytes = makeWebpBytes();
    const pdfBytes = makePdfBytes();

    let att1Id = '';
    let att2Id = '';
    let att3Id = '';
    let att4Id = '';
    let att5Id = '';

    await check('Valid JPEG, PNG (sanitized filename), WebP, and PDF uploads succeed & sync attachment_count', async () => {
      const r1 = await uploadAttachmentCall<{
        attachment: { id: string; originalFilename: string; mimeType: string; attachmentType: string };
        attachmentCount: number;
      }>(
        `/api/v1/requests/${requestAId}/attachments`,
        { name: 'sink-leak.jpg', type: 'image/jpeg', bytes: jpegBytes },
        { cookie: sessOwnerA.cookie, csrfToken: sessOwnerA.csrfToken }
      );
      assert(r1.status === 201 && r1.json.ok && r1.json.data, `JPEG upload failed: ${JSON.stringify(r1.json)}`);
      assert(r1.json.data.attachmentCount === 1, 'Expected attachmentCount=1');
      assert(!('objectKey' in r1.json.data.attachment), 'Must never expose R2 objectKey');
      assert(!('object_key' in r1.json.data.attachment), 'Must never expose R2 object_key');
      att1Id = r1.json.data.attachment.id;

      const r2 = await uploadAttachmentCall<{
        attachment: { id: string; originalFilename: string };
        attachmentCount: number;
      }>(
        `/api/v1/requests/${requestAId}/attachments`,
        { name: '../../evil<script>alert(1)</script> "leak".png', type: 'image/png', bytes: pngBytes },
        { cookie: sessOwnerA.cookie, csrfToken: sessOwnerA.csrfToken }
      );
      assert(r2.status === 201 && r2.json.ok && r2.json.data, `PNG upload failed: ${JSON.stringify(r2.json)}`);
      assert(!r2.json.data.attachment.originalFilename.includes('..'), 'Filename traversal not sanitized');
      assert(!r2.json.data.attachment.originalFilename.includes('/'), 'Slash not sanitized');
      assert(!r2.json.data.attachment.originalFilename.includes('<'), 'HTML chars not sanitized');
      att2Id = r2.json.data.attachment.id;

      const r3 = await uploadAttachmentCall<{
        attachment: { id: string };
        attachmentCount: number;
      }>(
        `/api/v1/requests/${requestAId}/attachments`,
        { name: 'photo.webp', type: 'image/webp', bytes: webpBytes },
        { cookie: sessOwnerA.cookie, csrfToken: sessOwnerA.csrfToken }
      );
      assert(r3.status === 201 && r3.json.data?.attachmentCount === 3, 'WebP upload failed');
      att3Id = r3.json.data.attachment.id;

      const r4 = await uploadAttachmentCall<{
        attachment: { id: string; attachmentType: string };
        attachmentCount: number;
      }>(
        `/api/v1/requests/${requestAId}/attachments`,
        { name: 'invoice.pdf', type: 'application/pdf', bytes: pdfBytes },
        { cookie: sessOwnerA.cookie, csrfToken: sessOwnerA.csrfToken }
      );
      assert(
        r4.status === 201 && r4.json.data?.attachmentCount === 4 && r4.json.data.attachment.attachmentType === 'document',
        'PDF upload failed'
      );
      att4Id = r4.json.data.attachment.id;

      const d1Counts = queryD1Json<{ attachment_count: number }>(
        `SELECT attachment_count FROM requests WHERE id = ${sqlStr(requestAId)}`
      );
      assert(d1Counts[0]?.attachment_count === 4, `Expected D1 attachment_count=4, got ${d1Counts[0]?.attachment_count}`);
    });

    await check('Streamed /file responses enforce exact bytes, nosniff, private no-store, CSP sandbox & safe Content-Disposition', async () => {
      const imgRes = await fetch(`${BASE_URL}/api/v1/requests/${requestAId}/attachments/${att1Id}/file`, {
        headers: { Cookie: sessOwnerA.cookie },
      });
      assert(imgRes.status === 200, `Expected 200 for image stream, got ${imgRes.status}`);
      assert(imgRes.headers.get('content-type') === 'image/jpeg', 'Wrong content-type for JPEG');
      assert(imgRes.headers.get('x-content-type-options') === 'nosniff', 'Missing nosniff header');
      assert(imgRes.headers.get('cache-control') === 'private, no-store', 'Missing private no-store header');
      assert(imgRes.headers.get('content-security-policy')?.includes("default-src 'none'"), 'Missing strict CSP header');
      assert(imgRes.headers.get('content-disposition')?.startsWith('inline;'), 'Images should default to inline disposition');
      const streamedJpeg = new Uint8Array(await imgRes.arrayBuffer());
      assert(
        streamedJpeg.length === jpegBytes.length && streamedJpeg.every((b, idx) => b === jpegBytes[idx]),
        'JPEG binary bytes did not round-trip identically'
      );

      const pdfRes = await fetch(`${BASE_URL}/api/v1/requests/${requestAId}/attachments/${att4Id}/file`, {
        headers: { Cookie: sessOwnerA.cookie },
      });
      assert(pdfRes.status === 200, 'Expected 200 for PDF stream');
      assert(pdfRes.headers.get('content-type') === 'application/pdf', 'Wrong content-type for PDF');
      assert(pdfRes.headers.get('content-disposition')?.startsWith('attachment;'), 'PDF must force attachment disposition');
      const streamedPdf = new Uint8Array(await pdfRes.arrayBuffer());
      assert(
        streamedPdf.length === pdfBytes.length && streamedPdf.every((b, idx) => b === pdfBytes[idx]),
        'PDF binary bytes did not round-trip identically'
      );

      const dlImgRes = await fetch(`${BASE_URL}/api/v1/requests/${requestAId}/attachments/${att1Id}/file?download=1`, {
        headers: { Cookie: sessOwnerA.cookie },
      });
      assert(dlImgRes.headers.get('content-disposition')?.startsWith('attachment;'), '?download=1 must force attachment');
    });

    await check('Validation rejects empty, oversized (>10MB), HTML/SVG/EXE, magic-byte spoofing, and >5 attachments', async () => {
      const emptyRes = await uploadAttachmentCall(
        `/api/v1/requests/${requestAId}/attachments`,
        { name: 'empty.jpg', type: 'image/jpeg', bytes: new Uint8Array(0) },
        { cookie: sessOwnerA.cookie, csrfToken: sessOwnerA.csrfToken }
      );
      assert(emptyRes.status === 400 && emptyRes.json.error?.code === 'EMPTY_FILE', `Expected EMPTY_FILE, got ${emptyRes.status}`);

      const hugeBytes = new Uint8Array(10 * 1024 * 1024 + 64);
      hugeBytes.set(jpegBytes.slice(0, 4), 0);
      const hugeRes = await uploadAttachmentCall(
        `/api/v1/requests/${requestAId}/attachments`,
        { name: 'huge.jpg', type: 'image/jpeg', bytes: hugeBytes },
        { cookie: sessOwnerA.cookie, csrfToken: sessOwnerA.csrfToken }
      );
      assert(hugeRes.status === 413 && hugeRes.json.error?.code === 'FILE_TOO_LARGE', `Expected FILE_TOO_LARGE, got ${hugeRes.status}`);

      for (const bad of [
        { name: 'xss.html', type: 'text/html', bytes: new TextEncoder().encode('<script>alert(1)</script>') },
        { name: 'vector.svg', type: 'image/svg+xml', bytes: new TextEncoder().encode('<svg onload="alert(1)"/>') },
        { name: 'payload.exe', type: 'application/octet-stream', bytes: new Uint8Array([0x4d, 0x5a, 0x90, 0x00]) },
      ]) {
        const res = await uploadAttachmentCall(`/api/v1/requests/${requestAId}/attachments`, bad, {
          cookie: sessOwnerA.cookie,
          csrfToken: sessOwnerA.csrfToken,
        });
        assert(
          res.status === 415 && res.json.error?.code === 'UNSUPPORTED_FILE_TYPE',
          `Expected 415 UNSUPPORTED_FILE_TYPE for ${bad.name}, got ${res.status} ${res.json.error?.code}`
        );
      }

      // Spoofed magic bytes
      const spoof1 = await uploadAttachmentCall(
        `/api/v1/requests/${requestAId}/attachments`,
        { name: 'fake.png', type: 'image/png', bytes: pdfBytes },
        { cookie: sessOwnerA.cookie, csrfToken: sessOwnerA.csrfToken }
      );
      assert(spoof1.status === 400 && spoof1.json.error?.code === 'FILE_TYPE_MISMATCH', 'Expected FILE_TYPE_MISMATCH for PDF-in-PNG');

      const spoof2 = await uploadAttachmentCall(
        `/api/v1/requests/${requestAId}/attachments`,
        { name: 'fake.jpg', type: 'image/jpeg', bytes: new TextEncoder().encode('<html>hello</html>') },
        { cookie: sessOwnerA.cookie, csrfToken: sessOwnerA.csrfToken }
      );
      assert(spoof2.status === 400 && spoof2.json.error?.code === 'FILE_TYPE_MISMATCH', 'Expected FILE_TYPE_MISMATCH for HTML-in-JPG');

      // 5th attachment succeeds, 6th rejected
      const r5 = await uploadAttachmentCall<{ attachment: { id: string }; attachmentCount: number }>(
        `/api/v1/requests/${requestAId}/attachments`,
        { name: 'fifth.jpg', type: 'image/jpeg', bytes: jpegBytes },
        { cookie: sessOwnerA.cookie, csrfToken: sessOwnerA.csrfToken }
      );
      assert(r5.status === 201 && r5.json.data?.attachmentCount === 5, 'Expected 5th upload to succeed');
      att5Id = r5.json.data.attachment.id;

      const r6 = await uploadAttachmentCall(
        `/api/v1/requests/${requestAId}/attachments`,
        { name: 'sixth.jpg', type: 'image/jpeg', bytes: jpegBytes },
        { cookie: sessOwnerA.cookie, csrfToken: sessOwnerA.csrfToken }
      );
      assert(r6.status === 409 && r6.json.error?.code === 'ATTACHMENT_LIMIT_REACHED', 'Expected 6th upload rejected with 409');
    });

    await check('Auth, CSRF, RBAC, Participant, Staff reassignment, Accountant denial & IDOR enforcement', async () => {
      // Unauthenticated
      const unauth = await fetch(`${BASE_URL}/api/v1/requests/${requestAId}/attachments/${att1Id}/file`);
      assert(unauth.status === 401, 'Unauthenticated file access must return 401');

      // Missing CSRF on upload / delete
      const noCsrfUpload = await uploadAttachmentCall(
        `/api/v1/requests/${requestAId}/attachments`,
        { name: 'no-csrf.png', type: 'image/png', bytes: pngBytes },
        { cookie: sessMgr.cookie }
      );
      assert(noCsrfUpload.status === 403, 'Upload without CSRF must fail with 403');

      const noCsrfDel = await apiCall(`/api/v1/requests/${requestAId}/attachments/${att5Id}`, {
        method: 'DELETE',
        cookie: sessMgr.cookie,
      });
      assert(noCsrfDel.status === 403, 'Delete without CSRF must fail with 403');

      // Co-resident without explicit participant access
      const coResListDenied = await apiCall(`/api/v1/requests/${requestAId}/attachments`, {
        cookie: sessCoResA.cookie,
      });
      assert(coResListDenied.status === 403, 'Non-participant co-resident must get 403 on list');

      const coResFileDenied = await fetch(`${BASE_URL}/api/v1/requests/${requestAId}/attachments/${att1Id}/file`, {
        headers: { Cookie: sessCoResA.cookie },
      });
      assert(coResFileDenied.status === 403, 'Non-participant co-resident must get 403 on file');

      // Accountant denied
      for (const ep of [
        await apiCall(`/api/v1/requests/${requestAId}/attachments`, { cookie: sessAcct.cookie }),
        await uploadAttachmentCall(
          `/api/v1/requests/${requestAId}/attachments`,
          { name: 'acct.png', type: 'image/png', bytes: pngBytes },
          { cookie: sessAcct.cookie, csrfToken: sessAcct.csrfToken }
        ),
        await apiCall(`/api/v1/requests/${requestAId}/attachments/${att1Id}`, {
          method: 'DELETE',
          cookie: sessAcct.cookie,
          csrfToken: sessAcct.csrfToken,
        }),
      ]) {
        assert(ep.status === 403, `Accountant must be denied on attachment endpoints, got ${ep.status}`);
      }

      // Grant co-resident explicit participant -> read allowed, upload & delete denied
      const addPart = await apiCall(`/api/v1/requests/${requestAId}/participants`, {
        method: 'POST',
        cookie: sessMgr.cookie,
        csrfToken: sessMgr.csrfToken,
        body: { personId: users.coResA.id },
      });
      assert(addPart.status === 201, 'Manager adding participant failed');

      const coResListOk = await apiCall<{ attachments: Array<{ id: string; canDelete: boolean }> }>(
        `/api/v1/requests/${requestAId}/attachments`,
        { cookie: sessCoResA.cookie }
      );
      assert(coResListOk.status === 200 && coResListOk.json.data?.attachments.length === 5, 'Participant should list 5 attachments');
      assert(coResListOk.json.data.attachments.every((a) => !a.canDelete), 'Participant canDelete must be false');

      const coResFileOk = await fetch(`${BASE_URL}/api/v1/requests/${requestAId}/attachments/${att1Id}/file`, {
        headers: { Cookie: sessCoResA.cookie },
      });
      assert(coResFileOk.status === 200, 'Participant should download file');

      const coResUploadDenied = await uploadAttachmentCall(
        `/api/v1/requests/${requestAId}/attachments`,
        { name: 'part.png', type: 'image/png', bytes: pngBytes },
        { cookie: sessCoResA.cookie, csrfToken: sessCoResA.csrfToken }
      );
      assert(coResUploadDenied.status === 403, 'Participant cannot upload');

      const coResDelDenied = await apiCall(`/api/v1/requests/${requestAId}/attachments/${att5Id}`, {
        method: 'DELETE',
        cookie: sessCoResA.cookie,
        csrfToken: sessCoResA.csrfToken,
      });
      assert(coResDelDenied.status === 403, 'Participant cannot delete');

      // Staff assignment & reassignment
      const unassignedDeny = await apiCall(`/api/v1/requests/${requestAId}/attachments`, {
        cookie: sessStaff1.cookie,
      });
      assert(unassignedDeny.status === 403, 'Unassigned staff1 must get 403');

      const assign1 = await apiCall(`/api/v1/requests/${requestAId}/assign`, {
        method: 'POST',
        cookie: sessMgr.cookie,
        csrfToken: sessMgr.csrfToken,
        body: { assignedPersonId: users.staff1.id },
      });
      assert(assign1.status === 200, 'Failed assigning staff1');

      const staff1ListOk = await apiCall(`/api/v1/requests/${requestAId}/attachments`, {
        cookie: sessStaff1.cookie,
      });
      assert(staff1ListOk.status === 200, 'Assigned staff1 should read attachments');

      const staff1DelOk = await apiCall<{ deleted: boolean; attachmentCount: number }>(
        `/api/v1/requests/${requestAId}/attachments/${att5Id}`,
        {
          method: 'DELETE',
          cookie: sessStaff1.cookie,
          csrfToken: sessStaff1.csrfToken,
        }
      );
      assert(staff1DelOk.status === 200 && staff1DelOk.json.data?.attachmentCount === 4, 'Assigned staff1 should delete attachment');

      const staff1UploadOk = await uploadAttachmentCall<{ attachment: { id: string }; attachmentCount: number }>(
        `/api/v1/requests/${requestAId}/attachments`,
        { name: 'repair-done.jpg', type: 'image/jpeg', bytes: jpegBytes },
        { cookie: sessStaff1.cookie, csrfToken: sessStaff1.csrfToken }
      );
      assert(staff1UploadOk.status === 201 && staff1UploadOk.json.data?.attachmentCount === 5, 'Assigned staff1 should upload');
      const attStaffId = staff1UploadOk.json.data.attachment.id;

      // Reassign to staff2 -> staff1 immediately loses access
      const assign2 = await apiCall(`/api/v1/requests/${requestAId}/assign`, {
        method: 'POST',
        cookie: sessMgr.cookie,
        csrfToken: sessMgr.csrfToken,
        body: { assignedPersonId: users.staff2.id },
      });
      assert(assign2.status === 200, 'Failed reassigning to staff2');

      const oldStaffDenied = await fetch(`${BASE_URL}/api/v1/requests/${requestAId}/attachments/${attStaffId}/file`, {
        headers: { Cookie: sessStaff1.cookie },
      });
      assert(oldStaffDenied.status === 403, 'Reassigned-away staff1 must lose file access immediately');

      const newStaffAllowed = await fetch(`${BASE_URL}/api/v1/requests/${requestAId}/attachments/${attStaffId}/file`, {
        headers: { Cookie: sessStaff2.cookie },
      });
      assert(newStaffAllowed.status === 200, 'Newly assigned staff2 must gain file access');

      // Cross-request IDOR check
      const idorCheck = await fetch(`${BASE_URL}/api/v1/requests/${requestBId}/attachments/${att1Id}/file`, {
        headers: { Cookie: sessMgr.cookie },
      });
      assert(idorCheck.status === 404, `Cross-request attachment ID must return 404, got ${idorCheck.status}`);
    });

    await check('Operational feed never leaks attachment metadata or filenames', async () => {
      const upB = await uploadAttachmentCall<{ attachment: { id: string } }>(
        `/api/v1/requests/${requestBId}/attachments`,
        { name: 'secret-motor-serial-991.pdf', type: 'application/pdf', bytes: pdfBytes },
        { cookie: sessMgr.cookie, csrfToken: sessMgr.csrfToken }
      );
      assert(upB.status === 201, 'Upload on common-area request B failed');

      const pubRes = await apiCall(`/api/v1/requests/${requestBId}`, {
        method: 'PATCH',
        cookie: sessMgr.cookie,
        csrfToken: sessMgr.csrfToken,
        body: {
          visibilityScope: 'COMPLEX_OPERATIONAL_FEED',
          publicSummary: 'Block A elevator scheduled calibration inspection',
        },
      });
      assert(pubRes.status === 200, 'Publishing operational summary failed');

      const feedRes = await apiCall<{ items: Array<Record<string, unknown>> }>('/api/v1/service-desk/feed', {
        cookie: sessOwnerA.cookie,
      });
      assert(feedRes.status === 200, 'Fetching operational feed failed');
      const rawFeed = JSON.stringify(feedRes.json);
      assert(!rawFeed.includes('secret-motor-serial'), 'Operational feed leaked attachment filename');
      assert(!rawFeed.includes('attachmentCount'), 'Operational feed leaked attachmentCount');
      assert(!rawFeed.includes(upB.json.data!.attachment.id), 'Operational feed leaked attachmentId');
    });

    await check('Deletion removes R2 availability, decrements D1 count, and records safe audit/events', async () => {
      const delRes = await apiCall<{ deleted: boolean; attachmentCount: number }>(
        `/api/v1/requests/${requestAId}/attachments/${att2Id}`,
        {
          method: 'DELETE',
          cookie: sessOwnerA.cookie,
          csrfToken: sessOwnerA.csrfToken,
        }
      );
      assert(delRes.status === 200 && delRes.json.data?.deleted && delRes.json.data.attachmentCount === 4, 'Delete failed');

      const afterFile = await fetch(`${BASE_URL}/api/v1/requests/${requestAId}/attachments/${att2Id}/file`, {
        headers: { Cookie: sessOwnerA.cookie },
      });
      assert(afterFile.status === 404, 'Deleted attachment must return 404 on /file');

      const events = queryD1Json<{ event_type: string; metadata_json: string }>(
        `SELECT event_type, metadata_json FROM request_events WHERE request_id = ${sqlStr(requestAId)}`
      );
      const types = new Set(events.map((e) => e.event_type));
      assert(types.has('ATTACHMENT_UPLOADED'), 'Missing ATTACHMENT_UPLOADED event');
      assert(types.has('ATTACHMENT_DELETED'), 'Missing ATTACHMENT_DELETED event');
      assert(types.has('ATTACHMENT_UPLOAD_FAILED'), 'Missing ATTACHMENT_UPLOAD_FAILED event');
    });

    await check('Finalized requests block new uploads cleanly with 409 REQUEST_FINALIZED', async () => {
      // Owner cancels Request A while NEW/ACCEPTED? Request A is still NEW, so author can cancel it!
      const cancelRes = await apiCall(`/api/v1/requests/${requestAId}`, {
        method: 'PATCH',
        cookie: sessOwnerA.cookie,
        csrfToken: sessOwnerA.csrfToken,
        body: { status: 'CANCELLED' },
      });
      assert(cancelRes.status === 200, 'Author cancel failed');

      const finalizedUpload = await uploadAttachmentCall(
        `/api/v1/requests/${requestAId}/attachments`,
        { name: 'late.jpg', type: 'image/jpeg', bytes: jpegBytes },
        { cookie: sessOwnerA.cookie, csrfToken: sessOwnerA.csrfToken }
      );
      assert(
        finalizedUpload.status === 409 && finalizedUpload.json.error?.code === 'REQUEST_FINALIZED',
        `Expected 409 REQUEST_FINALIZED, got ${finalizedUpload.status}`
      );
    });

    console.log(`\nStage 4 suite finished: ${passed}/${passed} assertions passed.`);
  } catch (err) {
    console.error('Stage 4 suite error:', err);
    if (workerLogs.length > 0) {
      console.error('--- Wrangler logs ---\n' + workerLogs.slice(-30).join(''));
    }
    throw err;
  } finally {
    await killProcessTree(workerProc);
    if (PERSIST_DIR) {
      fs.rmSync(PERSIST_DIR, { recursive: true, force: true });
    }
  }
}

runStage4Tests().catch((err) => {
  console.error(err);
  process.exit(1);
});
