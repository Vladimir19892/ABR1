import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

const EXPECTED_STAGING_API = 'https://abr1-portal-staging.bobgameak.workers.dev/api/v1';

const REQUIRED_TEST_VARS = [
  'VITE_ABR1_STAGING_TEST_MODE',
  'VITE_ABR1_LOCAL_TEST_CREDENTIALS',
  'VITE_ABR1_TEST_MANAGER_EMAIL',
  'VITE_ABR1_TEST_MANAGER_PASSWORD',
  'VITE_ABR1_TEST_RESIDENT_EMAIL',
  'VITE_ABR1_TEST_RESIDENT_PASSWORD',
] as const;

function fail(message: string): never {
  console.error(`\n[build:android:localtest] ERROR: ${message}`);
  process.exit(1);
}

function runCommand(command: string, args: string[], envOverrides: Record<string, string | undefined> = {}): void {
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    env: {
      ...process.env,
      ...envOverrides,
    },
    shell: process.platform === 'win32',
  });
  if (result.error) {
    fail(`Failed to execute "${command} ${args.join(' ')}": ${result.error.message}`);
  }
  if (result.status !== 0) {
    fail(`Command "${command} ${args.join(' ')}" exited with status ${result.status ?? 1}.`);
  }
}

function main(): void {
  const rootDir = process.cwd();
  const envFilePath = path.join(rootDir, '.env.localtest.local');
  const gitignorePath = path.join(rootDir, '.gitignore');

  if (!fs.existsSync(envFilePath)) {
    fail(
      'Missing .env.localtest.local in the project root. Create .env.localtest.local with VITE_API_BASE_URL (Staging) and the 6 VITE_ABR1_* test variables before running build:android:localtest.'
    );
  }

  if (!fs.existsSync(gitignorePath)) {
    fail('Missing .gitignore; refusing to build local test credentials without Git ignore protection.');
  }

  const gitignoreContent = fs.readFileSync(gitignorePath, 'utf8');
  const ignoreLines = gitignoreContent
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));

  if (!ignoreLines.includes('.env.localtest.local') && !ignoreLines.includes('.env*')) {
    fail('.env.localtest.local is not excluded in .gitignore. Add it to .gitignore before continuing.');
  }

  if (fs.existsSync(path.join(rootDir, '.git'))) {
    try {
      const tracked = execFileSync('git', ['ls-files', '--error-unmatch', '.env.localtest.local'], {
        cwd: rootDir,
        stdio: 'pipe',
      });
      if (tracked.toString().trim()) {
        fail('.env.localtest.local is tracked by Git! Remove it from the Git index immediately.');
      }
    } catch {
      // Non-zero exit means the file is NOT tracked by Git, which is expected.
    }
  }

  let parsed: Record<string, string>;
  try {
    parsed = dotenv.parse(fs.readFileSync(envFilePath, 'utf8'));
  } catch (err) {
    fail(`Unable to parse .env.localtest.local: ${err instanceof Error ? err.message : String(err)}`);
  }

  const missingVars = REQUIRED_TEST_VARS.filter((name) => !parsed[name] || !parsed[name].trim());
  if (missingVars.length > 0) {
    fail(
      `Missing required non-empty test variables in .env.localtest.local: ${missingVars.join(', ')}`
    );
  }

  if (parsed.VITE_ABR1_STAGING_TEST_MODE !== 'true') {
    fail('VITE_ABR1_STAGING_TEST_MODE must be set to "true" in .env.localtest.local.');
  }

  if (parsed.VITE_ABR1_LOCAL_TEST_CREDENTIALS !== 'true') {
    fail('VITE_ABR1_LOCAL_TEST_CREDENTIALS must be set to "true" in .env.localtest.local.');
  }

  const rawApiBase = (parsed.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');
  if (!rawApiBase) {
    fail('VITE_API_BASE_URL is missing in .env.localtest.local.');
  }
  if (rawApiBase !== EXPECTED_STAGING_API) {
    fail(
      `VITE_API_BASE_URL must point strictly to Staging (${EXPECTED_STAGING_API}); received "${rawApiBase}".`
    );
  }

  console.log('[build:android:localtest] Validated .env.localtest.local (Staging API + 6 test variables present).');
  console.log('[build:android:localtest] Building frontend bundle with Vite (--mode localtest)...');

  runCommand('npx', ['vite', 'build', '--mode', 'localtest'], {
    NODE_ENV: 'production',
  });

  console.log('[build:android:localtest] Syncing web assets to Android Capacitor project...');
  runCommand('npx', ['cap', 'sync', 'android']);

  const androidDir = path.join(rootDir, 'android');
  const gradlewPath = path.join(androidDir, 'gradlew');
  const syncedIndexPath = path.join(androidDir, 'app/src/main/assets/public/index.html');
  const syncedConfigPath = path.join(androidDir, 'app/src/main/assets/capacitor.config.json');

  if (!fs.existsSync(gradlewPath) || !fs.existsSync(syncedIndexPath) || !fs.existsSync(syncedConfigPath)) {
    fail('Android Capacitor project is incomplete after cap sync.');
  }

  if (process.platform !== 'win32') {
    try {
      fs.chmodSync(gradlewPath, 0o755);
    } catch {
      // Ignore chmod failure if filesystem permissions prohibit it
    }
  }

  console.log('[build:android:localtest] Android project is ready for Gradle Debug APK build:');
  console.log('  cd android && ./gradlew assembleDebug');
}

main();
