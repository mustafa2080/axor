import { and, eq, isNull, lt, or } from 'drizzle-orm';
import { uuidv7 } from '../../common/id.js';
import type { Database } from '../client.js';
import { userMfa, userRecoveryCodes } from '../schema/index.js';

export interface MfaRecord {
  sealedSecret: string;
  confirmed: boolean;
  lastUsedStep: number | null;
}

/**
 * Storage for the second sign-in factor (ADR-0064). Part of the authentication layer, so it is
 * keyed by user, not by TenantScope. Every "spend" is one conditional UPDATE, so two requests with
 * the same code cannot both win: exactly one sees `affectedRows === 1`.
 */
export function createMfaRepository(db: Database['db']) {
  return {
    async get(userId: string): Promise<MfaRecord | null> {
      const [row] = await db
        .select({
          sealedSecret: userMfa.sealedSecret,
          confirmedAt: userMfa.confirmedAt,
          lastUsedStep: userMfa.lastUsedStep,
        })
        .from(userMfa)
        .where(eq(userMfa.userId, userId))
        .limit(1);
      if (row === undefined) return null;
      return {
        sealedSecret: row.sealedSecret,
        confirmed: row.confirmedAt !== null,
        lastUsedStep: row.lastUsedStep,
      };
    },

    /**
     * Stores a fresh, unconfirmed secret, replacing an earlier unconfirmed one. A confirmed
     * enrolment is never replaced this way: returns false and changes nothing.
     */
    async startEnrolment(userId: string, sealedSecret: string, now: Date): Promise<boolean> {
      return db.transaction(async (tx) => {
        const [existing] = await tx
          .select({ confirmedAt: userMfa.confirmedAt })
          .from(userMfa)
          .where(eq(userMfa.userId, userId))
          .limit(1)
          .for('update');
        if (existing !== undefined && existing.confirmedAt !== null) return false;
        if (existing === undefined) {
          await tx.insert(userMfa).values({ id: uuidv7(), userId, sealedSecret, createdAt: now });
        } else {
          await tx
            .update(userMfa)
            .set({ sealedSecret, lastUsedStep: null, createdAt: now })
            .where(eq(userMfa.userId, userId));
        }
        return true;
      });
    },

    /**
     * Confirms a pending enrolment and stores its recovery codes in the same transaction.
     * False when there is nothing pending (already confirmed, or never started).
     */
    async confirmEnrolment(userId: string, step: number, codeHashes: string[], now: Date): Promise<boolean> {
      return db.transaction(async (tx) => {
        const [result] = await tx
          .update(userMfa)
          .set({ confirmedAt: now, lastUsedStep: step })
          .where(and(eq(userMfa.userId, userId), isNull(userMfa.confirmedAt)));
        if (result.affectedRows !== 1) return false;
        await tx.delete(userRecoveryCodes).where(eq(userRecoveryCodes.userId, userId));
        await tx
          .insert(userRecoveryCodes)
          .values(codeHashes.map((codeHash) => ({ id: uuidv7(), userId, codeHash, createdAt: now })));
        return true;
      });
    },

    /** Records the step of an accepted code, only if it is newer than the last one. */
    async spendStep(userId: string, step: number): Promise<boolean> {
      const [result] = await db
        .update(userMfa)
        .set({ lastUsedStep: step })
        .where(
          and(
            eq(userMfa.userId, userId),
            or(isNull(userMfa.lastUsedStep), lt(userMfa.lastUsedStep, step)),
          ),
        );
      return result.affectedRows === 1;
    },

    /** Marks one recovery code used. False when it does not exist or was already used. */
    async spendRecoveryCode(userId: string, codeHash: string, now: Date): Promise<boolean> {
      const [result] = await db
        .update(userRecoveryCodes)
        .set({ usedAt: now })
        .where(
          and(
            eq(userRecoveryCodes.userId, userId),
            eq(userRecoveryCodes.codeHash, codeHash),
            isNull(userRecoveryCodes.usedAt),
          ),
        );
      return result.affectedRows === 1;
    },

    /** Replaces every recovery code (used and unused) with a new set. */
    async replaceRecoveryCodes(userId: string, codeHashes: string[], now: Date): Promise<void> {
      await db.transaction(async (tx) => {
        await tx.delete(userRecoveryCodes).where(eq(userRecoveryCodes.userId, userId));
        await tx
          .insert(userRecoveryCodes)
          .values(codeHashes.map((codeHash) => ({ id: uuidv7(), userId, codeHash, createdAt: now })));
      });
    },

    async unusedRecoveryCodeCount(userId: string): Promise<number> {
      const rows = await db
        .select({ id: userRecoveryCodes.id })
        .from(userRecoveryCodes)
        .where(and(eq(userRecoveryCodes.userId, userId), isNull(userRecoveryCodes.usedAt)));
      return rows.length;
    },
  };
}

export type MfaRepository = ReturnType<typeof createMfaRepository>;
