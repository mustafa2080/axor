/**
 * Database performance bench (docs/performance/database-review.md, ADR-0035).
 *
 * Seeds a realistically sized dataset into a SCRATCH database and measures the real repository
 * and service methods on it: statements sent, rows the storage engine touched, wall time and the
 * query plan. It is how the numbers in the review were produced, and how to reproduce them.
 *
 *   pnpm --filter backend perf:seed              # (re)creates the data in axor_perf
 *   pnpm --filter backend perf:bench             # prints a table and writes a JSON report
 *   pnpm --filter backend perf:bench -- --label=after --out=/tmp/after.json --explain
 *
 * Safety: the database name is forced to `axor_perf` whatever DATABASE_URL says, and both commands
 * refuse to run with NODE_ENV=production. Every write scenario runs inside a transaction that is
 * rolled back, so the bench can be repeated on the same data. The database itself must exist and
 * the application user needs rights on it (once, as a database admin):
 *
 *   CREATE DATABASE axor_perf CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
 *   GRANT ALL PRIVILEGES ON axor_perf.* TO '<app user>'@'<host>';
 *
 * Sizes come from the environment (defaults in brackets): PERF_TENANTS [20000],
 * PERF_AUDIT_ROWS [300000], PERF_SESSION_USERS [20000], PERF_BIG_TENANT_USERS [2000],
 * PERF_HEAVY_SESSION_ROWS [3000], PERF_AUTH_TOKENS [40000], PERF_IDEMPOTENCY_KEYS [40000].
 *
 * This file lives under src/test/ on purpose: it is tooling, not production code, so it may use the
 * raw driver for EXPLAIN (sql-safety.test.ts guards production files only).
 */
import { createHash, randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/mysql2';
import mysql, { type RowDataPacket } from 'mysql2/promise';
import { uuidv7 } from '../../common/id.js';
import type { Database } from '../../database/client.js';
import { runMigrations } from '../../database/migrate.js';
import { createAuditAdminRepository } from '../../database/repositories/audit-admin.repository.js';
import { createAuthTokensRepository } from '../../database/repositories/auth-tokens.repository.js';
import { createCatalogAdminRepository } from '../../database/repositories/catalog-admin.repository.js';
import { createCatalogRepository } from '../../database/repositories/catalog.repository.js';
import { createIdempotencyKeysRepository } from '../../database/repositories/idempotency-keys.repository.js';
import { createMembersRepository } from '../../database/repositories/members.repository.js';
import { createOverviewAdminRepository } from '../../database/repositories/overview-admin.repository.js';
import { createRefreshSessionsRepository } from '../../database/repositories/refresh-sessions.repository.js';
import { createSubscriptionsRepository } from '../../database/repositories/subscriptions.repository.js';
import { requirePlatformScope } from '../../domain/platform-scope.js';
import { createTenantsAdminRepository } from '../../database/repositories/tenants-admin.repository.js';
import * as schema from '../../database/schema/index.js';
import { createAccessTokenService } from '../../modules/auth/access-token.js';
import { createAuthService } from '../../modules/auth/auth.service.js';
import { requireTenantScope } from '../../modules/authz/tenant-scope.js';
import { DOMAIN_TABLES, truncateDomainTables } from '../db-helpers.js';

/** Operator output of this script. Plain stdout: the app logger and its redaction are for the server. */
function print(line: string): void {
  process.stdout.write(`${line}\n`);
}

const PERF_DATABASE = 'axor_perf';

function size(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) throw new Error(`${name} must be a positive integer`);
  return value;
}

const SIZES = {
  tenants: size('PERF_TENANTS', 20_000),
  auditRows: size('PERF_AUDIT_ROWS', 300_000),
  sessionUsers: size('PERF_SESSION_USERS', 20_000),
  bigTenantUsers: size('PERF_BIG_TENANT_USERS', 2_000),
  heavySessionRows: size('PERF_HEAVY_SESSION_ROWS', 3_000),
  authTokens: size('PERF_AUTH_TOKENS', 40_000),
  idempotencyKeys: size('PERF_IDEMPOTENCY_KEYS', 40_000),
};

const DAY = 24 * 60 * 60 * 1000;
// Fixed, so two seeds produce the same data and "before" and "after" runs compare like with like.
const NOW = Date.UTC(2026, 10, 29, 12, 0, 0);
const START = NOW - 730 * DAY;

// Well-known rows the bench looks up again (found by email / name, so no state file is needed).
const HEAVY_EMAIL = 'heavy.sessions@perf.test';
const BIG_TENANT_NAME = 'Perf Big Tenant Holding';
const RARE_NAME = 'Zephyrine Quarry Works';

function perfDatabaseUrl(): string {
  if (process.env['NODE_ENV'] === 'production') throw new Error('The bench never runs in production');
  const raw = process.env['DATABASE_URL'];
  if (raw === undefined || raw === '') throw new Error('DATABASE_URL is not set (see .env.example)');
  const url = new URL(raw);
  url.pathname = `/${PERF_DATABASE}`;
  return url.toString();
}

/** Small deterministic generator (mulberry32): the same seed always builds the same dataset. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const EN_FIRST = [
  'Nile', 'Delta', 'Cairo', 'Giza', 'Luxor', 'Aswan', 'Sinai', 'Horus', 'Lotus', 'Pyramid', 'Sphinx',
  'Falcon', 'Oasis', 'Papyrus', 'Scarab', 'Ramses', 'Karnak', 'Siwa', 'Memphis', 'Thebes', 'Rosetta',
  'Fayoum', 'Damietta', 'Mansoura', 'Tanta', 'Zamalek', 'Maadi', 'Heliopolis', 'Nasr', 'Helwan',
];
const EN_SECOND = [
  'Trading', 'Logistics', 'Foods', 'Pharma', 'Textiles', 'Motors', 'Systems', 'Supplies',
  'Contracting', 'Shipping', 'Markets', 'Stores', 'Imports', 'Furniture', 'Plastics', 'Steel', 'Media',
  'Travel', 'Clinics', 'Farms',
];
const EN_LAST = ['Co', 'LLC', 'Group', 'Est', 'International', 'Egypt', 'Partners', 'Brothers'];
const AR_FIRST = ['شركة', 'مؤسسة', 'مجموعة', 'مصنع', 'مكتب'];
const AR_SECOND = [
  'النور', 'الأمل', 'الهدى', 'النيل', 'الدلتا', 'القاهرة', 'الصفا', 'المروة', 'الفجر', 'السلام',
  'الإيمان', 'البركة', 'الرحمة', 'المدينة', 'الحرمين', 'الشروق', 'المستقبل', 'الريان', 'الفتح', 'النصر',
  'الأهرام', 'الجيزة', 'الإسكندرية', 'المنصورة', 'طيبة', 'الواحة', 'الزهراء', 'الياسمين', 'اللوتس', 'الخليج',
];
const AR_LAST = [
  'للتجارة', 'للمقاولات', 'للشحن', 'للأغذية', 'للأدوية', 'للنقل', 'للاستيراد', 'للتوريدات', 'للملابس',
  'للأثاث', 'للسياحة', 'للدعاية', 'للبرمجيات', 'للحديد', 'للبلاستيك', 'للزراعة',
];
const AUDIT_ACTIONS: Array<[string, number]> = [
  ['auth.login', 45],
  ['auth.logout', 15],
  ['auth.login_failed', 10],
  ['member.role_changed', 6],
  ['member.disabled', 4],
  ['subscription.trial_started', 6],
  ['subscription.expired', 6],
  ['subscription.activated', 4],
  ['plan.updated', 2],
  ['tenant.suspended', 2],
];

function pick<T>(rand: () => number, items: readonly T[]): T {
  return items[Math.floor(rand() * items.length)]!;
}

function companyName(rand: () => number): string {
  if (rand() < 0.5) return `${pick(rand, AR_FIRST)} ${pick(rand, AR_SECOND)} ${pick(rand, AR_LAST)}`;
  return `${pick(rand, EN_FIRST)} ${pick(rand, EN_SECOND)} ${pick(rand, EN_LAST)}`;
}

const hash = (value: string): string => createHash('sha256').update(value).digest('hex');

type Db = Database['db'];

/** Inserts `total` generated rows in batches, so memory stays flat however big the table is. */
async function insertGenerated<Row>(
  total: number,
  batchSize: number,
  make: (index: number) => Row,
  insert: (rows: Row[]) => Promise<unknown>,
): Promise<void> {
  for (let start = 0; start < total; start += batchSize) {
    const rows: Row[] = [];
    for (let i = start; i < Math.min(start + batchSize, total); i += 1) rows.push(make(i));
    await insert(rows);
  }
}

async function seed(db: Db, pool: mysql.Pool): Promise<void> {
  const rand = random(20261129);
  const started = Date.now();
  const step = (label: string) => print(`  ${label} (${((Date.now() - started) / 1000).toFixed(1)} s)`);

  await truncateDomainTables(db);

  // ---- Catalog: 3 products, 4 activities each, 4 plans each, 3 versions per plan ----------
  const productIds = [uuidv7(START), uuidv7(START), uuidv7(START)];
  const productCodes = ['stark', 'caprina', 'orbit'];
  await db.insert(schema.products).values(
    productIds.map((id, i) => ({
      id,
      code: productCodes[i]!,
      name: productCodes[i]!.toUpperCase(),
      status: 'available' as const,
    })),
  );
  const planIds: string[][] = [];
  for (const [p, productId] of productIds.entries()) {
    const activityIds = Array.from({ length: 4 }, () => uuidv7(START));
    await db.insert(schema.businessActivities).values(
      activityIds.map((id, i) => ({ id, productId, code: `activity-${i}`, name: `Activity ${i}` })),
    );
    const ids: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      const planId = uuidv7(START);
      const versionIds = [uuidv7(START), uuidv7(START), uuidv7(START)];
      await db.insert(schema.plans).values({
        id: planId,
        productId,
        activityId: i === 0 ? null : activityIds[i]!,
        code: `plan-${i}`,
        currentVersionId: versionIds[2]!,
      });
      await db.insert(schema.planVersions).values(
        versionIds.map((id, v) => ({
          id,
          planId,
          version: v + 1,
          priceMinor: (i + 1) * 10_000 + v * 500,
          currency: 'EGP',
          billingPeriod: 'monthly' as const,
          trialDays: 14,
          limits: { users: (i + 1) * 5 + p },
          features: { reports: true },
        })),
      );
      ids.push(planId);
    }
    planIds.push(ids);
  }
  step('catalog');

  // ---- Companies --------------------------------------------------------------------------
  const tenantIds: string[] = [];
  const tenantCreated: number[] = [];
  await insertGenerated(
    SIZES.tenants,
    1000,
    (i) => {
      const createdAt = START + Math.floor((i / SIZES.tenants) * 700 * DAY);
      const id = uuidv7(createdAt);
      tenantIds.push(id);
      tenantCreated.push(createdAt);
      const roll = rand();
      const status = roll < 0.9 ? ('active' as const) : roll < 0.97 ? ('suspended' as const) : ('closed' as const);
      const name = i === 0 ? BIG_TENANT_NAME : i === Math.floor(SIZES.tenants / 3) ? RARE_NAME : companyName(rand);
      return {
        id,
        name,
        status: i === 0 ? ('active' as const) : status,
        closedAt: status === 'closed' && i !== 0 ? new Date(createdAt + 30 * DAY) : null,
        createdAt: new Date(createdAt),
        updatedAt: new Date(createdAt),
      };
    },
    (rows) => db.insert(schema.tenants).values(rows),
  );
  step(`tenants: ${SIZES.tenants}`);

  // ---- Users: one owner per company, 0-4 more people, one big company, a few staff --------
  const ownerIds: string[] = [];
  let userCount = 0;
  type UserRow = typeof schema.users.$inferInsert;
  let pending: UserRow[] = [];
  const flushUsers = async (force: boolean) => {
    if (pending.length >= 1000 || (force && pending.length > 0)) {
      await db.insert(schema.users).values(pending);
      userCount += pending.length;
      pending = [];
    }
  };
  for (let i = 0; i < SIZES.tenants; i += 1) {
    const createdAt = tenantCreated[i]!;
    const ownerId = uuidv7(createdAt);
    ownerIds.push(ownerId);
    pending.push({
      id: ownerId,
      email: i === 1 ? HEAVY_EMAIL : `owner-${i}@perf.test`,
      fullName: `Owner ${i}`,
      tenantId: tenantIds[i]!,
      tenantRole: 'owner',
      emailVerifiedAt: new Date(createdAt),
      createdAt: new Date(createdAt),
      updatedAt: new Date(createdAt),
    });
    const extra = i === 0 ? SIZES.bigTenantUsers : Math.floor(rand() * 5);
    for (let m = 0; m < extra; m += 1) {
      const at = createdAt + (m + 1) * 60_000;
      pending.push({
        id: uuidv7(at),
        email: `member-${i}-${m}@perf.test`,
        tenantId: tenantIds[i]!,
        tenantRole: m % 9 === 0 ? 'admin' : m % 4 === 0 ? 'read_only' : 'member',
        status: m % 11 === 0 ? 'disabled' : m % 13 === 0 ? 'invited' : 'active',
        createdAt: new Date(at),
        updatedAt: new Date(at),
      });
      await flushUsers(false);
    }
    await flushUsers(false);
  }
  for (const [i, role] of (['owner', 'admin', 'support'] as const).entries()) {
    pending.push({ id: uuidv7(START), email: `staff-${i}@perf.test`, platformRole: role });
  }
  await flushUsers(true);
  step(`users: ${userCount}`);

  // ---- Subscriptions (every company has the first product, 30% a second) and their history -
  const statuses = ['trialing', 'active', 'active', 'active', 'past_due', 'canceled', 'expired'] as const;
  type SubRow = typeof schema.subscriptions.$inferInsert;
  type EventRow = typeof schema.subscriptionEvents.$inferInsert;
  let subs: SubRow[] = [];
  let events: EventRow[] = [];
  let subCount = 0;
  let eventCount = 0;
  const flushSubs = async (force: boolean) => {
    if (subs.length >= 500 || (force && subs.length > 0)) {
      await db.insert(schema.subscriptions).values(subs);
      await db.insert(schema.subscriptionEvents).values(events);
      subCount += subs.length;
      eventCount += events.length;
      subs = [];
      events = [];
    }
  };
  for (let i = 0; i < SIZES.tenants; i += 1) {
    const products = rand() < 0.3 ? [0, 1] : [0];
    for (const p of products) {
      const createdAt = tenantCreated[i]! + (p + 1) * 3_600_000;
      const id = uuidv7(createdAt);
      const status = pick(rand, statuses);
      const trialEnd = createdAt + 14 * DAY;
      subs.push({
        id,
        tenantId: tenantIds[i]!,
        productId: productIds[p]!,
        planId: pick(rand, planIds[p]!),
        status,
        trialEndsAt: status === 'trialing' ? new Date(NOW + Math.floor(rand() * 20 - 5) * DAY) : new Date(trialEnd),
        currentPeriodEnd:
          status === 'trialing'
            ? new Date(NOW + Math.floor(rand() * 20 - 5) * DAY)
            : new Date(NOW + Math.floor(rand() * 60 - 10) * DAY),
        canceledAt: status === 'canceled' ? new Date(trialEnd + DAY) : null,
        createdAt: new Date(createdAt),
        updatedAt: new Date(createdAt),
      });
      for (const [e, type] of ['trial.started', 'subscription.activated', 'subscription.renewed'].entries()) {
        events.push({
          id: uuidv7(createdAt + e * DAY),
          subscriptionId: id,
          tenantId: tenantIds[i]!,
          type,
          fromStatus: e === 0 ? null : 'trialing',
          toStatus: e === 0 ? 'trialing' : 'active',
          actorUserId: e === 0 ? ownerIds[i]! : null,
          createdAt: new Date(createdAt + e * DAY),
        });
      }
    }
    await flushSubs(false);
  }
  await flushSubs(true);
  step(`subscriptions: ${subCount}, subscription_events: ${eventCount}`);

  // ---- Audit trail: skewed towards sign-ins and towards a minority of busy companies ------
  const actionTable = AUDIT_ACTIONS.flatMap(([action, weight]) => Array.from({ length: weight }, () => action));
  await insertGenerated(
    SIZES.auditRows,
    1000,
    (i) => {
      const createdAt = START + Math.floor((i / SIZES.auditRows) * 729 * DAY);
      // A fifth of the rows belong to the first 1% of companies (busy tenants), the rest are spread.
      const t = rand() < 0.2 ? Math.floor(rand() * Math.max(1, SIZES.tenants / 100)) : Math.floor(rand() * SIZES.tenants);
      const action = pick(rand, actionTable);
      return {
        id: uuidv7(createdAt),
        tenantId: tenantIds[t]!,
        actorUserId: ownerIds[t]!,
        action,
        targetType: action.startsWith('auth.') ? null : 'user',
        targetId: action.startsWith('auth.') ? null : ownerIds[t]!,
        metadata: { ip: `10.${t % 250}.${i % 250}.7`, userAgent: 'Mozilla/5.0 (perf seed)' },
        requestId: `req-${i}`,
        createdAt: new Date(createdAt),
      };
    },
    (rows) => db.insert(schema.auditLogs).values(rows),
  );
  step(`audit_logs: ${SIZES.auditRows}`);

  // ---- Refresh sessions: every rotation leaves a revoked row behind until it expires ------
  type SessionRow = typeof schema.refreshSessions.$inferInsert;
  let sessions: SessionRow[] = [];
  let sessionCount = 0;
  const flushSessions = async (force: boolean) => {
    if (sessions.length >= 1000 || (force && sessions.length > 0)) {
      await db.insert(schema.refreshSessions).values(sessions);
      sessionCount += sessions.length;
      sessions = [];
    }
  };
  const family = async (userId: string, rows: number, lastUsed: number, live: boolean) => {
    const familyId = uuidv7(lastUsed - rows * 900_000);
    for (let r = 0; r < rows; r += 1) {
      const createdAt = lastUsed - (rows - 1 - r) * 900_000;
      const last = r === rows - 1;
      sessions.push({
        id: uuidv7(createdAt),
        userId,
        familyId,
        tokenHash: hash(`${familyId}:${r}`),
        expiresAt: new Date(createdAt + 30 * DAY),
        revokedAt: last && live ? null : new Date(createdAt + 900_000),
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (perf seed)',
        createdAt: new Date(createdAt),
      });
      await flushSessions(false);
    }
  };
  // The heavy user: a person who keeps the app open on five devices (one rotation every 15 minutes).
  const heavyUserId = ownerIds[1]!;
  for (let device = 0; device < 5; device += 1) {
    await family(heavyUserId, Math.floor(SIZES.heavySessionRows / 5), NOW - device * 60_000, true);
  }
  for (let i = 2; i < Math.min(SIZES.sessionUsers, SIZES.tenants); i += 1) {
    const roll = rand();
    // 70% a live session with a few rotations, 20% signed out, 10% long expired (purge candidates).
    if (roll < 0.7) await family(ownerIds[i]!, 2 + Math.floor(rand() * 8), NOW - Math.floor(rand() * 5 * DAY), true);
    else if (roll < 0.9) await family(ownerIds[i]!, 1 + Math.floor(rand() * 6), NOW - Math.floor(rand() * 20 * DAY), false);
    else await family(ownerIds[i]!, 1 + Math.floor(rand() * 6), NOW - (40 + Math.floor(rand() * 30)) * DAY, false);
  }
  await flushSessions(true);
  step(`refresh_sessions: ${sessionCount}`);

  // ---- Email tokens: most are used or expired, a few are live ------------------------------
  await insertGenerated(
    SIZES.authTokens,
    1000,
    (i) => {
      const createdAt = NOW - Math.floor(rand() * 10 * DAY);
      const purpose = i % 3 === 0 ? ('email_verify' as const) : ('password_reset' as const);
      const ttl = purpose === 'email_verify' ? DAY : 30 * 60_000;
      const owner = Math.floor(rand() * SIZES.tenants);
      return {
        id: uuidv7(createdAt),
        userId: ownerIds[owner]!,
        purpose,
        tokenHash: hash(`auth-token:${i}`),
        email: owner === 1 ? HEAVY_EMAIL : `owner-${owner}@perf.test`,
        expiresAt: new Date(createdAt + ttl),
        usedAt: rand() < 0.6 ? new Date(createdAt + 60_000) : null,
        createdAt: new Date(createdAt),
      };
    },
    (rows) => db.insert(schema.authTokens).values(rows),
  );
  step(`auth_tokens: ${SIZES.authTokens}`);

  // ---- Idempotency keys: a day of retention, half of them already past it -----------------
  await insertGenerated(
    SIZES.idempotencyKeys,
    1000,
    (i) => {
      const createdAt = NOW - Math.floor(rand() * 2 * DAY);
      return {
        id: uuidv7(createdAt),
        actorUserId: ownerIds[Math.floor(rand() * SIZES.tenants)]!,
        key: `key-${i}`,
        requestHash: hash(`request:${i}`),
        state: 'done',
        responseStatus: 200,
        responseBody: { data: { ok: true, n: i } },
        expiresAt: new Date(createdAt + DAY),
        createdAt: new Date(createdAt),
      };
    },
    (rows) => db.insert(schema.idempotencyKeys).values(rows),
  );
  step(`idempotency_keys: ${SIZES.idempotencyKeys}`);

  // Fresh statistics, so the optimizer plans for what was just inserted.
  await pool.query(`ANALYZE TABLE ${DOMAIN_TABLES.map((table) => `\`${table}\``).join(', ')}`);
  step('analyze');
}

// ---- Bench -------------------------------------------------------------------------------------

interface Captured {
  sql: string;
  params: unknown[];
}

interface Result {
  scenario: string;
  statements: number;
  rowsRead: number;
  medianMs: number;
  maxMs: number;
  plan: string[];
}

class Rollback extends Error {}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

async function bench(db: Db, pool: mysql.Pool, captured: Captured[], options: { explain: boolean }): Promise<Result[]> {
  const clock = () => new Date(NOW);
  const one = async <T>(rows: Promise<T[]>, what: string): Promise<T> => {
    const [row] = await rows;
    if (row === undefined) throw new Error(`Seed data is missing (${what}). Run perf:seed first.`);
    return row;
  };
  const heavy = await one(
    db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, HEAVY_EMAIL)).limit(1),
    'heavy user',
  );
  const big = await one(
    db.select({ id: schema.tenants.id }).from(schema.tenants).where(eq(schema.tenants.name, BIG_TENANT_NAME)).limit(1),
    'big tenant',
  );
  const someOwner = await one(
    db
      .select({ id: schema.users.id, tenantId: schema.users.tenantId })
      .from(schema.users)
      .where(eq(schema.users.email, `owner-${Math.floor(SIZES.tenants / 2)}@perf.test`))
      .limit(1),
    'an owner',
  );
  const someTenantId = someOwner.tenantId ?? '';
  const bigScope = requireTenantScope({ kind: 'tenant', userId: heavy.id, tenantId: big.id, role: 'owner' });
  const someScope = requireTenantScope({ kind: 'tenant', userId: someOwner.id, tenantId: someTenantId, role: 'owner' });

  const audit = createAuditAdminRepository(db);
  const tenants = createTenantsAdminRepository(db);
  const staffScope = requirePlatformScope({ kind: 'platform', userId: someOwner.id, role: 'owner' }, 'platform:tenants:read');
  const subscriptions = createSubscriptionsRepository(db, { now: clock });
  const members = createMembersRepository(db, clock);
  const overview = createOverviewAdminRepository(db, { now: clock });
  const catalog = createCatalogRepository(db);
  const catalogAdmin = createCatalogAdminRepository(db);
  const accessTokens = createAccessTokenService({
    // Generated per run: the benchmark only needs a valid signing key, never a fixed one.
    secret: randomBytes(48).toString('base64url'),
    ttlSeconds: 900,
    issuer: 'axor-api',
    audience: 'axor-web',
  });
  const auth = createAuthService({ db, accessTokens, refreshTtlDays: 30, clock });
  const heavyAccess = await accessTokens.sign(heavy.id);

  /** Runs `write` against a transaction that is always rolled back: the data never changes. */
  const rolledBack = (write: (tx: Db) => Promise<unknown>) => async () => {
    try {
      await db.transaction(async (tx) => {
        await write(tx as unknown as Db);
        throw new Rollback();
      });
    } catch (error) {
      if (!(error instanceof Rollback)) throw error;
    }
  };

  const page = { limit: 50, offset: 0 };
  const deepAudit = Math.min(100_000, Math.floor(SIZES.auditRows * 0.6));
  const deepTenants = Math.floor(SIZES.tenants * 0.8);
  const scenarios: Array<[string, () => Promise<unknown>]> = [
    ['audit: first page', () => audit.list(page)],
    ['audit: first page, one action', () => audit.list({ ...page, action: 'member.disabled' })],
    ['audit: first page, one company', () => audit.list({ ...page, tenantId: someTenantId })],
    ['audit: first page, one actor', () => audit.list({ ...page, actorUserId: someOwner.id })],
    [`audit: page at offset ${deepAudit}`, () => audit.list({ limit: 50, offset: deepAudit })],
    ['audit: one action, page at offset 5000', () => audit.list({ limit: 50, offset: 5000, action: 'auth.login' })],
    ['companies: first page', () => tenants.list(staffScope, page)],
    ['companies: first page, suspended', () => tenants.list(staffScope, { ...page, status: 'suspended' })],
    [`companies: page at offset ${deepTenants}`, () => tenants.list(staffScope, { limit: 50, offset: deepTenants })],
    ['companies: search, rare word ("Zephyrine")', () => tenants.list(staffScope, { ...page, search: 'Zephyrine' })],
    ['companies: search, common word ("Trading")', () => tenants.list(staffScope, { ...page, search: 'Trading' })],
    ['companies: search, Arabic word ("للمقاولات")', () => tenants.list(staffScope, { ...page, search: 'للمقاولات' })],
    ['companies: search, two words ("Nile Pharma")', () => tenants.list(staffScope, { ...page, search: 'Nile Pharma' })],
    ['companies: search, no match ("qqqzzz")', () => tenants.list(staffScope, { ...page, search: 'qqqzzz' })],
    ['companies: search, no match + status', () => tenants.list(staffScope, { ...page, search: 'qqqzzz', status: 'closed' })],
    ['companies: search, 2 letters no match ("zq")', () => tenants.list(staffScope, { ...page, search: 'zq' })],
    ['subscriptions: first page', () => subscriptions.adminList(page)],
    ['subscriptions: first page, active', () => subscriptions.adminList({ ...page, status: 'active' })],
    [`subscriptions: page at offset ${deepTenants}`, () => subscriptions.adminList({ limit: 50, offset: deepTenants })],
    ['subscriptions: of one company', () => subscriptions.listForTenant(someScope)],
    ['subscriptions: expiry sweep (rolled back)', rolledBack((tx) => createSubscriptionsRepository(tx, { now: clock }).expireDue())],
    ['members: first page of the big company', () => members.list(bigScope, page)],
    ['members: last page of the big company', () => members.list(bigScope, { limit: 50, offset: SIZES.bigTenantUsers - 50 })],
    ['members: seat usage of the big company', () => members.seatUsage(bigScope)],
    ['overview: platform counters', () => overview.summary()],
    ['catalog: public products', () => catalog.listProducts()],
    ['catalog: public plans of a product', () => catalog.listPlans('stark')],
    ['catalog: admin page', () => catalogAdmin.listCatalog(page)],
    ['auth: resolve the bearer token (every request)', () => auth.authenticate(heavyAccess.token)],
    ['sessions: my sessions (heavy user)', () => auth.listSessions(heavy.id, null)],
    ['sessions: my sessions (ordinary user)', () => auth.listSessions(someOwner.id, null)],
    [
      'sessions: revoke all of the heavy user (rolled back)',
      rolledBack((tx) => createRefreshSessionsRepository(tx).revokeAllForUser(heavy.id, clock())),
    ],
    [
      'sessions: purge expired, one batch (rolled back)',
      rolledBack((tx) => createRefreshSessionsRepository(tx).purgeExpired(new Date(NOW - 7 * DAY), 1000)),
    ],
    [
      'email tokens: purge, one batch (rolled back)',
      rolledBack((tx) => createAuthTokensRepository(tx).purgeExpired(new Date(NOW - DAY), 1000)),
    ],
    [
      'email tokens: issue for a user (rolled back)',
      rolledBack((tx) =>
        createAuthTokensRepository(tx).issue(
          {
            userId: someOwner.id,
            purpose: 'password_reset',
            tokenHash: hash('bench-issue'),
            email: 'bench@perf.test',
            expiresAt: new Date(NOW + 1_800_000),
          },
          clock(),
        ),
      ),
    ],
    [
      'idempotency keys: purge, one batch (rolled back)',
      rolledBack((tx) => createIdempotencyKeysRepository(tx).purgeExpired(clock(), 1000)),
    ],
  ];

  // One connection in the pool: the session counters below are read on the connection that ran the work.
  const rowsRead = async (): Promise<number> => {
    const [rows] = await pool.query<RowDataPacket[]>("SHOW SESSION STATUS LIKE 'Handler_read%'");
    return rows.reduce((sum, row) => sum + Number(row['Value']), 0);
  };

  const results: Result[] = [];
  for (const [scenario, run] of scenarios) {
    await run(); // warm the buffer pool: the numbers are for a warm cache
    captured.length = 0;
    const before = await rowsRead();
    await run();
    const read = (await rowsRead()) - before;
    const sent = captured.filter((query) => !/^\s*show\b/i.test(query.sql));
    const statements = sent.length;
    const timings: number[] = [];
    for (let i = 0; i < 9; i += 1) {
      const startedAt = performance.now();
      await run();
      timings.push(performance.now() - startedAt);
    }
    const plan: string[] = [];
    for (const query of sent) {
      if (!/^\s*(select|update|delete)\b/i.test(query.sql)) continue;
      const [rows] = await pool.query<RowDataPacket[]>(`EXPLAIN ${query.sql}`, query.params);
      plan.push(
        rows
          .map((r) => `${r['table']}: ${r['type']} key=${r['key']} rows=${r['rows']} ${r['Extra'] ?? ''}`.trim())
          .join(' | '),
      );
    }
    results.push({
      scenario,
      statements,
      rowsRead: read,
      medianMs: Number(median(timings).toFixed(2)),
      maxMs: Number(Math.max(...timings).toFixed(2)),
      plan,
    });
    print(
      `${scenario.padEnd(58)} ${String(statements).padStart(3)} stmt ${String(read).padStart(8)} rows ` +
        `${median(timings).toFixed(2).padStart(9)} ms (max ${Math.max(...timings).toFixed(2)})`,
    );
    if (options.explain) for (const line of plan) print(`      ${line}`);
  }
  await auth.drain();
  return results;
}

function argument(name: string): string | undefined {
  const prefix = `--${name}=`;
  return process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

async function main(): Promise<void> {
  const command = process.argv[2];
  if (command !== 'seed' && command !== 'bench') {
    process.stderr.write('Usage: db-bench.ts seed | bench [--label=name] [--out=file.json] [--explain]\n');
    process.exit(1);
  }
  const url = perfDatabaseUrl();
  await runMigrations(url);
  const captured: Captured[] = [];
  const pool = mysql.createPool({ uri: url, connectionLimit: 1, timezone: 'Z' });
  await pool.query("SET SESSION time_zone = '+00:00'");
  const db = drizzle({
    client: pool,
    logger: { logQuery: (sql, params) => captured.push({ sql, params }) },
  });
  try {
    if (command === 'seed') {
      print(`Seeding ${PERF_DATABASE}: ${JSON.stringify(SIZES)}`);
      await seed(db, pool);
    } else {
      const results = await bench(db, pool, captured, { explain: process.argv.includes('--explain') });
      const [counts] = await pool.query<RowDataPacket[]>(
        'SELECT table_name AS name, table_rows AS approx_rows, ROUND((data_length + index_length) / 1048576, 1) AS mb ' +
          'FROM information_schema.tables WHERE table_schema = ? ORDER BY table_name',
        [PERF_DATABASE],
      );
      const out = argument('out');
      if (out !== undefined) {
        writeFileSync(
          out,
          `${JSON.stringify({ label: argument('label') ?? '', sizes: SIZES, tables: counts, results }, null, 2)}\n`,
          'utf8',
        );
        print(`Report written to ${out}`);
      }
    }
  } finally {
    await pool.end();
  }
}

await main();
