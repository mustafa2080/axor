import { index, mysqlTable, varchar } from 'drizzle-orm/mysql-core';
import { dateTime, id, uuidRef } from './columns.js';
import type { AnnouncementLevel } from './enums.js';
import { tenants } from './tenants.js';

/**
 * A notice from platform staff to every company, or to one (ADR-0066). What a person has already
 * seen is one timestamp on their account (`users.notifications_seen_at`), not a row per reader:
 * a notice to a million people stays one row.
 */
export const announcements = mysqlTable(
  'announcements',
  {
    id: id(),
    /** The one company it is for; null = every company. */
    tenantId: uuidRef('tenant_id').references(() => tenants.id),
    level: varchar('level', { length: 20 }).$type<AnnouncementLevel>().notNull(),
    title: varchar('title', { length: 120 }).notNull(),
    body: varchar('body', { length: 1000 }).notNull(),
    /** Staff author. No foreign key: a notice outlives the account that wrote it. */
    createdBy: uuidRef('created_by').notNull(),
    createdAt: dateTime('created_at').notNull(),
    /** Not shown from this moment on; null = shown until staff end it. */
    endsAt: dateTime('ends_at'),
  },
  (t) => [
    index('announcements_tenant_created_idx').on(t.tenantId, t.createdAt, t.id),
    index('announcements_created_idx').on(t.createdAt, t.id),
  ],
);
