import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

// Linked systems configuration (ADR-0063, research D3). Values here are local test values only.
const base = {
  NODE_ENV: 'test',
  DATABASE_URL: 'mysql://axor_app:pw@127.0.0.1:3306/axor_test',
  JWT_ACCESS_SECRET: 'a'.repeat(40),
};
const strongSecret = 'Zq8#vN2$kL5@wR9!pT4%yB7^mC1&xF6*hJ3(';
const prodBase = {
  ...base,
  NODE_ENV: 'production',
  WEB_ORIGIN: 'https://axor.example.org',
  JWT_ACCESS_SECRET: 'Pq7!rS3@tU9#vW2$xY5%zA8^bC1&dE4*fG6(',
  DATABASE_URL: 'mysql://axor_app:pw@db.internal:3306/axor',
};

function errorOf(source: Record<string, string>): string {
  try {
    loadEnv(source);
  } catch (error) {
    return String(error);
  }
  return '';
}

describe('linked systems config', () => {
  it('is empty when LINKED_SYSTEMS is unset', () => {
    expect(loadEnv(base).linkedSystems.size).toBe(0);
  });

  it('reads each listed code with its URL and secret', () => {
    const env = loadEnv({
      ...base,
      LINKED_SYSTEMS: 'caprina, stark',
      SYSTEM_CAPRINA_URL: 'http://localhost:8000',
      SYSTEM_CAPRINA_SECRET: 's'.repeat(32),
      SYSTEM_STARK_URL: 'http://localhost:8001/',
      SYSTEM_STARK_SECRET: 't'.repeat(32),
      SYSTEM_STARK_SECRET_PREVIOUS: 'u'.repeat(32),
    });
    expect([...env.linkedSystems.keys()]).toEqual(['caprina', 'stark']);
    expect(env.linkedSystems.get('caprina')).toEqual({
      code: 'caprina',
      origin: 'http://localhost:8000',
      secret: 's'.repeat(32),
      previousSecret: undefined,
    });
    // The origin is normalised: no path, no trailing slash.
    expect(env.linkedSystems.get('stark')?.origin).toBe('http://localhost:8001');
    expect(env.linkedSystems.get('stark')?.previousSecret).toBe('u'.repeat(32));
  });

  it('defaults the per-system rate limit', () => {
    expect(loadEnv(base).SYSTEM_RATE_LIMIT_PER_MINUTE).toBe(6000);
  });

  it('refuses a listed code without its URL or secret, naming the variable', () => {
    const noUrl = errorOf({ ...base, LINKED_SYSTEMS: 'caprina', SYSTEM_CAPRINA_SECRET: 's'.repeat(32) });
    expect(noUrl).toContain('SYSTEM_CAPRINA_URL');
    const noSecret = errorOf({ ...base, LINKED_SYSTEMS: 'caprina', SYSTEM_CAPRINA_URL: 'http://localhost:8000' });
    expect(noSecret).toContain('SYSTEM_CAPRINA_SECRET');
  });

  it('refuses a short secret and a malformed code', () => {
    const short = errorOf({
      ...base,
      LINKED_SYSTEMS: 'caprina',
      SYSTEM_CAPRINA_URL: 'http://localhost:8000',
      SYSTEM_CAPRINA_SECRET: 'short',
    });
    expect(short).toContain('SYSTEM_CAPRINA_SECRET');
    expect(errorOf({ ...base, LINKED_SYSTEMS: 'Bad-Code!' })).toContain('LINKED_SYSTEMS');
  });

  it('in production refuses http, a guessable secret, and never echoes the secret', () => {
    const http = errorOf({
      ...prodBase,
      LINKED_SYSTEMS: 'caprina',
      SYSTEM_CAPRINA_URL: 'http://caprina.example.org',
      SYSTEM_CAPRINA_SECRET: strongSecret,
    });
    expect(http).toContain('SYSTEM_CAPRINA_URL');

    const weak = 'CHANGE_ME_generate_a_random_value_of_at_least_32_chars';
    const guessable = errorOf({
      ...prodBase,
      LINKED_SYSTEMS: 'caprina',
      SYSTEM_CAPRINA_URL: 'https://caprina.example.org',
      SYSTEM_CAPRINA_SECRET: weak,
    });
    expect(guessable).toContain('SYSTEM_CAPRINA_SECRET');
    expect(guessable).not.toContain(weak);

    const ok = loadEnv({
      ...prodBase,
      LINKED_SYSTEMS: 'caprina',
      SYSTEM_CAPRINA_URL: 'https://caprina.example.org',
      SYSTEM_CAPRINA_SECRET: strongSecret,
    });
    expect(ok.linkedSystems.get('caprina')?.origin).toBe('https://caprina.example.org');
  });
});
