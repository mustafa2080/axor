import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { createPublicCache } from './common/public-cache.js';
import { loadEnv, sharedStateOf } from './config/env.js';
import type { CatalogRepository } from './database/repositories/catalog.repository.js';
import type { SiteSettingsRepository } from './database/repositories/site-settings.repository.js';
import { configurePasswordHashing, hashPassword, passwordHashingLoad, verifyPassword, warmUpPasswordHashing } from './modules/auth/password.js';

// Behaviour under load without a database (ADR-0041, ADR-0042): refusing work at the door,
// the cap on password hashing, readiness while draining, and the public cache with its ETag and
// compression. The database-backed parts are in src/test/*.integration.test.ts.

const base = {
  NODE_ENV: 'test',
  DATABASE_URL: 'mysql://axor_app:pw@127.0.0.1:3306/axor_test',
  JWT_ACCESS_SECRET: 'unit-test-secret-0123456789-abcdefghij',
};
const env = loadEnv(base);
type App = Awaited<ReturnType<typeof buildApp>>;
const apps: App[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
  configurePasswordHashing({ concurrency: 0, maxQueue: 0 });
});

describe('load shedding', () => {
  function appWithSlowRoute(overrides: Record<string, string>) {
    const releases: Array<() => void> = [];
    const app = buildApp(loadEnv({ ...base, ...overrides }), { checkDatabase: async () => {} });
    app.get('/slow', () => new Promise((resolve) => releases.push(() => resolve({ ok: true }))));
    apps.push(app);
    return { app, releases };
  }
  const until = async (condition: () => boolean): Promise<void> => {
    for (let i = 0; i < 200 && !condition(); i += 1) await new Promise((resolve) => setTimeout(resolve, 5));
    expect(condition()).toBe(true);
  };

  it('refuses the request over the limit with 503 + Retry-After, and never interrupts the ones in progress', async () => {
    const { app, releases } = appWithSlowRoute({ MAX_INFLIGHT_REQUESTS: '2' });
    const first = app.inject({ method: 'GET', url: '/slow' });
    const second = app.inject({ method: 'GET', url: '/slow' });
    await until(() => releases.length === 2);
    const refused = await app.inject({ method: 'GET', url: '/slow' });
    expect(refused.statusCode).toBe(503);
    expect(refused.headers['retry-after']).toBe('2');
    expect(refused.headers['cache-control']).toBe('no-store');
    expect(refused.json()).toEqual({
      error: { code: 'SERVICE_BUSY', message: 'The service is busy, please try again shortly' },
    });
    expect(refused.headers['x-request-id']).toBeTruthy();
    for (const release of releases) release();
    expect((await first).statusCode).toBe(200);
    expect((await second).statusCode).toBe(200);
  });

  it('frees the slot when a request finishes, so the next one is served', async () => {
    const { app, releases } = appWithSlowRoute({ MAX_INFLIGHT_REQUESTS: '1' });
    const first = app.inject({ method: 'GET', url: '/slow' });
    await until(() => releases.length === 1);
    expect((await app.inject({ method: 'GET', url: '/slow' })).statusCode).toBe(503);
    releases[0]!();
    await first;
    const next = app.inject({ method: 'GET', url: '/slow' });
    await until(() => releases.length === 2);
    releases[1]!();
    expect((await next).statusCode).toBe(200);
  });

  it('keeps answering health probes while everything else is refused', async () => {
    const { app, releases } = appWithSlowRoute({ MAX_INFLIGHT_REQUESTS: '1' });
    const held = app.inject({ method: 'GET', url: '/slow' });
    await until(() => releases.length === 1);
    expect((await app.inject({ method: 'GET', url: '/api/v1/health' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/v1/health/ready' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/nope' })).statusCode).toBe(503);
    releases[0]!();
    await held;
  });

  it('a refused request and a 404 do not leak slots', async () => {
    const { app } = appWithSlowRoute({ MAX_INFLIGHT_REQUESTS: '3' });
    for (let i = 0; i < 20; i += 1) expect((await app.inject({ method: 'GET', url: '/nope' })).statusCode).toBe(404);
  });

  it('0 turns the limit off', async () => {
    const { app, releases } = appWithSlowRoute({ MAX_INFLIGHT_REQUESTS: '0', MAX_EVENT_LOOP_DELAY_MS: '0' });
    const all = Array.from({ length: 50 }, () => app.inject({ method: 'GET', url: '/slow' }));
    await until(() => releases.length === 50);
    for (const release of releases) release();
    expect((await Promise.all(all)).every((response) => response.statusCode === 200)).toBe(true);
  });
});

describe('readiness while draining', () => {
  it('answers 503 "draining" as soon as shutdown starts, while liveness stays 200', async () => {
    let draining = false;
    const app = buildApp(env, { checkDatabase: async () => {}, isDraining: () => draining });
    apps.push(app);
    expect((await app.inject({ method: 'GET', url: '/api/v1/health/ready' })).statusCode).toBe(200);
    draining = true;
    const ready = await app.inject({ method: 'GET', url: '/api/v1/health/ready' });
    expect(ready.statusCode).toBe(503);
    expect(ready.json()).toEqual({ status: 'draining' });
    expect((await app.inject({ method: 'GET', url: '/api/v1/health' })).statusCode).toBe(200);
  });
});

describe('cap on password hashing', () => {
  it('never runs more hashes at once than the cap, and still finishes all of them', async () => {
    configurePasswordHashing({ concurrency: 2, maxQueue: 0 });
    let peak = 0;
    const watch = setInterval(() => (peak = Math.max(peak, passwordHashingLoad().active)), 1);
    const hashes = await Promise.all(Array.from({ length: 8 }, (_, i) => hashPassword(`password number ${i}`)));
    clearInterval(watch);
    expect(new Set(hashes).size).toBe(8);
    expect(peak).toBeLessThanOrEqual(2);
    expect(passwordHashingLoad()).toEqual({ active: 0, waiting: 0 });
  });

  it('refuses with SERVICE_BUSY once the queue is full, instead of making everyone wait', async () => {
    configurePasswordHashing({ concurrency: 1, maxQueue: 2 });
    const results = await Promise.allSettled(Array.from({ length: 6 }, (_, i) => hashPassword(`password number ${i}`)));
    // One running + two waiting are served; the other three are told to come back.
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(3);
    const refused = results.filter((result) => result.status === 'rejected') as PromiseRejectedResult[];
    expect(refused).toHaveLength(3);
    for (const result of refused) {
      expect(result.reason).toMatchObject({ statusCode: 503, code: 'SERVICE_BUSY', details: { retryAfterSeconds: 2 } });
    }
    expect(passwordHashingLoad()).toEqual({ active: 0, waiting: 0 });
  });

  it('a full queue is "busy", never "wrong password"', async () => {
    const stored = await hashPassword('the right password 42');
    configurePasswordHashing({ concurrency: 1, maxQueue: 1 });
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => verifyPassword(stored, 'the right password 42')),
    );
    for (const result of results) {
      // Either verified (true) or refused as busy. `false` would count as a failed sign-in.
      if (result.status === 'fulfilled') expect(result.value).toBe(true);
      else expect(result.reason).toMatchObject({ code: 'SERVICE_BUSY' });
    }
    expect(results.some((result) => result.status === 'rejected')).toBe(true);
  });

  it('warming up at start-up takes no slot and is not refused by a small queue', async () => {
    configurePasswordHashing({ concurrency: 1, maxQueue: 1 });
    const warming = warmUpPasswordHashing();
    expect(passwordHashingLoad()).toEqual({ active: 0, waiting: 0 });
    await warming;
    expect(await hashPassword('any password 123')).toMatch(/^\$argon2id\$/);
  });

  it('keeps the cost of a hash exactly as it was (the cap is not a weaker hash)', async () => {
    configurePasswordHashing({ concurrency: 1, maxQueue: 1 });
    expect(await hashPassword('any password 123')).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  });

  it('the 503 reaches the client with Retry-After through the error handler', async () => {
    const app = buildApp(env, { checkDatabase: async () => {} });
    apps.push(app);
    configurePasswordHashing({ concurrency: 1, maxQueue: 1 });
    app.get('/hash', async () => ({ hash: (await hashPassword('some password 1')).length }));
    const responses = await Promise.all(Array.from({ length: 5 }, () => app.inject({ method: 'GET', url: '/hash' })));
    const busy = responses.filter((response) => response.statusCode === 503);
    expect(busy.length).toBeGreaterThan(0);
    expect(busy[0]!.headers['retry-after']).toBe('2');
    expect(busy[0]!.json<{ error: { code: string } }>().error.code).toBe('SERVICE_BUSY');
    expect(responses.filter((response) => response.statusCode === 200).length).toBeGreaterThanOrEqual(2);
  });
});

describe('public cache', () => {
  function appWithCatalog(ttl: string) {
    const calls = { products: 0, plans: 0, site: 0 };
    let name = 'STARK '.repeat(200);
    const catalog = {
      listProducts: async () => {
        calls.products += 1;
        await new Promise((resolve) => setTimeout(resolve, 10));
        return [{ code: 'stark', name, status: 'available', activities: [] }];
      },
      listPlans: async (productCode: string) => {
        calls.plans += 1;
        return productCode === 'stark' ? [] : null;
      },
    } as unknown as CatalogRepository;
    const site = {
      get: async () => {
        calls.site += 1;
        return { content: null, version: 0 };
      },
    } as unknown as SiteSettingsRepository;
    const app = buildApp(loadEnv({ ...base, PUBLIC_CACHE_TTL_MS: ttl }), { checkDatabase: async () => {}, catalog, site });
    apps.push(app);
    return { app, calls, rename: (next: string) => (name = next) };
  }
  const get = (app: App, url: string, headers: Record<string, string> = {}) =>
    app.inject({ method: 'GET', url: `/api/v1${url}`, headers });

  it('reads the database once for many requests, including many at the same moment', async () => {
    const { app, calls } = appWithCatalog('5000');
    const burst = await Promise.all(Array.from({ length: 25 }, () => get(app, '/catalog/products')));
    expect(burst.every((response) => response.statusCode === 200)).toBe(true);
    for (let i = 0; i < 10; i += 1) await get(app, '/catalog/products');
    expect(calls.products).toBe(1);
    expect(burst[0]!.json<{ data: Array<{ code: string }> }>().data[0]!.code).toBe('stark');
  });

  it('sends an ETag, answers 304 to If-None-Match, and keeps Cache-Control on both', async () => {
    const { app } = appWithCatalog('5000');
    const first = await get(app, '/catalog/products');
    const etag = String(first.headers.etag);
    expect(etag).toMatch(/^"[\w-]{20,}"$/);
    expect(first.headers['cache-control']).toBe('public, max-age=60');
    const again = await get(app, '/catalog/products', { 'if-none-match': etag });
    expect(again.statusCode).toBe(304);
    expect(again.body).toBe('');
    expect(again.headers['cache-control']).toBe('public, max-age=60');
    expect(again.headers.etag).toBe(etag);
    expect((await get(app, '/catalog/products', { 'if-none-match': `W/${etag}, "other"` })).statusCode).toBe(304);
    expect((await get(app, '/catalog/products', { 'if-none-match': '"something else"' })).statusCode).toBe(200);
  });

  it('compresses with brotli or gzip when the client accepts it, and the content is identical', async () => {
    const { app } = appWithCatalog('5000');
    const plain = await get(app, '/catalog/products');
    expect(plain.headers['content-encoding']).toBeUndefined();
    expect(plain.headers.vary).toContain('Accept-Encoding');
    const gzip = await get(app, '/catalog/products', { 'accept-encoding': 'gzip, deflate' });
    expect(gzip.headers['content-encoding']).toBe('gzip');
    expect(gunzipSync(gzip.rawPayload).toString('utf8')).toBe(plain.body);
    const brotli = await get(app, '/catalog/products', { 'accept-encoding': 'gzip, deflate, br' });
    expect(brotli.headers['content-encoding']).toBe('br');
    expect(brotliDecompressSync(brotli.rawPayload).toString('utf8')).toBe(plain.body);
    expect(brotli.rawPayload.length).toBeLessThan(plain.rawPayload.length / 4);
    expect(brotli.headers['content-type']).toBe('application/json; charset=utf-8');
    // "br;q=0" is a refusal.
    const refused = await get(app, '/catalog/products', { 'accept-encoding': 'br;q=0, gzip;q=0' });
    expect(refused.headers['content-encoding']).toBeUndefined();
    // A tiny answer is not worth compressing.
    const small = await get(app, '/site/home', { 'accept-encoding': 'gzip, br' });
    expect(small.headers['content-encoding']).toBeUndefined();
    expect(small.json()).toEqual({ data: { content: null, version: 0 } });
  });

  it('does not cache "not found", so made-up product codes cannot fill the memory', async () => {
    const { app, calls } = appWithCatalog('5000');
    for (let i = 0; i < 5; i += 1) expect((await get(app, `/catalog/products/nope-${i}/plans`)).statusCode).toBe(404);
    expect((await get(app, '/catalog/products/nope-0/plans')).statusCode).toBe(404);
    expect(calls.plans).toBe(6);
    await get(app, '/catalog/products/stark/plans');
    await get(app, '/catalog/products/stark/plans');
    expect(calls.plans).toBe(7);
  });

  it('with TTL 0 every request reads the database, and ETag still works', async () => {
    const { app, calls } = appWithCatalog('0');
    const first = await get(app, '/catalog/products');
    await get(app, '/catalog/products');
    expect(calls.products).toBe(2);
    expect((await get(app, '/catalog/products', { 'if-none-match': String(first.headers.etag) })).statusCode).toBe(304);
  });

  it('expires after the TTL, is cleared on demand, and a read that started before a clear is not kept', async () => {
    let now = 1_000;
    const cache = createPublicCache(5000, () => now);
    const app = buildApp(env, { checkDatabase: async () => {} });
    apps.push(app);
    let value = 'one';
    let loads = 0;
    let hold: Promise<void> | undefined;
    app.get('/c', (request, reply) =>
      cache.send(request, reply, 'k', async () => {
        loads += 1;
        const mine = value;
        if (hold !== undefined) await hold;
        return { value: mine };
      }),
    );
    const read = async () => (await app.inject({ method: 'GET', url: '/c' })).json<{ value: string }>().value;
    expect(await read()).toBe('one');
    value = 'two';
    expect(await read()).toBe('one');
    now += 5001;
    expect(await read()).toBe('two');
    value = 'three';
    cache.clear();
    expect(await read()).toBe('three');
    expect(loads).toBe(3);
    // A slow read of the OLD value is in flight when an admin change clears the cache.
    cache.clear();
    let release!: () => void;
    hold = new Promise((resolve) => (release = resolve));
    const stale = read();
    await new Promise((resolve) => setTimeout(resolve, 20));
    value = 'four';
    cache.clear();
    hold = undefined;
    expect(await read()).toBe('four');
    release();
    expect(await stale).toBe('three');
    expect(await read()).toBe('four');
    expect(cache.size()).toBe(1);
  });
});

describe('environment', () => {
  it('shared state defaults to the database in production and to memory elsewhere, and can be set', () => {
    expect(sharedStateOf({ NODE_ENV: 'production', SHARED_STATE: undefined })).toBe('database');
    expect(sharedStateOf({ NODE_ENV: 'development', SHARED_STATE: undefined })).toBe('memory');
    expect(sharedStateOf({ NODE_ENV: 'production', SHARED_STATE: 'memory' })).toBe('memory');
    expect(loadEnv({ ...base, SHARED_STATE: 'database' }).SHARED_STATE).toBe('database');
    expect(loadEnv({ ...base, SHARED_STATE: '' }).SHARED_STATE).toBeUndefined();
    expect(() => loadEnv({ ...base, SHARED_STATE: 'redis' })).toThrow();
  });

  it('has safe defaults for the new limits', () => {
    expect(env).toMatchObject({
      DB_POOL_QUEUE_LIMIT: 500,
      PASSWORD_HASH_CONCURRENCY: 0,
      PASSWORD_HASH_MAX_QUEUE: 64,
      MAX_INFLIGHT_REQUESTS: 1000,
      MAX_EVENT_LOOP_DELAY_MS: 1000,
      PUBLIC_CACHE_TTL_MS: 5000,
      SHUTDOWN_DRAIN_DELAY_MS: 0,
      SHUTDOWN_TIMEOUT_MS: 25_000,
    });
  });
});
