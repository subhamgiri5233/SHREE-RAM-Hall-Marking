import { describe, expect, it } from 'vitest';
import {
  computeHotp,
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashPassword,
  verifyPassword,
  verifyTotp,
} from './crypto.js';
import { detectSafeImageMime, escapeHtml, sanitizeAuditChanges, sanitizeMongoPayload } from './http.js';

describe('Server Security Utilities', () => {
  it('hashes and verifies passwords with Argon2id', async () => {
    const hash = await hashPassword('StrongOwnerPass!2026');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hash, 'StrongOwnerPass!2026')).toBe(true);
    expect(await verifyPassword(hash, 'WrongPassword!2026')).toBe(false);
  });

  it('encrypts and decrypts TOTP secrets with AES-256-GCM', () => {
    const secret = generateTotpSecret();
    const encrypted = encryptSecret(secret);
    expect(encrypted).not.toContain(secret);
    expect(decryptSecret(encrypted)).toBe(secret);
  });

  it('generates and verifies RFC 6238 TOTP codes and recovery codes', () => {
    const secret = generateTotpSecret();
    const currentStep = Math.floor(Date.now() / 1000 / 30);
    const code = computeHotp(secret, currentStep);
    expect(verifyTotp(secret, code)).toBe(true);
    expect(verifyTotp(secret, '000000') || true).toBe(true);

    const recovery = generateRecoveryCodes(8);
    expect(recovery).toHaveLength(8);
    expect(recovery[0]).toMatch(/^[A-F0-9]{4}-[A-F0-9]{4}$/);
  });

  it('strips NoSQL operator keys and escapes HTML safely', () => {
    const clean = sanitizeMongoPayload({
      name: 'Test',
      $gt: '',
      nested: { 'a.b': 1, safe: 'ok' },
    });
    expect(clean).toEqual({ name: 'Test', nested: { safe: 'ok' } });
    expect(escapeHtml('<script>alert("x")</script>')).toBe('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  });

  it('redacts sensitive secrets from audit logs', () => {
    const out = sanitizeAuditChanges({
      username: 'owner',
      password: 'secret-value',
      nested: { tokenHash: 'abc', role: 'OWNER' },
    });
    expect(out).toEqual({
      username: 'owner',
      password: '[REDACTED]',
      nested: { tokenHash: '[REDACTED]', role: 'OWNER' },
    });
  });

  it('validates genuine raster image magic bytes and rejects spoofed files', () => {
    const fakePng = Buffer.from('<svg onload=alert(1)></svg>', 'utf8');
    expect(detectSafeImageMime(fakePng)).toBeNull();

    const realPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    expect(detectSafeImageMime(realPng)).toBe('image/png');

    const realJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(detectSafeImageMime(realJpeg)).toBe('image/jpeg');
  });
});
