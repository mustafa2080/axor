import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { uuidv7 } from '../common/id.js';
import { loadEnv } from '../config/env.js';
import { createDatabase } from '../database/client.js';
import { runMigrations } from '../database/migrate.js';
import { createAuditAdminRepository } from '../database/repositories/audit-admin.repository.js';
import { createCompanyProfileRepository } from '../database/repositories/company-profile.repository.js';
import { createDashboardAdminRepository } from '../database/repositories/dashboard-admin.repository.js';
import { createMembersRepository } from '../database/repositories/members.repository.js';
import { createSubscriptionsRepository } from '../database/repositories/subscriptions.repository.js';
import { createSupportAdminRepository } from '../database/repositories/support-admin.repository.js';
import { createSupportRepository } from '../database/repositories/support.repository.js';
import { createTenantsAdminRepository } from '../database/repositories/tenants-admin.repository.js';
import * as schema from '../database/schema/index.js';
import { truncateDomainTables } from '../test/db-helpers.js';
import { createAccessTokenService } from './auth/access-token.js';
import { createAuthService } from './auth/auth.service.js';
import { hashPassword } from './auth/password.js';

// ADR-0068 on a real MariaDB: search and filters on every list, and the create, edit and delete
// that were missing. Seeded once; tests that write use rows of their own.
const env = { ...loadEnv(process.env), DASHBOARD_CACHE_TTL_MS: 0 };
const database = createDatabase(env.DATABASE_URL);
const { db } = database;
const ORIGIN = new URL(env.WEB_ORIGIN).origin;
const PASSWORD = 'correct horse battery staple 42';
const DAY_MS = 86_400_000;
const OWNER = 'owner@nile.test';
const RIVAL = 'owner@delta.test';
const STAFF = 'staff@axor.test';
const SUPPORT = 'support@axor.test';

const accessTokens = createAccessTokenService({
  secret: env.JWT_ACCESS_SECRET,
  ttlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
  issuer: 'axor-api',
  audience: 'axor-web',
});
let auth: ReturnType<typeof createAuthService>;
let app: ReturnType<typeof buildApp>;
let address = 0;
const tokens = new Map<string, string>();
const nile = uuidv7();
const delta = uuidv7();
const closedCompany = uuidv7();
const T0 = Date.UTC(2026, 5, 1, 10);

async function call(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, as: string, payload?: object) {
  address += 1;
  const remoteAddress = `10.51.${address >> 8}.${address & 255}`;
  if (!tokens.has(as)) {
    const res = await app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: { origin: ORIGIN }, remoteAddress, payload: { email: as, password: PASSWORD } });
    expect(res.statusCode, `login ${as}`).toBe(200);
    tokens.set(as, res.json<{ data: { accessToken: string } }>().data.accessToken);
  }
  return app.inject({
    method,
    url: `/api/v1${path}`,
    remoteAddress,
    headers: { origin: ORIGIN, authorization: `Bearer ${tokens.get(as)}` },
    ...(payload !== undefined && { payload }),
  });
}
/** One field of every row of a list, in the order the server gave. */
async function list(path: string, as: string, field: string): Promise<unknown[]> {
  const res = await call('GET', path, as);
  expect(res.statusCode, `${path}: ${res.body}`).toBe(200);
  return res.json<{ data: Array<Record<string, unknown>> }>().data.map((row) => row[field]);
}
/** The same, walked page by page: what a person sees by pressing "next" to the end. */
async function walk(path: string, as: string, field: string, limit: number): Promise<unknown[]> {
  const seen: unknown[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 20; page += 1) {
    const res = await call('GET', `${path}${path.includes('?') ? '&' : '?'}limit=${limit}${cursor === null ? '' : `&cursor=${cursor}`}`, as);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json<{ data: Array<Record<string, unknown>>; meta: { nextCursor: string | null } }>();
    seen.push(...body.data.map((row) => row[field]));
    cursor = body.meta.nextCursor;
    if (cursor === null) return seen;
  }
  throw new Error('the list never ended');
}

beforeAll(async () => {
  expect(new URL(env.DATABASE_URL).pathname).toBe('/axor_test');
  await runMigrations(env.DATABASE_URL);
  await truncateDomainTables(db);
  const passwordHash = await hashPassword(PASSWORD);
  auth = createAuthService({ db, accessTokens, refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS });
  app = buildApp(env, {
    checkDatabase: () => database.ping(),
    auth,
    auditAdmin: createAuditAdminRepository(db),
    companyProfile: createCompanyProfileRepository(db),
    dashboardAdmin: createDashboardAdminRepository(db),
    members: createMembersRepository(db),
    subscriptions: createSubscriptionsRepository(db),
    support: createSupportRepository(db),
    supportAdmin: createSupportAdminRepository(db),
    tenantsAdmin: createTenantsAdminRepository(db),
  });
  await app.ready();

  await db.insert(schema.tenants).values([
    { id: nile, name: 'Nile Pharma', createdAt: new Date(T0) },
    { id: delta, name: 'Delta Foods', createdAt: new Date(T0 + 1000) },
    { id: closedCompany, name: 'Nile Closed', status: 'closed', createdAt: new Date(T0 + 2000) },
  ]);
  const person = (email: string, tenantId: string, tenantRole: schema.TenantRole, n: number, more: object = {}) => ({
    id: uuidv7(), email, passwordHash, tenantId, tenantRole, createdAt: new Date(T0 + n * 1000), ...more,
  });
  const nileOwner = person(OWNER, nile, 'owner', 0, { fullName: 'Mona Adel' });
  const rival = person(RIVAL, delta, 'owner', 0, { fullName: 'Mona Rival' });
  await db.insert(schema.users).values([
    nileOwner,
    rival,
    person('mona.k@nile.test', nile, 'member', 1),
    person('ali@nile.test', nile, 'member', 2, { fullName: 'Ali 100%', status: 'disabled' }),
    person('sara@nile.test', nile, 'admin', 3, { fullName: 'Sara' }),
    person('omar@nile.test', nile, 'read_only', 3, { fullName: 'أحمد عمر' }),
  ]);
  await db.insert(schema.users).values([
    { id: uuidv7(), email: STAFF, passwordHash, platformRole: 'owner' },
    { id: uuidv7(), email: SUPPORT, passwordHash, platformRole: 'support' },
  ]);

  const product = async (code: string, status: 'available' | 'coming_soon') => {
    const productId = uuidv7();
    const planId = uuidv7();
    const versionId = uuidv7();
    await db.insert(schema.products).values({ id: productId, code, name: code.toUpperCase(), status });
    await db.insert(schema.plans).values({ id: planId, productId, code: 'basic', currentVersionId: versionId });
    await db.insert(schema.planVersions).values({
      id: versionId, planId, version: 1, priceMinor: 100, currency: 'EGP', billingPeriod: 'monthly', trialDays: 7, limits: {}, features: {},
    });
    return { productId, planId };
  };
  const stark = await product('stark', 'available');
  const orders = await product('orders', 'available');
  await product('later', 'coming_soon');
  const soon = new Date(Date.now() + 5 * DAY_MS);
  await db.insert(schema.subscriptions).values([
    { id: uuidv7(), tenantId: nile, ...stark, status: 'active', currentPeriodEnd: soon, createdAt: new Date(T0) },
    { id: uuidv7(), tenantId: delta, ...stark, status: 'trialing', trialEndsAt: soon, currentPeriodEnd: soon, createdAt: new Date(T0 + 1000) },
    { id: uuidv7(), tenantId: nile, ...orders, status: 'canceled', currentPeriodEnd: soon, createdAt: new Date(T0 + 2000) },
  ]);

  const ticket = (tenantId: string, openedBy: string, subject: string, kind: schema.TicketKind, status: schema.TicketStatus, n: number) => ({
    id: uuidv7(), tenantId, openedBy, subject, kind, status, lastMessageAt: new Date(T0 + n * 1000), lastMessageSide: 'company' as const,
  });
  await db.insert(schema.supportTickets).values([
    ticket(nile, nileOwner.id, 'Printer is broken', 'technical', 'open', 1),
    ticket(nile, nileOwner.id, 'Renewal price', 'renewal', 'closed', 2),
    ticket(delta, rival.id, 'Printer for Nile branch', 'question', 'open', 3),
    ticket(delta, rival.id, 'Invoice', 'question', 'answered', 4),
  ]);

  const log = (tenantId: string, action: string, createdAt: string) => ({ id: uuidv7(), tenantId, action, createdAt: new Date(createdAt) });
  await db.insert(schema.auditLogs).values([
    log(nile, 'member.invited', '2026-01-09T21:59:59.999Z'), // 9 January, 23:59 in Cairo
    log(nile, 'member.disabled', '2026-01-09T22:00:00.000Z'), // 10 January, 00:00 in Cairo
    log(nile, 'member.invited', '2026-01-10T21:59:59.999Z'), // 10 January, 23:59 in Cairo
    log(delta, 'member.role_changed', '2026-01-10T12:00:00.000Z'),
  ]);
}, 60_000);

afterAll(async () => {
  await app.close();
  await auth.drain();
  await truncateDomainTables(db);
  await database.close();
});

describe('members', () => {
  it('finds by part of a name or of an email, in its own company only', async () => {
    expect(await list('/members?q=mona', OWNER, 'email')).toEqual([OWNER, 'mona.k@nile.test']);
    expect(await list('/members?q=mona', RIVAL, 'email')).toEqual([RIVAL]);
    expect(await list('/members?q=nile.test', RIVAL, 'email')).toEqual([]);
  });
  it('treats wildcards as plain text', async () => {
    expect(await list('/members?q=100%25', OWNER, 'email')).toEqual(['ali@nile.test']);
    expect(await list('/members?q=%25', OWNER, 'email')).toEqual(['ali@nile.test']);
    expect(await list('/members?q=_', OWNER, 'email')).toEqual([]);
    // As people type it: no hamza.
    expect(await list('/members?q=%D8%A7%D8%AD%D9%85%D8%AF', OWNER, 'email')).toEqual(['omar@nile.test']);
  });
  it('filters by role and status together', async () => {
    expect(await list('/members?role=member', OWNER, 'email')).toEqual(['mona.k@nile.test', 'ali@nile.test']);
    expect(await list('/members?role=member&status=disabled', OWNER, 'email')).toEqual(['ali@nile.test']);
  });
  it('pages by cursor without losing or repeating a person, also with equal dates', async () => {
    const all = await list('/members', OWNER, 'email');
    expect(all).toHaveLength(5);
    expect(await walk('/members', OWNER, 'email', 2)).toEqual(all);
    expect((await call('GET', '/members?cursor=nonsense', OWNER)).statusCode).toBe(400);
  });
});

describe('subscriptions', () => {
  it('finds by company, by system and by status', async () => {
    expect(await list('/admin/subscriptions?q=nile', STAFF, 'productCode')).toEqual(['orders', 'stark']);
    expect(await list('/admin/subscriptions?productCode=stark', STAFF, 'tenantName')).toEqual(['Delta Foods', 'Nile Pharma']);
    expect(await list('/admin/subscriptions?q=nile&productCode=stark&status=active', STAFF, 'tenantName')).toEqual(['Nile Pharma']);
    expect(await list('/admin/subscriptions?productCode=unknown', STAFF, 'tenantName')).toEqual([]);
  });
  it('keeps the filters across pages', async () => {
    expect(await walk('/admin/subscriptions?productCode=stark', STAFF, 'tenantName', 1)).toEqual(['Delta Foods', 'Nile Pharma']);
  });
  it('the renewals list and its export find by company too', async () => {
    expect(await list('/admin/renewals?within=30&q=delta', STAFF, 'tenantName')).toEqual(['Delta Foods']);
    const csv = await call('GET', '/admin/exports/renewals.csv?within=30&q=delta', STAFF);
    expect(csv.statusCode).toBe(200);
    expect(csv.body).toContain('Delta Foods');
    expect(csv.body).not.toContain('Nile Pharma');
  });
});

describe('requests', () => {
  it('a company searches its own subjects only', async () => {
    expect(await list('/company/tickets?q=print', OWNER, 'subject')).toEqual(['Printer is broken']);
    expect(await list('/company/tickets?q=print', RIVAL, 'subject')).toEqual(['Printer for Nile branch']);
    expect(await list('/company/tickets?kind=renewal', OWNER, 'subject')).toEqual(['Renewal price']);
  });
  it('staff search the subject and the company name, each request once', async () => {
    // "Printer for Nile branch" matches by subject; the two requests of Nile Pharma by company.
    expect(await list('/admin/tickets?q=nile', STAFF, 'subject')).toEqual(['Printer for Nile branch', 'Renewal price', 'Printer is broken']);
    expect(await walk('/admin/tickets?q=nile', STAFF, 'subject', 1)).toEqual(['Printer for Nile branch', 'Renewal price', 'Printer is broken']);
    expect(await walk('/admin/tickets?q=printer&status=open', STAFF, 'subject', 1)).toEqual(['Printer is broken', 'Printer for Nile branch']);
    expect(await list('/admin/tickets?kind=question&status=answered', STAFF, 'subject')).toEqual(['Invoice']);
  });
});

describe('the trails', () => {
  it('a day is a day in Cairo, first and last instant included', async () => {
    expect(await list('/admin/audit-logs?from=2026-01-10&to=2026-01-10', STAFF, 'action')).toEqual(['member.invited', 'member.role_changed', 'member.disabled']);
    expect(await list(`/admin/audit-logs?to=2026-01-10&tenantId=${nile}&action=member.invited`, STAFF, 'action')).toEqual(['member.invited', 'member.invited']);
  });
  it('a company filters its own trail only', async () => {
    expect(await list('/company/audit-logs?from=2026-01-10&to=2026-01-10', OWNER, 'action')).toEqual(['member.invited', 'member.disabled']);
    expect(await list('/company/audit-logs?action=member.invited', RIVAL, 'action')).toEqual([]);
    expect((await call('GET', '/company/audit-logs?from=2026-01-11&to=2026-01-10', OWNER)).statusCode).toBe(400);
  });
});

describe('a system given to a company by staff', () => {
  const path = (id: string) => `/admin/tenants/${id}/subscriptions`;
  const body = { productCode: 'orders', planCode: 'basic', kind: 'paid', days: 30 };

  it('starts a paid period once, and the company sees it', async () => {
    const both = await Promise.all([call('POST', path(delta), STAFF, body), call('POST', path(delta), STAFF, body)]);
    expect(both.map((res) => res.statusCode).sort()).toEqual([201, 409]);
    const created = both.find((res) => res.statusCode === 201)!.json<{ data: { status: string; entitled: boolean; currentPeriodEnd: string } }>().data;
    expect(created).toMatchObject({ status: 'active', entitled: true });
    expect(Math.round((Date.parse(created.currentPeriodEnd) - Date.now()) / DAY_MS)).toBe(30);
    expect(await list('/subscriptions', RIVAL, 'productCode')).toContain('orders');
    expect(await list('/subscriptions', OWNER, 'status')).toHaveLength(2);
    expect(await list(`/admin/audit-logs?tenantId=${delta}&action=subscription.activated`, STAFF, 'actorEmail')).toEqual([STAFF]);
  });
  it('stores the company id in one form, however the address was typed', async () => {
    const id = uuidv7();
    await db.insert(schema.tenants).values({ id, name: 'Casework' });
    expect((await call('POST', path(id.toUpperCase()), STAFF, body)).statusCode).toBe(201);
    const page = (await call('GET', '/admin/tenants?q=casework', STAFF)).json<{ data: Array<{ id: string; plans: unknown[] }> }>();
    expect(page.data.map((row) => [row.id, row.plans.length])).toEqual([[id, 1]]);
  });
  it.each([
    ['a company that has the system already', nile, body, 409],
    ['a closed company', closedCompany, body, 409],
    ['an unknown company', uuidv7(), body, 404],
    ['a system that is not available yet', nile, { ...body, productCode: 'later' }, 404],
    ['an unknown plan', nile, { ...body, planCode: 'gold' }, 404],
    ['zero days', nile, { ...body, days: 0 }, 400],
    ['a company id in the body', nile, { ...body, tenantId: delta }, 400],
  ])('refuses %s', async (_name, id, payload, status) => {
    expect((await call('POST', path(id), STAFF, payload)).statusCode).toBe(status);
  });
  it('is closed to support staff and to companies', async () => {
    expect((await call('POST', path(nile), SUPPORT, body)).statusCode).toBe(403);
    expect((await call('POST', path(nile), OWNER, body)).statusCode).toBe(403);
  });
});

describe('editing and deleting a notice', () => {
  const publish = async (title: string) => {
    const res = await call('POST', '/admin/announcements', STAFF, { level: 'info', title, body: 'Text of it', days: 7 });
    expect(res.statusCode, res.body).toBe(201);
    return res.json<{ data: { id: string } }>().data.id;
  };

  it('edits only what was sent, and companies read the new text', async () => {
    const id = await publish('Frist title');
    const res = await call('PATCH', `/admin/announcements/${id}`, STAFF, { title: 'First title', days: null });
    expect(res.json<{ data: object }>().data).toMatchObject({ title: 'First title', body: 'Text of it', endsAt: null });
    expect(await list('/company/notifications', OWNER, 'title')).toContain('First title');
    expect((await call('PATCH', `/admin/announcements/${id}`, STAFF, {})).statusCode).toBe(400);
    expect((await call('PATCH', `/admin/announcements/${id}`, STAFF, { tenantId: nile })).statusCode).toBe(400);
  });
  it('does not bring back one that ended, and lists live and ended apart', async () => {
    const id = await publish('Ended one');
    await call('POST', `/admin/announcements/${id}/end`, STAFF);
    expect((await call('PATCH', `/admin/announcements/${id}`, STAFF, { days: 7 })).statusCode).toBe(409);
    expect(await list('/admin/announcements?state=ended', STAFF, 'title')).toEqual(['Ended one']);
    expect(await list('/admin/announcements?state=live', STAFF, 'title')).not.toContain('Ended one');
  });
  it('deletes for everyone and keeps the title in the trail', async () => {
    const id = await publish('By mistake');
    expect((await call('DELETE', `/admin/announcements/${id}`, SUPPORT)).statusCode).toBe(403);
    expect((await call('DELETE', `/admin/announcements/${id}`, OWNER)).statusCode).toBe(403);
    expect((await call('DELETE', `/admin/announcements/${id}`, STAFF)).statusCode).toBe(204);
    expect((await call('DELETE', `/admin/announcements/${id}`, STAFF)).statusCode).toBe(404);
    expect(await list('/company/notifications', OWNER, 'title')).not.toContain('By mistake');
    expect(await list('/admin/audit-logs?action=announcement.deleted', STAFF, 'metadata')).toEqual([{ title: 'By mistake', everyone: true }]);
  });
});
