import { requirePlatformScope } from '../domain/platform-scope.js';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { uuidv7 } from '../common/id.js';
import { loadEnv } from '../config/env.js';
import { createDatabase } from '../database/client.js';
import { runMigrations } from '../database/migrate.js';
import { createCatalogAdminRepository } from '../database/repositories/catalog-admin.repository.js';
import { createCatalogRepository } from '../database/repositories/catalog.repository.js';
import { createIdempotencyKeysRepository } from '../database/repositories/idempotency-keys.repository.js';
import { createMembersRepository } from '../database/repositories/members.repository.js';
import { createSupportRepository } from '../database/repositories/support.repository.js';
import { createSupportAdminRepository } from '../database/repositories/support-admin.repository.js';
import { createSubscriptionsRepository } from '../database/repositories/subscriptions.repository.js';
import { createTenantsAdminRepository } from '../database/repositories/tenants-admin.repository.js';
import * as schema from '../database/schema/index.js';
import { createAccessTokenService } from '../modules/auth/access-token.js';
import { createAuthService } from '../modules/auth/auth.service.js';
import { hashPassword } from '../modules/auth/password.js';
import { createIdempotency } from '../modules/idempotency/idempotency.js';
import { truncateDomainTables } from './db-helpers.js';

// Many requests AT THE SAME TIME against a real MariaDB (axor_test), through the HTTP layer
// (ADR-0041). The older race tests fire two requests; under load it is twelve or twenty, from many
// addresses, and the pool (10 connections) is smaller than the burst. Each test states the rule
// that must hold however the requests interleave, then checks the DATABASE, not only the answers.
const env = loadEnv(process.env);
const database = createDatabase(env.DATABASE_URL);
const { db } = database;
const ORIGIN = new URL(env.WEB_ORIGIN).origin;
const PASSWORD = 'correct horse battery staple 42';
const DAY = 24 * 60 * 60 * 1000;

const accessTokens = createAccessTokenService({
  secret: env.JWT_ACCESS_SECRET,
  ttlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
  issuer: 'axor-api',
  audience: 'axor-web',
});
let app: ReturnType<typeof buildApp>;
let authService: ReturnType<typeof createAuthService> | undefined;
let passwordHash: string;
const ids = { tenant: '', owner: '', staff: '', product: '', plan: '', version: '' };

function newApp() {
  const auth = createAuthService({ db, accessTokens, refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS });
  authService = auth;
  return buildApp(env, {
    checkDatabase: () => database.ping(),
    auth,
    catalog: createCatalogRepository(db),
    catalogAdmin: createCatalogAdminRepository(db),
    subscriptions: createSubscriptionsRepository(db),
    members: createMembersRepository(db),
    support: createSupportRepository(db),
    supportAdmin: createSupportAdminRepository(db),
    tenantsAdmin: createTenantsAdminRepository(db),
    idempotency: createIdempotency(createIdempotencyKeysRepository(db)),
  });
}

let address = 0;
/** Every request from its own address: the per-address limits are not what these tests are about. */
const nextAddress = (): string => {
  address += 1;
  return `10.77.${Math.floor(address / 250)}.${(address % 250) + 1}`;
};

async function call(
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  userId: string | null,
  payload?: Record<string, unknown>,
  headers: Record<string, string> = {},
) {
  const token = userId === null ? null : (await accessTokens.sign(userId)).token;
  return app.inject({
    method,
    url: `/api/v1${path}`,
    remoteAddress: nextAddress(),
    headers: { origin: ORIGIN, ...(token !== null && { authorization: `Bearer ${token}` }), ...headers },
    ...(payload !== undefined && { payload }),
  });
}

const countOf = (codes: number[], code: number): number => codes.filter((value) => value === code).length;

async function addUser(role: schema.TenantRole, status: 'active' | 'disabled' = 'active'): Promise<string> {
  const id = uuidv7();
  await db.insert(schema.users).values({
    id,
    email: `user-${id}@alpha.test`,
    passwordHash,
    tenantId: ids.tenant,
    tenantRole: role,
    status,
  });
  return id;
}

beforeAll(async () => {
  expect(new URL(env.DATABASE_URL).pathname).toBe('/axor_test');
  await runMigrations(env.DATABASE_URL);
  passwordHash = await hashPassword(PASSWORD);
});

beforeEach(async () => {
  await authService?.drain();
  await app?.close();
  await truncateDomainTables(db);
  for (const key of Object.keys(ids) as Array<keyof typeof ids>) ids[key] = uuidv7();
  await db.insert(schema.tenants).values({ id: ids.tenant, name: 'alpha' });
  await db.insert(schema.users).values([
    { id: ids.owner, email: 'owner@alpha.test', passwordHash, tenantId: ids.tenant, tenantRole: 'owner' },
    { id: ids.staff, email: 'staff@axor.test', passwordHash, platformRole: 'owner' },
  ]);
  await db.insert(schema.products).values({ id: ids.product, code: 'stark', name: 'STARK', status: 'available' });
  await db
    .insert(schema.plans)
    .values({ id: ids.plan, productId: ids.product, code: 'basic', status: 'active', currentVersionId: ids.version });
  await db.insert(schema.planVersions).values({
    id: ids.version,
    planId: ids.plan,
    version: 1,
    priceMinor: 49_900,
    currency: 'EGP',
    billingPeriod: 'monthly',
    trialDays: 14,
    limits: { users: 5 },
    features: {},
  });
  app = newApp();
  await app.ready();
});

afterAll(async () => {
  await authService?.drain();
  await app?.close();
  await database.close();
});

describe('bursts of simultaneous requests', () => {
  it('twelve registrations with one email: one company and one user, the rest are refused', async () => {
    const body = { companyName: 'Burst Trading', email: 'founder@burst.test', password: PASSWORD };
    const results = await Promise.all(
      Array.from({ length: 12 }, () => call('POST', '/auth/register', null, body)),
    );
    const codes = results.map((result) => result.statusCode);
    expect(countOf(codes, 201)).toBe(1);
    expect(countOf(codes, 409)).toBe(11);
    const users = await db.select().from(schema.users).where(eq(schema.users.email, 'founder@burst.test'));
    expect(users).toHaveLength(1);
    // The losers' companies were rolled back with them: alpha + the one new company.
    expect(await db.select().from(schema.tenants)).toHaveLength(2);
  });

  it('twelve trial starts for one company: one trial, one claim, one event', async () => {
    const results = await Promise.all(
      Array.from({ length: 12 }, () =>
        call('POST', '/subscriptions/trial', ids.owner, { productCode: 'stark', planCode: 'basic' }),
      ),
    );
    const codes = results.map((result) => result.statusCode);
    expect(countOf(codes, 201)).toBe(1);
    expect(countOf(codes, 409)).toBe(11);
    expect(await db.select().from(schema.subscriptions)).toHaveLength(1);
    expect(await db.select().from(schema.trialClaims)).toHaveLength(1);
    expect(await db.select().from(schema.subscriptionEvents)).toHaveLength(1);
  });

  it('eight re-enables racing for two free seats: exactly two get in, the plan limit holds', async () => {
    await db.insert(schema.subscriptions).values({
      id: uuidv7(),
      tenantId: ids.tenant,
      productId: ids.product,
      planId: ids.plan,
      status: 'active',
      currentPeriodEnd: new Date(Date.now() + 30 * DAY),
    });
    // Limit 5: the owner and two members are active (3 seats), eight people are disabled.
    await addUser('member');
    await addUser('member');
    const disabled: string[] = [];
    for (let i = 0; i < 8; i += 1) disabled.push(await addUser('member', 'disabled'));

    const results = await Promise.all(disabled.map((id) => call('POST', `/members/${id}/enable`, ids.owner)));
    const codes = results.map((result) => result.statusCode);
    expect(countOf(codes, 200)).toBe(2);
    expect(countOf(codes, 409)).toBe(6);
    for (const result of results.filter((item) => item.statusCode === 409)) {
      expect(result.json<{ error: { code: string } }>().error.code).toBe('PLAN_LIMIT_REACHED');
    }
    const active = await db
      .select()
      .from(schema.users)
      .where(and(eq(schema.users.tenantId, ids.tenant), eq(schema.users.status, 'active')));
    expect(active).toHaveLength(5);
  });

  it('staff and the owner change one subscription at once: the history stays one unbroken chain', async () => {
    const started = await call('POST', '/subscriptions/trial', ids.owner, { productCode: 'stark', planCode: 'basic' });
    expect(started.statusCode).toBe(201);
    const [subscription] = await db.select().from(schema.subscriptions);
    const id = subscription!.id;
    const periodEnd = new Date(Date.now() + 30 * DAY).toISOString();
    const subscriptions = createSubscriptionsRepository(db);

    const results = await Promise.all([
      call('POST', `/admin/subscriptions/${id}/activate`, ids.staff, { currentPeriodEnd: periodEnd }),
      call('POST', `/admin/subscriptions/${id}/cancel`, ids.staff),
      call('POST', `/admin/subscriptions/${id}/extend-trial`, ids.staff, { days: 7 }),
      call('POST', '/subscriptions/stark/cancel', ids.owner),
      call('POST', `/admin/subscriptions/${id}/activate`, ids.staff, { currentPeriodEnd: periodEnd }),
      call('POST', `/admin/subscriptions/${id}/cancel`, ids.staff),
      call('POST', '/subscriptions/stark/cancel', ids.owner),
      call('POST', `/admin/subscriptions/${id}/extend-trial`, ids.staff, { days: 3 }),
      subscriptions.expireDue().then(() => ({ statusCode: 200 })),
    ]);
    // Each one either happened or was refused for a stated reason. Never a 5xx, never a deadlock.
    for (const result of results) expect([200, 400, 404, 409]).toContain(result.statusCode);

    const [after] = await db.select().from(schema.subscriptions).where(eq(schema.subscriptions.id, id));
    const events = await db
      .select({ from: schema.subscriptionEvents.fromStatus, to: schema.subscriptionEvents.toStatus })
      .from(schema.subscriptionEvents)
      .where(eq(schema.subscriptionEvents.subscriptionId, id));
    // The events must line up end to end (each starts where another ended), from "no status" to
    // the status the row has now. Two writers that both read the same old status would break this.
    const first = events.filter((event) => event.from === null);
    expect(first).toHaveLength(1);
    const rest = events.filter((event) => event.from !== null);
    const lineUp = (current: string, left: typeof rest): boolean => {
      if (left.length === 0) return current === after!.status;
      return left.some(
        (event, index) => event.from === current && lineUp(event.to, [...left.slice(0, index), ...left.slice(index + 1)]),
      );
    };
    expect(lineUp(first[0]!.to, rest)).toBe(true);
  });

  it('one refresh token presented ten times at once: one new session, and the reuse ends the family', async () => {
    const login = await call('POST', '/auth/login', null, { email: 'owner@alpha.test', password: PASSWORD });
    expect(login.statusCode).toBe(200);
    const cookie = login.cookies.find((item) => item.name.endsWith('axor_rt'))!;
    const header = { cookie: `${cookie.name}=${cookie.value}` };
    const results = await Promise.all(
      Array.from({ length: 10 }, () => call('POST', '/auth/refresh', null, undefined, header)),
    );
    const codes = results.map((result) => result.statusCode);
    expect(countOf(codes, 200)).toBe(1);
    expect(countOf(codes, 401)).toBe(9);
    // Presenting a rotated token again is treated as theft: no session of that family survives.
    const live = (await db.select().from(schema.refreshSessions)).filter((row) => row.revokedAt === null);
    expect(live).toHaveLength(0);
  });

  it('ten identical trial extensions with one Idempotency-Key: the trial is extended once', async () => {
    const started = await call('POST', '/subscriptions/trial', ids.owner, { productCode: 'stark', planCode: 'basic' });
    expect(started.statusCode).toBe(201);
    const [before] = await db.select().from(schema.subscriptions);
    const key = `burst-${uuidv7()}`;
    const extend = () =>
      call('POST', `/admin/subscriptions/${before!.id}/extend-trial`, ids.staff, { days: 7 }, { 'idempotency-key': key });
    const results = await Promise.all(Array.from({ length: 10 }, extend));
    // Each duplicate either gets the stored answer (200) or is told the first is still running (409).
    for (const result of results) expect([200, 409]).toContain(result.statusCode);
    expect(countOf(results.map((result) => result.statusCode), 200)).toBeGreaterThanOrEqual(1);
    const [after] = await db.select().from(schema.subscriptions);
    // Seven days once, not seventy.
    expect(after!.trialEndsAt!.getTime() - before!.trialEndsAt!.getTime()).toBe(7 * DAY);
    const events = await db.select().from(schema.subscriptionEvents);
    expect(events.filter((event) => event.type !== 'subscription.trial_started')).toHaveLength(1);
    // A late retry gets the stored answer and still changes nothing.
    expect((await extend()).statusCode).toBe(200);
    const [later] = await db.select().from(schema.subscriptions);
    expect(later!.trialEndsAt!.getTime()).toBe(after!.trialEndsAt!.getTime());
  });
});

describe('a company suspended while its requests are in flight', () => {
  it('a write that passed authentication before the suspension committed is refused, and changes nothing', async () => {
    const member = await addUser('member');
    let commit!: () => void;
    const gate = new Promise<void>((resolve) => (commit = resolve));
    let locked!: () => void;
    const hasLock = new Promise<void>((resolve) => (locked = resolve));
    // Staff's suspension, held open just before COMMIT.
    const suspension = db.transaction(async (tx) => {
      await tx.select().from(schema.tenants).where(eq(schema.tenants.id, ids.tenant)).for('update');
      await tx.update(schema.tenants).set({ status: 'suspended' }).where(eq(schema.tenants.id, ids.tenant));
      locked();
      await gate;
    });
    await hasLock;
    // The owner's requests authenticate now (the company still reads "active": nothing is committed)...
    const inFlight = [
      call('PATCH', `/members/${member}/role`, ids.owner, { role: 'admin' }),
      call('POST', `/members/${member}/disable`, ids.owner),
      call('POST', '/subscriptions/trial', ids.owner, { productCode: 'stark', planCode: 'basic' }),
    ];
    // ...and must be WAITING on the company row, not finished.
    const early = await Promise.race([
      Promise.all(inFlight).then(() => 'finished'),
      new Promise((resolve) => setTimeout(() => resolve('waiting'), 300)),
    ]);
    commit();
    await suspension;
    const results = await Promise.all(inFlight);
    expect(early).toBe('waiting');
    expect(results.map((result) => result.statusCode)).toEqual([401, 401, 401]);
    const [user] = await db.select().from(schema.users).where(eq(schema.users.id, member));
    expect(user).toMatchObject({ tenantRole: 'member', status: 'active' });
    expect(await db.select().from(schema.subscriptions)).toHaveLength(0);
    expect(await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.tenantId, ids.tenant))).toHaveLength(0);
  });

  it('a write that got in first finishes, and the suspension waits for it instead of cutting it in half', async () => {
    const member = await addUser('member');
    const members = createMembersRepository(db);
    const tenants = createTenantsAdminRepository(db);
    const results = await Promise.allSettled([
      ...Array.from({ length: 6 }, (_, i) =>
        call('PATCH', `/members/${member}/role`, ids.owner, { role: i % 2 === 0 ? 'admin' : 'read_only' }),
      ),
      tenants.suspend(
        requirePlatformScope(
          { kind: 'platform', userId: ids.staff, role: 'owner' },
          'platform:tenants:manage',
        ),
        ids.tenant,
        'burst test',
      ),
    ]);
    expect(results.every((result) => result.status === 'fulfilled')).toBe(true);
    const codes = results.slice(0, 6).map((result) => (result as PromiseFulfilledResult<{ statusCode: number }>).value.statusCode);
    for (const code of codes) expect([200, 401]).toContain(code);
    const [tenant] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, ids.tenant));
    expect(tenant!.status).toBe('suspended');
    // Every role change that was acknowledged has its audit row; none is half done.
    const changes = await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, 'member.role_changed'));
    expect(changes.length).toBeLessThanOrEqual(countOf(codes, 200));
    // After the suspension nothing more gets through, at the door or inside a transaction.
    expect((await call('PATCH', `/members/${member}/role`, ids.owner, { role: 'member' })).statusCode).toBe(401);
    await expect(
      members.disable({ tenantId: ids.tenant, actorUserId: ids.owner } as Parameters<typeof members.disable>[0], 'owner', member),
    ).rejects.toMatchObject({ statusCode: 401 });
  });
});
