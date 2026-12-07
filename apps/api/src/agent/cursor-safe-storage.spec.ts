import { createCipheriv, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  CURSOR_SAFE_STORAGE_PREFIX,
  decryptChromiumV10,
} from './cursor-safe-storage.js';

function encryptV10(masterKey: Buffer, plaintext: string): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', masterKey, nonce);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([
    Buffer.from('v10', 'utf8'),
    nonce,
    ciphertext,
    tag,
  ]).toString('base64');
}

describe('cursor-safe-storage', () => {
  it('descriptografa blob v10 AES-256-GCM', () => {
    const key = randomBytes(32);
    const plain = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiJhdXRoMHx1c2VyXzEifQ.sig';
    const b64 = encryptV10(key, plain);
    expect(decryptChromiumV10(key, b64)).toBe(plain);
  });

  it('reconhece prefixo cursor-safe-storage', () => {
    expect(CURSOR_SAFE_STORAGE_PREFIX).toBe('cursor-safe-storage:v1:');
  });
});
