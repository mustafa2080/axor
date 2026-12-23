import { char, index, int, mysqlTable, uniqueIndex, varchar } from 'drizzle-orm/mysql-core';
import { dateTime, id, uuidRef } from './columns.js';
import { users } from './users.js';

/**
 * Second sign-in factor for platform staff (security review F-09, ADR-0064): one authenticator
 * app per user. The secret is stored sealed (AES-256-GCM under a key from the environment), never
 * in the clear. A row with `confirmedAt` null is an enrolment that has not proven itself yet and
 * is not required at sign-in. Every date is written by the application.
 */
export const userMfa = mysqlTable(
  'user_mfa',
  {
    id: id(),
    userId: uuidRef('user_id')
      .notNull()
      .references(() => users.id),
    sealedSecret: varchar('sealed_secret', { length: 255 }).notNull(),
    /** Set by the first correct code after set-up. Only a confirmed row is enforced. */
    confirmedAt: dateTime('confirmed_at'),
    /** The 30 s step of the last accepted code: a code at or before it is never accepted again. */
    lastUsedStep: int('last_used_step'),
    createdAt: dateTime('created_at').notNull(),
  },
  (t) => [uniqueIndex('user_mfa_user_uq').on(t.userId)],
);

/** One-time backup codes (SHA-256 hex digest only). A code is spent by setting `usedAt`. */
export const userRecoveryCodes = mysqlTable(
  'user_recovery_codes',
  {
    id: id(),
    userId: uuidRef('user_id')
      .notNull()
      .references(() => users.id),
    codeHash: char('code_hash', { length: 64 }).notNull(),
    usedAt: dateTime('used_at'),
    createdAt: dateTime('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('user_recovery_codes_user_hash_uq').on(t.userId, t.codeHash),
    index('user_recovery_codes_user_idx').on(t.userId, t.usedAt),
  ],
);
