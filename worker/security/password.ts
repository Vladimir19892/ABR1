import { argon2id, setWASMModules } from 'argon2-wasm-edge';
import argon2WASM from 'argon2-wasm-edge/wasm/argon2.wasm';
import blake2bWASM from 'argon2-wasm-edge/wasm/blake2b.wasm';
import { generateRandomBytes, timingSafeEqual } from './crypto';

// Pre-register static compiled WASM modules at module scope so workerd never calls dynamic WebAssembly.compile().
const wasmReadyPromise = setWASMModules({ argon2WASM, blake2bWASM });

export const PASSWORD_POLICY = {
  algorithm: 'argon2id' as const,
  version: 19,
  algoVersionTag: 'argon2id-v1',
  memoryKiB: 19456, // 19 MiB (OWASP Password Storage Cheat Sheet baseline)
  iterations: 2,
  parallelism: 1,
  saltBytes: 16,
  hashBytes: 32,
  minLength: 10,
  maxLength: 128,
};

const COMMON_BLOCKED_PASSWORDS = new Set([
  '1234567890',
  '123456789012',
  'password123',
  'password1234',
  'qwerty12345',
  'abr1-demo-2026',
  'alanya12345',
  'admin123456',
]);

// Pre-computed dummy target salt used for constant-work timing mitigation on unknown/inactive logins.
const DUMMY_SALT = new Uint8Array([
  0x4a, 0x91, 0x2c, 0xe7, 0x18, 0x55, 0x0b, 0x6d,
  0x93, 0xfa, 0x31, 0x80, 0xc4, 0x72, 0x19, 0xee,
]);

export interface ParsedArgon2Phc {
  variant: 'id' | 'i' | 'd';
  version: number;
  memoryKiB: number;
  iterations: number;
  parallelism: number;
  saltB64: string;
  hashB64: string;
}

export function validatePasswordStrength(password: string, email?: string | null): string | null {
  if (typeof password !== 'string') {
    return 'Password must be a string.';
  }
  if (password.length < PASSWORD_POLICY.minLength) {
    return `Password must be at least ${PASSWORD_POLICY.minLength} characters long.`;
  }
  if (password.length > PASSWORD_POLICY.maxLength) {
    return `Password must not exceed ${PASSWORD_POLICY.maxLength} characters.`;
  }
  const normalized = password.trim().toLowerCase();
  if (COMMON_BLOCKED_PASSWORDS.has(normalized)) {
    return 'Password is too common. Choose a stronger password.';
  }
  if (email) {
    const localPart = email.trim().toLowerCase().split('@')[0];
    if (localPart && localPart.length >= 4 && normalized.includes(localPart)) {
      return 'Password must not contain your email identifier.';
    }
  }
  return null;
}

export function parseArgon2Phc(encoded: string): ParsedArgon2Phc | null {
  const match = encoded.match(
    /^\$argon2(id|i|d)\$v=([0-9]+)\$m=([0-9]+),t=([0-9]+),p=([0-9]+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/
  );
  if (!match) return null;
  const [, variant, vStr, mStr, tStr, pStr, saltB64, hashB64] = match;
  return {
    variant: variant as 'id' | 'i' | 'd',
    version: Number.parseInt(vStr, 10),
    memoryKiB: Number.parseInt(mStr, 10),
    iterations: Number.parseInt(tStr, 10),
    parallelism: Number.parseInt(pStr, 10),
    saltB64,
    hashB64,
  };
}

export async function hashPassword(password: string): Promise<{
  hash: string;
  algoVersion: string;
}> {
  await wasmReadyPromise;
  const salt = generateRandomBytes(PASSWORD_POLICY.saltBytes);
  const hash = await argon2id({
    password,
    salt,
    memorySize: PASSWORD_POLICY.memoryKiB,
    iterations: PASSWORD_POLICY.iterations,
    parallelism: PASSWORD_POLICY.parallelism,
    hashLength: PASSWORD_POLICY.hashBytes,
    outputType: 'encoded',
  });

  return {
    hash,
    algoVersion: PASSWORD_POLICY.algoVersionTag,
  };
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  await wasmReadyPromise;
  const parsed = parseArgon2Phc(storedHash);
  if (!parsed || parsed.variant !== 'id' || parsed.version !== PASSWORD_POLICY.version) {
    return false;
  }
  if (parsed.memoryKiB < 8 || parsed.iterations < 1 || parsed.parallelism < 1) {
    return false;
  }

  try {
    const saltBytes = base64ToBytes(parsed.saltB64);
    const expectedHashBytes = base64ToBytes(parsed.hashB64);
    if (saltBytes.length < 8 || expectedHashBytes.length < 4) {
      return false;
    }

    const recomputed = await argon2id({
      password,
      salt: saltBytes,
      memorySize: parsed.memoryKiB,
      iterations: parsed.iterations,
      parallelism: parsed.parallelism,
      hashLength: expectedHashBytes.length,
      outputType: 'encoded',
    });
    return timingSafeEqual(recomputed, storedHash);
  } catch {
    return false;
  }
}

export async function dummyPasswordVerify(password: string): Promise<void> {
  await wasmReadyPromise;
  try {
    await argon2id({
      password: password || 'dummy-timing-guard',
      salt: DUMMY_SALT,
      memorySize: PASSWORD_POLICY.memoryKiB,
      iterations: PASSWORD_POLICY.iterations,
      parallelism: PASSWORD_POLICY.parallelism,
      hashLength: PASSWORD_POLICY.hashBytes,
      outputType: 'encoded',
    });
  } catch {
    // Ignore dummy error
  }
}

export function needsPasswordRehash(
  storedHash: string | null,
  storedAlgoVersion: string | null
): boolean {
  if (!storedHash) return true;
  if (storedAlgoVersion !== PASSWORD_POLICY.algoVersionTag) return true;
  const parsed = parseArgon2Phc(storedHash);
  if (!parsed) return true;
  if (parsed.variant !== 'id' || parsed.version !== PASSWORD_POLICY.version) return true;
  if (parsed.memoryKiB < PASSWORD_POLICY.memoryKiB) return true;
  if (parsed.iterations < PASSWORD_POLICY.iterations) return true;
  if (parsed.parallelism !== PASSWORD_POLICY.parallelism) return true;
  return false;
}

function base64ToBytes(b64: string): Uint8Array {
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}
