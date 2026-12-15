import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { fetchUrlAttachmentTestables } from './fetch-url-attachment.js';

const { assertSafeHttpUrl, isBlockedHostname, guessName } =
  fetchUrlAttachmentTestables;

describe('fetch-url-attachment SSRF guards', () => {
  it('aceita https público', () => {
    const url = assertSafeHttpUrl('https://example.com/doc.md');
    expect(url.hostname).toBe('example.com');
  });

  it('bloqueia localhost e IPs privados', () => {
    expect(isBlockedHostname('localhost')).toBe(true);
    expect(isBlockedHostname('127.0.0.1')).toBe(true);
    expect(isBlockedHostname('10.0.0.5')).toBe(true);
    expect(isBlockedHostname('192.168.1.1')).toBe(true);
    expect(isBlockedHostname('169.254.169.254')).toBe(true);
    expect(() => assertSafeHttpUrl('http://127.0.0.1/secret')).toThrow(
      BadRequestException,
    );
  });

  it('bloqueia file: e credenciais', () => {
    expect(() => assertSafeHttpUrl('file:///etc/passwd')).toThrow(
      BadRequestException,
    );
    expect(() =>
      assertSafeHttpUrl('https://user:pass@example.com/x'),
    ).toThrow(BadRequestException);
  });

  it('escolhe nome a partir do path', () => {
    const url = new URL('https://example.com/docs/guia.md?x=1');
    expect(guessName(url, 'text/markdown')).toBe('guia.md');
  });
});
