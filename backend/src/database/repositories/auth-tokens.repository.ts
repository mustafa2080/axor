import { and, eq, isNull, lt } from 'drizzle-orm';
import { uuidv7 } from '../../common/id.js';
import type { Database } from '../client.js';
import { authTokens } from '../schema/index.js';
import type { AuthTokenPurpose } from '../schema/index.js';

export interface IssueTokenInput {
  userId: string;
  purpose: AuthTokenPurpose;
  tokenHash: string;
  email: string;
  expiresAt: Date;
}

export interface LiveToken {
  id: string;
  userId: string;
  email: string;
}

type Executor = Pick<Database['db'], 'select' | 'update' | 'insert'>;

/** `issue` inside the caller's transaction: the token exists only if the rest of the change does. */
export async function issueToken(tx: Executor, input: IssueTokenInput, now: Date): Promise<void> {
  await tx
    .update(authTokens)
    .set({ usedAt: now })
    .where(and(eq(authTokens.userId, input.userId), eq(authTokens.purpose, input.purpose), isNull(authTokens.usedAt)));
  await tx.insert(authTokens).values({ id: uuidv7(), ...input, createdAt: now });
}

/**
 * Storage for one-time email tokens (ADR-0033). Part of the authentication layer, so it is keyed
 * by user and token digest, not by TenantScope. Every "not usable" case (unknown, used, expired,
 * wrong purpose) looks the same to the caller: `null`.
 */
export function createAuthTokensRepository(db: Database['db']) {
  return {
    /** Stores a new token and cancels any older live one for the same user and purpose. */
    async issue(input: IssueTokenInput, now: Date): Promise<void> {
      await db.transaction((tx) => issueToken(tx, input, now));
    },

    /** Reads a live token without consuming it. Never a decision on its own: `consume` decides. */
    async peek(tokenHash: string, purpose: AuthTokenPurpose, now: Date): Promise<LiveToken | null> {
      const [row] = await db
        .select({
          id: authTokens.id,
          userId: authTokens.userId,
          email: authTokens.email,
          usedAt: authTokens.usedAt,
          expiresAt: authTokens.expiresAt,
        })
        .from(authTokens)
        .where(and(eq(authTokens.tokenHash, tokenHash), eq(authTokens.purpose, purpose)))
        .limit(1);
      if (row === undefined || row.usedAt !== null || row.expiresAt.getTime() <= now.getTime()) {
        return null;
      }
      return { id: row.id, userId: row.userId, email: row.email };
    },

    /**
     * Consumes a token inside the caller's transaction. `FOR UPDATE` serializes two uses of the
     * same token: exactly one sees it live. The caller may still roll the transaction back, which
     * leaves the token usable (a rejected new password must not burn the link).
     */
    async consume(
      tx: Executor,
      tokenHash: string,
      purpose: AuthTokenPurpose,
      now: Date,
    ): Promise<LiveToken | null> {
      const [row] = await tx
        .select({
          id: authTokens.id,
          userId: authTokens.userId,
          email: authTokens.email,
          usedAt: authTokens.usedAt,
          expiresAt: authTokens.expiresAt,
        })
        .from(authTokens)
        .where(and(eq(authTokens.tokenHash, tokenHash), eq(authTokens.purpose, purpose)))
        .limit(1)
        .for('update');
      if (row === undefined || row.usedAt !== null || row.expiresAt.getTime() <= now.getTime()) {
        return null;
      }
      await tx.update(authTokens).set({ usedAt: now }).where(eq(authTokens.id, row.id));
      return { id: row.id, userId: row.userId, email: row.email };
    },

    /** Cancels every live token of a user, optionally for one purpose only. */
    async cancelForUser(
      tx: Executor,
      userId: string,
      now: Date,
      purpose?: AuthTokenPurpose,
    ): Promise<void> {
      await tx
        .update(authTokens)
        .set({ usedAt: now })
        .where(
          and(
            eq(authTokens.userId, userId),
            isNull(authTokens.usedAt),
            ...(purpose !== undefined ? [eq(authTokens.purpose, purpose)] : []),
          ),
        );
    },

    /**
     * Housekeeping: deletes at most `batchSize` tokens whose `expires_at` is before `cutoff`.
     * Only the end date decides, used or not (ADR-0035): it is the indexed column, and a used token
     * expires within its short lifetime anyway, so it is gone at most that much later. The earlier
     * "expired OR used before the cutoff" could not use an index and read the whole table every hour.
     * Access never depends on this: `consume` already refuses such rows.
     */
    async purgeExpired(cutoff: Date, batchSize: number): Promise<number> {
      const [result] = await db
        .delete(authTokens)
        .where(lt(authTokens.expiresAt, cutoff))
        .limit(batchSize);
      return result.affectedRows;
    },
  };
}

export type AuthTokensRepository = ReturnType<typeof createAuthTokensRepository>;
