import { describe, expect, it } from 'vitest';
import {
  DEFAULT_API_HOST,
  isOriginAllowed,
  resolveAllowedCorsOrigins,
  resolveApiHost,
} from './http-security.js';

describe('http-security', () => {
  it('defaults API host to loopback 127.0.0.1', () => {
    expect(resolveApiHost({})).toBe(DEFAULT_API_HOST);
    expect(resolveApiHost({ API_HOST: '   ' })).toBe('127.0.0.1');
    expect(resolveApiHost({ API_HOST: '::1' })).toBe('::1');
  });

  it('allows local desk and web origins by default and rejects external sites', () => {
    const env: NodeJS.ProcessEnv = {};
    expect(isOriginAllowed(undefined, env)).toBe(true);
    expect(isOriginAllowed('http://127.0.0.1:5173', env)).toBe(true);
    expect(isOriginAllowed('http://localhost:5173', env)).toBe(true);
    expect(isOriginAllowed('http://127.0.0.1:3000', env)).toBe(true);
    expect(isOriginAllowed('https://evil.example', env)).toBe(false);
    expect(isOriginAllowed('http://192.168.1.50:5173', env)).toBe(false);
  });

  it('rejects null/file origins unless API_ALLOW_NULL_ORIGIN=1', () => {
    expect(isOriginAllowed('null', {})).toBe(false);
    expect(isOriginAllowed('file://', {})).toBe(false);
    expect(isOriginAllowed('null', { API_ALLOW_NULL_ORIGIN: '1' })).toBe(true);
    expect(isOriginAllowed('file://', { API_ALLOW_NULL_ORIGIN: 'true' })).toBe(
      true,
    );
  });

  it('parses custom API_CORS_ORIGINS and ignores wildcards', () => {
    const env: NodeJS.ProcessEnv = {
      API_CORS_ORIGINS: '*, http://127.0.0.1:5174/, invalid-origin',
    };
    const origins = resolveAllowedCorsOrigins(env);
    expect(Array.from(origins)).toEqual(['http://127.0.0.1:5174']);
    expect(isOriginAllowed('http://127.0.0.1:5174', env)).toBe(true);
    expect(isOriginAllowed('http://127.0.0.1:5173', env)).toBe(false);
    expect(isOriginAllowed('https://evil.example', env)).toBe(false);
  });
});
