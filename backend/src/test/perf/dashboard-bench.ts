/**
 * Timings of the platform dashboard queries on the seeded perf database
 * (docs/performance/dashboard-queries.md, ADR-0049).
 *
 *   pnpm --filter backend perf:seed                       # once: 20k companies in axor_perf
 *   pnpm --filter backend exec tsx --env-file-if-exists=../.env src/test/perf/dashboard-bench.ts
 *
 * Read-only apart from the two exports, which write one audit row each inside a transaction that
 * is rolled back. Never runs in production and only ever touches the `axor_perf` database.
 */
import { drizzle } from 'drizzle-orm/mysql2';
import mysql, { type RowDataPacket } from 'mysql2/promise';
import { performance } from 'node:perf_hooks';
import { runMigrations } from '../../database/migrate.js';
import { createAuditAdminRepository } from '../../database/repositories/audit-admin.repository.js';
import { createCompanyProfileRepository } from '../../database/repositories/company-profile.repository.js';
import { createDashboardAdminRepository } from '../../database/repositories/dashboard-admin.repository.js';
import { createMembersRepository } from '../../database/repositories/members.repository.js';
import { createRenewalRemindersRepository } from '../../database/repositories/renewal-reminders.repository.js';
import { createSubscriptionsRepository } from '../../database/repositories/subscriptions.repository.js';
import { createTenantsAdminRepository } from '../../database/repositories/tenants-admin.repository.js';
import { yearMonthOf } from '../../domain/calendar.js';
import { requirePlatformScope } from '../../domain/platform-scope.js';
import { requireTenantScope } from '../../modules/authz/tenant-scope.js';

// `BENCH_DATABASE=axor_load` runs the same cases on the 500 x 300 data (load500:seed). Only these
// two scratch databases are ever accepted.
const BENCH_DATABASES = ['axor_perf', 'axor_load'];
const PERF_DATABASE = process.env['BENCH_DATABASE'] ?? 'axor_perf';
/** `BENCH_ONLY=tenants` keeps the cases whose name contains the text. */
const ONLY = process.env['BENCH_ONLY'];
const RUNS = 30;
const ZONE = 'Africa/Cairo';

function print(line: string): void {
  process.stdout.write(`${line}\n`);
}

function perfDatabaseUrl(): string {
  if (process.env['NODE_ENV'] === 'production') throw new Error('The bench never runs in production');
  const raw = process.env['DATABASE_URL'];
  if (raw === undefined || raw === '') throw new Error('DATABASE_URL is not set (see .env.example)');
  if (!BENCH_DATABASES.includes(PERF_DATABASE)) throw new Error(`BENCH_DATABASE must be one of ${BENCH_DATABASES.join(', ')}`);
  const url = new URL(raw);
  url.pathname = `/${PERF_DATABASE}`;
  return url.toString();
}

interface Captured {
  sql: string;
  params: unknown[];
}

class Rollback extends Error {}

async function main(): Promise<void> {
  const url = perfDatabaseUrl();
  await runMigrations(url);
  const captured: Captured[] = [];
  const pool = mysql.createPool({ uri: url, connectionLimit: 4, timezone: 'Z' });
  const db = drizzle({ client: pool, logger: { logQuery: (sql, params) => captured.push({ sql, params }) } });
  try {
    await pool.query('ANALYZE TABLE subscriptions, tenants, users, refresh_sessions, subscription_events');
    const one = async <T extends RowDataPacket>(sql: string): Promise<T> => {
      const [rows] = await pool.query<T[]>(sql);
      const row = rows[0];
      if (row === undefined) throw new Error('Seed data is missing. Run perf:seed first.');
      return row;
    };
    const big = await one<RowDataPacket>(
      'SELECT tenant_id AS id, COUNT(*) AS n FROM users WHERE tenant_id IS NOT NULL GROUP BY tenant_id ORDER BY n DESC LIMIT 1',
    );
    const staffUser = await one<RowDataPacket>('SELECT id FROM users WHERE tenant_id IS NULL LIMIT 1');
    // The middle of the seeded end dates, so every window (overdue, 7, 14, 30) holds rows.
    const span = await one<RowDataPacket>(
      'SELECT MIN(current_period_end) AS lo, MAX(current_period_end) AS hi, COUNT(*) AS n FROM subscriptions',
    );
    const lo = new Date(span['lo'] as Date).getTime();
    const hi = new Date(span['hi'] as Date).getTime();
    const now = new Date(lo + (hi - lo) / 2);
    const clock = { now: () => now, timeZone: ZONE };
    const staff = requirePlatformScope(
      { kind: 'platform', userId: String(staffUser['id']), role: 'owner' },
      'platform:tenants:read',
    );
    const dashboard = createDashboardAdminRepository(db, clock);
    const profile = createCompanyProfileRepository(db, clock);
    const reminders = createRenewalRemindersRepository(db);
    const bigScope = requireTenantScope({
      kind: 'tenant',
      userId: String(staffUser['id']),
      tenantId: String(big['id']),
      role: 'owner',
    });
    const all = { within: 'all' as const, includeOverdue: true };
    const firstPage = await dashboard.renewals(staff, { ...all, limit: 50 });
    // A position deep in the list: page 100 of 50.
    let deep = firstPage.next;
    for (let page = 0; page < 99 && deep !== null; page += 1) {
      deep = (await dashboard.renewals(staff, { ...all, limit: 50, after: deep })).next;
    }
    // The staff companies list (ADR-0054): first page and a page deep in the list, in both orders.
    const tenants = createTenantsAdminRepository(db, clock);
    const deepCursor = async (sort: 'created' | 'renewal', pages: number) => {
      let next = (await tenants.list(staff, { sort, limit: 100 })).next;
      for (let page = 1; page < pages && next !== null; page += 1) {
        next = (await tenants.list(staff, { sort, limit: 100, after: next })).next;
      }
      return next;
    };
    const total = (await tenants.list(staff, { limit: 1 })).total;
    // About 60% of the way through the list, at most 60 pages of 100.
    const deepPages = Math.max(2, Math.min(60, Math.floor((total * 0.6) / 100)));
    const deepCreated = await deepCursor('created', deepPages);
    const deepRenewal = await deepCursor('renewal', deepPages);
    const subscriptions = createSubscriptionsRepository(db, clock);
    const companyMembers = createMembersRepository(db);
    const audit = createAuditAdminRepository(db);
    const busiest = await one<RowDataPacket>('SELECT action, COUNT(*) AS n FROM audit_logs GROUP BY action ORDER BY n DESC LIMIT 1');
    const names = await pool.query<RowDataPacket[]>('SELECT name FROM tenants LIMIT 2000');
    const words = new Map<string, number>();
    for (const row of names[0]) for (const word of String(row['name']).split(/[^\p{L}\p{N}]+/u)) if (word.length >= 3) words.set(word, (words.get(word) ?? 0) + 1);
    const commonWord = [...words].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'company';
    const busy = await one<RowDataPacket>('SELECT tenant_id AS id, COUNT(*) AS n, MAX(created_at) AS last FROM audit_logs WHERE tenant_id IS NOT NULL GROUP BY tenant_id ORDER BY n DESC LIMIT 1');
    const day = new Date(new Date(busy['last'] as Date).getTime() - 86_400_000);
    const busyScope = requireTenantScope({ kind: 'tenant', userId: String(staffUser['id']), tenantId: String(busy['id']), role: 'owner' });
    const members = await dashboard.companyMembers(staff, String(big['id']), { limit: 100 });

    const drain = async (rows: AsyncIterable<unknown>): Promise<number> => {
      let n = 0;
      for await (const row of rows) if (row !== undefined) n += 1;
      return n;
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

    const cases: Array<[name: string, runs: number, action: () => Promise<unknown>]> = [
      ['GET /admin/dashboard', RUNS, () => dashboard.dashboard(staff)],
      ['GET /admin/renewals (within 30, page 1 of 50)', RUNS, () => dashboard.renewals(staff, { within: 30, includeOverdue: false, limit: 50 })],
      ['GET /admin/renewals (all + overdue, page 1 of 50)', RUNS, () => dashboard.renewals(staff, { ...all, limit: 50 })],
      ['GET /admin/renewals (all + overdue, page 100 of 50)', RUNS, () => dashboard.renewals(staff, { ...all, limit: 50, ...(deep !== null && { after: deep }) })],
      ['GET /admin/renewals (status=active, product filter)', RUNS, () => dashboard.renewals(staff, { within: 30, includeOverdue: true, status: 'active', productCode: 'stark', limit: 50 })],
      ['GET /admin/renewals/calendar (one month)', RUNS, () => dashboard.calendar(staff, yearMonthOf(now, ZONE))],
      ['GET /admin/renewals/forecast (30 days)', RUNS, () => dashboard.forecast(staff)],
      ['GET /admin/tenants/:id (largest company)', RUNS, () => dashboard.company(staff, String(big['id']))],
      ['GET /admin/tenants/:id/members (page 1 of 100)', RUNS, () => dashboard.companyMembers(staff, String(big['id']), { limit: 100 })],
      ['GET /admin/tenants/:id/members (page 2 of 100)', RUNS, () => dashboard.companyMembers(staff, String(big['id']), { limit: 100, ...(members.next !== null && { after: members.next }) })],
      ['GET /admin/tenants/:id/events (page of 50)', RUNS, () => dashboard.companyEvents(staff, String(big['id']), { limit: 50 })],
      ['GET /admin/tenants (newest first, page 1 of 20)', RUNS, () => tenants.list(staff, { limit: 20 })],
      ['GET /admin/tenants (newest first, page 1 of 100)', RUNS, () => tenants.list(staff, { limit: 100 })],
      [`GET /admin/tenants (newest first, 20 after ${deepPages * 100} rows, by cursor)`, RUNS, () => tenants.list(staff, { limit: 20, ...(deepCreated !== null && { after: deepCreated }) })],
      ['GET /admin/tenants (sort=renewal, page 1 of 20)', RUNS, () => tenants.list(staff, { sort: 'renewal', limit: 20 })],
      ['GET /admin/tenants (sort=renewal, page 1 of 100)', RUNS, () => tenants.list(staff, { sort: 'renewal', limit: 100 })],
      [`GET /admin/tenants (sort=renewal, 20 after ${deepPages * 100} rows, by cursor)`, RUNS, () => tenants.list(staff, { sort: 'renewal', limit: 20, ...(deepRenewal !== null && { after: deepRenewal }) })],
      ['GET /admin/tenants (sort=renewal, status=active, page 1 of 20)', RUNS, () => tenants.list(staff, { sort: 'renewal', status: 'active', limit: 20 })],
      ['GET /admin/tenants (sort=renewal, search "co", page 1 of 20)', RUNS, () => tenants.list(staff, { sort: 'renewal', search: 'co', limit: 20 })],
      ['GET /admin/search (company word)', RUNS, () => dashboard.search(staff, 'co', { users: true })],
      ['GET /admin/search (email prefix)', RUNS, () => dashboard.search(staff, 'owner1', { users: true })],
      ['GET /company/profile (largest company)', RUNS, () => profile.getOwn(bigScope)],
      // Search and filters (ADR-0068). The word most seeded company names share: the worst case of a search.
      ['filters: /admin/subscriptions (search in every name)', RUNS, () => subscriptions.adminList({ limit: 20, offset: 0, search: commonWord })],
      // Eight words with every spelling each: the longest query the search builds.
      ['filters: /admin/subscriptions (eight Arabic words, every spelling)', RUNS, () => subscriptions.adminList({ limit: 20, offset: 0, search: 'احمده اسلامه امله اسعده اشرفه اكرمه انوره ايمنه' })],
      ['filters: /admin/subscriptions (one system)', RUNS, () => subscriptions.adminList({ limit: 20, offset: 0, productCode: 'stark' })],
      ['filters: /admin/subscriptions (one system, one status)', RUNS, () => subscriptions.adminList({ limit: 20, offset: 0, productCode: 'stark', status: 'expired' })],
      ['filters: /admin/renewals (search in every name)', RUNS, () => dashboard.renewals(staff, { within: 30, includeOverdue: true, search: commonWord, limit: 50 })],
      ['filters: /members (part of an email, largest company)', RUNS, () => companyMembers.list(bigScope, { limit: 50, offset: 0, search: 'zz-none' })],
      ['filters: /members (one role, largest company)', RUNS, () => companyMembers.list(bigScope, { limit: 50, offset: 0, role: 'owner' })],
      ['filters: /admin/audit-logs (one action)', RUNS, () => audit.list({ limit: 50, offset: 0, action: String(busiest['action']) })],
      ['filters: /admin/audit-logs (action that never happened)', RUNS, () => audit.list({ limit: 50, offset: 0, action: 'nothing.like_it' })],
      ['filters: /admin/audit-logs (days)', RUNS, () => audit.list({ limit: 50, offset: 0, since: day, until: new Date(day.getTime() + 86_400_000) })],
      ['filters: /company/audit-logs (action that never happened, busiest company)', RUNS, () => profile.listOwnAudit(busyScope, { limit: 50, action: 'nothing.like_it' })],
      ['filters: /company/audit-logs (days, busiest company)', RUNS, () => profile.listOwnAudit(busyScope, { limit: 50, since: day, until: new Date(day.getTime() + 86_400_000) })],
      ['reminder job: one batch of 200 candidates + owners', RUNS, async () => {
        const page = await reminders.candidates({ from: now, before: new Date(now.getTime() + 15 * 86_400_000), limit: 200 });
        await reminders.ownerEmails(page.items.map((item) => item.tenantId));
      }],
      ['GET /admin/exports/companies.csv (all rows read)', 3, () => rolledBack(async (tx) => {
        const out = await createDashboardAdminRepository(tx, clock).exportCompanies(staff, {});
        await drain(out.rows);
      })],
      ['GET /admin/exports/renewals.csv (all + overdue, all rows read)', 3, () => rolledBack(async (tx) => {
        const out = await createDashboardAdminRepository(tx, clock).exportRenewals(staff, all);
        await drain(out.rows);
      })],
    ];

    const [sizes] = await pool.query<RowDataPacket[]>(
      "SELECT 'tenants' AS t, COUNT(*) AS n FROM tenants UNION ALL SELECT 'users', COUNT(*) FROM users " +
        "UNION ALL SELECT 'subscriptions', COUNT(*) FROM subscriptions UNION ALL SELECT 'subscription_events', COUNT(*) FROM subscription_events " +
        "UNION ALL SELECT 'refresh_sessions', COUNT(*) FROM refresh_sessions UNION ALL SELECT 'audit_logs', COUNT(*) FROM audit_logs",
    );
    print(`rows: ${sizes.map((row) => `${row['t']}=${row['n']}`).join(', ')}`);
    print(`clock: ${now.toISOString()} (${ZONE}); largest company: ${big['n']} users; busiest trail: ${busy['n']} rows; common word in ${words.get(commonWord) ?? 0} of ${names[0].length} names; runs per query: ${RUNS}`);
    print('');
    print('| query | statements | median ms | p95 ms | max ms | plan (driving table: access, index) |');
    print('|---|---|---|---|---|---|');
    for (const [name, runs, action] of cases) {
      if (ONLY !== undefined && !name.includes(ONLY)) continue;
      await action(); // warm-up
      const times: number[] = [];
      let statements = 0;
      for (let run = 0; run < runs; run += 1) {
        captured.length = 0;
        const started = performance.now();
        await action();
        times.push(performance.now() - started);
        statements = captured.length;
      }
      times.sort((a, b) => a - b);
      const at = (q: number) => times[Math.min(times.length - 1, Math.floor(q * times.length))] ?? 0;
      const plans: string[] = [];
      const seen = new Set<string>();
      for (const query of captured.filter((entry) => /^\s*select\b/i.test(entry.sql))) {
        if (seen.has(query.sql)) continue;
        seen.add(query.sql);
        const [rows] = await pool.query<RowDataPacket[]>(`EXPLAIN ${query.sql}`, query.params);
        const driving = rows[0];
        if (driving !== undefined) plans.push(`${driving['table']}: ${driving['type']}, ${driving['key'] ?? 'no index'}`);
        if (plans.length >= 5) break;
      }
      print(
        `| ${name} | ${statements} | ${at(0.5).toFixed(1)} | ${at(0.95).toFixed(1)} | ${(times.at(-1) ?? 0).toFixed(1)} | ${plans.join('; ')} |`,
      );
    }
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
  process.exit(1);
});
