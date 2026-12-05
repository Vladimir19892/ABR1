import path from 'node:path';
import { fileURLToPath } from 'node:url';

const STAGING_ENV_HELP =
  'Set ABR1_STAGING_API_URL, ABR1_STAGING_MASTER_EMAIL, and ABR1_STAGING_RESIDENT_EMAIL (or pass --url, --master-email, --resident-email).';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`VERIFICATION FAILED: ${msg}`);
  }
}

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(
        new Error(
          'Non-interactive shell: set ABR1_STAGING_MASTER_PASSWORD and ABR1_STAGING_RESIDENT_PASSWORD.'
        )
      );
      return;
    }

    const stdin = process.stdin;
    const stdout = process.stdout;
    stdout.write(question);

    let value = '';
    const wasRaw = stdin.isRaw;
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    const cleanup = () => {
      stdin.removeListener('data', onData);
      stdin.setRawMode?.(Boolean(wasRaw));
      stdin.pause();
    };

    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          cleanup();
          stdout.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          cleanup();
          stdout.write('\n');
          reject(new Error('Aborted by user.'));
          return;
        }
        if (ch === '\u007f' || ch === '\b') {
          if (value.length > 0) value = value.slice(0, -1);
          continue;
        }
        value += ch;
      }
    };

    stdin.on('data', onData);
  });
}

async function apiJson<T = unknown>(
  baseUrl: string,
  pathname: string,
  opts: {
    method?: string;
    body?: unknown;
    bearerToken?: string;
    csrfToken?: string;
    origin?: string;
    extraHeaders?: Record<string, string>;
  } = {}
): Promise<{
  status: number;
  headers: Headers;
  json: { ok: boolean; data?: T; error?: { code: string; message: string } };
}> {
  const method = opts.method ?? 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Origin: opts.origin ?? 'https://localhost',
    ...(opts.extraHeaders ?? {}),
  };
  if (opts.bearerToken) headers.Authorization = `Bearer ${opts.bearerToken}`;
  if (opts.csrfToken) headers['X-CSRF-Token'] = opts.csrfToken;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json: { ok: boolean; data?: T; error?: { code: string; message: string } };
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`Expected JSON from ${method} ${pathname} (${res.status}), got: ${text.slice(0, 200)}`);
  }
  return { status: res.status, headers: res.headers, json };
}

export async function verifyStagingAccountsAgainstUrl(params: {
  baseUrl: string;
  masterEmail: string;
  residentEmail: string;
  masterPassword: string;
  residentPassword: string;
}): Promise<void> {
  const baseUrl = params.baseUrl.replace(/\/+$/, '');
  const masterEmail = params.masterEmail.trim().toLowerCase();
  const residentEmail = params.residentEmail.trim().toLowerCase();
  assert(masterEmail && residentEmail && masterEmail !== residentEmail, 'Distinct masterEmail and residentEmail are required.');
  if (baseUrl.toLowerCase().includes('production') || baseUrl.toLowerCase().includes('prod.')) {
    throw new Error('SECURITY BLOCK: Refusing to run test verification against a Production URL.');
  }

  // 1. Health & CORS preflight
  const health = await apiJson<{ environment: string; checks?: { d1?: { status: string; appliedMigrationsCount: number } } }>(
    baseUrl,
    '/api/v1/health'
  );
  assert(
    health.status === 200 &&
      health.json.ok &&
      health.json.data?.environment === 'staging' &&
      health.json.data?.checks?.d1?.status === 'up' &&
      (health.json.data?.checks?.d1?.appliedMigrationsCount ?? 0) >= 5,
    `Staging health check failed: status=${health.status}, env=${health.json.data?.environment}`
  );
  console.log('1. Staging health check PASSED.');

  const preflight = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://localhost',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type,authorization,x-csrf-token,x-client-platform',
    },
  });
  assert(
    preflight.status === 204 &&
      preflight.headers.get('access-control-allow-origin') === 'https://localhost' &&
      preflight.headers.get('access-control-allow-credentials') === 'true',
    `Staging CORS preflight failed: status=${preflight.status}`
  );
  console.log('2. Staging Android CORS preflight PASSED (204).');

  // 2. Temporary emergency endpoint removed
  const emergency = await apiJson(baseUrl, '/api/v1/auth/dev-master-emergency', {
    method: 'POST',
    body: { identifier: masterEmail, emergencyKey: 'disabled-on-staging-check' },
  });
  assert(
    emergency.status === 404 && emergency.json.error?.code === 'API_ROUTE_NOT_FOUND',
    `Removed emergency endpoint must return 404 API_ROUTE_NOT_FOUND on Staging, got ${emergency.status} ${emergency.json.error?.code}`
  );
  console.log('3. Staging removed dev-master-emergency check PASSED (404 API_ROUTE_NOT_FOUND).');

  // 3. Master login, session, MANAGER role, management access, Bearer + CSRF logout
  const masterLogin = await apiJson<{
    authenticated: boolean;
    csrfToken: string;
    sessionToken?: string;
    user: { email: string; roles: string[] };
  }>(baseUrl, '/api/v1/auth/login', {
    method: 'POST',
    extraHeaders: { 'X-Client-Platform': 'android-apk' },
    body: { identifier: masterEmail, password: params.masterPassword, rememberMe: false },
  });
  assert(
    masterLogin.status === 200 &&
      masterLogin.json.data?.authenticated &&
      Boolean(masterLogin.json.data?.sessionToken) &&
      masterLogin.json.data!.user.roles.includes('MANAGER'),
    `Master login or MANAGER role check failed: status=${masterLogin.status}`
  );
  const masterBearer = masterLogin.json.data!.sessionToken!;
  const masterInitialCsrf = masterLogin.json.data!.csrfToken;

  const masterSession = await apiJson<{
    authenticated: boolean;
    csrfToken: string;
    user: { email: string; roles: string[] };
  }>(baseUrl, '/api/v1/auth/session', { bearerToken: masterBearer });
  assert(
    masterSession.status === 200 &&
      masterSession.json.data?.authenticated &&
      masterSession.json.data.user.roles.includes('MANAGER'),
    'Master /auth/session validation failed'
  );
  const masterActiveCsrf = masterSession.json.data!.csrfToken;

  assert(
    (await apiJson(baseUrl, '/api/v1/me', { bearerToken: masterBearer })).status === 200,
    'Master /api/v1/me via Bearer failed'
  );
  assert(
    (await apiJson(baseUrl, '/api/v1/admin/people', { bearerToken: masterBearer })).status === 200,
    'Master /api/v1/admin/people failed'
  );

  // Master logout with CSRF + revocation check
  assert(
    (
      await apiJson(baseUrl, '/api/v1/auth/logout', {
        method: 'POST',
        bearerToken: masterBearer,
        csrfToken: masterInitialCsrf,
        body: {},
      })
    ).status === 403,
    'Master stale pre-rotation CSRF token must return 403'
  );
  assert(
    (
      await apiJson(baseUrl, '/api/v1/auth/logout', {
        method: 'POST',
        bearerToken: masterBearer,
        csrfToken: masterActiveCsrf,
        body: {},
      })
    ).status === 200,
    'Master logout with Bearer + active CSRF failed'
  );
  assert(
    (await apiJson(baseUrl, '/api/v1/me', { bearerToken: masterBearer })).status === 401,
    'Master revoked Bearer session must return 401'
  );
  console.log('4. Master login, MANAGER RBAC, Bearer, CSRF rotation & logout PASSED.');

  // 4. Resident login, strict A-20 isolation, finance denial, management denial, CSRF + logout
  const resLogin = await apiJson<{
    authenticated: boolean;
    csrfToken: string;
    sessionToken?: string;
    user: {
      email: string;
      roles: string[];
      apartments: Array<{ apartmentId: string; relationshipType: string; canViewFinances: boolean }>;
    };
  }>(baseUrl, '/api/v1/auth/login', {
    method: 'POST',
    extraHeaders: { 'X-Client-Platform': 'android-apk' },
    body: { identifier: residentEmail, password: params.residentPassword, rememberMe: false },
  });
  assert(
    resLogin.status === 200 &&
      resLogin.json.data?.authenticated &&
      Boolean(resLogin.json.data?.sessionToken),
    `Resident A-20 login failed: status=${resLogin.status}`
  );
  const resUser = resLogin.json.data!.user;
  assert(
    resUser.roles.length === 1 && resUser.roles[0] === 'TENANT_RESIDENT',
    `Resident must hold ONLY TENANT_RESIDENT, got ${JSON.stringify(resUser.roles)}`
  );
  assert(
    resUser.apartments.length === 1 &&
      resUser.apartments[0].apartmentId === 'A-20' &&
      resUser.apartments[0].relationshipType === 'tenant' &&
      resUser.apartments[0].canViewFinances === false,
    `Resident must be linked ONLY to A-20 (tenant, canViewFinances=false), got ${JSON.stringify(resUser.apartments)}`
  );

  const resBearer = resLogin.json.data!.sessionToken!;
  const resSession = await apiJson<{ authenticated: boolean; csrfToken: string }>(
    baseUrl,
    '/api/v1/auth/session',
    { bearerToken: resBearer }
  );
  assert(resSession.status === 200 && resSession.json.data?.authenticated, 'Resident /auth/session failed');
  const resActiveCsrf = resSession.json.data!.csrfToken;

  const a20Access = await apiJson<{ access: { canViewFinances: boolean } }>(
    baseUrl,
    '/api/v1/apartments/A-20/access',
    { bearerToken: resBearer }
  );
  assert(
    a20Access.status === 200 && a20Access.json.data?.access.canViewFinances === false,
    'Resident A-20 access must succeed with canViewFinances=false'
  );

  assert(
    (await apiJson(baseUrl, '/api/v1/apartments/A-8/access', { bearerToken: resBearer })).status === 403,
    'Resident A-20 must be denied access to A-8'
  );
  assert(
    (await apiJson(baseUrl, '/api/v1/apartments/A-20/finance-permissions', { bearerToken: resBearer }))
      .status === 403,
    'Resident A-20 must be denied finance permissions'
  );
  assert(
    (await apiJson(baseUrl, '/api/v1/admin/people', { bearerToken: resBearer })).status === 403,
    'Resident A-20 must be denied /api/v1/admin/people'
  );
  assert(
    (await apiJson(baseUrl, '/api/v1/admin/audit-log', { bearerToken: resBearer })).status === 403,
    'Resident A-20 must be denied /api/v1/admin/audit-log'
  );
  assert(
    (await apiJson(baseUrl, '/api/v1/service-desk/staff', { bearerToken: resBearer })).status === 403,
    'Resident A-20 must be denied /api/v1/service-desk/staff'
  );

  assert(
    (
      await apiJson(baseUrl, '/api/v1/auth/logout', {
        method: 'POST',
        bearerToken: resBearer,
        body: {},
      })
    ).status === 403,
    'Resident logout without CSRF must return 403'
  );
  assert(
    (
      await apiJson(baseUrl, '/api/v1/auth/logout', {
        method: 'POST',
        bearerToken: resBearer,
        csrfToken: resActiveCsrf,
        body: {},
      })
    ).status === 200,
    'Resident logout with Bearer + active CSRF failed'
  );
  assert(
    (await apiJson(baseUrl, '/api/v1/me', { bearerToken: resBearer })).status === 401,
    'Resident revoked Bearer session must return 401'
  );
  console.log('5. Resident A-20 isolation, finance denial, RBAC, Bearer, CSRF & logout PASSED.');
  console.log('ALL STAGING ACCOUNT & SECURITY VERIFICATIONS PASSED.');
}

function parseCliFlag(name: string): string {
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === `--${name}` && argv[i + 1] && !argv[i + 1].startsWith('--')) {
      return argv[i + 1].trim();
    }
    if (token.startsWith(`--${name}=`)) {
      return token.slice(name.length + 3).trim();
    }
  }
  return '';
}

async function main() {
  const baseUrl = parseCliFlag('url') || process.env.ABR1_STAGING_API_URL || '';
  const masterEmail = parseCliFlag('master-email') || process.env.ABR1_STAGING_MASTER_EMAIL || '';
  const residentEmail = parseCliFlag('resident-email') || process.env.ABR1_STAGING_RESIDENT_EMAIL || '';

  if (!baseUrl || !masterEmail || !residentEmail) {
    throw new Error(`Missing Staging target details. ${STAGING_ENV_HELP}`);
  }

  const masterPassword =
    process.env.ABR1_STAGING_MASTER_PASSWORD ||
    (process.stdin.isTTY ? await promptHidden('Enter Staging Master password: ') : '');
  const residentPassword =
    process.env.ABR1_STAGING_RESIDENT_PASSWORD ||
    (process.stdin.isTTY ? await promptHidden('Enter Staging Resident A-20 password: ') : '');

  if (!masterPassword || !residentPassword) {
    throw new Error(
      'Missing passwords. Set ABR1_STAGING_MASTER_PASSWORD and ABR1_STAGING_RESIDENT_PASSWORD or run interactively.'
    );
  }

  await verifyStagingAccountsAgainstUrl({
    baseUrl,
    masterEmail,
    residentEmail,
    masterPassword,
    residentPassword,
  });
}

const isDirectEntry =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectEntry) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
