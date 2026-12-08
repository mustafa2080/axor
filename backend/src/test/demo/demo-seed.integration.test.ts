import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { eq, like, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '../../common/id.js';
import { loadEnv } from '../../config/env.js';
import { createDatabase } from '../../database/client.js';
import { runMigrations } from '../../database/migrate.js';
import { createDashboardAdminRepository } from '../../database/repositories/dashboard-admin.repository.js';
import * as schema from '../../database/schema/index.js';
import { requirePlatformScope } from '../../domain/platform-scope.js';
import { hashPassword, verifyPassword } from '../../modules/auth/password.js';
import { DOMAIN_TABLES, truncateDomainTables } from '../db-helpers.js';
import { DemoRefusedError, removeDemoSet, seedDemoSet } from './demo-seed.js';
import { DEMO_COMPANIES, DEMO_DEFAULT_PASSWORD, DEMO_ID_PREFIX, demoEmail, demoId } from './demo-set.js';

// The demo seed on a real MariaDB (axor_test): what it writes, that running it again changes
// nothing, and that removing it takes exactly the demo records.
const env = loadEnv(process.env);
const database = createDatabase(env.DATABASE_URL);
const { db } = database;
const TIME_ZONE = 'Africa/Cairo';
const seed = (now = new Date()) => seedDemoSet(db, { now, timeZone: TIME_ZONE, password: DEMO_DEFAULT_PASSWORD });

type Rows = Record<string, unknown>[];

async function tableRows(table: string): Promise<Rows> {
  const [rows] = (await db.execute(sql.raw(`SELECT * FROM \`${table}\` ORDER BY 1`))) as unknown as [Rows];
  return rows.map((row) => ({ ...row }));
}

async function counts(): Promise<Record<string, number>> {
  const result: Record<string, number> = {};
  for (const table of DOMAIN_TABLES) result[table] = (await tableRows(table)).length;
  return result;
}

/** Everything in the database, without the columns that legitimately differ between two runs. */
async function snapshot(): Promise<Record<string, Rows>> {
  const volatile: Record<string, string[]> = {
    users: ['password_hash'],
    refresh_sessions: ['id', 'family_id', 'token_hash'],
    audit_logs: ['id'],
    subscription_events: ['id'],
    trial_claims: ['id'],
  };
  const result: Record<string, Rows> = {};
  for (const table of DOMAIN_TABLES) {
    const drop = volatile[table] ?? [];
    result[table] = (await tableRows(table))
      .map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => !drop.includes(key))))
      .map((row) => JSON.stringify(row))
      .sort()
      .map((text) => JSON.parse(text) as Record<string, unknown>);
  }
  return result;
}

interface RealData {
  tenantId: string;
  ownerId: string;
  staffId: string;
  productId: string;
  planId: string;
  subscriptionId: string;
}

/** A small "real" installation: a company with a subscription on its own product, staff, history. */
async function insertRealData(): Promise<RealData> {
  const at = new Date('2026-06-01T10:00:00.000Z');
  const ids: RealData = { tenantId: uuidv7(), ownerId: uuidv7(), staffId: uuidv7(), productId: uuidv7(), planId: uuidv7(), subscriptionId: uuidv7() };
  const versionId = uuidv7();
  const passwordHash = await hashPassword('a-real-looking-phrase-41');
  await db.insert(schema.tenants).values({ id: ids.tenantId, name: 'شركة النور للشحن', status: 'active', city: 'القاهرة', createdAt: at, updatedAt: at });
  await db.insert(schema.users).values([
    { id: ids.ownerId, email: 'owner@alnoor.example', passwordHash, tenantId: ids.tenantId, tenantRole: 'owner', createdAt: at, updatedAt: at },
    { id: ids.staffId, email: 'staff@axor.example', passwordHash, platformRole: 'owner', createdAt: at, updatedAt: at },
  ]);
  await db.insert(schema.products).values({ id: ids.productId, code: 'other', name: 'Other', status: 'available', createdAt: at, updatedAt: at });
  await db.insert(schema.plans).values({ id: ids.planId, productId: ids.productId, code: 'basic', currentVersionId: versionId, createdAt: at, updatedAt: at });
  await db.insert(schema.planVersions).values({
    id: versionId, planId: ids.planId, version: 1, priceMinor: 10_000, currency: 'EGP', billingPeriod: 'monthly', trialDays: 14, limits: { users: 5 }, features: {}, createdAt: at,
  });
  await db.insert(schema.subscriptions).values({
    id: ids.subscriptionId, tenantId: ids.tenantId, productId: ids.productId, planId: ids.planId, status: 'active',
    trialEndsAt: at, currentPeriodEnd: new Date('2027-06-01T10:00:00.000Z'), createdAt: at, updatedAt: at,
  });
  await db.insert(schema.trialClaims).values({ id: uuidv7(), productId: ids.productId, tenantId: ids.tenantId, emailKey: 'owner@alnoor.example', createdAt: at });
  await db.insert(schema.subscriptionEvents).values({
    id: uuidv7(), subscriptionId: ids.subscriptionId, tenantId: ids.tenantId, type: 'subscription.trial_started', fromStatus: null, toStatus: 'trialing', actorUserId: ids.ownerId, createdAt: at,
  });
  await db.insert(schema.auditLogs).values([
    { id: uuidv7(), tenantId: ids.tenantId, actorUserId: ids.ownerId, action: 'tenant.registered', targetType: 'tenant', targetId: ids.tenantId, createdAt: at },
    { id: uuidv7(), tenantId: null, actorUserId: ids.staffId, action: 'auth.login', targetType: 'user', targetId: ids.staffId, createdAt: at },
  ]);
  await db.insert(schema.refreshSessions).values({
    id: uuidv7(), userId: ids.ownerId, familyId: uuidv7(), tokenHash: 'a'.repeat(64), expiresAt: new Date('2027-01-01T00:00:00.000Z'), createdAt: at,
  });
  return ids;
}

beforeAll(async () => {
  expect(new URL(env.DATABASE_URL).pathname).toBe('/axor_test');
  await runMigrations(env.DATABASE_URL);
});

beforeEach(async () => {
  await truncateDomainTables(db);
});

afterAll(async () => {
  await truncateDomainTables(db);
  await database.close();
});

describe('demo seed', () => {
  it('writes the accounts, companies and subscriptions it reports', async () => {
    const report = await seed();
    expect(report.companies).toBe(9);
    expect(report.subscriptions).toBe(8);
    expect(report.accounts).toHaveLength(29);
    expect(report.catalogCreated).toHaveLength(2);
    const after = await counts();
    expect(after['tenants']).toBe(9);
    expect(after['users']).toBe(29);
    expect(after['subscriptions']).toBe(8);
    expect(after['products']).toBe(2);
    expect(after['plans']).toBe(2);
    // CAPRINA exactly as the product has it: listed, coming soon, no plan, no subscription.
    const [caprina] = await db.select().from(schema.products).where(eq(schema.products.code, 'caprina'));
    expect(caprina?.status).toBe('coming_soon');
    expect(await db.select().from(schema.plans).where(eq(schema.plans.productId, caprina!.id))).toHaveLength(0);
  });

  it('gives every account the demo password and no forced password change', async () => {
    const report = await seed();
    const rows = await db.select().from(schema.users);
    expect(rows.every((row) => row.mustChangePassword === false)).toBe(true);
    expect(rows.every((row) => row.id.startsWith(DEMO_ID_PREFIX))).toBe(true);
    for (const account of report.accounts) {
      const row = rows.find((candidate) => candidate.email === account.email);
      expect(row, account.email).toBeDefined();
      if (account.status === 'invited') expect(row!.passwordHash).toBeNull();
      else expect(await verifyPassword(row!.passwordHash, DEMO_DEFAULT_PASSWORD), account.email).toBe(true);
    }
  });

  it('leaves every optional field of the bare company empty', async () => {
    await seed();
    const [bare] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, demoId('tenant', 9)));
    expect(bare).toMatchObject({ contactEmail: null, contactPhone: null, city: null, address: null, commercialRegistrationNo: null, staffNote: null, closedAt: null });
    const people = await db.select().from(schema.users).where(eq(schema.users.tenantId, demoId('tenant', 9)));
    expect(people).toHaveLength(2);
    for (const person of people) expect(person).toMatchObject({ fullName: null, emailVerifiedAt: null, passwordChangedAt: null });
  });

  it('gives the dashboard something in every figure', async () => {
    await seed();
    const dashboard = createDashboardAdminRepository(db, { timeZone: TIME_ZONE });
    const scope = requirePlatformScope({ kind: 'platform', userId: demoId('user', 3), role: 'support' }, 'platform:tenants:read');
    const view = await dashboard.dashboard(scope);
    expect(view.companies).toMatchObject({ active: 8, suspended: 1, closed: 0, newLast30Days: 3 });
    expect(view.subscriptions).toMatchObject({ trialing: 1, active: 5, canceled: 1, expired: 1, past_due: 0 });
    // within 7: renewal (4 days). within 14: + trial (10). within 30: + bare (20) and seats (27).
    expect(view.renewals).toMatchObject({ overdue: 1, within7: 1, within14: 2, within30: 4 });
    expect(view.trialsEnding).toMatchObject({ within7: 0, within14: 1, within30: 1 });
    // Active and invited people: 1 + 5 + 2 + 1 + 1 + 2 + 2 + 9 + 2.
    expect(view.seatsInUse).toBe(25);
    const forecast = await dashboard.forecast(scope);
    const forecastCount = (group: { count?: number; items?: unknown }) => JSON.stringify(group);
    expect(forecastCount(forecast.totals.paid)).not.toBe(forecastCount({}));
    const seats = await dashboard.company(scope, demoId('tenant', 8));
    expect(seats.seats).toEqual({ used: 9, limit: 10 });
    expect(seats.health.reasons.map((reason) => reason.code)).toContain('seats_nearly_full');
    const suspended = await dashboard.company(scope, demoId('tenant', 6));
    expect(suspended.health.reasons.map((reason) => reason.code)).toContain('company_suspended');
    const none = await dashboard.company(scope, demoId('tenant', 7));
    expect(none.health.reasons.map((reason) => reason.code)).toContain('no_subscription');
    const overdue = await dashboard.company(scope, demoId('tenant', 4));
    expect(overdue.health.reasons.map((reason) => reason.code)).toContain('renewal_overdue');
  });

  it('is idempotent: a second run leaves exactly the same set', async () => {
    const now = new Date();
    await seed(now);
    const first = await snapshot();
    const firstCounts = await counts();
    const report = await seed(now);
    expect(report.removed.companies).toBe(9);
    expect(await counts()).toEqual(firstCounts);
    expect(await snapshot()).toEqual(first);
    // And a third time, later the same day.
    await seed(new Date(now.getTime() + 1000));
    expect(await counts()).toEqual(firstCounts);
  });

  it('puts changed demo records back to their first state', async () => {
    const now = new Date();
    await seed(now);
    const first = await snapshot();
    await db.update(schema.tenants).set({ status: 'active', name: 'اسم اتغير' }).where(eq(schema.tenants.id, demoId('tenant', 6)));
    await db.delete(schema.subscriptionEvents).where(eq(schema.subscriptionEvents.tenantId, demoId('tenant', 2)));
    await db.update(schema.users).set({ status: 'disabled', mustChangePassword: true }).where(eq(schema.users.id, demoId('user', 2)));
    await seed(now);
    expect(await snapshot()).toEqual(first);
  });

  it('uses the catalog staff already built instead of creating its own', async () => {
    const productId = uuidv7();
    await db.insert(schema.products).values({ id: productId, code: 'stark', name: 'STARK', status: 'available' });
    const planIds: Record<string, string> = {};
    for (const [code, users] of [['team', 20], ['enterprise', null]] as const) {
      const planId = uuidv7();
      const versionId = uuidv7();
      planIds[code] = planId;
      await db.insert(schema.plans).values({ id: planId, productId, code, currentVersionId: versionId });
      await db.insert(schema.planVersions).values({
        id: versionId, planId, version: 1, priceMinor: 150_000, currency: 'EGP', billingPeriod: 'monthly', trialDays: 7, limits: { users }, features: {},
      });
    }
    const before = { products: await tableRows('products'), plans: await tableRows('plans'), versions: await tableRows('plan_versions') };
    const report = await seed();
    expect(report.catalogCreated).toEqual(['CAPRINA (coming soon, no plans)']);
    expect(report.plans).toMatchObject({ small: 'team', large: 'enterprise', seats: 'team', seatsUsed: 18, seatsState: 'nearly_full' });
    const subs = await db.select().from(schema.subscriptions);
    expect(subs.every((sub) => sub.productId === productId && Object.values(planIds).includes(sub.planId))).toBe(true);
    expect(await db.select().from(schema.users).where(eq(schema.users.tenantId, demoId('tenant', 8)))).toHaveLength(18);

    const removal = await removeDemoSet(db);
    expect(removal.catalogKept).toEqual([]);
    expect({ products: await tableRows('products'), plans: await tableRows('plans'), versions: await tableRows('plan_versions') }).toEqual(before);
  });

  it('refuses, and writes nothing, when the real product is not available', async () => {
    await db.insert(schema.products).values({ id: uuidv7(), code: 'stark', name: 'STARK', status: 'coming_soon' });
    const before = await counts();
    await expect(seed()).rejects.toThrow(DemoRefusedError);
    expect(await counts()).toEqual(before);
    const [product] = await db.select().from(schema.products);
    expect(product?.status).toBe('coming_soon');
  });

  it('fails without changing anything when a real account already has a demo address', async () => {
    await db.insert(schema.users).values({ id: uuidv7(), email: demoEmail('active.owner'), passwordHash: null, platformRole: 'support' });
    const before = await snapshot();
    await expect(seed()).rejects.toThrow();
    expect(await snapshot()).toEqual(before);
  });
});

describe('demo remove', () => {
  it('does nothing on a database without demo records', async () => {
    const real = await insertRealData();
    const before = await snapshot();
    const report = await removeDemoSet(db);
    expect(report).toMatchObject({ companies: 0, users: 0, subscriptions: 0, auditRows: 0, sessions: 0, catalogRows: 0, actorsCleared: 0 });
    expect(await snapshot()).toEqual(before);
    expect(real.tenantId).not.toMatch(new RegExp(`^${DEMO_ID_PREFIX}`));
  });

  it('deletes exactly the demo records: every real row survives unchanged', async () => {
    await insertRealData();
    const before = await snapshot();
    const beforeCounts = await counts();

    const report = await seed();
    expect(report.removed.companies).toBe(0);
    expect((await counts())['tenants']).toBe(beforeCounts['tenants']! + 9);

    const removal = await removeDemoSet(db);
    expect(removal).toMatchObject({ companies: 9, users: 29, subscriptions: 8, catalogKept: [], actorsCleared: 0 });
    expect(removal.catalogRows).toBe(7);
    expect(await counts()).toEqual(beforeCounts);
    expect(await snapshot()).toEqual(before);
    for (const table of ['tenants', 'users', 'subscriptions', 'products', 'plans', 'plan_versions', 'business_activities'] as const) {
      const [rows] = (await db.execute(sql.raw(`SELECT id FROM \`${table}\` WHERE id LIKE '${DEMO_ID_PREFIX}%'`))) as unknown as [Rows];
      expect(rows, table).toHaveLength(0);
    }
    expect(await db.select().from(schema.users).where(like(schema.users.email, '%@demo.axor.test'))).toHaveLength(0);
  });

  it('takes what was done inside a demo company during the trial, and keeps what demo staff did to a real company', async () => {
    const real = await insertRealData();
    const before = await snapshot();
    await seed();
    const demoStaff = demoId('user', 2);
    const demoTenant = demoId('tenant', 7);
    const starkId = demoId('product', 1);
    const at = new Date();
    // Inside a demo company: its owner starts a trial and signs in (rows with ordinary ids).
    const trialId = uuidv7();
    await db.insert(schema.subscriptions).values({
      id: trialId, tenantId: demoTenant, productId: starkId, planId: demoId('plan', 1), status: 'trialing', trialEndsAt: at, currentPeriodEnd: at,
    });
    await db.insert(schema.trialClaims).values({ id: uuidv7(), productId: starkId, tenantId: demoTenant, emailKey: demoEmail('nosub.owner') });
    await db.insert(schema.subscriptionEvents).values({
      id: uuidv7(), subscriptionId: trialId, tenantId: demoTenant, type: 'subscription.trial_started', fromStatus: null, toStatus: 'trialing', actorUserId: demoId('user', 701),
    });
    await db.insert(schema.renewalReminders).values({ id: uuidv7(), subscriptionId: trialId, leadDays: 3, periodEnd: at, sentAt: at });
    await db.insert(schema.refreshSessions).values({
      id: uuidv7(), userId: demoId('user', 701), familyId: uuidv7(), tokenHash: 'b'.repeat(64), expiresAt: new Date(at.getTime() + 86_400_000),
    });
    await db.insert(schema.authTokens).values({
      id: uuidv7(), userId: demoId('user', 701), purpose: 'email_verify', tokenHash: 'c'.repeat(64), email: demoEmail('nosub.owner'), expiresAt: at, createdAt: at,
    });
    await db.insert(schema.idempotencyKeys).values({
      id: uuidv7(), actorUserId: demoStaff, key: 'demo-key', requestHash: 'd'.repeat(64), state: 'done', expiresAt: new Date(at.getTime() + 86_400_000),
    });
    await db.insert(schema.auditLogs).values([
      { id: uuidv7(), tenantId: demoTenant, actorUserId: demoId('user', 701), action: 'auth.login', targetType: 'user', targetId: demoId('user', 701) },
      { id: uuidv7(), tenantId: null, actorUserId: demoStaff, action: 'export.companies', targetType: 'export', targetId: null },
    ]);
    // On the REAL company: demo staff renewed its subscription.
    const realEventId = uuidv7();
    const realAuditId = uuidv7();
    await db.insert(schema.subscriptionEvents).values({
      id: realEventId, subscriptionId: real.subscriptionId, tenantId: real.tenantId, type: 'subscription.renewed', fromStatus: 'active', toStatus: 'active', actorUserId: demoStaff, createdAt: at,
    });
    await db.insert(schema.auditLogs).values({
      id: realAuditId, tenantId: real.tenantId, actorUserId: demoStaff, action: 'subscription.renewed', targetType: 'subscription', targetId: real.subscriptionId, createdAt: at,
    });

    const removal = await removeDemoSet(db);
    expect(removal.actorsCleared).toBe(1);
    expect(removal.subscriptions).toBe(9);

    const after = await snapshot();
    // The real company keeps its two new history rows; the event no longer names the deleted user.
    const [event] = await db.select().from(schema.subscriptionEvents).where(eq(schema.subscriptionEvents.id, realEventId));
    expect(event).toMatchObject({ tenantId: real.tenantId, type: 'subscription.renewed', actorUserId: null });
    const [auditRow] = await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.id, realAuditId));
    expect(auditRow).toMatchObject({ tenantId: real.tenantId, action: 'subscription.renewed', actorUserId: demoStaff });
    // Everything else is exactly what was there before the demo set arrived.
    expect(after['subscription_events']).toHaveLength(before['subscription_events']!.length + 1);
    expect(after['audit_logs']).toHaveLength(before['audit_logs']!.length + 1);
    for (const table of DOMAIN_TABLES) {
      if (table === 'subscription_events' || table === 'audit_logs') continue;
      expect(after[table], table).toEqual(before[table]);
    }
  });

  it('keeps a demo product that a real company subscribed to, and says so', async () => {
    const real = await insertRealData();
    await seed();
    const realOnDemoProduct = uuidv7();
    const otherTenant = uuidv7();
    await db.insert(schema.tenants).values({ id: otherTenant, name: 'شركة حقيقية تانية', status: 'active' });
    await db.insert(schema.subscriptions).values({
      id: realOnDemoProduct, tenantId: otherTenant, productId: demoId('product', 1), planId: demoId('plan', 2), status: 'active',
      trialEndsAt: new Date(), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
    });
    const removal = await removeDemoSet(db);
    expect(removal.catalogKept).toEqual(['stark']);
    expect(removal.companies).toBe(9);
    const [kept] = await db.select().from(schema.subscriptions).where(eq(schema.subscriptions.id, realOnDemoProduct));
    expect(kept?.tenantId).toBe(otherTenant);
    expect(await db.select().from(schema.plans).where(eq(schema.plans.productId, demoId('product', 1)))).toHaveLength(2);
    // CAPRINA had nothing leaning on it: gone.
    expect(await db.select().from(schema.products).where(eq(schema.products.id, demoId('product', 2)))).toHaveLength(0);
    expect(await db.select().from(schema.tenants).where(eq(schema.tenants.id, real.tenantId))).toHaveLength(1);
  });

  it('removes every company the definition lists, whatever state it was left in', async () => {
    await seed();
    await db.update(schema.tenants).set({ status: 'closed', closedAt: new Date() }).where(eq(schema.tenants.id, demoId('tenant', 1)));
    const removal = await removeDemoSet(db);
    expect(removal.companies).toBe(DEMO_COMPANIES.length);
    expect(Object.values(await counts()).every((n) => n === 0)).toBe(true);
  });
});

describe('demo command line', () => {
  const backend = path.resolve(import.meta.dirname, '../../..');
  const run = (command: string, extra: Record<string, string>) =>
    spawnSync(process.execPath, [path.join(backend, 'node_modules/tsx/dist/cli.mjs'), 'src/test/demo/cli.ts', command], {
      cwd: backend,
      env: { ...process.env, ...extra },
      encoding: 'utf8',
      timeout: 60_000,
    });

  it('refuses production with a clear message, exit code 1 and an untouched database', async () => {
    const before = await counts();
    for (const command of ['seed', 'remove']) {
      const result = run(command, { NODE_ENV: 'production' });
      expect(result.status, command).toBe(1);
      expect(result.stderr, command).toContain('Refused: NODE_ENV is production');
      expect(result.stdout, command).toBe('');
    }
    const publicSite = run('seed', { NODE_ENV: 'development', WEB_ORIGIN: 'https://axor.example.com' });
    expect(publicSite.status).toBe(1);
    expect(publicSite.stderr).toContain('looks like production');
    expect(await counts()).toEqual(before);
  });

  it('seeds and removes through the command, and never prints the password', async () => {
    const seeded = run('seed', { NODE_ENV: 'test', WEB_ORIGIN: 'http://localhost:5173' });
    expect(seeded.stderr).toBe('');
    expect(seeded.status).toBe(0);
    expect(seeded.stdout).toContain('Demo set written to axor_test');
    expect(seeded.stdout).toContain('platform.owner@demo.axor.test');
    expect(seeded.stdout).not.toContain(DEMO_DEFAULT_PASSWORD);
    expect((await counts())['tenants']).toBe(9);
    const removed = run('remove', { NODE_ENV: 'test', WEB_ORIGIN: 'http://localhost:5173' });
    expect(removed.status).toBe(0);
    expect(removed.stdout).toContain('9 demo companies');
    expect(Object.values(await counts()).every((n) => n === 0)).toBe(true);
  });
});
