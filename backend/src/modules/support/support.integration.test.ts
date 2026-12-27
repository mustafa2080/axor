import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { uuidv7 } from '../../common/id.js';
import { loadEnv } from '../../config/env.js';
import { createDatabase } from '../../database/client.js';
import { runMigrations } from '../../database/migrate.js';
import { createIdempotencyKeysRepository } from '../../database/repositories/idempotency-keys.repository.js';
import { MAX_PENDING_INVITATIONS, createMembersRepository } from '../../database/repositories/members.repository.js';
import { createSupportAdminRepository } from '../../database/repositories/support-admin.repository.js';
import { createSupportRepository } from '../../database/repositories/support.repository.js';
import { createTenantsAdminRepository } from '../../database/repositories/tenants-admin.repository.js';
import * as schema from '../../database/schema/index.js';
import { MAX_OPEN_TICKETS, MAX_TICKET_MESSAGES } from '../../domain/ticket-policy.js';
import { truncateDomainTables } from '../../test/db-helpers.js';
import { createAccessTokenService } from '../auth/access-token.js';
import { createAuthService } from '../auth/auth.service.js';
import { hashPassword } from '../auth/password.js';
import { createIdempotency } from '../idempotency/idempotency.js';

// ADR-0066 end to end: invitations, a customer company made by staff, requests, notices and
// notifications. Every company route is also tried by another company, which must learn nothing.
const env = loadEnv(process.env);
const database = createDatabase(env.DATABASE_URL);
const { db } = database;
const ORIGIN = new URL(env.WEB_ORIGIN).origin;
const PASSWORD = 'correct horse battery staple 42';
const NEW_PASSWORD = 'another long passphrase for tests 77';
const DAY_MS = 86_400_000;

const OWNER = 'owner@alpha.test';
const ADMIN = 'admin@alpha.test';
const MEMBER = 'member@alpha.test';
const READER = 'reader@alpha.test';
const RIVAL = 'owner@beta.test';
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
let passwordHash = '';
let alpha = '';
let beta = '';
let address = 0;
const tokens = new Map<string, string>();

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';
async function call(method: Method, path: string, as: string | null, payload?: object, headers: Record<string, string> = {}) {
  address += 1;
  if (as !== null && !tokens.has(as)) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: ORIGIN },
      remoteAddress: `10.41.${address >> 8}.${address & 255}`,
      payload: { email: as, password: PASSWORD },
    });
    expect(res.statusCode, `login ${as}`).toBe(200);
    tokens.set(as, res.json<{ data: { accessToken: string } }>().data.accessToken);
  }
  return app.inject({
    method,
    url: `/api/v1${path}`,
    remoteAddress: `10.40.${address >> 8}.${address & 255}`,
    headers: { origin: ORIGIN, ...(as !== null && { authorization: `Bearer ${tokens.get(as)}` }), ...headers },
    ...(payload !== undefined && { payload }),
  });
}
type Res = Awaited<ReturnType<typeof call>>;
const data = <T>(res: Res): T => res.json<{ data: T }>().data;
const code = (res: Res): string => res.json<{ error: { code: string } }>().error.code;
const tokenIn = (link: string): string => new URL(link.replace('#/', '/')).searchParams.get('token') ?? '';
const userByEmail = async (email: string) => (await db.select().from(schema.users).where(eq(schema.users.email, email)))[0];
const actions = async (action: string) => db.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, action));

async function invite(email: string, role = 'member', as = OWNER) {
  const res = await call('POST', '/members/invitations', as, { email, role });
  expect(res.statusCode, res.body).toBe(201);
  const answer = data<{ member: { id: string }; link: string; expiresAt: string }>(res);
  return { id: answer.member.id, token: tokenIn(answer.link), ...answer };
}
const accept = (token: string, extra: object = {}) =>
  call('POST', '/auth/invitation/accept', null, { token, password: NEW_PASSWORD, ...extra });

async function openTicket(as = OWNER, subject = 'Printer') {
  const res = await call('POST', '/company/tickets', as, { kind: 'technical', subject, message: 'It does not print.\nSince Sunday.' });
  expect(res.statusCode, res.body).toBe(201);
  return data<{ id: string; status: string; messages: unknown[] }>(res);
}

/** A plan that allows `users` people, active for alpha until `endsAt`. */
async function planWithSeats(users: number, endsAt = new Date(Date.now() + 30 * DAY_MS), createdAt = new Date(Date.now() - 60 * DAY_MS)) {
  const productId = uuidv7();
  const planId = uuidv7();
  const versionId = uuidv7();
  await db.insert(schema.products).values({ id: productId, code: 'stark', name: 'STARK', status: 'available' });
  await db.insert(schema.plans).values({ id: planId, productId, code: 'basic', currentVersionId: versionId });
  await db.insert(schema.planVersions).values({
    id: versionId, planId, version: 1, priceMinor: 100, currency: 'EGP', billingPeriod: 'monthly', trialDays: 7, limits: { users }, features: {},
  });
  await db.insert(schema.subscriptions).values({
    id: uuidv7(), tenantId: alpha, productId, planId, status: 'active', currentPeriodEnd: endsAt, createdAt,
  });
}

beforeAll(async () => {
  expect(new URL(env.DATABASE_URL).pathname).toBe('/axor_test');
  await runMigrations(env.DATABASE_URL);
  passwordHash = await hashPassword(PASSWORD);
  auth = createAuthService({ db, accessTokens, refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS });
  app = buildApp(env, {
    checkDatabase: () => database.ping(),
    auth,
    members: createMembersRepository(db),
    support: createSupportRepository(db),
    supportAdmin: createSupportAdminRepository(db),
    tenantsAdmin: createTenantsAdminRepository(db),
    idempotency: createIdempotency(createIdempotencyKeysRepository(db)),
  });
  await app.ready();
});

beforeEach(async () => {
  await auth.drain();
  await truncateDomainTables(db);
  tokens.clear();
  alpha = uuidv7();
  beta = uuidv7();
  await db.insert(schema.tenants).values([{ id: alpha, name: 'Alpha' }, { id: beta, name: 'Beta' }]);
  const person = (email: string, tenantId: string, tenantRole: schema.TenantRole) => ({ id: uuidv7(), email, passwordHash, tenantId, tenantRole });
  await db.insert(schema.users).values([
    person(OWNER, alpha, 'owner'),
    person(ADMIN, alpha, 'admin'),
    person(MEMBER, alpha, 'member'),
    person(READER, alpha, 'read_only'),
    person(RIVAL, beta, 'owner'),
  ]);
  await db.insert(schema.users).values([
    { id: uuidv7(), email: STAFF, passwordHash, platformRole: 'owner' },
    { id: uuidv7(), email: SUPPORT, passwordHash, platformRole: 'support' },
  ]);
});

afterAll(async () => {
  await app.close();
  await auth.drain();
  await database.close();
});

describe('invitations', () => {
  it('invites, previews, joins and signs in, in the inviting company with the invited role', async () => {
    const { token, id, link, expiresAt } = await invite(' New@Alpha.test ', 'admin');
    expect(link.startsWith(`${ORIGIN}/app#/invitation?token=`)).toBe(true);
    expect(Date.parse(expiresAt) - Date.now()).toBeGreaterThan(6.9 * DAY_MS);
    const preview = await call('POST', '/auth/invitation/preview', null, { token });
    expect(data(preview)).toEqual({ companyName: 'Alpha', email: 'new@alpha.test', role: 'admin' });

    const joined = await accept(token, { fullName: 'New Person' });
    expect(joined.statusCode, joined.body).toBe(201);
    expect(String(joined.headers['set-cookie'])).toMatch(/HttpOnly/i);
    const user = await userByEmail('new@alpha.test');
    expect(user).toMatchObject({ id, status: 'active', tenantId: alpha, tenantRole: 'admin', fullName: 'New Person' });
    // The link was handed over by the inviter: it proves nothing about the mailbox.
    expect(user?.emailVerifiedAt).toBeNull();
    const login = await call('POST', '/auth/login', null, { email: 'new@alpha.test', password: NEW_PASSWORD });
    expect(login.statusCode).toBe(200);
    expect((await actions('member.invited'))[0]).toMatchObject({ tenantId: alpha, targetId: id });
    expect(await actions('member.joined')).toHaveLength(1);
  });

  it('stores only a digest of the link', async () => {
    const { token } = await invite('x@alpha.test');
    const [row] = await db.select().from(schema.authTokens);
    expect(JSON.stringify(row)).not.toContain(token);
    expect(JSON.stringify(await db.select().from(schema.auditLogs))).not.toContain(token);
  });

  it('a link works once, and of two uses at the same time exactly one wins', async () => {
    const { token } = await invite('once@alpha.test');
    const both = await Promise.all([accept(token), accept(token)]);
    expect(both.map((res) => res.statusCode).sort()).toEqual([201, 400]);
    expect((await accept(token)).statusCode).toBe(400);
    expect((await call('POST', '/auth/invitation/preview', null, { token })).statusCode).toBe(400);
  });

  it('a renewed link replaces the old one; a canceled one frees the address', async () => {
    const { token, id } = await invite('renew@alpha.test');
    const renewed = await call('POST', `/members/${id}/invitation`, OWNER, {});
    expect(renewed.statusCode).toBe(200);
    expect((await accept(token)).statusCode).toBe(400);
    const fresh = tokenIn(data<{ link: string }>(renewed).link);
    expect((await call('DELETE', `/members/${id}/invitation`, OWNER)).statusCode).toBe(204);
    expect((await accept(fresh)).statusCode).toBe(400);
    expect(await userByEmail('renew@alpha.test')).toBeUndefined();
    await invite('renew@alpha.test');
  });

  it('an expired link and a weak password are refused, and the weak password does not use the link up', async () => {
    const { token } = await invite('late@alpha.test');
    const weak = await accept(token, { password: 'short' });
    expect(weak.statusCode).toBe(400);
    expect(code(weak)).toBe('VALIDATION_ERROR');
    await db.update(schema.authTokens).set({ expiresAt: new Date(Date.now() - 1000) });
    expect((await accept(token)).statusCode).toBe(400);
    expect((await userByEmail('late@alpha.test'))?.status).toBe('invited');
  });

  it('a company and a role sent with the acceptance are rejected, not obeyed', async () => {
    const { token } = await invite('sneaky@alpha.test', 'read_only');
    expect((await accept(token, { role: 'owner' })).statusCode).toBe(400);
    expect((await accept(token, { tenantId: beta })).statusCode).toBe(400);
  });

  it('an invited person cannot sign in before joining', async () => {
    await invite('waiting@alpha.test');
    expect((await call('POST', '/auth/login', null, { email: 'waiting@alpha.test', password: NEW_PASSWORD })).statusCode).toBe(401);
  });

  it('a role cannot be raised under a link that is already out', async () => {
    const { id, token } = await invite('climber@alpha.test', 'member');
    expect((await call('PATCH', `/members/${id}/role`, OWNER, { role: 'owner' })).statusCode).toBe(409);
    expect((await accept(token)).statusCode).toBe(201);
    expect(await userByEmail('climber@alpha.test')).toMatchObject({ status: 'active', tenantRole: 'member' });
  });

  it('a list of addresses cannot be checked through invitations: refused ones count against the hour', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 31; i += 1) {
      codes.push((await call('POST', '/members/invitations', OWNER, { email: STAFF, role: 'member' })).statusCode);
    }
    expect(codes[0]).toBe(409);
    expect(codes.at(-1)).toBe(429);
  });

  it('nobody can join a suspended company', async () => {
    const { token } = await invite('stop@alpha.test');
    await db.update(schema.tenants).set({ status: 'suspended' }).where(eq(schema.tenants.id, alpha));
    expect((await accept(token)).statusCode).toBe(400);
  });

  it('members and readers cannot invite, and an admin cannot make an owner', async () => {
    for (const as of [MEMBER, READER, STAFF]) {
      expect((await call('POST', '/members/invitations', as, { email: 'no@alpha.test', role: 'member' })).statusCode, as).toBe(403);
    }
    expect((await call('POST', '/members/invitations', ADMIN, { email: 'no@alpha.test', role: 'owner' })).statusCode).toBe(403);
    expect(await userByEmail('no@alpha.test')).toBeUndefined();
  });

  it('says the same about an address taken here, in another company or by staff', async () => {
    const answers = [];
    for (const email of [MEMBER, RIVAL, STAFF]) {
      const res = await call('POST', '/members/invitations', OWNER, { email, role: 'member' });
      expect(res.statusCode).toBe(409);
      answers.push(res.json<{ error: unknown }>().error);
    }
    expect(new Set(answers.map((answer) => JSON.stringify(answer))).size).toBe(1);
  });

  it('another company can neither renew nor cancel an invitation, nor see that it exists', async () => {
    const { id, token } = await invite('mine@alpha.test');
    expect((await call('POST', `/members/${id}/invitation`, RIVAL, {})).statusCode).toBe(404);
    expect((await call('DELETE', `/members/${id}/invitation`, RIVAL)).statusCode).toBe(404);
    expect((await accept(token)).statusCode).toBe(201);
  });

  it('a person who joined cannot be renewed or removed through the invitation routes', async () => {
    const member = await userByEmail(MEMBER);
    expect((await call('POST', `/members/${member?.id}/invitation`, OWNER, {})).statusCode).toBe(409);
    expect((await call('DELETE', `/members/${member?.id}/invitation`, OWNER)).statusCode).toBe(409);
    expect((await userByEmail(MEMBER))?.status).toBe('active');
  });

  it('holds a seat, and two invitations at once cannot both take the last one', async () => {
    await planWithSeats(5); // alpha has four people
    const results = await Promise.all(
      ['a@alpha.test', 'b@alpha.test'].map((email) => call('POST', '/members/invitations', OWNER, { email, role: 'member' })),
    );
    expect(results.map((res) => res.statusCode).sort()).toEqual([201, 409]);
    expect(code(results.find((res) => res.statusCode === 409)!)).toBe('PLAN_LIMIT_REACHED');
  });

  it('a company cannot hold any number of unanswered invitations', async () => {
    await db.insert(schema.users).values(
      Array.from({ length: MAX_PENDING_INVITATIONS }, (_, index) => ({
        id: uuidv7(), email: `held${index}@x.test`, status: 'invited' as const, tenantId: alpha, tenantRole: 'member' as const,
      })),
    );
    expect((await call('POST', '/members/invitations', OWNER, { email: 'more@x.test', role: 'member' })).statusCode).toBe(409);
  });

  it('guessing links from one address is throttled', async () => {
    const guess = () =>
      app.inject({
        method: 'POST',
        url: '/api/v1/auth/invitation/preview',
        remoteAddress: '10.99.0.1',
        headers: { origin: ORIGIN },
        payload: { token: 'A'.repeat(43) },
      });
    const statuses: number[] = [];
    for (let i = 0; i < 12; i += 1) statuses.push((await guess()).statusCode);
    expect(statuses[0]).toBe(400);
    expect(statuses.at(-1)).toBe(429);
  });
});

describe('a customer company set up by staff', () => {
  it('makes the company and an owner who joins with the link', async () => {
    const res = await call('POST', '/admin/tenants', STAFF, { companyName: 'Gamma', ownerEmail: 'boss@gamma.test' });
    expect(res.statusCode, res.body).toBe(201);
    const { tenant, link } = data<{ tenant: { id: string; userCount: number }; link: string }>(res);
    expect(tenant).toMatchObject({ name: 'Gamma', status: 'active', userCount: 1 });
    const renewed = await call('POST', `/admin/tenants/${tenant.id}/owner-invitation`, STAFF, {});
    expect((await accept(tokenIn(link))).statusCode).toBe(400);
    expect((await accept(tokenIn(data<{ link: string }>(renewed).link))).statusCode).toBe(201);
    expect(await userByEmail('boss@gamma.test')).toMatchObject({ status: 'active', tenantRole: 'owner', tenantId: tenant.id });
    // Once the owner joined, staff can no longer make a link into the account.
    expect((await call('POST', `/admin/tenants/${tenant.id}/owner-invitation`, STAFF, {})).statusCode).toBe(409);
    // Nor into a second owner's: that link belongs to the owner who sent it.
    const partner = await invite('partner@alpha.test', 'owner');
    expect((await call('POST', `/admin/tenants/${alpha}/owner-invitation`, STAFF, {})).statusCode).toBe(409);
    expect((await accept(partner.token)).statusCode).toBe(201);
  });

  it('is all or nothing: a taken address leaves no company behind', async () => {
    expect((await call('POST', '/admin/tenants', STAFF, { companyName: 'Ghost', ownerEmail: OWNER })).statusCode).toBe(409);
    expect(await db.select().from(schema.tenants).where(eq(schema.tenants.name, 'Ghost'))).toHaveLength(0);
  });

  it('is closed to support staff and to companies', async () => {
    for (const as of [SUPPORT, OWNER]) {
      expect((await call('POST', '/admin/tenants', as, { companyName: 'No', ownerEmail: 'n@n.test' })).statusCode).toBe(403);
    }
  });
});

describe('requests', () => {
  it('goes from the company to staff and back, with the status saying who waits', async () => {
    const ticket = await openTicket();
    expect(ticket).toMatchObject({ status: 'open' });
    expect(data(await call('GET', '/admin/tickets/waiting', SUPPORT))).toEqual({ waiting: 1 });

    const answered = await call('POST', `/admin/tickets/${ticket.id}/messages`, SUPPORT, { message: 'Try again now.' });
    expect(answered.statusCode, answered.body).toBe(201);
    expect(data(answered)).toMatchObject({ status: 'answered', tenantName: 'Alpha', messageCount: 2 });

    const seen = data<{ messages: Array<{ side: string; authorName: string | null }> }>(await call('GET', `/company/tickets/${ticket.id}`, MEMBER));
    expect(seen.messages.map((message) => message.side)).toEqual(['company', 'platform']);
    // Staff are not named to companies.
    expect(seen.messages[1]?.authorName).toBeNull();
    expect(JSON.stringify(seen)).not.toContain('axor.test');

    expect(data(await call('POST', `/company/tickets/${ticket.id}/close`, OWNER, {}))).toMatchObject({ status: 'closed' });
    expect((await call('POST', `/admin/tickets/${ticket.id}/messages`, STAFF, { message: 'Late' })).statusCode).toBe(409);
    expect(data(await call('POST', `/company/tickets/${ticket.id}/messages`, OWNER, { message: 'Again' }))).toMatchObject({ status: 'open', messageCount: 3 });
  });

  it('another company cannot list, read, answer or close it', async () => {
    const ticket = await openTicket();
    expect(data<unknown[]>(await call('GET', '/company/tickets', RIVAL))).toEqual([]);
    expect((await call('GET', `/company/tickets/${ticket.id}`, RIVAL)).statusCode).toBe(404);
    expect((await call('POST', `/company/tickets/${ticket.id}/messages`, RIVAL, { message: 'Hi' })).statusCode).toBe(404);
    expect((await call('POST', `/company/tickets/${ticket.id}/close`, RIVAL, {})).statusCode).toBe(404);
    expect(data(await call('GET', `/company/tickets/${ticket.id}`, OWNER))).toMatchObject({ status: 'open', messageCount: 1 });
  });

  it('a read-only member reads but does not write', async () => {
    const ticket = await openTicket();
    expect((await call('GET', `/company/tickets/${ticket.id}`, READER)).statusCode).toBe(200);
    expect((await call('POST', '/company/tickets', READER, { kind: 'question', subject: 'Hello', message: 'x' })).statusCode).toBe(403);
    expect((await call('POST', `/company/tickets/${ticket.id}/messages`, READER, { message: 'x' })).statusCode).toBe(403);
  });

  it('a repeated send with the same key opens one request', async () => {
    const key = uuidv7();
    const send = () =>
      call('POST', '/company/tickets', OWNER, { kind: 'renewal', subject: 'Renew', message: 'Please' }, { 'idempotency-key': key });
    const first = await send();
    const second = await send();
    expect(second.statusCode).toBe(201);
    expect(second.json()).toEqual(first.json());
    expect(data<unknown[]>(await call('GET', '/company/tickets', OWNER))).toHaveLength(1);
  });

  it('pages by keyset without losing or repeating a row, for the company and for staff', async () => {
    const at = new Date('2026-12-01T10:00:00Z');
    const owner = await userByEmail(OWNER);
    await db.insert(schema.supportTickets).values(
      Array.from({ length: 7 }, (_, index) => ({
        id: uuidv7(), tenantId: alpha, openedBy: owner!.id, kind: 'question' as const, subject: `T${index}`, lastMessageAt: at, lastMessageSide: 'company' as const,
      })),
    );
    for (const [path, as] of [['/company/tickets?limit=3', OWNER], ['/admin/tickets?limit=3', STAFF], ['/admin/tickets?limit=3&status=open', STAFF]] as const) {
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const res: Res = await call('GET', cursor === null ? path : `${path}&cursor=${encodeURIComponent(cursor)}`, as);
        const body = res.json<{ data: Array<{ id: string }>; meta: { nextCursor: string | null } }>();
        seen.push(...body.data.map((row) => row.id));
        cursor = body.meta.nextCursor;
      } while (cursor !== null);
      expect(new Set(seen).size, path).toBe(7);
      expect(seen, path).toHaveLength(7);
    }
  });

  it('bounds how many wait and how long one gets', async () => {
    const owner = await userByEmail(OWNER);
    const base = { tenantId: alpha, openedBy: owner!.id, kind: 'question' as const, subject: 'S', lastMessageAt: new Date(), lastMessageSide: 'company' as const };
    const full = uuidv7();
    await db.insert(schema.supportTickets).values([
      { ...base, id: full, messageCount: MAX_TICKET_MESSAGES },
      ...Array.from({ length: MAX_OPEN_TICKETS - 1 }, () => ({ ...base, id: uuidv7() })),
    ]);
    expect((await call('POST', '/company/tickets', OWNER, { kind: 'question', subject: 'One more', message: 'x' })).statusCode).toBe(409);
    expect((await call('POST', `/company/tickets/${full}/messages`, OWNER, { message: 'x' })).statusCode).toBe(409);
    expect((await call('POST', `/admin/tickets/${full}/messages`, STAFF, { message: 'x' })).statusCode).toBe(409);
    // Writing to a closed request opens it, so it needs a free place too.
    const done = uuidv7();
    await db.insert(schema.supportTickets).values({ ...base, id: done, status: 'closed' });
    expect((await call('POST', `/company/tickets/${done}/messages`, OWNER, { message: 'x' })).statusCode).toBe(409);
  });

  it('two requests at once cannot both take the last place', async () => {
    const owner = await userByEmail(OWNER);
    await db.insert(schema.supportTickets).values(
      Array.from({ length: MAX_OPEN_TICKETS - 1 }, () => ({ id: uuidv7(), tenantId: alpha, openedBy: owner!.id, kind: 'question' as const, subject: 'S', lastMessageAt: new Date(), lastMessageSide: 'company' as const })),
    );
    await call('GET', '/company/tickets', OWNER);
    const results = await Promise.all(['a', 'b', 'c'].map((subject) => call('POST', '/company/tickets', OWNER, { kind: 'question', subject: `Last ${subject}`, message: 'x' })));
    expect(results.map((res) => res.statusCode).sort()).toEqual([201, 409, 409]);
  });

  it('records a company reply without its text', async () => {
    const ticket = await openTicket();
    await call('POST', `/company/tickets/${ticket.id}/messages`, OWNER, { message: 'secret words' });
    const [row] = await actions('support.ticket_replied');
    expect(row).toMatchObject({ tenantId: alpha, targetId: ticket.id });
    expect(JSON.stringify(row)).not.toContain('secret words');
  });

  it('refuses text that shows nothing, and keeps markup as plain text', async () => {
    for (const message of ['   ', '\u200b\u200b', 'a\u0000b']) {
      expect((await call('POST', '/company/tickets', OWNER, { kind: 'question', subject: 'Hello', message })).statusCode).toBe(400);
    }
    const html = '<img src=x onerror=alert(1)>';
    const res = await call('POST', '/company/tickets', OWNER, { kind: 'question', subject: html, message: html });
    expect(data<{ subject: string }>(res).subject).toBe(html);
  });
});

describe('notices and notifications', () => {
  const publish = (body: object, as = STAFF) =>
    call('POST', '/admin/announcements', as, { level: 'info', title: 'Notice', body: 'Text here', ...body });
  type Feed = { data: Array<{ kind: string; title: string; at: string; unread: boolean }>; meta: { unread: number } };
  const feed = async (as: string) => (await call('GET', '/company/notifications', as)).json<Feed>();
  const staffFeed = async (as: string) => (await call('GET', '/admin/notifications', as)).json<Feed>();

  it('a notice for one company never reaches another; one for all reaches both', async () => {
    expect((await publish({ tenantId: alpha, title: 'Only alpha' })).statusCode).toBe(201);
    expect((await publish({ title: 'Everyone' })).statusCode).toBe(201);
    expect((await feed(OWNER)).data.map((item) => item.title).sort()).toEqual(['Everyone', 'Only alpha']);
    expect((await feed(RIVAL)).data.map((item) => item.title)).toEqual(['Everyone']);
  });

  it('an ended or expired notice disappears', async () => {
    const { id } = data<{ id: string }>(await publish({ title: 'Short' }));
    expect((await call('POST', `/admin/announcements/${id}/end`, STAFF, {})).statusCode).toBe(200);
    expect((await feed(OWNER)).data).toEqual([]);
    expect(await actions('announcement.ended')).toHaveLength(1);
  });

  it('counts what is new for this person only, until they open the list', async () => {
    await db.update(schema.users).set({ createdAt: new Date(Date.now() - DAY_MS) });
    await publish({ title: 'Fresh' });
    const ticket = await openTicket();
    await call('POST', `/admin/tickets/${ticket.id}/messages`, SUPPORT, { message: 'Done' });
    expect((await feed(OWNER)).meta.unread).toBe(2);
    expect((await feed(OWNER)).data.map((item) => item.kind).sort()).toEqual(['announcement', 'ticket_reply']);
    expect((await feed(RIVAL)).data.map((item) => item.kind)).toEqual(['announcement']);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const until = (await feed(READER)).data[0]!.at;
    expect((await call('POST', '/company/notifications/seen', READER, { until })).statusCode).toBe(204);
    expect((await feed(READER)).meta.unread).toBe(0);
    expect((await feed(OWNER)).meta.unread).toBe(2);
    // Published after the list was on the screen: opening that list did not read it.
    await new Promise((resolve) => setTimeout(resolve, 20));
    await publish({ title: 'Later' });
    await call('POST', '/company/notifications/seen', READER, { until });
    expect((await feed(READER)).data.filter((item) => item.unread).map((item) => item.title)).toEqual(['Later']);
    // An older screen never takes the time back, and a time ahead of the clock counts as now.
    await call('POST', '/company/notifications/seen', READER, { until: '2199-01-01T00:00:00.000Z' });
    await call('POST', '/company/notifications/seen', READER, { until });
    expect((await feed(READER)).meta.unread).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 20));
    await publish({ title: 'Last' });
    expect((await feed(READER)).meta.unread).toBe(1);
    expect((await call('POST', '/company/notifications/seen', READER, {})).statusCode).toBe(400);
  });

  it('an answer stays in the list after staff close the request, until the company writes again', async () => {
    const ticket = await openTicket();
    await call('POST', `/admin/tickets/${ticket.id}/messages`, SUPPORT, { message: 'Done' });
    expect((await call('POST', `/admin/tickets/${ticket.id}/close`, SUPPORT, {})).statusCode).toBe(200);
    expect((await feed(OWNER)).data.map((item) => item.kind)).toEqual(['ticket_reply']);
    await call('POST', `/company/tickets/${ticket.id}/messages`, OWNER, { message: 'Not yet' });
    expect((await feed(OWNER)).data).toEqual([]);
  });

  it('a subscription near its end is in the bell of its own company and of staff, and of nobody else', async () => {
    await db.update(schema.users).set({ createdAt: new Date(Date.now() - 60 * DAY_MS) });
    await planWithSeats(5, new Date(Date.now() + 2 * DAY_MS));
    const own = await feed(READER);
    expect(own.data).toMatchObject([{ kind: 'renewal', title: 'STARK', body: null, daysRemaining: 2, unread: true }]);
    expect((await feed(RIVAL)).data).toEqual([]);
    expect((await staffFeed(SUPPORT)).data).toMatchObject([{ kind: 'renewal', title: 'STARK', tenantId: alpha, daysRemaining: 2, unread: true }]);
    await call('POST', '/company/notifications/seen', READER, { until: own.data[0]!.at });
    expect((await feed(READER)).meta.unread).toBe(0);
    // Renewed: nobody has anything to do any more.
    await db.update(schema.subscriptions).set({ currentPeriodEnd: new Date(Date.now() + 40 * DAY_MS) });
    expect((await feed(OWNER)).data).toEqual([]);
    expect((await staffFeed(SUPPORT)).data).toEqual([]);
  });

  it('a trial that starts inside a lead is not announced as ending on its first day', async () => {
    await planWithSeats(5, new Date(Date.now() + 14 * DAY_MS), new Date());
    expect((await feed(OWNER)).data).toEqual([]);
  });

  it('staff hear of a waiting request until it is answered, each on their own', async () => {
    await db.update(schema.users).set({ createdAt: new Date(Date.now() - DAY_MS) });
    const ticket = await openTicket(OWNER, 'Cannot sign in');
    const seen = await staffFeed(STAFF);
    expect(seen.data).toMatchObject([{ kind: 'ticket', id: ticket.id, title: 'Cannot sign in', tenantId: alpha, daysRemaining: null, unread: true }]);
    expect((await call('POST', '/admin/notifications/seen', STAFF, { until: seen.data[0]!.at })).statusCode).toBe(204);
    expect((await staffFeed(STAFF)).meta.unread).toBe(0);
    expect((await staffFeed(SUPPORT)).meta.unread).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    await call('POST', `/company/tickets/${ticket.id}/messages`, OWNER, { message: 'Still waiting' });
    expect((await staffFeed(STAFF)).meta.unread).toBe(1);
    await call('POST', `/admin/tickets/${ticket.id}/messages`, SUPPORT, { message: 'Try now' });
    expect((await staffFeed(STAFF)).data).toEqual([]);
  });

  it('the staff bell is closed to companies, and theirs to staff', async () => {
    expect((await call('GET', '/admin/notifications', OWNER)).statusCode).toBe(403);
    expect((await call('POST', '/admin/notifications/seen', OWNER, { until: new Date().toISOString() })).statusCode).toBe(403);
    expect((await call('GET', '/company/notifications', STAFF)).statusCode).toBe(403);
    expect((await call('POST', '/admin/notifications/seen', STAFF, { until: 'now' })).statusCode).toBe(400);
  });

  it('only owner and admin staff publish; an unknown company is refused', async () => {
    expect((await publish({}, SUPPORT)).statusCode).toBe(403);
    expect((await publish({}, OWNER)).statusCode).toBe(403);
    expect((await publish({ tenantId: uuidv7() })).statusCode).toBe(404);
  });
});
