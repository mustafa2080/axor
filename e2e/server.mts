/**
 * The whole product on one port, for browser journey tests (e2e/): the real API on a real MariaDB
 * (a throwaway database, wiped and seeded here) plus the BUILT frontend, served from the same
 * origin the way production does. Never for real use: it wipes its database on start.
 *
 *   pnpm e2e:server      (reads .env for DATABASE_URL; see e2e/README.md)
 *
 * Lives outside backend/src on purpose: it opens plain HTTP servers and a proxy, which the
 * backend's own guard (outbound-safety.test.ts) forbids in production code.
 *
 * Emails are not sent anywhere: account links are kept in memory and exposed on a second,
 * loopback-only port so the test can "open the email".
 */
import { randomBytes } from 'node:crypto';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import path from 'node:path';
import { buildApp } from '../backend/src/app.js';
import { uuidv7 } from '../backend/src/common/id.js';
import { loadEnv } from '../backend/src/config/env.js';
import { createDatabase } from '../backend/src/database/client.js';
import { runMigrations } from '../backend/src/database/migrate.js';
import { createAuditAdminRepository } from '../backend/src/database/repositories/audit-admin.repository.js';
import { createCatalogAdminRepository } from '../backend/src/database/repositories/catalog-admin.repository.js';
import { createCatalogRepository } from '../backend/src/database/repositories/catalog.repository.js';
import { createCompanyProfileRepository } from '../backend/src/database/repositories/company-profile.repository.js';
import { createDashboardAdminRepository } from '../backend/src/database/repositories/dashboard-admin.repository.js';
import { createMembersRepository } from '../backend/src/database/repositories/members.repository.js';
import { createSupportRepository } from '../backend/src/database/repositories/support.repository.js';
import { createSupportAdminRepository } from '../backend/src/database/repositories/support-admin.repository.js';
import { createOverviewAdminRepository } from '../backend/src/database/repositories/overview-admin.repository.js';
import { createPlatformUsersAdminRepository } from '../backend/src/database/repositories/platform-users-admin.repository.js';
import { createSiteSettingsRepository } from '../backend/src/database/repositories/site-settings.repository.js';
import { createSubscriptionsRepository } from '../backend/src/database/repositories/subscriptions.repository.js';
import { createTenantsAdminRepository } from '../backend/src/database/repositories/tenants-admin.repository.js';
import * as schema from '../backend/src/database/schema/index.js';
import { createAccessTokenService } from '../backend/src/modules/auth/access-token.js';
import { createAuthService } from '../backend/src/modules/auth/auth.service.js';
import type { MailMessage } from '../backend/src/modules/auth/mailer.js';
import { createConsoleMailer } from '../backend/src/modules/auth/mailer.js';
import { hashPassword, warmUpPasswordHashing } from '../backend/src/modules/auth/password.js';
import { parseMfaKey } from '../backend/src/modules/auth/totp.js';
import { truncateDomainTables } from '../backend/src/test/db-helpers.js';
import { resolveStatic } from '../frontend/src/lib/static-routes.ts';

const WEB_PORT = Number(process.env['E2E_WEB_PORT'] ?? 4173);
const API_PORT = Number(process.env['E2E_API_PORT'] ?? 4174);
const MAILBOX_PORT = Number(process.env['E2E_MAILBOX_PORT'] ?? 4175);
const DATABASE_NAME = process.env['E2E_DATABASE'] ?? 'axor_test';
const WEB_ORIGIN = `http://127.0.0.1:${WEB_PORT}`;
const DIST = path.resolve(import.meta.dirname, '../frontend/dist');

function fail(message: string): never {
  console.error(`e2e-server: ${message}`);
  process.exit(1);
}

// The database is wiped below: only a name that is obviously disposable is accepted.
if (!/^axor_(test|e2e)$/.test(DATABASE_NAME)) fail('E2E_DATABASE must be axor_test or axor_e2e');
const baseUrl = process.env['DATABASE_URL'];
if (baseUrl === undefined || baseUrl === '') fail('DATABASE_URL is not set');
const databaseUrl = new URL(baseUrl);
databaseUrl.pathname = `/${DATABASE_NAME}`;
if (!existsSync(path.join(DIST, 'index.html'))) fail('frontend/dist is missing: run `pnpm --filter frontend build` first');

const staffEmail = process.env['E2E_STAFF_EMAIL'] ?? '';
const staffPassword = process.env['E2E_STAFF_PASSWORD'] ?? '';
if (staffEmail === '' || staffPassword === '') fail('E2E_STAFF_EMAIL and E2E_STAFF_PASSWORD must be set by the test runner');

// The second factor for staff changes every staff sign-in, so only mfa.test.mjs switches it on.
const mfaKey = process.env['E2E_MFA'] === 'true' ? randomBytes(32).toString('hex') : '';

const env = loadEnv({
  ...process.env,
  NODE_ENV: 'test',
  LOG_LEVEL: 'warn',
  DATABASE_URL: databaseUrl.toString(),
  // Made up per run: CI has no .env, and the tests never need the developer's real secret.
  JWT_ACCESS_SECRET: randomBytes(32).toString('hex'),
  WEB_ORIGIN,
  AUTH_EMAIL_ENABLED: 'true',
  PLATFORM_MFA_ENABLED: String(mfaKey !== ''),
  MFA_ENCRYPTION_KEY: mfaKey,
});

const database = createDatabase(env.DATABASE_URL);
const { db } = database;
const outbox: MailMessage[] = [];

async function seed(): Promise<void> {
  await runMigrations(env.DATABASE_URL);
  await truncateDomainTables(db);
  await db.insert(schema.users).values({
    id: uuidv7(),
    email: staffEmail,
    passwordHash: await hashPassword(staffPassword),
    platformRole: 'owner',
  });
  const productId = uuidv7();
  const activityId = uuidv7();
  await db.insert(schema.products).values([
    { id: productId, code: 'stark', name: 'STARK', status: 'available' },
    { id: uuidv7(), code: 'caprina', name: 'CAPRINA', status: 'coming_soon' },
  ]);
  await db
    .insert(schema.businessActivities)
    .values({ id: activityId, productId, code: 'courier', name: 'شركات الشحن', status: 'active' });
  const plans = [
    { code: 'basic', priceMinor: 49_900, users: 3 },
    { code: 'pro', priceMinor: 99_900, users: 10 },
  ];
  for (const plan of plans) {
    const planId = uuidv7();
    const versionId = uuidv7();
    await db.insert(schema.plans).values({
      id: planId,
      productId,
      activityId,
      code: plan.code,
      status: 'active',
      currentVersionId: versionId,
    });
    await db.insert(schema.planVersions).values({
      id: versionId,
      planId,
      version: 1,
      priceMinor: plan.priceMinor,
      currency: 'EGP',
      billingPeriod: 'monthly',
      trialDays: 14,
      limits: { users: plan.users },
      features: {},
    });
  }
  // A company with nothing optional filled in (no contact details, no subscription, members with no
  // name), with an owner and a read-only member: for the company profile journeys. Seeded only when
  // the test runner gives a password (E2E_BARE_PASSWORD).
  const barePassword = process.env['E2E_BARE_PASSWORD'] ?? '';
  if (barePassword !== '') {
    const tenantId = uuidv7();
    const passwordHash = await hashPassword(barePassword);
    await db.insert(schema.tenants).values({ id: tenantId, name: 'دلتا للتوريدات', status: 'active' });
    await db.insert(schema.users).values([
      { id: uuidv7(), email: 'owner@delta-e2e.example', passwordHash, tenantId, tenantRole: 'owner', emailVerifiedAt: new Date() },
      { id: uuidv7(), email: 'viewer@delta-e2e.example', passwordHash, tenantId, tenantRole: 'read_only', emailVerifiedAt: new Date() },
    ]);
  }
}

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

/** Serves frontend/dist the way the nginx example does and forwards /api to the API, so the browser sees one origin. */
function startWeb() {
  return createServer((req, res) => {
    const url = new URL(req.url ?? '/', WEB_ORIGIN);
    if (url.pathname.startsWith('/api/')) {
      const upstream = httpRequest(
        { host: '127.0.0.1', port: API_PORT, path: req.url, method: req.method, headers: req.headers },
        (answer) => {
          res.writeHead(answer.statusCode ?? 502, answer.headers);
          answer.pipe(res);
        },
      );
      upstream.on('error', () => {
        res.writeHead(502).end();
      });
      req.pipe(upstream);
      return;
    }
    // The same rules as the nginx example (ADR-0055): a page per public path, /app for the
    // application, and a real 404 status with the designed page for anything else.
    let pathname: string;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      pathname = '/..';
    }
    const answer = resolveStatic(pathname, (file) => {
      const full = path.join(DIST, file);
      return full.startsWith(DIST) && existsSync(full) && statSync(full).isFile();
    });
    if (answer.kind === 'redirect') {
      res.writeHead(301, { location: answer.location + url.search }).end();
      return;
    }
    const file = path.join(DIST, answer.file);
    res.writeHead(answer.status, {
      'content-type': CONTENT_TYPES[path.extname(file)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    });
    createReadStream(file).pipe(res);
  }).listen(WEB_PORT, '127.0.0.1');
}

/** GET /messages -> every account email "sent" so far. Loopback only. */
function startMailbox() {
  return createServer((req, res) => {
    if (req.method !== 'GET' || req.url !== '/messages') {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(outbox));
  }).listen(MAILBOX_PORT, '127.0.0.1');
}

await seed();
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
  mailer: createConsoleMailer({ nodeEnv: env.NODE_ENV, sink: (message) => outbox.push(message) }),
  webOrigin: WEB_ORIGIN,
  ...(mfaKey !== '' && { mfa: { key: parseMfaKey(mfaKey), issuer: env.MFA_ISSUER } }),
});
const app = buildApp(env, {
  checkDatabase: () => database.ping(),
  auth,
  catalog: createCatalogRepository(db),
  catalogAdmin: createCatalogAdminRepository(db),
  subscriptions: createSubscriptionsRepository(db, { timeZone: env.PLATFORM_TIME_ZONE }),
  auditAdmin: createAuditAdminRepository(db),
  support: createSupportRepository(db, undefined, { timeZone: env.PLATFORM_TIME_ZONE, leadDays: env.RENEWAL_REMINDER_LEAD_DAYS }),
  supportAdmin: createSupportAdminRepository(db, undefined, env.PLATFORM_TIME_ZONE),
  members: createMembersRepository(db),
  tenantsAdmin: createTenantsAdminRepository(db),
  overviewAdmin: createOverviewAdminRepository(db),
  site: createSiteSettingsRepository(db),
  companyProfile: createCompanyProfileRepository(db, { timeZone: env.PLATFORM_TIME_ZONE }),
  dashboardAdmin: createDashboardAdminRepository(db, { timeZone: env.PLATFORM_TIME_ZONE }),
  platformUsersAdmin: createPlatformUsersAdminRepository(db),
});
await warmUpPasswordHashing();
await app.listen({ host: '127.0.0.1', port: API_PORT });
const web = startWeb();
const mailbox = startMailbox();
console.log(`e2e-server: ready on ${WEB_ORIGIN} (database ${DATABASE_NAME})`);

async function shutdown(): Promise<void> {
  web.close();
  mailbox.close();
  await app.close();
  await auth.drain();
  await database.close();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
