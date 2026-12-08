/**
 * Round 6 plan review: every SELECT the read paths send, on the large datasets, with its FULL
 * `EXPLAIN` (every table, not only the driving one), the rows the engine read and a warm median.
 *
 *   BENCH_DATABASE=axor_load pnpm --filter backend exec tsx --env-file-if-exists=../.env src/test/perf/explain-all.ts
 *   BENCH_DATABASE=axor_perf pnpm --filter backend exec tsx --env-file-if-exists=../.env src/test/perf/explain-all.ts
 *   ... EXPLAIN_OUT=/tmp/plans.json   also writes the raw result as JSON
 *
 * It runs the REAL repository methods once to capture their SQL, then for every distinct statement:
 * EXPLAIN, `Handler_read_*` delta for one execution, and the median of RUNS warm executions of the
 * statement alone. A statement is FLAGGED when a big table is read by a full scan or a full index
 * scan, or when it sorts (`Using filesort`) or builds a temporary table. A flag is a question, not
 * a verdict: counting every company has to read every company.
 *
 * Read-only apart from the two export audit rows, which are rolled back. Only ever touches
 * `axor_perf` or `axor_load`, never runs in production.
 */
import { drizzle } from 'drizzle-orm/mysql2';
import mysql, { type RowDataPacket } from 'mysql2/promise';
import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { runMigrations } from '../../database/migrate.js';
import { createAuditAdminRepository } from '../../database/repositories/audit-admin.repository.js';
import { createCatalogAdminRepository } from '../../database/repositories/catalog-admin.repository.js';
import { createCatalogRepository } from '../../database/repositories/catalog.repository.js';
import { createCompanyProfileRepository } from '../../database/repositories/company-profile.repository.js';
import { createDashboardAdminRepository } from '../../database/repositories/dashboard-admin.repository.js';
import { createMembersRepository } from '../../database/repositories/members.repository.js';
import { createOverviewAdminRepository } from '../../database/repositories/overview-admin.repository.js';
import { createPlatformUsersAdminRepository } from '../../database/repositories/platform-users-admin.repository.js';
import { createRenewalRemindersRepository } from '../../database/repositories/renewal-reminders.repository.js';
import { createSubscriptionsRepository } from '../../database/repositories/subscriptions.repository.js';
import { createTenantsAdminRepository } from '../../database/repositories/tenants-admin.repository.js';
import { calendarDateOf, yearMonthOf } from '../../domain/calendar.js';
import { requirePlatformScope } from '../../domain/platform-scope.js';
import { requireTenantScope } from '../../modules/authz/tenant-scope.js';

const print = (line: string): void => void process.stdout.write(`${line}\n`);
const DATABASES = ['axor_perf', 'axor_load'];
const DATABASE = process.env['BENCH_DATABASE'] ?? 'axor_load';
const RUNS = Number(process.env['EXPLAIN_RUNS'] ?? 15);
const ZONE = 'Africa/Cairo';
const BIG_TABLES = new Set(['audit_logs', 'users', 'subscriptions', 'tenants', 'refresh_sessions', 'subscription_events']);

function databaseUrl(): string {
  if (process.env['NODE_ENV'] === 'production') throw new Error('The plan review never runs in production');
  const raw = process.env['DATABASE_URL'];
  if (raw === undefined || raw === '') throw new Error('DATABASE_URL is not set (see .env.example)');
  if (!DATABASES.includes(DATABASE)) throw new Error(`BENCH_DATABASE must be one of ${DATABASES.join(', ')}`);
  const url = new URL(raw);
  url.pathname = `/${DATABASE}`;
  return url.toString();
}

interface Captured {
  scenario: string;
  sql: string;
  params: unknown[];
}
class Rollback extends Error {}

interface PlanRow {
  table: string;
  type: string;
  key: string | null;
  rows: number;
  extra: string;
}
export interface StatementReport {
  scenario: string;
  sql: string;
  params: unknown[];
  plan: PlanRow[];
  rowsRead: number;
  medianMs: number;
  flags: string[];
}

async function main(): Promise<void> {
  const url = databaseUrl();
  await runMigrations(url);
  const captured: Captured[] = [];
  let scenario = '';
  const pool = mysql.createPool({ uri: url, connectionLimit: 4, timezone: 'Z' });
  const db = drizzle({ client: pool, logger: { logQuery: (sql, params) => captured.push({ scenario, sql, params }) } });
  try {
    await pool.query('ANALYZE TABLE subscriptions, tenants, users, refresh_sessions, subscription_events, audit_logs');
    const one = async (sql: string): Promise<RowDataPacket> => {
      const [rows] = await pool.query<RowDataPacket[]>(sql);
      const row = rows[0];
      if (row === undefined) throw new Error('Seed data is missing. Run perf:seed or load500:seed first.');
      return row;
    };
    const big = await one('SELECT tenant_id AS id, COUNT(*) AS n FROM users WHERE tenant_id IS NOT NULL GROUP BY tenant_id ORDER BY n DESC LIMIT 1');
    const staffUser = await one('SELECT id FROM users WHERE tenant_id IS NULL LIMIT 1');
    const actor = await one('SELECT actor_user_id AS id FROM audit_logs WHERE actor_user_id IS NOT NULL LIMIT 1');
    const span = await one('SELECT MIN(current_period_end) AS lo, MAX(current_period_end) AS hi FROM subscriptions');
    const lo = new Date(span['lo'] as Date).getTime();
    const hi = new Date(span['hi'] as Date).getTime();
    const now = new Date(lo + (hi - lo) / 2);
    const clock = { now: () => now, timeZone: ZONE };
    const bigId = String(big['id']);
    const staff = requirePlatformScope({ kind: 'platform', userId: String(staffUser['id']), role: 'owner' }, 'platform:tenants:read');
    const company = requireTenantScope({ kind: 'tenant', userId: String(staffUser['id']), tenantId: bigId, role: 'owner' });

    const dashboard = createDashboardAdminRepository(db, clock);
    const tenants = createTenantsAdminRepository(db, clock);
    const subscriptions = createSubscriptionsRepository(db, clock);
    const members = createMembersRepository(db, () => now);
    const audit = createAuditAdminRepository(db);
    const overview = createOverviewAdminRepository(db, { now: () => now });
    const staffUsers = createPlatformUsersAdminRepository(db);
    const catalog = createCatalogRepository(db);
    const catalogAdmin = createCatalogAdminRepository(db);
    const profile = createCompanyProfileRepository(db, clock);
    const reminders = createRenewalRemindersRepository(db);

    const all = { within: 'all' as const, includeOverdue: true };
    const drain = async (rows: AsyncIterable<unknown>): Promise<void> => {
      for await (const row of rows) void row;
    };
    const rolledBack = async (action: (tx: typeof db) => Promise<void>): Promise<void> => {
      await db
        .transaction(async (tx) => {
          await action(tx as unknown as typeof db);
          throw new Rollback();
        })
        .catch((error: unknown) => {
          if (!(error instanceof Rollback)) throw error;
        });
    };
    const membersPage = await dashboard.companyMembers(staff, bigId, { limit: 100 });
    const renewalsFirst = await dashboard.renewals(staff, { ...all, limit: 50 });
    const tenantsCreated = await tenants.list(staff, { limit: 100 });
    const tenantsRenewal = await tenants.list(staff, { sort: 'renewal', limit: 100 });
    const total = tenantsCreated.total;
    captured.length = 0;

    const scenarios: Array<[string, () => Promise<unknown>]> = [
      ['dashboard figures', () => dashboard.dashboard(staff)],
      ['renewals: within 30', () => dashboard.renewals(staff, { within: 30, includeOverdue: false, limit: 50 })],
      ['renewals: all + overdue, first page', () => dashboard.renewals(staff, { ...all, limit: 50 })],
      ['renewals: all + overdue, next page', () => dashboard.renewals(staff, { ...all, limit: 50, ...(renewalsFirst.next !== null && { after: renewalsFirst.next }) })],
      ['renewals: status + product', () => dashboard.renewals(staff, { within: 30, includeOverdue: true, status: 'active', productCode: 'stark', limit: 50 })],
      ['calendar month', () => dashboard.calendar(staff, yearMonthOf(now, ZONE))],
      ['calendar day', () => dashboard.calendarDay(staff, calendarDateOf(now, ZONE))],
      ['forecast', () => dashboard.forecast(staff)],
      ['company profile (staff), largest company', () => dashboard.company(staff, bigId)],
      ['company members (staff), first page', () => dashboard.companyMembers(staff, bigId, { limit: 100 })],
      ['company members (staff), next page', () => dashboard.companyMembers(staff, bigId, { limit: 100, ...(membersPage.next !== null && { after: membersPage.next }) })],
      ['company events (staff)', () => dashboard.companyEvents(staff, bigId, { limit: 50 })],
      ['search: company word', () => dashboard.search(staff, 'co', { users: true })],
      ['search: email prefix', () => dashboard.search(staff, 'owner1', { users: true })],
      ['companies: newest, page of 100', () => tenants.list(staff, { limit: 100 })],
      ['companies: newest, next page by cursor', () => tenants.list(staff, { limit: 100, ...(tenantsCreated.next !== null && { after: tenantsCreated.next }) })],
      ['companies: newest, by offset (60% deep)', () => tenants.list(staff, { limit: 20, offset: Math.floor(total * 0.6) })],
      ['companies: by renewal, page of 100', () => tenants.list(staff, { sort: 'renewal', limit: 100 })],
      ['companies: by renewal, next page by cursor', () => tenants.list(staff, { sort: 'renewal', limit: 100, ...(tenantsRenewal.next !== null && { after: tenantsRenewal.next }) })],
      ['companies: by renewal, active only', () => tenants.list(staff, { sort: 'renewal', status: 'active', limit: 20 })],
      ['companies: search word', () => tenants.list(staff, { search: 'company', limit: 20 })],
      ['subscriptions (staff): first page', () => subscriptions.adminList({ limit: 100, offset: 0 })],
      ['subscriptions (staff): active', () => subscriptions.adminList({ status: 'active', limit: 100, offset: 0 })],
      ['subscriptions (staff): by offset (60% deep)', () => subscriptions.adminList({ limit: 100, offset: Math.floor(total * 0.6) })],
      ['subscriptions (staff): same depth by cursor', async () => {
        const [edge] = await subscriptions.adminList({ limit: 1, offset: Math.floor(total * 0.6) });
        if (edge !== undefined) await subscriptions.adminList({ limit: 100, offset: 0, before: { at: edge.createdAt, id: edge.id } });
      }],
      ['subscriptions of the company', () => subscriptions.listForTenant(company)],
      ['members: first page', () => members.list(company, { limit: 100, offset: 0 })],
      ['members: last page by offset', () => members.list(company, { limit: 100, offset: Math.max(0, Number(big['n']) - 100) })],
      ['members: seat usage', () => members.seatUsage(company)],
      ['company profile (own)', () => profile.getOwn(company)],
      ['audit: first page', () => audit.list({ limit: 100, offset: 0 })],
      ['audit: one company', () => audit.list({ tenantId: bigId, limit: 100, offset: 0 })],
      ['audit: one actor', () => audit.list({ actorUserId: String(actor['id']), limit: 100, offset: 0 })],
      ['audit: one action', () => audit.list({ action: 'auth.login', limit: 100, offset: 0 })],
      ['overview counts', () => overview.summary()],
      ['platform staff list', () => staffUsers.list(staff)],
      ['public catalog: products', () => catalog.listProducts()],
      ['public catalog: plans', () => catalog.listPlans('stark')],
      ['admin catalog', () => catalogAdmin.listCatalog({ limit: 100, offset: 0 })],
      ['reminder job: candidates', async () => {
        const page = await reminders.candidates({ from: now, before: new Date(now.getTime() + 15 * 86_400_000), limit: 200 });
        await reminders.ownerEmails([...new Set(page.items.map((item) => item.tenantId))]);
      }],
      ['export: companies', () => rolledBack(async (tx) => drain((await createDashboardAdminRepository(tx, clock).exportCompanies(staff, {})).rows))],
      ['export: renewals', () => rolledBack(async (tx) => drain((await createDashboardAdminRepository(tx, clock).exportRenewals(staff, all)).rows))],
    ];
    for (const [name, action] of scenarios) {
      scenario = name;
      await action();
    }
    scenario = '';

    const handlerReads = async (connection: mysql.PoolConnection): Promise<number> => {
      const [rows] = await connection.query<RowDataPacket[]>("SHOW SESSION STATUS LIKE 'Handler_read%'");
      return rows.reduce((sum, row) => sum + Number(row['Value']), 0);
    };
    const reports: StatementReport[] = [];
    const seen = new Set<string>();
    const connection = await pool.getConnection();
    try {
      for (const query of captured) {
        if (!/^\s*select\b/i.test(query.sql)) continue;
        // The same statement text with other values (another batch of an export) is reviewed once per scenario.
        const key = `${query.scenario}|${query.sql}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const [planRows] = await connection.query<RowDataPacket[]>(`EXPLAIN ${query.sql}`, query.params);
        const plan = planRows.map((row) => ({
          table: String(row['table']),
          type: String(row['type']),
          key: row['key'] === null ? null : String(row['key']),
          rows: Number(row['rows'] ?? 0),
          extra: String(row['Extra'] ?? ''),
        }));
        await connection.query(query.sql, query.params);
        const before = await handlerReads(connection);
        await connection.query(query.sql, query.params);
        const rowsRead = (await handlerReads(connection)) - before;
        const times: number[] = [];
        for (let run = 0; run < RUNS; run += 1) {
          const started = performance.now();
          await connection.query(query.sql, query.params);
          times.push(performance.now() - started);
        }
        times.sort((a, b) => a - b);
        const flags: string[] = [];
        for (const row of plan) {
          if (BIG_TABLES.has(row.table) && row.type === 'ALL') flags.push(`full scan of ${row.table}`);
          if (BIG_TABLES.has(row.table) && row.type === 'index') flags.push(`full index scan of ${row.table} (${row.key})`);
          if (/Using filesort/.test(row.extra)) flags.push(`filesort (${row.table})`);
          if (/Using temporary/.test(row.extra)) flags.push(`temporary table (${row.table})`);
        }
        reports.push({ scenario: query.scenario, sql: query.sql, params: query.params, plan, rowsRead, medianMs: times[Math.floor(times.length / 2)] ?? 0, flags });
      }
    } finally {
      connection.release();
    }

    const [sizes] = await pool.query<RowDataPacket[]>(
      "SELECT 'tenants' AS t, COUNT(*) AS n FROM tenants UNION ALL SELECT 'users', COUNT(*) FROM users " +
        "UNION ALL SELECT 'subscriptions', COUNT(*) FROM subscriptions UNION ALL SELECT 'subscription_events', COUNT(*) FROM subscription_events " +
        "UNION ALL SELECT 'refresh_sessions', COUNT(*) FROM refresh_sessions UNION ALL SELECT 'audit_logs', COUNT(*) FROM audit_logs",
    );
    print(`database: ${DATABASE}; rows: ${sizes.map((row) => `${row['t']}=${row['n']}`).join(', ')}`);
    print(`clock: ${now.toISOString()} (${ZONE}); largest company: ${big['n']} users; runs per statement: ${RUNS}`);
    print('');
    print('| scenario | # | median ms | rows read | plan (table: access, index, est. rows, extra) | flags |');
    print('|---|---|---|---|---|---|');
    let index = 0;
    let last = '';
    for (const report of reports) {
      index = report.scenario === last ? index + 1 : 1;
      last = report.scenario;
      const plan = report.plan.map((row) => `${row.table}: ${row.type}, ${row.key ?? 'no index'}, ${row.rows}${row.extra === '' ? '' : `, ${row.extra}`}`).join('; ');
      print(`| ${report.scenario} | ${index} | ${report.medianMs.toFixed(2)} | ${report.rowsRead} | ${plan} | ${report.flags.join('; ') || '-'} |`);
    }
    const out = process.env['EXPLAIN_OUT'];
    if (out !== undefined && out !== '') writeFileSync(out, JSON.stringify({ database: DATABASE, now, reports }, null, 2));
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
  process.exit(1);
});
