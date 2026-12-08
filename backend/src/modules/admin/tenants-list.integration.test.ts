import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { uuidv7 } from '../../common/id.js';
import { loadEnv } from '../../config/env.js';
import { createDatabase } from '../../database/client.js';
import { runMigrations } from '../../database/migrate.js';
import { createDashboardAdminRepository } from '../../database/repositories/dashboard-admin.repository.js';
import { createTenantsAdminRepository } from '../../database/repositories/tenants-admin.repository.js';
import * as schema from '../../database/schema/index.js';
import { truncateDomainTables } from '../../test/db-helpers.js';
import { createAccessTokenService } from '../auth/access-token.js';
import { createAuthService } from '../auth/auth.service.js';
import { hashPassword } from '../auth/password.js';

// GET /admin/tenants on a real MariaDB (axor_test), ADR-0054: every company with its plans and
// its nearest renewal, sorted by creation or by nearest renewal (none last), paged by cursor.
// The clock of the repositories is fixed, so every "days remaining" below is exact.
const env = loadEnv(process.env);
const database = createDatabase(env.DATABASE_URL);
const { db } = database;

const PASSWORD = 'correct horse battery staple 42';
const ORIGIN = new URL(env.WEB_ORIGIN).origin;
const ZONE = 'Africa/Cairo';
// 13:00 in Cairo.
const NOW = Date.parse('2026-10-20T10:00:00.000Z');
const DAY = 86_400_000;
const at = (days: number) => new Date(NOW + days * DAY);
const clock = { now: () => new Date(NOW), timeZone: ZONE };

const OWNER = 'owner@axor.test';
const ADMIN = 'admin@axor.test';
const SUPPORT = 'support@axor.test';

let app: ReturnType<typeof buildApp>;
let authService: ReturnType<typeof createAuthService> | undefined;
let passwordHash: string;
const tokenCache = new Map<string, string>();

/** Company name -> id, filled by the seed. */
const company: Record<string, string> = {};
const sub: Record<string, string> = {};
const ids = { stark: '', caprina: '', basic: '', pro: '', herd: '' };

interface Row {
  id: string;
  name: string;
  status: string;
  closedAt: string | null;
  createdAt: string;
  userCount: number;
  subscriptionCount: number;
  plans: Array<{ productCode: string; productName: string; planCode: string; status: string; entitled: boolean }>;
  nearestRenewal: null | {
    subscriptionId: string;
    productCode: string;
    productName: string;
    planCode: string;
    endsAt: string | null;
    daysRemaining: number | null;
    state: string;
    band: string;
  };
}
interface Meta {
  limit: number;
  offset: number;
  sort: string;
  total: number;
  nextCursor: string | null;
}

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
    tenantsAdmin: createTenantsAdminRepository(db, clock),
    dashboardAdmin: createDashboardAdminRepository(db, clock),
  });
}

async function login(email: string): Promise<string> {
  const cached = tokenCache.get(email);
  if (cached !== undefined) return cached;
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { origin: ORIGIN },
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode, `login ${email}`).toBe(200);
  const token = res.json<{ data: { accessToken: string } }>().data.accessToken;
  tokenCache.set(email, token);
  return token;
}

async function get(path: string, as: string | null = OWNER) {
  const token = as === null ? null : await login(as);
  return app.inject({
    method: 'GET',
    url: `/api/v1${path}`,
    headers: { origin: ORIGIN, ...(token !== null && { authorization: `Bearer ${token}` }) },
  });
}

async function list(query = '', as: string = OWNER): Promise<{ data: Row[]; meta: Meta }> {
  const res = await get(`/admin/tenants${query}`, as);
  expect(res.statusCode, query).toBe(200);
  return res.json<{ data: Row[]; meta: Meta }>();
}

/** Walks every page by cursor and returns the names in the order they were served. */
async function walk(query: string): Promise<{ names: string[]; pages: number; totals: number[] }> {
  const names: string[] = [];
  const totals: number[] = [];
  let cursor: string | null = null;
  let pages = 0;
  do {
    const separator = query === '' ? '?' : '&';
    const page: { data: Row[]; meta: Meta } = await list(
      cursor === null ? query : `${query}${separator}cursor=${encodeURIComponent(cursor)}`,
    );
    names.push(...page.data.map((row) => row.name));
    totals.push(page.meta.total);
    cursor = page.meta.nextCursor;
    pages += 1;
    expect(pages).toBeLessThan(50);
  } while (cursor !== null);
  return { names, pages, totals };
}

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

async function addCompany(name: string, minute: number, status: 'active' | 'suspended' | 'closed' = 'active') {
  const id = uuidv7();
  company[name] = id;
  await db.insert(schema.tenants).values({
    id,
    name,
    status,
    ...(status === 'closed' && { closedAt: at(-1) }),
    createdAt: new Date(NOW - 30 * DAY + minute * 60_000),
  });
  return id;
}

async function addSub(
  key: string,
  companyName: string,
  values: {
    product?: 'stark' | 'caprina';
    plan?: 'basic' | 'pro' | 'herd';
    status: 'trialing' | 'active' | 'past_due' | 'canceled' | 'expired';
    end: Date | null;
  },
) {
  const id = uuidv7();
  sub[key] = id;
  await db.insert(schema.subscriptions).values({
    id,
    tenantId: company[companyName] ?? '',
    productId: ids[values.product ?? 'stark'],
    planId: ids[values.plan ?? 'basic'],
    status: values.status,
    currentPeriodEnd: values.end,
    trialEndsAt: values.status === 'trialing' ? values.end : null,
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
  await truncateDomainTables(db);
  tokenCache.clear();
  for (const key of Object.keys(company)) delete company[key];
  for (const key of Object.keys(sub)) delete sub[key];
  for (const key of Object.keys(ids) as Array<keyof typeof ids>) ids[key] = uuidv7();
  await db.insert(schema.products).values([
    { id: ids.stark, code: 'stark', name: 'Stark', status: 'available' },
    { id: ids.caprina, code: 'caprina', name: 'Caprina', status: 'available' },
  ]);
  await db.insert(schema.plans).values([
    { id: ids.basic, productId: ids.stark, code: 'basic' },
    { id: ids.pro, productId: ids.stark, code: 'pro' },
    { id: ids.herd, productId: ids.caprina, code: 'herd' },
  ]);

  // Oldest first; the default order of the list is newest first.
  await addCompany('alpha', 1);
  await addCompany('beta', 2);
  await addCompany('gamma', 3, 'suspended');
  await addCompany('delta', 4);
  await addCompany('empty', 5);
  await addCompany('old', 6);
  await addCompany('gone', 7);
  await addCompany('noend', 8);
  await addCompany('twin', 9);
  await addCompany('late', 10, 'closed');

  // alpha: paid, ends in 3 days; also a Caprina trial ending in 10 days. Nearest: Stark.
  await addSub('alphaStark', 'alpha', { status: 'active', end: at(3) });
  await addSub('alphaCaprina', 'alpha', { product: 'caprina', plan: 'herd', status: 'trialing', end: at(10) });
  await addSub('beta', 'beta', { status: 'trialing', end: at(10), plan: 'pro' });
  // gamma: ended 5 days ago, waiting for a renewal. The most urgent of all.
  await addSub('gamma', 'gamma', { status: 'expired', end: at(-5) });
  await addSub('delta', 'delta', { status: 'active', end: at(40) });
  // old: ended longer ago than the overdue lookback (90 days). Nothing is waiting any more.
  await addSub('old', 'old', { status: 'expired', end: at(-100) });
  // gone: canceled. Not waiting for a renewal, whatever its date.
  await addSub('gone', 'gone', { status: 'canceled', end: at(5) });
  // noend: running without an end date. No countdown exists.
  await addSub('noend', 'noend', { status: 'active', end: null });
  // twin: the very same instant as alpha's Stark subscription. The subscription id breaks the tie, as in the renewals list.
  await addSub('twin', 'twin', { status: 'active', end: at(3) });
  // late: past due, 2 days over.
  await addSub('late', 'late', { status: 'past_due', end: at(-2) });

  await db.insert(schema.users).values([
    { id: uuidv7(), email: 'boss@alpha.test', passwordHash, tenantId: company['alpha'] ?? '', tenantRole: 'owner' },
    { id: uuidv7(), email: 'member@alpha.test', passwordHash, tenantId: company['alpha'] ?? '', tenantRole: 'member' },
    { id: uuidv7(), email: 'boss@beta.test', passwordHash, tenantId: company['beta'] ?? '', tenantRole: 'owner' },
    { id: uuidv7(), email: OWNER, passwordHash, platformRole: 'owner' },
    { id: uuidv7(), email: ADMIN, passwordHash, platformRole: 'admin' },
    { id: uuidv7(), email: SUPPORT, passwordHash, platformRole: 'support' },
  ]);
  app = newApp();
});

afterAll(async () => {
  await authService?.drain();
  await database.close();
});

const byId = (...names: string[]) =>
  [...names].sort((a, b) => ((company[a] ?? '') < (company[b] ?? '') ? -1 : 1));
/**
 * The expected order by nearest renewal: the order of the renewals list (end date, then
 * subscription id), then the companies with nothing waiting by company id.
 */
const byRenewal = () => [
  'gamma',
  'late',
  ...((sub['alphaStark'] ?? '') < (sub['twin'] ?? '') ? ['alpha', 'twin'] : ['twin', 'alpha']),
  'beta',
  'delta',
  ...byId('empty', 'old', 'gone', 'noend'),
];
const NEWEST_FIRST = ['late', 'twin', 'noend', 'gone', 'old', 'empty', 'delta', 'gamma', 'beta', 'alpha'];

describe('who may list companies', () => {
  it('owner, admin and support may; company users and anonymous callers may not', async () => {
    for (const email of [OWNER, ADMIN, SUPPORT]) {
      const res = await get('/admin/tenants?sort=renewal', email);
      expect(res.statusCode, email).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
    }
    for (const email of ['boss@alpha.test', 'member@alpha.test']) {
      const res = await get('/admin/tenants?sort=renewal', email);
      expect(res.statusCode, email).toBe(403);
      expect(res.body).not.toMatch(/alpha|stark/i);
      // The check runs before the input is looked at: junk still answers 403, not 400.
      expect((await get('/admin/tenants?sort=nope&cursor=x', email)).statusCode, email).toBe(403);
    }
    expect((await get('/admin/tenants', null)).statusCode).toBe(401);
  });
});

describe('what each company carries', () => {
  it('keeps the old fields and adds the plans, the count and the nearest renewal', async () => {
    const { data, meta } = await list();
    expect(data.map((row) => row.name)).toEqual(NEWEST_FIRST);
    expect(meta).toEqual({ limit: 20, offset: 0, sort: 'created', total: 10, nextCursor: null });
    const alpha = data.find((row) => row.name === 'alpha');
    expect(alpha).toEqual({
      id: company['alpha'],
      name: 'alpha',
      status: 'active',
      closedAt: null,
      createdAt: new Date(NOW - 30 * DAY + 60_000).toISOString(),
      userCount: 2,
      subscriptionCount: 2,
      // Ordered by system name.
      plans: [
        { productCode: 'caprina', productName: 'Caprina', planCode: 'herd', status: 'trialing', entitled: true },
        { productCode: 'stark', productName: 'Stark', planCode: 'basic', status: 'active', entitled: true },
      ],
      nearestRenewal: {
        subscriptionId: sub['alphaStark'],
        productCode: 'stark',
        productName: 'Stark',
        planCode: 'basic',
        endsAt: at(3).toISOString(),
        daysRemaining: 3,
        state: 'active',
        band: 'within_7',
      },
    });
  });

  it('uses the renewal rule of the server for every state', async () => {
    const { data } = await list();
    const renewalOf = (name: string) => {
      const found = data.find((row) => row.name === name)?.nearestRenewal;
      return found === null || found === undefined ? null : [found.daysRemaining, found.state, found.band];
    };
    expect(renewalOf('beta')).toEqual([10, 'trial', 'within_14']);
    expect(renewalOf('gamma')).toEqual([-5, 'expired', 'overdue']);
    expect(renewalOf('late')).toEqual([-2, 'past_due', 'overdue']);
    expect(renewalOf('delta')).toEqual([40, 'active', 'later']);
    expect(renewalOf('twin')).toEqual([3, 'active', 'within_7']);
  });

  it('has no nearest renewal when nothing is waiting, and says so with null, never a blank', async () => {
    const res = await get('/admin/tenants');
    expectClean(res.body);
    const data = res.json<{ data: Row[] }>().data;
    const row = (name: string) => data.find((item) => item.name === name);
    // No subscription at all: every optional field is null or empty, the keys are all there.
    expect(row('empty')).toEqual({
      id: company['empty'],
      name: 'empty',
      status: 'active',
      closedAt: null,
      createdAt: new Date(NOW - 30 * DAY + 5 * 60_000).toISOString(),
      userCount: 0,
      subscriptionCount: 0,
      plans: [],
      nearestRenewal: null,
    });
    // Ended before the overdue lookback, canceled, or without an end date: the subscription is
    // listed in `plans`, but nothing is waiting for a renewal.
    for (const name of ['old', 'gone', 'noend']) {
      expect(row(name)?.nearestRenewal, name).toBeNull();
      expect(row(name)?.subscriptionCount, name).toBe(1);
      expect(row(name)?.plans, name).toHaveLength(1);
    }
    expect(row('old')?.plans[0]).toMatchObject({ status: 'expired', entitled: false });
    expect(row('gone')?.plans[0]).toMatchObject({ status: 'canceled', entitled: false });
    // A running subscription without an end date never grants access (same reading as everywhere).
    expect(row('noend')?.plans[0]).toMatchObject({ status: 'active', entitled: false });
    expect(row('late')?.closedAt).toBe(at(-1).toISOString());
  });

  it('agrees with GET /admin/renewals: the nearest renewal is the company\'s first row there', async () => {
    const renewals = (await get('/admin/renewals?within=all&includeOverdue=true&limit=100')).json<{
      data: Array<{ tenantId: string; subscriptionId: string; renewal: Record<string, unknown> }>;
    }>().data;
    const firstOf = new Map<string, (typeof renewals)[number]>();
    for (const item of renewals) if (!firstOf.has(item.tenantId)) firstOf.set(item.tenantId, item);
    const { data } = await list('?limit=100');
    for (const row of data) {
      const first = firstOf.get(row.id);
      if (first === undefined) {
        expect(row.nearestRenewal, row.name).toBeNull();
        continue;
      }
      expect(row.nearestRenewal?.subscriptionId, row.name).toBe(first.subscriptionId);
      const { endsAt, daysRemaining, state, band } = row.nearestRenewal ?? {};
      expect({ endsAt, daysRemaining, state, band }, row.name).toEqual(first.renewal);
    }
    // And the order by nearest renewal is the order companies first appear in that list.
    const sorted = await list('?sort=renewal&limit=100');
    expect(sorted.data.filter((row) => row.nearestRenewal !== null).map((row) => row.id)).toEqual([...firstOf.keys()]);
  });

  it('the overdue lookback has the same edge as the renewals list (90 days)', async () => {
    await addCompany('edge-in', 20);
    await addCompany('edge-out', 21);
    await addSub('edgeIn', 'edge-in', { status: 'expired', end: new Date(NOW - 90 * DAY + 1000) });
    await addSub('edgeOut', 'edge-out', { status: 'expired', end: new Date(NOW - 90 * DAY) });
    const { data } = await list('?sort=renewal');
    expect(data[0]?.name).toBe('edge-in');
    expect(data[0]?.nearestRenewal?.daysRemaining).toBe(-90);
    expect(data.find((row) => row.name === 'edge-out')?.nearestRenewal).toBeNull();
  });
});

describe('sorting by nearest renewal', () => {
  it('puts the most urgent first, in the order of the renewals list, and companies with nothing to renew last', async () => {
    const { data, meta } = await list('?sort=renewal');
    expect(data.map((row) => row.name)).toEqual(byRenewal());
    expect(meta).toEqual({ limit: 20, offset: 0, sort: 'renewal', total: 10, nextCursor: null });
  });

  it('keeps the filters and the search, and counts what matches', async () => {
    const active = await list('?sort=renewal&status=active');
    expect(active.data.map((row) => row.name)).toEqual(byRenewal().filter((name) => !['gamma', 'late'].includes(name)));
    expect(active.meta.total).toBe(8);
    const suspended = await list('?sort=renewal&status=suspended');
    expect(suspended.data.map((row) => row.name)).toEqual(['gamma']);
    expect(suspended.meta.total).toBe(1);
    const found = await list('?sort=renewal&q=alp');
    expect(found.data.map((row) => row.name)).toEqual(['alpha']);
    expect(found.meta).toMatchObject({ total: 1, nextCursor: null });
    const none = await list('?sort=renewal&q=zzz&status=active');
    expect(none.data).toEqual([]);
    expect(none.meta).toMatchObject({ total: 0, nextCursor: null });
  });
});

describe('paging', () => {
  it.each([1, 2, 3, 4, 9, 10])('walks every page of %i by cursor with no repeat and no gap, in both orders', async (size) => {
    const created = await walk(`?limit=${size}`);
    expect(created.names).toEqual(NEWEST_FIRST);
    expect(created.pages).toBe(Math.ceil(10 / size));
    expect(new Set(created.totals)).toEqual(new Set([10]));
    const renewal = await walk(`?sort=renewal&limit=${size}`);
    // Crosses the dated/undated border and the tie between alpha and twin at every page size.
    expect(renewal.names).toEqual(byRenewal());
    expect(renewal.pages).toBe(Math.ceil(10 / size));
    expect(new Set(renewal.totals)).toEqual(new Set([10]));
  });

  it('pages a filtered and a searched list the same way', async () => {
    const active = await walk('?sort=renewal&status=active&limit=3');
    expect(active.names).toEqual(byRenewal().filter((name) => !['gamma', 'late'].includes(name)));
    expect(new Set(active.totals)).toEqual(new Set([8]));
    const newest = await walk('?status=active&limit=3');
    expect(newest.names).toEqual(NEWEST_FIRST.filter((name) => !['gamma', 'late'].includes(name)));
  });

  it('a company created between two pages does not shift the next page (keyset, not offset)', async () => {
    const first = await list('?limit=4');
    await addCompany('newcomer', 60);
    const second = await list(`?limit=4&cursor=${encodeURIComponent(first.meta.nextCursor ?? '')}`);
    expect(second.data.map((row) => row.name)).toEqual(NEWEST_FIRST.slice(4, 8));
    expect(second.meta.total).toBe(11);
  });

  it('still honors limit and offset for callers that page by number', async () => {
    const page = await list('?limit=2&offset=3');
    expect(page.data.map((row) => row.name)).toEqual(NEWEST_FIRST.slice(3, 5));
    expect(page.meta).toMatchObject({ limit: 2, offset: 3, total: 10 });
    expect(page.meta.nextCursor).not.toBeNull();
    const past = await list('?offset=50');
    expect(past.data).toEqual([]);
    expect(past.meta).toMatchObject({ total: 10, nextCursor: null });
  });

  it('refuses a cursor that is junk, belongs to the other sort, or comes with an offset', async () => {
    const created = (await list('?limit=2')).meta.nextCursor ?? '';
    const renewal = (await list('?sort=renewal&limit=2')).meta.nextCursor ?? '';
    for (const query of [
      '?cursor=x',
      '?cursor=',
      `?cursor=${'a'.repeat(241)}`,
      `?sort=renewal&cursor=${encodeURIComponent(created)}`,
      `?cursor=${encodeURIComponent(renewal)}`,
      `?cursor=${encodeURIComponent(created)}&offset=2`,
      '?sort=renewal&offset=2',
      '?sort=name',
      '?sort=',
      '?limit=101',
      '?limit=0',
      '?tenantId=1',
    ]) {
      const res = await get(`/admin/tenants${query}`);
      expect(res.statusCode, query).toBe(400);
    }
  });
});
