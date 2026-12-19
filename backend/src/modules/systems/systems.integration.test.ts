import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { uuidv7 } from '../../common/id.js';
import { type Env, type LinkedSystem, loadEnv } from '../../config/env.js';
import { createDatabase } from '../../database/client.js';
import { runMigrations } from '../../database/migrate.js';
import { createSystemLinksRepository } from '../../database/repositories/system-links.repository.js';
import * as schema from '../../database/schema/index.js';
import { truncateDomainTables } from '../../test/db-helpers.js';
import { createAccessTokenService } from '../auth/access-token.js';
import { createAuthService } from '../auth/auth.service.js';
import { hashPassword } from '../auth/password.js';
import { signRequest } from './request-signature.js';

// Linked systems on a real MariaDB (axor_test), ADR-0063: the company panel's systems list and
// one-time sign-in codes, and the signed system-to-AXOR exchange. Secrets here are test values.
const baseEnv = loadEnv(process.env);
const database = createDatabase(baseEnv.DATABASE_URL);
const { db } = database;

const PASSWORD = 'correct horse battery staple 42';
const ORIGIN = new URL(baseEnv.WEB_ORIGIN).origin;
const caprina: LinkedSystem = {
  code: 'caprina',
  origin: 'http://localhost:8000',
  secret: 'caprina-test-secret-0123456789abcdefgh',
  previousSecret: undefined,
};
const env: Env = { ...baseEnv, linkedSystems: new Map([[caprina.code, caprina]]) };

let app: ReturnType<typeof buildApp>;
let authService: ReturnType<typeof createAuthService> | undefined;
let passwordHash: string;
const tokens = new Map<string, string>();
const ids = { tenant: '', tenantB: '', owner: '', admin: '', member: '', readOnly: '', ownerB: '', caprina: '', stark: '', plan: '', planStark: '', planB: '' };

function newApp(withEnv: Env = env) {
  const accessTokens = createAccessTokenService({
    secret: withEnv.JWT_ACCESS_SECRET,
    ttlSeconds: withEnv.ACCESS_TOKEN_TTL_SECONDS,
    issuer: 'axor-api',
    audience: 'axor-web',
  });
  const auth = createAuthService({ db, accessTokens, refreshTtlDays: withEnv.REFRESH_TOKEN_TTL_DAYS });
  authService = auth;
  return buildApp(withEnv, {
    checkDatabase: () => database.ping(),
    auth,
    systemLinks: createSystemLinksRepository(db),
  });
}

async function login(email: string): Promise<string> {
  const cached = tokens.get(email);
  if (cached !== undefined) return cached;
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { origin: ORIGIN },
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  const token = res.json<{ data: { accessToken: string } }>().data.accessToken;
  tokens.set(email, token);
  return token;
}

async function asUser(method: 'GET' | 'POST', path: string, email: string | null) {
  const token = email === null ? null : await login(email);
  return app.inject({
    method,
    url: `/api/v1${path}`,
    headers: token === null ? {} : { authorization: `Bearer ${token}` },
  });
}

/** A request signed the way a linked system signs it. `overrides` breaks one part on purpose. */
async function asSystem(
  method: 'GET' | 'POST',
  path: string,
  payload?: unknown,
  overrides: { secret?: string; system?: string; timestamp?: string } = {},
) {
  const url = `/api/v1${path}`;
  const body = payload === undefined ? '' : JSON.stringify(payload);
  const timestamp = overrides.timestamp ?? String(Math.floor(Date.now() / 1000));
  return app.inject({
    method,
    url,
    headers: {
      'x-axor-system': overrides.system ?? caprina.code,
      'x-axor-timestamp': timestamp,
      'x-axor-signature': signRequest(overrides.secret ?? caprina.secret, timestamp, method, url, body),
      ...(body !== '' && { 'content-type': 'application/json' }),
    },
    ...(body !== '' && { payload: body }),
  });
}

async function issueCode(email = 'owner@alpha.test'): Promise<string> {
  const res = await asUser('POST', '/company/systems/caprina/sign-in', email);
  expect(res.statusCode).toBe(200);
  return res.json<{ data: { code: string } }>().data.code;
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const DAY = 86_400_000;

beforeAll(async () => {
  expect(new URL(env.DATABASE_URL).pathname).toBe('/axor_test');
  await runMigrations(env.DATABASE_URL);
  passwordHash = await hashPassword(PASSWORD);
});

beforeEach(async () => {
  await authService?.drain();
  await truncateDomainTables(db);
  tokens.clear();
  for (const key of Object.keys(ids) as Array<keyof typeof ids>) ids[key] = uuidv7();
  await db.insert(schema.tenants).values([
    { id: ids.tenant, name: 'alpha' },
    { id: ids.tenantB, name: 'beta' },
  ]);
  const user = (id: string, email: string, tenantId: string, tenantRole: schema.TenantRole) => ({
    id,
    email,
    passwordHash,
    tenantId,
    tenantRole,
    fullName: `${tenantRole} name`,
  });
  await db.insert(schema.users).values([
    user(ids.owner, 'owner@alpha.test', ids.tenant, 'owner'),
    user(ids.admin, 'admin@alpha.test', ids.tenant, 'admin'),
    user(ids.member, 'member@alpha.test', ids.tenant, 'member'),
    user(ids.readOnly, 'readonly@alpha.test', ids.tenant, 'read_only'),
    user(ids.ownerB, 'owner@beta.test', ids.tenantB, 'owner'),
  ]);
  await db.insert(schema.products).values([
    { id: ids.caprina, code: 'caprina', name: 'CAPRINA', status: 'available' },
    // Subscribed to, but not a linked system: never listed, never opened.
    { id: ids.stark, code: 'stark', name: 'STARK', status: 'available' },
  ]);
  await db.insert(schema.plans).values([
    { id: ids.plan, productId: ids.caprina, code: 'basic' },
    { id: ids.planStark, productId: ids.stark, code: 'basic' },
  ]);
  const periodEnd = new Date(Date.now() + 14 * DAY);
  await db.insert(schema.subscriptions).values([
    { id: uuidv7(), tenantId: ids.tenant, productId: ids.caprina, planId: ids.plan, status: 'trialing', trialEndsAt: periodEnd, currentPeriodEnd: periodEnd },
    { id: uuidv7(), tenantId: ids.tenant, productId: ids.stark, planId: ids.planStark, status: 'active', currentPeriodEnd: periodEnd },
  ]);
  app = newApp();
});

afterAll(async () => {
  await authService?.drain();
  await database.close();
});

describe('GET /company/systems', () => {
  it('needs a signed-in company user', async () => {
    expect((await asUser('GET', '/company/systems', null)).statusCode).toBe(401);
  });

  it('lists only linked systems the company subscribes to, with who may open them', async () => {
    const owner = await asUser('GET', '/company/systems', 'owner@alpha.test');
    expect(owner.statusCode).toBe(200);
    expect(owner.headers['cache-control']).toBe('no-store');
    expect(owner.json()).toEqual({ data: [{ code: 'caprina', name: 'CAPRINA', access: true, canOpen: true }] });

    const member = await asUser('GET', '/company/systems', 'member@alpha.test');
    expect(member.json()).toEqual({ data: [{ code: 'caprina', name: 'CAPRINA', access: true, canOpen: false }] });

    // Company B has no CAPRINA subscription.
    expect((await asUser('GET', '/company/systems', 'owner@beta.test')).json()).toEqual({ data: [] });
  });

  it('shows access false, and no opening, once the subscription has ended', async () => {
    await db.update(schema.subscriptions).set({ status: 'expired' }).where(eq(schema.subscriptions.productId, ids.caprina));
    const res = await asUser('GET', '/company/systems', 'owner@alpha.test');
    expect(res.json()).toEqual({ data: [{ code: 'caprina', name: 'CAPRINA', access: false, canOpen: false }] });
  });
});

describe('POST /company/systems/:code/sign-in', () => {
  it('gives owner and admin a one-time code and the form target, storing only its hash', async () => {
    for (const email of ['owner@alpha.test', 'admin@alpha.test']) {
      const res = await asUser('POST', '/company/systems/caprina/sign-in', email);
      expect(res.statusCode, email).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      const data = res.json<{ data: { action: string; code: string; expiresInSeconds: number } }>().data;
      expect(data.action).toBe('http://localhost:8000/api/axor/sign-in');
      expect(data.code).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(data.expiresInSeconds).toBe(60);

      const [row] = await db.select().from(schema.systemSignInCodes).where(eq(schema.systemSignInCodes.codeHash, sha256(data.code)));
      expect(row?.tenantId).toBe(ids.tenant);
      expect(row?.productId).toBe(ids.caprina);
      expect(row?.usedAt).toBeNull();
      expect(row!.expiresAt.getTime() - row!.createdAt.getTime()).toBe(60_000);
      expect(JSON.stringify(await db.select().from(schema.systemSignInCodes))).not.toContain(data.code);
    }
  });

  it('writes an audit row without the code', async () => {
    const code = await issueCode();
    const rows = await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, 'system.sign_in'));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.tenantId).toBe(ids.tenant);
    expect(rows[0]?.actorUserId).toBe(ids.owner);
    expect(rows[0]?.targetType).toBe('product');
    expect(rows[0]?.targetId).toBe(ids.caprina);
    expect(JSON.stringify(rows)).not.toContain(code);
  });

  it('refuses member and read_only with FORBIDDEN', async () => {
    for (const email of ['member@alpha.test', 'readonly@alpha.test']) {
      const res = await asUser('POST', '/company/systems/caprina/sign-in', email);
      expect(res.statusCode, email).toBe(403);
      expect(res.json<{ error: { code: string } }>().error.code).toBe('FORBIDDEN');
    }
  });

  it('refuses without access: no subscription, ended subscription, or a suspended company', async () => {
    const noSub = await asUser('POST', '/company/systems/caprina/sign-in', 'owner@beta.test');
    expect(noSub.statusCode).toBe(403);
    expect(noSub.json<{ error: { code: string } }>().error.code).toBe('SYSTEM_ACCESS_DENIED');

    await db.update(schema.subscriptions).set({ status: 'canceled' }).where(eq(schema.subscriptions.productId, ids.caprina));
    expect((await asUser('POST', '/company/systems/caprina/sign-in', 'owner@alpha.test')).statusCode).toBe(403);

    await db.update(schema.subscriptions).set({ status: 'active' }).where(eq(schema.subscriptions.productId, ids.caprina));
    await db.update(schema.tenants).set({ status: 'suspended' }).where(eq(schema.tenants.id, ids.tenant));
    const suspended = await asUser('POST', '/company/systems/caprina/sign-in', 'owner@alpha.test');
    // A suspended company's users are refused before the route (the principal is built from the
    // database), or by the access rule; either way nothing opens.
    expect([401, 403]).toContain(suspended.statusCode);
    expect(await db.select().from(schema.systemSignInCodes)).toHaveLength(0);
  });

  it('answers 404 for a code that is not a linked system, even one the company subscribes to', async () => {
    for (const code of ['stark', 'nope']) {
      const res = await asUser('POST', `/company/systems/${code}/sign-in`, 'owner@alpha.test');
      expect(res.statusCode, code).toBe(404);
    }
  });
});

describe('POST /integrations/:code/sign-in/exchange', () => {
  it('exchanges a fresh code once for the user, company and subscription state', async () => {
    const code = await issueCode();
    const res = await asSystem('POST', '/integrations/caprina/sign-in/exchange', { code });
    expect(res.statusCode).toBe(200);
    const data = res.json<{ data: Record<string, unknown> }>().data;
    expect(data).toMatchObject({
      user: { id: ids.owner, email: 'owner@alpha.test', fullName: 'owner name', role: 'owner' },
      tenant: { id: ids.tenant, name: 'alpha', status: 'active', logoUrl: null },
      subscription: { status: 'trialing' },
      access: true,
    });
    expect(typeof (data.subscription as { currentPeriodEnd: unknown }).currentPeriodEnd).toBe('string');

    const again = await asSystem('POST', '/integrations/caprina/sign-in/exchange', { code });
    expect(again.statusCode).toBe(400);
    expect(again.json<{ error: { code: string } }>().error.code).toBe('INVALID_CODE');
  });

  it('refuses an expired code and an unknown code the same way', async () => {
    const code = await issueCode();
    await db
      .update(schema.systemSignInCodes)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.systemSignInCodes.codeHash, sha256(code)));
    for (const tried of [code, 'A'.repeat(43)]) {
      const res = await asSystem('POST', '/integrations/caprina/sign-in/exchange', { code: tried });
      expect(res.statusCode).toBe(400);
      expect(res.json<{ error: { code: string } }>().error.code).toBe('INVALID_CODE');
    }
  });

  it('refuses a code made for another system', async () => {
    const other: LinkedSystem = { code: 'stark', origin: 'http://localhost:8001', secret: 'stark-test-secret-0123456789abcdefghij', previousSecret: undefined };
    app = newApp({ ...env, linkedSystems: new Map([[caprina.code, caprina], [other.code, other]]) });
    tokens.clear();
    const res = await asUser('POST', '/company/systems/stark/sign-in', 'owner@alpha.test');
    expect(res.statusCode).toBe(200);
    const starkCode = res.json<{ data: { code: string } }>().data.code;
    const tried = await asSystem('POST', '/integrations/caprina/sign-in/exchange', { code: starkCode });
    expect(tried.statusCode).toBe(400);
  });

  it('refuses the code when the user lost owner/admin before the exchange', async () => {
    const code = await issueCode('admin@alpha.test');
    await db.update(schema.users).set({ tenantRole: 'member' }).where(eq(schema.users.id, ids.admin));
    expect((await asSystem('POST', '/integrations/caprina/sign-in/exchange', { code })).statusCode).toBe(400);
  });

  it('lets exactly one of two concurrent exchanges win', async () => {
    const code = await issueCode();
    const results = await Promise.all([
      asSystem('POST', '/integrations/caprina/sign-in/exchange', { code }),
      asSystem('POST', '/integrations/caprina/sign-in/exchange', { code }),
    ]);
    expect(results.map((res) => res.statusCode).sort()).toEqual([200, 400]);
  });

  it('answers one generic 401 for any signature problem, and does not use the code', async () => {
    const code = await issueCode();
    const attempts = [
      await asSystem('POST', '/integrations/caprina/sign-in/exchange', { code }, { secret: 'wrong-secret-0123456789abcdefghijklmn' }),
      await asSystem('POST', '/integrations/caprina/sign-in/exchange', { code }, { system: 'stark' }),
      await asSystem('POST', '/integrations/caprina/sign-in/exchange', { code }, { timestamp: String(Math.floor(Date.now() / 1000) - 3600) }),
      await app.inject({ method: 'POST', url: '/api/v1/integrations/caprina/sign-in/exchange', payload: { code } }),
      await asSystem('POST', '/integrations/stark/sign-in/exchange', { code }),
    ];
    for (const res of attempts) {
      expect(res.statusCode).toBe(401);
      expect(res.json<{ error: { code: string } }>().error.code).toBe('INVALID_SIGNATURE');
    }
    expect((await asSystem('POST', '/integrations/caprina/sign-in/exchange', { code })).statusCode).toBe(200);
  });

  it('rejects a malformed body with 400', async () => {
    for (const payload of [{}, { code: '' }, { code: 'x'.repeat(200) }, { code: 'abc', extra: 1 }]) {
      expect((await asSystem('POST', '/integrations/caprina/sign-in/exchange', payload)).statusCode).toBe(400);
    }
  });
});

describe('GET /integrations/:code/tenants/:tenantId', () => {
  it('returns the company, its subscription to this system and access', async () => {
    const res = await asSystem('GET', `/integrations/caprina/tenants/${ids.tenant}`);
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const data = res.json<{ data: Record<string, unknown> }>().data;
    expect(data).toMatchObject({
      tenant: { id: ids.tenant, name: 'alpha', status: 'active', logoUrl: null },
      subscription: { status: 'trialing' },
      access: true,
    });
    expect(typeof (data.subscription as { currentPeriodEnd: unknown }).currentPeriodEnd).toBe('string');
  });

  it('shows the new name and no access once the company is renamed and suspended', async () => {
    await db.update(schema.tenants).set({ name: 'alpha 2', status: 'suspended' }).where(eq(schema.tenants.id, ids.tenant));
    const res = await asSystem('GET', `/integrations/caprina/tenants/${ids.tenant}`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ data: { tenant: { name: 'alpha 2', status: 'suspended' }, access: false } });
  });

  it('gives past_due no access', async () => {
    await db.update(schema.subscriptions).set({ status: 'past_due' }).where(eq(schema.subscriptions.productId, ids.caprina));
    const res = await asSystem('GET', `/integrations/caprina/tenants/${ids.tenant}`);
    expect(res.json()).toMatchObject({ data: { subscription: { status: 'past_due' }, access: false } });
  });

  it('answers 404 for a company that never subscribed to this system, and for an unknown id', async () => {
    for (const tenantId of [ids.tenantB, uuidv7()]) {
      const res = await asSystem('GET', `/integrations/caprina/tenants/${tenantId}`);
      expect(res.statusCode, tenantId).toBe(404);
      expect(res.json<{ error: { code: string } }>().error.code).toBe('NOT_FOUND');
    }
  });

  it('never answers for another system: STARK signing a CAPRINA path, or CAPRINA reading a STARK-only company', async () => {
    const other: LinkedSystem = { code: 'stark', origin: 'http://localhost:8001', secret: 'stark-test-secret-0123456789abcdefghij', previousSecret: undefined };
    app = newApp({ ...env, linkedSystems: new Map([[caprina.code, caprina], [other.code, other]]) });
    const crossed = await asSystem('GET', `/integrations/caprina/tenants/${ids.tenant}`, undefined, { system: 'stark', secret: other.secret });
    expect(crossed.statusCode).toBe(401);
    expect(crossed.json<{ error: { code: string } }>().error.code).toBe('INVALID_SIGNATURE');

    // Company B subscribes only to STARK: STARK sees it, CAPRINA does not.
    await db.insert(schema.subscriptions).values({ id: uuidv7(), tenantId: ids.tenantB, productId: ids.stark, planId: ids.planStark, status: 'active', currentPeriodEnd: new Date(Date.now() + DAY) });
    const ownPath = await asSystem('GET', `/integrations/stark/tenants/${ids.tenantB}`, undefined, { system: 'stark', secret: other.secret });
    expect(ownPath.statusCode).toBe(200);
    expect((await asSystem('GET', `/integrations/caprina/tenants/${ids.tenantB}`)).statusCode).toBe(404);
  });

  it('rejects a malformed tenant id with 400', async () => {
    expect((await asSystem('GET', '/integrations/caprina/tenants/not-a-uuid')).statusCode).toBe(400);
  });
});

describe('GET /integrations/:code/tenants/:tenantId/users/:userId', () => {
  const userPath = (userId: string, tenantId = ids.tenant) => `/integrations/caprina/tenants/${tenantId}/users/${userId}`;

  it('answers active with the role for an active owner or admin', async () => {
    for (const [id, role] of [[ids.owner, 'owner'], [ids.admin, 'admin']] as const) {
      const res = await asSystem('GET', userPath(id));
      expect(res.statusCode).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.json()).toEqual({ data: { active: true, role } });
    }
  });

  it('answers active false, never 404: disabled, removed, member or read_only, another company, unknown', async () => {
    await db.update(schema.users).set({ status: 'disabled' }).where(eq(schema.users.id, ids.admin));
    const cases = [
      userPath(ids.admin), // disabled
      userPath(ids.member), // member role
      userPath(ids.readOnly), // read_only role
      userPath(ids.ownerB), // in another company
      userPath(ids.ownerB, ids.tenantB), // company B never subscribed to CAPRINA
      userPath(uuidv7()), // removed, or never existed
    ];
    for (const path of cases) {
      const res = await asSystem('GET', path);
      expect(res.statusCode, path).toBe(200);
      expect(res.json(), path).toEqual({ data: { active: false, role: null } });
    }
  });

  it('refuses another system, a bad signature or a malformed id', async () => {
    expect((await asSystem('GET', userPath(ids.owner), undefined, { secret: 'wrong-secret-0123456789abcdefghijklmn' })).statusCode).toBe(401);
    expect((await asSystem('GET', userPath(ids.owner), undefined, { system: 'stark' })).statusCode).toBe(401);
    expect((await asSystem('GET', userPath('nope'))).statusCode).toBe(400);
  });
});

describe('access follows the subscription (no subscription, no access; the data stays)', () => {
  it('still exchanges a code after cancel or expiry, with access false; renewal gives access back', async () => {
    for (const status of ['canceled', 'expired'] as const) {
      // The code is issued while access is open, then the subscription ends before the exchange.
      await db.update(schema.subscriptions).set({ status: 'active' }).where(eq(schema.subscriptions.productId, ids.caprina));
      const code = await issueCode();
      await db.update(schema.subscriptions).set({ status }).where(eq(schema.subscriptions.productId, ids.caprina));
      const res = await asSystem('POST', '/integrations/caprina/sign-in/exchange', { code });
      expect(res.statusCode, status).toBe(200);
      expect(res.json(), status).toMatchObject({ data: { subscription: { status }, access: false } });
      expect((await asSystem('GET', `/integrations/caprina/tenants/${ids.tenant}`)).json(), status).toMatchObject({ data: { access: false } });
    }
    await db.update(schema.subscriptions).set({ status: 'active', currentPeriodEnd: new Date(Date.now() + 30 * DAY) }).where(eq(schema.subscriptions.productId, ids.caprina));
    expect((await asSystem('GET', `/integrations/caprina/tenants/${ids.tenant}`)).json()).toMatchObject({ data: { access: true } });
  });
});
