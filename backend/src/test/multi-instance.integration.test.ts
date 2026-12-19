import { sql } from 'drizzle-orm';
import type { RowDataPacket } from 'mysql2';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { uuidv7 } from '../common/id.js';
import { loadEnv } from '../config/env.js';
import { createDatabase } from '../database/client.js';
import { runMigrations } from '../database/migrate.js';
import {
  createJobLeases,
  LEASE_HOLDER_MAX_LENGTH,
  leaseHolder,
  leasedJob,
} from '../database/repositories/job-leases.repository.js';
import {
  COUNTER_PURGE,
  createDatabaseThrottle,
  createSharedCountersRepository,
  databaseRateLimitStore,
} from '../database/repositories/shared-counters.repository.js';
import * as schema from '../database/schema/index.js';
import { createAccessTokenService } from '../modules/auth/access-token.js';
import { createAuthService } from '../modules/auth/auth.service.js';
import { hashPassword } from '../modules/auth/password.js';
import { purgeExpiredSessions } from '../modules/auth/session-purge.js';
import { truncateDomainTables } from './db-helpers.js';

// Two API instances on one database (ADR-0040). Each `instance()` below is a full application with
// its OWN auth service and its own memory, exactly like two processes behind a load balancer; the
// only thing they share is MariaDB (axor_test). The same checks run against two real processes in
// scripts/two-instance-check.mjs.
// These tests were written for the old per-address auth allowance of 30 a minute (ADR-0062 made it
// AUTH_RATE_LIMIT_PER_MINUTE, default 300); keeping 30 keeps them testing the same ceiling.
const env = loadEnv({ ...process.env, AUTH_RATE_LIMIT_PER_MINUTE: '30' });
const database = createDatabase(env.DATABASE_URL);
const { db } = database;
const ORIGIN = new URL(env.WEB_ORIGIN).origin;
const PASSWORD = 'correct horse battery staple 42';

const accessTokens = createAccessTokenService({
  secret: env.JWT_ACCESS_SECRET,
  ttlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
  issuer: 'axor-api',
  audience: 'axor-web',
});
type App = Awaited<ReturnType<typeof buildApp>>;
const open: Array<{ app: App; auth: ReturnType<typeof createAuthService> }> = [];

async function instance(shared: boolean): Promise<App> {
  const auth = createAuthService({
    db,
    accessTokens,
    refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
    ...(shared && { throttles: (name, options) => createDatabaseThrottle(db, name, options) }),
  });
  const app = buildApp(env, {
    checkDatabase: () => database.ping(),
    auth,
    ...(shared && { authRateLimitStore: databaseRateLimitStore(db, 'rate:auth') }),
  });
  await app.ready();
  open.push({ app, auth });
  return app;
}

const login = (app: App, password: string, ip = '203.0.113.9', email = 'owner@alpha.test') =>
  app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    remoteAddress: ip,
    headers: { origin: ORIGIN },
    payload: { email, password },
  });

async function counters(): Promise<Array<{ bucket: string; counter_key: string; hits: number; strikes: number }>> {
  const [rows] = (await db.execute(
    sql`SELECT bucket, counter_key, hits, strikes FROM shared_counters ORDER BY bucket`,
  )) as unknown as [RowDataPacket[]];
  return rows.map((row) => ({
    bucket: String(row['bucket']),
    counter_key: String(row['counter_key']),
    hits: Number(row['hits']),
    strikes: Number(row['strikes']),
  }));
}

beforeAll(async () => {
  expect(new URL(env.DATABASE_URL).pathname).toBe('/axor_test');
  await runMigrations(env.DATABASE_URL);
});

beforeEach(async () => {
  for (const { app, auth } of open.splice(0)) {
    await auth.drain();
    await app.close();
  }
  await truncateDomainTables(db);
  const tenantId = uuidv7();
  await db.insert(schema.tenants).values({ id: tenantId, name: 'alpha' });
  await db.insert(schema.users).values({
    id: uuidv7(),
    email: 'owner@alpha.test',
    passwordHash: await hashPassword(PASSWORD),
    tenantId,
    tenantRole: 'owner',
  });
});

afterAll(async () => {
  for (const { app, auth } of open.splice(0)) {
    await auth.drain();
    await app.close();
  }
  await database.close();
});

describe('sign-in throttle across two instances', () => {
  it('counts failures together: five wrong passwords split over both instances block the sixth on either', async () => {
    const [a, b] = [await instance(true), await instance(true)];
    for (const app of [a, b, a, b, a]) expect((await login(app, 'wrong password 1')).statusCode).toBe(401);
    for (const app of [b, a]) {
      const blocked = await login(app, PASSWORD);
      expect(blocked.statusCode).toBe(429);
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    }
  });

  it('is the difference that matters: with per-process memory the same attacker gets twice the guesses', async () => {
    const [a, b] = [await instance(false), await instance(false)];
    for (const app of [a, b, a, b, a]) expect((await login(app, 'wrong password 1')).statusCode).toBe(401);
    // Instance B has only seen two failures, so it still answers the password check.
    expect((await login(b, 'wrong password 2')).statusCode).toBe(401);
    expect((await login(b, PASSWORD)).statusCode).toBe(200);
  });

  it('loses no count when twelve failures arrive at both instances at the same moment', async () => {
    const [a, b] = [await instance(true), await instance(true)];
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, i) => login(i % 2 === 0 ? a : b, 'wrong password 1', `198.51.100.${i + 1}`)),
    );
    expect(results.every((result) => result.statusCode === 401)).toBe(true);
    const rows = await counters();
    // One row for the email across all addresses, and one per (address + email).
    expect(rows.filter((row) => row.bucket === 'login:email').map((row) => row.hits)).toEqual([12]);
    expect(rows.filter((row) => row.bucket === 'login:ip-email')).toHaveLength(12);
  });

  it('a correct sign-in on one instance clears the count the other instance was keeping', async () => {
    const [a, b] = [await instance(true), await instance(true)];
    for (const app of [a, b, a, b]) expect((await login(app, 'wrong password 1')).statusCode).toBe(401);
    expect((await login(b, PASSWORD)).statusCode).toBe(200);
    for (const app of [a, b, a, b]) expect((await login(app, 'wrong password 1')).statusCode).toBe(401);
    expect((await login(a, PASSWORD)).statusCode).toBe(200);
  });

  it('stores only hashes of the keys: no email and no address in the table', async () => {
    const a = await instance(true);
    await login(a, 'wrong password 1');
    const rows = await counters();
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.counter_key).toMatch(/^[0-9a-f]{64}$/);
      expect(JSON.stringify(row)).not.toContain('alpha.test');
      expect(JSON.stringify(row)).not.toContain('203.0.113');
    }
  });
});

describe('the shared throttle itself', () => {
  it('escalates like the in-memory one: the second block lasts twice the window, and both instances agree', async () => {
    const options = { maxFailures: 2, windowMs: 400, escalation: { maxBlockMs: 60_000, memoryMs: 60_000 } };
    const a = createDatabaseThrottle(db, 'test:escalate', options);
    const b = createDatabaseThrottle(db, 'test:escalate', options);
    await a.recordFailure('k');
    expect(await b.retryAfterSeconds('k')).toBe(0);
    await b.recordFailure('k');
    expect(await a.retryAfterSeconds('k')).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 450));
    expect(await a.retryAfterSeconds('k')).toBe(0);
    await a.recordFailure('k');
    await b.recordFailure('k');
    const [rows] = (await db.execute(
      sql`SELECT strikes, TIMESTAMPDIFF(MICROSECOND, NOW(3), reset_at) AS left_us FROM shared_counters WHERE bucket = 'test:escalate'`,
    )) as unknown as [RowDataPacket[]];
    expect(Number(rows[0]!['strikes'])).toBe(2);
    // Second strike: 2 x 400 ms, measured on the database clock.
    expect(Number(rows[0]!['left_us'])).toBeGreaterThan(600_000);
    expect(Number(rows[0]!['left_us'])).toBeLessThanOrEqual(800_000);
    await b.reset('k');
    expect(await a.retryAfterSeconds('k')).toBe(0);
  });

  it('keeps separate limiters apart, and the purge removes only what has run out', async () => {
    const short = createDatabaseThrottle(db, 'test:short', { maxFailures: 1, windowMs: 100 });
    const long = createDatabaseThrottle(db, 'test:long', { maxFailures: 1, windowMs: 60_000 });
    await short.recordFailure('same key');
    await long.recordFailure('same key');
    expect(await counters()).toHaveLength(2);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(await createSharedCountersRepository(db).purgeExpired(new Date(), 100)).toBe(1);
    expect((await counters()).map((row) => row.bucket)).toEqual(['test:long']);
    expect(await long.retryAfterSeconds('same key')).toBeGreaterThan(0);
  });
});

describe('per-address ceiling of the auth routes across two instances', () => {
  it('is one ceiling for both: 30 requests a minute in total, not 30 each', async () => {
    const [a, b] = [await instance(true), await instance(true)];
    const codes: number[] = [];
    for (let i = 0; i < 36; i += 1) {
      const response = await (i % 2 === 0 ? a : b).inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        remoteAddress: '203.0.113.50',
      });
      codes.push(response.statusCode);
      if (response.statusCode === 429) expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
    }
    expect(codes.slice(0, 30).every((code) => code === 401)).toBe(true);
    expect(codes.slice(30).every((code) => code === 429)).toBe(true);
    // Another address is not affected.
    const other = await a.inject({ method: 'GET', url: '/api/v1/auth/me', remoteAddress: '203.0.113.51' });
    expect(other.statusCode).toBe(401);
  });

  it('holds under a burst too: forty at once through both instances, exactly thirty get through', async () => {
    const [a, b] = [await instance(true), await instance(true)];
    const results = await Promise.all(
      Array.from({ length: 40 }, (_, i) =>
        (i % 2 === 0 ? a : b).inject({ method: 'GET', url: '/api/v1/auth/me', remoteAddress: '203.0.113.60' }),
      ),
    );
    expect(results.filter((result) => result.statusCode === 401)).toHaveLength(30);
    expect(results.filter((result) => result.statusCode === 429)).toHaveLength(10);
  });
});

describe('periodic jobs across two instances', () => {
  it('runs a pass on exactly one instance when both timers fire together, and once per interval', async () => {
    let runs = 0;
    const work = async (): Promise<number> => {
      runs += 1;
      await new Promise((resolve) => setTimeout(resolve, 50));
      return 7;
    };
    const jobA = leasedJob(createJobLeases(db, 'instance-a'), 'test-job', 60_000, work);
    const jobB = leasedJob(createJobLeases(db, 'instance-b'), 'test-job', 60_000, work);
    const first = await Promise.all([jobA(), jobB()]);
    expect(runs).toBe(1);
    expect(first.sort()).toEqual([0, 7]);
    // The other instance's timer fires a little later in the same minute: nothing to do.
    expect(await jobB()).toBe(0);
    expect(await jobA()).toBe(0);
    expect(runs).toBe(1);
  });

  it('takes over from an instance that died mid-pass once its lease runs out, not before', async () => {
    const dead = createJobLeases(db, 'instance-dead');
    const alive = createJobLeases(db, 'instance-alive');
    expect(await dead.tryAcquire('crash-job', 0, 300)).toBe(true);
    // The holder never releases (it crashed).
    expect(await alive.tryAcquire('crash-job', 0, 300)).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(await alive.tryAcquire('crash-job', 0, 300)).toBe(true);
    // A late "release" from the old holder must not free the new holder's lease.
    await dead.release('crash-job');
    expect(await dead.tryAcquire('crash-job', 0, 300)).toBe(false);
  });

  it('a failing pass gives the lease back, so the job is not blocked for the whole lease time', async () => {
    const leases = createJobLeases(db, 'instance-a');
    const failing = leasedJob(leases, 'failing-job', 0, async () => {
      throw new Error('boom');
    });
    await expect(failing()).rejects.toThrow('boom');
    expect(await createJobLeases(db, 'instance-b').tryAcquire('failing-job', 0, 60_000)).toBe(true);
  });
});

describe('lease holder name (R4-07)', () => {
  const longHost = `axor-api-${'x'.repeat(40)}-7d9f8c6b5-abcde`; // 63 characters, like a pod name

  it('always fits the column and keeps the part that tells two instances apart', () => {
    expect(longHost.length).toBeGreaterThan(47);
    const one = leaseHolder(longHost, 4_194_304, 'a1b2c3d4');
    const two = leaseHolder(longHost, 4_194_304, 'e5f6a7b8');
    expect(one.length).toBeLessThanOrEqual(LEASE_HOLDER_MAX_LENGTH);
    expect(one.endsWith(':4194304:a1b2c3d4')).toBe(true);
    expect(one).not.toBe(two);
    expect(leaseHolder('web1', 12, 'abcd1234')).toBe('web1:12:abcd1234');
    expect(leaseHolder('h'.repeat(300), 1, 's'.repeat(300)).length).toBe(LEASE_HOLDER_MAX_LENGTH);
  });

  it('a job runs on a host with a very long name, and two such instances still exclude each other', async () => {
    const [mode] = (await db.execute(sql`SELECT @@SESSION.sql_mode AS mode`)) as unknown as [RowDataPacket[]];
    // Strict mode is what turned an over-long holder into an error on every tick.
    expect(String(mode[0]!['mode'])).toMatch(/STRICT_(TRANS|ALL)_TABLES/);
    const a = createJobLeases(db, leaseHolder(longHost, 101, 'aaaaaaaa'));
    const b = createJobLeases(db, leaseHolder(longHost, 101, 'bbbbbbbb'));
    expect(await a.tryAcquire('long-host-job', 0, 5_000)).toBe(true);
    expect(await b.tryAcquire('long-host-job', 0, 5_000)).toBe(false);
    // Only the holder can release: b's release must not free a's lease.
    await b.release('long-host-job');
    expect(await b.tryAcquire('long-host-job', 0, 5_000)).toBe(false);
    await a.release('long-host-job');
    expect(await b.tryAcquire('long-host-job', 0, 5_000)).toBe(true);
    // The raw, untrimmed name is what used to be sent: it does not fit.
    const raw = `${longHost}:101:${'c'.repeat(8)}`;
    expect(raw.length).toBeGreaterThan(LEASE_HOLDER_MAX_LENGTH);
    await expect(createJobLeases(db, raw).tryAcquire('raw-holder-job', 0, 5_000)).rejects.toThrow();
  });
});

describe('shared counter purge keeps pace (R4-03)', () => {
  it('one pass with the production settings removes a backlog far larger than one batch and leaves live counters', async () => {
    const EXPIRED = 12_500; // two and a half batches
    const LIVE = 40;
    // Keys are 64 hex characters, like the real SHA-256 keys.
    await db.execute(sql`
      INSERT INTO shared_counters (bucket, counter_key, hits, reset_at, strikes, strikes_forget_at)
      SELECT 'rate:auth', SHA2(CONCAT('expired-', seq), 256), 1,
             NOW(3) - INTERVAL 10 MINUTE, 0, NOW(3) - INTERVAL 10 MINUTE
      FROM seq_1_to_12500`);
    await db.execute(sql`
      INSERT INTO shared_counters (bucket, counter_key, hits, reset_at, strikes, strikes_forget_at)
      SELECT 'login:email', SHA2(CONCAT('live-', seq), 256), 3,
             NOW(3) + INTERVAL 10 MINUTE, 0, NOW(3) + INTERVAL 10 MINUTE
      FROM seq_1_to_40`);
    // An escalated key whose window is over but whose strikes are still remembered: must stay.
    await db.execute(sql`
      INSERT INTO shared_counters (bucket, counter_key, hits, reset_at, strikes, strikes_forget_at)
      VALUES ('login:ip-email', SHA2('escalated', 256), 0, NOW(3) - INTERVAL 1 MINUTE, 2, NOW(3) + INTERVAL 1 HOUR)`);
    expect(await counters()).toHaveLength(EXPIRED + LIVE + 1);

    const purged = await purgeExpiredSessions(createSharedCountersRepository(db), {
      graceMs: 0,
      batchSize: COUNTER_PURGE.batchSize,
      maxBatches: COUNTER_PURGE.maxBatches,
    });
    expect(purged).toBe(EXPIRED);
    const left = await counters();
    expect(left).toHaveLength(LIVE + 1);
    expect(new Set(left.map((row) => row.bucket))).toEqual(new Set(['login:email', 'login:ip-email']));
  });

  it('the pace is at least a thousand rows a second, where the old settings managed twenty-eight', () => {
    const perPass = COUNTER_PURGE.batchSize * COUNTER_PURGE.maxBatches;
    expect(perPass).toBeGreaterThanOrEqual(1_000_000);
    expect(perPass / (COUNTER_PURGE.intervalMs / 1000)).toBeGreaterThanOrEqual(1000);
    expect(100_000 / 3600).toBeLessThan(28);
  });
});
