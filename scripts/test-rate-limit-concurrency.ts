import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { argon2id } from 'argon2-wasm-edge';

const WRANGLER_BIN = path.resolve('node_modules/wrangler/bin/wrangler.js');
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

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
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
  const tmpFile = path.join(os.tmpdir(), `abr1-rl-${Date.now()}-${randomBytes(4).toString('hex')}.sql`);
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

async function waitForServerReady(url: string): Promise<void> {
  const deadline = Date.now() + 30000;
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

async function postLogin(identifier: string, password: string): Promise<{ status: number; code?: string }> {
  const res = await fetch(`${BASE_URL}/api/v1/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Origin: BASE_URL,
    },
    body: JSON.stringify({ identifier, password, rememberMe: false }),
  });
  const json = (await res.json()) as { ok: boolean; error?: { code?: string } };
  return { status: res.status, code: json.error?.code };
}

async function main() {
  console.log('--- Rate Limiter Concurrency & Window Expiration Verification ---');

  PERSIST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'abr1-rl-persist-'));
  execFileSync(
    process.execPath,
    [WRANGLER_BIN, 'd1', 'migrations', 'apply', 'abr1-local', '--local', '--persist-to', PERSIST_DIR],
    { input: 'y\n', stdio: 'pipe' }
  );

  const user1Email = `rl.user1.${randomBytes(4).toString('hex')}@abr1.test`;
  const user2Email = `rl.user2.${randomBytes(4).toString('hex')}@abr1.test`;
  const ghostEmail = `rl.ghost.${randomBytes(4).toString('hex')}@abr1.test`;
  const user1Pass = `ValidPass-${randomBytes(8).toString('base64url')}`;
  const user2Pass = `ValidPass-${randomBytes(8).toString('base64url')}`;
  const [hash1, hash2] = await Promise.all([makeHash(user1Pass), makeHash(user2Pass)]);

  const user1Id = `per_${randomUUID().replace(/-/g, '')}`;
  const user2Id = `per_${randomUUID().replace(/-/g, '')}`;
  const nowIso = new Date().toISOString();

  runD1Sql(`
    INSERT INTO people (
      id, email, email_normalized, legal_original_name, preferred_language,
      status, password_hash, password_algo_version, password_updated_at, failed_login_count,
      created_at, updated_at
    ) VALUES
      (${sqlStr(user1Id)}, ${sqlStr(user1Email)}, ${sqlStr(user1Email)}, 'RL User One', 'en', 'active', ${sqlStr(hash1)}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)}),
      (${sqlStr(user2Id)}, ${sqlStr(user2Email)}, ${sqlStr(user2Email)}, 'RL User Two', 'en', 'active', ${sqlStr(hash2)}, 'argon2id-v1', ${sqlStr(nowIso)}, 0, ${sqlStr(nowIso)}, ${sqlStr(nowIso)});

    INSERT INTO person_roles (id, person_id, role, is_active, granted_at) VALUES
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(user1Id)}, 'TENANT_RESIDENT', 1, ${sqlStr(nowIso)}),
      (${sqlStr(`rol_${randomUUID().replace(/-/g, '')}`)}, ${sqlStr(user2Id)}, 'TENANT_RESIDENT', 1, ${sqlStr(nowIso)});
  `);

  const port = await getFreePort();
  BASE_URL = `http://127.0.0.1:${port}`;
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
      '--show-interactive-dev-session=false',
    ],
    { detached: true, stdio: ['ignore', 'pipe', 'pipe'] }
  );

  try {
    await waitForServerReady(BASE_URL);

    // 1. Concurrent invalid-user attempts (all 6 enter handleAuthLogin before first write completes)
    const ghostLimitKey = `login:acct:${sha256Hex(ghostEmail)}`;
    const ghostBurst = 6;
    const ghostResults = await Promise.all(
      Array.from({ length: ghostBurst }, () => postLogin(ghostEmail, 'WrongPassword-123!'))
    );
    assert(
      ghostResults.every((r) => r.status === 401 || r.status === 429),
      `Unexpected status during concurrent ghost burst: ${JSON.stringify(ghostResults)}`
    );

    const ghostAccepted = ghostResults.filter((r) => r.status === 401).length;
    const ghostRateRows = queryD1Json<{ attempt_count: number; blocked_until: string | null }>(
      `SELECT attempt_count, blocked_until FROM auth_rate_limits WHERE key = ${sqlStr(ghostLimitKey)}`
    );
    assert(ghostRateRows.length === 1, 'Expected auth_rate_limits row for concurrent ghost burst');
    assert(
      ghostRateRows[0].attempt_count === ghostAccepted && ghostAccepted >= 5,
      `Lost rate-limit increment detected! accepted=${ghostAccepted}, attempt_count=${ghostRateRows[0].attempt_count}`
    );
    assert(
      Boolean(ghostRateRows[0].blocked_until),
      `Expected blocked_until after >= 5 concurrent attempts, got ${ghostRateRows[0].blocked_until}`
    );

    const followUpGhost = await postLogin(ghostEmail, 'WrongPassword-123!');
    assert(
      followUpGhost.status === 429 && followUpGhost.code === 'TOO_MANY_LOGIN_ATTEMPTS',
      `Expected 429 after concurrent burst lockout, got ${followUpGhost.status} ${followUpGhost.code}`
    );
    console.log(`  [PASS] Concurrent non-existent account burst: ${ghostAccepted} attempts recorded atomically -> 429 lock.`);

    // 2. Concurrent wrong-password attempts against active user1
    const user1LimitKey = `login:acct:${sha256Hex(user1Email)}`;
    const user1Burst = 6;
    const user1Results = await Promise.all(
      Array.from({ length: user1Burst }, () => postLogin(user1Email, 'WrongPassword-999!'))
    );
    const user1Recorded = user1Results.filter((r) => r.status === 401 || (r.status === 429 && r.code === 'TOO_MANY_LOGIN_ATTEMPTS')).length;
    assert(user1Recorded === user1Burst, `Expected all ${user1Burst} requests handled cleanly`);

    const user1PeopleRow = queryD1Json<{ failed_login_count: number; locked_until: string | null }>(
      `SELECT failed_login_count, locked_until FROM people WHERE id = ${sqlStr(user1Id)}`
    )[0];
    const user1RateRow = queryD1Json<{ attempt_count: number; blocked_until: string | null }>(
      `SELECT attempt_count, blocked_until FROM auth_rate_limits WHERE key = ${sqlStr(user1LimitKey)}`
    )[0];
    assert(
      user1PeopleRow.failed_login_count >= 5 && Boolean(user1PeopleRow.locked_until),
      `Expected atomic failed_login_count >= 5 and locked_until set, got ${JSON.stringify(user1PeopleRow)}`
    );
    assert(
      user1RateRow.attempt_count >= 5 && Boolean(user1RateRow.blocked_until),
      `Expected atomic auth_rate_limits attempt_count >= 5 and blocked_until set, got ${JSON.stringify(user1RateRow)}`
    );

    const lockedValidLogin = await postLogin(user1Email, user1Pass);
    assert(
      lockedValidLogin.status === 429,
      `Locked account after concurrent burst must reject even valid password with 429, got ${lockedValidLogin.status}`
    );
    console.log(
      `  [PASS] Concurrent active-user wrong-password burst: failed_login_count=${user1PeopleRow.failed_login_count}, rate_limit=${user1RateRow.attempt_count} -> 429 lock.`
    );

    // 3. Window expiration reset verification (expired window_started_at + expired blocked_until must reset attempt_count to 1)
    const user2LimitKey = `login:acct:${sha256Hex(user2Email)}`;
    const expiredWindowIso = new Date(Date.now() - 20 * 60 * 1000).toISOString();
    const expiredBlockIso = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    runD1Sql(`
      INSERT INTO auth_rate_limits (key, window_started_at, attempt_count, blocked_until, updated_at)
      VALUES (${sqlStr(user2LimitKey)}, ${sqlStr(expiredWindowIso)}, 5, ${sqlStr(expiredBlockIso)}, ${sqlStr(expiredBlockIso)})
      ON CONFLICT(key) DO UPDATE SET
        window_started_at = excluded.window_started_at,
        attempt_count = excluded.attempt_count,
        blocked_until = excluded.blocked_until,
        updated_at = excluded.updated_at;
    `);

    const afterExpiryWrong = await postLogin(user2Email, 'WrongPassword-777!');
    assert(
      afterExpiryWrong.status === 401,
      `Expected 401 (window expired & reset to 1, NOT 429), got ${afterExpiryWrong.status}`
    );

    const user2RateAfterReset = queryD1Json<{
      attempt_count: number;
      window_started_at: string;
      blocked_until: string | null;
    }>(
      `SELECT attempt_count, window_started_at, blocked_until FROM auth_rate_limits WHERE key = ${sqlStr(user2LimitKey)}`
    )[0];
    assert(
      user2RateAfterReset.attempt_count === 1 &&
        user2RateAfterReset.blocked_until === null &&
        Date.parse(user2RateAfterReset.window_started_at) > Date.parse(expiredWindowIso),
      `Window expiration reset failed: ${JSON.stringify(user2RateAfterReset)}`
    );

    const afterResetValid = await postLogin(user2Email, user2Pass);
    assert(afterResetValid.status === 200, `Expected valid login 200 after window reset, got ${afterResetValid.status}`);
    console.log('  [PASS] Rate-limit window expiration resets attempt_count=1 and clears expired block.');

    console.log('ALL RATE LIMITER CONCURRENCY & WINDOW EXPIRATION CHECKS PASSED.');
  } finally {
    await killProcessTree(workerProc);
    if (PERSIST_DIR) {
      fs.rmSync(PERSIST_DIR, { recursive: true, force: true });
    }
  }
}

main().catch((err) => {
  console.error('\nRATE LIMIT TEST FAILURE:', err);
  process.exit(1);
});
