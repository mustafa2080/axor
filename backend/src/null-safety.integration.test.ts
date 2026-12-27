import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { uuidv7 } from './common/id.js';
import { loadEnv } from './config/env.js';
import { createDatabase } from './database/client.js';
import { runMigrations } from './database/migrate.js';
import { createAuditAdminRepository } from './database/repositories/audit-admin.repository.js';
import { createCatalogAdminRepository } from './database/repositories/catalog-admin.repository.js';
import { createCompanyProfileRepository } from './database/repositories/company-profile.repository.js';
import { createDashboardAdminRepository } from './database/repositories/dashboard-admin.repository.js';
import { createMembersRepository } from './database/repositories/members.repository.js';
import { createSupportRepository } from './database/repositories/support.repository.js';
import { createSupportAdminRepository } from './database/repositories/support-admin.repository.js';
import { createSiteSettingsRepository } from './database/repositories/site-settings.repository.js';
import { createSubscriptionsRepository } from './database/repositories/subscriptions.repository.js';
import { createTenantsAdminRepository } from './database/repositories/tenants-admin.repository.js';
import * as schema from './database/schema/index.js';
import { createAccessTokenService } from './modules/auth/access-token.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { hashPassword } from './modules/auth/password.js';
import { truncateDomainTables } from './test/db-helpers.js';

// Null-safety review 2026-11-29 (docs/review/2026-11-29-null-safety.md), through the real HTTP
// routes on a real MariaDB (axor_test). The rule these tests pin down: "no value" has ONE shape.
// In a response it is a key that is present with `null`; in a request it is `null` or a missing
// key, never an empty or invisible string that gets stored as if it were text.
const env = loadEnv(process.env);
const database = createDatabase(env.DATABASE_URL);
const { db } = database;

const ORIGIN = new URL(env.WEB_ORIGIN).origin;
const PASSWORD = 'correct horse battery staple 42';
const OWNER = 'owner@alpha.test';
const STAFF = 'owner@axor.test';
const INVISIBLE = '\u200b\u200f\u00a0';

let app: ReturnType<typeof buildApp>;
let authService: ReturnType<typeof createAuthService> | undefined;
let passwordHash: string;
let tenantId: string;
let ownerId: string;

function newApp() {
  const accessTokens = createAccessTokenService({
    secret: env.JWT_ACCESS_SECRET,
    ttlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
    issuer: 'axor-api',
    audience: 'axor-web',
  });
  const auth = createAuthService({ db, accessTokens, refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS });
  authService = auth;
  return buildApp(env, {
    checkDatabase: () => database.ping(),
    auth,
    members: createMembersRepository(db),
    support: createSupportRepository(db),
    supportAdmin: createSupportAdminRepository(db),
    subscriptions: createSubscriptionsRepository(db),
    catalogAdmin: createCatalogAdminRepository(db),
    tenantsAdmin: createTenantsAdminRepository(db),
    auditAdmin: createAuditAdminRepository(db),
    site: createSiteSettingsRepository(db),
    companyProfile: createCompanyProfileRepository(db),
    dashboardAdmin: createDashboardAdminRepository(db),
  });
}

async function login(email: string, userAgent?: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { origin: ORIGIN, ...(userAgent !== undefined && { 'user-agent': userAgent }) },
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  const cookie = String(res.headers['set-cookie']).split(';')[0] ?? '';
  return { accessToken: res.json<{ data: { accessToken: string } }>().data.accessToken, cookie };
}

async function call(
  as: string | null,
  method: 'GET' | 'POST' | 'PATCH',
  url: string,
  payload?: unknown,
) {
  const token = as === null ? null : (await login(as)).accessToken;
  return app.inject({
    method,
    url: `/api/v1${url}`,
    headers: {
      origin: ORIGIN,
      ...(token !== null && { authorization: `Bearer ${token}` }),
    },
    ...(payload !== undefined && { payload: payload as object }),
  });
}

beforeAll(async () => {
  expect(new URL(env.DATABASE_URL).pathname).toBe('/axor_test');
  await runMigrations(env.DATABASE_URL);
  passwordHash = await hashPassword(PASSWORD);
});

beforeEach(async () => {
  await authService?.drain();
  await truncateDomainTables(db);
  tenantId = uuidv7();
  ownerId = uuidv7();
  await db.insert(schema.tenants).values({ id: tenantId, name: 'alpha' });
  await db.insert(schema.users).values([
    { id: ownerId, email: OWNER, passwordHash, tenantId, tenantRole: 'owner' },
    { id: uuidv7(), email: STAFF, passwordHash, platformRole: 'owner' },
  ]);
  app = newApp();
  await app.ready();
});

afterAll(async () => {
  await authService?.drain();
  await database.close();
});

describe('paging numbers (N-2)', () => {
  const lists: Array<[string, string]> = [
    [OWNER, '/members'],
    [STAFF, '/admin/tenants'],
    [STAFF, '/admin/subscriptions'],
    [STAFF, '/admin/catalog'],
    [STAFF, '/admin/audit-logs'],
  ];

  it.each(lists)('%s %s: an empty limit or offset is a 400, not a silent 0', async (as, url) => {
    for (const query of ['offset=', 'limit=', 'offset=%20', 'offset=null', 'limit=1e1', 'offset=0x10']) {
      const res = await call(as, 'GET', `${url}?${query}`);
      expect(res.statusCode, `${url}?${query}`).toBe(400);
      expect(res.json<{ error: { code: string } }>().error.code).toBe('VALIDATION_ERROR');
    }
  });

  it.each(lists)('%s %s: no parameter means the default page, and plain digits are honored', async (as, url) => {
    const plain = await call(as, 'GET', url);
    expect(plain.statusCode).toBe(200);
    // The companies list serves 20 by default since it carries plans and renewals (ADR-0054).
    expect(plain.json<{ meta: unknown }>().meta).toMatchObject({ limit: url === '/admin/tenants' ? 20 : 50, offset: 0 });
    const paged = await call(as, 'GET', `${url}?limit=7&offset=0`);
    expect(paged.json<{ meta: unknown }>().meta).toMatchObject({ limit: 7, offset: 0 });
  });
});

describe('an empty User-Agent is no user agent (N-3)', () => {
  it('stores NULL and lists the session with userAgent null, never an empty string', async () => {
    const session = await login(OWNER, '');
    const stored = await db.select({ userAgent: schema.refreshSessions.userAgent }).from(schema.refreshSessions);
    expect(stored).toEqual([{ userAgent: null }]);

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/sessions',
      headers: { authorization: `Bearer ${session.accessToken}`, cookie: session.cookie },
    });
    expect(res.statusCode).toBe(200);
    const [listed] = res.json<{ data: Array<Record<string, unknown>> }>().data;
    expect(listed).toHaveProperty('userAgent', null);
    expect(listed).toHaveProperty('current', true);

    const [audit] = await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, 'auth.login'));
    expect(audit?.metadata).not.toHaveProperty('userAgent');
  });

  it('keeps a real user agent', async () => {
    await login(OWNER, 'Mozilla/5.0 (test)');
    const stored = await db.select({ userAgent: schema.refreshSessions.userAgent }).from(schema.refreshSessions);
    expect(stored).toEqual([{ userAgent: 'Mozilla/5.0 (test)' }]);
  });
});

describe('text that shows nothing is not a value (N-4)', () => {
  it('PATCH /auth/me stores NULL for a name made only of invisible characters', async () => {
    expect((await call(OWNER, 'PATCH', '/auth/me', { fullName: 'Mona' })).statusCode).toBe(200);
    const res = await call(OWNER, 'PATCH', '/auth/me', { fullName: INVISIBLE });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ data: Record<string, unknown> }>().data).toHaveProperty('fullName', null);
    const [row] = await db
      .select({ fullName: schema.users.fullName })
      .from(schema.users)
      .where(eq(schema.users.id, ownerId));
    expect(row).toEqual({ fullName: null });
    // Stored as SQL NULL, not as an empty string.
    const [counts] = (await db.execute(
      sql`SELECT SUM(full_name IS NULL) AS nulls, SUM(full_name = '') AS empties FROM users`,
    )) as unknown as [Array<{ nulls: string; empties: string | null }>];
    expect(Number(counts[0]?.nulls)).toBe(2);
    expect(Number(counts[0]?.empties ?? 0)).toBe(0);
  });

  it('refuses a company, a product and a suspension reason that show nothing', async () => {
    const register = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      headers: { origin: ORIGIN },
      payload: { companyName: INVISIBLE, email: 'new@beta.test', password: PASSWORD },
    });
    expect(register.statusCode).toBe(400);
    expect(await db.select().from(schema.tenants)).toHaveLength(1);

    const product = await call(STAFF, 'POST', '/admin/catalog/products', { code: 'ghost', name: INVISIBLE });
    expect(product.statusCode).toBe(400);
    expect(await db.select().from(schema.products)).toHaveLength(0);

    const suspend = await call(STAFF, 'POST', `/admin/tenants/${tenantId}/suspend`, {
      reason: INVISIBLE,
      currentPassword: PASSWORD,
    });
    expect(suspend.statusCode).toBe(400);
    const [tenant] = await db.select().from(schema.tenants);
    expect(tenant?.status).toBe('active');
  });
});

describe('the response contract for "no value"', () => {
  it('sends optional fields as null (the key is always there), and optional envelopes not at all', async () => {
    const me = (await call(STAFF, 'GET', '/auth/me')).json<{ data: Record<string, unknown>; meta?: unknown }>();
    expect(me.data).toHaveProperty('fullName', null);
    expect(me.data).toHaveProperty('tenantId', null);
    expect(me).not.toHaveProperty('meta');

    const members = (await call(OWNER, 'GET', '/members')).json<{ data: Array<Record<string, unknown>> }>();
    expect(members.data[0]).toHaveProperty('fullName', null);
    expect(members.data[0]).toHaveProperty('emailVerifiedAt', null);

    const usage = (await call(OWNER, 'GET', '/members/usage')).json<{ data: { seats: Record<string, unknown> } }>();
    expect(usage.data.seats).toEqual({ used: 1, limit: null });

    const tenants = (await call(STAFF, 'GET', '/admin/tenants')).json<{ data: Array<Record<string, unknown>> }>();
    expect(tenants.data[0]).toHaveProperty('closedAt', null);
    expect(tenants.data[0]).toHaveProperty('userCount', 1);

    const home = (await call(null, 'GET', '/site/home')).json<{ data: Record<string, unknown> }>();
    expect(home.data).toEqual({ content: null, version: 0 });
    const editor = (await call(STAFF, 'GET', '/admin/site/home')).json<{ data: Record<string, unknown> }>();
    expect(editor.data).toEqual({ content: null, version: 0, updatedAt: null });

    // An empty list is `[]`, never null.
    const subscriptions = (await call(OWNER, 'GET', '/subscriptions')).json<{ data: unknown }>();
    expect(subscriptions.data).toEqual([]);

    // An error without details has no `details` key (never `details: null`).
    const missing = (await call(STAFF, 'POST', `/admin/tenants/${uuidv7()}/reactivate`, {})).json<{
      error: Record<string, unknown>;
    }>();
    expect(missing.error).toEqual({ code: 'NOT_FOUND', message: 'Resource not found' });
  });

  it('answers 400, never 500, when the JSON body is the literal null', async () => {
    const { accessToken } = await login(OWNER);
    const send = (method: 'POST' | 'PATCH', url: string) =>
      app.inject({
        method,
        url: `/api/v1${url}`,
        headers: { origin: ORIGIN, authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
        payload: 'null',
      });
    expect((await send('POST', '/auth/login')).statusCode).toBe(400);
    expect((await send('PATCH', '/auth/me')).statusCode).toBe(400);
    expect((await send('POST', '/auth/change-password')).statusCode).toBe(400);
    expect((await send('POST', '/subscriptions/trial')).statusCode).toBe(400);
    expect((await send('PATCH', `/members/${ownerId}/role`)).statusCode).toBe(400);
  });
});

describe('the dashboard endpoints with every optional field empty (round 5)', () => {
  /** Every key path whose value is null, e.g. `data[].price`. */
  function nullPaths(value: unknown, path = ''): string[] {
    if (value === null) return [path];
    if (Array.isArray(value)) return [...new Set(value.flatMap((item) => nullPaths(item, `${path}[]`)))];
    if (typeof value === 'object') {
      return Object.entries(value).flatMap(([key, inner]) => nullPaths(inner, path === '' ? key : `${path}.${key}`));
    }
    return [];
  }

  /** No `undefined`, NaN, "null" text, empty-string stand-in or unparsable date anywhere. */
  function expectClean(body: string): unknown {
    expect(body).not.toMatch(/undefined|NaN|Invalid Date|"null"/);
    return JSON.parse(body, (key, value: unknown) => {
      if (typeof value === 'string') expect(value, `${key} is an empty string`).not.toBe('');
      if (typeof value === 'string' && /(At|On)$/.test(key)) {
        expect(Number.isNaN(Date.parse(value)), `${key}=${value}`).toBe(false);
      }
      if (typeof value === 'number') expect(Number.isFinite(value), key).toBe(true);
      return value;
    });
  }

  let bareTenantId: string;
  let undatedId: string;
  // These repositories run on the real clock here: the dated subscription ends in an hour.
  let endsAt: Date;

  beforeEach(async () => {
    // `alpha` already has no contact details, no note and no name on its owner. Around it:
    //  - a company with nobody in it and no subscription;
    //  - a plan with no version at all, so no price, no seat limit and no billing period is known;
    //  - one subscription on it that ends this month, and one that has no end date.
    bareTenantId = uuidv7();
    endsAt = new Date(Date.now() + 3_600_000);
    const undatedTenantId = uuidv7();
    const productId = uuidv7();
    const planId = uuidv7();
    undatedId = uuidv7();
    await db.insert(schema.tenants).values([
      { id: bareTenantId, name: 'bare' },
      { id: undatedTenantId, name: 'undated' },
    ]);
    await db.insert(schema.products).values({ id: productId, code: 'stark', name: 'Stark', status: 'available' });
    await db.insert(schema.plans).values({ id: planId, productId, code: 'bare' });
    await db.insert(schema.subscriptions).values([
      { id: uuidv7(), tenantId, productId, planId, status: 'active', currentPeriodEnd: endsAt },
      { id: undatedId, tenantId: undatedTenantId, productId, planId, status: 'active' },
    ]);
  });

  const read = async (as: string, url: string) => {
    const res = await call(as, 'GET', url);
    expect(res.statusCode, url).toBe(200);
    const body = expectClean(res.body) as { data: unknown };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { data: body.data as any, nulls: nullPaths(body.data).sort() };
  };
  const CONTACT = ['contact.address', 'contact.city', 'contact.commercialRegistrationNo', 'contact.email', 'contact.phone'];

  it('staff reads: dashboard, renewals, calendar, forecast', async () => {
    // Numbers only: nothing in the dashboard may be null.
    const dashboard = await read(STAFF, '/admin/dashboard');
    expect(dashboard.nulls).toEqual([]);
    expect(dashboard.data.renewals).toMatchObject({ within30: 1, overdue: 0 });

    // No price is known for the plan: `price` is null, never 0 or an invented currency.
    const renewals = await read(STAFF, '/admin/renewals?within=all');
    expect(renewals.data).toHaveLength(1);
    expect(renewals.nulls).toEqual(['[].price']);
    // The subscription without an end date is in no renewal list, with or without the overdue ones.
    const withOverdue = await read(STAFF, '/admin/renewals?within=all&includeOverdue=true');
    expect(withOverdue.data.map((row: { subscriptionId: string }) => row.subscriptionId)).not.toContain(undatedId);

    // The month the dated subscription ends in, by the platform's clock.
    const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit' }).format(endsAt);
    const calendar = await read(STAFF, `/admin/renewals/calendar?month=${month}`);
    expect(calendar.data.total).toBe(1);
    expect(calendar.nulls).toEqual(['days[].items[].price']);
    // A month with nothing in it: every day is there with zeros and an empty list.
    const empty = await read(STAFF, '/admin/renewals/calendar?month=2031-02');
    expect(empty.nulls).toEqual([]);
    expect(empty.data.days).toHaveLength(28);
    expect(empty.data.days.every((day: { count: number; items: unknown[] }) => day.count === 0 && day.items.length === 0)).toBe(true);

    // Counted, but in no amount: there is no price to add up.
    const forecast = await read(STAFF, '/admin/renewals/forecast');
    expect(forecast.nulls).toEqual([]);
    expect(forecast.data.totals).toEqual({
      trial: { count: 0, unpriced: 0, amounts: [] },
      paid: { count: 1, unpriced: 1, amounts: [] },
    });
  });

  it('staff reads: companies list, subscriptions list, company profile and its lists', async () => {
    const list = await read(STAFF, '/admin/tenants?sort=renewal');
    expect(list.nulls).toEqual(['[].closedAt', '[].nearestRenewal']);
    const row = (name: string) => list.data.find((item: { name: string }) => item.name === name);
    // No subscription at all, and a subscription without an end date: nothing to renew.
    expect(row('bare')).toMatchObject({ userCount: 0, subscriptionCount: 0, plans: [], nearestRenewal: null });
    expect(row('undated')).toMatchObject({ subscriptionCount: 1, nearestRenewal: null });
    expect(row('undated').plans).toEqual([
      { productCode: 'stark', productName: 'Stark', planCode: 'bare', status: 'active', entitled: false },
    ]);
    expect(row('alpha').nearestRenewal).toMatchObject({ planCode: 'bare', state: 'active', band: 'within_7' });

    const subscriptions = await read(STAFF, '/admin/subscriptions');
    expect(subscriptions.nulls).toEqual([
      '[].canceledAt',
      '[].currentPeriodEnd',
      '[].renewal.daysRemaining',
      '[].renewal.endsAt',
      '[].trialEndsAt',
    ]);
    expect(subscriptions.data.find((item: { id: string }) => item.id === undatedId).renewal).toEqual({
      endsAt: null,
      daysRemaining: null,
      state: 'no_end_date',
      band: 'none',
    });

    const profile = await read(STAFF, `/admin/tenants/${tenantId}`);
    expect(profile.nulls).toEqual(
      [
        ...CONTACT,
        'closedAt',
        'lastMemberActivityAt',
        'seats.limit',
        'staffNote',
        'subscriptions[].canceledAt',
        'subscriptions[].trialEndsAt',
        'subscriptions[].version',
      ].sort(),
    );
    const bare = await read(STAFF, `/admin/tenants/${bareTenantId}`);
    expect(bare.nulls).toEqual([...CONTACT, 'closedAt', 'lastMemberActivityAt', 'seats.limit', 'staffNote'].sort());
    expect(bare.data).toMatchObject({
      members: { active: 0, invited: 0, disabled: 0, total: 0 },
      seats: { used: 0, limit: null },
      subscriptions: [],
    });
    expect(Array.isArray(bare.data.health.reasons)).toBe(true);

    const members = await read(STAFF, `/admin/tenants/${tenantId}/members`);
    expect(members.nulls).toEqual(['[].fullName', '[].lastSeenAt']);
    expect((await read(STAFF, `/admin/tenants/${bareTenantId}/members`)).data).toEqual([]);
    expect((await read(STAFF, `/admin/tenants/${bareTenantId}/events`)).data).toEqual([]);
  });

  it('company reads: own profile and subscriptions', async () => {
    const profile = await read(OWNER, '/company/profile');
    expect(profile.nulls).toEqual(
      [...CONTACT, 'seats.limit', 'subscriptions[].canceledAt', 'subscriptions[].trialEndsAt', 'subscriptions[].version'].sort(),
    );
    expect(profile.data.seats).toEqual({ used: 1, limit: null });
    expect(profile.data).not.toHaveProperty('staffNote');
    const subscriptions = await read(OWNER, '/subscriptions');
    expect(subscriptions.nulls).toEqual(['[].canceledAt', '[].trialEndsAt', '[].version']);
  });
});
