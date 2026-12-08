import { index, mysqlTable, varchar } from 'drizzle-orm/mysql-core';
import { createdAt, dateTime, id, updatedAt } from './columns.js';
import type { TenantStatus } from './enums.js';

export const tenants = mysqlTable(
  'tenants',
  {
    id: id(),
    name: varchar('name', { length: 200 }).notNull(),
    status: varchar('status', { length: 20 }).$type<TenantStatus>().notNull().default('active'),
    /** Closing a company only sets status = closed and this timestamp; data is retained (ADR-0003 #5). */
    closedAt: dateTime('closed_at'),
    // Contact and identity details (migration 0014, ADR-0049). All optional: a company that never
    // filled them in has NULL, never an empty string (ADR-0038).
    contactEmail: varchar('contact_email', { length: 320 }),
    contactPhone: varchar('contact_phone', { length: 32 }),
    city: varchar('city', { length: 100 }),
    address: varchar('address', { length: 300 }),
    commercialRegistrationNo: varchar('commercial_registration_no', { length: 50 }),
    /** Internal note written by platform staff. NEVER returned to the company (ADR-0049). */
    staffNote: varchar('staff_note', { length: 2000 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // Admin company list: newest first, optionally one status (ADR-0018). The id keeps the sort total.
    index('tenants_created_idx').on(t.createdAt, t.id),
    index('tenants_status_created_idx').on(t.status, t.createdAt, t.id),
    // Company search when the text has no searchable word: "name starts with" (ADR-0035).
    // The word search itself uses the FULLTEXT index `tenants_name_ft`, which Drizzle cannot
    // declare: it lives only in migration 0011 and is asserted by query-plans.integration.test.ts.
    index('tenants_name_idx').on(t.name, t.id),
  ],
);
