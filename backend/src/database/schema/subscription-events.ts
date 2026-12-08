import { index, mysqlTable, varchar } from 'drizzle-orm/mysql-core';
import { createdAt, id, uuidRef } from './columns.js';
import type { SubscriptionStatus } from './enums.js';
import { subscriptions } from './subscriptions.js';
import { tenants } from './tenants.js';
import { users } from './users.js';

/** Append-only history of subscription state changes. */
export const subscriptionEvents = mysqlTable(
  'subscription_events',
  {
    id: id(),
    subscriptionId: uuidRef('subscription_id')
      .notNull()
      .references(() => subscriptions.id),
    tenantId: uuidRef('tenant_id')
      .notNull()
      .references(() => tenants.id),
    type: varchar('type', { length: 50 }).notNull(),
    /** Null only for the first event of a subscription (there was no status before it). */
    fromStatus: varchar('from_status', { length: 20 }).$type<SubscriptionStatus>(),
    /** Every event ends in a status, so this is never null (migration 0012, ADR-0038). */
    toStatus: varchar('to_status', { length: 20 }).$type<SubscriptionStatus>().notNull(),
    actorUserId: uuidRef('actor_user_id').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index('subscription_events_sub_created_idx').on(t.subscriptionId, t.createdAt),
    // A company's timeline for staff, newest first with keyset paging (ADR-0049).
    index('subscription_events_tenant_created_idx').on(t.tenantId, t.createdAt, t.id),
  ],
);
