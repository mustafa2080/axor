import { describe, expect, it } from 'vitest';
import type { LinkedSystem } from '../../config/env.js';
import { signRequest, verifyRequestSignature } from './request-signature.js';

// The same vector is pinned in CAPRINA's axorClient.test.ts, so both sides agree on the algorithm
// (research D2): hex HMAC-SHA256 over `timestamp \n METHOD \n path?query \n sha256hex(body)`.
const VECTOR_SECRET = 'test-vector-secret-0123456789abcdef';
const VECTOR_TS = '1797300000';
const EXCHANGE_PATH = '/api/v1/integrations/caprina/sign-in/exchange';
const EXCHANGE_BODY = '{"code":"abc"}';
const EXCHANGE_SIGNATURE = '825f9a5a0ce169e35d766f8f9e1521831e53d1af49ccdb032d3b793d127fb2ee';
const STATE_SIGNATURE = '75a51a5ef46dbd74ea4a700219e541de9bdd47e8eac6162756428db8a32064ed';

const caprina: LinkedSystem = {
  code: 'caprina',
  origin: 'http://localhost:8000',
  secret: VECTOR_SECRET,
  previousSecret: undefined,
};
const NOW = new Date(Number(VECTOR_TS) * 1000);

function input(overrides: Partial<Parameters<typeof verifyRequestSignature>[0]> = {}) {
  return {
    system: caprina,
    routeCode: 'caprina',
    systemHeader: 'caprina',
    timestamp: VECTOR_TS,
    signature: EXCHANGE_SIGNATURE,
    method: 'POST',
    url: EXCHANGE_PATH,
    rawBody: EXCHANGE_BODY,
    now: NOW,
    ...overrides,
  };
}

describe('linked system request signature', () => {
  it('matches the pinned test vectors', () => {
    expect(signRequest(VECTOR_SECRET, VECTOR_TS, 'POST', EXCHANGE_PATH, EXCHANGE_BODY)).toBe(EXCHANGE_SIGNATURE);
    expect(signRequest(VECTOR_SECRET, VECTOR_TS, 'GET', '/api/v1/integrations/caprina/tenants/42', '')).toBe(
      STATE_SIGNATURE,
    );
  });

  it('accepts a valid signature, also 299 s either way', () => {
    expect(verifyRequestSignature(input())).toBe(true);
    expect(verifyRequestSignature(input({ now: new Date(NOW.getTime() + 299_000) }))).toBe(true);
    expect(verifyRequestSignature(input({ now: new Date(NOW.getTime() - 299_000) }))).toBe(true);
  });

  it('refuses any change to the signed request', () => {
    expect(verifyRequestSignature(input({ rawBody: '{"code":"abd"}' }))).toBe(false);
    expect(verifyRequestSignature(input({ url: `${EXCHANGE_PATH}?x=1` }))).toBe(false);
    expect(verifyRequestSignature(input({ method: 'PUT' }))).toBe(false);
    expect(verifyRequestSignature(input({ timestamp: String(Number(VECTOR_TS) + 1) }))).toBe(false);
  });

  it('refuses a timestamp more than 300 s away, or not a number', () => {
    expect(verifyRequestSignature(input({ now: new Date(NOW.getTime() + 301_000) }))).toBe(false);
    expect(verifyRequestSignature(input({ now: new Date(NOW.getTime() - 301_000) }))).toBe(false);
    expect(verifyRequestSignature(input({ timestamp: '17973e5' }))).toBe(false);
    expect(verifyRequestSignature(input({ timestamp: undefined }))).toBe(false);
  });

  it('refuses a missing, empty or malformed signature', () => {
    expect(verifyRequestSignature(input({ signature: undefined }))).toBe(false);
    expect(verifyRequestSignature(input({ signature: '' }))).toBe(false);
    expect(verifyRequestSignature(input({ signature: EXCHANGE_SIGNATURE.toUpperCase() }))).toBe(false);
    expect(verifyRequestSignature(input({ signature: EXCHANGE_SIGNATURE.slice(0, 62) }))).toBe(false);
  });

  it('refuses an unknown system, or a header that does not match the route', () => {
    expect(verifyRequestSignature(input({ system: undefined }))).toBe(false);
    expect(verifyRequestSignature(input({ systemHeader: 'stark' }))).toBe(false);
    expect(verifyRequestSignature(input({ routeCode: 'stark' }))).toBe(false);
    expect(verifyRequestSignature(input({ systemHeader: undefined }))).toBe(false);
  });

  it('accepts the previous secret only while it is configured', () => {
    const rotated: LinkedSystem = { ...caprina, secret: 'n'.repeat(40), previousSecret: VECTOR_SECRET };
    expect(verifyRequestSignature(input({ system: rotated }))).toBe(true);
    expect(verifyRequestSignature(input({ system: { ...rotated, previousSecret: undefined } }))).toBe(false);
  });
});
