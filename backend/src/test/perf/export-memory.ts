/**
 * Round 6: how much memory and time a full CSV export costs. Drains the real export generators on
 * `axor_perf` / `axor_load` and samples the heap after every row batch.
 *
 *   BENCH_DATABASE=axor_perf pnpm --filter backend exec tsx --expose-gc --env-file-if-exists=../.env src/test/perf/export-memory.ts
 *
 * The export writes one audit row; the whole thing runs in a transaction that is rolled back.
 */
import { drizzle } from 'drizzle-orm/mysql2';
import mysql, { type RowDataPacket } from 'mysql2/promise';
import { performance } from 'node:perf_hooks';
import { createDashboardAdminRepository } from '../../database/repositories/dashboard-admin.repository.js';
import { requirePlatformScope } from '../../domain/platform-scope.js';

const DATABASES = ['axor_perf', 'axor_load'];
const DATABASE = process.env['BENCH_DATABASE'] ?? 'axor_perf';
class Rollback extends Error {}

async function main(): Promise<void> {
  if (process.env['NODE_ENV'] === 'production') throw new Error('Never runs in production');
  if (!DATABASES.includes(DATABASE)) throw new Error(`BENCH_DATABASE must be one of ${DATABASES.join(', ')}`);
  const url = new URL(process.env['DATABASE_URL'] ?? '');
  url.pathname = `/${DATABASE}`;
  const pool = mysql.createPool({ uri: url.toString(), connectionLimit: 2, timezone: 'Z' });
  const db = drizzle({ client: pool });
  const collect = (globalThis as { gc?: () => void }).gc;
  try {
    const [staffRows] = await pool.query<RowDataPacket[]>('SELECT id FROM users WHERE tenant_id IS NULL LIMIT 1');
    const [span] = await pool.query<RowDataPacket[]>('SELECT MIN(current_period_end) AS lo, MAX(current_period_end) AS hi FROM subscriptions');
    const lo = new Date(span[0]?.['lo'] as Date).getTime();
    const hi = new Date(span[0]?.['hi'] as Date).getTime();
    const now = new Date(lo + (hi - lo) / 2);
    const staff = requirePlatformScope({ kind: 'platform', userId: String(staffRows[0]?.['id']), role: 'owner' }, 'platform:tenants:read');
    for (const kind of ['companies', 'renewals'] as const) {
      collect?.();
      const base = process.memoryUsage().heapUsed;
      let peak = base;
      let rows = 0;
      const held: string[] = [];
      const started = performance.now();
      await db
        .transaction(async (tx) => {
          const repository = createDashboardAdminRepository(tx as unknown as typeof db, { now: () => now, timeZone: 'Africa/Cairo' });
          const out =
            kind === 'companies'
              ? await repository.exportCompanies(staff, {})
              : await repository.exportRenewals(staff, { within: 'all', includeOverdue: true });
          for await (const row of out.rows) {
            if (row !== undefined) rows += 1;
            if (rows % 500 === 0) peak = Math.max(peak, process.memoryUsage().heapUsed);
            // What is still HELD after a collection, every 5,000 rows: flat means streaming.
            if (rows % 5000 === 0 && collect !== undefined) {
              collect();
              held.push(((process.memoryUsage().heapUsed - base) / 1048576).toFixed(1));
            }
          }
          throw new Rollback();
        })
        .catch((error: unknown) => {
          if (!(error instanceof Rollback)) throw error;
        });
      const ms = performance.now() - started;
      process.stdout.write(
        `${DATABASE} ${kind}: ${rows} rows in ${ms.toFixed(0)} ms; heap before ${(base / 1048576).toFixed(1)} MB, peak ${(peak / 1048576).toFixed(1)} MB (+${((peak - base) / 1048576).toFixed(1)} MB, garbage included); held after a collection every 5,000 rows: ${held.join(', ') || '-'} MB\n`,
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
