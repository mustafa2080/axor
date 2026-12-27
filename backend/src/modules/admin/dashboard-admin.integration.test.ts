import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ACCOUNT_ONLY_WRITES, buildApp } from '../../app.js';
import { uuidv7 } from '../../common/id.js';
import { loadEnv } from '../../config/env.js';
import { createDatabase } from '../../database/client.js';
import { runMigrations } from '../../database/migrate.js';
import { createCompanyProfileRepository } from '../../database/repositories/company-profile.repository.js';
import { createDashboardAdminRepository } from '../../database/repositories/dashboard-admin.repository.js';
import { createIdempotencyKeysRepository } from '../../database/repositories/idempotency-keys.repository.js';
import { createPlatformUsersAdminRepository } from '../../database/repositories/platform-users-admin.repository.js';
import { createSubscriptionsRepository } from '../../database/repositories/subscriptions.repository.js';
import { createSupportAdminRepository } from '../../database/repositories/support-admin.repository.js';
import { createSupportRepository } from '../../database/repositories/support.repository.js';
import * as schema from '../../database/schema/index.js';
import { truncateDomainTables } from '../../test/db-helpers.js';
import { createAccessTokenService } from '../auth/access-token.js';
import { createAuthService } from '../auth/auth.service.js';
import { hashPassword } from '../auth/password.js';
import { createIdempotency } from '../idempotency/idempotency.js';

// Round 5 on a real MariaDB (axor_test): the platform control dashboard, company profiles, the
// renewal countdown, manual renewal and plan change, staff accounts, search and exports
// (ADR-0047..0052, docs/api/dashboard.md). The clock of the repositories is fixed, so every
// "days remaining" below is exact.
const env = loadEnv(process.env);
const database = createDatabase(env.DATABASE_URL);
const { db } = database;

const PASSWORD = 'correct horse battery staple 42';
const ORIGIN = new URL(env.WEB_ORIGIN).origin;
const ZONE = 'Africa/Cairo';
// 13:00 in Cairo (UTC+3 in October 2026, before the clocks go back on the 29th).
const NOW = Date.parse('2026-10-20T10:00:00.000Z');
const DAY = 86_400_000;
const at = (days: number) => new Date(NOW + days * DAY);
const clock = { now: () => new Date(NOW), timeZone: ZONE };

let app: ReturnType<typeof buildApp>;
let authService: ReturnType<typeof createAuthService> | undefined;
let passwordHash: string;
const tokenCache = new Map<string, string>();
const ids = {
  alpha: '',
  beta: '',
  gamma: '',
  delta: '',
  empty: '',
  product: '',
  basic: '',
  pro: '',
  bare: '',
  subAlpha: '',
  subBeta: '',
  subGamma: '',
  subDelta: '',
  owner: '',
  admin: '',
  support: '',
};

function newApp(appEnv = env) {
  const accessTokens = createAccessTokenService({
    secret: env.JWT_ACCESS_SECRET,
    ttlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
    issuer: 'axor-api',
    audience: 'axor-web',
  });
  const auth = createAuthService({ db, accessTokens, refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS });
  authService = auth;
  return buildApp(appEnv, {
    checkDatabase: () => database.ping(),
    auth,
    subscriptions: createSubscriptionsRepository(db, clock),
    companyProfile: createCompanyProfileRepository(db, clock),
    support: createSupportRepository(db, clock.now),
    supportAdmin: createSupportAdminRepository(db, clock.now),
    dashboardAdmin: createDashboardAdminRepository(db, clock),
    platformUsersAdmin: createPlatformUsersAdminRepository(db),
    idempotency: createIdempotency(createIdempotencyKeysRepository(db)),
  });
}

async function login(email: string, password = PASSWORD): Promise<string> {
  const cached = tokenCache.get(email);
  if (cached !== undefined) return cached;
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { origin: ORIGIN },
    payload: { email, password },
  });
  expect(res.statusCode, `login ${email}`).toBe(200);
  const token = res.json<{ data: { accessToken: string } }>().data.accessToken;
  tokenCache.set(email, token);
  return token;
}

async function call(
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  as: string | null,
  payload?: Record<string, unknown>,
  headers: Record<string, string> = {},
) {
  const token = as === null ? null : await login(as);
  return app.inject({
    method,
    url: `/api/v1${path}`,
    headers: { origin: ORIGIN, ...(token !== null && { authorization: `Bearer ${token}` }), ...headers },
    ...(payload !== undefined && { payload }),
  });
}

const OWNER = 'owner@axor.test';
const ADMIN = 'admin@axor.test';
const SUPPORT = 'support@axor.test';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const dataOf = (res: { json: <T>() => T }) => res.json<{ data: any }>().data;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const metaOf = (res: { json: <T>() => T }) => res.json<{ meta: any }>().meta;
const errorOf = (res: { json: <T>() => T }) => res.json<{ error: { code: string } }>().error.code;
const auditRows = (action: string) =>
  db.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, action));
const subscriptionRow = async (id: string) =>
  (await db.select().from(schema.subscriptions).where(eq(schema.subscriptions.id, id)))[0];
const tenantRow = async (id: string) =>
  (await db.select().from(schema.tenants).where(eq(schema.tenants.id, id)))[0];

/** Fails on any `undefined`, NaN, "null"/"undefined" text or unparsable date anywhere in a body. */
function expectClean(body: string): void {
  expect(body).not.toMatch(/undefined|NaN|Invalid Date|"null"/);
  JSON.parse(body, (key, value: unknown) => {
    if (typeof value === 'string' && /(At|On)$/.test(key)) {
      expect(Number.isNaN(Date.parse(value)), `${key}=${value}`).toBe(false);
    }
    if (typeof value === 'number') expect(Number.isFinite(value), key).toBe(true);
    return value;
  });
}

async function addPlan(code: string, priceMinor: number | null, users: number | null = 5, currency = 'EGP') {
  const planId = uuidv7();
  const versionId = uuidv7();
  await db
    .insert(schema.plans)
    .values({ id: planId, productId: ids.product, code, currentVersionId: priceMinor === null ? null : versionId });
  if (priceMinor !== null) {
    await db.insert(schema.planVersions).values({
      id: versionId,
      planId,
      version: 1,
      priceMinor,
      currency,
      billingPeriod: 'monthly',
      trialDays: 14,
      limits: { users },
      features: {},
    });
  }
  return planId;
}

beforeAll(async () => {
  expect(new URL(env.DATABASE_URL).pathname).toBe('/axor_test');
  await runMigrations(env.DATABASE_URL);
  passwordHash = await hashPassword(PASSWORD);
});

beforeEach(async () => {
  await authService?.drain();
  await truncateDomainTables(db);
  tokenCache.clear();
  for (const key of Object.keys(ids) as Array<keyof typeof ids>) ids[key] = uuidv7();
  await db.insert(schema.tenants).values([
    {
      id: ids.alpha,
      name: 'شركة ألفا للشحن',
      contactEmail: 'info@alpha.test',
      contactPhone: '+201001234567',
      city: 'القاهرة',
      address: '12 شارع النيل',
      commercialRegistrationNo: '12345',
      staffNote: 'عميل مهم: SECRET-STAFF-NOTE',
    },
    // Every optional field null.
    { id: ids.beta, name: 'beta' },
    { id: ids.gamma, name: 'gamma', status: 'suspended' },
    { id: ids.delta, name: '=HYPERLINK("http://evil.test")' },
    { id: ids.empty, name: 'empty co' },
  ]);
  await db.insert(schema.users).values([
    { id: uuidv7(), email: 'boss@alpha.test', passwordHash, tenantId: ids.alpha, tenantRole: 'owner', fullName: 'Boss' },
    { id: uuidv7(), email: 'admin@alpha.test', passwordHash, tenantId: ids.alpha, tenantRole: 'admin' },
    { id: uuidv7(), email: 'member@alpha.test', passwordHash, tenantId: ids.alpha, tenantRole: 'member' },
    { id: uuidv7(), email: 'viewer@alpha.test', passwordHash, tenantId: ids.alpha, tenantRole: 'read_only' },
    { id: uuidv7(), email: 'gone@alpha.test', passwordHash, tenantId: ids.alpha, tenantRole: 'member', status: 'disabled' },
    { id: uuidv7(), email: 'boss@beta.test', passwordHash, tenantId: ids.beta, tenantRole: 'owner' },
    { id: uuidv7(), email: 'boss@delta.test', passwordHash, tenantId: ids.delta, tenantRole: 'owner' },
    { id: ids.owner, email: OWNER, passwordHash, platformRole: 'owner' },
    { id: ids.admin, email: ADMIN, passwordHash, platformRole: 'admin' },
    { id: ids.support, email: SUPPORT, passwordHash, platformRole: 'support' },
  ]);
  await db.insert(schema.products).values({ id: ids.product, code: 'stark', name: 'Stark', status: 'available' });
  ids.basic = await addPlan('basic', 49_900);
  ids.pro = await addPlan('pro', 99_900, null);
  ids.bare = await addPlan('bare', null);
  const base = { productId: ids.product, planId: ids.basic };
  await db.insert(schema.subscriptions).values([
    // Paid, ends in 3 days.
    { ...base, id: ids.subAlpha, tenantId: ids.alpha, status: 'active', currentPeriodEnd: at(3) },
    // Trial, ends in 10 days.
    { ...base, id: ids.subBeta, tenantId: ids.beta, status: 'trialing', trialEndsAt: at(10), currentPeriodEnd: at(10) },
    // Ended 5 days ago.
    { ...base, id: ids.subGamma, tenantId: ids.gamma, status: 'expired', currentPeriodEnd: at(-5) },
    // A plan with no valid version: no price is known.
    { id: ids.subDelta, tenantId: ids.delta, productId: ids.product, planId: ids.bare, status: 'active', currentPeriodEnd: at(20) },
  ]);
  app = newApp();
});

afterAll(async () => {
  await authService?.drain();
  await database.close();
});

describe('the company side: own profile and renewal countdown', () => {
  it('shows every company role its own profile with the renewal of each subscription', async () => {
    for (const email of ['boss@alpha.test', 'admin@alpha.test', 'member@alpha.test', 'viewer@alpha.test']) {
      const res = await call('GET', '/company/profile', email);
      expect(res.statusCode, email).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      const profile = dataOf(res);
      expect(profile).toMatchObject({
        name: 'شركة ألفا للشحن',
        status: 'active',
        contact: {
          email: 'info@alpha.test',
          phone: '+201001234567',
          city: 'القاهرة',
          address: '12 شارع النيل',
          commercialRegistrationNo: '12345',
        },
        seats: { used: 4, limit: 5 },
      });
      expect(profile.subscriptions).toHaveLength(1);
      expect(profile.subscriptions[0].renewal).toEqual({
        endsAt: at(3).toISOString(),
        daysRemaining: 3,
        state: 'active',
        band: 'within_7',
      });
      // The staff note never leaves the platform side: not the field, not its text.
      expect(res.body).not.toMatch(/staffNote|SECRET-STAFF-NOTE/);
      expect(profile).not.toHaveProperty('id');
      expectClean(res.body);
    }
  });

  it('adds the same renewal object to GET /subscriptions', async () => {
    const res = await call('GET', '/subscriptions', 'boss@beta.test');
    expect(res.statusCode).toBe(200);
    expect(dataOf(res)[0].renewal).toEqual({
      endsAt: at(10).toISOString(),
      daysRemaining: 10,
      state: 'trial',
      band: 'within_14',
    });
  });

  it('answers with nulls, never blanks or undefined, when the company gave nothing', async () => {
    await db.delete(schema.subscriptions).where(eq(schema.subscriptions.tenantId, ids.beta));
    const res = await call('GET', '/company/profile', 'boss@beta.test');
    expect(dataOf(res)).toMatchObject({
      name: 'beta',
      contact: { email: null, phone: null, city: null, address: null, commercialRegistrationNo: null },
      seats: { used: 1, limit: null },
      subscriptions: [],
    });
    expectClean(res.body);
  });

  it('lets owner and admin change the contact details, normalises them, and audits field names only', async () => {
    const res = await call('PATCH', '/company/profile', 'admin@alpha.test', {
      email: '  Sales@Alpha.Test ',
      phone: '٠١٠ ١٢٣-٤٥٦٧٨',
      city: '   ',
      address: null,
    });
    expect(res.statusCode).toBe(200);
    expect(dataOf(res).contact).toEqual({
      email: 'sales@alpha.test',
      phone: '01012345678',
      city: null,
      address: null,
      commercialRegistrationNo: '12345',
    });
    expect(await tenantRow(ids.alpha)).toMatchObject({ city: null, address: null, staffNote: 'عميل مهم: SECRET-STAFF-NOTE' });
    const [audit] = await auditRows('tenant.contact_updated');
    expect(audit).toMatchObject({ tenantId: ids.alpha, targetId: ids.alpha });
    expect(((audit?.metadata ?? { fields: [] }) as { fields: string[] }).fields.sort()).toEqual(['address', 'city', 'email', 'phone']);
    expect(JSON.stringify(audit?.metadata ?? null)).not.toMatch(/sales@alpha|01012345678/);
    // The same values again: nothing changed, so nothing new in the trail.
    expect((await call('PATCH', '/company/profile', 'boss@alpha.test', { email: 'sales@alpha.test' })).statusCode).toBe(200);
    expect(await auditRows('tenant.contact_updated')).toHaveLength(1);
  });

  it('refuses members and read-only users, bad formats, unknown fields and an empty change', async () => {
    for (const email of ['member@alpha.test', 'viewer@alpha.test', OWNER]) {
      expect((await call('PATCH', '/company/profile', email, { city: 'x' })).statusCode, email).toBe(403);
    }
    const bad: Array<Record<string, unknown>> = [
      { email: 'not-an-email' },
      { phone: '12' },
      { phone: 'call me' },
      { commercialRegistrationNo: '=1+1' },
      { city: 'a\u0000b' },
      { city: 'x'.repeat(101) },
      { staffNote: 'mine now' },
      { name: 'renamed' },
      { status: 'active' },
      { tenantId: ids.beta, city: 'x' },
      {},
    ];
    for (const body of bad) {
      const res = await call('PATCH', '/company/profile', 'boss@alpha.test', body);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
    }
    expect(await auditRows('tenant.contact_updated')).toHaveLength(0);
    expect((await tenantRow(ids.alpha))?.contactEmail).toBe('info@alpha.test');
  });

  it('never lets a company user reach another company (and tells them nothing about it)', async () => {
    // There is no way to name a company on the company routes.
    expect((await call('GET', `/company/profile?tenantId=${ids.alpha}`, 'boss@beta.test')).statusCode).toBe(400);
    const own = await call('GET', '/company/profile', 'boss@beta.test');
    expect(own.body).not.toMatch(/ألفا|alpha|12345/);
    // The staff routes answer 403 for an existing company and for a random id alike.
    const urls = [
      `/admin/tenants/${ids.alpha}`,
      `/admin/tenants/${uuidv7()}`,
      `/admin/tenants/${ids.alpha}/members`,
      `/admin/tenants/${ids.alpha}/events`,
      '/admin/renewals',
      '/admin/renewals/calendar',
      '/admin/dashboard',
      '/admin/search?q=alpha',
      '/admin/exports/companies.csv',
    ];
    const answers = new Set<string>();
    for (const url of urls) {
      const res = await call('GET', url, 'boss@beta.test');
      expect(res.statusCode, url).toBe(403);
      expect(res.body).not.toMatch(/ألفا|alpha\.test|SECRET/);
      answers.add(res.body);
    }
    expect(answers.size).toBe(1);
    const write = await call('POST', `/admin/subscriptions/${ids.subAlpha}/renew`, 'boss@beta.test', { days: 30 });
    expect(write.statusCode).toBe(403);
    expect((await subscriptionRow(ids.subAlpha))?.currentPeriodEnd).toEqual(at(3));
    // A suspended company's people are locked out of the profile like everything else.
    await db.update(schema.tenants).set({ status: 'suspended' }).where(eq(schema.tenants.id, ids.beta));
    expect([401, 403]).toContain((await call('GET', '/company/profile', 'boss@beta.test')).statusCode);
  });
});

describe('GET /admin/dashboard', () => {
  it('gives real figures to owner, admin and support', async () => {
    for (const email of [OWNER, ADMIN, SUPPORT]) {
      const res = await call('GET', '/admin/dashboard', email);
      expect(res.statusCode, email).toBe(200);
      expect(dataOf(res)).toEqual({
        generatedAt: new Date(NOW).toISOString(),
        timeZone: ZONE,
        today: '2026-10-20',
        companies: { active: 4, suspended: 1, closed: 0, total: 5, newLast30Days: 5 },
        subscriptions: { trialing: 1, active: 2, past_due: 0, canceled: 0, expired: 1, total: 4 },
        renewals: { overdue: 1, within7: 1, within14: 2, within30: 3, overdueLookbackDays: 90 },
        trialsEnding: { within7: 0, within14: 1, within30: 1 },
        seatsInUse: 6,
      });
    }
  });

  it('is all zeros on an empty platform, and takes no parameters', async () => {
    await db.delete(schema.subscriptions);
    const res = await call('GET', '/admin/dashboard', OWNER);
    expect(dataOf(res).renewals).toEqual({ overdue: 0, within7: 0, within14: 0, within30: 0, overdueLookbackDays: 90 });
    expect(dataOf(res).subscriptions.total).toBe(0);
    expectClean(res.body);
    expect((await call('GET', '/admin/dashboard?x=1', OWNER)).statusCode).toBe(400);
  });

  it('counts a day by the platform calendar: a subscription ending late on day 7 is "within 7"', async () => {
    // 20 Oct 13:00 Cairo + 7 days and 10 hours = 27 Oct 23:00 Cairo: still day 7.
    await db
      .update(schema.subscriptions)
      .set({ currentPeriodEnd: new Date(NOW + 7 * DAY + 10 * 3_600_000) })
      .where(eq(schema.subscriptions.id, ids.subDelta));
    expect(dataOf(await call('GET', '/admin/dashboard', OWNER)).renewals.within7).toBe(2);
    // One more hour is 28 Oct 00:00 Cairo: day 8.
    await db
      .update(schema.subscriptions)
      .set({ currentPeriodEnd: new Date(NOW + 7 * DAY + 11 * 3_600_000) })
      .where(eq(schema.subscriptions.id, ids.subDelta));
    expect(dataOf(await call('GET', '/admin/dashboard', OWNER)).renewals.within7).toBe(1);
  });
});

describe('GET /admin/renewals', () => {
  const names = (res: { json: <T>() => T }) => (dataOf(res) as Array<{ tenantName: string }>).map((row) => row.tenantName);

  it('lists the nearest first with company, plan, countdown and price', async () => {
    const res = await call('GET', '/admin/renewals', SUPPORT);
    expect(res.statusCode).toBe(200);
    expect(names(res)).toEqual(['شركة ألفا للشحن', 'beta', '=HYPERLINK("http://evil.test")']);
    expect(dataOf(res)[0]).toEqual({
      subscriptionId: ids.subAlpha,
      tenantId: ids.alpha,
      tenantName: 'شركة ألفا للشحن',
      tenantStatus: 'active',
      productCode: 'stark',
      productName: 'Stark',
      planCode: 'basic',
      status: 'active',
      entitled: true,
      renewal: { endsAt: at(3).toISOString(), daysRemaining: 3, state: 'active', band: 'within_7' },
      price: { priceMinor: 49_900, currency: 'EGP', billingPeriod: 'monthly' },
    });
    // No valid plan version: the price is null, not zero and not an invented currency.
    expect(dataOf(res)[2].price).toBeNull();
    expect(metaOf(res)).toEqual({ limit: 50, nextCursor: null });
    expectClean(res.body);
  });

  it('filters by window, overdue, product and status', async () => {
    expect(names(await call('GET', '/admin/renewals?within=7', OWNER))).toEqual(['شركة ألفا للشحن']);
    expect(names(await call('GET', '/admin/renewals?within=14', OWNER))).toEqual(['شركة ألفا للشحن', 'beta']);
    const overdue = await call('GET', '/admin/renewals?within=7&includeOverdue=true', OWNER);
    expect(names(overdue)).toEqual(['gamma', 'شركة ألفا للشحن']);
    expect(dataOf(overdue)[0].renewal).toEqual({
      endsAt: at(-5).toISOString(),
      daysRemaining: -5,
      state: 'expired',
      band: 'overdue',
    });
    expect(names(await call('GET', '/admin/renewals?within=all&status=trialing', OWNER))).toEqual(['beta']);
    expect(names(await call('GET', '/admin/renewals?productCode=stark&within=7', OWNER))).toEqual(['شركة ألفا للشحن']);
    expect(names(await call('GET', '/admin/renewals?productCode=nope', OWNER))).toEqual([]);
    // Canceled subscriptions are not waiting for a renewal.
    await db.update(schema.subscriptions).set({ status: 'canceled' }).where(eq(schema.subscriptions.id, ids.subAlpha));
    expect(names(await call('GET', '/admin/renewals?within=7', OWNER))).toEqual([]);
    // Ended more than 90 days ago: no longer "overdue".
    await db.update(schema.subscriptions).set({ currentPeriodEnd: at(-91) }).where(eq(schema.subscriptions.id, ids.subGamma));
    expect(names(await call('GET', '/admin/renewals?within=7&includeOverdue=true', OWNER))).toEqual([]);
  });

  it('pages by cursor without repeating or skipping, also when end dates are equal', async () => {
    await db.update(schema.subscriptions).set({ currentPeriodEnd: at(3) });
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 6; page += 1) {
      const suffix: string = cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`;
      const res = await call('GET', `/admin/renewals?limit=1${suffix}`, OWNER);
      expect(res.statusCode).toBe(200);
      seen.push(...(dataOf(res) as Array<{ subscriptionId: string }>).map((row) => row.subscriptionId));
      cursor = metaOf(res).nextCursor as string | null;
      if (cursor === null) break;
    }
    expect(seen).toEqual([ids.subAlpha, ids.subBeta, ids.subGamma, ids.subDelta].sort());
  });

  it('rejects junk input', async () => {
    for (const query of ['within=8', 'limit=0', 'limit=101', 'cursor=zzz', 'status=nope', 'includeOverdue=yes', 'offset=5', 'tenantId=x']) {
      expect((await call('GET', `/admin/renewals?${query}`, OWNER)).statusCode, query).toBe(400);
    }
  });
});

describe('GET /admin/renewals/calendar and /forecast', () => {
  it('puts each end date on its day in the platform time zone', async () => {
    // 31 Oct 22:30 UTC is already 1 Nov 00:30 in Cairo (UTC+2 after the clocks went back).
    await db
      .update(schema.subscriptions)
      .set({ currentPeriodEnd: new Date('2026-10-31T22:30:00.000Z') })
      .where(eq(schema.subscriptions.id, ids.subDelta));
    const october = dataOf(await call('GET', '/admin/renewals/calendar?month=2026-10', OWNER));
    expect(october).toMatchObject({ month: '2026-10', timeZone: ZONE, itemsPerDay: 5, total: 3 });
    expect(october.days).toHaveLength(31);
    const filled = (october.days as Array<{ date: string; count: number; trials: number; items: unknown[] }>).filter(
      (day) => day.count > 0,
    );
    expect(filled.map((day) => [day.date, day.count, day.trials, day.items.length])).toEqual([
      ['2026-10-15', 1, 0, 1],
      ['2026-10-23', 1, 0, 1],
      ['2026-10-30', 1, 1, 1],
    ]);
    const november = dataOf(await call('GET', '/admin/renewals/calendar?month=2026-11', OWNER));
    expect(november.days).toHaveLength(30);
    expect(november.total).toBe(1);
    expect(november.days[0]).toMatchObject({ date: '2026-11-01', count: 1 });
    expect(november.days[0].items[0].tenantId).toBe(ids.delta);
  });

  it('keeps the count exact and the items bounded on a busy day', async () => {
    const rows = Array.from({ length: 8 }, (_, i) => ({
      id: uuidv7(),
      tenantId: uuidv7(),
      productId: ids.product,
      planId: ids.basic,
      status: 'active' as const,
      currentPeriodEnd: new Date(NOW + 3 * DAY + i * 60_000),
    }));
    await db.insert(schema.tenants).values(rows.map((row, i) => ({ id: row.tenantId, name: `busy-${i}` })));
    await db.insert(schema.subscriptions).values(rows);
    const month = dataOf(await call('GET', '/admin/renewals/calendar?month=2026-10', OWNER));
    const day = (month.days as Array<{ date: string; count: number; items: Array<{ tenantName: string }> }>).find(
      (entry) => entry.date === '2026-10-23',
    );
    expect(day?.count).toBe(9);
    expect(day?.items.map((item) => item.tenantName)).toEqual(['شركة ألفا للشحن', 'busy-0', 'busy-1', 'busy-2', 'busy-3']);
  });

  it('one day in full: every subscription of the day, same rule as the month, staff only', async () => {
    const rows = Array.from({ length: 8 }, (_, i) => ({
      id: uuidv7(),
      tenantId: uuidv7(),
      productId: ids.product,
      planId: ids.basic,
      status: i === 7 ? ('canceled' as const) : ('active' as const),
      currentPeriodEnd: new Date(NOW + 3 * DAY + i * 60_000),
    }));
    await db.insert(schema.tenants).values(rows.map((row, i) => ({ id: row.tenantId, name: `busy-${i}` })));
    await db.insert(schema.subscriptions).values(rows);
    const day = dataOf(await call('GET', '/admin/renewals/calendar/day?date=2026-10-23', SUPPORT));
    expect(day).toMatchObject({ date: '2026-10-23', timeZone: ZONE, limit: 200 });
    // Eight of the nine (the canceled one is left out), earliest first: more than the month's five.
    expect((day.items as Array<{ tenantName: string }>).map((item) => item.tenantName)).toEqual([
      'شركة ألفا للشحن',
      ...Array.from({ length: 7 }, (_, i) => `busy-${i}`),
    ]);
    const month = dataOf(await call('GET', '/admin/renewals/calendar?month=2026-10', OWNER));
    const sameDay = (month.days as Array<{ date: string; count: number }>).find((entry) => entry.date === '2026-10-23');
    expect(sameDay?.count).toBe(day.items.length);
    expect(dataOf(await call('GET', '/admin/renewals/calendar/day?date=2026-10-02', OWNER)).items).toEqual([]);
    for (const date of ['2026-02-30', '2026-13-01', '2026-10', '26-10-23', 'x']) {
      expect((await call('GET', `/admin/renewals/calendar/day?date=${date}`, OWNER)).statusCode, date).toBe(400);
    }
    expect((await call('GET', '/admin/renewals/calendar/day', OWNER)).statusCode).toBe(400);
  });

  it('defaults to the current month and rejects a month that does not exist', async () => {
    expect((await call('GET', '/admin/renewals/calendar', SUPPORT)).statusCode).toBe(200);
    for (const month of ['2026-13', '2026-00', '26-10', '2026-1', 'x']) {
      expect((await call('GET', `/admin/renewals/calendar?month=${month}`, OWNER)).statusCode, month).toBe(400);
    }
  });

  it('forecasts 30 days by week and currency, trial apart from paid, and never invents a price', async () => {
    // A second currency: sums stay apart, nothing is converted.
    const usdPlan = await addPlan('usd', 2_000, 5, 'USD');
    const tenantId = uuidv7();
    await db.insert(schema.tenants).values({ id: tenantId, name: 'usd co' });
    await db.insert(schema.subscriptions).values({
      id: uuidv7(),
      tenantId,
      productId: ids.product,
      planId: usdPlan,
      status: 'active',
      currentPeriodEnd: at(4),
    });
    const res = await call('GET', '/admin/renewals/forecast', SUPPORT);
    expect(res.statusCode).toBe(200);
    const forecast = dataOf(res);
    expect(forecast).toMatchObject({ timeZone: ZONE, days: 30, from: '2026-10-20', to: '2026-11-19' });
    expect(forecast.weeks.map((week: { from: string; to: string }) => [week.from, week.to])).toEqual([
      ['2026-10-20', '2026-10-26'],
      ['2026-10-27', '2026-11-02'],
      ['2026-11-03', '2026-11-09'],
      ['2026-11-10', '2026-11-16'],
      // Day 30 itself is inside "within 30 days" (ADR-0054), so the last week has three days.
      ['2026-11-17', '2026-11-19'],
    ]);
    expect(forecast.weeks[0].paid).toEqual({
      count: 2,
      unpriced: 0,
      amounts: [
        { currency: 'EGP', count: 1, amountMinor: 49_900 },
        { currency: 'USD', count: 1, amountMinor: 2_000 },
      ],
    });
    expect(forecast.weeks[1].trial).toEqual({ count: 1, unpriced: 0, amounts: [{ currency: 'EGP', count: 1, amountMinor: 49_900 }] });
    // The subscription without a valid plan version is counted, but adds to no amount.
    expect(forecast.weeks[2].paid).toEqual({ count: 1, unpriced: 1, amounts: [] });
    expect(forecast.totals.paid.count).toBe(3);
    expect(forecast.totals.paid.unpriced).toBe(1);
    expect(forecast.totals.trial.count).toBe(1);
    expectClean(res.body);
  });
});

describe('GET /admin/tenants/:id and its lists', () => {
  it('shows staff the whole company: contact, note, seats, subscriptions, health', async () => {
    const res = await call('GET', `/admin/tenants/${ids.alpha}`, SUPPORT);
    expect(res.statusCode).toBe(200);
    const company = dataOf(res);
    expect(company).toMatchObject({
      id: ids.alpha,
      name: 'شركة ألفا للشحن',
      status: 'active',
      closedAt: null,
      staffNote: 'عميل مهم: SECRET-STAFF-NOTE',
      contact: { email: 'info@alpha.test', city: 'القاهرة' },
      members: { active: 4, invited: 0, disabled: 1, total: 5 },
      seats: { used: 4, limit: 5 },
      lastMemberActivityAt: null,
    });
    expect(company.subscriptions[0]).toMatchObject({
      id: ids.subAlpha,
      planCode: 'basic',
      renewal: { daysRemaining: 3, band: 'within_7' },
    });
    expect(company.health.level).toBe('at_risk');
    expect(company.health.reasons.map((reason: { code: string }) => reason.code)).toEqual(
      expect.arrayContaining(['renewal_within_7', 'no_recent_sign_in']),
    );
    expectClean(res.body);
  });

  it('holds together when every optional field is null and nothing exists yet', async () => {
    const res = await call('GET', `/admin/tenants/${ids.empty}`, OWNER);
    expect(res.statusCode).toBe(200);
    expect(dataOf(res)).toMatchObject({
      staffNote: null,
      closedAt: null,
      contact: { email: null, phone: null, city: null, address: null, commercialRegistrationNo: null },
      members: { active: 0, invited: 0, disabled: 0, total: 0 },
      seats: { used: 0, limit: null },
      subscriptions: [],
      lastMemberActivityAt: null,
      // Nobody ever signed in and nothing is subscribed: both are said, the worse one first.
      health: {
        level: 'at_risk',
        reasons: [
          { code: 'no_recent_sign_in', severity: 'at_risk' },
          { code: 'no_subscription', severity: 'attention' },
        ],
      },
    });
    expectClean(res.body);
    for (const list of ['members', 'events']) {
      const empty = await call('GET', `/admin/tenants/${ids.empty}/${list}`, OWNER);
      expect(dataOf(empty)).toEqual([]);
      expect(metaOf(empty)).toEqual({ limit: 50, nextCursor: null });
    }
  });

  it('marks a suspended company critical, and answers 404 for an unknown or malformed id', async () => {
    const gamma = dataOf(await call('GET', `/admin/tenants/${ids.gamma}`, OWNER));
    expect(gamma.health.level).toBe('critical');
    expect(gamma.health.reasons[0]).toEqual({ code: 'company_suspended', severity: 'critical' });
    expect((await call('GET', `/admin/tenants/${uuidv7()}`, OWNER)).statusCode).toBe(404);
    expect((await call('GET', `/admin/tenants/${uuidv7()}/members`, OWNER)).statusCode).toBe(404);
    expect((await call('GET', `/admin/tenants/${uuidv7()}/events`, OWNER)).statusCode).toBe(404);
    expect((await call('GET', '/admin/tenants/not-an-id', OWNER)).statusCode).toBe(400);
  });

  it('pages the members with their last activity, and derives it from sessions', async () => {
    await login('boss@alpha.test');
    const all: Array<{ email: string; lastSeenAt: string | null; role: string; status: string }> = [];
    let cursor: string | null = null;
    for (let page = 0; page < 5; page += 1) {
      const suffix: string = cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`;
      const res = await call('GET', `/admin/tenants/${ids.alpha}/members?limit=2${suffix}`, SUPPORT);
      expect(res.statusCode).toBe(200);
      expect(res.body).not.toMatch(/passwordHash|password/i);
      all.push(...dataOf(res));
      cursor = metaOf(res).nextCursor as string | null;
      if (cursor === null) break;
    }
    expect(all.map((member) => member.email).sort()).toEqual(
      ['admin@alpha.test', 'boss@alpha.test', 'gone@alpha.test', 'member@alpha.test', 'viewer@alpha.test'],
    );
    const boss = all.find((member) => member.email === 'boss@alpha.test');
    expect(boss?.lastSeenAt).not.toBeNull();
    expect(Number.isNaN(Date.parse(boss?.lastSeenAt ?? ''))).toBe(false);
    expect(all.find((member) => member.email === 'viewer@alpha.test')?.lastSeenAt).toBeNull();
    // The company profile now has activity on record too.
    expect(dataOf(await call('GET', `/admin/tenants/${ids.alpha}`, OWNER)).lastMemberActivityAt).not.toBeNull();
  });

  it('lets staff edit contact details and the internal note, audited without the values', async () => {
    const res = await call('PATCH', `/admin/tenants/${ids.beta}`, ADMIN, {
      staffNote: 'يتصل يوم الأحد\nسطر ثاني',
      phone: '+20 100 000 0000',
    });
    expect(res.statusCode).toBe(200);
    expect(dataOf(res)).toMatchObject({ staffNote: 'يتصل يوم الأحد\nسطر ثاني', contact: { phone: '+201000000000' } });
    const [audit] = await auditRows('tenant.profile_updated');
    expect(audit).toMatchObject({ actorUserId: ids.admin, tenantId: ids.beta, targetId: ids.beta });
    expect(JSON.stringify(audit?.metadata)).not.toMatch(/الأحد|201000000000/);
    // Blank clears it.
    expect(dataOf(await call('PATCH', `/admin/tenants/${ids.beta}`, OWNER, { staffNote: '  ' })).staffNote).toBeNull();
    // The company still cannot see the note field.
    expect((await call('GET', '/company/profile', 'boss@beta.test')).body).not.toMatch(/staffNote/);
    // Support reads only; name and status are not editable here; unknown company is 404.
    expect((await call('PATCH', `/admin/tenants/${ids.beta}`, SUPPORT, { staffNote: 'x' })).statusCode).toBe(403);
    expect((await call('PATCH', `/admin/tenants/${ids.beta}`, OWNER, { name: 'x' })).statusCode).toBe(400);
    expect((await call('PATCH', `/admin/tenants/${ids.beta}`, OWNER, { status: 'closed' })).statusCode).toBe(400);
    expect((await call('PATCH', `/admin/tenants/${ids.beta}`, OWNER, {})).statusCode).toBe(400);
    expect((await call('PATCH', `/admin/tenants/${uuidv7()}`, OWNER, { city: 'x' })).statusCode).toBe(404);
  });
});

describe('manual renewal and plan change', () => {
  const renew = (id: string, body: Record<string, unknown>, as = ADMIN, headers: Record<string, string> = {}) =>
    call('POST', `/admin/subscriptions/${id}/renew`, as, body, headers);

  it('adds days to the current end of a running subscription, with event and audit', async () => {
    const res = await renew(ids.subAlpha, { days: 30 });
    expect(res.statusCode).toBe(200);
    expect((await subscriptionRow(ids.subAlpha))?.currentPeriodEnd).toEqual(at(33));
    const events = await db.select().from(schema.subscriptionEvents);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'subscription.renewed', fromStatus: 'active', toStatus: 'active', actorUserId: ids.admin });
    const [audit] = await auditRows('subscription.renewed');
    expect(audit?.metadata).toMatchObject({
      mode: 'days',
      days: 30,
      previousPeriodEnd: at(3).toISOString(),
      periodEnd: at(33).toISOString(),
    });
    // The timeline of the company shows it.
    const timeline = dataOf(await call('GET', `/admin/tenants/${ids.alpha}/events`, SUPPORT));
    expect(timeline).toHaveLength(1);
    expect(timeline[0]).toMatchObject({
      subscriptionId: ids.subAlpha,
      productCode: 'stark',
      type: 'subscription.renewed',
      actorEmail: ADMIN,
    });
  });

  it('counts from now for an ended subscription, turns a trial into a paid one, and accepts an exact date', async () => {
    expect((await renew(ids.subGamma, { days: 30 })).statusCode).toBe(200);
    expect(await subscriptionRow(ids.subGamma)).toMatchObject({ status: 'active', currentPeriodEnd: at(30) });
    expect((await renew(ids.subBeta, { until: at(40).toISOString() })).statusCode).toBe(200);
    expect(await subscriptionRow(ids.subBeta)).toMatchObject({ status: 'active', currentPeriodEnd: at(40) });
  });

  it('refuses a past date, more than five years, junk, and non-managers', async () => {
    expect((await renew(ids.subAlpha, { until: at(-1).toISOString() })).statusCode).toBe(400);
    expect((await renew(ids.subAlpha, { until: at(365 * 6).toISOString() })).statusCode).toBe(400);
    for (const body of [{}, { days: 30, until: at(9).toISOString() }, { days: 0 }, { days: 1.5 }, { days: 2000 }, { until: 'tomorrow' }, { days: 5, tenantId: ids.beta }]) {
      expect((await renew(ids.subAlpha, body)).statusCode, JSON.stringify(body)).toBe(400);
    }
    expect((await renew(ids.subAlpha, { days: 30 }, SUPPORT)).statusCode).toBe(403);
    expect((await renew(uuidv7(), { days: 30 })).statusCode).toBe(404);
    expect((await subscriptionRow(ids.subAlpha))?.currentPeriodEnd).toEqual(at(3));
    expect(await db.select().from(schema.subscriptionEvents)).toHaveLength(0);
  });

  it('brings a canceled subscription back (the state rules allow canceled -> active)', async () => {
    await db
      .update(schema.subscriptions)
      .set({ status: 'canceled', canceledAt: at(-1) })
      .where(eq(schema.subscriptions.id, ids.subDelta));
    expect((await renew(ids.subDelta, { days: 30 })).statusCode).toBe(200);
    // Canceled is not "running": the days count from now, not from the old end date.
    expect(await subscriptionRow(ids.subDelta)).toMatchObject({ status: 'active', canceledAt: null, currentPeriodEnd: at(30) });
  });

  it('refuses to work from a stale screen (expectedPeriodEnd)', async () => {
    const stale = await renew(ids.subAlpha, { days: 30, expectedPeriodEnd: at(2).toISOString() });
    expect(stale.statusCode).toBe(409);
    expect((await renew(ids.subAlpha, { days: 30, expectedPeriodEnd: null })).statusCode).toBe(409);
    expect((await subscriptionRow(ids.subAlpha))?.currentPeriodEnd).toEqual(at(3));
    expect((await renew(ids.subAlpha, { days: 30, expectedPeriodEnd: at(3).toISOString() })).statusCode).toBe(200);
  });

  it('two staff renewing at the same moment: one wins, one is told, the time is added once', async () => {
    const body = { days: 30, expectedPeriodEnd: at(3).toISOString() };
    await login(OWNER);
    await login(ADMIN);
    const answers = await Promise.all([renew(ids.subAlpha, body, OWNER), renew(ids.subAlpha, body, ADMIN)]);
    expect(answers.map((res) => res.statusCode).sort()).toEqual([200, 409]);
    expect((await subscriptionRow(ids.subAlpha))?.currentPeriodEnd).toEqual(at(33));
    expect(await db.select().from(schema.subscriptionEvents)).toHaveLength(1);
    expect(await auditRows('subscription.renewed')).toHaveLength(1);
  });

  it('a retry with the same Idempotency-Key replays the first answer instead of adding time twice', async () => {
    const key = { 'idempotency-key': 'renew-alpha-0001-abcdef' };
    const first = await renew(ids.subAlpha, { days: 30 }, ADMIN, key);
    const second = await renew(ids.subAlpha, { days: 30 }, ADMIN, key);
    expect([first.statusCode, second.statusCode]).toEqual([200, 200]);
    expect(second.body).toBe(first.body);
    expect((await subscriptionRow(ids.subAlpha))?.currentPeriodEnd).toEqual(at(33));
    expect(await db.select().from(schema.subscriptionEvents)).toHaveLength(1);
  });

  it('moves a running subscription to another plan of the same product', async () => {
    const change = (id: string, planCode: string, as = ADMIN) =>
      call('POST', `/admin/subscriptions/${id}/change-plan`, as, { planCode });
    const res = await change(ids.subAlpha, 'pro');
    expect(res.statusCode).toBe(200);
    expect(await subscriptionRow(ids.subAlpha)).toMatchObject({
      planId: ids.pro,
      pinnedPlanVersionId: null,
      status: 'active',
      currentPeriodEnd: at(3),
    });
    const [audit] = await auditRows('subscription.plan_changed');
    expect(audit?.metadata).toMatchObject({ fromPlanCode: 'basic', toPlanCode: 'pro' });
    // The company sees the new plan and its (unlimited) seats at once.
    const profile = dataOf(await call('GET', '/company/profile', 'boss@alpha.test'));
    expect(profile.subscriptions[0].planCode).toBe('pro');
    expect(profile.seats).toEqual({ used: 4, limit: null });

    expect((await change(ids.subAlpha, 'pro')).statusCode).toBe(409); // already there
    expect((await change(ids.subAlpha, 'bare')).statusCode).toBe(404); // no valid version
    expect((await change(ids.subAlpha, 'nope')).statusCode).toBe(404);
    expect((await change(ids.subGamma, 'pro')).statusCode).toBe(409); // not running
    expect((await change(ids.subBeta, 'pro', SUPPORT)).statusCode).toBe(403);
    expect((await change(ids.subBeta, 'PRO; drop')).statusCode).toBe(400);
    await db.update(schema.plans).set({ status: 'archived' }).where(eq(schema.plans.id, ids.pro));
    expect((await change(ids.subBeta, 'pro')).statusCode).toBe(404); // archived
    expect(await auditRows('subscription.plan_changed')).toHaveLength(1);
  });
});

describe('GET /admin/subscriptions and the action responses carry the renewal object', () => {
  it('pages by cursor: same rows in the same order as one big page, no row twice or missed (round 6)', async () => {
    // Rows that share one created_at, so the id tie-break is what keeps the order total.
    const sameInstant = new Date('2026-01-05T10:00:00.000Z');
    for (let index = 0; index < 5; index += 1) {
      const tenantId = uuidv7();
      await db.insert(schema.tenants).values({ id: tenantId, name: `cursor co ${index}` });
      await db.insert(schema.subscriptions).values({
        id: uuidv7(),
        tenantId,
        productId: ids.product,
        planId: ids.basic,
        status: index % 2 === 0 ? 'active' : 'trialing',
        currentPeriodEnd: at(20),
        createdAt: sameInstant,
      });
    }
    for (const filter of ['', '&status=active']) {
      const whole: Array<{ id: string }> = dataOf(await call('GET', `/admin/subscriptions?limit=100${filter}`, SUPPORT));
      expect(whole.length).toBeGreaterThanOrEqual(3);
      const walked: string[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < 50; page += 1) {
        const res = await call('GET', `/admin/subscriptions?limit=2${filter}${cursor === null ? '' : `&cursor=${cursor}`}`, SUPPORT);
        expect(res.statusCode).toBe(200);
        const body = res.json<{ data: Array<{ id: string }>; meta: { nextCursor: string | null } }>();
        walked.push(...body.data.map((row) => row.id));
        cursor = body.meta.nextCursor;
        if (cursor === null) break;
        expect(body.data).toHaveLength(2);
      }
      expect(walked).toEqual(whole.map((row) => row.id));
    }
  });

  it('refuses a cursor together with an offset, and anything that is not a cursor', async () => {
    const first = await call('GET', '/admin/subscriptions?limit=1', SUPPORT);
    const cursor = first.json<{ meta: { nextCursor: string | null } }>().meta.nextCursor;
    expect(cursor).not.toBeNull();
    expect((await call('GET', `/admin/subscriptions?limit=1&offset=1&cursor=${cursor}`, SUPPORT)).statusCode).toBe(400);
    expect((await call('GET', '/admin/subscriptions?cursor=not-a-cursor', SUPPORT)).statusCode).toBe(400);
    // The old way still works, and still says where the next page starts.
    const old = await call('GET', '/admin/subscriptions?limit=1&offset=1', SUPPORT);
    expect(old.statusCode).toBe(200);
    expect(old.json<{ meta: { offset: number } }>().meta.offset).toBe(1);
  });

  it('gives every row the same renewal the company sees, null-safe', async () => {
    // A subscription with no end date at all.
    const tenantId = uuidv7();
    await db.insert(schema.tenants).values({ id: tenantId, name: 'no end co' });
    const noEnd = uuidv7();
    await db
      .insert(schema.subscriptions)
      .values({ id: noEnd, tenantId, productId: ids.product, planId: ids.basic, status: 'past_due' });
    const res = await call('GET', '/admin/subscriptions?limit=100', SUPPORT);
    expect(res.statusCode).toBe(200);
    const rows: Array<{ id: string; renewal: unknown }> = dataOf(res);
    const renewalOfRow = (id: string) => rows.find((row) => row.id === id)?.renewal;
    expect(renewalOfRow(ids.subAlpha)).toEqual({ endsAt: at(3).toISOString(), daysRemaining: 3, state: 'active', band: 'within_7' });
    expect(renewalOfRow(ids.subBeta)).toEqual({ endsAt: at(10).toISOString(), daysRemaining: 10, state: 'trial', band: 'within_14' });
    expect(renewalOfRow(ids.subGamma)).toMatchObject({ endsAt: at(-5).toISOString(), daysRemaining: -5, band: 'overdue' });
    expect(renewalOfRow(noEnd)).toMatchObject({ endsAt: null, daysRemaining: null });
    // The company sees exactly the same object for its own subscription.
    const own = dataOf(await call('GET', '/subscriptions', 'boss@alpha.test'));
    expect(own[0].renewal).toEqual(renewalOfRow(ids.subAlpha));
    expectClean(res.body);
  });

  it('returns the new countdown from an action', async () => {
    const res = await call('POST', `/admin/subscriptions/${ids.subGamma}/renew`, ADMIN, { days: 30 });
    expect(res.statusCode).toBe(200);
    expect(dataOf(res).renewal).toEqual({ endsAt: at(30).toISOString(), daysRemaining: 30, state: 'active', band: 'within_30' });
  });

  it('activate on an already active subscription is not a no-op: it sets the end date given, even an earlier one', async () => {
    // Alpha is active until day 3. "Activate" with day 2 moves the end BACK; with day 40, forward.
    const shorter = await call('POST', `/admin/subscriptions/${ids.subAlpha}/activate`, ADMIN, {
      currentPeriodEnd: at(2).toISOString(),
    });
    expect(shorter.statusCode).toBe(200);
    expect(dataOf(shorter)).toMatchObject({ status: 'active', currentPeriodEnd: at(2).toISOString() });
    expect((await subscriptionRow(ids.subAlpha))?.currentPeriodEnd?.toISOString()).toBe(at(2).toISOString());
    const longer = await call('POST', `/admin/subscriptions/${ids.subAlpha}/activate`, ADMIN, {
      currentPeriodEnd: at(40).toISOString(),
    });
    expect(dataOf(longer).renewal).toMatchObject({ daysRemaining: 40, state: 'active' });
    // Each call is recorded: audit `subscription.activated`, event `subscription.renewed` (active -> active).
    expect(await auditRows('subscription.activated')).toHaveLength(2);
    const events = await db
      .select()
      .from(schema.subscriptionEvents)
      .where(eq(schema.subscriptionEvents.subscriptionId, ids.subAlpha));
    expect(events.filter((event) => event.type === 'subscription.renewed')).toHaveLength(2);
  });

  it('refuses the actions that do not fit the state with 409', async () => {
    // Gamma is expired; beta is a trial; alpha is active.
    const post = (id: string, action: string, body?: Record<string, unknown>) =>
      call('POST', `/admin/subscriptions/${id}/${action}`, ADMIN, body);
    expect((await post(ids.subGamma, 'cancel')).statusCode).toBe(409);
    expect((await post(ids.subGamma, 'change-plan', { planCode: 'pro' })).statusCode).toBe(409);
    expect((await post(ids.subGamma, 'extend-trial', { days: 7 })).statusCode).toBe(409);
    expect((await post(ids.subAlpha, 'extend-trial', { days: 7 })).statusCode).toBe(409);
    expect((await post(ids.subAlpha, 'change-plan', { planCode: 'basic' })).statusCode).toBe(409);
    expect((await post(ids.subBeta, 'extend-trial', { days: 7 })).statusCode).toBeLessThan(300);
    expect((await post(ids.subGamma, 'activate', { currentPeriodEnd: at(30).toISOString() })).statusCode).toBe(200);
  });
});

describe('search, permissions, settings', () => {
  it('finds companies by name and company users by email prefix, bounded', async () => {
    const res = await call('GET', '/admin/search?q=boss', SUPPORT);
    expect(res.statusCode).toBe(200);
    expect(dataOf(res).companies).toEqual([]);
    expect((dataOf(res).users as Array<{ email: string }>).map((user) => user.email).sort()).toEqual([
      'boss@alpha.test',
      'boss@beta.test',
      'boss@delta.test',
    ]);
    expect(dataOf(res).users[0]).toMatchObject({ role: 'owner', status: 'active' });
    expect(res.body).not.toMatch(/password/i);
    const byName = dataOf(await call('GET', '/admin/search?q=beta', OWNER));
    expect(byName.companies).toEqual([{ id: ids.beta, name: 'beta', status: 'active' }]);
    // Platform staff are never search results.
    expect(dataOf(await call('GET', '/admin/search?q=owner%40axor', OWNER)).users).toEqual([]);
    // LIKE wildcards are text, not patterns.
    expect(dataOf(await call('GET', '/admin/search?q=%25%25', OWNER)).users).toEqual([]);
    expect(dataOf(await call('GET', '/admin/search?q=__', OWNER)).users).toEqual([]);

    const many = Array.from({ length: 20 }, (_, i) => ({
      id: uuidv7(),
      email: `zz-${String(i).padStart(2, '0')}@alpha.test`,
      tenantId: ids.alpha,
      tenantRole: 'member' as const,
      status: 'disabled' as const,
    }));
    await db.insert(schema.users).values(many);
    expect(dataOf(await call('GET', '/admin/search?q=zz-', OWNER)).users).toHaveLength(8);
    for (const query of ['', 'q=a', `q=${'x'.repeat(101)}`, 'q=ab&limit=500']) {
      expect((await call('GET', `/admin/search?${query}`, OWNER)).statusCode, query).toBe(400);
    }
  });

  it('serves the real permission table', async () => {
    const res = await call('GET', '/admin/permissions', SUPPORT);
    expect(res.statusCode).toBe(200);
    const matrix = dataOf(res) as { tenant: Record<string, string[]>; platform: Record<string, string[]> };
    expect(Object.keys(matrix.platform).sort()).toEqual(['admin', 'owner', 'support']);
    expect(Object.keys(matrix.tenant).sort()).toEqual(['admin', 'member', 'owner', 'read_only']);
    expect(matrix.platform['owner']).toContain('platform:users:manage');
    expect(matrix.platform['admin']).not.toContain('platform:users:manage');
    expect(matrix.platform['admin']).toContain('platform:export');
    expect(matrix.platform['support']).not.toContain('platform:export');
    expect(matrix.platform['support']).not.toContain('platform:settings:read');
  });

  it('shows the effective configuration without a single secret', async () => {
    const res = await call('GET', '/admin/settings', ADMIN);
    expect(res.statusCode).toBe(200);
    expect(dataOf(res)).toMatchObject({
      timeZone: env.PLATFORM_TIME_ZONE,
      instances: env.API_INSTANCES,
      renewalReminders: { enabled: env.RENEWAL_REMINDERS_ENABLED },
      trials: { source: 'plan_version' },
    });
    expect(Array.isArray(dataOf(res).renewalReminders.leadDays)).toBe(true);
    expect(res.body).not.toContain(env.JWT_ACCESS_SECRET);
    expect(res.body).not.toContain(env.DATABASE_URL);
    expect(res.body).not.toMatch(/secret|password|database_url|mysql:/i);
    expect((await call('GET', '/admin/settings', SUPPORT)).statusCode).toBe(403);
  });
});

describe('CSV exports', () => {
  it('exports companies as UTF-8 with a BOM, neutralises formulas, and audits the export', async () => {
    const res = await call('GET', '/admin/exports/companies.csv', ADMIN);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toBe('attachment; filename="companies.csv"');
    expect(res.headers['x-export-total']).toBe('5');
    expect(res.headers['x-export-truncated']).toBe('false');
    expect(res.headers['cache-control']).toBe('no-store');
    expect([...res.rawPayload.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const lines = res.body.replace(/^\uFEFF/, '').split('\r\n');
    // Arabic header row, right after the byte-order mark that makes Excel read it as UTF-8.
    expect(lines[0]).toBe(
      'معرّف الشركة,اسم الشركة,حالة الشركة,تاريخ الإنشاء,بريد التواصل,هاتف التواصل,المدينة,العنوان,رقم السجل التجاري,عدد الأعضاء',
    );
    expect(res.rawPayload.subarray(3, 3 + Buffer.byteLength('معرّف')).toString('utf8')).toBe('معرّف');
    // One header cell per column of every row.
    expect(lines[0]?.split(',')).toHaveLength(10);
    expect(lines).toHaveLength(7); // header + 5 companies + the final line end
    // The Arabic name arrives intact.
    expect(res.body).toContain('شركة ألفا للشحن');
    // A name that starts with = is shown as text by a spreadsheet, not run.
    expect(res.body).toContain(`"'=HYPERLINK(""http://evil.test"")"`);
    expect(res.body).not.toMatch(/(^|,)=HYPERLINK/m);
    // A phone starting with + is neutralised the same way.
    expect(res.body).toContain(`'+201001234567`);
    // Empty optional fields are empty cells, never the word null.
    expect(res.body).not.toMatch(/null|undefined/);
    // The staff note is not exported.
    expect(res.body).not.toContain('SECRET-STAFF-NOTE');
    const [audit] = await auditRows('export.companies');
    expect(audit).toMatchObject({ actorUserId: ids.admin, tenantId: null });
    expect(audit?.metadata).toMatchObject({ rows: 5, truncated: false });

    const suspended = await call('GET', '/admin/exports/companies.csv?status=suspended', OWNER);
    expect(suspended.headers['x-export-total']).toBe('1');
    expect(suspended.body).toContain('gamma');
    expect(suspended.body).not.toContain('beta');
  });

  it('exports renewals with the same filters as the list', async () => {
    const res = await call('GET', '/admin/exports/renewals.csv?within=14&includeOverdue=true', OWNER);
    expect(res.statusCode).toBe(200);
    expect(res.headers['x-export-total']).toBe('3');
    const lines = res.body.replace(/^\uFEFF/, '').trimEnd().split('\r\n');
    expect([...res.rawPayload.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(lines[0]).toBe(
      'معرّف الشركة,اسم الشركة,حالة الشركة,النظام,الباقة,حالة الاشتراك,وضع التجديد,فئة التجديد,وقت الانتهاء (UTC),تاريخ الانتهاء,الأيام المتبقية,السعر (أصغر وحدة),العملة,دورة الفوترة,معرّف الاشتراك',
    );
    expect(lines[0]?.split(',')).toHaveLength(lines[1]?.split(',').length ?? 0);
    expect(lines).toHaveLength(4);
    expect(lines[1]).toBe(
      `${ids.gamma},gamma,suspended,stark,basic,expired,expired,overdue,${at(-5).toISOString()},2026-10-15,-5,49900,EGP,monthly,${ids.subGamma}`,
    );
    expect(lines[2]).toContain(',active,active,within_7,');
    const [audit] = await auditRows('export.renewals');
    expect(audit?.metadata).toMatchObject({ within: 14, includeOverdue: true, rows: 3, productCode: null, status: null });
  });

  it('is for owner and admin only, and takes no paging or unknown parameters', async () => {
    for (const email of [SUPPORT, 'boss@alpha.test']) {
      expect((await call('GET', '/admin/exports/companies.csv', email)).statusCode, email).toBe(403);
      expect((await call('GET', '/admin/exports/renewals.csv', email)).statusCode, email).toBe(403);
    }
    expect((await call('GET', '/admin/exports/companies.csv', null)).statusCode).toBe(401);
    expect((await call('GET', '/admin/exports/companies.csv?limit=5', OWNER)).statusCode).toBe(400);
    expect((await call('GET', '/admin/exports/renewals.csv?within=9', OWNER)).statusCode).toBe(400);
    expect(await auditRows('export.companies')).toHaveLength(0);
  });
});

describe('the short cache in front of the dashboard aggregates (ADR-0053)', () => {
  const dashboardOf = async (as: string) => dataOf(await call('GET', '/admin/dashboard', as));
  const forecastOf = async (as: string) => dataOf(await call('GET', '/admin/renewals/forecast', as));
  const calendarOf = async (as: string, month = '2026-10') => dataOf(await call('GET', `/admin/renewals/calendar?month=${month}`, as));
  const suspendBeta = () => db.update(schema.tenants).set({ status: 'suspended' }).where(eq(schema.tenants.id, ids.beta));

  beforeEach(() => {
    app = newApp({ ...env, DASHBOARD_CACHE_TTL_MS: 60_000 });
  });

  it('is off in the other tests of this file and on here', async () => {
    expect(env.DASHBOARD_CACHE_TTL_MS).toBe(0);
    expect(loadEnv({ ...process.env, DASHBOARD_CACHE_TTL_MS: undefined }).DASHBOARD_CACHE_TTL_MS).toBe(5000);
  });

  it('answers the three aggregates from memory: a change behind the API is not seen until a write or the expiry', async () => {
    const before = { dashboard: await dashboardOf(OWNER), forecast: await forecastOf(OWNER), calendar: await calendarOf(OWNER) };
    expect(before.dashboard.companies).toMatchObject({ active: 4, suspended: 1 });
    await suspendBeta();
    await db.update(schema.subscriptions).set({ currentPeriodEnd: at(40) }).where(eq(schema.subscriptions.id, ids.subAlpha));
    expect(await dashboardOf(OWNER)).toEqual(before.dashboard);
    expect(await forecastOf(OWNER)).toEqual(before.forecast);
    expect(await calendarOf(OWNER)).toEqual(before.calendar);
    // The renewals LIST is not cached: it is cheap and is where staff act.
    const list = dataOf(await call('GET', '/admin/renewals?within=7', OWNER)) as unknown[];
    expect(list).toHaveLength(0);
  });

  it('a renewal through the API shows up on the very next read', async () => {
    const before = await dashboardOf(ADMIN);
    expect(before.renewals).toMatchObject({ within7: 1 });
    const paidBefore = (await forecastOf(ADMIN)).totals.paid.count as number;
    expect(paidBefore).toBeGreaterThan(0);
    const renewed = await call('POST', `/admin/subscriptions/${ids.subAlpha}/renew`, ADMIN, { days: 60 });
    expect(renewed.statusCode).toBe(200);
    expect((await dashboardOf(ADMIN)).renewals).toMatchObject({ within7: 0 });
    // 60 days on: out of the 30-day forecast.
    expect((await forecastOf(ADMIN)).totals.paid.count).toBe(paidBefore - 1);
  });

  it('a refused write, a sign-in and a token refresh do not empty it', async () => {
    const before = await dashboardOf(OWNER);
    await suspendBeta();
    // Refused: support may not renew.
    expect((await call('POST', `/admin/subscriptions/${ids.subAlpha}/renew`, SUPPORT, { days: 60 })).statusCode).toBe(403);
    // A new sign-in (a successful POST that changes none of these numbers).
    tokenCache.delete(ADMIN);
    await login(ADMIN);
    expect(await dashboardOf(OWNER)).toEqual(before);
    // A company-side write does: seats and companies can change from that side too.
    expect((await call('PATCH', '/company/profile', 'boss@alpha.test', { city: 'الجيزة' })).statusCode).toBe(200);
    expect((await dashboardOf(OWNER)).companies).toMatchObject({ active: 3, suspended: 2 });
  });

  it('is left alone by writes to a person\'s own account, and emptied by a new company (R6-S07)', async () => {
    const before = await dashboardOf(OWNER);
    expect(before.companies).toMatchObject({ active: 4, suspended: 1 });
    // Behind the API's back: only an emptied cache shows it.
    await suspendBeta();
    // A company user's own name.
    expect((await call('PATCH', '/auth/me', 'boss@alpha.test', { fullName: 'اسم جديد' })).statusCode).toBe(200);
    expect(await dashboardOf(OWNER)).toEqual(before);
    // The same route written differently is still the same route.
    expect((await call('PATCH', '/auth/me?x=1', 'boss@alpha.test', { fullName: 'اسم تاني' })).statusCode).toBeLessThan(500);
    expect(await dashboardOf(OWNER)).toEqual(before);
    // "Sign out my other devices", with this device's session cookie.
    const signIn = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: ORIGIN },
      payload: { email: 'member@alpha.test', password: PASSWORD },
    });
    const cookie = String(signIn.headers['set-cookie']).split(';')[0] ?? '';
    const bearer = `Bearer ${signIn.json<{ data: { accessToken: string } }>().data.accessToken}`;
    const revoke = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sessions/revoke-others',
      headers: { origin: ORIGIN, cookie, authorization: bearer },
    });
    expect(revoke.statusCode).toBe(200);
    expect(await dashboardOf(OWNER)).toEqual(before);
    // A password change.
    const changed = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/change-password',
      headers: { origin: ORIGIN, cookie, authorization: bearer },
      payload: { currentPassword: PASSWORD, newPassword: 'a different long passphrase 9041 zebra' },
    });
    expect(changed.statusCode).toBe(200);
    expect(await dashboardOf(OWNER)).toEqual(before);
    // Signing out.
    const out = await app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers: { origin: ORIGIN, cookie } });
    expect(out.statusCode).toBe(204);
    expect(await dashboardOf(OWNER)).toEqual(before);
    // A new company is a new number: registration empties the cache like any other write.
    const registered = await call('POST', '/auth/register', null, {
      companyName: 'شركة جديدة للتجربة',
      email: 'first@newco.test',
      password: 'a different long passphrase 5512 falcon',
    });
    expect(registered.statusCode).toBe(201);
    expect((await dashboardOf(OWNER)).companies).toMatchObject({ active: 4, suspended: 2 });
  });

  it('lists only real routes that change no dashboard number, and never registration', async () => {
    // With account email on, so the reset and verification routes exist too.
    const withEmail = newApp({ ...env, DASHBOARD_CACHE_TTL_MS: 60_000, AUTH_EMAIL_ENABLED: true });
    await withEmail.ready();
    // Requests and read marks (ADR-0066) are the only ones outside /auth: no dashboard figure counts them.
    const SUPPORT_WRITES = /^\/api\/v1\/(company\/tickets(\/:id\/(messages|close))?|(company|admin)\/notifications\/seen)$/;
    expect(ACCOUNT_ONLY_WRITES.size).toBe(15);
    for (const entry of ACCOUNT_ONLY_WRITES) {
      const [method, url] = entry.split(' ') as ['POST' | 'PATCH', string];
      expect(url.startsWith('/api/v1/auth/') || SUPPORT_WRITES.test(url), entry).toBe(true);
      expect(withEmail.hasRoute({ method, url }), entry).toBe(true);
    }
    expect(ACCOUNT_ONLY_WRITES.has('POST /api/v1/auth/register')).toBe(false);
    await withEmail.close();
  });

  it('keeps one entry per platform role and never answers a caller who may not read it', async () => {
    const asOwner = await dashboardOf(OWNER);
    await suspendBeta();
    // Support has not asked yet: its entry is loaded now and sees the change; the owner's copy is its own.
    expect((await dashboardOf(SUPPORT)).companies).toMatchObject({ active: 3, suspended: 2 });
    expect(await dashboardOf(OWNER)).toEqual(asOwner);
    // A warm cache changes nothing for callers without the permission, or without a session.
    for (const path of ['/admin/dashboard', '/admin/renewals/forecast', '/admin/renewals/calendar']) {
      const company = await call('GET', path, 'boss@alpha.test');
      expect(company.statusCode, path).toBe(403);
      expect(errorOf(company)).toBe('FORBIDDEN');
      expect((await call('GET', path, null)).statusCode, path).toBe(401);
    }
    // And it is still marked as not storable by browsers or proxies.
    expect((await call('GET', '/admin/dashboard', OWNER)).headers['cache-control']).toBe('no-store');
  });

  it('keeps months apart and still validates the month before looking anything up', async () => {
    const october = await calendarOf(OWNER, '2026-10');
    const november = await calendarOf(OWNER, '2026-11');
    expect(november).not.toEqual(october);
    expect(await calendarOf(OWNER, '2026-10')).toEqual(october);
    expect((await call('GET', '/admin/renewals/calendar?month=2026-13', OWNER)).statusCode).toBe(400);
  });
});

describe('/admin/platform-users (owner only, step-up, audited)', () => {
  const NEW_PASSWORD = 'a long first passphrase for staff 7';
  const create = (body: Record<string, unknown>, as = OWNER) => call('POST', '/admin/platform-users', as, body);
  const good = { email: 'New.Support@axor.test', role: 'support', password: NEW_PASSWORD, currentPassword: PASSWORD };
  const staffRow = async (id: string) => (await db.select().from(schema.users).where(eq(schema.users.id, id)))[0];

  it('is closed to everyone but the owner, the list included', async () => {
    for (const email of [ADMIN, SUPPORT, 'boss@alpha.test']) {
      expect((await call('GET', '/admin/platform-users', email)).statusCode, email).toBe(403);
      expect((await create(good, email)).statusCode, email).toBe(403);
      expect((await call('POST', `/admin/platform-users/${ids.support}/disable`, email, { currentPassword: PASSWORD })).statusCode).toBe(403);
      expect((await call('PATCH', `/admin/platform-users/${ids.support}/role`, email, { role: 'owner', currentPassword: PASSWORD })).statusCode).toBe(403);
    }
    expect((await call('GET', '/admin/platform-users', null)).statusCode).toBe(401);
    expect(await db.select().from(schema.users).where(eq(schema.users.email, 'new.support@axor.test'))).toHaveLength(0);
  });

  it('lists staff only, with role, status and last activity, and no password material', async () => {
    const res = await call('GET', '/admin/platform-users', OWNER);
    expect(res.statusCode).toBe(200);
    const staff = dataOf(res) as Array<{ email: string; role: string; status: string; lastSeenAt: string | null; fullName: string | null }>;
    expect(staff.map((user) => [user.email, user.role, user.status]).sort()).toEqual([
      [ADMIN, 'admin', 'active'],
      [OWNER, 'owner', 'active'],
      [SUPPORT, 'support', 'active'],
    ]);
    expect(staff.find((user) => user.email === OWNER)?.lastSeenAt).not.toBeNull();
    expect(staff.find((user) => user.email === SUPPORT)).toMatchObject({ lastSeenAt: null, fullName: null });
    // `mustChangePassword` is a flag, not password material: that is the only place the word may appear.
    expect(res.body.replaceAll('mustChangePassword', '')).not.toMatch(/password|hash|argon/i);
    expectClean(res.body);
  });

  it('creates a staff account that can sign in, never echoes the password, and audits it', async () => {
    const res = await create(good);
    expect(res.statusCode).toBe(201);
    expect(dataOf(res)).toMatchObject({ email: 'new.support@axor.test', role: 'support', status: 'active', fullName: null, lastSeenAt: null });
    expect(res.body).not.toContain(NEW_PASSWORD);
    expect(res.body.replaceAll('mustChangePassword', '')).not.toMatch(/password|argon/i);
    const row = await staffRow(dataOf(res).id as string);
    expect(row).toMatchObject({ tenantId: null, tenantRole: null, platformRole: 'support' });
    expect(row?.passwordHash).toMatch(/^\$argon2id\$/);
    const [audit] = await auditRows('platform_user.created');
    expect(audit).toMatchObject({ actorUserId: ids.owner, tenantId: null, targetId: row?.id });
    expect(JSON.stringify(audit)).not.toContain(NEW_PASSWORD);
    expect(JSON.stringify(audit)).not.toMatch(/argon/);
    expect(dataOf(res)).toMatchObject({ mustChangePassword: true });
    expect(row?.mustChangePassword).toBe(true);
  });

  it('the new person can only change the initial password, and then has exactly their role', async () => {
    const EMAIL = 'new.support@axor.test';
    const OWN_PASSWORD = 'my own lighthouse orchard 2026';
    const created = await create(good);
    const id = dataOf(created).id as string;
    // Signing in works, and the session says what has to happen next.
    const signIn = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: ORIGIN },
      payload: { email: EMAIL, password: NEW_PASSWORD },
    });
    expect(signIn.statusCode).toBe(200);
    expect(dataOf(signIn).user).toMatchObject({ mustChangePassword: true, role: 'support' });
    const cookie = String(signIn.headers['set-cookie']).split(';')[0] ?? '';
    const pendingToken = dataOf(signIn).accessToken as string;
    const as = (token: string, method: 'GET' | 'POST' | 'PATCH', path: string, payload?: Record<string, unknown>) =>
      app.inject({
        method,
        url: `/api/v1${path}`,
        headers: { origin: ORIGIN, authorization: `Bearer ${token}` },
        ...(payload !== undefined && { payload }),
      });
    expect(dataOf(await as(pendingToken, 'GET', '/auth/me'))).toMatchObject({ mustChangePassword: true });
    // Everything the role would allow is refused with one fixed code, reads and writes alike.
    for (const [method, path] of [
      ['GET', '/admin/dashboard'],
      ['GET', '/admin/platform-users'],
      ['GET', '/admin/renewals'],
      ['GET', '/auth/sessions'],
      ['PATCH', '/auth/me'],
    ] as const) {
      const refused = await as(pendingToken, method, path, method === 'PATCH' ? { fullName: 'X' } : undefined);
      expect(refused.statusCode, path).toBe(403);
      expect(errorOf(refused), path).toBe('PASSWORD_CHANGE_REQUIRED');
    }
    // A refreshed session is still a pending one: refreshing is not a way around it.
    const refreshed = await app.inject({ method: 'POST', url: '/api/v1/auth/refresh', headers: { origin: ORIGIN, cookie } });
    expect(refreshed.statusCode).toBe(200);
    expect(dataOf(refreshed).user).toMatchObject({ mustChangePassword: true });
    expect((await as(dataOf(refreshed).accessToken as string, 'GET', '/admin/dashboard')).statusCode).toBe(403);
    // "Changing" it to the same password is refused and leaves the flag set.
    const same = await as(pendingToken, 'POST', '/auth/change-password', { currentPassword: NEW_PASSWORD, newPassword: NEW_PASSWORD });
    expect(same.statusCode).toBe(400);
    expect((await staffRow(id))?.mustChangePassword).toBe(true);
    // The real change clears it, and the session it returns has exactly the support role.
    const changed = await as(pendingToken, 'POST', '/auth/change-password', { currentPassword: NEW_PASSWORD, newPassword: OWN_PASSWORD });
    expect(changed.statusCode).toBe(200);
    expect(dataOf(changed).user).toMatchObject({ mustChangePassword: false });
    expect((await staffRow(id))?.mustChangePassword).toBe(false);
    const token = dataOf(changed).accessToken as string;
    expect((await as(token, 'GET', '/admin/dashboard')).statusCode).toBe(200);
    expect((await as(token, 'GET', '/admin/settings')).statusCode).toBe(403);
    expect(errorOf(await as(token, 'GET', '/admin/settings'))).toBe('FORBIDDEN');
    const listed = dataOf(await call('GET', '/admin/platform-users', OWNER)) as Array<{ id: string; mustChangePassword: boolean }>;
    expect(listed.find((user) => user.id === id)?.mustChangePassword).toBe(false);
    expect(listed.find((user) => user.id === ids.owner)?.mustChangePassword).toBe(false);
    expect(await auditRows('auth.password_changed')).toHaveLength(1);
  });

  it('refuses a wrong step-up password, a weak initial password, a taken email and junk', async () => {
    const wrong = await create({ ...good, currentPassword: 'not my password at all 1' });
    expect(wrong.statusCode).toBe(400);
    expect(errorOf(wrong)).toBe('INVALID_CURRENT_PASSWORD');
    for (const password of ['short', 'password1234', 'new.support@axor.test']) {
      expect((await create({ ...good, password })).statusCode, password).toBe(400);
    }
    expect((await create({ ...good, email: OWNER })).statusCode).toBe(409);
    expect((await create({ ...good, email: 'BOSS@alpha.test' })).statusCode).toBe(409);
    for (const body of [
      { ...good, role: 'root' },
      { ...good, email: 'nope' },
      { ...good, tenantId: ids.alpha },
      { ...good, tenantRole: 'owner' },
      { email: good.email, role: 'support', password: NEW_PASSWORD },
    ]) {
      expect((await create(body)).statusCode, JSON.stringify(Object.keys(body))).toBe(400);
    }
    expect(await auditRows('platform_user.created')).toHaveLength(0);
  });

  it('changes a role with step-up and audit', async () => {
    const role = (id: string, to: string, currentPassword = PASSWORD) =>
      call('PATCH', `/admin/platform-users/${id}/role`, OWNER, { role: to, currentPassword });
    const wrong = await role(ids.support, 'admin', 'wrong password here 99');
    expect(errorOf(wrong)).toBe('INVALID_CURRENT_PASSWORD');
    expect((await staffRow(ids.support))?.platformRole).toBe('support');
    const res = await role(ids.support, 'admin');
    expect(res.statusCode).toBe(200);
    expect(dataOf(res)).toMatchObject({ id: ids.support, role: 'admin' });
    const [audit] = await auditRows('platform_user.role_changed');
    expect(audit).toMatchObject({ actorUserId: ids.owner, targetId: ids.support, metadata: { from: 'support', to: 'admin' } });
    // The same role again changes nothing and writes nothing.
    expect((await role(ids.support, 'admin')).statusCode).toBe(200);
    expect(await auditRows('platform_user.role_changed')).toHaveLength(1);
    // The new role is effective on the very next request.
    expect((await call('GET', '/admin/settings', SUPPORT)).statusCode).toBe(200);
  });

  it('protects the last owner and never lets anyone act on their own account', async () => {
    const mine = `/admin/platform-users/${ids.owner}`;
    const demote = await call('PATCH', `${mine}/role`, OWNER, { role: 'admin', currentPassword: PASSWORD });
    expect(demote.statusCode).toBe(409);
    expect((await call('POST', `${mine}/disable`, OWNER, { currentPassword: PASSWORD })).statusCode).toBe(409);
    expect(await staffRow(ids.owner)).toMatchObject({ platformRole: 'owner', status: 'active' });

    // With a second owner: still not on oneself, but one owner may demote or disable the other...
    const second = uuidv7();
    await db.insert(schema.users).values({ id: second, email: 'owner2@axor.test', passwordHash, platformRole: 'owner' });
    expect((await call('PATCH', `${mine}/role`, OWNER, { role: 'admin', currentPassword: PASSWORD })).statusCode).toBe(409);
    expect((await call('POST', `/admin/platform-users/${second}/disable`, OWNER, { currentPassword: PASSWORD })).statusCode).toBe(200);
    // ...and a disabled owner does not count: the remaining one is the last again.
    expect((await call('POST', `${mine}/disable`, OWNER, { currentPassword: PASSWORD })).statusCode).toBe(409);
    expect(
      (await db.select().from(schema.users).where(eq(schema.users.platformRole, 'owner'))).filter((user) => user.status === 'active'),
    ).toHaveLength(1);
  });

  it('two owners demoting each other at the same moment cannot leave the platform without an owner', async () => {
    const second = uuidv7();
    await db.insert(schema.users).values({ id: second, email: 'owner2@axor.test', passwordHash, platformRole: 'owner' });
    await login(OWNER);
    await login('owner2@axor.test');
    const answers = await Promise.all([
      call('PATCH', `/admin/platform-users/${second}/role`, OWNER, { role: 'admin', currentPassword: PASSWORD }),
      call('PATCH', `/admin/platform-users/${ids.owner}/role`, 'owner2@axor.test', { role: 'admin', currentPassword: PASSWORD }),
    ]);
    const owners = (await db.select().from(schema.users).where(eq(schema.users.platformRole, 'owner'))).filter(
      (user) => user.status === 'active',
    );
    expect(owners.length, answers.map((res) => res.statusCode).join(',')).toBeGreaterThanOrEqual(1);
    expect(answers.filter((res) => res.statusCode === 200).length).toBeLessThanOrEqual(1);
  });

  it('disables a staff member, signs them out at once, and enables them again', async () => {
    await login(SUPPORT);
    const sessions = () => db.select().from(schema.refreshSessions).where(eq(schema.refreshSessions.userId, ids.support));
    expect((await sessions()).some((session) => session.revokedAt === null)).toBe(true);
    const off = await call('POST', `/admin/platform-users/${ids.support}/disable`, OWNER, { currentPassword: PASSWORD });
    expect(off.statusCode).toBe(200);
    expect(dataOf(off)).toMatchObject({ id: ids.support, status: 'disabled' });
    expect((await sessions()).every((session) => session.revokedAt !== null)).toBe(true);
    // The access token they still hold stops working on the next request.
    expect((await call('GET', '/admin/dashboard', SUPPORT)).statusCode).toBe(401);
    expect((await call('POST', `/admin/platform-users/${ids.support}/disable`, OWNER, { currentPassword: PASSWORD })).statusCode).toBe(409);
    const on = await call('POST', `/admin/platform-users/${ids.support}/enable`, OWNER, { currentPassword: PASSWORD });
    expect(dataOf(on)).toMatchObject({ status: 'active' });
    expect((await call('POST', `/admin/platform-users/${ids.support}/enable`, OWNER, { currentPassword: PASSWORD })).statusCode).toBe(409);
    expect((await auditRows('platform_user.disabled'))[0]).toMatchObject({ actorUserId: ids.owner, targetId: ids.support });
    expect(await auditRows('platform_user.enabled')).toHaveLength(1);
  });

  it("clears a lost second factor: the owner only, step-up, signed out, audited, never one's own (ADR-0064)", async () => {
    const reset = (id: string, as = OWNER, currentPassword = PASSWORD) =>
      call('POST', `/admin/platform-users/${id}/reset-mfa`, as, { currentPassword });
    const enrol = (userId: string) =>
      db.transaction(async (tx) => {
        await tx.insert(schema.userMfa).values({ id: uuidv7(), userId, sealedSecret: 'v1.test', confirmedAt: new Date(), createdAt: new Date() });
        await tx.insert(schema.userRecoveryCodes).values({ id: uuidv7(), userId, codeHash: 'a'.repeat(64), createdAt: new Date() });
      });
    const flags = async () =>
      new Map((dataOf(await call('GET', '/admin/platform-users', OWNER)) as Array<{ id: string; mfaEnabled: boolean }>).map((user) => [user.id, user.mfaEnabled]));

    // Nothing to clear yet, and the list says so.
    expect((await reset(ids.support)).statusCode).toBe(409);
    await login(SUPPORT);
    await enrol(ids.support);
    await enrol(ids.owner);
    expect(await flags()).toEqual(new Map([[ids.owner, true], [ids.admin, false], [ids.support, true]]));

    expect((await reset(ids.support, ADMIN)).statusCode).toBe(403);
    expect(errorOf(await reset(ids.support, OWNER, 'wrong password here 99'))).toBe('INVALID_CURRENT_PASSWORD');
    expect((await reset(ids.owner)).statusCode).toBe(409);
    expect(await db.select().from(schema.userMfa)).toHaveLength(2);

    const done = await reset(ids.support);
    expect(done.statusCode).toBe(200);
    expect(dataOf(done)).toMatchObject({ id: ids.support, mfaEnabled: false, status: 'active' });
    // Only that account's rows went, and its sessions ended.
    expect((await db.select().from(schema.userMfa)).map((row) => row.userId)).toEqual([ids.owner]);
    expect((await db.select().from(schema.userRecoveryCodes)).map((row) => row.userId)).toEqual([ids.owner]);
    const sessions = await db.select().from(schema.refreshSessions).where(eq(schema.refreshSessions.userId, ids.support));
    expect(sessions.length).toBeGreaterThan(0);
    expect(sessions.every((session) => session.revokedAt !== null)).toBe(true);
    const audits = await auditRows('platform_user.mfa_reset');
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ actorUserId: ids.owner, targetId: ids.support, tenantId: null });
  });

  it('cannot be pointed at a company user: the id of one is simply not found', async () => {
    const [boss] = await db.select().from(schema.users).where(eq(schema.users.email, 'boss@alpha.test'));
    const id = boss?.id ?? '';
    expect((await call('POST', `/admin/platform-users/${id}/disable`, OWNER, { currentPassword: PASSWORD })).statusCode).toBe(404);
    expect((await call('PATCH', `/admin/platform-users/${id}/role`, OWNER, { role: 'owner', currentPassword: PASSWORD })).statusCode).toBe(404);
    expect(await staffRow(id)).toMatchObject({ status: 'active', platformRole: null, tenantRole: 'owner' });
    expect((await call('POST', `/admin/platform-users/${uuidv7()}/enable`, OWNER, { currentPassword: PASSWORD })).statusCode).toBe(404);
  });
});

describe('count definitions: what "ends within 30 days" counts on each screen (ADR-0054)', () => {
  // One known set, one subscription per company. NOW is 2026-10-20 13:00 in Cairo; day 30 is
  // 19 November, when Cairo is back on UTC+2, so that day ends at 22:00 UTC.
  const SET: Array<[name: string, status: 'trialing' | 'active' | 'past_due' | 'canceled' | 'expired', end: Date | null]> = [
    ['paid tomorrow', 'active', at(1)],
    ['trial in 10 days', 'trialing', at(10)],
    ['paid, last minutes of day 30', 'active', new Date('2026-11-19T21:30:00.000Z')],
    ['paid, first minutes of day 31', 'active', new Date('2026-11-19T22:30:00.000Z')],
    ['past due, end still ahead', 'past_due', at(5)],
    ['expired, end still ahead', 'expired', at(6)],
    ['canceled', 'canceled', at(7)],
    ['paid, ends this very instant', 'active', at(0)],
    ['expired 5 days ago', 'expired', at(-5)],
    ['paid, ended on the 1st', 'active', at(-19)],
    ['expired 100 days ago', 'expired', at(-100)],
    ['no end date', 'active', null],
  ];

  beforeEach(async () => {
    await db.delete(schema.subscriptions);
    for (const [name, status, end] of SET) {
      const tenantId = uuidv7();
      await db.insert(schema.tenants).values({ id: tenantId, name });
      await db.insert(schema.subscriptions).values({
        id: uuidv7(),
        tenantId,
        productId: ids.product,
        planId: ids.basic,
        status,
        currentPeriodEnd: end,
      });
    }
  });

  const names = async (query: string): Promise<string[]> => {
    const res = await call('GET', `/admin/renewals${query}`, SUPPORT);
    expect(res.statusCode, query).toBe(200);
    return dataOf(res).map((row: { tenantName: string }) => row.tenantName);
  };

  it('the dashboard, the forecast, the renewals list and the calendar agree where they should', async () => {
    const dashboard = dataOf(await call('GET', '/admin/dashboard', SUPPORT));
    const forecast = dataOf(await call('GET', '/admin/renewals/forecast', SUPPORT));
    const october = dataOf(await call('GET', '/admin/renewals/calendar?month=2026-10', SUPPORT));
    const november = dataOf(await call('GET', '/admin/renewals/calendar?month=2026-11', SUPPORT));

    // Dashboard: running subscriptions (trial or paid) ending after now, up to the end of day N.
    expect(dashboard.renewals).toMatchObject({ within7: 1, within14: 2, within30: 3, overdue: 3 });
    expect(dashboard.trialsEnding).toEqual({ within7: 0, within14: 1, within30: 1 });

    // Forecast: the same set as the dashboard's 30 days, trial apart from paid.
    expect(forecast.totals.trial.count).toBe(1);
    expect(forecast.totals.paid.count).toBe(2);
    expect(forecast.totals.trial.count + forecast.totals.paid.count).toBe(dashboard.renewals.within30);
    expect(forecast.totals.trial.count).toBe(dashboard.trialsEnding.within30);
    // The day-30 subscription is in the last week, which ends on day 30.
    expect(forecast.to).toBe('2026-11-19');
    expect(forecast.weeks.at(-1)).toMatchObject({ to: '2026-11-19', paid: { count: 1 } });
    const perWeek = forecast.weeks.reduce(
      (sum: number, week: { trial: { count: number }; paid: { count: number } }) => sum + week.trial.count + week.paid.count,
      0,
    );
    expect(perWeek).toBe(3);

    // Renewals list: the same window, but everything not canceled, so two more rows than the figure.
    expect(await names('?within=30')).toEqual([
      'paid tomorrow',
      'past due, end still ahead',
      'expired, end still ahead',
      'trial in 10 days',
      'paid, last minutes of day 30',
    ]);
    const running = [...(await names('?within=30&status=active')), ...(await names('?within=30&status=trialing'))];
    expect(running).toHaveLength(dashboard.renewals.within30);
    // With the overdue ones: what ended in the last 90 days, the instant of "now" included.
    const withOverdue = await names('?within=30&includeOverdue=true');
    expect(withOverdue).toHaveLength(5 + dashboard.renewals.overdue);
    expect(withOverdue.slice(0, 3)).toEqual(['paid, ended on the 1st', 'expired 5 days ago', 'paid, ends this very instant']);
    // Day 31 is in no 30-day number; it shows only with `within=all`.
    expect(await names('?within=all')).toContain('paid, first minutes of day 31');

    // Calendar: a calendar month from its first day, everything not canceled, past days included.
    expect(october.total).toBe(7);
    expect(november.total).toBe(2);
    const day = (calendar: { days: Array<{ date: string; count: number }> }, date: string) =>
      calendar.days.find((entry) => entry.date === date)?.count;
    expect(day(october, '2026-10-01')).toBe(1);
    expect(day(october, '2026-10-20')).toBe(1);
    expect(day(november, '2026-11-19')).toBe(1);
    expect(day(november, '2026-11-20')).toBe(1);
  });
});

describe('the company side: own audit trail (GET /company/audit-logs)', () => {
  async function seedTrail() {
    const [boss] = await db.select().from(schema.users).where(eq(schema.users.email, 'boss@alpha.test'));
    const [member] = await db.select().from(schema.users).where(eq(schema.users.email, 'member@alpha.test'));
    const [betaBoss] = await db.select().from(schema.users).where(eq(schema.users.email, 'boss@beta.test'));
    const row = (minutes: number, values: Partial<typeof schema.auditLogs.$inferInsert>) => ({
      id: uuidv7(),
      tenantId: ids.alpha,
      action: 'auth.login',
      createdAt: new Date(NOW - minutes * 60_000),
      ...values,
    });
    await db.insert(schema.auditLogs).values([
      row(5, { actorUserId: boss?.id, action: 'member.role_changed', targetType: 'user', targetId: member?.id }),
      row(4, { actorUserId: ids.admin, action: 'tenant.suspended', targetType: 'tenant', targetId: ids.alpha }),
      row(3, { actorUserId: null, action: 'subscription.expired', targetType: 'subscription', targetId: ids.subAlpha }),
      row(2, { actorUserId: member?.id, action: 'auth.login_failed', metadata: { ip: '203.0.113.77' } }),
      // Points at another company's user: the name must not leak through the target join.
      row(1, { actorUserId: boss?.id, action: 'member.disabled', targetType: 'user', targetId: betaBoss?.id }),
      // Another company's trail.
      row(0, { tenantId: ids.beta, actorUserId: betaBoss?.id, action: 'auth.login' }),
    ]);
  }

  it('lets owner and admin read it, and refuses every other role', async () => {
    for (const email of ['boss@alpha.test', 'admin@alpha.test']) {
      const res = await call('GET', '/company/audit-logs', email);
      expect(res.statusCode, email).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
    }
    for (const email of ['member@alpha.test', 'viewer@alpha.test', OWNER, ADMIN, SUPPORT]) {
      expect((await call('GET', '/company/audit-logs', email)).statusCode, email).toBe(403);
    }
  });

  it('shows only its own company, hides staff identity, metadata and foreign names', async () => {
    await seedTrail();
    const res = await call('GET', '/company/audit-logs', 'boss@alpha.test');
    // Signing in to make the call writes its own `auth.login` line: leave it out.
    const items = (dataOf(res) as Array<Record<string, unknown>>).filter((item) => item.action !== 'auth.login');
    expect(items.map((item) => item.action)).toEqual([
      'member.disabled',
      'auth.login_failed',
      'subscription.expired',
      'tenant.suspended',
      'member.role_changed',
    ]);
    expect(items[0]).toMatchObject({ actorKind: 'member', actorEmail: 'boss@alpha.test', targetLabel: null });
    expect(items[2]).toMatchObject({ actorKind: 'system', actorEmail: null, targetLabel: 'Stark' });
    expect(items[3]).toMatchObject({ actorKind: 'platform', actorEmail: null });
    expect(items[4]).toMatchObject({ actorKind: 'member', targetType: 'user', targetLabel: 'member@alpha.test' });
    expect(res.body).not.toMatch(/203\.0\.113|admin@axor\.test|boss@beta\.test|metadata|requestId|tenantId/);
    expectClean(res.body);
  });

  it('pages by cursor without gaps or repeats, and refuses a forged cursor or an offset', async () => {
    await seedTrail();
    const first = await call('GET', '/company/audit-logs?limit=2', 'admin@alpha.test');
    const seen = (dataOf(first) as Array<{ id: string }>).map((item) => item.id);
    let cursor = metaOf(first).nextCursor as string | null;
    while (cursor !== null) {
      const next = await call('GET', `/company/audit-logs?limit=2&cursor=${cursor}`, 'admin@alpha.test');
      expect(next.statusCode).toBe(200);
      seen.push(...(dataOf(next) as Array<{ id: string }>).map((item) => item.id));
      cursor = metaOf(next).nextCursor as string | null;
    }
    // Five seeded lines plus the `auth.login` of the sign-in that made the calls.
    expect(seen).toHaveLength(6);
    expect(new Set(seen).size).toBe(6);
    expect((await call('GET', '/company/audit-logs?cursor=abc!', 'boss@alpha.test')).statusCode).toBe(400);
    expect((await call('GET', '/company/audit-logs?offset=2', 'boss@alpha.test')).statusCode).toBe(400);
    expect((await call('GET', '/company/audit-logs?limit=101', 'boss@alpha.test')).statusCode).toBe(400);
  });
});
