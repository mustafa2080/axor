import { char, index, int, mysqlTable, primaryKey, varchar } from 'drizzle-orm/mysql-core';
import { dateTime } from './columns.js';

/**
 * Counters every API instance shares (ADR-0040): failed sign-ins, registrations per address, email
 * requests, and the per-address ceiling of the auth routes. In one process these lived in memory;
 * with two instances behind a load balancer each would count on its own and every limit would
 * silently double.
 *
 * `counterKey` is the SHA-256 of the real key (an address, an email, a user id), so the table never
 * holds an email or an IP address. Rows are short-lived: the purge job deletes them once the window
 * and the escalation memory have both passed. No column is nullable: "no strikes" is strikes = 0.
 */
export const sharedCounters = mysqlTable(
  'shared_counters',
  {
    bucket: varchar('bucket', { length: 40 }).notNull(),
    counterKey: char('counter_key', { length: 64 }).notNull(),
    hits: int('hits', { unsigned: true }).notNull(),
    resetAt: dateTime('reset_at').notNull(),
    // Escalating blocks (ADR-0004 §6): how many times this key was blocked, and until when that is
    // remembered. `strikes = 0` means never blocked.
    strikes: int('strikes', { unsigned: true }).notNull().default(0),
    strikesForgetAt: dateTime('strikes_forget_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.bucket, t.counterKey] }),
    // The purge job deletes by `strikes_forget_at` (never earlier than `reset_at`).
    index('shared_counters_forget_at_idx').on(t.strikesForgetAt),
  ],
);
