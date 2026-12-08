/**
 * Seed for the "hundreds of companies x hundreds of users" load scenario
 * (docs/performance/load-500x300.md). A SECOND profile next to the 20,000-small-companies one of
 * `perf:seed`: it writes to its own scratch database, `axor_load`, and never touches `axor_perf`.
 *
 *   pnpm --filter backend load500:seed
 *
 * What it builds (defaults; sizes come from the environment, see SIZES):
 *   - 500 companies, about 150,000 users: three very large ones (2,000 people each), one of exactly
 *     300 (the "busy company" of the scenarios), the rest between 150 and 430.
 *   - Roles: one owner per company, about 3% admins, 12% read-only, the rest members.
 *     Status: 92% active, 5% disabled, 3% invited (no password).
 *   - Every company has a STARK subscription: about 25% trialing and 65% active with end dates
 *     spread over the next 60 days, 10% overdue (the end date passed 1 to 20 days ago and the
 *     status has not caught up, or is past_due). 30% also have a second product.
 *     The plan of each company is the smallest whose seat limit holds its people.
 *   - Audit rows (3 per user), refresh sessions (60% of active users, 1 to 4 rotations each) and
 *     subscription history in proportion.
 *   - Five platform staff.
 *
 * Passwords: 150,000 real Argon2id hashes would take the better part of an hour here, so a pool of
 * FOUR real hashes (four salts of one random password that is thrown away) is reused across all
 * active users: the column holds real hashes of real length, but nobody can sign in with them. The
 * load test sets a password of its own on the accounts it signs in with (see load-500x300.ts).
 *
 * Dates are relative to the moment of seeding, because the server under test uses the real clock.
 * Everything else is deterministic (fixed random seed).
 *
 * Safety: the database name is forced to `axor_load` whatever DATABASE_URL says, and the script
 * refuses to run with NODE_ENV=production. The database must exist and the application user needs
 * rights on it (once, as a database admin):
 *
 *   CREATE DATABASE axor_load CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
 *   GRANT ALL PRIVILEGES ON axor_load.* TO '<app user>'@'<host>';
 */
import { createHash, randomBytes } from 'node:crypto';
import { drizzle } from 'drizzle-orm/mysql2';
import mysql, { type RowDataPacket } from 'mysql2/promise';
import { uuidv7 } from '../../common/id.js';
import { runMigrations } from '../../database/migrate.js';
import * as schema from '../../database/schema/index.js';
import { hashPassword } from '../../modules/auth/password.js';
import { truncateDomainTables } from '../db-helpers.js';

export const LOAD_DATABASE = 'axor_load';
/** The company the "one busy company" scenario uses: exactly `busyCompanyUsers` people. */
export const BUSY_COMPANY_INDEX = 3;
export const companyDomain = (index: number): string => `c${index}.load.test`;

const print = (line: string): void => void process.stdout.write(`${line}\n`);

function size(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) throw new Error(`${name} must be a whole number`);
  return value;
}

const SIZES = {
  companies: size('LOAD_COMPANIES', 500),
  bigCompanies: size('LOAD_BIG_COMPANIES', 3),
  bigCompanyUsers: size('LOAD_BIG_COMPANY_USERS', 2_000),
  busyCompanyUsers: size('LOAD_BUSY_COMPANY_USERS', 300),
  minUsers: size('LOAD_MIN_USERS', 150),
  maxUsers: size('LOAD_MAX_USERS', 430),
  auditPerUser: size('LOAD_AUDIT_PER_USER', 3),
};

export function loadDatabaseUrl(): string {
  if (process.env['NODE_ENV'] === 'production') throw new Error('The load seed never runs in production');
  const raw = process.env['DATABASE_URL'];
  if (raw === undefined || raw === '') throw new Error('DATABASE_URL is not set (see .env.example)');
  const url = new URL(raw);
  url.pathname = `/${LOAD_DATABASE}`;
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

const DAY = 24 * 60 * 60 * 1000;
const AR = ['النور', 'الأمل', 'النيل', 'الدلتا', 'الصفا', 'الفجر', 'السلام', 'البركة', 'الشروق', 'المستقبل', 'الريان', 'النصر', 'الأهرام', 'طيبة', 'الواحة'];
const AR_KIND = ['للشحن', 'للنقل', 'للتوصيل', 'للتجارة', 'للتوريدات', 'للاستيراد', 'للخدمات اللوجستية'];
const EN = ['Nile', 'Delta', 'Cairo', 'Giza', 'Luxor', 'Aswan', 'Sinai', 'Horus', 'Lotus', 'Falcon', 'Oasis', 'Karnak', 'Memphis', 'Rosetta', 'Maadi'];
const EN_KIND = ['Shipping', 'Logistics', 'Express', 'Freight', 'Couriers', 'Cargo', 'Trading'];
const CITIES = ['القاهرة', 'الجيزة', 'الإسكندرية', 'المنصورة', 'طنطا', 'أسيوط', 'بورسعيد', null];
const AUDIT_ACTIONS: Array<[string, number]> = [
  ['auth.login', 55],
  ['auth.logout', 15],
  ['auth.login_failed', 10],
  ['member.role_changed', 5],
  ['member.disabled', 4],
  ['member.enabled', 3],
  ['tenant.profile_updated', 2],
  ['subscription.trial_started', 3],
  ['subscription.activated', 3],
];
const pick = <T>(rand: () => number, items: readonly T[]): T => items[Math.floor(rand() * items.length)]!;
const sha = (value: string): string => createHash('sha256').update(value).digest('hex');

async function batched<Row>(rows: Row[], insert: (chunk: Row[]) => Promise<unknown>, chunkSize = 1000): Promise<void> {
  for (let start = 0; start < rows.length; start += chunkSize) await insert(rows.slice(start, start + chunkSize));
}

async function main(): Promise<void> {
  const url = loadDatabaseUrl();
  await runMigrations(url);
  const pool = mysql.createPool({ uri: url, connectionLimit: 2, timezone: 'Z' });
  const db = drizzle({ client: pool });
  const rand = random(500300);
  const started = Date.now();
  const NOW = Date.now();
  const START = NOW - 540 * DAY;
  const step = (label: string) => print(`  ${label} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
  try {
    await truncateDomainTables(db);

    // ---- Catalog: STARK with four plans by seat limit, and a second product -------------------
    const products = [
      { id: uuidv7(START), code: 'stark', name: 'STARK' },
      { id: uuidv7(START), code: 'caprina', name: 'CAPRINA' },
    ];
    await db.insert(schema.products).values(products.map((product) => ({ ...product, status: 'available' as const })));
    // [code, seat limit (null = unlimited), monthly price in piastres]
    const planDefs: Array<[string, number | null, number]> = [
      ['team', 200, 250_000],
      ['business', 500, 600_000],
      ['corporate', 2_500, 2_000_000],
      ['enterprise', null, 4_500_000],
    ];
    const plans: Array<Array<{ id: string; seats: number | null }>> = [];
    for (const product of products) {
      const forProduct: Array<{ id: string; seats: number | null }> = [];
      for (const [code, seats, price] of planDefs) {
        const planId = uuidv7(START);
        const versionIds = [uuidv7(START), uuidv7(START)];
        await db.insert(schema.plans).values({ id: planId, productId: product.id, activityId: null, code, currentVersionId: versionIds[1]! });
        await db.insert(schema.planVersions).values(
          versionIds.map((id, v) => ({
            id,
            planId,
            version: v + 1,
            priceMinor: price + v * 10_000,
            currency: 'EGP',
            billingPeriod: 'monthly' as const,
            trialDays: 14,
            limits: { users: seats },
            features: { reports: true },
          })),
        );
        forProduct.push({ id: planId, seats });
      }
      plans.push(forProduct);
    }
    step('catalog');

    // ---- Companies ----------------------------------------------------------------------------
    const tenantIds: string[] = [];
    const tenantCreated: number[] = [];
    const tenantSizes: number[] = [];
    const tenantRows: Array<typeof schema.tenants.$inferInsert> = [];
    for (let i = 0; i < SIZES.companies; i += 1) {
      const createdAt = START + Math.floor((i / SIZES.companies) * 500 * DAY);
      const id = uuidv7(createdAt);
      tenantIds.push(id);
      tenantCreated.push(createdAt);
      tenantSizes.push(
        i < SIZES.bigCompanies
          ? SIZES.bigCompanyUsers
          : i === BUSY_COMPANY_INDEX
            ? SIZES.busyCompanyUsers
            : SIZES.minUsers + Math.floor(rand() * (SIZES.maxUsers - SIZES.minUsers + 1)),
      );
      const arabic = rand() < 0.6;
      const name = arabic ? `شركة ${pick(rand, AR)} ${pick(rand, AR_KIND)} ${i}` : `${pick(rand, EN)} ${pick(rand, EN_KIND)} ${i}`;
      const suspended = i > BUSY_COMPANY_INDEX && rand() < 0.02;
      tenantRows.push({
        id,
        name,
        status: suspended ? 'suspended' : 'active',
        contactEmail: rand() < 0.8 ? `info@${companyDomain(i)}` : null,
        contactPhone: rand() < 0.7 ? `+2010${String(10_000_000 + i).slice(-8)}` : null,
        city: pick(rand, CITIES),
        createdAt: new Date(createdAt),
        updatedAt: new Date(createdAt),
      });
    }
    await batched(tenantRows, (chunk) => db.insert(schema.tenants).values(chunk));
    step(`tenants: ${tenantRows.length}`);

    // ---- Users --------------------------------------------------------------------------------
    const throwaway = randomBytes(24).toString('base64url');
    const hashPool = await Promise.all([0, 1, 2, 3].map(() => hashPassword(throwaway)));
    type UserRow = typeof schema.users.$inferInsert;
    const ownerIds: string[] = [];
    // A sample of active users per company, for audit actors and sessions (ids only, bounded).
    const activeUsers: string[][] = [];
    let userCount = 0;
    let pending: UserRow[] = [];
    const flushUsers = async (force: boolean) => {
      if (pending.length >= 1000 || (force && pending.length > 0)) {
        await db.insert(schema.users).values(pending);
        userCount += pending.length;
        pending = [];
      }
    };
    for (let i = 0; i < SIZES.companies; i += 1) {
      const createdAt = tenantCreated[i]!;
      const active: string[] = [];
      for (let m = 0; m < tenantSizes[i]!; m += 1) {
        // People join over the first year of the company, a few a day.
        const at = createdAt + m * Math.floor((300 * DAY) / tenantSizes[i]!);
        const id = uuidv7(at);
        const roll = rand();
        const owner = m === 0;
        const status = owner || roll < 0.92 ? 'active' : roll < 0.97 ? 'disabled' : 'invited';
        const roleRoll = rand();
        const tenantRole = owner ? 'owner' : roleRoll < 0.03 ? 'admin' : roleRoll < 0.15 ? 'read_only' : 'member';
        if (owner) ownerIds.push(id);
        if (status === 'active') active.push(id);
        pending.push({
          id,
          email: owner ? `owner@${companyDomain(i)}` : `u${m}@${companyDomain(i)}`,
          fullName: rand() < 0.7 ? `${pick(rand, EN)} ${m}` : null,
          passwordHash: status === 'invited' ? null : hashPool[m % hashPool.length]!,
          status,
          tenantId: tenantIds[i]!,
          tenantRole,
          emailVerifiedAt: status !== 'invited' && rand() < 0.8 ? new Date(at + DAY) : null,
          createdAt: new Date(at),
          updatedAt: new Date(at),
        });
        await flushUsers(false);
      }
      activeUsers.push(active);
    }
    for (const [i, role] of (['owner', 'admin', 'admin', 'support', 'support'] as const).entries()) {
      pending.push({ id: uuidv7(START), email: `staff-${i}@load.test`, platformRole: role, passwordHash: hashPool[0]! });
    }
    await flushUsers(true);
    step(`users: ${userCount}`);

    // ---- Subscriptions and their history ------------------------------------------------------
    type SubRow = typeof schema.subscriptions.$inferInsert;
    type EventRow = typeof schema.subscriptionEvents.$inferInsert;
    const subs: SubRow[] = [];
    const events: EventRow[] = [];
    for (let i = 0; i < SIZES.companies; i += 1) {
      for (const p of rand() < 0.3 ? [0, 1] : [0]) {
        const createdAt = tenantCreated[i]! + (p + 1) * 3_600_000;
        const id = uuidv7(createdAt);
        const roll = rand();
        // The first four companies (the big ones and the busy one) are always in good standing.
        const kind = i <= BUSY_COMPANY_INDEX ? 'active' : roll < 0.25 ? 'trialing' : roll < 0.9 ? 'active' : 'overdue';
        const end =
          kind === 'overdue'
            ? NOW - (1 + Math.floor(rand() * 20)) * DAY
            : NOW + (1 + Math.floor(rand() * (kind === 'trialing' ? 14 : 60))) * DAY + Math.floor(rand() * DAY);
        const status = kind === 'trialing' ? 'trialing' : kind === 'overdue' && rand() < 0.5 ? 'past_due' : 'active';
        const fitting = plans[p]!.find((plan) => plan.seats === null || plan.seats >= tenantSizes[i]!) ?? plans[p]!.at(-1)!;
        subs.push({
          id,
          tenantId: tenantIds[i]!,
          productId: products[p]!.id,
          planId: fitting.id,
          status,
          trialEndsAt: status === 'trialing' ? new Date(end) : new Date(createdAt + 14 * DAY),
          currentPeriodEnd: new Date(end),
          createdAt: new Date(createdAt),
          updatedAt: new Date(createdAt),
        });
        const history = status === 'trialing' ? ['trial.started'] : ['trial.started', 'subscription.activated', 'subscription.renewed', 'subscription.renewed'];
        for (const [e, type] of history.entries()) {
          events.push({
            id: uuidv7(createdAt + e * 30 * DAY),
            subscriptionId: id,
            tenantId: tenantIds[i]!,
            type,
            fromStatus: e === 0 ? null : e === 1 ? 'trialing' : 'active',
            toStatus: e === 0 ? 'trialing' : 'active',
            actorUserId: e === 0 ? ownerIds[i]! : null,
            createdAt: new Date(createdAt + e * 30 * DAY),
          });
        }
      }
    }
    await batched(subs, (chunk) => db.insert(schema.subscriptions).values(chunk), 500);
    await batched(events, (chunk) => db.insert(schema.subscriptionEvents).values(chunk));
    step(`subscriptions: ${subs.length}, subscription_events: ${events.length}`);

    // ---- Audit trail: in proportion to the people, newest last ---------------------------------
    const actionTable = AUDIT_ACTIONS.flatMap(([action, weight]) => Array.from({ length: weight }, () => action));
    // Company picked in proportion to its size: a 2,000-person company writes more audit rows.
    const cumulative: number[] = [];
    let running = 0;
    for (const count of tenantSizes) cumulative.push((running += count));
    const companyBySize = (): number => {
      const target = rand() * running;
      let lo = 0;
      let hi = cumulative.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cumulative[mid]! > target) hi = mid;
        else lo = mid + 1;
      }
      return lo;
    };
    const auditTotal = running * SIZES.auditPerUser;
    type AuditRow = typeof schema.auditLogs.$inferInsert;
    for (let start = 0; start < auditTotal; start += 1000) {
      const rows: AuditRow[] = [];
      for (let n = start; n < Math.min(start + 1000, auditTotal); n += 1) {
        const createdAt = NOW - 365 * DAY + Math.floor((n / auditTotal) * 365 * DAY);
        const t = companyBySize();
        const actor = pick(rand, activeUsers[t]!);
        const action = pick(rand, actionTable);
        const aboutAuth = action.startsWith('auth.');
        rows.push({
          id: uuidv7(createdAt),
          tenantId: tenantIds[t]!,
          actorUserId: actor,
          action,
          targetType: aboutAuth ? null : 'user',
          targetId: aboutAuth ? null : pick(rand, activeUsers[t]!),
          metadata: { ip: `10.${t % 250}.${n % 250}.7`, userAgent: 'Mozilla/5.0 (load seed)' },
          requestId: `seed-${n}`,
          createdAt: new Date(createdAt),
        });
      }
      await db.insert(schema.auditLogs).values(rows);
    }
    step(`audit_logs: ${auditTotal}`);

    // ---- Refresh sessions: 60% of active people have a session, with its rotation trail --------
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
    for (const active of activeUsers) {
      for (const userId of active) {
        if (rand() >= 0.6) continue;
        const rows = 1 + Math.floor(rand() * 4);
        const lastUsed = NOW - Math.floor(rand() * 5 * DAY);
        const live = rand() < 0.8;
        const familyId = uuidv7(lastUsed - rows * 900_000);
        for (let r = 0; r < rows; r += 1) {
          const createdAt = lastUsed - (rows - 1 - r) * 900_000;
          sessions.push({
            id: uuidv7(createdAt),
            userId,
            familyId,
            tokenHash: sha(`${familyId}:${r}`),
            expiresAt: new Date(createdAt + 30 * DAY),
            revokedAt: r === rows - 1 && live ? null : new Date(createdAt + 900_000),
            userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (load seed)',
            createdAt: new Date(createdAt),
          });
          await flushSessions(false);
        }
      }
    }
    await flushSessions(true);
    step(`refresh_sessions: ${sessionCount}`);

    await pool.query('ANALYZE TABLE tenants, users, subscriptions, subscription_events, audit_logs, refresh_sessions');
    const [sizes] = await pool.query<RowDataPacket[]>(
      'SELECT ROUND(SUM(data_length + index_length) / 1048576) AS mb FROM information_schema.tables WHERE table_schema = ?',
      [LOAD_DATABASE],
    );
    const [biggest] = await pool.query<RowDataPacket[]>(
      'SELECT COUNT(*) AS n FROM users WHERE tenant_id IS NOT NULL GROUP BY tenant_id ORDER BY n DESC LIMIT 1',
    );
    print(
      `Seeded ${LOAD_DATABASE}: ${tenantRows.length} companies, ${userCount} users (largest company ${String(biggest[0]?.['n'])}), ` +
        `${subs.length} subscriptions, ${events.length} subscription events, ${auditTotal} audit rows, ${sessionCount} sessions; ` +
        `${String(sizes[0]?.['mb'])} MB on disk; ${((Date.now() - started) / 1000).toFixed(0)} s.`,
    );
  } finally {
    await pool.end();
  }
}

// Run only as a script: load-500x300.ts imports the constants above.
if (process.argv[1] !== undefined && import.meta.url.endsWith(process.argv[1].replace(/^.*[\\/]/, ''))) {
  await main();
}
