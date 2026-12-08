import { mysqlTable, varchar } from 'drizzle-orm/mysql-core';
import { dateTime } from './columns.js';

/**
 * One row per periodic job (ADR-0040). Before a pass, an instance takes the lease with a single
 * conditional UPDATE; the others see it taken (or see that the job already ran in this interval)
 * and skip. A crashed holder is replaced when `leased_until` passes. All times are the database's
 * clock, so instances with slightly different clocks still agree.
 */
export const jobLeases = mysqlTable('job_leases', {
  name: varchar('name', { length: 64 }).primaryKey(),
  holder: varchar('holder', { length: 64 }).notNull(),
  leasedUntil: dateTime('leased_until').notNull(),
  lastStartedAt: dateTime('last_started_at').notNull(),
  lastFinishedAt: dateTime('last_finished_at').notNull(),
});
