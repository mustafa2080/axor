import { char, index, mysqlTable, uniqueIndex, varchar } from 'drizzle-orm/mysql-core';
import { createdAt, dateTime, id, uuidRef } from './columns.js';
import { users } from './users.js';

/**
 * Refresh sessions. The token itself is an opaque random value that is never stored:
 * only its SHA-256 hex digest is. Rotated on every use; reuse of a rotated token revokes the whole family.
 */
export const refreshSessions = mysqlTable(
  'refresh_sessions',
  {
    id: id(),
    userId: uuidRef('user_id')
      .notNull()
      .references(() => users.id),
    familyId: uuidRef('family_id').notNull(),
    tokenHash: char('token_hash', { length: 64 }).notNull(),
    expiresAt: dateTime('expires_at').notNull(),
    revokedAt: dateTime('revoked_at'),
    replacedById: uuidRef('replaced_by_id'),
    userAgent: varchar('user_agent', { length: 255 }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('refresh_sessions_token_hash_uq').on(t.tokenHash),
    // "This user's live sessions" (sign out everywhere, my sessions, disable a member): the live
    // rows are a handful, the rotated ones behind them are thousands (ADR-0035). Starts with
    // user_id, so it also serves the foreign key.
    index('refresh_sessions_user_live_idx').on(t.userId, t.revokedAt, t.expiresAt),
    // Revoking a family touches only its live row, and "first seen" reads created_at from the index.
    index('refresh_sessions_family_live_idx').on(t.familyId, t.revokedAt, t.createdAt),
    // The purge job deletes by `expires_at` (ADR-0025); without this it would scan the table.
    index('refresh_sessions_expires_at_idx').on(t.expiresAt),
    // "Last seen": the newest session row of a user is one index seek instead of a walk over every
    // rotated row (ADR-0049). Used by the staff company profile and the staff list.
    index('refresh_sessions_user_created_idx').on(t.userId, t.createdAt),
  ],
);
