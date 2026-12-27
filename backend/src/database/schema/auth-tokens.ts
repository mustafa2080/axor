import { char, index, mysqlTable, uniqueIndex, varchar } from 'drizzle-orm/mysql-core';
import { dateTime, id, uuidRef } from './columns.js';
import { users } from './users.js';

export const authTokenPurposes = ['password_reset', 'email_verify', 'invitation'] as const;
export type AuthTokenPurpose = (typeof authTokenPurposes)[number];

/**
 * One-time link tokens: password reset and email verification (ADR-0033), sent by email, and
 * invitations to join a company (ADR-0066), handed over by whoever invited. Like refresh
 * sessions, the token itself is never stored, only its SHA-256 hex digest. Every date here is
 * written by the application, never by a column default.
 */
export const authTokens = mysqlTable(
  'auth_tokens',
  {
    id: id(),
    userId: uuidRef('user_id')
      .notNull()
      .references(() => users.id),
    purpose: varchar('purpose', { length: 20 }).$type<AuthTokenPurpose>().notNull(),
    tokenHash: char('token_hash', { length: 64 }).notNull(),
    /** The address the token was sent to. It must still be the user's address when it is used. */
    email: varchar('email', { length: 320 }).notNull(),
    expiresAt: dateTime('expires_at').notNull(),
    /** Set when the token is consumed, or cancelled by a newer token or a password change. */
    usedAt: dateTime('used_at'),
    createdAt: dateTime('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('auth_tokens_token_hash_uq').on(t.tokenHash),
    index('auth_tokens_user_purpose_idx').on(t.userId, t.purpose),
    index('auth_tokens_expires_at_idx').on(t.expiresAt),
  ],
);
