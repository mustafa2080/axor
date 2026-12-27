
interface DriverError {
  code?: unknown;
  errno?: unknown;
  message?: unknown;
  cause?: unknown;
}

/** Walks `error` and its `cause` chain (the ORM wraps driver errors) and returns true on the first match. */
function anyInCauseChain(error: unknown, matches: (candidate: DriverError) => boolean): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && typeof current === 'object' && current !== null; depth += 1) {
    const candidate = current as DriverError;
    if (matches(candidate)) return true;
    current = candidate.cause;
  }
  return false;
}

/** MariaDB duplicate-key error (1062), however many wrappers the driver/ORM put around it. */
export function isDuplicateEntry(error: unknown): boolean {
  return anyInCauseChain(error, (c) => c.code === 'ER_DUP_ENTRY' || c.errno === 1062);
}

/** The table does not exist (1146; 1109 in the server's own `information_schema`, same SQL state). */
export function isMissingTable(error: unknown): boolean {
  return anyInCauseChain(error, (c) => c.errno === 1146 || c.errno === 1109);
}

/**
 * The database could not take the work right now (ADR-0019): the connection queue is full, a
 * statement ran past `max_statement_time` (errno 1969), or a row stayed locked by other changes
 * (1205, or 1213 after `retryOnDeadlock` ran out of attempts). None leaves anything half-done (a
 * queued request never reached the database, the others roll their transaction back), so the caller
 * can safely answer 503 and let the client retry.
 */
export function isDatabaseBusy(error: unknown): boolean {
  return anyInCauseChain(
    error,
    (c) =>
      c.errno === 1969 ||
      c.code === 'ER_STATEMENT_TIMEOUT' ||
      c.errno === 1205 ||
      c.errno === 1213 ||
      (typeof c.message === 'string' && c.message.includes('Queue limit reached')),
  );
}

/** Errors of the connection itself that prove the statement never reached the database. */
const NEVER_REACHED_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'ENETUNREACH', 'ER_CON_COUNT_ERROR']);
/** The connection broke at some point: the statement may or may not have run. */
const CONNECTION_LOST_CODES = new Set([
  'PROTOCOL_CONNECTION_LOST',
  'PROTOCOL_SEQUENCE_TIMEOUT',
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
  'ER_SERVER_SHUTDOWN',
  'ER_CONNECTION_KILLED',
]);
const CONNECTION_LOST_MESSAGES = ['closed state', 'Pool is closed', 'Connection lost', 'server closed the connection'];

/**
 * The database cannot be reached, or the connection to it broke (ADR-0043): it is restarting,
 * failing over, out of connections, or the network between the two is down. This is an outage of a
 * dependency, not a bug: the caller answers 503 so clients and the load balancer back off, instead
 * of an opaque 500. `reached: false` means the statement provably never got to the database, so
 * repeating the request is safe whatever it was; `reached: true` means a write may have happened.
 */
export function databaseUnavailable(error: unknown): { reached: boolean } | null {
  let verdict: { reached: boolean } | null = null;
  anyInCauseChain(error, (c) => {
    const code = typeof c.code === 'string' ? c.code : '';
    if (NEVER_REACHED_CODES.has(code) || c.errno === 1040) {
      verdict = { reached: false };
      return true;
    }
    if (
      CONNECTION_LOST_CODES.has(code) ||
      c.errno === 1053 ||
      c.errno === 1927 ||
      (typeof c.message === 'string' && CONNECTION_LOST_MESSAGES.some((text) => (c.message as string).includes(text)))
    ) {
      verdict = { reached: true };
      return true;
    }
    return false;
  });
  return verdict;
}
