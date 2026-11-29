import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const PROJECT_ROOT = process.cwd();
const WRANGLER_BIN = path.resolve('node_modules/wrangler/bin/wrangler.js');
const VITE_BIN = path.resolve('node_modules/vite/bin/vite.js');
const WORKER_PORT = Number(process.env.WRANGLER_DEV_PORT || 8787);
const VITE_PORT = 3000;
const WORKER_HOST = '127.0.0.1';
const HEALTH_URL = `http://${WORKER_HOST}:${WORKER_PORT}/api/v1/health`;

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function isPortListening(port: number, host = '127.0.0.1'): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = net.createConnection({ port, host });
    sock.setTimeout(300);
    sock.once('connect', () => {
      sock.destroy();
      resolve(true);
    });
    sock.once('timeout', () => {
      sock.destroy();
      resolve(false);
    });
    sock.once('error', () => {
      sock.destroy();
      resolve(false);
    });
  });
}

function findStaleProjectDevPids(): number[] {
  const pids: number[] = [];
  let entries: string[] = [];
  try {
    entries = fs.readdirSync('/proc');
  } catch {
    return pids;
  }

  for (const entry of entries) {
    if (!/^\d+$/.test(entry)) continue;
    const pid = Number(entry);
    if (pid === process.pid || pid === process.ppid) continue;

    try {
      const cmdline = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').replace(/\0+/g, ' ').trim();
      if (!cmdline || !cmdline.includes(PROJECT_ROOT)) continue;

      const isProjectVite =
        cmdline.includes('vite/bin/vite.js') && cmdline.includes(`--port=${VITE_PORT}`);
      const isProjectWrangler =
        (cmdline.includes('wrangler/bin/wrangler.js') ||
          cmdline.includes('wrangler-dist/cli.js')) &&
        cmdline.includes('dev') &&
        cmdline.includes(`--port ${WORKER_PORT}`);
      const isProjectWorkerd =
        cmdline.includes('@cloudflare/workerd') &&
        (cmdline.includes(`127.0.0.1:${WORKER_PORT}`) || cmdline.includes('127.0.0.1:0'));

      if (isProjectVite || isProjectWrangler) {
        pids.push(pid);
        continue;
      }

      if (isProjectWorkerd) {
        const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
        const rparen = stat.lastIndexOf(')');
        const fieldsAfterComm = rparen >= 0 ? stat.slice(rparen + 2).split(' ') : [];
        const ppid = Number(fieldsAfterComm[1]);
        if (ppid === 1 || cmdline.includes(`127.0.0.1:${WORKER_PORT}`)) {
          pids.push(pid);
        }
      }
    } catch {
      // process exited while scanning
    }
  }
  return pids;
}

async function cleanupStaleDevProcesses(): Promise<void> {
  const stalePids = findStaleProjectDevPids();
  if (stalePids.length > 0) {
    for (const pid of stalePids) {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {
        // ignore
      }
    }
    await sleep(400);
    for (const pid of stalePids) {
      try {
        process.kill(pid, 0);
        process.kill(pid, 'SIGKILL');
      } catch {
        // already dead
      }
    }
  }

  const deadline = Date.now() + 4000;
  while (Date.now() < deadline) {
    const [workerBusy, viteBusy] = await Promise.all([
      isPortListening(WORKER_PORT),
      isPortListening(VITE_PORT),
    ]);
    if (!workerBusy && !viteBusy) break;
    await sleep(150);
  }
}

function ensureLocalPrerequisites(): void {
  fs.mkdirSync(path.resolve('dist'), { recursive: true });
  execFileSync(
    process.execPath,
    [WRANGLER_BIN, 'd1', 'migrations', 'apply', 'abr1-local', '--local'],
    {
      input: 'y\n',
      stdio: ['pipe', 'inherit', 'inherit'],
    }
  );
}

async function waitForWorkerReady(proc: ChildProcess): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`Wrangler dev exited early with code ${proc.exitCode}`);
    }
    try {
      const res = await fetch(HEALTH_URL);
      if (res.ok) return;
    } catch {
      // keep polling until worker binds port
    }
    await sleep(250);
  }
  throw new Error(`Timed out waiting for Cloudflare Worker health check at ${HEALTH_URL}`);
}

function terminateChild(proc: ChildProcess | null, signal: NodeJS.Signals): void {
  if (!proc?.pid || proc.exitCode !== null) return;
  try {
    proc.kill(signal);
  } catch {
    // ignore
  }
}

async function main(): Promise<void> {
  await cleanupStaleDevProcesses();
  ensureLocalPrerequisites();

  let workerProc: ChildProcess | null = null;
  let viteProc: ChildProcess | null = null;
  let shuttingDown = false;

  const shutdown = (exitCode: number): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    terminateChild(viteProc, 'SIGTERM');
    terminateChild(workerProc, 'SIGTERM');
    setTimeout(() => {
      terminateChild(viteProc, 'SIGKILL');
      terminateChild(workerProc, 'SIGKILL');
      process.exit(exitCode);
    }, 450).unref();
  };

  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
  process.on('SIGHUP', () => shutdown(0));
  process.on('exit', () => {
    terminateChild(viteProc, 'SIGKILL');
    terminateChild(workerProc, 'SIGKILL');
  });

  // Keep detached: false so platform process-group signals terminate wrangler/workerd/vite together.
  workerProc = spawn(
    process.execPath,
    [
      WRANGLER_BIN,
      'dev',
      '--local',
      '--port',
      String(WORKER_PORT),
      '--ip',
      WORKER_HOST,
      '--show-interactive-dev-session=false',
    ],
    {
      detached: false,
      stdio: ['ignore', 'inherit', 'inherit'],
    }
  );

  workerProc.on('exit', (code) => {
    if (!shuttingDown) {
      console.error(`[dev] Worker process exited unexpectedly (code=${code ?? 'null'})`);
      shutdown(code && code !== 0 ? code : 1);
    }
  });

  await waitForWorkerReady(workerProc);

  viteProc = spawn(
    process.execPath,
    [VITE_BIN, `--port=${VITE_PORT}`, '--host=0.0.0.0'],
    {
      detached: false,
      stdio: 'inherit',
      env: {
        ...process.env,
        VITE_API_PROXY_TARGET:
          process.env.VITE_API_PROXY_TARGET || `http://${WORKER_HOST}:${WORKER_PORT}`,
      },
    }
  );

  viteProc.on('exit', (code) => {
    if (!shuttingDown) {
      shutdown(code ?? 0);
    }
  });
}

main().catch((err) => {
  console.error('[dev] Failed to start unified dev environment:', err);
  process.exit(1);
});
