import { index, int, mysqlTable, uniqueIndex } from 'drizzle-orm/mysql-core';
import { dateTime, id, uuidRef } from './columns.js';
import { subscriptions } from './subscriptions.js';

/**
 * One row per renewal reminder that was sent (ADR-0051): the marker that makes "each
 * (subscription, lead day) once" true across instances and restarts. `period_end` is part of the
 * key, so a subscription that was renewed gets reminders again for its new period. Every date is
 * written by the application.
 */
export const renewalReminders = mysqlTable(
  'renewal_reminders',
  {
    id: id(),
    subscriptionId: uuidRef('subscription_id')
      .notNull()
      .references(() => subscriptions.id),
    /** The configured lead (days before the end) this reminder was sent for. */
    leadDays: int('lead_days', { unsigned: true }).notNull(),
    /** The end date the reminder was about. */
    periodEnd: dateTime('period_end').notNull(),
    sentAt: dateTime('sent_at').notNull(),
  },
  (t) => [
    uniqueIndex('renewal_reminders_once_uq').on(t.subscriptionId, t.leadDays, t.periodEnd),
    index('renewal_reminders_sent_at_idx').on(t.sentAt),
  ],
);
