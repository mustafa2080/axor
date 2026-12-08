import { describe, expect, it } from 'vitest';
import { buildApp, NOT_FOUND_MAX_PER_MINUTE } from './app.js';
import { loadEnv } from './config/env.js';
import { HEALTH_MAX_PER_MINUTE } from './modules/health/health.routes.js';

// Routes that need no sign-in must still have a ceiling per address (security review 2026-11,
// findings F-03 and F-04): the health checks (the readiness one reaches the database) and the
// answer for unknown paths (path scanning).
const env = loadEnv({
  NODE_ENV: 'test',
  DATABASE_URL: 'mysql://user:pass@127.0.0.1:3306/axor_test',
  JWT_ACCESS_SECRET: 'unit-test-secret-that-is-long-enough-123456',
});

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
