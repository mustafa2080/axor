import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { uuidv7 } from '../common/id.js';
import { loadEnv } from '../config/env.js';
import { createDatabase } from '../database/client.js';
import { runMigrations } from '../database/migrate.js';
import { createAuditAdminRepository } from '../database/repositories/audit-admin.repository.js';
import { createCatalogAdminRepository } from '../database/repositories/catalog-admin.repository.js';
import { createCatalogRepository } from '../database/repositories/catalog.repository.js';
import { createMembersRepository } from '../database/repositories/members.repository.js';
import { createSupportRepository } from '../database/repositories/support.repository.js';
import { createSupportAdminRepository } from '../database/repositories/support-admin.repository.js';
import { createOverviewAdminRepository } from '../database/repositories/overview-admin.repository.js';
import { createSubscriptionsRepository } from '../database/repositories/subscriptions.repository.js';
import { createTenantsAdminRepository } from '../database/repositories/tenants-admin.repository.js';
import { createCompanyProfileRepository } from '../database/repositories/company-profile.repository.js';
import { createDashboardAdminRepository } from '../database/repositories/dashboard-admin.repository.js';
import { createPlatformUsersAdminRepository } from '../database/repositories/platform-users-admin.repository.js';
import { createSystemLinksRepository } from '../database/repositories/system-links.repository.js';
import * as schema from '../database/schema/index.js';
import { truncateDomainTables } from '../test/db-helpers.js';
import { createAccessTokenService } from './auth/access-token.js';
import { createAuthService } from './auth/auth.service.js';
import { hashPassword } from './auth/password.js';
import { createConsoleMailer } from './auth/mailer.js';
import { createSiteSettingsRepository } from '../database/repositories/site-settings.repository.js';
import { createMediaStore } from './media/media-store.js';
import type { RouteRule } from './route-inventory.js';
import {
  INVENTORY,
  MFA_INVENTORY,
  PENDING_MFA_SETUP_ALLOWED,
  PENDING_PASSWORD_CHANGE_ALLOWED,
  PUBLIC,
  RULES,
  SIGNED,
} from './route-inventory.js';

// Deny by default (TASKS.md, phase C: access tests). Two guarantees:
//  1. Every route the app really registers is listed below with the access it demands. A new route
//     that nobody classified fails here, so "forgot to protect it" cannot ship silently.
//  2. For every protected route, every caller (anonymous + 7 roles) gets exactly the answer the
//     table says: 401 without credentials, 403 for the wrong role, and never a 401/403/5xx for the
//     roles that are allowed. Junk input is sent on purpose: if validation ran BEFORE the access
//     check, a denied caller would see 400 instead of 403 and the test would catch it.
// Account email is switched on here so its four routes are registered and classified too.
// One linked system too (ADR-0063), so its routes are registered and classified (test values only).
const env = loadEnv({
  ...process.env,
  AUTH_EMAIL_ENABLED: 'true',
  LINKED_SYSTEMS: 'caprina',
  SYSTEM_CAPRINA_URL: 'http://localhost:8000',
  SYSTEM_CAPRINA_SECRET: 'route-guard-test-secret-0123456789abcdef',
});
const database = createDatabase(env.DATABASE_URL);
const { db } = database;

const PASSWORD = 'correct horse battery staple 42';
const ORIGIN = new URL(env.WEB_ORIGIN).origin;
// An empty folder: the guard only checks who gets through, never reads an image.
const MEDIA_TEST_DIR = path.join(tmpdir(), 'axor-route-guard-media');

const TENANT_CALLERS = {
  tenantOwner: 'owner',
  tenantAdmin: 'admin',
  tenantMember: 'member',
  tenantReadOnly: 'read_only',
} as const;
const PLATFORM_CALLERS = {
  platformOwner: 'owner',
  platformAdmin: 'admin',
  platformSupport: 'support',
} as const;

type Caller = keyof typeof TENANT_CALLERS | keyof typeof PLATFORM_CALLERS;
const everyone = [...Object.keys(TENANT_CALLERS), ...Object.keys(PLATFORM_CALLERS)] as Caller[];
const emailOf = (caller: Caller) => `${caller}@route-guard.test`;

type Rule = RouteRule;

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
const protectedRoutes = Object.entries(INVENTORY).filter(
  (entry): entry is [string, Rule] => entry[1] !== PUBLIC && entry[1] !== SIGNED,
);
const signedRoutes = Object.keys(INVENTORY).filter((key) => INVENTORY[key] === SIGNED);

// Accounts still on a password somebody else chose (ADR-0048): one of each kind, with the
// strongest role, so a 403 below can only come from the pending password, never from the role.
const PENDING = { pendingPlatformOwner: 'platform', pendingTenantOwner: 'tenant' } as const;
type PendingCaller = keyof typeof PENDING;
const pendingCallers = Object.keys(PENDING) as PendingCaller[];
const pendingEmailOf = (caller: PendingCaller) => `${caller}@route-guard.test`;
const pendingTokens = new Map<PendingCaller, string>();

const found = new Set<string>();
const tokens = new Map<Caller, string>();
const services: Array<ReturnType<typeof createAuthService>> = [];
let app: ReturnType<typeof buildApp>;
/** The same API with PLATFORM_MFA_ENABLED on (ADR-0064), and the routes it registered. */
let mfaApp: ReturnType<typeof buildApp>;
const foundWithMfa = new Set<string>();
const mfaRoutes = Object.entries(MFA_INVENTORY).filter((entry): entry is [string, Rule] => entry[1] !== PUBLIC);

function newApp(mfa = false) {
  const accessTokens = createAccessTokenService({
    secret: env.JWT_ACCESS_SECRET,
    ttlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
    issuer: 'axor-api',
    audience: 'axor-web',
  });
  const auth = createAuthService({
    db,
    accessTokens,
    refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
    mailer: createConsoleMailer({ nodeEnv: 'test', sink: () => {} }),
    webOrigin: ORIGIN,
    ...(mfa && { mfa: { key: Buffer.alloc(32, 7), issuer: 'AXOR' } }),
  });
  services.push(auth);
  return buildApp({ ...env, PLATFORM_MFA_ENABLED: mfa }, {
    checkDatabase: () => database.ping(),
    auth,
    catalog: createCatalogRepository(db),
    catalogAdmin: createCatalogAdminRepository(db),
    subscriptions: createSubscriptionsRepository(db),
    auditAdmin: createAuditAdminRepository(db),
    members: createMembersRepository(db),
    support: createSupportRepository(db),
    supportAdmin: createSupportAdminRepository(db),
    tenantsAdmin: createTenantsAdminRepository(db),
    overviewAdmin: createOverviewAdminRepository(db),
    site: createSiteSettingsRepository(db),
    media: createMediaStore(MEDIA_TEST_DIR),
    companyProfile: createCompanyProfileRepository(db),
    dashboardAdmin: createDashboardAdminRepository(db),
    platformUsersAdmin: createPlatformUsersAdminRepository(db),
    systemLinks: createSystemLinksRepository(db),
  });
}

async function loginAs(target: ReturnType<typeof buildApp>, caller: Caller | PendingCaller): Promise<string> {
  const email = caller in PENDING ? pendingEmailOf(caller as PendingCaller) : emailOf(caller as Caller);
  const res = await target.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { origin: ORIGIN },
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode, caller).toBe(200);
  return res.json<{ data: { accessToken: string } }>().data.accessToken;
}

/**
 * Calls a route the way a careless client would: placeholder ids and a junk body. The trusted
 * Origin is sent like a browser does, because some routes check it (CSRF) and that check would
 * otherwise hide the access check this file is about.
 */
function hit(key: string, caller: Caller | PendingCaller | null, target = app) {
  const [method, template] = key.split(' ') as [Method, string];
  const token =
    caller === null ? undefined : (tokens.get(caller as Caller) ?? pendingTokens.get(caller as PendingCaller));
  return target.inject({
    method,
    // One address per route: the auth routes allow 30 requests a minute per address, and this file
    // calls each of them once per caller. The limit itself is tested in rate-limits tests.
    remoteAddress: `10.20.${[...Object.keys(INVENTORY), ...Object.keys(MFA_INVENTORY)].indexOf(key) + 1}.1`,
    url: template.replace(':id', uuidv7()).replace(':productCode', 'nope').replace(':key', 'faq'),
    headers: { origin: ORIGIN, ...(token !== undefined && { authorization: `Bearer ${token}` }) },
    ...(method !== 'GET' && { payload: { junk: true } }),
  });
}

beforeAll(async () => {
  expect(new URL(env.DATABASE_URL).pathname).toBe('/axor_test');
  await runMigrations(env.DATABASE_URL);
  await truncateDomainTables(db);
  const passwordHash = await hashPassword(PASSWORD);
  const tenantId = uuidv7();
  await db.insert(schema.tenants).values({ id: tenantId, name: 'route-guard' });
  await db.insert(schema.users).values([
    ...(Object.keys(TENANT_CALLERS) as Array<keyof typeof TENANT_CALLERS>).map((caller) => ({
      id: uuidv7(),
      email: emailOf(caller),
      passwordHash,
      tenantId,
      tenantRole: TENANT_CALLERS[caller],
    })),
    ...(Object.keys(PLATFORM_CALLERS) as Array<keyof typeof PLATFORM_CALLERS>).map((caller) => ({
      id: uuidv7(),
      email: emailOf(caller),
      passwordHash,
      platformRole: PLATFORM_CALLERS[caller],
    })),
    { id: uuidv7(), email: pendingEmailOf('pendingPlatformOwner'), passwordHash, platformRole: 'owner', mustChangePassword: true },
    { id: uuidv7(), email: pendingEmailOf('pendingTenantOwner'), passwordHash, tenantId, tenantRole: 'owner', mustChangePassword: true },
  ]);

  // Log in on a throw-away app so the login throttle of the app under test stays untouched.
  const loginApp = newApp();
  for (const caller of everyone) tokens.set(caller, await loginAs(loginApp, caller));
  for (const caller of pendingCallers) pendingTokens.set(caller, await loginAs(loginApp, caller));
  await loginApp.close();

  app = newApp();
  // Must run in the same tick as buildApp(): plugins load afterwards and inherit this hook.
  // HEAD and OPTIONS are added by Fastify and the CORS plugin, not by us; HEAD is tested below.
  app.addHook('onRoute', (route) => {
    const methods = Array.isArray(route.method) ? route.method : [route.method];
    for (const method of methods) {
      if (method !== 'HEAD' && method !== 'OPTIONS') found.add(`${method} ${route.url}`);
    }
  });
  await app.ready();

  // The access tokens above were issued without a second factor; what counts is the account's state
  // on each request. Admin and support have a confirmed app, the platform owner still owes one.
  const enrolled = await db.select({ id: schema.users.id, email: schema.users.email }).from(schema.users);
  await db.insert(schema.userMfa).values(
    enrolled
      .filter((user) => [emailOf('platformAdmin'), emailOf('platformSupport')].includes(user.email))
      .map((user) => ({ id: uuidv7(), userId: user.id, sealedSecret: 'v1.test', confirmedAt: new Date(), createdAt: new Date() })),
  );
  mfaApp = newApp(true);
  mfaApp.addHook('onRoute', (route) => {
    for (const method of [route.method].flat()) {
      if (method !== 'HEAD' && method !== 'OPTIONS') foundWithMfa.add(`${method} ${route.url}`);
    }
  });
  await mfaApp.ready();
});

afterAll(async () => {
  await app.close();
  await mfaApp.close();
  for (const service of services) await service.drain();
  await database.close();
});

describe('the route inventory', () => {
  it('lists every registered route, and nothing that does not exist', () => {
    expect([...found].sort()).toEqual(Object.keys(INVENTORY).sort());
  });

  it('keeps public routes to health, the public catalog and site content, and the auth entry points', () => {
    const open = Object.entries(INVENTORY)
      .filter(([, access]) => access === PUBLIC)
      .map(([key]) => key)
      .sort();
    expect(open).toEqual(
      [
        'GET /api/v1/health',
        'GET /api/v1/health/ready',
        'GET /api/v1/catalog/products',
        'GET /api/v1/catalog/products/:productCode/plans',
        'POST /api/v1/auth/register',
        'POST /api/v1/auth/login',
        'POST /api/v1/auth/refresh',
        'POST /api/v1/auth/logout',
        // Link-token routes (ADR-0033): the emailed token is the authorization.
        'POST /api/v1/auth/password-reset/request',
        'POST /api/v1/auth/password-reset/confirm',
        'POST /api/v1/auth/email-verification/confirm',
        // Invitation links (ADR-0066): the token from the link is the authorization here too.
        'POST /api/v1/auth/invitation/preview',
        'POST /api/v1/auth/invitation/accept',
        // Public site content (ADR-0027, ADR-0028).
        'GET /api/v1/site/home',
        'GET /api/v1/site/pages/:key',
        // Uploaded site images (ADR-0060).
        'GET /api/v1/media/:name',
      ].sort(),
    );
  });
});

describe.each(signedRoutes)('%s (signed by a linked system)', (key) => {
  it.each([null, ...everyone])('refuses %s without a valid signature, before looking at the input', async (caller) => {
    const res = await hit(key, caller);
    expect(res.statusCode).toBe(401);
    expect(res.json<{ error: { code: string } }>().error.code).toBe('INVALID_SIGNATURE');
  });
});

describe.each(protectedRoutes)('%s (%s)', (key, rule) => {
  it('answers 401 to a caller with no credentials, before looking at the input', async () => {
    const res = await hit(key, null);
    expect(res.statusCode).toBe(401);
    expect(res.json<{ error: { code: string } }>().error.code).toBe('UNAUTHORIZED');
  });

  it.each(everyone)('gives %s exactly what the access table says', async (caller) => {
    const res = await hit(key, caller);
    if ((RULES[rule] as Caller[]).includes(caller)) {
      // Past the access check: validation (400), a missing record (404) or success (200, 204). The
      // image upload (ADR-0060) answers the guard's JSON body with 415, also past the check.
      expect([200, 204, 400, 404, 409, 415, 422], `${caller} ${key} -> ${res.body}`).toContain(res.statusCode);
    } else {
      expect(res.statusCode, `${caller} ${key} -> ${res.body}`).toBe(403);
      const body = res.json<{ error: { code: string; message: string } }>();
      expect(body.error.code).toBe('FORBIDDEN');
      expect(res.body).not.toMatch(/platform:|tenant:|subscription:|permission/i);
    }
  });
});

describe('an account that must still change its password (ADR-0048)', () => {
  const allowed: readonly string[] = PENDING_PASSWORD_CHANGE_ALLOWED;

  it('may call exactly two protected routes, and both exist', () => {
    expect([...allowed].sort()).toEqual(['GET /api/v1/auth/me', 'POST /api/v1/auth/change-password']);
    for (const key of allowed) expect(INVENTORY[key]).toBe('signed-in');
  });

  it.each(protectedRoutes.map(([key]) => key).filter((key) => !allowed.includes(key)))(
    '%s refuses it with PASSWORD_CHANGE_REQUIRED, whatever the role, before looking at the input',
    async (key) => {
      for (const caller of pendingCallers) {
        const res = await hit(key, caller);
        expect(res.statusCode, `${caller} ${key} -> ${res.body}`).toBe(403);
        expect(res.json<{ error: { code: string } }>().error.code).toBe('PASSWORD_CHANGE_REQUIRED');
      }
    },
  );

  it.each(pendingCallers)('lets %s read /auth/me, which says so, and reach change-password', async (caller) => {
    const me = await hit('GET /api/v1/auth/me', caller);
    expect(me.statusCode).toBe(200);
    expect(me.json<{ data: { mustChangePassword: boolean } }>().data.mustChangePassword).toBe(true);
    // Junk body on purpose: 400 means the request got past the access check to validation.
    expect((await hit('POST /api/v1/auth/change-password', caller)).statusCode).toBe(400);
  });

  it('ordinary accounts are told they have nothing to change', async () => {
    const me = await hit('GET /api/v1/auth/me', 'platformOwner');
    expect(me.json<{ data: { mustChangePassword: boolean } }>().data.mustChangePassword).toBe(false);
  });
});

describe('with the second factor for staff switched on (ADR-0064)', () => {
  it('adds exactly the routes of the MFA table', () => {
    expect([...foundWithMfa].sort()).toEqual([...Object.keys(INVENTORY), ...Object.keys(MFA_INVENTORY)].sort());
  });

  it.each(mfaRoutes)('%s (%s) answers 401 without credentials and 403 to company users, before the input', async (key, rule) => {
    expect((await hit(key, null, mfaApp)).statusCode).toBe(401);
    for (const caller of everyone) {
      const res = await hit(key, caller, mfaApp);
      if ((RULES[rule] as Caller[]).includes(caller)) {
        // The owner owes the app: the set-up is open, new recovery codes are not.
        const owes = caller === 'platformOwner' && !(PENDING_MFA_SETUP_ALLOWED as readonly string[]).includes(key);
        if (owes) expect(res.json<{ error: { code: string } }>().error.code).toBe('MFA_SETUP_REQUIRED');
        else expect([200, 400, 409], `${caller} ${key} -> ${res.body}`).toContain(res.statusCode);
      } else {
        expect(res.statusCode, `${caller} ${key} -> ${res.body}`).toBe(403);
        expect(res.json<{ error: { code: string } }>().error.code).toBe('FORBIDDEN');
      }
    }
  });

  it.each(protectedRoutes.map(([key]) => key).filter((key) => !(PENDING_MFA_SETUP_ALLOWED as readonly string[]).includes(key)))(
    '%s refuses a staff account without an authenticator app, before looking at the input',
    async (key) => {
      const res = await hit(key, 'platformOwner', mfaApp);
      expect(res.statusCode, `${key} -> ${res.body}`).toBe(403);
      expect(res.json<{ error: { code: string } }>().error.code).toBe('MFA_SETUP_REQUIRED');
    },
  );

  it('leaves an enrolled staff account and company users exactly as before', async () => {
    expect((await hit('GET /api/v1/admin/tenants', 'platformSupport', mfaApp)).statusCode).toBe(200);
    expect((await hit('GET /api/v1/members', 'tenantOwner', mfaApp)).statusCode).toBe(200);
  });
});

describe('HEAD requests', () => {
  it.each([
    '/auth/me',
    '/subscriptions',
    '/members',
    '/admin/subscriptions',
    '/admin/catalog',
    '/admin/tenants',
    '/admin/overview',
    '/admin/audit-logs',
    '/admin/site/home',
    '/admin/site/pages/faq',
    '/auth/sessions',
    '/company/profile',
    '/admin/dashboard',
    '/admin/renewals',
    '/admin/renewals/calendar',
    '/admin/renewals/calendar/day?date=2026-10-23',
    '/admin/renewals/forecast',
    '/admin/search?q=abc',
    '/admin/tenants/0190a0b0-0000-7000-8000-000000000001',
    '/admin/tenants/0190a0b0-0000-7000-8000-000000000001/members',
    '/admin/tenants/0190a0b0-0000-7000-8000-000000000001/events',
    '/admin/permissions',
    '/admin/settings',
    '/admin/exports/companies.csv',
    '/admin/exports/renewals.csv',
    '/admin/platform-users',
  ])(
    'cannot bypass authentication on %s',
    async (path) => {
      const res = await app.inject({ method: 'HEAD', url: `/api/v1${path}` });
      expect(res.statusCode).toBe(401);
    },
  );
});
