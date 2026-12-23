import { describe, expect, it } from 'vitest';
import { buildApp, NOT_FOUND_MAX_PER_MINUTE } from './app.js';
import { loadEnv } from './config/env.js';
import { HEALTH_MAX_PER_MINUTE } from './modules/health/health.routes.js';
import { unauthorized } from './common/errors.js';
import type { AuthService } from './modules/auth/auth.service.js';
import type { CompanyProfileRepository } from './database/repositories/company-profile.repository.js';

// Routes that need no sign-in must still have a ceiling per address (security review 2026-11,
// findings F-03 and F-04): the health checks (the readiness one reaches the database) and the
// answer for unknown paths (path scanning).
const baseEnv = {
  NODE_ENV: 'test',
  DATABASE_URL: 'mysql://user:pass@127.0.0.1:3306/axor_test',
  JWT_ACCESS_SECRET: 'unit-test-secret-that-is-long-enough-123456',
};
const env = loadEnv(baseEnv);

async function hit(app: ReturnType<typeof buildApp>, url: string, times: number, ip: string) {
  let last = await app.inject({ method: 'GET', url, remoteAddress: ip });
  for (let i = 1; i < times; i += 1) {
    last = await app.inject({ method: 'GET', url, remoteAddress: ip });
  }
  return last;
}

describe('rate limits on routes without sign-in', () => {
  it('limits unknown paths per address and answers 429 in the unified error shape', async () => {
    const app = buildApp(env, { checkDatabase: async () => {} });
    const allowed = await hit(app, '/api/v1/nope', NOT_FOUND_MAX_PER_MINUTE, '10.1.1.1');
    expect(allowed.statusCode).toBe(404);
    const blocked = await app.inject({ method: 'GET', url: '/api/v1/other', remoteAddress: '10.1.1.1' });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json<{ error: { code: string } }>().error.code).toBe('TOO_MANY_REQUESTS');
    expect(blocked.headers['retry-after']).toBeDefined();
    // Another address is not affected.
    const other = await app.inject({ method: 'GET', url: '/api/v1/nope', remoteAddress: '10.1.1.2' });
    expect(other.statusCode).toBe(404);
    await app.close();
  });

  it('limits the health checks per address, and stops reaching the database once over', async () => {
    let pings = 0;
    const app = buildApp(env, {
      checkDatabase: async () => {
        pings += 1;
      },
    });
    const allowed = await hit(app, '/api/v1/health/ready', HEALTH_MAX_PER_MINUTE, '10.2.2.2');
    expect(allowed.statusCode).toBe(200);
    const before = pings;
    const blocked = await app.inject({ method: 'GET', url: '/api/v1/health/ready', remoteAddress: '10.2.2.2' });
    expect(blocked.statusCode).toBe(429);
    expect(pings).toBe(before);
    const other = await app.inject({ method: 'GET', url: '/api/v1/health', remoteAddress: '10.2.2.3' });
    expect(other.statusCode).toBe(200);
    await app.close();
  });
});

// Signed-in route groups count per user, with one per-address office ceiling (ADR-0062).
// The auth service is a stub: token `t-<n>` is user `u-<n>`, anything else is not a genuine token.
const ORIGIN = new URL(env.WEB_ORIGIN).origin;
const userOf = (token: string) => /^t-(\d+)$/.exec(token)?.[1];

function signedInApp(settings: Record<string, string> = {}) {
  const auth = {
    verifiedUserId: async (token: string) => {
      const n = userOf(token);
      return n === undefined ? null : `u-${n}`;
    },
    authenticate: async (token: string) => {
      const n = userOf(token);
      if (n === undefined) throw unauthorized();
      return {
        principal: { kind: 'tenant', userId: `u-${n}`, tenantId: 'tenant-1', role: 'owner' },
        email: `u${n}@example.test`,
        fullName: null,
        emailVerified: true,
        mustChangePassword: false,
      };
    },
    signIn: async () => {
      throw unauthorized('Invalid email or password');
    },
  };
  const companyProfile = { getOwn: async () => ({ name: 'Example' }) };
  return buildApp(loadEnv({ ...baseEnv, ...settings }), {
    checkDatabase: async () => {},
    auth: auth as unknown as AuthService,
    companyProfile: companyProfile as unknown as CompanyProfileRepository,
  });
}

type App = ReturnType<typeof buildApp>;
const get = (app: App, url: string, ip: string, token?: string) =>
  app.inject({
    method: 'GET',
    url,
    remoteAddress: ip,
    headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
  });
const login = (app: App, ip: string, token?: string) =>
  app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    remoteAddress: ip,
    headers: { origin: ORIGIN, ...(token === undefined ? {} : { authorization: `Bearer ${token}` }) },
    payload: { email: 'someone@example.test', password: 'not-the-password' },
  });

async function statuses(times: number, send: (i: number) => Promise<{ statusCode: number }>) {
  const codes: number[] = [];
  for (let i = 0; i < times; i += 1) codes.push((await send(i)).statusCode);
  return codes;
}

describe('rate limits on signed-in route groups (per user, ADR-0062)', () => {
  it('gives each user their own allowance on a shared address, with the same 429', async () => {
    const app = signedInApp();
    const a = await statuses(60, () => get(app, '/api/v1/company/profile', '10.3.3.3', 't-1'));
    expect(a.every((code) => code === 200)).toBe(true);
    const blocked = await get(app, '/api/v1/company/profile', '10.3.3.3', 't-1');
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json<{ error: { code: string } }>().error.code).toBe('TOO_MANY_REQUESTS');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect((await get(app, '/api/v1/company/profile', '10.3.3.3', 't-2')).statusCode).toBe(200);
    await app.close();
  });

  it('serves an office of 245 people behind one address without refusing anybody', async () => {
    const app = signedInApp();
    let refused = 0;
    for (let round = 0; round < 20; round += 1) {
      for (let user = 1; user <= 245; user += 1) {
        const res = await get(app, '/api/v1/company/profile', '10.4.4.4', `t-${user}`);
        if (res.statusCode === 429) refused += 1;
      }
    }
    expect(refused).toBe(0);
    await app.close();
  });

  it('limits one session whatever addresses it comes from', async () => {
    const app = signedInApp();
    const codes = await statuses(61, (i) => get(app, '/api/v1/company/profile', `10.5.5.${i % 3}`, 't-7'));
    expect(codes.slice(0, 60).every((code) => code === 200)).toBe(true);
    expect(codes[60]).toBe(429);
    await app.close();
  });

  it('caps all signed-in requests from one address with the office ceiling', async () => {
    const app = signedInApp({ RATE_LIMIT_OFFICE_PER_MINUTE: '100' });
    const codes = await statuses(101, (i) => get(app, '/api/v1/company/profile', '10.6.6.6', `t-${i + 1}`));
    expect(codes.slice(0, 100).every((code) => code === 200)).toBe(true);
    expect(codes[100]).toBe(429);
    // Another address is not affected.
    expect((await get(app, '/api/v1/company/profile', '10.6.6.7', 't-500')).statusCode).toBe(200);
    await app.close();
  });

  it('counts a forged or expired token against its address, never as a user', async () => {
    // The stub's verifiedUserId answers null for both, as accessTokens.verify does.
    const app = signedInApp();
    const codes = await statuses(61, (i) =>
      get(app, '/api/v1/company/profile', '10.7.7.7', i % 2 === 0 ? 'forged' : `expired-${i}`),
    );
    expect(codes.slice(0, 60).every((code) => code === 401)).toBe(true);
    expect(codes[60]).toBe(429);
    await app.close();
  });

  it('counts the signed-in auth routes per user', async () => {
    const app = signedInApp();
    const codes = await statuses(31, () => get(app, '/api/v1/auth/me', '10.8.8.8', 't-1'));
    expect(codes.slice(0, 30).every((code) => code === 200)).toBe(true);
    expect(codes[30]).toBe(429);
    expect((await get(app, '/api/v1/auth/me', '10.8.8.8', 't-2')).statusCode).toBe(200);
    await app.close();
  });

  it('keeps public routes per address even with a valid token', async () => {
    const app = signedInApp();
    await statuses(HEALTH_MAX_PER_MINUTE, (i) => get(app, '/api/v1/health', '10.9.9.9', `t-${i + 1}`));
    expect((await get(app, '/api/v1/health', '10.9.9.9', 't-999')).statusCode).toBe(429);
    await app.close();
  });
});

describe('rate limits on the pre-session auth routes (per address, ADR-0062)', () => {
  it('lets 300 sign-ins from one address through by default, then refuses', async () => {
    const app = signedInApp();
    const codes = await statuses(300, () => login(app, '10.10.10.10'));
    expect(codes.filter((code) => code === 429)).toHaveLength(0);
    expect((await login(app, '10.10.10.10')).statusCode).toBe(429);
    await app.close();
  });

  it('follows AUTH_RATE_LIMIT_PER_MINUTE, and a valid token does not buy more attempts', async () => {
    const app = signedInApp({ AUTH_RATE_LIMIT_PER_MINUTE: '50' });
    const codes = await statuses(51, (i) => login(app, '10.11.11.11', `t-${i + 1}`));
    expect(codes.slice(0, 50).every((code) => code === 401)).toBe(true);
    expect(codes[50]).toBe(429);
    await app.close();
  });
});
