import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { createPublicCache, STALE_IF_SLOW_MS } from './common/public-cache.js';
import { loadEnv } from './config/env.js';
import { databaseUnavailable, isDatabaseBusy } from './database/errors.js';
import { leasedJob, type JobLeases } from './database/repositories/job-leases.repository.js';
import { configurePasswordHashing, verifyPassword } from './modules/auth/password.js';

// Behaviour when a dependency fails, without a database (ADR-0043): what the client is told when
// the database is unreachable, the readiness probe's time limit, public content served from the
// last good copy, and the proxy-trust setting. The live fault tests are in docs/availability/.

const base = {
  NODE_ENV: 'test',
  DATABASE_URL: 'mysql://user:pass@127.0.0.1:3306/axor_test',
  JWT_ACCESS_SECRET: 'unit-test-secret-that-is-long-enough-123456',
};
const env = loadEnv(base);
type App = Awaited<ReturnType<typeof buildApp>>;
const apps: App[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
  configurePasswordHashing({ concurrency: 0, maxQueue: 0 });
});

const driverError = (code: string, extra: Record<string, unknown> = {}): Error =>
  Object.assign(new Error(`driver said ${code} at secret-host:3306`), { code, ...extra });
/** How Drizzle reports it: the driver error is the `cause` of a "Failed query" error. */
const wrapped = (cause: Error): Error => new Error('Failed query: select 1', { cause });

describe('classifying a database outage', () => {
  it('knows when the statement never reached the database', () => {
    for (const code of ['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'ER_CON_COUNT_ERROR']) {
      expect(databaseUnavailable(wrapped(driverError(code)))).toEqual({ reached: false });
    }
    expect(databaseUnavailable(driverError('X', { errno: 1040 }))).toEqual({ reached: false });
  });

  it('knows when the connection broke and the outcome is unknown', () => {
    for (const code of ['PROTOCOL_CONNECTION_LOST', 'ECONNRESET', 'EPIPE', 'ETIMEDOUT', 'ER_SERVER_SHUTDOWN']) {
      expect(databaseUnavailable(wrapped(driverError(code)))).toEqual({ reached: true });
    }
    expect(databaseUnavailable(new Error("Can't add new command when connection is in closed state"))).toEqual({
      reached: true,
    });
  });

  it('does not mistake ordinary errors, or "busy", for an outage', () => {
    expect(databaseUnavailable(new Error('boom'))).toBeNull();
    expect(databaseUnavailable(driverError('ER_DUP_ENTRY', { errno: 1062 }))).toBeNull();
    expect(databaseUnavailable(null)).toBeNull();
    expect(isDatabaseBusy(driverError('ECONNREFUSED'))).toBe(false);
  });
});

describe('what the client is told when the database is unreachable', () => {
  function appThrowing(error: Error): App {
    const app = buildApp(env, { checkDatabase: async () => {} });
    app.get('/boom', () => Promise.reject(error));
    app.post('/boom', () => Promise.reject(error));
    apps.push(app);
    return app;
  }

  it('a read gets 503 + Retry-After, never a 500, and no internals', async () => {
    const res = await appThrowing(wrapped(driverError('PROTOCOL_CONNECTION_LOST'))).inject({ method: 'GET', url: '/boom' });
    expect(res.statusCode).toBe(503);
    expect(res.headers['retry-after']).toBe('5');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.json<{ error: { code: string } }>().error.code).toBe('SERVICE_UNAVAILABLE');
    expect(res.body).not.toContain('secret-host');
    expect(res.body).not.toContain('select');
  });

  it('a write that never reached the database may be repeated', async () => {
    const res = await appThrowing(wrapped(driverError('ECONNREFUSED'))).inject({ method: 'POST', url: '/boom' });
    expect(res.statusCode).toBe(503);
    expect(res.headers['retry-after']).toBe('5');
  });

  it('a write on a connection that broke midway gets NO Retry-After: its outcome is unknown', async () => {
    const res = await appThrowing(wrapped(driverError('ECONNRESET'))).inject({ method: 'POST', url: '/boom' });
    expect(res.statusCode).toBe(503);
    expect(res.headers['retry-after']).toBeUndefined();
    expect(res.json<{ error: { message: string } }>().error.message).toContain('unknown');
  });

  it('an ordinary bug is still a 500', async () => {
    const res = await appThrowing(new Error('boom')).inject({ method: 'GET', url: '/boom' });
    expect(res.statusCode).toBe(500);
  });
});

describe('readiness probe', () => {
  it('answers 503 within its time limit when the database accepts the query but never answers', async () => {
    const app = buildApp(env, { checkDatabase: () => new Promise<void>(() => {}), readinessTimeoutMs: 50 });
    apps.push(app);
    const started = Date.now();
    const res = await app.inject({ method: 'GET', url: '/api/v1/health/ready' });
    expect(res.statusCode).toBe(503);
    expect(Date.now() - started).toBeLessThan(2000);
    expect(res.headers['retry-after']).toBe('5');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.json()).toEqual({ status: 'unavailable' });
    // Liveness does not depend on the database: restarting the process would not help.
    const live = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(live.statusCode).toBe(200);
    expect(live.headers['cache-control']).toBe('no-store');
  });
});

describe('public content while the database is down', () => {
  function setup(staleIfErrorMs: number) {
    let now = 1_000;
    const staleKeys: string[] = [];
    const cache = createPublicCache(5000, () => now, { staleIfErrorMs, onStale: (key) => staleKeys.push(key) });
    const app = buildApp(env, { checkDatabase: async () => {} });
    apps.push(app);
    const state: { down: boolean; hang?: Promise<void> } = { down: false };
    app.get('/c', (request, reply) =>
      cache.send(request, reply, 'k', async () => {
        if (state.hang !== undefined) await state.hang;
        if (state.down) throw wrapped(driverError('ECONNREFUSED'));
        return { value: 'good' };
      }),
    );
    return { app, cache, state, staleKeys, advance: (ms: number) => (now += ms) };
  }

  it('serves the last good copy, marked stale, then gives up after the limit', async () => {
    const { app, state, staleKeys, advance } = setup(60_000);
    expect((await app.inject({ method: 'GET', url: '/c' })).statusCode).toBe(200);
    state.down = true;
    advance(5001);
    const stale = await app.inject({ method: 'GET', url: '/c' });
    expect(stale.statusCode).toBe(200);
    expect(stale.json()).toEqual({ value: 'good' });
    expect(stale.headers['warning']).toContain('110');
    expect(staleKeys).toEqual(['k']);
    advance(60_000);
    expect((await app.inject({ method: 'GET', url: '/c' })).statusCode).toBe(503);
    // Back up: fresh again, no warning.
    state.down = false;
    const fresh = await app.inject({ method: 'GET', url: '/c' });
    expect(fresh.statusCode).toBe(200);
    expect(fresh.headers['warning']).toBeUndefined();
  });

  it('a read that hangs is answered from the last good copy after a short wait', async () => {
    const { app, state, advance } = setup(60_000);
    await app.inject({ method: 'GET', url: '/c' });
    advance(5001);
    let release!: () => void;
    state.hang = new Promise<void>((resolve) => (release = resolve));
    const started = Date.now();
    const res = await app.inject({ method: 'GET', url: '/c' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['warning']).toContain('110');
    expect(Date.now() - started).toBeGreaterThanOrEqual(STALE_IF_SLOW_MS - 50);
    expect(Date.now() - started).toBeLessThan(STALE_IF_SLOW_MS + 1500);
    release();
  });

  it('never serves a copy that an admin change cleared, and is off when set to 0', async () => {
    const cleared = setup(60_000);
    await cleared.app.inject({ method: 'GET', url: '/c' });
    cleared.cache.clear();
    cleared.state.down = true;
    expect((await cleared.app.inject({ method: 'GET', url: '/c' })).statusCode).toBe(503);

    const off = setup(0);
    await off.app.inject({ method: 'GET', url: '/c' });
    off.state.down = true;
    off.advance(5001);
    expect((await off.app.inject({ method: 'GET', url: '/c' })).statusCode).toBe(503);
  });

  it('keeps Origin in Vary so a shared cache never mixes origins (R4-09)', async () => {
    const { app } = setup(0);
    const res = await app.inject({ method: 'GET', url: '/c' });
    expect(String(res.headers['vary'])).toContain('Origin');
    expect(String(res.headers['vary'])).toContain('Accept-Encoding');
  });
});

describe('TRUST_PROXY', () => {
  it('accepts false, true, a hop count, and address lists; refuses anything else', () => {
    expect(loadEnv(base).TRUST_PROXY).toBe(false);
    expect(loadEnv({ ...base, TRUST_PROXY: 'true' }).TRUST_PROXY).toBe(true);
    expect(loadEnv({ ...base, TRUST_PROXY: '1' }).TRUST_PROXY).toBe(1);
    expect(loadEnv({ ...base, TRUST_PROXY: '127.0.0.1, 10.0.0.0/8' }).TRUST_PROXY).toBe('127.0.0.1,10.0.0.0/8');
    expect(loadEnv({ ...base, TRUST_PROXY: '::1' }).TRUST_PROXY).toBe('::1');
    expect(() => loadEnv({ ...base, TRUST_PROXY: 'yes' })).toThrow();
    expect(() => loadEnv({ ...base, TRUST_PROXY: 'proxy.internal' })).toThrow();
  });

  it('with an address list, a forwarded address from an untrusted peer is ignored (R4-10)', async () => {
    const seen = async (trust: string, remoteAddress: string): Promise<string> => {
      const app = buildApp(loadEnv({ ...base, TRUST_PROXY: trust }), { checkDatabase: async () => {} });
      apps.push(app);
      app.get('/ip', (request) => ({ ip: request.ip }));
      const res = await app.inject({ method: 'GET', url: '/ip', remoteAddress, headers: { 'x-forwarded-for': '203.0.113.9' } });
      return res.json<{ ip: string }>().ip;
    };
    expect(await seen('10.0.0.5', '10.0.0.5')).toBe('203.0.113.9');
    expect(await seen('10.0.0.5', '10.0.0.66')).toBe('10.0.0.66');
    expect(await seen('false', '10.0.0.5')).toBe('10.0.0.5');
    expect(await seen('true', '10.0.0.66')).toBe('203.0.113.9');
    // One proxy in front: the last hop is believed, whatever the client put before it.
    expect(await seen('1', '10.0.0.66')).toBe('203.0.113.9');
  });
});

describe('general rate limit across instances (ADR-0044)', () => {
  const hits = async (instances: string): Promise<number> => {
    const app = buildApp(loadEnv({ ...base, API_INSTANCES: instances }), {
      checkDatabase: async () => {},
      site: { get: async () => ({ content: null, version: 0 }) } as never,
    });
    apps.push(app);
    let allowed = 0;
    for (let i = 0; i < 130; i += 1) {
      const res = await app.inject({ method: 'GET', url: '/api/v1/site/home' });
      if (res.statusCode !== 429) allowed += 1;
    }
    return allowed;
  };

  it('one instance allows the whole limit; each of three allows a third', async () => {
    expect(await hits('1')).toBe(120);
    expect(await hits('3')).toBe(40);
  });
});

describe('small robustness fixes', () => {
  it('a failed dummy hash is not remembered: unknown accounts work again once the queue frees (R4-02)', async () => {
    configurePasswordHashing({ concurrency: 1, maxQueue: 1 });
    const hold = [verifyPassword('not-a-real-hash', 'x'), verifyPassword('not-a-real-hash', 'y')];
    await Promise.allSettled(hold);
    // Queue is free now; an unknown account (null hash) must do its work and answer false, not throw.
    await expect(verifyPassword(null, 'whatever-password')).resolves.toBe(false);
  });

  it('a lease release that fails does not replace the result of the pass (R4-08)', async () => {
    const leases = {
      tryAcquire: async () => true,
      release: async () => {
        throw new Error('database blip');
      },
    } as unknown as JobLeases;
    await expect(leasedJob(leases, 'job', 60_000, async () => 7)()).resolves.toBe(7);
    await expect(
      leasedJob(leases, 'job', 60_000, async () => {
        throw new Error('pass failed');
      })(),
    ).rejects.toThrow('pass failed');
  });
});
