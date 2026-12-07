import { createDecipheriv } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';

export const CURSOR_SAFE_STORAGE_PREFIX = 'cursor-safe-storage:v1:';

const DPAPI_PREFIX = Buffer.from('DPAPI');

let cachedMasterKey: Buffer | null | undefined;

function localStatePathFromDb(dbPath: string): string {
  // .../Cursor/User/globalStorage/state.vscdb → .../Cursor/Local State
  return path.join(path.dirname(dbPath), '..', '..', 'Local State');
}

function readOsCryptEncryptedKey(localStatePath: string): Buffer | null {
  if (!existsSync(localStatePath)) return null;
  try {
    const raw = JSON.parse(readFileSync(localStatePath, 'utf8')) as {
      os_crypt?: { encrypted_key?: string };
    };
    const b64 = raw.os_crypt?.encrypted_key?.trim();
    if (!b64) return null;
    const wrapped = Buffer.from(b64, 'base64');
    if (wrapped.length <= DPAPI_PREFIX.length) return null;
    if (!wrapped.subarray(0, DPAPI_PREFIX.length).equals(DPAPI_PREFIX)) {
      return null;
    }
    return wrapped.subarray(DPAPI_PREFIX.length);
  } catch {
    return null;
  }
}

/** DPAPI CurrentUser via PowerShell — blob só no stdin (nunca em argv). */
function unprotectDpapiCurrentUser(blob: Buffer): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const ps = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        [
          'Add-Type -AssemblyName System.Security;',
          '$b64 = [Console]::In.ReadToEnd().Trim();',
          'if (-not $b64) { exit 2 };',
          '$encrypted = [Convert]::FromBase64String($b64);',
          '$decrypted = [System.Security.Cryptography.ProtectedData]::Unprotect($encrypted, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser);',
          '[Convert]::ToBase64String($decrypted)',
        ].join(' '),
      ],
      {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      },
    );

    let stdout = '';
    let settled = false;
    const finish = (value: Buffer | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    ps.stdout.on('data', (chunk: Buffer | string) => {
      stdout += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    });
    ps.on('error', () => finish(null));
    ps.on('close', (code) => {
      if (code !== 0) {
        finish(null);
        return;
      }
      try {
        finish(Buffer.from(stdout.trim(), 'base64'));
      } catch {
        finish(null);
      }
    });

    ps.stdin.write(blob.toString('base64'));
    ps.stdin.end();

    setTimeout(() => {
      try {
        ps.kill();
      } catch {
        // ignore
      }
      finish(null);
    }, 8_000);
  });
}

async function resolveChromiumMasterKey(dbPath: string): Promise<Buffer | null> {
  if (cachedMasterKey !== undefined) return cachedMasterKey;
  if (process.platform !== 'win32') {
    cachedMasterKey = null;
    return null;
  }
  const localState = path.normalize(localStatePathFromDb(dbPath));
  const wrapped = readOsCryptEncryptedKey(localState);
  if (!wrapped) {
    cachedMasterKey = null;
    return null;
  }
  const key = await unprotectDpapiCurrentUser(wrapped);
  cachedMasterKey = key;
  return key;
}

/** Descriptografa blob Electron safeStorage (v10 + AES-256-GCM). */
export function decryptChromiumV10(
  masterKey: Buffer,
  payloadB64: string,
): string | null {
  try {
    const payload = Buffer.from(payloadB64, 'base64');
    if (payload.length < 3 + 12 + 16) return null;
    if (payload.subarray(0, 3).toString('utf8') !== 'v10') return null;
    const nonce = payload.subarray(3, 15);
    const tag = payload.subarray(payload.length - 16);
    const ciphertext = payload.subarray(15, payload.length - 16);
    const decipher = createDecipheriv('aes-256-gcm', masterKey, nonce);
    decipher.setAuthTag(tag);
    return Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    return null;
  }
}

/**
 * Se o valor for `cursor-safe-storage:v1:…`, descriptografa (Windows).
 * JWT / token opaco em claro são devolvidos como estão.
 */
export async function decodeCursorIdeToken(
  raw: string,
  dbPath: string,
): Promise<{ token: string; encrypted: boolean } | null> {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!trimmed.startsWith(CURSOR_SAFE_STORAGE_PREFIX)) {
    return { token: trimmed, encrypted: false };
  }
  if (process.platform !== 'win32') {
    return null;
  }
  const masterKey = await resolveChromiumMasterKey(dbPath);
  if (!masterKey) return null;
  const payloadB64 = trimmed.slice(CURSOR_SAFE_STORAGE_PREFIX.length);
  const plain = decryptChromiumV10(masterKey, payloadB64);
  if (!plain?.trim()) return null;
  return { token: plain.trim(), encrypted: true };
}

/** Só testes. */
export function __resetCursorSafeStorageCacheForTests(): void {
  cachedMasterKey = undefined;
}
