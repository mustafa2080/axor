import { sql } from 'drizzle-orm';
import type { Database } from '../database/client.js';

/** Child tables first. Used to wipe the dedicated test database between tests. */
export const DOMAIN_TABLES = [
  'shared_counters',
  'job_leases',
  'audit_logs',
  'renewal_reminders',
  'idempotency_keys',
  'site_settings',
  'announcements',
  'support_messages',
  'support_tickets',
  'trial_claims',
  'subscription_events',
  'subscriptions',
  'system_sign_in_codes',
  'auth_tokens',
  'refresh_sessions',
  'user_recovery_codes',
  'user_mfa',
  'users',
  'plan_versions',
  'plans',
  'business_activities',
  'products',
  'tenants',
] as const;

/** Up to this many rows a DELETE is far cheaper than TRUNCATE, which drops and recreates the table's file. */
const DELETE_UP_TO = 1000;

/**
 * Always truncated, because of their FULLTEXT index: InnoDB remembers the rows a DELETE removed from
 * that index, and after a server restart an empty table hands out the same internal row numbers
 * again. New companies then count as deleted and no search finds them (seen 2026-12-23).
 */
const ALWAYS_TRUNCATE = ['tenants', 'support_tickets'];

/**
 * Empties every domain table. Only ever call this against axor_test (src/test/setup.ts forces it).
 * Small tables are emptied with DELETE (measured on Windows, 2026-12-23: 20 TRUNCATEs take about
 * 1.1 s, the same 20 DELETEs about 10 ms). A bulk-loaded table is still truncated, so no deleted
 * rows are left behind to disturb the query-plan tests. No table has an auto-increment to reset.
 * FOREIGN_KEY_CHECKS is a per-connection setting, so everything runs inside one transaction
 * to guarantee the pool hands every statement the same connection.
 */
export async function truncateDomainTables(db: Database['db']): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`SET FOREIGN_KEY_CHECKS = 0`);
    const [large] = (await tx.execute(
      sql.raw(
        DOMAIN_TABLES.map(
          (table) =>
            `SELECT '${table}' AS name FROM DUAL WHERE ` +
            `(SELECT COUNT(*) FROM (SELECT 1 FROM \`${table}\` LIMIT ${DELETE_UP_TO + 1}) few) > ${DELETE_UP_TO}`,
        ).join(' UNION ALL '),
      ),
    )) as unknown as [Array<{ name: string }>];
    const names = new Set([...ALWAYS_TRUNCATE, ...large.map((row) => row.name)]);
    for (const table of DOMAIN_TABLES) {
      await tx.execute(sql.raw(`${names.has(table) ? 'TRUNCATE TABLE' : 'DELETE FROM'} \`${table}\``));
    }
    await tx.execute(sql`SET FOREIGN_KEY_CHECKS = 1`);
  });
}
