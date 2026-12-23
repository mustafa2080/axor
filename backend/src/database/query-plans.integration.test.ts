import { drizzle } from 'drizzle-orm/mysql2';
import mysql, { type RowDataPacket } from 'mysql2/promise';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../common/id.js';
import { loadEnv } from '../config/env.js';
import type { TenantPrincipal } from '../modules/authz/principal.js';
import { requireTenantScope } from '../modules/authz/tenant-scope.js';
import { truncateDomainTables } from '../test/db-helpers.js';
import { runMigrations } from './migrate.js';
import { createAccessTokenService } from '../modules/auth/access-token.js';
import { createAuthService } from '../modules/auth/auth.service.js';
import { createAuditAdminRepository } from './repositories/audit-admin.repository.js';
import { createAuthTokensRepository } from './repositories/auth-tokens.repository.js';
import { createCatalogRepository } from './repositories/catalog.repository.js';
import { createIdempotencyKeysRepository } from './repositories/idempotency-keys.repository.js';
import { createRefreshSessionsRepository } from './repositories/refresh-sessions.repository.js';
import { createCatalogAdminRepository } from './repositories/catalog-admin.repository.js';
import { createMembersRepository } from './repositories/members.repository.js';
import { createOverviewAdminRepository } from './repositories/overview-admin.repository.js';
import { createSubscriptionsRepository } from './repositories/subscriptions.repository.js';
import { createTenantsAdminRepository } from './repositories/tenants-admin.repository.js';
import { TenantAuditLogsRepository } from './repositories/tenant-audit-logs.repository.js';
import { TenantUsersRepository } from './repositories/tenant-users.repository.js';
import { createCompanyProfileRepository } from './repositories/company-profile.repository.js';
import { createDashboardAdminRepository } from './repositories/dashboard-admin.repository.js';
import { createPlatformUsersAdminRepository } from './repositories/platform-users-admin.repository.js';
import { createRenewalRemindersRepository } from './repositories/renewal-reminders.repository.js';
import { requirePlatformScope } from '../domain/platform-scope.js';
import * as schema from './schema/index.js';

// Query-plan guard (TASKS.md section 10, indexing): every list and lookup that grows with the
// number of companies must be served by an index. The test seeds a realistic volume, runs the
// REAL repository methods, captures the SQL they send and EXPLAINs each statement. A new query
// (or a dropped index) that falls back to a full scan or a sort of a big table fails here.
const env = loadEnv(process.env);
const pool = mysql.createPool({ uri: env.DATABASE_URL, connectionLimit: 4, timezone: 'Z' });

interface Captured {
  sql: string;
  params: unknown[];
}
const captured: Captured[] = [];
const db = drizzle({
  client: pool,
  logger: { logQuery: (sql, params) => captured.push({ sql, params }) },
});

/** The real auth service: "my sessions" lives there, not in a repository. */
function authService() {
  return createAuthService({
    db,
    accessTokens: createAccessTokenService({
      secret: env.JWT_ACCESS_SECRET,
      ttlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
      issuer: 'axor-api',
      audience: 'axor-web',
    }),
    refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
    clock: () => new Date(BASE_TIME + DAY_MS),
  });
}

const TENANTS = 4000;
const BIG_TENANT_USERS = 600;
const AUDIT_ROWS = 30_000;
const ACTIONS = ['auth.login', 'auth.logout', 'plan.created', 'plan.updated', 'member.invited'];
const SUBSCRIPTION_STATUSES = ['trialing', 'active', 'canceled', 'expired'] as const;
const BASE_TIME = Date.UTC(2026, 0, 1);
// Tables that are big in production; a full scan of one of these is the failure we guard against.
const BIG_TABLES = new Set([
  'audit_logs',
  'users',
  'subscriptions',
  'tenants',
  'refresh_sessions',
  'auth_tokens',
  'idempotency_keys',
]);
// Sessions (ADR-0035): one person on several devices, each rotating its token many times. The
// revoked rows left behind by rotation are the volume; the live rows are a handful.
const HEAVY_DEVICES = 5;
const ROTATIONS_PER_DEVICE = 150;
const OTHER_SESSION_USERS = 400;
const TOKEN_ROWS = 3000;
const DAY_MS = 24 * 60 * 60 * 1000;
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

let bigTenantId: string;
let someTenantId: string;
let someActorId: string;
let heavyUserId: string;
let lightUserId: string;
let heavyFamilyId: string;

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function seed(): Promise<void> {
  const productId = uuidv7();
  const planId = uuidv7();
  await db.insert(schema.products).values({ id: productId, code: 'stark', name: 'STARK' });
  await db.insert(schema.plans).values({ id: planId, productId, code: 'basic' });

  const tenantRows = Array.from({ length: TENANTS }, (_, i) => ({
    id: uuidv7(),
    name: `company-${i}`,
    status: i % 10 === 0 ? ('suspended' as const) : ('active' as const),
    createdAt: new Date(BASE_TIME + i * 1000),
  }));
  for (const part of chunks(tenantRows, 500)) await db.insert(schema.tenants).values(part);

  const ownerRows = tenantRows.map((tenant, i) => ({
    id: uuidv7(),
    email: `owner-${i}@seed.test`,
    tenantId: tenant.id,
    tenantRole: 'owner' as const,
    createdAt: new Date(BASE_TIME + i * 1000),
  }));
  const bigTenant = tenantRows[0]!;
  const memberRows = Array.from({ length: BIG_TENANT_USERS }, (_, i) => ({
    id: uuidv7(),
    email: `member-${i}@seed.test`,
    tenantId: bigTenant.id,
    tenantRole: 'member' as const,
    status: i % 7 === 0 ? ('disabled' as const) : ('active' as const),
    createdAt: new Date(BASE_TIME + i * 1000),
  }));
  for (const part of chunks([...ownerRows, ...memberRows], 500)) {
    await db.insert(schema.users).values(part);
  }

  const subscriptionRows = tenantRows.map((tenant, i) => ({
    id: uuidv7(),
    tenantId: tenant.id,
    productId,
    planId,
    status: SUBSCRIPTION_STATUSES[i % SUBSCRIPTION_STATUSES.length]!,
    currentPeriodEnd: new Date(BASE_TIME + i * 60_000),
    createdAt: new Date(BASE_TIME + i * 1000),
  }));
  for (const part of chunks(subscriptionRows, 500)) {
    await db.insert(schema.subscriptions).values(part);
  }

  const auditRows = Array.from({ length: AUDIT_ROWS }, (_, i) => ({
    id: uuidv7(),
    tenantId: tenantRows[i % TENANTS]!.id,
    actorUserId: ownerRows[i % 200]!.id,
    action: ACTIONS[i % ACTIONS.length]!,
    createdAt: new Date(BASE_TIME + i * 1000),
  }));
  for (const part of chunks(auditRows, 1000)) await db.insert(schema.auditLogs).values(part);

  // Refresh sessions: the heavy user's rotated rows, plus a few rows for many other people.
  heavyUserId = ownerRows[1]!.id;
  lightUserId = ownerRows[2]!.id;
  const sessionRows: Array<typeof schema.refreshSessions.$inferInsert> = [];
  const addFamily = (userId: string, rotations: number): string => {
    const familyId = uuidv7();
    for (let r = 0; r < rotations; r += 1) {
      sessionRows.push({
        id: uuidv7(),
        userId,
        familyId,
        tokenHash: sha256(`${familyId}:${r}`),
        expiresAt: new Date(BASE_TIME + 30 * DAY_MS + r * 1000),
        // Only the newest row of a family is live.
        revokedAt: r === rotations - 1 ? null : new Date(BASE_TIME + r * 1000),
        createdAt: new Date(BASE_TIME + r * 1000),
      });
    }
    return familyId;
  };
  for (let device = 0; device < HEAVY_DEVICES; device += 1) {
    heavyFamilyId = addFamily(heavyUserId, ROTATIONS_PER_DEVICE);
  }
  addFamily(lightUserId, 3);
  for (let i = 0; i < OTHER_SESSION_USERS; i += 1) addFamily(ownerRows[10 + i]!.id, 4);
  for (const part of chunks(sessionRows, 1000)) await db.insert(schema.refreshSessions).values(part);

  // Email tokens and idempotency keys: half of each long past its end date.
  const tokenRows = Array.from({ length: TOKEN_ROWS }, (_, i) => ({
    id: uuidv7(),
    userId: ownerRows[i % TENANTS]!.id,
    purpose: i % 2 === 0 ? ('password_reset' as const) : ('email_verify' as const),
    tokenHash: sha256(`token:${i}`),
    email: `owner-${i % TENANTS}@seed.test`,
    expiresAt: new Date(BASE_TIME + (i % 2 === 0 ? -10 : 10) * DAY_MS + i * 1000),
    usedAt: i % 3 === 0 ? new Date(BASE_TIME) : null,
    createdAt: new Date(BASE_TIME),
  }));
  for (const part of chunks(tokenRows, 1000)) await db.insert(schema.authTokens).values(part);
  const keyRows = Array.from({ length: TOKEN_ROWS }, (_, i) => ({
    id: uuidv7(),
    actorUserId: ownerRows[i % TENANTS]!.id,
    key: `key-${i}`,
    requestHash: sha256(`request:${i}`),
    state: 'done',
    expiresAt: new Date(BASE_TIME + (i % 2 === 0 ? -10 : 10) * DAY_MS + i * 1000),
    createdAt: new Date(BASE_TIME),
  }));
  for (const part of chunks(keyRows, 1000)) await db.insert(schema.idempotencyKeys).values(part);

  bigTenantId = bigTenant.id;
  someTenantId = tenantRows[5]!.id;
  someActorId = ownerRows[5]!.id;

  // Fresh statistics, so the optimizer plans for the volume that was just inserted.
  await pool.query(
    'ANALYZE TABLE audit_logs, users, subscriptions, tenants, refresh_sessions, auth_tokens, idempotency_keys',
  );
}

interface Plan {
  sql: string;
  rows: RowDataPacket[];
}

class Rollback extends Error {}

/**
 * Runs `write` in a transaction that is always rolled back, so an UPDATE or DELETE can be planned
 * without changing the seeded data the other tests read.
 */
async function rolledBack(write: (tx: typeof db) => Promise<unknown>): Promise<void> {
  await db
    .transaction(async (tx) => {
      await write(tx as unknown as typeof db);
      throw new Rollback();
    })
    .catch((error: unknown) => {
      if (!(error instanceof Rollback)) throw error;
    });
}

/**
 * Runs `action`, then EXPLAINs every SELECT it sent to the database. With `writes`, every UPDATE
 * and DELETE as well: a write that scans a table also locks every row it reads.
 */
async function planOf(action: () => Promise<unknown>, options: { writes?: boolean } = {}): Promise<Plan[]> {
  captured.length = 0;
  await action();
  const pattern = options.writes === true ? /^\s*(select|update|delete)\b/i : /^\s*select\b/i;
  const selects = captured.filter((query) => pattern.test(query.sql));
  expect(selects.length, 'the action sent no statement to plan').toBeGreaterThan(0);
  const plans: Plan[] = [];
  for (const query of selects) {
    const [rows] = await pool.query<RowDataPacket[]>(`EXPLAIN ${query.sql}`, query.params);
    plans.push({ sql: query.sql, rows });
  }
  return plans;
}

/**
 * `allowSort` is for the few queries whose result is tiny by design (a handful of products, one row
 * per product for a company). It must say why, so every exemption is visible in review.
 */
function expectIndexed(plans: Plan[], options: { allowSort?: string } = {}): void {
  if (options.allowSort !== undefined) expect(options.allowSort.length).toBeGreaterThan(10);
  for (const { sql, rows } of plans) {
    // EXPLAIN_VERBOSE=1 prints every plan, which is how to see why a query fails this guard.
    if (process.env['EXPLAIN_VERBOSE'] === '1') {
      console.log(
        `${sql.slice(0, 160)}\n` +
          rows
            .map((r) => `  ${r['table']}: type=${r['type']} key=${r['key']} rows=${r['rows']} ${r['Extra'] ?? ''}`)
            .join('\n'),
      );
    }
    for (const row of rows) {
      const table = String(row['table']);
      if (BIG_TABLES.has(table)) {
        expect(row['type'], `full table scan of ${table}: ${sql}`).not.toBe('ALL');
        expect(row['key'], `no index used on ${table}: ${sql}`).not.toBeNull();
      }
    }
    // The first row is the driving table: sorting it in memory means the ORDER BY has no index.
    // Reading by primary key (an explicit id list, e.g. the second step of a paged list) is bounded
    // by the list's size, so a sort or GROUP BY over it is fine.
    const driving = rows[0];
    const boundedById =
      driving?.['key'] === 'PRIMARY' && ['range', 'eq_ref', 'const'].includes(String(driving['type']));
    if (options.allowSort === undefined && !boundedById) {
      expect(String(driving?.['Extra'] ?? ''), `filesort on the driving table: ${sql}`).not.toMatch(
        /Using filesort/,
      );
    }
  }
}

beforeAll(async () => {
  expect(new URL(env.DATABASE_URL).pathname).toBe('/axor_test');
  await runMigrations(env.DATABASE_URL);
  await truncateDomainTables(db);
  await seed();
}, 120_000);

afterAll(async () => {
  await truncateDomainTables(db);
  await pool.end();
});

/** A staff scope for the companies list, which takes one like every staff read (ADR-0045). */
const listStaff = () =>
  requirePlatformScope(
    { kind: 'platform', userId: '0190a0b0-0000-7000-8000-000000000001', role: 'owner' },
    'platform:tenants:read',
  );

describe('query plans: admin lists use an index for the filter and the sort', () => {
  const audit = createAuditAdminRepository(db);
  const subscriptions = createSubscriptionsRepository(db);
  const tenants = createTenantsAdminRepository(db);
  const page = { limit: 50, offset: 0 };

  it('audit trail, newest first, with no filter', async () => {
    expectIndexed(await planOf(() => audit.list(page)));
  });

  it('audit trail filtered by company', async () => {
    expectIndexed(await planOf(() => audit.list({ ...page, tenantId: someTenantId })));
  });

  it('audit trail filtered by actor', async () => {
    expectIndexed(await planOf(() => audit.list({ ...page, actorUserId: someActorId })));
  });

  it('audit trail filtered by action', async () => {
    expectIndexed(await planOf(() => audit.list({ ...page, action: 'plan.created' })));
  });

  it('subscriptions, newest first, with no filter', async () => {
    expectIndexed(await planOf(() => subscriptions.adminList(page)));
  });

  it('subscriptions filtered by status', async () => {
    expectIndexed(await planOf(() => subscriptions.adminList({ ...page, status: 'active' })));
  });

  it('subscriptions by cursor, with and without a status (round 6)', async () => {
    const before = { at: new Date(), id: 'ffffffff-ffff-7fff-bfff-ffffffffffff' };
    expectIndexed(await planOf(() => subscriptions.adminList({ ...page, before })));
    expectIndexed(await planOf(() => subscriptions.adminList({ ...page, status: 'active', before })));
  });

  it('companies, newest first, with no filter', async () => {
    expectIndexed(await planOf(() => tenants.list(listStaff(), page)));
  });

  it('companies filtered by status', async () => {
    expectIndexed(await planOf(() => tenants.list(listStaff(), { ...page, status: 'suspended' })));
  });
});

describe('query plans: company-scoped reads never scan other companies', () => {
  const principal = (tenantId: string): TenantPrincipal => ({
    kind: 'tenant',
    userId: uuidv7(),
    tenantId,
    role: 'owner',
  });

  it('members page of the biggest company', async () => {
    const members = createMembersRepository(db);
    const scope = requireTenantScope(principal(bigTenantId));
    expectIndexed(await planOf(() => members.list(scope, { limit: 50, offset: 0 })));
  });

  it('the full user list of a company', async () => {
    const users = new TenantUsersRepository(db, requireTenantScope(principal(bigTenantId)));
    expectIndexed(await planOf(async () => await users.list()));
  });

  it('the audit trail of a company', async () => {
    const trail = new TenantAuditLogsRepository(db, requireTenantScope(principal(someTenantId)));
    expectIndexed(await planOf(async () => await trail.list(50)));
  });

  it('the subscriptions of a company', async () => {
    const subscriptions = createSubscriptionsRepository(db);
    const scope = requireTenantScope(principal(someTenantId));
    expectIndexed(await planOf(() => subscriptions.listForTenant(scope)), {
      allowSort: 'one row per product for one company (unique tenant+product), sorted by product name',
    });
  });
});

describe('query plans: sweeps and catalog reads', () => {
  it('the expiry sweep finds due subscriptions through the status/period index', async () => {
    const sweep = createSubscriptionsRepository(db, { now: () => new Date(BASE_TIME + 3_600_000) });
    expectIndexed(await planOf(() => sweep.expireDue()), {
      allowSort: 'sorts only the due rows (status + period index range), and the sweep runs in batches',
    });
  });

  it('the admin overview counts companies and subscriptions through their status indexes', async () => {
    const overview = createOverviewAdminRepository(db, { now: () => new Date(BASE_TIME) });
    expectIndexed(await planOf(() => overview.summary()));
  });

  it('the admin catalog page loads products, activities, plans and versions by key', async () => {
    const catalog = createCatalogAdminRepository(db);
    expectIndexed(await planOf(() => catalog.listCatalog({ limit: 50, offset: 0 })), {
      allowSort: 'products is a handful of rows by design (one per AXOR system), sorted by name',
    });
  });
});

// Performance review (ADR-0035): the paths that were found scanning, and the indexes that fixed them.
describe('query plans: performance review (ADR-0035)', () => {
  /** The plan row of `table` in the statement number `index` (0 = first). */
  const rowOf = (plans: Plan[], index: number, table: string): RowDataPacket => {
    const row = plans[index]?.rows.find((r) => String(r['table']) === table);
    expect(row, `statement ${index} does not read ${table}`).toBeDefined();
    return row!;
  };

  it('a deep audit page reads its ids from the index alone, then only that page', async () => {
    const audit = createAuditAdminRepository(db);
    const plans = await planOf(() => audit.list({ limit: 50, offset: 20_000 }));
    expectIndexed(plans);
    expect(plans).toHaveLength(2);
    const ids = rowOf(plans, 0, 'audit_logs');
    expect(ids['key']).toBe('audit_logs_created_idx');
    expect(String(ids['Extra'])).toMatch(/Using index/);
    // The joins to users and tenants happen only for the page, never for the skipped rows.
    expect(plans[0]!.rows).toHaveLength(1);
    expect(rowOf(plans, 1, 'audit_logs')['key']).toBe('PRIMARY');
  });

  it('a deep audit page with an action filter stays on the action index', async () => {
    const audit = createAuditAdminRepository(db);
    const plans = await planOf(() => audit.list({ limit: 50, offset: 3000, action: 'plan.created' }));
    expectIndexed(plans);
    const ids = rowOf(plans, 0, 'audit_logs');
    expect(ids['key']).toBe('audit_logs_action_created_idx');
    expect(String(ids['Extra'])).toMatch(/Using index/);
  });

  it('the tenants table has the FULLTEXT index that Drizzle cannot declare', async () => {
    const [rows] = await pool.query<RowDataPacket[]>(
      "SELECT index_type AS type, column_name AS col FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'tenants' AND index_name = 'tenants_name_ft'",
    );
    expect(rows.map((row) => [row['type'], row['col']])).toEqual([['FULLTEXT', 'name']]);
  });

  it('company search by word goes through the FULLTEXT index, with and without a status', async () => {
    const tenants = createTenantsAdminRepository(db);
    const allowSort = 'sorts only the companies that matched the words, never the whole table';
    for (const status of [undefined, 'suspended'] as const) {
      const plans = await planOf(async () => {
        const { items: found } = await tenants.list(listStaff(), { limit: 50, offset: 0, search: 'company 1234', ...(status && { status }) });
        // company-1234 is active, so it is found without the status filter and absent with it.
        expect(found.map((tenant) => tenant.name)).toEqual(status === undefined ? ['company-1234'] : []);
      });
      expectIndexed(plans, { allowSort });
      const driving = rowOf(plans, 0, 'tenants');
      expect(driving['type']).toBe('fulltext');
      expect(driving['key']).toBe('tenants_name_ft');
    }
  });

  it('company search without a searchable word reads a range of the name index', async () => {
    const tenants = createTenantsAdminRepository(db);
    const plans = await planOf(() => tenants.list(listStaff(), { limit: 50, offset: 0, search: 'zq' }));
    expectIndexed(plans, { allowSort: 'sorts only the companies whose name starts with the text' });
    const driving = rowOf(plans, 0, 'tenants');
    expect(driving['type']).toBe('range');
    expect(driving['key']).toBe('tenants_name_idx');
  });

  it('"my sessions" reads the live rows of the user, not every rotated one', async () => {
    const auth = authService();
    const plans = await planOf(async () => {
      expect(await auth.listSessions(heavyUserId, null)).toHaveLength(HEAVY_DEVICES);
    });
    expectIndexed(plans, { allowSort: 'sorts only the live sessions of one user (one per device)' });
    const live = rowOf(plans, 0, 'refresh_sessions');
    expect(live['key']).toBe('refresh_sessions_user_live_idx');
    // The user has HEAVY_DEVICES x ROTATIONS_PER_DEVICE rows; the plan must expect a handful.
    expect(Number(live['rows'])).toBeLessThanOrEqual(HEAVY_DEVICES * 4);
    // "First seen" per device comes from the family index without touching the rows.
    const firstSeen = rowOf(plans, 1, 'refresh_sessions');
    expect(firstSeen['key']).toBe('refresh_sessions_family_live_idx');
    expect(String(firstSeen['Extra'])).toMatch(/Using index/);
  });

  it('signing a user out everywhere updates (and locks) only the live rows', async () => {
    const plans = await planOf(
      () => rolledBack((tx) => createRefreshSessionsRepository(tx).revokeAllForUser(heavyUserId, new Date(BASE_TIME))),
      { writes: true },
    );
    expectIndexed(plans);
    const update = rowOf(plans, 0, 'refresh_sessions');
    expect(update['key']).toBe('refresh_sessions_user_live_idx');
    expect(Number(update['rows'])).toBeLessThanOrEqual(HEAVY_DEVICES * 4);
  });

  it('revoking one session family updates only its live row', async () => {
    const plans = await planOf(
      () => rolledBack((tx) => createRefreshSessionsRepository(tx).revokeFamily(heavyFamilyId, new Date(BASE_TIME))),
      { writes: true },
    );
    expectIndexed(plans);
    const update = rowOf(plans, 0, 'refresh_sessions');
    expect(update['key']).toBe('refresh_sessions_family_live_idx');
    expect(Number(update['rows'])).toBeLessThanOrEqual(4);
  });

  it('every purge job deletes through its expires_at index', async () => {
    const cutoff = new Date(BASE_TIME);
    const purges: Array<[string, string, (tx: typeof db) => Promise<number>]> = [
      ['refresh_sessions', 'refresh_sessions_expires_at_idx', (tx) => createRefreshSessionsRepository(tx).purgeExpired(cutoff, 100)],
      ['auth_tokens', 'auth_tokens_expires_at_idx', (tx) => createAuthTokensRepository(tx).purgeExpired(cutoff, 100)],
      ['idempotency_keys', 'idempotency_keys_expires_at_idx', (tx) => createIdempotencyKeysRepository(tx).purgeExpired(cutoff, 100)],
    ];
    for (const [table, index, purge] of purges) {
      const plans = await planOf(() => rolledBack(purge), { writes: true });
      expectIndexed(plans);
      expect(rowOf(plans, 0, table)['key'], table).toBe(index);
    }
  });
});

// N+1 guard (TASKS.md section 10): a list must cost the same number of statements for a page of 1
// row as for a page of many. A per-row query inside a loop makes the count grow with the page.
describe('statement count: lists do not issue one query per row', () => {
  const page = (limit: number) => ({ limit, offset: 0 });

  async function statementCount(action: () => Promise<unknown>): Promise<number> {
    captured.length = 0;
    await action();
    return captured.length;
  }

  /**
   * `expected` is the exact number of statements the list is allowed to send (ADR-0035). A page of
   * 1 row and a page of 50 must both cost exactly that: more means a per-row query crept in, and a
   * different fixed number means the list changed and this table must be updated on purpose.
   */
  async function expectConstant(
    name: string,
    expected: number,
    run: (limit: number) => Promise<unknown>,
  ): Promise<void> {
    const small = await statementCount(() => run(1));
    const large = await statementCount(() => run(50));
    expect(small, `${name} sent no statements`).toBeGreaterThan(0);
    expect(large, `${name}: 1 row cost ${small} statements, 50 rows cost ${large} (N+1?)`).toBe(small);
    expect(small, `${name}: expected exactly ${expected} statements per call`).toBe(expected);
  }

  it('admin lists: audit trail, subscriptions, companies', async () => {
    const audit = createAuditAdminRepository(db);
    const subscriptions = createSubscriptionsRepository(db);
    const tenants = createTenantsAdminRepository(db);
    // The page of ids, then ONE statement for the rows with the actor, the company and the name
    // of the target (`targetLabel`); a lookup per row for the target would make it 2 + N.
    await expectConstant('audit trail', 2, (limit) => audit.list(page(limit)));
    await expectConstant('subscriptions', 2, (limit) => subscriptions.adminList(page(limit)));
    // Companies: the page of ids, the total, the rows, the user counts and the subscriptions of
    // the page's companies: five statements whatever the page size. By nearest renewal the page
    // of ids is two reads (companies with a renewal, then those without), so six.
    await expectConstant('companies', 5, (limit) => tenants.list(listStaff(), page(limit)));
    await expectConstant('companies, by status', 5, (limit) => tenants.list(listStaff(), { ...page(limit), status: 'active' }));
    await expectConstant('company search by word', 5, (limit) => tenants.list(listStaff(), { ...page(limit), search: 'company' }));
    await expectConstant('company search by prefix', 5, (limit) => tenants.list(listStaff(), { ...page(limit), search: 'co' }));
    await expectConstant('companies by nearest renewal', 6, (limit) =>
      tenants.list(listStaff(), { limit, sort: 'renewal' }),
    );
    await expectConstant('companies by nearest renewal, by status', 6, (limit) =>
      tenants.list(listStaff(), { limit, sort: 'renewal', status: 'active' }),
    );
    // A later page by cursor costs the same as the first.
    const firstByRenewal = await tenants.list(listStaff(), { limit: 50, sort: 'renewal' });
    const firstByCreated = await tenants.list(listStaff(), { limit: 50 });
    await expectConstant('companies by nearest renewal, second page', 6, (limit) =>
      tenants.list(listStaff(), { limit, sort: 'renewal', after: firstByRenewal.next! }),
    );
    await expectConstant('companies, second page by cursor', 5, (limit) =>
      tenants.list(listStaff(), { limit, after: firstByCreated.next! }),
    );
    await expectConstant('audit trail, one action', 2, (limit) => audit.list({ ...page(limit), action: 'auth.login' }));
    await expectConstant('audit trail, one company', 2, (limit) =>
      audit.list({ ...page(limit), tenantId: bigTenantId }),
    );
    await expectConstant('subscriptions, one status', 2, (limit) =>
      subscriptions.adminList({ ...page(limit), status: 'active' }),
    );
  });

  it('company-scoped lists: members, users, audit trail', async () => {
    const scope = requireTenantScope({
      kind: 'tenant',
      userId: uuidv7(),
      tenantId: bigTenantId,
      role: 'owner',
    });
    const members = createMembersRepository(db);
    const users = new TenantUsersRepository(db, scope);
    const trail = new TenantAuditLogsRepository(db, scope);
    await expectConstant('members', 1, (limit) => members.list(scope, page(limit)));
    await expectConstant('company users', 1, (limit) => users.list({ limit }));
    await expectConstant('company audit trail', 1, (limit) => trail.list(limit));
  });

  it('the admin catalog, with several products that each have plans', async () => {
    const extra = Array.from({ length: 30 }, (_, i) => ({
      id: uuidv7(),
      code: `n1-product-${i}`,
      name: `N1 product ${i}`,
    }));
    await db.insert(schema.products).values(extra);
    await db
      .insert(schema.plans)
      .values(extra.map((product) => ({ id: uuidv7(), productId: product.id, code: 'basic' })));
    const catalog = createCatalogAdminRepository(db);
    await expectConstant('admin catalog', 4, (limit) => catalog.listCatalog(page(limit)));
  });

  // The lists below take no page size: the "small" and "large" cases are two different callers.
  async function expectSame(
    name: string,
    expected: number,
    small: () => Promise<unknown>,
    large: () => Promise<unknown>,
  ): Promise<void> {
    const few = await statementCount(small);
    const many = await statementCount(large);
    expect(many, `${name}: the small case cost ${few} statements, the large one ${many} (N+1?)`).toBe(few);
    expect(few, `${name}: expected exactly ${expected} statements per call`).toBe(expected);
  }

  it('"my sessions": one device costs the same as five devices with hundreds of rotations', async () => {
    const auth = authService();
    await expectSame(
      'my sessions',
      2,
      async () => expect(await auth.listSessions(lightUserId, null)).toHaveLength(1),
      async () => expect(await auth.listSessions(heavyUserId, null)).toHaveLength(HEAVY_DEVICES),
    );
  });

  it('the public catalog: 1 product costs the same as 31 products with activities and plans', async () => {
    // Runs after the admin catalog test above added 30 products; the seed has one.
    const publicCatalog = createCatalogRepository(db);
    const [stark] = await db.select({ id: schema.products.id }).from(schema.products).limit(1);
    await db.update(schema.products).set({ status: 'available' });
    const count = async (expected: number) => {
      const found = await publicCatalog.listProducts();
      expect(found.length).toBe(expected);
    };
    const all = (await publicCatalog.listProducts()).length;
    expect(all).toBeGreaterThan(1);
    // `listProducts` always sends two statements; a per-product lookup would make it 1 + N.
    expect(await statementCount(() => count(all))).toBe(2);
    expect(stark).toBeDefined();
    expect(await statementCount(() => publicCatalog.listPlans('stark'))).toBe(2);
    expect(await statementCount(() => publicCatalog.listPlans('n1-product-0'))).toBe(2);
  });

  it('a company\'s own subscriptions and the platform overview send a fixed number of statements', async () => {
    const subscriptions = createSubscriptionsRepository(db);
    const scopeOf = (tenantId: string) =>
      requireTenantScope({ kind: 'tenant', userId: uuidv7(), tenantId, role: 'owner' });
    // One statement for the rows, and one for all their plan versions when any has a version.
    expect(await statementCount(() => subscriptions.listForTenant(scopeOf(someTenantId)))).toBe(1);
    expect(await statementCount(() => subscriptions.listForTenant(scopeOf(uuidv7())))).toBe(1);
    const overview = createOverviewAdminRepository(db, { now: () => new Date(BASE_TIME) });
    expect(await statementCount(() => overview.summary())).toBe(3);
  });
});

// Round 5 (ADR-0049): the platform dashboard. The seed puts 4000 subscription end dates between
// 1 and 3 January 2026, so with the clock on 2 January every window below is full of rows.
describe('the platform dashboard is served by indexes and a fixed number of statements', () => {
  const NOW = new Date(BASE_TIME + DAY_MS);
  const clock = { now: () => NOW, timeZone: 'Africa/Cairo' };
  const staff = () =>
    requirePlatformScope({ kind: 'platform', userId: someActorId, role: 'owner' }, 'platform:tenants:read');
  const dashboard = () => createDashboardAdminRepository(db, clock);
  const count = async (action: () => Promise<unknown>): Promise<number> => {
    captured.length = 0;
    await action();
    return captured.length;
  };
  /** The EXPLAIN row of `table` in the statement that drives from it. */
  const drivingRow = (plans: Plan[], table: string) => {
    const plan = plans.find((candidate) => String(candidate.rows[0]?.['table']) === table);
    expect(plan, `no statement drives from ${table}`).toBeDefined();
    return plan!.rows[0]!;
  };

  it('renewals list: a range on subscriptions_period_end_idx, in order, without a sort', async () => {
    const repo = dashboard();
    for (const query of [
      { within: 7 as const, includeOverdue: false },
      { within: 'all' as const, includeOverdue: true },
      { within: 30 as const, includeOverdue: true, status: 'active' as const },
      { within: 30 as const, includeOverdue: false, productCode: 'stark' },
    ]) {
      const plans = await planOf(() => repo.renewals(staff(), { ...query, limit: 50 }));
      expectIndexed(plans);
      const page = drivingRow(plans, 'subscriptions');
      // With a status filter the older (status, period end) index serves the same range equally well.
      const allowed = 'status' in query
        ? ['subscriptions_period_end_idx', 'subscriptions_status_period_idx']
        : ['subscriptions_period_end_idx'];
      expect(allowed, JSON.stringify(query)).toContain(page['key']);
      expect(page['type']).toBe('range');
      // The page of ids is read from the index alone: no row of the table is touched for it.
      expect(String(page['Extra'])).toMatch(/Using index/);
    }
  });

  it('renewals list: the second page costs the same as the first (keyset), whatever the size', async () => {
    const repo = dashboard();
    const query = { within: 'all' as const, includeOverdue: true };
    const first = await repo.renewals(staff(), { ...query, limit: 50 });
    expect(first.items).toHaveLength(50);
    expect(first.next).not.toBeNull();
    const plans = await planOf(() => repo.renewals(staff(), { ...query, limit: 50, after: first.next! }));
    expectIndexed(plans);
    expect(drivingRow(plans, 'subscriptions')['key']).toBe('subscriptions_period_end_idx');
    const second = await repo.renewals(staff(), { ...query, limit: 50, after: first.next! });
    const ids = new Set([...first.items, ...second.items].map((item) => item.subscriptionId));
    expect(ids.size).toBe(100);
    // Two statements for 1 row and for 100 rows; three with a product filter.
    expect(await count(() => repo.renewals(staff(), { ...query, limit: 1 }))).toBe(2);
    expect(await count(() => repo.renewals(staff(), { ...query, limit: 100 }))).toBe(2);
    expect(await count(() => repo.renewals(staff(), { ...query, productCode: 'stark', limit: 100 }))).toBe(3);
  });

  it('dashboard figures: four aggregate statements, the renewal ones on the end-date index', async () => {
    const repo = dashboard();
    expect(await count(() => repo.dashboard(staff()))).toBe(4);
    const plans = await planOf(() => repo.dashboard(staff()));
    const due = plans.find((plan) => /current_period_end/.test(plan.sql));
    // The renewal figures filter on status too, so the (status, end date) index is an equal range.
    expect(['subscriptions_period_end_idx', 'subscriptions_status_period_idx', 'subscriptions_forecast_idx']).toContain(due?.rows[0]?.['key']);
    expect(due?.rows[0]?.['type']).toBe('range');
    // Counting every company or every subscription by status reads a whole index by definition;
    // what matters is that it is an index (not the rows) and that the number of statements is fixed.
    for (const plan of plans) {
      for (const row of plan.rows) {
        if (BIG_TABLES.has(String(row['table']))) expect(row['key'], plan.sql).not.toBeNull();
      }
    }
    const figures = await repo.dashboard(staff());
    expect(figures.subscriptions.total).toBe(TENANTS);
    expect(figures.companies.total).toBe(TENANTS);
    expect(figures.seatsInUse).toBeGreaterThan(TENANTS);
    expect(figures.renewals.within7).toBeGreaterThan(0);
    expect(figures.renewals.overdue).toBeGreaterThan(0);
  });

  it('calendar and forecast: three and one statements for a month holding thousands of end dates', async () => {
    const repo = dashboard();
    expect(await count(() => repo.calendar(staff(), { year: 2026, month: 1 }))).toBe(3);
    expect(await count(() => repo.forecast(staff()))).toBe(1);
    // One day in full: two statements however busy the day, cut at its limit, from the end-date index.
    const month = await repo.calendar(staff(), { year: 2026, month: 1 });
    const busiest = month.days.reduce((best, entry) => (entry.count > best.count ? entry : best));
    expect(busiest.count).toBeGreaterThan(5);
    const busyDate = { year: 2026, month: 1, day: Number(busiest.date.slice(8)) };
    expect(await count(() => repo.calendarDay(staff(), busyDate))).toBe(2);
    const oneDay = await repo.calendarDay(staff(), busyDate);
    expect(oneDay.items).toHaveLength(Math.min(busiest.count, oneDay.limit));
    for (const plan of await planOf(() => repo.calendarDay(staff(), busyDate))) {
      const row = plan.rows.find((candidate) => String(candidate['table']) === 'subscriptions');
      if (row === undefined) continue;
      expect(row['type'], plan.sql).not.toBe('ALL');
    }
    const calendar = await repo.calendar(staff(), { year: 2026, month: 1 });
    expect(calendar.days).toHaveLength(31);
    // Canceled subscriptions are left out; every other end date of the seed is in January.
    expect(calendar.total).toBe(TENANTS - TENANTS / SUBSCRIPTION_STATUSES.length);
    expect(Math.max(...calendar.days.map((day) => day.items.length))).toBe(5);
    expect(calendar.days.reduce((total, day) => total + day.count, 0)).toBe(calendar.total);
    const calendarPlans = await planOf(() => repo.calendar(staff(), { year: 2026, month: 1 }));
    for (const plan of calendarPlans) {
      const row = plan.rows.find((candidate) => String(candidate['table']) === 'subscriptions');
      if (row === undefined) continue;
      expect(row['type'], plan.sql).not.toBe('ALL');
      expect(['subscriptions_period_end_idx', 'subscriptions_status_period_idx', 'subscriptions_forecast_idx', 'PRIMARY']).toContain(row['key']);
    }
  });

  it('forecast: one statement; a range on the end-date index when the window is a small part of the table', async () => {
    // The forecast adds up every subscription ending in the next 30 days, so its cost follows that
    // number (docs/performance/dashboard-queries.md). With the clock on 2 January nearly the whole
    // seed ends inside the window and reading the table is the right plan; one month earlier the
    // window is nearly empty and the plan must be the index range.
    const early = createDashboardAdminRepository(db, {
      now: () => new Date(BASE_TIME - 29 * DAY_MS - 20 * 3_600_000),
      timeZone: 'Africa/Cairo',
    });
    expect(await count(() => early.forecast(staff()))).toBe(1);
    const plans = await planOf(() => early.forecast(staff()));
    const row = plans[0]?.rows.find((candidate) => String(candidate['table']) === 'subscriptions');
    expect(row?.['type']).toBe('range');
    // Any index that is a range on the end date: the plain one, (status, end date), or the
    // covering forecast index (migration 0018) that also holds the plan columns it groups by.
    expect(['subscriptions_period_end_idx', 'subscriptions_status_period_idx', 'subscriptions_forecast_idx']).toContain(row?.['key']);
    const full = await dashboard().forecast(staff());
    // Trials and paid subscriptions that have not ended yet; the seed plan has no version.
    expect(full.totals.paid.count + full.totals.trial.count).toBeGreaterThan(0);
    expect(full.totals.paid.unpriced).toBe(full.totals.paid.count);
    expect(full.totals.paid.amounts).toEqual([]);
  });

  it('company profile: four statements for a company of 600 people (five with a plan version), none a scan', async () => {
    const repo = dashboard();
    expect(await count(() => repo.company(staff(), bigTenantId))).toBe(4);
    expect(await count(() => repo.company(staff(), someTenantId))).toBe(4);
    expectIndexed(await planOf(() => repo.company(staff(), bigTenantId)), {
      allowSort: 'one company: its subscriptions (one per product) and three counts by status',
    });
    const company = await repo.company(staff(), bigTenantId);
    expect(company.members.total).toBe(BIG_TENANT_USERS + 1);
  });

  it('members and events of a company: keyset pages on (tenant, created_at, id), two statements each', async () => {
    const repo = dashboard();
    for (const limit of [1, 100]) {
      expect(await count(() => repo.companyMembers(staff(), bigTenantId, { limit }))).toBe(2);
      expect(await count(() => repo.companyEvents(staff(), bigTenantId, { limit }))).toBe(2);
    }
    const first = await repo.companyMembers(staff(), bigTenantId, { limit: 100 });
    expect(first.items).toHaveLength(100);
    const plans = await planOf(() => repo.companyMembers(staff(), bigTenantId, { limit: 100, after: first.next! }));
    expectIndexed(plans);
    const users = plans.flatMap((plan) => plan.rows).find((row) => String(row['table']) === 'users');
    expect(users?.['key']).toBe('users_tenant_created_idx');
    const events = await planOf(() => repo.companyEvents(staff(), bigTenantId, { limit: 50 }));
    const eventsRow = events.flatMap((plan) => plan.rows).find((row) => String(row['table']) === 'subscription_events');
    expect(eventsRow?.['key']).toBe('subscription_events_tenant_created_idx');
    // Walking every page returns every member exactly once.
    const seen = new Set<string>();
    let after = undefined as { at: Date; id: string } | undefined;
    for (let page = 0; page < 20; page += 1) {
      const result = await repo.companyMembers(staff(), bigTenantId, { limit: 100, ...(after !== undefined && { after }) });
      for (const member of result.items) seen.add(member.id);
      if (result.next === null) break;
      after = result.next;
    }
    expect(seen.size).toBe(BIG_TENANT_USERS + 1);
  });

  it('last activity: the newest session per user is one seek on (user_id, created_at)', async () => {
    const repo = dashboard();
    const plans = await planOf(() => repo.companyMembers(staff(), bigTenantId, { limit: 100 }));
    const sessions = plans.flatMap((plan) => plan.rows).filter((row) => String(row['table']) === 'rs');
    expect(sessions.length).toBeGreaterThan(0);
    for (const row of sessions) {
      expect(row['key']).toBe('refresh_sessions_user_created_idx');
      expect(String(row['Extra'] ?? '')).not.toMatch(/Using filesort/);
    }
    const heavy = await createPlatformUsersAdminRepository(db).list(
      requirePlatformScope({ kind: 'platform', userId: someActorId, role: 'owner' }, 'platform:users:manage'),
    );
    expect(heavy).toEqual([]); // the seed has no staff; the statement still has to plan
    expect(await count(() => createPlatformUsersAdminRepository(db).list(staff()))).toBe(1);
  });

  it('search: company prefix and email prefix are index ranges, at most three statements', async () => {
    const repo = dashboard();
    expect(await count(() => repo.search(staff(), 'company-12', { users: true }))).toBeLessThanOrEqual(3);
    const plans = await planOf(() => repo.search(staff(), 'owner-12', { users: true }));
    expectIndexed(plans, { allowSort: 'at most eight rows per kind by design (SEARCH_LIMIT)' });
    const found = await repo.search(staff(), 'owner-12', { users: true });
    expect(found.users.length).toBe(8);
    expect((await repo.search(staff(), 'owner-12', { users: false })).users).toEqual([]);
  });

  it('exports read in batches by key, never the whole table in one statement', async () => {
    const repo = dashboard();
    const result = await rolledBackValue(async (tx) => {
      const scoped = createDashboardAdminRepository(tx, clock);
      const out = await scoped.exportRenewals(staff(), { within: 'all', includeOverdue: true });
      let rows = 0;
      captured.length = 0;
      for await (const row of out.rows) {
        expect(row.subscriptionId).toBeTruthy();
        rows += 1;
      }
      return { rows, total: out.total, statements: captured.length };
    });
    expect(result.rows).toBe(result.total);
    expect(result.total).toBeGreaterThan(1000);
    // Two statements per batch of 1000 (ids, then details): the count follows the batches, not the rows.
    expect(result.statements).toBeLessThanOrEqual(2 * (Math.ceil(result.total / 1000) + 1));
    void repo;
  });

  it('a company’s own profile: three statements (four with a plan version)', async () => {
    const profile = createCompanyProfileRepository(db, clock);
    const scopeOf = (tenantId: string) =>
      requireTenantScope({ kind: 'tenant', userId: uuidv7(), tenantId, role: 'owner' });
    expect(await count(() => profile.getOwn(scopeOf(bigTenantId)))).toBe(3);
    expect(await count(() => profile.getOwn(scopeOf(someTenantId)))).toBe(3);
    expectIndexed(await planOf(() => profile.getOwn(scopeOf(bigTenantId))), {
      allowSort: 'one company: its subscriptions (one per product) and one count',
    });
  });

  it('the reminder job reads its candidates from the end-date index and owners in one statement', async () => {
    const reminders = createRenewalRemindersRepository(db);
    const window = { from: NOW, before: new Date(NOW.getTime() + 15 * DAY_MS), limit: 200 };
    const plans = await planOf(() => reminders.candidates(window));
    expectIndexed(plans);
    expect(plans[0]?.rows[0]?.['key']).toBe('subscriptions_period_end_idx');
    expect(String(plans[0]?.rows[0]?.['Extra'])).toMatch(/Using index/);
    expect(await count(() => reminders.candidates(window))).toBe(2);
    const candidates = await reminders.candidates(window);
    // 200 ids were read; the companies that are suspended (every tenth) are dropped afterwards.
    expect(candidates.next).not.toBeNull();
    expect(candidates.items.length).toBeGreaterThan(150);
    expect(candidates.items.length).toBeLessThanOrEqual(200);
    const tenantIds = candidates.items.map((candidate) => candidate.tenantId);
    expect(await count(() => reminders.ownerEmails(tenantIds))).toBe(1);
    expectIndexed(await planOf(() => reminders.ownerEmails(tenantIds)), {
      allowSort: 'owners of at most one batch of companies (200)',
    });
  });
});

/** Like `rolledBack`, but hands back what the action computed (the export writes an audit row). */
async function rolledBackValue<T>(action: (tx: typeof db) => Promise<T>): Promise<T> {
  let value: T | undefined;
  await rolledBack(async (tx) => {
    value = await action(tx);
  });
  return value as T;
}
