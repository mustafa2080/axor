
import { drizzle } from 'drizzle-orm/mysql2';
import mysql from 'mysql2/promise';
import { retryOnDeadlock } from './retry.js';

export interface DatabaseOptions {
  /** Most connections the pool opens (default 10). */
  poolSize?: number;
  /** Requests allowed to wait for a free connection; more than this fail fast instead of piling up (default 100). */
  queueLimit?: number;
  /**
   * Longest a single statement may run before MariaDB kills it (`max_statement_time`, ADR-0019).
   * Unset or 0 means no limit, which is what migrations and one-off scripts need.
   */
  statementTimeoutMs?: number;
  /**
   * Called once for every statement Drizzle sends (transaction control included). For measurement
   * only: the query-count guard (src/query-counts.integration.test.ts) counts statements per HTTP
   * request with it. Not set in production, where no logger is attached at all.
   */
  onQuery?: (sql: string) => void;
}

export function createDatabase(databaseUrl: string, options: DatabaseOptions = {}) {
  const { poolSize = 10, queueLimit = 100, statementTimeoutMs = 0, onQuery } = options;
  const pool = mysql.createPool({
    uri: databaseUrl,
    connectionLimit: poolSize,
    waitForConnections: true,
    queueLimit,
    connectTimeout: 5_000,
    // A database that vanishes without closing its sockets (power loss, network partition, a
    // failover) is noticed by TCP keep-alive instead of leaving dead connections in the pool.
    enableKeepAlive: true,
    keepAliveInitialDelay: 10_000,
    // All datetime columns are UTC (ADR-0003 §2): never let the driver apply the machine's local zone.
    timezone: 'Z',
  });

  // Runs on every NEW connection before it is handed to a caller (statements on one connection
  // are queued in order), so the settings also cover statements inside transactions.
  // Listens on the underlying callback pool: the promise wrapper re-emits the raw connection but
  // its typings claim a promise one, so this is the one place where type and runtime agree.
  pool.pool.on('connection', (connection) => {
    // A connection without these settings would silently defeat them: drop it and let the pool reopen one.
    const dropOnError = (error: unknown) => {
      if (error !== null && error !== undefined) connection.destroy();
    };
    // The session clock is UTC (ADR-0032): `DEFAULT CURRENT_TIMESTAMP(3)` and NOW() then write the
    // same instant the driver reads back with `timezone: 'Z'`, whatever zone the server machine uses.
    connection.query('SET SESSION time_zone = ?', ['+00:00'], dropOnError);
    // The transactions here lock with SELECT ... FOR UPDATE and expect the locked row's latest
    // version, as on MariaDB 10.11 where they were built and measured. From 11.6.2 the default
    // `innodb_snapshot_isolation=ON` instead rolls such a transaction back with ER_CHECKREAD (1020),
    // which surfaced as a 500 on two simultaneous changes to one subscription. A server older than
    // 10.6.18 / 10.11.8 has no such variable (1193) and already behaves like OFF: keep that connection.
    connection.query('SET SESSION innodb_snapshot_isolation = OFF', (error) => {
      if (error !== null && error !== undefined && error.errno !== 1193) connection.destroy();
    });
    if (statementTimeoutMs > 0) {
      // MariaDB takes seconds, and accepts fractions. A number, bound as a placeholder: the driver
      // gets a fixed string (sql-safety.test.ts) and formats the value as a numeric literal.
      const seconds = Number((statementTimeoutMs / 1000).toFixed(3));
      connection.query('SET SESSION max_statement_time = ?', [seconds], dropOnError);
    }
  });

  const db =
    onQuery === undefined
      ? drizzle({ client: pool })
      : drizzle({ client: pool, logger: { logQuery: (query) => onQuery(query) } });

  // Two simultaneous changes can each hold a row the other wants: InnoDB rolls one of them back and
  // asks for it to be started again. Done here, once, so that no transaction can forget it. A
  // transaction body must therefore only touch the database: it may run more than once.
  const transaction = db.transaction.bind(db);
  db.transaction = (work, config) => retryOnDeadlock(() => transaction(work, config));

  return {
    db,
    /** Lightweight connectivity check used by the readiness endpoint. */
    async ping(): Promise<void> {
      await pool.query('SELECT 1');
    },
    /** Connections open, free, and requests waiting for one: what the pool looks like right now. */
    poolStats(): { open: number; free: number; queued: number } {
      // Not part of the driver's public typings; read defensively so a driver update cannot break startup.
      const inner = pool.pool as unknown as Record<string, { length?: number } | undefined>;
      return {
        open: inner['_allConnections']?.length ?? 0,
        free: inner['_freeConnections']?.length ?? 0,
        queued: inner['_connectionQueue']?.length ?? 0,
      };
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}

export type Database = ReturnType<typeof createDatabase>;

// The driver's result types, re-exported so that no other file imports mysql2 (sql-safety.test.ts).
export type { ResultSetHeader, RowDataPacket } from 'mysql2';
