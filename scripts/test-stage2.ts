import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { argon2id } from 'argon2-wasm-edge';
import { buildSetSessionCookie } from '../worker/security/session';

const WRANGLER_BIN = path.resolve('node_modules/wrangler/bin/wrangler.js');
let BASE_URL = 'http://127.0.0.1:8789';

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

let PERSIST_DIR = '';

function runD1Sql(sql: string): void {
  const tmpFile = path.join(os.tmpdir(), `abr1-test-${Date.now()}-${randomBytes(4).toString('hex')}.sql`);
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
  PERSIST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'abr1-stage2-persist-'));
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

async function runWorkerdArgon2Benchmark() {
  console.log('\n--- 1. Cloudflare workerd (wrangler dev --local) Argon2id CPU & Memory Benchmark ---');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'abr1-workerd-bench-'));
  const entryTs = path.join(tmpDir, 'bench-worker.ts');
  const wranglerCfg = path.join(tmpDir, 'wrangler.jsonc');
  const benchPort = await getFreePort();

  fs.writeFileSync(
    entryTs,
    `
import {
  hashPassword,
  verifyPassword,
  parseArgon2Phc,
  needsPasswordRehash,
  PASSWORD_POLICY,
} from ${JSON.stringify(path.resolve('worker/security/password.ts'))};

export default {
  async fetch(request: Request) {
    const url = new URL(request.url);
    if (url.pathname === '/health') return new Response('ok');
    const pwd = url.searchParams.get('p') || 'BenchPass-2026-Strong!';
    if (url.pathname === '/bench') {
      const legacyPhc = '$argon2id$v=19$m=4096,t=1,p=1$c29tZXNhbHQxMjM0NTY$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
      const currentPhc = '$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHQxMjM0NTY$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
      const parsed = parseArgon2Phc(currentPhc);
      const unitPhcOk =
        Boolean(parsed && parsed.memoryKiB === 19456 && parsed.iterations === 2) &&
        needsPasswordRehash(legacyPhc, 'argon2id-v0') === true &&
        needsPasswordRehash(currentPhc, 'argon2id-v1') === false;

      const t0 = performance.now();
      const firstHash = await hashPassword(pwd);
      const coldHashMs = performance.now() - t0;

      const hashTimes: number[] = [];
      let latestHash = firstHash.hash;
      for (let i = 0; i < 10; i++) {
        const s = performance.now();
        const out = await hashPassword(pwd + i);
        hashTimes.push(performance.now() - s);
        if (i === 0) latestHash = out.hash;
      }

      const verifyTimes: number[] = [];
      let verifiedOk = true;
      for (let i = 0; i < 10; i++) {
        const s = performance.now();
        const ok = await verifyPassword(pwd + '0', latestHash);
        verifyTimes.push(performance.now() - s);
        verifiedOk = verifiedOk && ok;
      }

      const stats = (arr: number[]) => {
        const sorted = [...arr].sort((a, b) => a - b);
        const sum = sorted.reduce((a, b) => a + b, 0);
        return {
          minMs: Number(sorted[0].toFixed(2)),
          p50Ms: Number(sorted[Math.floor(sorted.length * 0.5)].toFixed(2)),
          avgMs: Number((sum / sorted.length).toFixed(2)),
          p95Ms: Number(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))].toFixed(2)),
          maxMs: Number(sorted[sorted.length - 1].toFixed(2)),
        };
      };

      return Response.json({
        policy: PASSWORD_POLICY,
        unitPhcOk,
        verifiedOk,
        coldFirstHashMs: Number(coldHashMs.toFixed(2)),
        warmHash10: stats(hashTimes),
        warmVerify10: stats(verifyTimes),
      });
    }
    return new Response('ok');
  },
};
`,
    'utf8'
  );

  fs.writeFileSync(
    wranglerCfg,
    JSON.stringify({
      name: 'abr1-bench-local',
      main: entryTs,
      compatibility_date: '2026-11-01',
      limits: { cpu_ms: 30000 },
    }),
    'utf8'
  );

  const benchProc = spawn(
    process.execPath,
    [WRANGLER_BIN, 'dev', '--config', wranglerCfg, '--local', '--port', String(benchPort), '--ip', '127.0.0.1'],
    { detached: true, stdio: ['ignore', 'pipe', 'pipe'] }
  );

  let benchLogs = '';
  benchProc.stdout?.on('data', (d) => { benchLogs += d.toString(); });
  benchProc.stderr?.on('data', (d) => { benchLogs += d.toString(); });

  try {
    const deadline = Date.now() + 25000;
    while (Date.now() < deadline) {
      try {
        const r = await fetch(`http://127.0.0.1:${benchPort}/health`);
        if (r.ok) break;
      } catch {
        // wait
      }
      await new Promise((r) => setTimeout(r, 250));
    }

    const benchRes = await fetch(
      `http://127.0.0.1:${benchPort}/bench?p=${encodeURIComponent(randomSecret('bench'))}`
    );
    if (!benchRes.ok) {
      throw new Error(`Benchmark request failed (${benchRes.status}): ${benchLogs}`);
    }
    const bench = (await benchRes.json()) as {
      policy: { memoryKiB: number; iterations: number; parallelism: number };
      unitPhcOk: boolean;
      verifiedOk: boolean;
      coldFirstHashMs: number;
      warmHash10: Record<string, number>;
      warmVerify10: Record<string, number>;
    };
    assert(bench.unitPhcOk, 'PHC parser & rehash policy unit checks inside workerd failed');
    assert(bench.verifiedOk, 'Argon2id verify inside workerd failed');

    console.log('Argon2id Policy:', `${bench.policy.memoryKiB} KiB (${(bench.policy.memoryKiB / 1024).toFixed(0)} MiB), t=${bench.policy.iterations}, p=${bench.policy.parallelism}`);
    console.log(`Cold 1st hashPassword in workerd: ${bench.coldFirstHashMs} ms`);
    console.log('Warm 10x hashPassword in workerd (ms):', JSON.stringify(bench.warmHash10));
    console.log('Warm 10x verifyPassword in workerd (ms):', JSON.stringify(bench.warmVerify10));
    console.log(`Configured WASM memory requirement: ${(bench.policy.memoryKiB / 1024).toFixed(0)} MiB (< 128 MiB Cloudflare Workers isolate limit).`);
    return bench;
  } finally {
    await killProcessTree(benchProc);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function runSecurityUnitChecks() {
  console.log('\n--- 2. Unit Security Checks (Cookies, PHC Parsing, Rehash Policy) ---');
  const httpsReq = new Request('https://abr1.example.com/api/v1/auth/login');
  const httpReq = new Request('http://127.0.0.1:8789/api/v1/auth/login');
  const prodCookie = buildSetSessionCookie(
    httpsReq,
    { ENVIRONMENT: 'production' } as never,
    'tok123',
    3600
  );
  assert(prodCookie.startsWith('__Host-abr1_session=tok123'), 'Expected __Host- prefix on HTTPS');
  assert(prodCookie.includes('HttpOnly'), 'Expected HttpOnly');
  assert(prodCookie.includes('Secure'), 'Expected Secure on HTTPS');
  assert(prodCookie.includes('SameSite=Lax'), 'Expected SameSite=Lax');
  assert(prodCookie.includes('Path=/'), 'Expected Path=/');

  const localCookie = buildSetSessionCookie(
    httpReq,
    { ENVIRONMENT: 'local' } as never,
    'tok123',
    3600
  );
  assert(localCookie.startsWith('abr1_session=tok123'), 'Expected local non-__Host cookie on HTTP');
  assert(localCookie.includes('HttpOnly'), 'Expected HttpOnly on local cookie');
  assert(!localCookie.includes('; Secure'), 'Local HTTP cookie should omit Secure');
  console.log('Unit checks PASSED (cookie attributes).');
}

async function runIntegrationSuite() {
  console.log('\n--- 3. Full End-to-End Wrangler Worker + D1 Stage 2 Suite ---');
  resetCleanMigrations();

  const managerEmail = `mgr.${randomBytes(4).toString('hex')}@abr1.test`;
  const managerPass = randomSecret('MgrPass');
  const legacyEmail = `legacy.${randomBytes(4).toString('hex')}@abr1.test`;
  const legacyPass = randomSecret('LegacyPass');
  const residentEmail = `res.${randomBytes(4).toString('hex')}@abr1.test`;
  const residentPass1 = randomSecret('ResPass1');
  const residentPass2 = randomSecret('ResPass2');
  const residentPass3 = randomSecret('ResPass3');
  const accountantEmail = `acct.${randomBytes(4).toString('hex')}@abr1.test`;
  const accountantPass = randomSecret('AcctPass');
  const maintEmail = `maint.${randomBytes(4).toString('hex')}@abr1.test`;
  const maintPass = randomSecret('MaintPass');

  const managerSalt = new Uint8Array(16);
  crypto.getRandomValues(managerSalt);
  const managerHash = await argon2id({
    password: managerPass,
    salt: managerSalt,
    memorySize: 19456,
    iterations: 2,
    parallelism: 1,
    hashLength: 32,
    outputType: 'encoded',
  });

  const legacySalt = new Uint8Array(16);
  crypto.getRandomValues(legacySalt);
  const legacyHash = await argon2id({
    password: legacyPass,
    salt: legacySalt,
    memorySize: 4096,
    iterations: 1,
    parallelism: 1,
    hashLength: 32,
    outputType: 'encoded',
  });

  const acctSalt = new Uint8Array(16);
  crypto.getRandomValues(acctSalt);
  const acctHash = await argon2id({
    password: accountantPass,
    salt: acctSalt,
    memorySize: 19456,
    iterations: 2,
    parallelism: 1,
    hashLength: 32,
    outputType: 'encoded',
  });

  const maintSalt = new Uint8Array(16);
  crypto.getRandomValues(maintSalt);
  const maintHash = await argon2id({
    password: maintPass,
    salt: maintSalt,
    memorySize: 19456,
    iterations: 2,
    parallelism: 1,
    hashLength: 32,
    outputType: 'encoded',
  });

  const nowIso = new Date().toISOString();
  const mgrId = `per_${randomUUID().replace(/-/g, '')}`;
  const legacyId = `per_${randomUUID().replace(/-/g, '')}`;
  const acctId = `per_${randomUUID().replace(/-/g, '')}`;
  const maintId = `per_${randomUUID().replace(/-/g, '')}`;

  runD1Sql(`
    INSERT INTO apartments (id, block, unit_number, floor, layout, created_at, updated_at)
    VALUES
      ('A-8', 'A', 8, 2, '2+1', ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      ('B-3', 'B', 3, 1, '1+1', ${sqlStr(nowIso)}, ${sqlStr(nowIso)});

    INSERT INTO people (id, email, email_normalized, legal_original_name, preferred_language, status, password_hash, password_algo_version, password_updated_at, failed_login_count, created_at, updated_at)
    VALUES
      (${sqlStr(mgrId)}, ${sqlStr(managerEmail)}, ${sqlStr(managerEmail)}, 'Test Manager', 'en', 'active', ${sqlStr(managerHash)}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(legacyId)}, ${sqlStr(legacyEmail)}, ${sqlStr(legacyEmail)}, 'Legacy Rehash User', 'ru', 'active', ${sqlStr(legacyHash)}, 'argon2id-v0', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(acctId)}, ${sqlStr(accountantEmail)}, ${sqlStr(accountantEmail)}, 'Test Accountant', 'tr', 'active', ${sqlStr(acctHash)}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(maintId)}, ${sqlStr(maintEmail)}, ${sqlStr(maintEmail)}, 'Test Maintenance', 'en', 'active', ${sqlStr(maintHash)}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)});

    INSERT INTO person_roles (id, person_id, role, is_active, granted_at) VALUES
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(mgrId)}, 'MANAGER', 1, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(legacyId)}, 'PROPERTY_OWNER', 1, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(acctId)}, 'ACCOUNTANT', 1, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(maintId)}, 'MAINTENANCE_STAFF', 1, ${sqlStr(nowIso)});

    INSERT INTO person_apartments (id, person_id, apartment_id, relationship_type, is_primary_contact, can_view_finances, is_active, valid_from, created_at, updated_at)
    VALUES (${sqlStr(`pa_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(legacyId)}, 'A-8', 'owner', 1, 0, 1, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}, ${sqlStr(nowIso)});
  `);

  const testPort = await getFreePort();
  BASE_URL = `http://127.0.0.1:${testPort}`;

  const serverProc: ChildProcess = spawn(
    process.execPath,
    [
      WRANGLER_BIN,
      'dev',
      '--local',
      '--persist-to',
      PERSIST_DIR,
      '--port',
      String(testPort),
      '--ip',
      '127.0.0.1',
      '--show-interactive-dev-session=false',
    ],
    { detached: true, stdio: ['ignore', 'pipe', 'pipe'] }
  );

  let serverLogs = '';
  serverProc.stdout?.on('data', (d) => {
    serverLogs += d.toString();
  });
  serverProc.stderr?.on('data', (d) => {
    serverLogs += d.toString();
  });

  try {
    await waitForServerReady();

    // 3.1 Health + Static Asset serving
    const htmlRes = await fetch(`${BASE_URL}/`);
    assert(htmlRes.status === 200 && (htmlRes.headers.get('content-type') ?? '').includes('text/html'), 'SPA index.html served');

    const health = await apiCall<{ status: string }>('/api/v1/health');
    assert(health.status === 200 && health.json.ok && health.json.data?.status === 'ok', 'Health check failed');

    // 3.2 Unauthenticated /me rejected + neutral unknown login
    const unauthMe = await apiCall('/api/v1/me');
    assert(unauthMe.status === 401, 'Unauthenticated /api/v1/me must return 401');

    const unknownLogin = await apiCall('/api/v1/auth/login', {
      method: 'POST',
      body: { identifier: 'nonexistent@abr1.test', password: 'SomeStrongPassword123' },
    });
    assert(unknownLogin.status === 401 && unknownLogin.json.error?.code === 'INVALID_CREDENTIALS', 'Unknown login should return 401 INVALID_CREDENTIALS');

    // 3.3 Rehash-on-login test
    const legacyLogin = await apiCall<{ authenticated: boolean }>('/api/v1/auth/login', {
      method: 'POST',
      body: { identifier: legacyEmail, password: legacyPass },
    });
    assert(legacyLogin.status === 200 && legacyLogin.json.data?.authenticated, 'Legacy user login failed');
    const upgradedRows = queryD1Json<{ password_hash: string; password_algo_version: string }>(
      `SELECT password_hash, password_algo_version FROM people WHERE id = ${sqlStr(legacyId)}`
    );
    assert(
      upgradedRows[0]?.password_algo_version === 'argon2id-v1' &&
        upgradedRows[0]?.password_hash.includes('$m=19456,t=2,p=1$'),
      'Expected rehash-on-login to upgrade D1 hash to m=19456,t=2,p=1'
    );

    // 3.4 Manager login + session + CSRF checks
    const mgrLogin = await apiCall<{ authenticated: boolean; csrfToken: string }>('/api/v1/auth/login', {
      method: 'POST',
      body: { identifier: managerEmail, password: managerPass, rememberMe: true },
    });
    assert(mgrLogin.status === 200 && mgrLogin.json.data?.csrfToken, 'Manager login failed');
    const mgrCookie = extractSessionCookie(mgrLogin.headers.get('set-cookie'));
    let mgrCsrf = mgrLogin.json.data.csrfToken;

    // CSRF rejection & Origin rejection
    const noCsrf = await apiCall('/api/v1/admin/people', {
      method: 'POST',
      cookie: mgrCookie,
      body: { email: 'x@abr1.test', legalOriginalName: 'X', roles: ['PROPERTY_OWNER'] },
    });
    assert(noCsrf.status === 403 && noCsrf.json.error?.code === 'CSRF_VALIDATION_FAILED', 'Missing CSRF must return 403');

    const badOriginLogout = await apiCall('/api/v1/auth/logout', {
      method: 'POST',
      cookie: mgrCookie,
      csrfToken: mgrCsrf,
      origin: 'https://attacker.example',
      body: {},
    });
    assert(badOriginLogout.status === 403 && badOriginLogout.json.error?.code === 'CSRF_VALIDATION_FAILED', 'Cross-origin authenticated POST must return 403');

    const badOriginLogin = await apiCall('/api/v1/auth/login', {
      method: 'POST',
      origin: 'https://attacker.example',
      body: { identifier: managerEmail, password: managerPass },
    });
    assert(badOriginLogin.status === 403 && badOriginLogin.json.error?.code === 'ORIGIN_NOT_ALLOWED', 'Cross-origin login POST must return 403 ORIGIN_NOT_ALLOWED');

    // 3.5 Manager creates pending resident linked to A-8 (default can_view_finances=0)
    const createRes = await apiCall<{ personId: string }>('/api/v1/admin/people', {
      method: 'POST',
      cookie: mgrCookie,
      csrfToken: mgrCsrf,
      body: {
        email: residentEmail,
        legalOriginalName: 'Resident A8 Test',
        preferredLanguage: 'uk',
        roles: ['PROPERTY_OWNER'],
        apartments: [{ apartmentId: 'A-8', relationshipType: 'owner', isPrimaryContact: true }],
      },
    });
    assert(createRes.status === 201 && createRes.json.data?.personId, 'Failed to create pending resident');
    const residentId = createRes.json.data.personId;

    // Pending account cannot login
    const pendingLogin = await apiCall('/api/v1/auth/login', {
      method: 'POST',
      body: { identifier: residentEmail, password: residentPass1 },
    });
    assert(pendingLogin.status === 401, 'Pending activation user must not log in');

    // 3.6 Activation token lifecycle: issue, revoke check, wrong-email check, valid activate, reuse rejection
    const tokRevokeIssue = await apiCall<{ tokenId: string; token: string }>(
      `/api/v1/admin/people/${residentId}/tokens`,
      {
        method: 'POST',
        cookie: mgrCookie,
        csrfToken: mgrCsrf,
        body: { actionType: 'activation', ttlHours: 1 },
      }
    );
    assert(tokRevokeIssue.status === 201 && tokRevokeIssue.json.data?.token, 'Failed to issue activation token');
    const revokedTokenStr = tokRevokeIssue.json.data.token;
    const revokedTokenId = tokRevokeIssue.json.data.tokenId;

    // Verify D1 stores only hash, not plaintext token
    const storedTokRow = queryD1Json<{ token_hash: string }>(
      `SELECT token_hash FROM auth_action_tokens WHERE id = ${sqlStr(revokedTokenId)}`
    );
    const expectedHash = createHash('sha256').update(revokedTokenStr).digest('hex');
    assert(storedTokRow[0]?.token_hash === expectedHash, 'D1 must store SHA-256 hash of action token');

    // Revoke token
    const delTok = await apiCall(`/api/v1/admin/tokens/${revokedTokenId}`, {
      method: 'DELETE',
      cookie: mgrCookie,
      csrfToken: mgrCsrf,
    });
    assert(delTok.status === 200, 'Manager token revocation failed');

    const tryRevoked = await apiCall('/api/v1/auth/activate', {
      method: 'POST',
      body: { identifier: residentEmail, token: revokedTokenStr, newPassword: residentPass1 },
    });
    assert(tryRevoked.status === 400 && tryRevoked.json.error?.code === 'INVALID_OR_EXPIRED_TOKEN', 'Revoked token must fail');

    // Issue expired token test (issue token, backdate expires_at in D1, verify rejected)
    const tokExpiredIssue = await apiCall<{ tokenId: string; token: string }>(
      `/api/v1/admin/people/${residentId}/tokens`,
      {
        method: 'POST',
        cookie: mgrCookie,
        csrfToken: mgrCsrf,
        body: { actionType: 'activation', ttlHours: 1 },
      }
    );
    assert(tokExpiredIssue.status === 201 && tokExpiredIssue.json.data?.token, 'Failed to issue expiry test token');
    runD1Sql(
      `UPDATE auth_action_tokens SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ${sqlStr(tokExpiredIssue.json.data.tokenId)};`
    );
    const tryExpired = await apiCall('/api/v1/auth/activate', {
      method: 'POST',
      body: { identifier: residentEmail, token: tokExpiredIssue.json.data.token, newPassword: residentPass1 },
    });
    assert(tryExpired.status === 400 && tryExpired.json.error?.code === 'INVALID_OR_EXPIRED_TOKEN', 'Expired token must fail');

    // Issue fresh activation token
    const tokValidIssue = await apiCall<{ tokenId: string; token: string }>(
      `/api/v1/admin/people/${residentId}/tokens`,
      {
        method: 'POST',
        cookie: mgrCookie,
        csrfToken: mgrCsrf,
        body: { actionType: 'activation', ttlHours: 1 },
      }
    );
    assert(tokValidIssue.status === 201 && tokValidIssue.json.data?.token, 'Failed to issue 2nd activation token');
    const validActToken = tokValidIssue.json.data.token;

    // Weak password rejected
    const weakAct = await apiCall('/api/v1/auth/activate', {
      method: 'POST',
      body: { identifier: residentEmail, token: validActToken, newPassword: 'short' },
    });
    assert(weakAct.status === 400 && weakAct.json.error?.code === 'WEAK_PASSWORD', 'Weak password must be rejected');

    // Wrong email rejected
    const wrongEmailAct = await apiCall('/api/v1/auth/activate', {
      method: 'POST',
      body: { identifier: 'wrong@abr1.test', token: validActToken, newPassword: residentPass1 },
    });
    assert(wrongEmailAct.status === 400, 'Wrong email must reject activation token');

    // Valid activation succeeds
    const okAct = await apiCall<{ activated: boolean; csrfToken: string }>('/api/v1/auth/activate', {
      method: 'POST',
      body: { identifier: residentEmail, token: validActToken, newPassword: residentPass1 },
    });
    assert(okAct.status === 200 && okAct.json.data?.activated, 'Valid activation failed');
    const resCookie1 = extractSessionCookie(okAct.headers.get('set-cookie'));
    let resCsrf1 = okAct.json.data.csrfToken;

    // Reuse activation token fails
    const reuseAct = await apiCall('/api/v1/auth/activate', {
      method: 'POST',
      body: { identifier: residentEmail, token: validActToken, newPassword: residentPass2 },
    });
    assert(reuseAct.status === 400, 'Reusing activation token must fail');

    // 3.7 Session hydration & apartment isolation + can_view_finances
    const resSession = await apiCall<{ authenticated: boolean; csrfToken: string }>('/api/v1/auth/session', {
      cookie: resCookie1,
    });
    assert(resSession.status === 200 && resSession.json.data?.authenticated, 'Resident session check failed');
    resCsrf1 = resSession.json.data.csrfToken;

    const a8Access = await apiCall<{ access: { canViewFinances: boolean } }>('/api/v1/apartments/A-8/access', {
      cookie: resCookie1,
    });
    assert(a8Access.status === 200 && a8Access.json.data?.access.canViewFinances === false, 'A-8 access must succeed with canViewFinances=false');

    const a8FinDenied = await apiCall('/api/v1/apartments/A-8/finance-permissions', { cookie: resCookie1 });
    assert(a8FinDenied.status === 403, 'A-8 finance permissions must be 403 when can_view_finances=0');

    const b3Denied = await apiCall('/api/v1/apartments/B-3/access', { cookie: resCookie1 });
    assert(b3Denied.status === 403, 'Resident must not access unrelated apartment B-3');

    // Manager explicitly grants can_view_finances
    const grantFin = await apiCall(`/api/v1/admin/apartments/A-8/people/${residentId}/finance-access`, {
      method: 'PATCH',
      cookie: mgrCookie,
      csrfToken: mgrCsrf,
      body: { canViewFinances: true },
    });
    assert(grantFin.status === 200, 'Granting finance access failed');

    const a8FinAllowed = await apiCall<{ access: { canViewFinances: boolean } }>(
      '/api/v1/apartments/A-8/finance-permissions',
      { cookie: resCookie1 }
    );
    assert(a8FinAllowed.status === 200 && a8FinAllowed.json.data?.access.canViewFinances === true, 'Granted finance permission must return 200');

    // Revoke finance access -> immediate 403
    const revokeFin = await apiCall(`/api/v1/admin/apartments/A-8/people/${residentId}/finance-access`, {
      method: 'PATCH',
      cookie: mgrCookie,
      csrfToken: mgrCsrf,
      body: { canViewFinances: false },
    });
    assert(revokeFin.status === 200, 'Revoking finance access failed');
    const a8FinRevoked = await apiCall('/api/v1/apartments/A-8/finance-permissions', { cookie: resCookie1 });
    assert(a8FinRevoked.status === 403, 'Revoked finance permission must immediately return 403');

    // 3.8 Role & RBAC tests (resident / accountant / maintenance / self-demotion / last-manager)
    const resAdminDenied = await apiCall('/api/v1/admin/audit-log', { cookie: resCookie1 });
    assert(resAdminDenied.status === 403, 'Resident must receive 403 on admin routes');

    const acctLogin = await apiCall<{ csrfToken: string }>('/api/v1/auth/login', {
      method: 'POST',
      body: { identifier: accountantEmail, password: accountantPass },
    });
    assert(acctLogin.status === 200, 'Accountant login failed');
    const acctCookie = extractSessionCookie(acctLogin.headers.get('set-cookie'));
    assert((await apiCall('/api/v1/apartments/B-3/finance-permissions', { cookie: acctCookie })).status === 200, 'Accountant should read finance permissions');
    assert((await apiCall('/api/v1/admin/audit-log', { cookie: acctCookie })).status === 403, 'Accountant must not access manager admin routes');

    const maintLogin = await apiCall<{ csrfToken: string }>('/api/v1/auth/login', {
      method: 'POST',
      body: { identifier: maintEmail, password: maintPass },
    });
    assert(maintLogin.status === 200, 'Maintenance login failed');
    const maintCookie = extractSessionCookie(maintLogin.headers.get('set-cookie'));
    const maintMe = await apiCall<{ user: { roles: string[] } }>('/api/v1/me', { cookie: maintCookie });
    assert(maintMe.status === 200 && maintMe.json.data?.user.roles.includes('MAINTENANCE_STAFF'), 'Maintenance /me should succeed with MAINTENANCE_STAFF role');
    assert((await apiCall('/api/v1/apartments/B-3/access', { cookie: maintCookie })).status === 403, 'Maintenance without apartment link must be denied unlinked apartment B-3');
    assert((await apiCall('/api/v1/apartments/B-3/finance-permissions', { cookie: maintCookie })).status === 403, 'Maintenance must be denied finance permissions');
    assert((await apiCall('/api/v1/admin/audit-log', { cookie: maintCookie })).status === 403, 'Maintenance must not access manager admin routes');

    // Anti-self-demotion & last-manager guard
    const selfDemote = await apiCall(`/api/v1/admin/people/${mgrId}/roles`, {
      method: 'PUT',
      cookie: mgrCookie,
      csrfToken: mgrCsrf,
      body: { roles: ['PROPERTY_OWNER'] },
    });
    assert(selfDemote.status === 409 && selfDemote.json.error?.code === 'CANNOT_SELF_DEMOTE_MANAGER', 'Manager self-demotion must return 409');

    // Multi-role assignment works
    const multiRoleAssign = await apiCall<{ roles: string[] }>(`/api/v1/admin/people/${acctId}/roles`, {
      method: 'PUT',
      cookie: mgrCookie,
      csrfToken: mgrCsrf,
      body: { roles: ['ACCOUNTANT', 'PROPERTY_OWNER'] },
    });
    assert(multiRoleAssign.status === 200 && multiRoleAssign.json.data?.roles.length === 2, 'Multi-role assignment failed');

    // 3.9 Change password revokes old session cookie
    const chPass = await apiCall<{ passwordChanged: boolean; csrfToken: string }>(
      '/api/v1/auth/change-password',
      {
        method: 'POST',
        cookie: resCookie1,
        csrfToken: resCsrf1,
        body: { currentPassword: residentPass1, newPassword: residentPass2 },
      }
    );
    assert(chPass.status === 200 && chPass.json.data?.passwordChanged, 'Change password failed');
    const resCookie2 = extractSessionCookie(chPass.headers.get('set-cookie'));

    const oldCookieRejected = await apiCall('/api/v1/me', { cookie: resCookie1 });
    assert(oldCookieRejected.status === 401, 'Old session cookie must be invalidated after password change');
    const newCookieWorks = await apiCall('/api/v1/me', { cookie: resCookie2 });
    assert(newCookieWorks.status === 200, 'New rotated session cookie must work');

    // 3.10 Lockout after 5 consecutive wrong password attempts
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const failRes = await apiCall('/api/v1/auth/login', {
        method: 'POST',
        body: { identifier: residentEmail, password: 'WrongPassword-999!' },
      });
      assert(failRes.status === 401, `Expected 401 on failed attempt ${attempt}, got ${failRes.status}`);
    }
    const fifthFail = await apiCall('/api/v1/auth/login', {
      method: 'POST',
      body: { identifier: residentEmail, password: 'WrongPassword-999!' },
    });
    assert(fifthFail.status === 429 && fifthFail.headers.get('retry-after'), '5th consecutive failure must lock account with 429 + Retry-After');

    const lockedCorrectPass = await apiCall('/api/v1/auth/login', {
      method: 'POST',
      body: { identifier: residentEmail, password: residentPass2 },
    });
    assert(lockedCorrectPass.status === 429, 'Locked account must reject even valid password with 429');

    // 3.11 Manager-mediated recovery resets password, clears lock, revokes active sessions
    const reqRec = await apiCall<{ accepted: boolean; managerMediated: boolean }>('/api/v1/auth/recovery', {
      method: 'POST',
      body: { mode: 'request', identifier: residentEmail },
    });
    assert(reqRec.status === 200 && reqRec.json.data?.managerMediated, 'Recovery request notice failed');

    const issueRec = await apiCall<{ token: string }>(`/api/v1/admin/people/${residentId}/tokens`, {
      method: 'POST',
      cookie: mgrCookie,
      csrfToken: mgrCsrf,
      body: { actionType: 'recovery', ttlHours: 1 },
    });
    assert(issueRec.status === 201 && issueRec.json.data?.token, 'Manager recovery token issue failed');
    const recToken = issueRec.json.data.token;

    const compRec = await apiCall<{ recovered: boolean; sessionsRevoked: boolean }>('/api/v1/auth/recovery', {
      method: 'POST',
      body: { mode: 'complete', identifier: residentEmail, token: recToken, newPassword: residentPass3 },
    });
    assert(compRec.status === 200 && compRec.json.data?.recovered && compRec.json.data.sessionsRevoked, 'Recovery completion failed');

    // Prior session resCookie2 must be revoked
    assert((await apiCall('/api/v1/me', { cookie: resCookie2 })).status === 401, 'Recovery must revoke all active sessions');

    // Reuse recovery token fails
    const reuseRec = await apiCall('/api/v1/auth/recovery', {
      method: 'POST',
      body: { mode: 'complete', identifier: residentEmail, token: recToken, newPassword: residentPass1 },
    });
    assert(reuseRec.status === 400, 'Reusing recovery token must fail');

    // Login with recovered password succeeds (lock cleared)
    const loginAfterRec = await apiCall<{ csrfToken: string }>('/api/v1/auth/login', {
      method: 'POST',
      body: { identifier: residentEmail, password: residentPass3 },
    });
    assert(loginAfterRec.status === 200, 'Login after recovery should clear lock and succeed');
    const resCookie3 = extractSessionCookie(loginAfterRec.headers.get('set-cookie'));
    const resCsrf3 = loginAfterRec.json.data!.csrfToken;

    // Relationship revocation clears apartment & finance access immediately
    const grantAgain = await apiCall(`/api/v1/admin/apartments/A-8/people/${residentId}/finance-access`, {
      method: 'PATCH',
      cookie: mgrCookie,
      csrfToken: mgrCsrf,
      body: { canViewFinances: true },
    });
    assert(grantAgain.status === 200, 'Re-granting finance access failed');
    const relRows = queryD1Json<{ id: string }>(
      `SELECT id FROM person_apartments WHERE person_id = ${sqlStr(residentId)} AND apartment_id = 'A-8' AND is_active = 1 LIMIT 1`
    );
    assert(relRows[0]?.id, 'Missing active person_apartments row');
    const delRel = await apiCall(`/api/v1/admin/people/${residentId}/apartments/${relRows[0].id}`, {
      method: 'DELETE',
      cookie: mgrCookie,
      csrfToken: mgrCsrf,
    });
    assert(delRel.status === 200, 'Removing apartment relationship failed');
    assert((await apiCall('/api/v1/apartments/A-8/access', { cookie: resCookie3 })).status === 403, 'Removed apartment link must deny access immediately');
    assert((await apiCall('/api/v1/apartments/A-8/finance-permissions', { cookie: resCookie3 })).status === 403, 'Removed apartment link must deny finance access immediately');

    // Expired session rejection check on accountant session
    runD1Sql(
      `UPDATE sessions SET expires_at = '2020-01-01T00:00:00.000Z' WHERE person_id = ${sqlStr(acctId)};`
    );
    assert((await apiCall('/api/v1/me', { cookie: acctCookie })).status === 401, 'Expired session must return 401');

    // Logout revokes session
    const logoutRes = await apiCall('/api/v1/auth/logout', {
      method: 'POST',
      cookie: resCookie3,
      csrfToken: resCsrf3,
      body: {},
    });
    assert(logoutRes.status === 200, 'Logout failed');
    assert((await apiCall('/api/v1/me', { cookie: resCookie3 })).status === 401, 'Logged-out session must return 401');

    // 3.12 Audit log verification + no secret leakage
    const auditRes = await apiCall<{ entries: Array<{ action: string; metadata: Record<string, unknown> }> }>(
      '/api/v1/admin/audit-log?limit=50',
      { cookie: mgrCookie }
    );
    assert(auditRes.status === 200 && auditRes.json.data?.entries.length, 'Audit log query failed');
    const serializedAudit = JSON.stringify(auditRes.json.data.entries);
    for (const secret of [managerPass, residentPass1, residentPass2, residentPass3, validActToken, recToken, '$argon2id$']) {
      assert(!serializedAudit.includes(secret), `Secret leaked in audit log!`);
    }
    const actions = new Set(auditRes.json.data.entries.map((e) => e.action));
    for (const expectedAction of [
      'auth.login.succeeded',
      'auth.login.locked',
      'auth.account.activated',
      'auth.password.changed',
      'auth.password.recovered',
      'auth.logout',
      'admin.finance_access.granted',
      'admin.finance_access.revoked',
      'admin.roles.updated',
    ]) {
      assert(actions.has(expectedAction), `Missing expected audit action: ${expectedAction}`);
    }

    console.log(`Integration suite PASSED: all auth, Argon2id, rehash, session, CSRF, lockout, recovery, RBAC, apartment/finance isolation & audit checks verified (${auditRes.json.data.entries.length} audit entries checked).`);
  } catch (err) {
    console.error('Worker logs on failure:\n', serverLogs);
    throw err;
  } finally {
    await killProcessTree(serverProc);
    if (PERSIST_DIR) {
      fs.rmSync(PERSIST_DIR, { recursive: true, force: true });
      PERSIST_DIR = '';
    }
  }
}

async function main() {
  runSecurityUnitChecks();
  await runWorkerdArgon2Benchmark();
  await runIntegrationSuite();
  console.log('\nALL STAGE 2 VERIFICATION CHECKS PASSED.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
