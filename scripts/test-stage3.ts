import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { argon2id } from 'argon2-wasm-edge';

const WRANGLER_BIN = path.resolve('node_modules/wrangler/bin/wrangler.js');
let BASE_URL = 'http://127.0.0.1:8791';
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
  const tmpFile = path.join(os.tmpdir(), `abr1-s3-${Date.now()}-${randomBytes(4).toString('hex')}.sql`);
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
  PERSIST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'abr1-stage3-persist-'));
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

async function runStage3Tests() {
  console.log('--- Stage 3 Service Desk & Requests Integration Suite ---');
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
  workerProc.stdout?.on('data', (d) => workerLogs.push(String(d)));
  workerProc.stderr?.on('data', (d) => workerLogs.push(String(d)));

  try {
    await waitForServerReady(BASE_URL);

    const mgrAuth = await loginAs(users.mgr.email, users.mgr.pass);
    const ownerAuth = await loginAs(users.ownerA.email, users.ownerA.pass);
    const coResAuth = await loginAs(users.coResA.email, users.coResA.pass);
    const staff1Auth = await loginAs(users.staff1.email, users.staff1.pass);
    const staff2Auth = await loginAs(users.staff2.email, users.staff2.pass);
    const acctAuth = await loginAs(users.acct.email, users.acct.pass);

    // 1. Create request (apartment scope) + check monotonic code ABR1-0001 + ignore spoofed visibilityScope
    const createAptRes = await apiCall<{ request: { id: string; requestCode: string; visibilityScope: string; isSensitive: boolean; status: string } }>(
      '/api/v1/requests',
      {
        method: 'POST',
        cookie: ownerAuth.cookie,
        csrfToken: ownerAuth.csrfToken,
        body: {
          scopeType: 'apartment',
          apartmentId: 'A-8',
          category: 'plumbing',
          title: 'Kitchen sink leak under drain valve',
          description: 'Water is dripping slowly from the main sink trap in kitchen cabinet.',
          priority: 'NORMAL',
          visibilityScope: 'COMPLEX_OPERATIONAL_FEED',
          publicSummary: 'Leaked spoofed public summary',
        },
      }
    );
    assert(createAptRes.status === 201 && createAptRes.json.ok, 'Expected 201 on apartment request create');
    const req1 = createAptRes.json.data!.request;
    assert(req1.requestCode === 'ABR1-0001', `Expected ABR1-0001, got ${req1.requestCode}`);
    assert(req1.visibilityScope === 'PRIVATE', 'New request must default to PRIVATE regardless of client input');
    assert(req1.isSensitive === false, 'Plumbing trap leak should not be flagged sensitive');
    assert(req1.status === 'NEW', 'Initial status must be NEW');

    // Create common area request -> ABR1-0002
    const createCommonRes = await apiCall<{ request: { id: string; requestCode: string; block: string } }>(
      '/api/v1/requests',
      {
        method: 'POST',
        cookie: ownerAuth.cookie,
        csrfToken: ownerAuth.csrfToken,
        body: {
          scopeType: 'common_area',
          block: 'B',
          locationArea: 'elevator',
          category: 'elevator',
          title: 'Elevator cabin light flickering on floor 2',
          description: 'LED ceiling panel in Block B elevator blinks intermittently when moving.',
          priority: 'URGENT',
        },
      }
    );
    assert(createCommonRes.status === 201 && createCommonRes.json.data?.request.requestCode === 'ABR1-0002', 'Expected ABR1-0002 common area request');
    const reqCommon = createCommonRes.json.data!.request;

    // 2. Validation failures
    const badTitleRes = await apiCall('/api/v1/requests', {
      method: 'POST',
      cookie: ownerAuth.cookie,
      csrfToken: ownerAuth.csrfToken,
      body: {
        scopeType: 'common_area',
        locationArea: 'pool',
        category: 'pool',
        title: 'Hi',
        description: 'Valid description over ten chars',
      },
    });
    assert(badTitleRes.status === 400, `Expected 400 for short title, got ${badTitleRes.status}`);

    const badPriorityRes = await apiCall('/api/v1/requests', {
      method: 'POST',
      cookie: ownerAuth.cookie,
      csrfToken: ownerAuth.csrfToken,
      body: {
        scopeType: 'common_area',
        locationArea: 'pool',
        category: 'pool',
        title: 'Pool skimmer basket broken',
        description: 'Plastic basket inside north skimmer needs replacement.',
        priority: 'LOW',
      },
    });
    assert(badPriorityRes.status === 403 && badPriorityRes.json.error?.code === 'PRIORITY_FORBIDDEN', 'Resident cannot set management priority LOW on create');

    // 3. Apartment authorization (403 for unlinked B-3)
    const badAptRes = await apiCall('/api/v1/requests', {
      method: 'POST',
      cookie: ownerAuth.cookie,
      csrfToken: ownerAuth.csrfToken,
      body: {
        scopeType: 'apartment',
        apartmentId: 'B-3',
        category: 'plumbing',
        title: 'Unauthorized apartment test',
        description: 'Attempting to create request for unlinked apartment B-3.',
      },
    });
    assert(badAptRes.status === 403 && badAptRes.json.error?.code === 'APARTMENT_ACCESS_DENIED', 'Expected 403 APARTMENT_ACCESS_DENIED for unlinked apartment');

    // 4. Private request access isolation (same-apartment co-resident A-8 must NOT see ownerA's request!)
    const coResList = await apiCall<{ requests: Array<{ id: string }> }>('/api/v1/requests', {
      cookie: coResAuth.cookie,
    });
    assert(coResList.status === 200 && coResList.json.data?.requests.length === 0, 'Co-resident of A-8 must not see ownerA private request in list');

    const coResGet = await apiCall(`/api/v1/requests/${req1.id}`, { cookie: coResAuth.cookie });
    assert(coResGet.status === 403, `Co-resident must get 403 on private request even in same apartment, got ${coResGet.status}`);

    // 5. Explicit participant access grant & revoke
    const addPartRes = await apiCall(`/api/v1/requests/${req1.id}/participants`, {
      method: 'POST',
      cookie: mgrAuth.cookie,
      csrfToken: mgrAuth.csrfToken,
      body: { personId: users.coResA.id },
    });
    assert(addPartRes.status === 201, 'Manager should add participant');

    const coResAfterGrant = await apiCall<{ request: { id: string } }>(`/api/v1/requests/${req1.id}`, {
      cookie: coResAuth.cookie,
    });
    assert(coResAfterGrant.status === 200, 'Participant should gain read access');

    const coResComment = await apiCall(`/api/v1/requests/${req1.id}/updates`, {
      method: 'POST',
      cookie: coResAuth.cookie,
      csrfToken: coResAuth.csrfToken,
      body: { message: 'I am home after 15:00 for the plumber visit.', updateType: 'resident_followup' },
    });
    assert(coResComment.status === 201, 'Participant should post update');

    const remPartRes = await apiCall(`/api/v1/requests/${req1.id}/participants/${users.coResA.id}`, {
      method: 'DELETE',
      cookie: mgrAuth.cookie,
      csrfToken: mgrAuth.csrfToken,
    });
    assert(remPartRes.status === 200, 'Manager should remove participant');

    const coResAfterRevoke = await apiCall(`/api/v1/requests/${req1.id}`, { cookie: coResAuth.cookie });
    assert(coResAfterRevoke.status === 403, 'Removed participant must immediately lose access');

    // 6. Unauthorized participant management
    const authorAddPart = await apiCall(`/api/v1/requests/${req1.id}/participants`, {
      method: 'POST',
      cookie: ownerAuth.cookie,
      csrfToken: ownerAuth.csrfToken,
      body: { personId: users.coResA.id },
    });
    assert(authorAddPart.status === 403, 'Author cannot add participants');

    // 7 & 8. Manager workflow + Staff assignment & reassignment isolation
    const mgrAccept = await apiCall(`/api/v1/requests/${req1.id}`, {
      method: 'PATCH',
      cookie: mgrAuth.cookie,
      csrfToken: mgrAuth.csrfToken,
      body: { status: 'ACCEPTED', priority: 'HIGH' },
    });
    assert(mgrAccept.status === 200, 'Manager should move NEW -> ACCEPTED and set HIGH priority');

    // Before assignment: staff1 cannot see req1
    const staffBeforeAssign = await apiCall<{ requests: Array<{ id: string }> }>('/api/v1/requests', {
      cookie: staff1Auth.cookie,
    });
    assert(staffBeforeAssign.status === 200 && staffBeforeAssign.json.data?.requests.length === 0, 'Unassigned staff sees 0 requests');

    const staffDetailDenied = await apiCall(`/api/v1/requests/${req1.id}`, { cookie: staff1Auth.cookie });
    assert(staffDetailDenied.status === 403, 'Staff denied on unassigned request');

    // Assign staff1
    const assignRes = await apiCall(`/api/v1/requests/${req1.id}/assign`, {
      method: 'POST',
      cookie: mgrAuth.cookie,
      csrfToken: mgrAuth.csrfToken,
      body: { assignedPersonId: users.staff1.id },
    });
    assert(assignRes.status === 200, 'Manager assigns staff1');

    // Staff1 now sees req1, works ACCEPTED -> IN_PROGRESS -> WAITING -> RESOLVED
    const staffList = await apiCall<{ requests: Array<{ id: string }> }>('/api/v1/requests', {
      cookie: staff1Auth.cookie,
    });
    assert(staffList.status === 200 && staffList.json.data?.requests.length === 1, 'Assigned staff sees 1 request');

    assert((await apiCall(`/api/v1/requests/${req1.id}`, {
      method: 'PATCH', cookie: staff1Auth.cookie, csrfToken: staff1Auth.csrfToken, body: { status: 'IN_PROGRESS' },
    })).status === 200, 'Staff ACCEPTED -> IN_PROGRESS');

    assert((await apiCall(`/api/v1/requests/${req1.id}`, {
      method: 'PATCH', cookie: staff1Auth.cookie, csrfToken: staff1Auth.csrfToken, body: { status: 'WAITING' },
    })).status === 200, 'Staff IN_PROGRESS -> WAITING');

    assert((await apiCall(`/api/v1/requests/${req1.id}/updates`, {
      method: 'POST', cookie: staff1Auth.cookie, csrfToken: staff1Auth.csrfToken, body: { message: 'Replaced drain trap seal.', updateType: 'work_progress' },
    })).status === 201, 'Staff posts work_progress');

    // Staff forbidden from priority, assign, participants, internal notes
    assert((await apiCall(`/api/v1/requests/${req1.id}`, {
      method: 'PATCH', cookie: staff1Auth.cookie, csrfToken: staff1Auth.csrfToken, body: { priority: 'LOW' },
    })).status === 403, 'Staff forbidden from changing priority');

    assert((await apiCall(`/api/v1/requests/${req1.id}/assign`, {
      method: 'POST', cookie: staff1Auth.cookie, csrfToken: staff1Auth.csrfToken, body: { assignedPersonId: users.staff2.id },
    })).status === 403, 'Staff forbidden from reassigning');

    // Reassign req1 away from staff1 to staff2 -> staff1 immediately loses access
    assert((await apiCall(`/api/v1/requests/${req1.id}/assign`, {
      method: 'POST', cookie: mgrAuth.cookie, csrfToken: mgrAuth.csrfToken, body: { assignedPersonId: users.staff2.id },
    })).status === 200, 'Manager reassigns to staff2');

    assert((await apiCall(`/api/v1/requests/${req1.id}`, { cookie: staff1Auth.cookie })).status === 403, 'Old staff loses access immediately after reassignment');

    assert((await apiCall(`/api/v1/requests/${req1.id}`, {
      method: 'PATCH',
      cookie: staff2Auth.cookie,
      csrfToken: staff2Auth.csrfToken,
      body: { status: 'RESOLVED', resolutionSummary: 'Tested under full water flow; zero leaks.' },
    })).status === 200, 'Staff2 moves WAITING -> RESOLVED');

    // 9. Accountant default-deny across ALL Service Desk endpoints
    const acctChecks = await Promise.all([
      apiCall('/api/v1/requests', { cookie: acctAuth.cookie }),
      apiCall('/api/v1/requests', {
        method: 'POST', cookie: acctAuth.cookie, csrfToken: acctAuth.csrfToken,
        body: { scopeType: 'common_area', locationArea: 'pool', category: 'pool', title: 'Test acct', description: 'Should be forbidden for accountant.' },
      }),
      apiCall(`/api/v1/requests/${req1.id}`, { cookie: acctAuth.cookie }),
      apiCall(`/api/v1/requests/${req1.id}`, { method: 'PATCH', cookie: acctAuth.cookie, csrfToken: acctAuth.csrfToken, body: { status: 'CLOSED' } }),
      apiCall(`/api/v1/requests/${req1.id}/updates`, { cookie: acctAuth.cookie }),
      apiCall(`/api/v1/requests/${req1.id}/updates`, { method: 'POST', cookie: acctAuth.cookie, csrfToken: acctAuth.csrfToken, body: { message: 'Hi' } }),
      apiCall(`/api/v1/requests/${req1.id}/assign`, { method: 'POST', cookie: acctAuth.cookie, csrfToken: acctAuth.csrfToken, body: { assignedPersonId: null } }),
      apiCall(`/api/v1/requests/${req1.id}/participants`, { method: 'POST', cookie: acctAuth.cookie, csrfToken: acctAuth.csrfToken, body: { personId: users.coResA.id } }),
      apiCall(`/api/v1/requests/${req1.id}/internal-notes`, { cookie: acctAuth.cookie }),
      apiCall('/api/v1/service-desk/feed', { cookie: acctAuth.cookie }),
      apiCall('/api/v1/service-desk/staff', { cookie: acctAuth.cookie }),
    ]);
    for (const check of acctChecks.slice(0, 6).concat(acctChecks[9])) {
      assert(
        check.status === 403 && check.json.error?.code === 'SERVICE_DESK_FORBIDDEN',
        `Accountant must get 403 SERVICE_DESK_FORBIDDEN, got ${check.status} (${check.json.error?.code})`
      );
    }
    for (const check of [acctChecks[6], acctChecks[7], acctChecks[8], acctChecks[10]]) {
      assert(
        check.status === 403 && check.json.error?.code === 'FORBIDDEN',
        `Accountant must get 403 FORBIDDEN on manager endpoint, got ${check.status} (${check.json.error?.code})`
      );
    }

    // 10. Status transitions + author lifecycle (RESOLVED -> IN_PROGRESS -> RESOLVED -> CLOSED, and NEW -> CANCELLED)
    assert((await apiCall(`/api/v1/requests/${reqCommon.id}`, {
      method: 'PATCH', cookie: mgrAuth.cookie, csrfToken: mgrAuth.csrfToken, body: { status: 'CLOSED' },
    })).status === 409, 'Cannot jump NEW -> CLOSED (409)');

    assert((await apiCall(`/api/v1/requests/${reqCommon.id}`, {
      method: 'PATCH', cookie: ownerAuth.cookie, csrfToken: ownerAuth.csrfToken, body: { status: 'ACCEPTED' },
    })).status === 403, 'Resident cannot transition NEW -> ACCEPTED');

    assert((await apiCall(`/api/v1/requests/${req1.id}`, {
      method: 'PATCH', cookie: ownerAuth.cookie, csrfToken: ownerAuth.csrfToken, body: { status: 'IN_PROGRESS' },
    })).status === 200, 'Author can reopen RESOLVED -> IN_PROGRESS');

    assert((await apiCall(`/api/v1/requests/${req1.id}`, {
      method: 'PATCH', cookie: mgrAuth.cookie, csrfToken: mgrAuth.csrfToken, body: { status: 'RESOLVED' },
    })).status === 200, 'Manager resolves again');

    assert((await apiCall(`/api/v1/requests/${req1.id}`, {
      method: 'PATCH', cookie: ownerAuth.cookie, csrfToken: ownerAuth.csrfToken, body: { status: 'CLOSED' },
    })).status === 200, 'Author closes RESOLVED request');

    assert((await apiCall(`/api/v1/requests/${req1.id}`, {
      method: 'PATCH', cookie: mgrAuth.cookie, csrfToken: mgrAuth.csrfToken, body: { status: 'IN_PROGRESS' },
    })).status === 409, 'Closed request transition must return 409');

    // Create & cancel a request as author
    const cancelCreate = await apiCall<{ request: { id: string } }>('/api/v1/requests', {
      method: 'POST', cookie: ownerAuth.cookie, csrfToken: ownerAuth.csrfToken,
      body: { scopeType: 'common_area', locationArea: 'garden_territory', category: 'garden_territory', title: 'Sprinkler head tilted on path', description: 'Lawn sprinkler near bench needs alignment.' },
    });
    assert(cancelCreate.status === 201, 'Create request for cancellation test');
    const reqCancelId = cancelCreate.json.data!.request.id;
    assert((await apiCall(`/api/v1/requests/${reqCancelId}`, {
      method: 'PATCH', cookie: ownerAuth.cookie, csrfToken: ownerAuth.csrfToken, body: { status: 'CANCELLED' },
    })).status === 200, 'Author cancels NEW request');

    // 11. Priority authorization
    assert((await apiCall(`/api/v1/requests/${reqCommon.id}`, {
      method: 'PATCH', cookie: ownerAuth.cookie, csrfToken: ownerAuth.csrfToken, body: { priority: 'LOW' },
    })).status === 403, 'Resident cannot change priority via PATCH');

    // 12. Public feed privacy & sensitive classification
    const sensCreate = await apiCall<{ request: { id: string; isSensitive: boolean } }>('/api/v1/requests', {
      method: 'POST', cookie: ownerAuth.cookie, csrfToken: ownerAuth.csrfToken,
      body: {
        scopeType: 'apartment',
        apartmentId: 'A-8',
        category: 'other',
        title: 'Smart door lock key PIN issue',
        description: 'Entry lock passcode and intercom key fob stopped working cleanly.',
      },
    });
    assert(sensCreate.status === 201 && sensCreate.json.data?.request.isSensitive === true, 'Lock/key/pin request must be flagged isSensitive=true');
    const reqSensId = sensCreate.json.data!.request.id;

    const sensPublish = await apiCall(`/api/v1/requests/${reqSensId}`, {
      method: 'PATCH', cookie: mgrAuth.cookie, csrfToken: mgrAuth.csrfToken,
      body: { visibilityScope: 'COMPLEX_OPERATIONAL_FEED', publicSummary: 'Door maintenance work.' },
    });
    assert(sensPublish.status === 409 && sensPublish.json.error?.code === 'SENSITIVE_REQUEST_PUBLICATION_FORBIDDEN', 'Sensitive request cannot be published to operational feed');

    // Unsafe public summary containing A-8 or email must be rejected with 400 UNSAFE_PUBLIC_SUMMARY
    const unsafePub = await apiCall(`/api/v1/requests/${req1.id}`, {
      method: 'PATCH', cookie: mgrAuth.cookie, csrfToken: mgrAuth.csrfToken,
      body: { visibilityScope: 'COMPLEX_OPERATIONAL_FEED', publicSummary: 'Plumbing leak inside A-8 fixed.' },
    });
    assert(unsafePub.status === 400 && unsafePub.json.error?.code === 'UNSAFE_PUBLIC_SUMMARY', 'Unsafe public summary leaking A-8 must fail');

    // Valid sanitized publication of apartment request req1 + common area request reqCommon
    assert((await apiCall(`/api/v1/requests/${req1.id}`, {
      method: 'PATCH', cookie: mgrAuth.cookie, csrfToken: mgrAuth.csrfToken,
      body: {
        visibilityScope: 'COMPLEX_OPERATIONAL_FEED',
        publicSummary: 'Plumbing riser inspection in Block A infrastructure completed.',
      },
    })).status === 200, 'Valid sanitized summary accepted');

    const feedRes = await apiCall<{ items: Array<Record<string, unknown>> }>('/api/v1/service-desk/feed', {
      cookie: coResAuth.cookie,
    });
    assert(feedRes.status === 200 && feedRes.json.data?.items.length === 1, 'Feed must return published item');
    const feedItem = feedRes.json.data!.items[0];
    assert(feedItem.locationArea === 'block_infrastructure', 'Apartment scope mapped to block_infrastructure in feed');
    assert(!('apartmentId' in feedItem) && !('authorName' in feedItem) && !('title' in feedItem) && !('description' in feedItem) && !('internalNotes' in feedItem), 'Feed item must not contain private fields');
    assert(!JSON.stringify(feedItem).includes('A-8') && !JSON.stringify(feedItem).includes('Elena'), 'Feed JSON must not leak apartment number or resident name');

    // 13. Internal notes isolation
    assert((await apiCall(`/api/v1/requests/${req1.id}/internal-notes`, {
      method: 'POST', cookie: mgrAuth.cookie, csrfToken: mgrAuth.csrfToken, body: { note: 'Secret vendor quote: 4500 TRY via Alanya Teknik.' },
    })).status === 201, 'Manager creates internal note');

    const mgrNotesRes = await apiCall<{ notes: Array<{ note: string }> }>(`/api/v1/requests/${req1.id}/internal-notes`, {
      cookie: mgrAuth.cookie,
    });
    assert(mgrNotesRes.status === 200 && mgrNotesRes.json.data?.notes.length === 1, 'Manager reads internal note');

    assert((await apiCall(`/api/v1/requests/${req1.id}/internal-notes`, { cookie: ownerAuth.cookie })).status === 403, 'Author denied internal notes');
    assert((await apiCall(`/api/v1/requests/${req1.id}/internal-notes`, { cookie: staff2Auth.cookie })).status === 403, 'Staff denied internal notes');
    assert((await apiCall(`/api/v1/requests/${req1.id}/internal-notes`, {
      method: 'POST', cookie: staff2Auth.cookie, csrfToken: staff2Auth.csrfToken, body: { note: 'Forbidden note' },
    })).status === 403, 'Staff denied creating internal note');

    const mgrDetail = await apiCall<Record<string, unknown>>(`/api/v1/requests/${req1.id}`, { cookie: mgrAuth.cookie });
    assert(!('internalNotes' in (mgrDetail.json.data ?? {})), 'GET /requests/:id never mixes internalNotes into main payload');

    // 14. IDOR protection on nonexistent ID
    assert((await apiCall('/api/v1/requests/req_nonexistent_12345', { cookie: mgrAuth.cookie })).status === 404, 'Nonexistent ID returns 404');

    // 15. Verify immutable request_events + zero private title/description in metadata_json
    const eventRows = queryD1Json<{ event_type: string; metadata_json: string }>(
      `SELECT event_type, metadata_json FROM request_events WHERE request_id = ${sqlStr(req1.id)} ORDER BY created_at ASC`
    );
    const seenTypes = new Set(eventRows.map((e) => e.event_type));
    for (const expectedType of [
      'CREATED',
      'STATUS_CHANGED',
      'PRIORITY_CHANGED',
      'ASSIGNED',
      'PARTICIPANT_ADDED',
      'PARTICIPANT_REMOVED',
      'VISIBILITY_CHANGED',
      'PUBLIC_SUMMARY_UPDATED',
      'RESOLVED',
      'CLOSED',
    ]) {
      assert(seenTypes.has(expectedType), `Expected immutable event ${expectedType}`);
    }
    for (const ev of eventRows) {
      assert(!ev.metadata_json.includes('Kitchen sink leak'), 'Event metadata must not store private title');
      assert(!ev.metadata_json.includes('Secret vendor quote'), 'Event metadata must not store internal note');
    }

    // Also test unassigning on reqCommon and verify CANCELLED & UNASSIGNED events
    assert((await apiCall(`/api/v1/requests/${reqCommon.id}/assign`, {
      method: 'POST', cookie: mgrAuth.cookie, csrfToken: mgrAuth.csrfToken, body: { assignedPersonId: users.staff1.id },
    })).status === 200, 'Assign reqCommon to staff1');
    assert((await apiCall(`/api/v1/requests/${reqCommon.id}/assign`, {
      method: 'POST', cookie: mgrAuth.cookie, csrfToken: mgrAuth.csrfToken, body: { assignedPersonId: null },
    })).status === 200, 'Unassign reqCommon');
    const commonEvents = queryD1Json<{ event_type: string }>(
      `SELECT event_type FROM request_events WHERE request_id = ${sqlStr(reqCommon.id)}`
    );
    assert(commonEvents.some((e) => e.event_type === 'UNASSIGNED'), 'Expected UNASSIGNED event');

    const cancelEvents = queryD1Json<{ event_type: string }>(
      `SELECT event_type FROM request_events WHERE request_id = ${sqlStr(reqCancelId)}`
    );
    assert(cancelEvents.some((e) => e.event_type === 'CANCELLED'), 'Expected CANCELLED event');

    console.log('Stage 3 Service Desk integration suite PASSED (all 15 verification scenarios verified).');
  } finally {
    await killProcessTree(workerProc);
    fs.rmSync(PERSIST_DIR, { recursive: true, force: true });
    if (workerLogs.some((l) => l.includes('ERROR'))) {
      // Keep quiet unless debugging failure
    }
  }
}

runStage3Tests().catch((err) => {
  console.error(err);
  process.exit(1);
});
