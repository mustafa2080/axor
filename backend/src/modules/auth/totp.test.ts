import { describe, expect, it } from 'vitest';
import {
  base32Decode,
  base32Encode,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  normalizeRecoveryCode,
  openSecret,
  otpauthUri,
  parseMfaKey,
  sealSecret,
  totpCodeForStep,
  totpStep,
  verifyTotp,
} from './totp.js';

// RFC 6238 appendix B: SHA-1, secret "12345678901234567890". The RFC lists 8 digits; we use the last 6.
const RFC_SECRET = Buffer.from('12345678901234567890');
const RFC_VECTORS: Array<[number, string]> = [
  [59, '287082'],
  [1111111109, '081804'],
  [1111111111, '050471'],
  [1234567890, '005924'],
  [2000000000, '279037'],
];

describe('TOTP (RFC 6238)', () => {
  it.each(RFC_VECTORS)('matches the RFC test vector at t=%i', (seconds, expected) => {
    expect(totpCodeForStep(RFC_SECRET, totpStep(new Date(seconds * 1000)))).toBe(expected);
  });

  it('accepts the current code and one step of drift either side, but not two', () => {
    const at = new Date(1234567890 * 1000);
    const now = totpStep(at);
    for (const step of [now - 1, now, now + 1]) {
      expect(verifyTotp(RFC_SECRET, totpCodeForStep(RFC_SECRET, step), at, null)).toBe(step);
    }
    for (const step of [now - 2, now + 2]) {
      expect(verifyTotp(RFC_SECRET, totpCodeForStep(RFC_SECRET, step), at, null)).toBeNull();
    }
  });

  it('refuses a code whose step was already used, so a code cannot be replayed', () => {
    const at = new Date(1234567890 * 1000);
    const now = totpStep(at);
    const code = totpCodeForStep(RFC_SECRET, now);
    expect(verifyTotp(RFC_SECRET, code, at, null)).toBe(now);
    expect(verifyTotp(RFC_SECRET, code, at, now)).toBeNull();
    // An older step than the last one used is refused too; a newer one still works.
    expect(verifyTotp(RFC_SECRET, totpCodeForStep(RFC_SECRET, now - 1), at, now)).toBeNull();
    expect(verifyTotp(RFC_SECRET, totpCodeForStep(RFC_SECRET, now + 1), at, now)).toBe(now + 1);
  });

  it('ignores spaces and refuses anything that is not six digits', () => {
    const at = new Date(1234567890 * 1000);
    expect(verifyTotp(RFC_SECRET, '005 924', at, null)).not.toBeNull();
    for (const junk of ['', '12345', '1234567', 'abcdef', '00592a', '005924\n0']) {
      expect(verifyTotp(RFC_SECRET, junk, at, null)).toBeNull();
    }
  });

  it('refuses a code made from another secret', () => {
    const at = new Date(1234567890 * 1000);
    const other = generateTotpSecret();
    expect(verifyTotp(other, totpCodeForStep(RFC_SECRET, totpStep(at)), at, null)).toBeNull();
  });
});

describe('base32 and the otpauth link', () => {
  it('round-trips and matches the RFC 4648 vectors', () => {
    expect(base32Encode(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
    expect(base32Decode('MZXW6YTBOI').toString()).toBe('foobar');
    const secret = generateTotpSecret();
    expect(base32Decode(base32Encode(secret)).equals(secret)).toBe(true);
    expect(base32Decode('mzxw 6ytb-oi').toString()).toBe('foobar');
    expect(() => base32Decode('MZXW1')).toThrow();
  });

  it('builds a link authenticator apps accept', () => {
    const uri = otpauthUri(RFC_SECRET, 'owner@axor.test', 'AXOR');
    expect(uri.startsWith('otpauth://totp/AXOR:owner%40axor.test?')).toBe(true);
    expect(uri).toContain(`secret=${base32Encode(RFC_SECRET)}`);
    expect(uri).toContain('issuer=AXOR');
    expect(uri).toContain('digits=6');
    expect(uri).toContain('period=30');
  });
});

describe('secret at rest', () => {
  const key = parseMfaKey('a'.repeat(64));

  it('seals and opens a secret, with a fresh nonce every time', () => {
    const secret = generateTotpSecret();
    const one = sealSecret(secret, key, 'user-1');
    const two = sealSecret(secret, key, 'user-1');
    expect(one).not.toBe(two);
    expect(one).not.toContain(secret.toString('base64url'));
    expect(openSecret(one, key, 'user-1').equals(secret)).toBe(true);
  });

  it('refuses a row copied to another user, a wrong key, or a tampered value', () => {
    const sealed = sealSecret(generateTotpSecret(), key, 'user-1');
    expect(() => openSecret(sealed, key, 'user-2')).toThrow();
    expect(() => openSecret(sealed, parseMfaKey('b'.repeat(64)), 'user-1')).toThrow();
    const parts = sealed.split('.');
    parts[3] = Buffer.from('tampered').toString('base64url');
    expect(() => openSecret(parts.join('.'), key, 'user-1')).toThrow();
    expect(() => openSecret('garbage', key, 'user-1')).toThrow();
  });

  it('accepts a 32-byte key as hex or base64 and rejects any other length', () => {
    expect(parseMfaKey(Buffer.alloc(32, 7).toString('base64')).length).toBe(32);
    expect(parseMfaKey('0f'.repeat(32)).length).toBe(32);
    expect(() => parseMfaKey('short')).toThrow();
    expect(() => parseMfaKey('a'.repeat(62))).toThrow();
  });
});

describe('recovery codes', () => {
  it('makes ten distinct, readable codes that hash the same however they are typed', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
    const [first] = codes as [string];
    expect(normalizeRecoveryCode(` ${first.toLowerCase().replace('-', '')} `)).toBe(first.replace('-', ''));
    expect(hashRecoveryCode(first.toLowerCase())).toBe(hashRecoveryCode(first));
    expect(hashRecoveryCode(first)).not.toContain(first.replace('-', ''));
    expect(hashRecoveryCode(codes[1]!)).not.toBe(hashRecoveryCode(first));
  });
});
