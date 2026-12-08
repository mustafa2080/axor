import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { FastifyRateLimitOptions, FastifyRateLimitStore } from '@fastify/rate-limit';
import type { Throttle, ThrottleOptions } from '../../domain/throttle.js';
import type { Database, ResultSetHeader, RowDataPacket } from '../client.js';
import { retryOnDeadlock } from '../retry.js';

type Db = Database['db'];

/** The table never holds an email, a user id or an address: only the SHA-256 of the key. */
const hashKey = (key: string): string => createHash('sha256').update(key).digest('hex');
const micros = (ms: number): number => Math.round(ms * 1000);

/**
 * The same rules as the in-memory throttle (login-throttle.ts), with the count kept in
 * `shared_counters` so that every API instance sees it (ADR-0040). Differences that matter:
 *  - time is the DATABASE's clock (NOW(3)), so instances with different clocks agree;
 *  - a failure is one short transaction that locks the key's row, so two instances recording the
 *    same key at the same moment cannot both read "4" and both write "5".
 * `bucket` names the limiter ("login:ip-email", ...); two limiters never share a counter.
 */
export function createDatabaseThrottle(db: Db, bucket: string, options: ThrottleOptions): Throttle {
  return {
    async retryAfterSeconds(key: string): Promise<number> {
      const [rows] = (await db.execute(sql`
        SELECT hits, TIMESTAMPDIFF(MICROSECOND, NOW(3), reset_at) AS left_us
        FROM shared_counters WHERE bucket = ${bucket} AND counter_key = ${hashKey(key)}`)) as unknown as [
        RowDataPacket[],
      ];
      const row = rows[0];
      if (row === undefined) return 0;
      const left = Number(row['left_us']);
      if (left <= 0 || Number(row['hits']) < options.maxFailures) return 0;
      return Math.max(1, Math.ceil(left / 1_000_000));
    },

    async recordFailure(key: string): Promise<void> {
      const counterKey = hashKey(key);
      await retryOnDeadlock(() =>
        db.transaction(async (tx) => {
          // Make sure the row exists, then lock it: everything after this line is serialized per key.
          await tx.execute(sql`
            INSERT IGNORE INTO shared_counters (bucket, counter_key, hits, reset_at, strikes, strikes_forget_at)
            VALUES (${bucket}, ${counterKey}, 0, NOW(3), 0, NOW(3))`);
          const [rows] = (await tx.execute(sql`
            SELECT hits, strikes, (reset_at > NOW(3)) AS live, (strikes_forget_at > NOW(3)) AS remembered
            FROM shared_counters WHERE bucket = ${bucket} AND counter_key = ${counterKey} FOR UPDATE`)) as unknown as [
            RowDataPacket[],
          ];
          const row = rows[0];
          if (row === undefined) return;
          const live = Number(row['live']) === 1;
          const hits = live ? Number(row['hits']) + 1 : 1;
          // null = the window that is already running stays as it is.
          let resetInMs: number | null = live ? null : options.windowMs;
          let strikes = Number(row['remembered']) === 1 ? Number(row['strikes']) : 0;
          let escalated = false;
          const escalation = options.escalation;
          if (hits === options.maxFailures && escalation !== undefined) {
            strikes += 1;
            escalated = true;
            if (strikes > 1) {
              const doubled = options.windowMs * 2 ** Math.min(strikes - 1, 30);
              resetInMs = Math.min(doubled, escalation.maxBlockMs);
            }
          }
          const resetAt = resetInMs === null ? sql`reset_at` : sql`NOW(3) + INTERVAL ${micros(resetInMs)} MICROSECOND`;
          const forgetAt =
            escalated && escalation !== undefined
              ? sql`${resetAt} + INTERVAL ${micros(escalation.memoryMs)} MICROSECOND`
              : sql`GREATEST(strikes_forget_at, ${resetAt})`;
          // `strikes_forget_at` is assigned BEFORE `reset_at`: MariaDB evaluates SET left to right
          // and a later expression would otherwise see the new `reset_at`.
          await tx.execute(sql`
            UPDATE shared_counters
            SET hits = ${hits}, strikes = ${strikes}, strikes_forget_at = ${forgetAt}, reset_at = ${resetAt}
            WHERE bucket = ${bucket} AND counter_key = ${counterKey}`);
        }),
      );
    },

    async reset(key: string): Promise<void> {
      await db.execute(
        sql`DELETE FROM shared_counters WHERE bucket = ${bucket} AND counter_key = ${hashKey(key)}`,
      );
    },
  };
}

/**
 * A store for @fastify/rate-limit that counts in `shared_counters` (ADR-0040), so a per-address
 * ceiling is one ceiling for all instances together. One atomic upsert (which returns this request's own count) and one read of the time left per request:
 * it is used where a request already costs database work (the auth routes), not on cached public
 * reads. A database error is passed on: the request fails rather than slipping past the limit.
 */
export function databaseRateLimitStore(db: Db, bucket: string) {
  return class DatabaseRateLimitStore implements FastifyRateLimitStore {
    // The plugin constructs the store with its options; this one needs none of them.
    constructor(_options?: FastifyRateLimitOptions) {
      void _options;
    }

    incr(
      key: string,
      callback: (error: Error | null, result?: { current: number; ttl: number }) => void,
      timeWindow?: number,
    ): void {
      const counterKey = hashKey(key);
      const windowMicros = micros(timeWindow ?? 60_000);
      void (async () => {
        // Assignment order matters (left to right): `reset_at` goes last so that the two
        // expressions before it still see the old window end.
        // Two first requests for a new key can deadlock on the insert; the loser simply repeats.
        const [written] = (await retryOnDeadlock(() => db.execute(sql`
          INSERT INTO shared_counters (bucket, counter_key, hits, reset_at, strikes, strikes_forget_at)
          VALUES (${bucket}, ${counterKey}, 1, NOW(3) + INTERVAL ${windowMicros} MICROSECOND, 0, NOW(3) + INTERVAL ${windowMicros} MICROSECOND)
          ON DUPLICATE KEY UPDATE
            hits = LAST_INSERT_ID(IF(reset_at <= NOW(3), 1, hits + 1)),
            strikes_forget_at = IF(reset_at <= NOW(3), VALUES(reset_at), strikes_forget_at),
            reset_at = IF(reset_at <= NOW(3), VALUES(reset_at), reset_at)`))) as unknown as [ResultSetHeader];
        // LAST_INSERT_ID(expr) hands THIS statement's own count back in the reply, so forty
        // simultaneous requests get forty different numbers (a separate read would show all of
        // them the final total). A brand-new row reports 0: that is the first hit.
        const current = written.insertId > 0 ? written.insertId : 1;
        const [rows] = (await db.execute(sql`
          SELECT TIMESTAMPDIFF(MICROSECOND, NOW(3), reset_at) AS left_us
          FROM shared_counters WHERE bucket = ${bucket} AND counter_key = ${counterKey}`)) as unknown as [
          RowDataPacket[],
        ];
        const row = rows[0];
        return {
          current,
          ttl: row === undefined ? (timeWindow ?? 60_000) : Math.max(1, Math.ceil(Number(row['left_us']) / 1000)),
        };
      })().then(
        (result) => callback(null, result),
        (error: unknown) => callback(error instanceof Error ? error : new Error(String(error))),
      );
    }

    child(): FastifyRateLimitStore {
      return this;
    }
  };
}

/**
 * How the purge job runs (R4-03). Counters are created at the request rate when source addresses
 * rotate (a botnet, or one host walking an IPv6 /64), so the purge has to keep pace: every two
 * minutes and up to a million rows a pass, where an hourly pass of 100,000 could fall behind for
 * ever. Kept here, next to the table, so a test can run the real settings.
 */
export const COUNTER_PURGE = {
  intervalMs: 2 * 60_000,
  batchSize: 5000,
  maxBatches: 200,
} as const;

/** Deletes counters whose window and escalation memory have both passed, in bounded batches. */
export function createSharedCountersRepository(db: Db) {
  return {
    async purgeExpired(_before: Date, limit: number): Promise<number> {
      const [result] = (await db.execute(sql`
        DELETE FROM shared_counters
        WHERE strikes_forget_at <= NOW(3) AND reset_at <= NOW(3)
        LIMIT ${limit}`)) as unknown as [ResultSetHeader];
      return result.affectedRows;
    },
  };
}
