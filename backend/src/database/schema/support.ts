import { index, int, mysqlTable, varchar } from 'drizzle-orm/mysql-core';
import { createdAt, dateTime, id, uuidRef } from './columns.js';
import type { TicketKind, TicketSide, TicketStatus } from './enums.js';
import { tenants } from './tenants.js';
import { users } from './users.js';

/**
 * A company's request to the platform (ADR-0066): a question, a technical problem, a renewal or an
 * upgrade. Company data: every company read and write is filtered by `tenant_id`.
 */
export const supportTickets = mysqlTable(
  'support_tickets',
  {
    id: id(),
    tenantId: uuidRef('tenant_id')
      .notNull()
      .references(() => tenants.id),
    openedBy: uuidRef('opened_by')
      .notNull()
      .references(() => users.id),
    kind: varchar('kind', { length: 20 }).$type<TicketKind>().notNull(),
    subject: varchar('subject', { length: 150 }).notNull(),
    status: varchar('status', { length: 20 }).$type<TicketStatus>().notNull().default('open'),
    /** Written with the message in the same transaction, so a list never reads the messages. */
    lastMessageAt: dateTime('last_message_at').notNull(),
    lastMessageSide: varchar('last_message_side', { length: 20 }).$type<TicketSide>().notNull(),
    messageCount: int('message_count', { unsigned: true }).notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [
    // The company's list, newest activity first, with and without a status filter.
    index('support_tickets_tenant_last_idx').on(t.tenantId, t.lastMessageAt, t.id),
    index('support_tickets_tenant_status_idx').on(t.tenantId, t.status, t.lastMessageAt, t.id),
    // The staff queue: one status (or all of them) by time.
    index('support_tickets_status_last_idx').on(t.status, t.lastMessageAt, t.id),
    index('support_tickets_last_idx').on(t.lastMessageAt, t.id),
    // Staff search the subject by word through the FULLTEXT index `support_tickets_subject_ft`, which
    // Drizzle cannot declare: it lives only in migration 0020 (like `tenants_name_ft`).
  ],
);

export const supportMessages = mysqlTable(
  'support_messages',
  {
    id: id(),
    ticketId: uuidRef('ticket_id')
      .notNull()
      .references(() => supportTickets.id),
    /** Repeated here so that a message can be filtered by company without trusting the ticket id. */
    tenantId: uuidRef('tenant_id')
      .notNull()
      .references(() => tenants.id),
    authorId: uuidRef('author_id')
      .notNull()
      .references(() => users.id),
    side: varchar('side', { length: 20 }).$type<TicketSide>().notNull(),
    body: varchar('body', { length: 4000 }).notNull(),
    createdAt: dateTime('created_at').notNull(),
  },
  (t) => [index('support_messages_ticket_idx').on(t.ticketId, t.createdAt, t.id)],
);
