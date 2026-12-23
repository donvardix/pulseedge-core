import { describe, expect, it } from 'vitest';
import {
  constantTimeEqual,
  generatePublicId,
  generateRandomHex,
  hashPassword,
  signSessionToken,
  signVisitorHint,
  verifyPassword,
  verifySessionToken,
  verifyVisitorHint,
} from './crypto';

describe('crypto helpers', () => {
  it('hashes and verifies passwords with PBKDF2-SHA256', async () => {
    const encoded = await hashPassword('s3cur3-passphrase');
    expect(encoded.startsWith('pbkdf2_sha256$100000$')).toBe(true);
    await expect(verifyPassword('s3cur3-passphrase', encoded)).resolves.toBe(true);
    await expect(verifyPassword('wrong-password', encoded)).resolves.toBe(false);
    await expect(verifyPassword('s3cur3-passphrase', 'invalid-format')).resolves.toBe(false);
  });

  it('signs and verifies HMAC-SHA256 session tokens and rejects tampering or expiry', async () => {
    const secret = generateRandomHex(32);
    const nowSec = 1_700_000_000;
    const token = await signSessionToken(
      { sub: 'admin', iat: nowSec, exp: nowSec + 3600 },
      secret,
    );

    const valid = await verifySessionToken(token, secret, nowSec * 1000);
    expect(valid).toEqual({ sub: 'admin', iat: nowSec, exp: nowSec + 3600 });

    // Expired
    const expired = await verifySessionToken(token, secret, (nowSec + 3601) * 1000);
    expect(expired).toBeNull();

    // Wrong secret
    const wrongSecret = await verifySessionToken(token, generateRandomHex(32), nowSec * 1000);
    expect(wrongSecret).toBeNull();

    // Tampered payload
    const [h, p, s] = token.split('.');
    const tampered = `${h}.${p.slice(0, -1)}${p.endsWith('a') ? 'b' : 'a'}.${s}`;
    await expect(verifySessionToken(tampered, secret, nowSec * 1000)).resolves.toBeNull();
  });

  it('generates prefixed public IDs and performs constant-time comparisons', () => {
    const id = generatePublicId('pe_', 3);
    expect(id).toMatch(/^pe_[0-9a-f]{6}$/);

    const a = new Uint8Array([1, 2, 3]);
    const b = new Uint8Array([1, 2, 3]);
    const c = new Uint8Array([1, 2, 4]);
    const d = new Uint8Array([1, 2]);
    expect(constantTimeEqual(a, b)).toBe(true);
    expect(constantTimeEqual(a, c)).toBe(false);
    expect(constantTimeEqual(a, d)).toBe(false);
  });

  it('signs and verifies visitor hint cookies and rejects tampering', async () => {
    const secret = generateRandomHex(32);
    const token = await signVisitorHint({ v: 'abc123def456', e: 1700000000 }, secret);
    await expect(verifyVisitorHint(token, secret)).resolves.toEqual({
      v: 'abc123def456',
      e: 1700000000,
    });
    await expect(verifyVisitorHint(token, 'wrong-secret')).resolves.toBeNull();
    const tampered = `${token.slice(0, -1)}${token.endsWith('a') ? 'b' : 'a'}`;
    await expect(verifyVisitorHint(tampered, secret)).resolves.toBeNull();

    // Flipping non-padding trailing bits on an HMAC signature must be rejected (canonical base64url)
    const [body, sig] = token.split('.');
    const b64Alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const lastIdx = b64Alphabet.indexOf(sig.at(-1)!);
    const nonCanonicalSig = `${sig.slice(0, -1)}${b64Alphabet[(lastIdx + 2) % 64]}`;
    await expect(verifyVisitorHint(`${body}.${nonCanonicalSig}`, secret)).resolves.toBeNull();
  });
});
