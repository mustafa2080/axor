import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { uuidv7 } from '../common/id.js';
import { loadEnv } from '../config/env.js';
import { createDatabase } from '../database/client.js';
import { runMigrations } from '../database/migrate.js';
import { createCompanyProfileRepository } from '../database/repositories/company-profile.repository.js';
import { createDashboardAdminRepository } from '../database/repositories/dashboard-admin.repository.js';
import { createIdempotencyKeysRepository } from '../database/repositories/idempotency-keys.repository.js';
import { createPlatformUsersAdminRepository } from '../database/repositories/platform-users-admin.repository.js';
import { createSubscriptionsRepository } from '../database/repositories/subscriptions.repository.js';
import { createTenantsAdminRepository } from '../database/repositories/tenants-admin.repository.js';
import * as schema from '../database/schema/index.js';
import { requirePlatformScope } from '../domain/platform-scope.js';
import { truncateDomainTables } from '../test/db-helpers.js';
import { createAccessTokenService } from './auth/access-token.js';
import { createAuthService } from './auth/auth.service.js';
import { hashPassword } from './auth/password.js';
import { createIdempotency } from './idempotency/idempotency.js';
import { INVENTORY, PUBLIC } from './route-inventory.js';

// Round 6 security probes (docs/security/security-review-2026-11.md, addendum "Round 6"), run
// against the real app and a real MariaDB (axor_test). Each block is one attack that was actually
// tried on the round-5 code; the ones marked R6-Sxx failed before their fix.
const env = loadEnv(process.env);
const database = createDatabase(env.DATABASE_URL);
const { db } = database;

const PASSWORD = 'correct horse battery staple 42';
const ORIGIN = new URL(env.WEB_ORIGIN).origin;
const NOW = Date.parse('2026-10-20T10:00:00.000Z');
const DAY = 86_400_000;
const at = (days: number) => new Date(NOW + days * DAY);
const clock = { now: () => new Date(NOW), timeZone: 'Africa/Cairo' };

const OWNER = 'owner@axor.test';
const OWNER2 = 'owner2@axor.test';
const ADMIN = 'admin@axor.test';
const SUPPORT = 'support@axor.test';
const BOSS = 'boss@alpha.test';

let app: ReturnType<typeof buildApp>;
let authService: ReturnType<typeof createAuthService> | undefined;
let passwordHash: string;
const tokenCache = new Map<string, string>();
const ids = { alpha: '', beta: '', product: '', plan: '', version: '', subAlpha: '', subBeta: '', owner: '', owner2: '', admin: '', support: '' };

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
    subscriptions: createSubscriptionsRepository(db, clock),
    companyProfile: createCompanyProfileRepository(db, clock),
    dashboardAdmin: createDashboardAdminRepository(db, clock),
    tenantsAdmin: createTenantsAdminRepository(db, clock),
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const dataOf = (res: { json: <T>() => T }) => res.json<{ data: any }>().data;
const errorOf = (res: { json: <T>() => T }) => res.json<{ error: { code: string } }>().error.code;
const tenantRow = async (id: string) => (await db.select().from(schema.tenants).where(eq(schema.tenants.id, id)))[0];
const userRow = async (id: string) => (await db.select().from(schema.users).where(eq(schema.users.id, id)))[0];

/** A strict RFC 4180 reader: what a spreadsheet program does with the file, cell by cell. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell === '') quoted = true;
    else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\r' && text[i + 1] === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else cell += char;
  }
  expect(quoted, 'unterminated quote').toBe(false);
  expect(cell === '' && row.length === 0, 'file ends with a line end').toBe(true);
  return rows;
}

// What a spreadsheet may run: a cell that STARTS with one of these, in ASCII or full-width form.
const FORMULA_START = /^[=+\-@\t\r\uFF1D\uFF0B\uFF0D\uFF20]/;
// The same right after a `;` or a tab: where the cell would start for a program that reads `;` or
// tab as the column separator (Excel does in many regional settings).
const FORMULA_AFTER_SEPARATOR = /[;\t][ \u00A0]*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]/;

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
    { id: ids.alpha, name: 'شركة ألفا', contactEmail: 'info@alpha.test', staffNote: 'SECRET-STAFF-NOTE' },
    { id: ids.beta, name: 'beta' },
  ]);
  await db.insert(schema.users).values([
    { id: uuidv7(), email: BOSS, passwordHash, tenantId: ids.alpha, tenantRole: 'owner' },
    { id: uuidv7(), email: 'boss@beta.test', passwordHash, tenantId: ids.beta, tenantRole: 'owner' },
    { id: ids.owner, email: OWNER, passwordHash, platformRole: 'owner' },
    { id: ids.owner2, email: OWNER2, passwordHash, platformRole: 'owner' },
    { id: ids.admin, email: ADMIN, passwordHash, platformRole: 'admin' },
    { id: ids.support, email: SUPPORT, passwordHash, platformRole: 'support' },
  ]);
  await db.insert(schema.products).values({ id: ids.product, code: 'stark', name: 'Stark', status: 'available' });
  await db.insert(schema.plans).values({ id: ids.plan, productId: ids.product, code: 'basic', currentVersionId: ids.version });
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
  const base = { productId: ids.product, planId: ids.plan };
  await db.insert(schema.subscriptions).values([
    { ...base, id: ids.subAlpha, tenantId: ids.alpha, status: 'active', currentPeriodEnd: at(3) },
    { ...base, id: ids.subBeta, tenantId: ids.beta, status: 'active', currentPeriodEnd: at(10) },
  ]);
  app = newApp();
});

afterAll(async () => {
  await authService?.drain();
  await database.close();
});

describe('CSV exports: what companies type cannot run in the spreadsheet of a staff member', () => {
  const NAMES = [
    `=cmd|' /C calc'!A0`,
    '+SUM(1,2)',
    '-2+3',
    '@SUM(1)',
    '=شركة "النور", للتجارة',
    // R6-S01: a program that splits on `;` starts a new cell after it.
    'النور;=HYPERLINK("http://evil.test","x")',
    'Nile; -2+3',
    // R6-S01: full-width signs, which a spreadsheet may read as their ASCII twins.
    '\uFF1DSUM(1)',
    '<img src=x onerror=alert(1)>',
  ];

  it('through the real registration and profile routes: every cell is text, every row keeps its shape', async () => {
    for (const [index, companyName] of NAMES.entries()) {
      const email = `csv${index}@probe.test`;
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        // Registration is throttled per address (five were let through, the sixth got 429).
        remoteAddress: `10.8.0.${index + 1}`,
        headers: { origin: ORIGIN },
        payload: { companyName, email, password: PASSWORD },
      });
      expect(res.statusCode, companyName).toBe(201);
      tokenCache.set(email, dataOf(res).accessToken as string);
    }
    // Free-text contact fields of one of them.
    const patched = await call('PATCH', '/company/profile', 'csv0@probe.test', {
      city: '=HYPERLINK("http://evil.test","x")',
      address: 'شارع 9;@SUM(1), "الدور" 3',
      email: '=1+1@evil.test',
    });
    expect(patched.statusCode).toBe(200);

    const res = await call('GET', '/admin/exports/companies.csv', ADMIN);
    expect(res.statusCode).toBe(200);
    const rows = parseCsv(res.body.replace(/^\uFEFF/, ''));
    expect(rows).toHaveLength(1 + 2 + NAMES.length);
    const width = rows[0]?.length;
    expect(width).toBe(10);
    for (const row of rows.slice(1)) {
      expect(row, row.join('|')).toHaveLength(10);
      for (const cell of row) {
        expect(cell, cell).not.toMatch(FORMULA_START);
        expect(cell, cell).not.toMatch(FORMULA_AFTER_SEPARATOR);
      }
    }
    // Nothing is lost: the text is still there behind the apostrophe.
    const cells = rows.flat();
    expect(cells).toContain(`'=cmd|' /C calc'!A0`);
    expect(cells).toContain(`'=شركة "النور", للتجارة`);
    expect(cells).toContain('<img src=x onerror=alert(1)>');

    // The renewals export carries company names too.
    await db.insert(schema.subscriptions).values({
      id: uuidv7(),
      tenantId: (await db.select().from(schema.tenants).where(eq(schema.tenants.name, NAMES[5] ?? '')))[0]?.id ?? '',
      productId: ids.product,
      planId: ids.plan,
      status: 'active',
      currentPeriodEnd: at(5),
    });
    const renewals = await call('GET', '/admin/exports/renewals.csv?within=all', OWNER);
    expect(renewals.statusCode).toBe(200);
    const renewalRows = parseCsv(renewals.body.replace(/^\uFEFF/, ''));
    expect(renewalRows).toHaveLength(4);
    for (const row of renewalRows.slice(1)) {
      expect(row).toHaveLength(15);
      for (const cell of row) {
        expect(cell, cell).not.toMatch(FORMULA_START);
        expect(cell, cell).not.toMatch(FORMULA_AFTER_SEPARATOR);
      }
    }
  });

  it('the file name and the other headers are fixed text, and the answer cannot be sniffed as a page', async () => {
    const res = await call('GET', '/admin/exports/companies.csv', OWNER, undefined, {
      'x-request-id': 'evil"\r\nSet-Cookie: a=b',
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toBe('attachment; filename="companies.csv"');
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['set-cookie']).toBeUndefined();
    // A request id that is not a plain token is replaced, never echoed.
    expect(String(res.headers['x-request-id'])).toMatch(/^[\w.-]{8,64}$/);
  });

  it('allows ten of each export a minute per address and refuses the eleventh without reading anything', async () => {
    // Measured: the allowance is per export route, so 20 files a minute in all from one address.
    for (let i = 0; i < 20; i += 1) {
      const res = await call('GET', i % 2 === 0 ? '/admin/exports/companies.csv' : '/admin/exports/renewals.csv', OWNER);
      expect(res.statusCode, `export ${i + 1}`).toBe(200);
    }
    const before = await db.select().from(schema.auditLogs);
    for (const path of ['/admin/exports/companies.csv', '/admin/exports/renewals.csv']) {
      const res = await call('GET', path, OWNER);
      expect(res.statusCode, path).toBe(429);
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
      expect(res.body).not.toContain('alpha');
    }
    // Refused exports are not recorded as exports.
    expect(await db.select().from(schema.auditLogs)).toHaveLength(before.length);
    // The ordinary reads of the dashboard have their own, larger allowance.
    expect((await call('GET', '/admin/dashboard', OWNER)).statusCode).toBe(200);
  });
});

describe('hostile query input on the round-5 reads: always a 400, never a 500 and never data', () => {
  const NASTY = [
    "' OR '1'='1",
    '1; DROP TABLE tenants;--',
    '%',
    '%25%25',
    '__',
    '../../etc/passwd',
    '\u0000',
    'a'.repeat(5000),
    '9999-99',
    '0000-00-00',
    '2026-02-30',
    '2199-12-31',
    '-1',
    '1e9',
    'NaN',
    '[]',
    '{"$gt":""}',
    'eyJ0IjoiMjAyNi0xMC0yMFQxMDowMDowMC4wMDBaIiwiaSI6IicgT1IgMT0xIn0', // cursor JSON with SQL in the id
    Buffer.from(JSON.stringify({ t: '2026-10-20T10:00:00.000Z', i: ids.alpha, __proto__: { x: 1 } })).toString('base64url'),
  ];
  const TARGETS: Array<[string, string[]]> = [
    ['/admin/dashboard', ['x']],
    ['/admin/renewals', ['within', 'includeOverdue', 'productCode', 'status', 'limit', 'cursor']],
    ['/admin/renewals/calendar', ['month']],
    ['/admin/renewals/calendar/day', ['date']],
    ['/admin/renewals/forecast', ['x']],
    ['/admin/search', ['q']],
    ['/admin/tenants', ['q', 'sort', 'status', 'limit', 'offset', 'cursor']],
    ['/admin/tenants/ID', ['x']],
    ['/admin/tenants/ID/members', ['limit', 'cursor']],
    ['/admin/tenants/ID/events', ['limit', 'cursor']],
    ['/admin/permissions', ['x']],
    ['/admin/settings', ['x']],
    ['/admin/platform-users', ['x']],
    ['/company/profile', ['x']],
  ];

  it('holds for every parameter of every route', async () => {
    const token = await login(OWNER);
    const bossToken = await login(BOSS);
    let sent = 0;
    for (const [route, params] of TARGETS) {
      const path = route.replace('ID', ids.alpha);
      for (const param of params) {
        for (const value of NASTY) {
          // Fresh in-memory counters every 50 requests: limits are per user now (ADR-0062), and this
          // test is about input handling, not rate limits. Tokens stay valid across apps.
          if (sent > 0 && sent % 50 === 0) {
            await app.close();
            app = newApp();
          }
          const res = await app.inject({
            method: 'GET',
            url: `/api/v1${path}?${param}=${encodeURIComponent(value)}`,
            // A fresh address per request: this test is about input handling, not rate limits.
            remoteAddress: `10.9.${Math.floor(sent / 250)}.${sent % 250}`,
            headers: { authorization: `Bearer ${route.startsWith('/company') ? bossToken : token}` },
          });
          sent += 1;
          const label = `${path}?${param}=${value.slice(0, 40)}`;
          expect(res.statusCode, label).toBeLessThan(500);
          // The only values above that are valid input somewhere.
          const valid =
            (param === 'q' && value.length <= 100) ||
            (param === 'date' && value === '2199-12-31') ||
            // A code-shaped value that names no product: an empty list, checked below.
            (param === 'productCode' && /^[a-z0-9][a-z0-9_-]{0,49}$/i.test(value));
          if (!valid) expect(res.statusCode, label).toBe(400);
          // No answer explains itself with SQL, a stack or a driver message.
          expect(res.body, label).not.toMatch(/select |syntax|sqlstate|ER_[A-Z_]+|\bat .+:\d+:\d+|node_modules|drizzle|mysql/i);
          if (res.statusCode === 200 && param === 'productCode') {
            expect(res.json<{ data: unknown[] }>().data, label).toEqual([]);
          }
          if (res.statusCode === 200 && param === 'q') {
            // `%` and `_` are plain characters in a search, never wildcards.
            const body = res.json<{ data: unknown }>().data;
            const companies = Array.isArray(body) ? body : (body as { companies: unknown[] }).companies;
            expect(companies, label).toEqual([]);
          }
        }
      }
    }
    expect(sent).toBeGreaterThan(300);
    // The tables are still there.
    expect(await tenantRow(ids.alpha)).toBeDefined();
  });

  it('a malformed id in the path is a 400/404, on reads and on writes', async () => {
    for (const id of ["'%20OR%201=1--", '..%2F..%2Fadmin', ids.alpha.replaceAll('-', ''), `${ids.alpha}%00`]) {
      for (const [method, path, body] of [
        ['GET', `/admin/tenants/${id}`, undefined],
        ['PATCH', `/admin/tenants/${id}`, { city: 'x' }],
        ['POST', `/admin/subscriptions/${id}/renew`, { days: 1 }],
        ['POST', `/admin/subscriptions/${id}/change-plan`, { planCode: 'basic' }],
        ['POST', `/admin/platform-users/${id}/disable`, { currentPassword: PASSWORD }],
      ] as const) {
        const res = await call(method, path, OWNER, body);
        expect([400, 404], `${method} ${path}`).toContain(res.statusCode);
      }
    }
  });
});

describe('extra body fields on the round-5 writes are refused, not ignored (mass assignment)', () => {
  it('holds for renew, change plan, company edit, own profile and staff accounts', async () => {
    const attempts: Array<['POST' | 'PATCH', string, string, Record<string, unknown>]> = [
      ['POST', `/admin/subscriptions/${ids.subAlpha}/renew`, ADMIN, { days: 30, status: 'active' }],
      ['POST', `/admin/subscriptions/${ids.subAlpha}/renew`, ADMIN, { days: 30, tenantId: ids.beta }],
      ['POST', `/admin/subscriptions/${ids.subAlpha}/renew`, ADMIN, { days: 30, until: at(40).toISOString() }],
      ['POST', `/admin/subscriptions/${ids.subAlpha}/change-plan`, ADMIN, { planCode: 'basic', priceMinor: 0 }],
      ['POST', `/admin/subscriptions/${ids.subAlpha}/change-plan`, ADMIN, { planCode: 'basic', productId: ids.product }],
      ['PATCH', `/admin/tenants/${ids.alpha}`, ADMIN, { city: 'x', name: 'renamed' }],
      ['PATCH', `/admin/tenants/${ids.alpha}`, ADMIN, { city: 'x', status: 'suspended' }],
      ['PATCH', `/admin/tenants/${ids.alpha}`, ADMIN, { city: 'x', id: ids.beta }],
      ['PATCH', '/company/profile', BOSS, { city: 'x', staffNote: 'mine' }],
      ['PATCH', '/company/profile', BOSS, { city: 'x', tenantId: ids.beta }],
      ['PATCH', '/company/profile', BOSS, { city: 'x', __proto__: { status: 'x' }, constructor: {} }],
      [
        'POST',
        '/admin/platform-users',
        OWNER,
        { email: 'x@axor.test', role: 'support', password: 'a long enough initial passphrase 77', currentPassword: PASSWORD, mustChangePassword: false },
      ],
      [
        'POST',
        '/admin/platform-users',
        OWNER,
        { email: 'x@axor.test', role: 'support', password: 'a long enough initial passphrase 77', currentPassword: PASSWORD, tenantId: ids.alpha, tenantRole: 'owner' },
      ],
      ['PATCH', `/admin/platform-users/${ids.support}/role`, OWNER, { role: 'admin', currentPassword: PASSWORD, status: 'disabled' }],
      ['POST', `/admin/platform-users/${ids.support}/disable`, OWNER, { currentPassword: PASSWORD, role: 'owner' }],
    ];
    for (const [method, path, as, body] of attempts) {
      const res = await call(method, path, as, body);
      expect(res.statusCode, `${method} ${path} ${JSON.stringify(body)}`).toBe(400);
    }
    expect(await tenantRow(ids.alpha)).toMatchObject({ name: 'شركة ألفا', status: 'active', city: null, staffNote: 'SECRET-STAFF-NOTE' });
    expect((await db.select().from(schema.subscriptions).where(eq(schema.subscriptions.id, ids.subAlpha)))[0]?.currentPeriodEnd).toEqual(at(3));
    expect(await userRow(ids.support)).toMatchObject({ platformRole: 'support', status: 'active' });
    expect(await db.select().from(schema.users).where(eq(schema.users.email, 'x@axor.test'))).toHaveLength(0);
  });
});

describe('Idempotency-Key cannot be used to replay an answer where it does not belong', () => {
  it('same key on another subscription, by another staff member, or by someone without the right', async () => {
    const key = { 'idempotency-key': 'r6-probe-key-0001' };
    const first = await call('POST', `/admin/subscriptions/${ids.subAlpha}/renew`, ADMIN, { days: 30 }, key);
    expect(first.statusCode).toBe(200);
    // The same person, the same key, another company's subscription: not the stored answer.
    const other = await call('POST', `/admin/subscriptions/${ids.subBeta}/renew`, ADMIN, { days: 30 }, key);
    expect(other.body).not.toBe(first.body);
    expect(other.body).not.toContain(ids.subAlpha);
    expect([200, 409, 422]).toContain(other.statusCode);
    // Support may not renew, with or without somebody else's key.
    const support = await call('POST', `/admin/subscriptions/${ids.subAlpha}/renew`, SUPPORT, { days: 30 }, key);
    expect(support.statusCode).toBe(403);
    expect(support.body).not.toContain(ids.subAlpha);
    // A company user neither.
    const boss = await call('POST', `/admin/subscriptions/${ids.subAlpha}/renew`, BOSS, { days: 30 }, key);
    expect(boss.statusCode).toBe(403);
    // Another manager with the same key does the work for themselves: it is not the first answer replayed.
    const owner = await call('POST', `/admin/subscriptions/${ids.subAlpha}/renew`, OWNER, { days: 30 }, key);
    expect(owner.statusCode).toBe(200);
    expect(dataOf(owner).currentPeriodEnd).toBe(at(63).toISOString());
  });
});

describe('platform staff accounts: privilege and session rules under attack', () => {
  const NEW = { email: 'new.person@axor.test', role: 'support', password: 'a long enough initial passphrase 77' };

  it('a demoted owner loses the owner routes on the very next request, with the token already issued', async () => {
    const token = await login(OWNER2);
    expect((await call('GET', '/admin/platform-users', OWNER2)).statusCode).toBe(200);
    const demoted = await call('PATCH', `/admin/platform-users/${ids.owner2}/role`, OWNER, { role: 'support', currentPassword: PASSWORD });
    expect(demoted.statusCode).toBe(200);
    for (const [method, path, body] of [
      ['GET', '/admin/platform-users', undefined],
      ['POST', '/admin/platform-users', { ...NEW, currentPassword: PASSWORD }],
      ['PATCH', `/admin/platform-users/${ids.owner}/role`, { role: 'support', currentPassword: PASSWORD }],
      ['GET', '/admin/exports/companies.csv', undefined],
      ['GET', '/admin/settings', undefined],
      ['POST', `/admin/subscriptions/${ids.subAlpha}/renew`, { days: 5 }],
    ] as const) {
      const res = await app.inject({
        method,
        url: `/api/v1${path}`,
        headers: { origin: ORIGIN, authorization: `Bearer ${token}` },
        ...(body !== undefined && { payload: body }),
      });
      expect(res.statusCode, `${method} ${path}`).toBe(403);
    }
    expect(await userRow(ids.owner)).toMatchObject({ platformRole: 'owner', status: 'active' });
  });

  it('R6-S02: an owner who was demoted or disabled while their request was on its way changes nothing', async () => {
    // The route checked the role a moment ago; the repository must check it again on locked rows.
    const staff = createPlatformUsersAdminRepository(db);
    const stale = requirePlatformScope({ kind: 'platform', userId: ids.owner2, role: 'owner' }, 'platform:users:manage');
    await db.update(schema.users).set({ platformRole: 'support' }).where(eq(schema.users.id, ids.owner2));
    await expect(staff.changeRole(stale, ids.admin, 'owner')).rejects.toMatchObject({ statusCode: 403 });
    await expect(staff.disable(stale, ids.owner)).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      staff.create(stale, { email: 'sneaky@axor.test', fullName: null, role: 'owner', passwordHash }),
    ).rejects.toMatchObject({ statusCode: 403 });
    await db.update(schema.users).set({ platformRole: 'owner', status: 'disabled' }).where(eq(schema.users.id, ids.owner2));
    await expect(staff.changeRole(stale, ids.admin, 'owner')).rejects.toMatchObject({ statusCode: 403 });
    await expect(staff.enable(stale, ids.owner2)).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      staff.create(stale, { email: 'sneaky@axor.test', fullName: null, role: 'owner', passwordHash }),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(await userRow(ids.admin)).toMatchObject({ platformRole: 'admin' });
    expect(await userRow(ids.owner)).toMatchObject({ status: 'active' });
    expect(await db.select().from(schema.users).where(eq(schema.users.email, 'sneaky@axor.test'))).toHaveLength(0);
    expect(await db.select().from(schema.auditLogs)).toHaveLength(0);
  });

  it('without the password a stolen owner token learns nothing and changes nothing, and five wrong guesses lock the step-up', async () => {
    // A taken email and an unknown id answer exactly like any other request with a wrong password.
    const taken = await call('POST', '/admin/platform-users', OWNER, { ...NEW, email: ADMIN, currentPassword: 'wrong guess 1' });
    expect([taken.statusCode, errorOf(taken)]).toEqual([400, 'INVALID_CURRENT_PASSWORD']);
    const unknown = await call('POST', `/admin/platform-users/${uuidv7()}/disable`, OWNER, { currentPassword: 'wrong guess 2' });
    expect([unknown.statusCode, errorOf(unknown)]).toEqual([400, 'INVALID_CURRENT_PASSWORD']);
    for (let i = 3; i <= 5; i += 1) {
      const res = await call('PATCH', `/admin/platform-users/${ids.admin}/role`, OWNER, { role: 'owner', currentPassword: `wrong guess ${i}` });
      expect(res.statusCode).toBe(400);
    }
    // Locked: even the right password is refused now, on every step-up route.
    const locked = await call('POST', '/admin/platform-users', OWNER, { ...NEW, currentPassword: PASSWORD });
    expect(locked.statusCode).toBe(429);
    const suspend = await call('POST', `/admin/tenants/${ids.alpha}/suspend`, OWNER, { reason: 'probe reason', currentPassword: PASSWORD });
    expect(suspend.statusCode).toBe(429);
    expect(await userRow(ids.admin)).toMatchObject({ platformRole: 'admin' });
    expect(await db.select().from(schema.users).where(eq(schema.users.email, NEW.email))).toHaveLength(0);
    expect(await tenantRow(ids.alpha)).toMatchObject({ status: 'active' });
    // Another owner is not locked by it.
    const other = await call('POST', '/admin/platform-users', OWNER2, { ...NEW, currentPassword: PASSWORD });
    expect(other.statusCode).toBe(201);
  });

  it('a new account cannot keep the password the owner chose, nor escape through a refreshed session', async () => {
    const created = await call('POST', '/admin/platform-users', OWNER, { ...NEW, role: 'admin', currentPassword: PASSWORD });
    expect(created.statusCode).toBe(201);
    const signIn = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: ORIGIN },
      payload: { email: NEW.email, password: NEW.password },
    });
    expect(signIn.statusCode).toBe(200);
    expect(dataOf(signIn).user.mustChangePassword).toBe(true);
    const cookie = String(signIn.headers['set-cookie']).split(';')[0] ?? '';
    // "Changing" to the same password is refused, in any Unicode form, and the account stays limited.
    for (const newPassword of [NEW.password, NEW.password.normalize('NFKD')]) {
      const same = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/change-password',
        headers: { origin: ORIGIN, authorization: `Bearer ${dataOf(signIn).accessToken as string}` },
        payload: { currentPassword: NEW.password, newPassword },
      });
      expect(same.statusCode).toBe(400);
    }
    // A fresh access token from the refresh cookie is just as limited.
    const refreshed = await app.inject({ method: 'POST', url: '/api/v1/auth/refresh', headers: { origin: ORIGIN, cookie } });
    expect(refreshed.statusCode).toBe(200);
    expect(dataOf(refreshed).user.mustChangePassword).toBe(true);
    for (const [method, path, body] of [
      ['GET', '/admin/dashboard', undefined],
      ['GET', '/admin/exports/companies.csv', undefined],
      ['GET', `/admin/tenants/${ids.alpha}`, undefined],
      ['PATCH', `/admin/tenants/${ids.alpha}`, { staffNote: 'x' }],
      ['POST', `/admin/subscriptions/${ids.subAlpha}/renew`, { days: 5 }],
      ['PATCH', '/auth/me', { fullName: 'x' }],
      ['GET', '/auth/sessions', undefined],
    ] as const) {
      const res = await app.inject({
        method,
        url: `/api/v1${path}`,
        headers: { origin: ORIGIN, authorization: `Bearer ${dataOf(refreshed).accessToken as string}` },
        ...(body !== undefined && { payload: body }),
      });
      expect([res.statusCode, errorOf(res)], `${method} ${path}`).toEqual([403, 'PASSWORD_CHANGE_REQUIRED']);
    }
    expect((await tenantRow(ids.alpha))?.staffNote).toBe('SECRET-STAFF-NOTE');
  });

  it('R6-S03: a staff name cannot carry control characters or line breaks', async () => {
    for (const fullName of ['Mona\r\nBcc: x@evil.test', 'a\u0000b', 'tab\there', 'bell\u0007', 'del\u007f']) {
      const res = await call('POST', '/admin/platform-users', OWNER, { ...NEW, fullName, currentPassword: PASSWORD });
      expect(res.statusCode, JSON.stringify(fullName)).toBe(400);
    }
    expect(await db.select().from(schema.users).where(eq(schema.users.email, NEW.email))).toHaveLength(0);
    // Markup is only text: it is stored and comes back as JSON, which no browser runs.
    const res = await call('POST', '/admin/platform-users', OWNER, { ...NEW, fullName: '<script>alert(1)</script>', currentPassword: PASSWORD });
    expect(res.statusCode).toBe(201);
    expect(res.headers['content-type']).toMatch(/^application\/json/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('company contact details', () => {
  it('R6-S04: the contact email is one plain address, nothing a mail program could read as more', async () => {
    for (const email of [
      'a,victim@evil.test',
      'a;b@evil.test',
      '<victim@evil.test>',
      '"Name"<a@evil.test>',
      'a@evil.test>',
      'a(comment)@evil.test',
      'a@evil.test,b@evil.test',
      'a\\@b@evil.test',
      'a@[127.0.0.1].x',
      'a:b@evil.test',
    ]) {
      for (const [path, as] of [
        ['/company/profile', BOSS],
        [`/admin/tenants/${ids.alpha}`, ADMIN],
      ] as const) {
        const res = await call('PATCH', path, as, { email });
        expect(res.statusCode, `${path} ${email}`).toBe(400);
      }
    }
    expect((await tenantRow(ids.alpha))?.contactEmail).toBe('info@alpha.test');
    // Ordinary addresses still pass, including the characters real ones use.
    for (const email of ['sales+eg@alpha-co.test', "o'brien.x_y@sub.alpha.test", 'مبيعات@alpha.test']) {
      const res = await call('PATCH', '/company/profile', BOSS, { email });
      expect(res.statusCode, email).toBe(200);
    }
  });

  it('stored markup comes back as inert JSON, on both sides, and the staff note never reaches the company', async () => {
    const payload = '<img src=x onerror=alert(1)>"\'><svg/onload=alert(2)>javascript:alert(3)';
    expect((await call('PATCH', `/admin/tenants/${ids.alpha}`, ADMIN, { city: payload, address: payload, staffNote: `${payload}\nline 2` })).statusCode).toBe(200);
    for (const [path, as] of [
      [`/admin/tenants/${ids.alpha}`, SUPPORT],
      ['/company/profile', BOSS],
      ['/admin/search?q=alpha', SUPPORT],
    ] as const) {
      const res = await call('GET', path, as);
      expect(res.statusCode, path).toBe(200);
      expect(res.headers['content-type'], path).toMatch(/^application\/json/);
      expect(res.headers['x-content-type-options'], path).toBe('nosniff');
      expect(res.headers['content-security-policy'], path).toContain("default-src 'none'");
      expect(res.headers['cache-control'], path).toBe('no-store');
      expect(res.headers['etag'], path).toBeUndefined();
    }
    const own = await call('GET', '/company/profile', BOSS);
    expect(own.body).not.toMatch(/staffNote|line 2/);
    expect(dataOf(own).contact.city).toBe(payload);
  });
});

describe('browser-side protections on the new routes', () => {
  it('another site gets no CORS permission, with or without credentials', async () => {
    const token = await login(OWNER);
    for (const origin of ['https://evil.test', 'null', `${ORIGIN}.evil.test`, ORIGIN.replace('://', '://evil.')]) {
      const preflight = await app.inject({
        method: 'OPTIONS',
        url: '/api/v1/admin/exports/companies.csv',
        headers: { origin, 'access-control-request-method': 'GET', 'access-control-request-headers': 'authorization' },
      });
      expect(preflight.headers['access-control-allow-origin'], origin).toBeUndefined();
      const read = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/dashboard',
        headers: { origin, authorization: `Bearer ${token}` },
      });
      expect(read.headers['access-control-allow-origin'], origin).toBeUndefined();
    }
  });

  it('the refresh cookie alone opens nothing: every new route needs the bearer token', async () => {
    const signIn = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: ORIGIN },
      payload: { email: OWNER, password: PASSWORD },
    });
    const setCookie = String(signIn.headers['set-cookie']);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Strict/i);
    expect(setCookie).toMatch(/Path=\/api\/v1\/auth/i);
    const cookie = setCookie.split(';')[0] ?? '';
    for (const [method, path, body] of [
      ['GET', '/admin/dashboard', undefined],
      ['GET', '/admin/exports/companies.csv', undefined],
      ['GET', '/admin/platform-users', undefined],
      ['POST', `/admin/subscriptions/${ids.subAlpha}/renew`, { days: 30 }],
      ['PATCH', `/admin/tenants/${ids.alpha}`, { staffNote: 'csrf' }],
      ['POST', '/admin/platform-users', { email: 'csrf@axor.test', role: 'owner', password: 'a long enough initial passphrase 77', currentPassword: PASSWORD }],
    ] as const) {
      const res = await app.inject({
        method,
        url: `/api/v1${path}`,
        headers: { origin: ORIGIN, cookie },
        ...(body !== undefined && { payload: body }),
      });
      expect(res.statusCode, `${method} ${path}`).toBe(401);
    }
    expect((await tenantRow(ids.alpha))?.staffNote).toBe('SECRET-STAFF-NOTE');
  });
});

describe('the edges of the HTTP layer on the round-5 routes', () => {
  const NEW_ROUTES = Object.keys(INVENTORY).filter(
    (route) =>
      INVENTORY[route] !== PUBLIC &&
      /\/(admin\/(dashboard|renewals|search|tenants\/:id|permissions|settings|exports|platform-users)|company\/profile)/.test(route),
  );

  it('HEAD, a trailing slash, another letter case or a doubled slash never get past the sign-in check', async () => {
    expect(NEW_ROUTES.length).toBeGreaterThanOrEqual(19);
    const before = await db.select().from(schema.auditLogs);
    let sent = 0;
    for (const route of NEW_ROUTES) {
      const [method, template] = route.split(' ') as [string, string];
      if (method !== 'GET') continue;
      const path = template.replace(':id', ids.alpha);
      const query = path.endsWith('/day') ? '?date=2026-10-23' : path.endsWith('/search') ? '?q=alpha' : '';
      for (const [verb, url] of [
        ['HEAD', `${path}${query}`],
        ['GET', `${path}/${query}`],
        ['GET', `${path.toUpperCase()}${query}`],
        ['GET', `${path.replace('/api/v1/', '/api/v1//')}${query}`],
        ['GET', `${path.replace('/api/v1/', '/api/v1/./')}${query}`],
        ['GET', `${path}%2f${query}`],
        ['GET', `${path};x=1${query}`],
      ] as const) {
        const res = await app.inject({ method: verb, url, remoteAddress: `10.7.${Math.floor(sent / 250)}.${sent % 250}` });
        sent += 1;
        expect([401, 404], `${verb} ${url}`).toContain(res.statusCode);
        expect(res.body, `${verb} ${url}`).not.toMatch(/alpha|SECRET-STAFF-NOTE/);
      }
    }
    expect(sent).toBeGreaterThan(80);
    // An anonymous HEAD on an export did not run the export.
    expect(await db.select().from(schema.auditLogs)).toHaveLength(before.length);
  });

  it('a body that is not plain JSON is refused before any work: forms, text, and JSON that reaches for the prototype', async () => {
    const token = await login(ADMIN);
    const url = `/api/v1/admin/subscriptions/${ids.subAlpha}/renew`;
    const base = { origin: ORIGIN, authorization: `Bearer ${token}` };
    // What a cross-site HTML form can send without a preflight.
    for (const [contentType, payload] of [
      ['application/x-www-form-urlencoded', 'days=30'],
      ['text/plain', '{"days":30}'],
      ['multipart/form-data; boundary=x', '--x\r\ncontent-disposition: form-data; name="days"\r\n\r\n30\r\n--x--\r\n'],
    ] as const) {
      const res = await app.inject({ method: 'POST', url, headers: { ...base, 'content-type': contentType }, payload });
      expect(res.statusCode, contentType).toBe(415);
    }
    for (const payload of [
      '{"__proto__":{"status":"active"},"days":30}',
      '{"constructor":{"prototype":{"role":"owner"}},"days":30}',
      '{"days":30,"days":3000}'.replace('3000', '1e400'),
      '[{"days":30}]',
      '"days=30"',
      'null',
    ]) {
      const res = await app.inject({ method: 'POST', url, headers: { ...base, 'content-type': 'application/json' }, payload });
      expect(res.statusCode, payload).toBe(400);
    }
    expect(({} as Record<string, unknown>)['status']).toBeUndefined();
    expect(({} as Record<string, unknown>)['role']).toBeUndefined();
    expect((await db.select().from(schema.subscriptions).where(eq(schema.subscriptions.id, ids.subAlpha)))[0]?.currentPeriodEnd).toEqual(at(3));
  });

  it('the command box allows sixty searches a minute per address, then answers 429 with nothing in it', async () => {
    const token = await login(SUPPORT);
    const search = () =>
      app.inject({ method: 'GET', url: '/api/v1/admin/search?q=alpha', headers: { authorization: `Bearer ${token}` } });
    for (let i = 0; i < 60; i += 1) expect((await search()).statusCode, `search ${i + 1}`).toBe(200);
    const refused = await search();
    expect(refused.statusCode).toBe(429);
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
    expect(refused.body).not.toContain(ids.alpha);
  });
});
