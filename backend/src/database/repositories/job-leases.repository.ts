import { sql } from 'drizzle-orm';
import type { Database, ResultSetHeader } from '../client.js';

/**
 * Leases for periodic jobs (ADR-0040): with several API instances, each one's timer fires, but
 * only the instance that takes the lease runs the pass.
 *  - `minGapMs`: a pass is skipped when another instance STARTED one less than this long ago, so
 *    "every minute" stays every minute for the whole deployment, not once per instance.
 *  - `ttlMs`: how long a holder may keep the lease. A holder that crashes mid-pass blocks the job
 *    for at most this long.
 * Taking the lease is ONE conditional UPDATE, so two instances cannot both win. Every time is the
 * database's clock.
 */
/** `job_leases.holder` is varchar(64). */
export const LEASE_HOLDER_MAX_LENGTH = 64;

/**
 * The name an instance holds leases under: host, process id and a random suffix. It always fits
 * the column, whatever the host is called (R4-07): a Kubernetes pod name can be 63 characters,
 * and an over-long holder made every job fail in strict SQL mode (or, truncated, let two
 * instances share a name and free each other's lease). The random suffix is what keeps two
 * instances apart, so it is never the part that gets cut.
 */
export function leaseHolder(host: string, pid: number, suffix: string): string {
  const tail = `:${pid}:${suffix.slice(0, 12)}`;
  return `${host.slice(0, LEASE_HOLDER_MAX_LENGTH - tail.length)}${tail}`;
}

export function createJobLeases(db: Database['db'], holder: string) {
  return {
    async tryAcquire(name: string, minGapMs: number, ttlMs: number): Promise<boolean> {
      await db.execute(sql`
        INSERT IGNORE INTO job_leases (name, holder, leased_until, last_started_at, last_finished_at)
        VALUES (${name}, '', '1970-01-02 00:00:00', '1970-01-02 00:00:00', '1970-01-02 00:00:00')`);
      const [result] = (await db.execute(sql`
        UPDATE job_leases
        SET holder = ${holder},
            leased_until = NOW(3) + INTERVAL ${Math.round(ttlMs * 1000)} MICROSECOND,
            last_started_at = NOW(3)
        WHERE name = ${name}
          AND leased_until <= NOW(3)
          AND last_started_at <= NOW(3) - INTERVAL ${Math.round(minGapMs * 1000)} MICROSECOND`)) as unknown as [
        ResultSetHeader,
      ];
      return result.affectedRows === 1;
    },

    /** Gives the lease back early. Only the holder can: a late finisher never frees another's lease. */
    async release(name: string): Promise<void> {
      await db.execute(sql`
        UPDATE job_leases SET leased_until = NOW(3), last_finished_at = NOW(3)
        WHERE name = ${name} AND holder = ${holder} AND leased_until > NOW(3)`);
    },
  };
}

export type JobLeases = ReturnType<typeof createJobLeases>;

/**
 * Wraps one pass of a periodic job: it runs only when this instance takes the lease, and reports 0
 * (nothing done) otherwise. The gap is 90% of the interval so normal timer jitter never skips a turn.
 */
export function leasedJob(
  leases: JobLeases,
  name: string,
  intervalMs: number,
  run: () => Promise<number>,
  ttlMs: number = Math.max(5 * 60_000, intervalMs),
): () => Promise<number> {
  return async () => {
    if (!(await leases.tryAcquire(name, Math.floor(intervalMs * 0.9), ttlMs))) return 0;
    try {
      return await run();
    } finally {
      // A failed release must not replace the pass's own result or error (R4-08): the lease then
      // simply runs out after `ttlMs` and the next pass, here or on another instance, takes it.
      await leases.release(name).catch(() => undefined);
    }
  };
}
