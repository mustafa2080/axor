// The throttle contract shared by the in-memory implementation (modules/auth/login-throttle.ts)
// and the database one (database/repositories/shared-counters.repository.ts). It lives here so
// the repository does not import from a feature module (ADR-0045).

export interface ThrottleOptions {
  /** Failures allowed inside one window before blocking. */
  maxFailures: number;
  windowMs: number;
  /**
   * Repeat offenders wait longer each time. The first block is the window above, the second lasts
   * twice as long, the third four times, and so on up to `maxBlockMs`. A key is forgiven once
   * `memoryMs` passes after its last block ended, or on `reset` (a successful login).
   *
   * Use it only on keys an attacker cannot aim at someone else: a longer block on a key the
   * victim shares (like the email alone) would be a way to lock the victim out.
   */
  escalation?: { maxBlockMs: number; memoryMs: number };
  /** Hard cap on tracked keys so an attacker cannot grow memory without bound. */
  maxEntries?: number;
  /** Test hook. */
  now?: () => number;
}

/**
 * What the auth service needs from a throttle. The in-memory one answers at once; the shared
 * one (shared-counters.repository.ts, ADR-0040) asks the database, so callers always `await`.
 */
export interface Throttle {
  retryAfterSeconds(key: string): number | Promise<number>;
  recordFailure(key: string): void | Promise<void>;
  reset(key: string): void | Promise<void>;
}
