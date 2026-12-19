import { char, index, mysqlTable, uniqueIndex } from 'drizzle-orm/mysql-core';
import { dateTime, id, uuidRef } from './columns.js';
import { products } from './products.js';
import { tenants } from './tenants.js';
import { users } from './users.js';

/**
 * One-time codes that open a linked system (ADR-0063). A company owner or admin gets one, the
 * browser posts it to the system, and the system exchanges it with AXOR within 60 seconds. Like
 * auth tokens, only the SHA-256 hex digest is stored. Every date is written by the application.
 */
export const systemSignInCodes = mysqlTable(
  'system_sign_in_codes',
  {
    id: id(),
    codeHash: char('code_hash', { length: 64 }).notNull(),
    userId: uuidRef('user_id')
      .notNull()
      .references(() => users.id),
    /** Taken from the signed-in user, never from the request. */
    tenantId: uuidRef('tenant_id')
      .notNull()
      .references(() => tenants.id),
    /** The linked system's catalog product: a code made for one system is refused by another. */
    productId: uuidRef('product_id')
      .notNull()
      .references(() => products.id),
    expiresAt: dateTime('expires_at').notNull(),
    /** Set once, by the exchange. NULL until then. */
    usedAt: dateTime('used_at'),
    createdAt: dateTime('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('system_sign_in_codes_code_hash_uq').on(t.codeHash),
    index('system_sign_in_codes_expires_at_idx').on(t.expiresAt),
  ],
);
