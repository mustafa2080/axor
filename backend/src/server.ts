import { buildApp } from './app.js';
import { createMetrics, createMetricsServer, processSamples } from './common/metrics.js';
import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { loadEnv, sharedStateOf } from './config/env.js';
import { createDatabase } from './database/client.js';
import { missingMigrations } from './database/migrate.js';
import { createAuditAdminRepository } from './database/repositories/audit-admin.repository.js';
import { createCatalogAdminRepository } from './database/repositories/catalog-admin.repository.js';
import { createCatalogRepository } from './database/repositories/catalog.repository.js';
import { createJobLeases, leaseHolder, leasedJob } from './database/repositories/job-leases.repository.js';
import {
  createDatabaseThrottle,
  COUNTER_PURGE,
  createSharedCountersRepository,
  databaseRateLimitStore,
} from './database/repositories/shared-counters.repository.js';
import { createIdempotencyKeysRepository } from './database/repositories/idempotency-keys.repository.js';
import { createMembersRepository } from './database/repositories/members.repository.js';
import { createSupportRepository } from './database/repositories/support.repository.js';
import { createSupportAdminRepository } from './database/repositories/support-admin.repository.js';
import { createOverviewAdminRepository } from './database/repositories/overview-admin.repository.js';
import { createRefreshSessionsRepository } from './database/repositories/refresh-sessions.repository.js';
import { createSiteSettingsRepository } from './database/repositories/site-settings.repository.js';
import { createMediaStore } from './modules/media/media-store.js';
import { createSubscriptionsRepository } from './database/repositories/subscriptions.repository.js';
import { createTenantsAdminRepository } from './database/repositories/tenants-admin.repository.js';
import { createCompanyProfileRepository } from './database/repositories/company-profile.repository.js';
import { createSystemLinksRepository } from './database/repositories/system-links.repository.js';
import { createDashboardAdminRepository } from './database/repositories/dashboard-admin.repository.js';
import { createPlatformUsersAdminRepository } from './database/repositories/platform-users-admin.repository.js';
import { createRenewalRemindersRepository } from './database/repositories/renewal-reminders.repository.js';
import { sendRenewalReminders } from './modules/subscriptions/renewal-reminders.js';
import { createAccessTokenService } from './modules/auth/access-token.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { createConsoleMailer } from './modules/auth/mailer.js';
import { configurePasswordHashing, warmUpPasswordHashing } from './modules/auth/password.js';
import { parseMfaKey } from './modules/auth/totp.js';
import { createAuthTokensRepository } from './database/repositories/auth-tokens.repository.js';
import { purgeExpiredSessions } from './modules/auth/session-purge.js';
import { createIdempotency } from './modules/idempotency/idempotency.js';
import { startExpiryJob } from './modules/subscriptions/expiry-job.js';

const env = loadEnv();
const database = createDatabase(env.DATABASE_URL, {
  poolSize: env.DB_POOL_SIZE,
  queueLimit: env.DB_POOL_QUEUE_LIMIT,
  statementTimeoutMs: env.DB_STATEMENT_TIMEOUT_MS,
});
configurePasswordHashing({
  concurrency: env.PASSWORD_HASH_CONCURRENCY,
  maxQueue: env.PASSWORD_HASH_MAX_QUEUE,
});
// Counters every instance must agree on (ADR-0040): the database in production, memory in development.
const sharedState = sharedStateOf(env);
const db = database.db;
const accessTokens = createAccessTokenService({
  secret: env.JWT_ACCESS_SECRET,
  previousSecret: env.JWT_ACCESS_SECRET_PREVIOUS,
  ttlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
  issuer: 'axor-api',
  audience: 'axor-web',
});
const auth = createAuthService({
  db: database.db,
  accessTokens,
  refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
  // Second factor for platform staff (ADR-0064). The environment check already refused to start
  // without a valid key when the flag is on, so parsing it here cannot fail in a valid setup.
  ...(env.PLATFORM_MFA_ENABLED && {
    mfa: { key: parseMfaKey(env.MFA_ENCRYPTION_KEY ?? ''), issuer: env.MFA_ISSUER },
  }),
  ...(sharedState === 'database' && {
    throttles: (name, options) => createDatabaseThrottle(db, name, options),
  }),
  // Account email (ADR-0033). The only transport today prints the link to this terminal and is
  // refused in production by the environment check, so production keeps the feature off.
  ...(env.AUTH_EMAIL_ENABLED && {
    mailer: createConsoleMailer({
      nodeEnv: env.NODE_ENV,
      sink: (message) => {
        process.stdout.write(`[dev mail] ${message.template} -> ${message.to}\n  ${message.link}\n`);
      },
    }),
    webOrigin: new URL(env.WEB_ORIGIN).origin,
  }),
});
const catalog = createCatalogRepository(database.db);
const catalogAdmin = createCatalogAdminRepository(database.db);
// The platform business time zone: calendar days and month boundaries only (ADR-0047).
const timeZone = env.PLATFORM_TIME_ZONE;
const subscriptions = createSubscriptionsRepository(database.db, { timeZone });
const idempotencyKeys = createIdempotencyKeysRepository(database.db);
let draining = false;
// Monitoring numbers on a listener of their own, only when METRICS_PORT is set (ADR-0065).
const metrics = env.METRICS_PORT === undefined ? undefined : createMetrics();
metrics?.addSource(processSamples);
metrics?.addSource(() =>
  Object.entries(database.poolStats()).map(([state, value]) => ({
    name: 'axor_db_pool_connections',
    help: 'Database connections open and free, and requests queued for one.',
    type: 'gauge',
    labels: { state },
    value,
  })),
);
const metricsServer = metrics === undefined ? undefined : createMetricsServer(metrics);
const app = buildApp(env, {
  checkDatabase: () => database.ping(),
  isDraining: () => draining,
  ...(sharedState === 'database' && { authRateLimitStore: databaseRateLimitStore(db, 'rate:auth') }),
  auth,
  catalog,
  catalogAdmin,
  subscriptions,
  idempotency: createIdempotency(idempotencyKeys),
  auditAdmin: createAuditAdminRepository(database.db),
  members: createMembersRepository(database.db),
  support: createSupportRepository(database.db, undefined, { timeZone, leadDays: env.RENEWAL_REMINDER_LEAD_DAYS }),
  supportAdmin: createSupportAdminRepository(database.db, undefined, timeZone),
  tenantsAdmin: createTenantsAdminRepository(database.db, { timeZone }),
  overviewAdmin: createOverviewAdminRepository(database.db),
  site: createSiteSettingsRepository(database.db),
  media: createMediaStore(env.MEDIA_DIR),
  companyProfile: createCompanyProfileRepository(database.db, { timeZone }),
  systemLinks: createSystemLinksRepository(database.db),
  dashboardAdmin: createDashboardAdminRepository(database.db, { timeZone }),
  platformUsersAdmin: createPlatformUsersAdminRepository(database.db),
}, metrics === undefined ? {} : { metrics });

// Before any job or request touches the data: on a database that misses updates every sign-in
// would fail with a 500. A database that is away right now does not stop the start (ADR-0043).
const missing = await missingMigrations(db).catch((error: unknown) => {
  app.log.warn({ err: error }, 'could not check whether the database has all updates');
  return [];
});
if (missing.length > 0) {
  app.log.fatal({ missing }, 'the database misses updates this version needs: run `pnpm db:migrate`, then start again');
  await database.close();
  process.exit(1);
}

// Makes the stored status catch up with end dates (ADR-0007). Access itself never waits for it.
// Every instance has these timers, but a pass runs only on the instance that takes the job's
// lease (ADR-0040): with three instances the subscriptions are still expired once a minute, not
// three times, and two purges never fight over the same rows.
// At most 64 characters, whatever the host is called (job_leases.holder is varchar(64); R4-07).
const leases = createJobLeases(db, leaseHolder(hostname(), process.pid, randomUUID().slice(0, 8)));
const EXPIRY_INTERVAL_MS = 60_000;
const expiryJob = startExpiryJob({
  run: leasedJob(leases, 'subscription-expiry', EXPIRY_INTERVAL_MS, () => subscriptions.expireDue()),
  intervalMs: EXPIRY_INTERVAL_MS,
  onResult: (expired) => {
    if (expired > 0) app.log.info({ expired }, 'subscriptions expired');
  },
  onError: (error) => app.log.error({ err: error }, 'subscription expiry pass failed'),
});

// Deletes refresh sessions that expired more than a week ago (ADR-0025). Same scheduler as above:
// passes never overlap, a failure is logged and retried, and the timer never keeps the process up.
const SESSION_PURGE_INTERVAL_MS = 60 * 60_000;
const refreshSessions = createRefreshSessionsRepository(database.db);
const sessionPurgeJob = startExpiryJob({
  run: leasedJob(leases, 'refresh-session-purge', SESSION_PURGE_INTERVAL_MS, () =>
    purgeExpiredSessions(refreshSessions, {
      graceMs: 7 * 24 * 60 * 60_000,
      batchSize: 1000,
      maxBatches: 20,
    }),
  ),
  intervalMs: SESSION_PURGE_INTERVAL_MS,
  onResult: (purged) => {
    if (purged > 0) app.log.info({ purged }, 'expired refresh sessions purged');
  },
  onError: (error) => app.log.error({ err: error }, 'refresh session purge failed'),
});

// Deletes stored idempotency responses past their 24 hour life (ADR-0026). Reuses the bounded
// batch loop of the session purge, with no grace period: an expired key is already ignored.
const idempotencyPurgeJob = startExpiryJob({
  run: leasedJob(leases, 'idempotency-key-purge', SESSION_PURGE_INTERVAL_MS, () =>
    purgeExpiredSessions(idempotencyKeys, { graceMs: 0, batchSize: 1000, maxBatches: 20 }),
  ),
  intervalMs: SESSION_PURGE_INTERVAL_MS,
  onResult: (purged) => {
    if (purged > 0) app.log.info({ purged }, 'expired idempotency keys purged');
  },
  onError: (error) => app.log.error({ err: error }, 'idempotency key purge failed'),
});

// Used and expired email tokens are kept one day for the audit trail, then deleted.
const authTokens = createAuthTokensRepository(database.db);
const authTokenPurgeJob = startExpiryJob({
  run: leasedJob(leases, 'email-token-purge', SESSION_PURGE_INTERVAL_MS, () =>
    purgeExpiredSessions(authTokens, { graceMs: 24 * 60 * 60_000, batchSize: 1000, maxBatches: 20 }),
  ),
  intervalMs: SESSION_PURGE_INTERVAL_MS,
  onResult: (purged) => {
    if (purged > 0) app.log.info({ purged }, 'expired email tokens purged');
  },
  onError: (error) => app.log.error({ err: error }, 'email token purge failed'),
});

// Shared counters whose window has passed (ADR-0040). Runs in memory mode too: it is one cheap
// DELETE on an empty table there.
// Pace and size: COUNTER_PURGE (R4-03).
const sharedCounterPurgeJob = startExpiryJob({
  run: leasedJob(leases, 'shared-counter-purge', COUNTER_PURGE.intervalMs, () =>
    purgeExpiredSessions(createSharedCountersRepository(db), {
      graceMs: 0,
      batchSize: COUNTER_PURGE.batchSize,
      maxBatches: COUNTER_PURGE.maxBatches,
    }),
  ),
  intervalMs: COUNTER_PURGE.intervalMs,
  onResult: (purged) => {
    if (purged > 0) app.log.info({ purged }, 'expired shared counters purged');
  },
  onError: (error) => app.log.error({ err: error }, 'shared counter purge failed'),
});

// Renewal reminders (ADR-0051). OFF unless RENEWAL_REMINDERS_ENABLED is set. The only transport
// that exists prints the message to this terminal (and is refused in production by the
// environment check), so no real email leaves the machine. The message is written to stdout
// directly, not through the logger: it carries an email address.
const REMINDER_INTERVAL_MS = 60 * 60_000;
const reminderJob = env.RENEWAL_REMINDERS_ENABLED
  ? (() => {
      const reminders = createRenewalRemindersRepository(db);
      const reminderMailer = createConsoleMailer({
        nodeEnv: env.NODE_ENV,
        sink: (message) => {
          process.stdout.write(
            `[dev mail] ${message.template} -> ${message.to}\n  ${message.subject ?? ''}\n${message.text ?? ''}\n`,
          );
        },
      });
      return startExpiryJob({
        run: leasedJob(leases, 'renewal-reminders', REMINDER_INTERVAL_MS, () =>
          sendRenewalReminders(reminders, reminderMailer, {
            now: new Date(),
            timeZone,
            leadDays: env.RENEWAL_REMINDER_LEAD_DAYS,
            webOrigin: new URL(env.WEB_ORIGIN).origin,
            onSendError: (error, subscriptionId) =>
              app.log.error({ err: error, subscriptionId }, 'renewal reminder could not be sent'),
          }),
        ),
        intervalMs: REMINDER_INTERVAL_MS,
        onResult: (sent) => {
          if (sent > 0) app.log.info({ sent }, 'renewal reminders sent');
        },
        onError: (error) => app.log.error({ err: error }, 'renewal reminder pass failed'),
      });
    })()
  : undefined;

/**
 * Graceful shutdown (ADR-0041):
 *  1. readiness turns 503 at once, the listener stays open for SHUTDOWN_DRAIN_DELAY_MS so the load
 *     balancer notices and stops sending new requests;
 *  2. the listener closes; requests in flight finish; idle keep-alive connections are closed;
 *  3. jobs, pending audit writes and the pool are closed.
 * A second signal, or SHUTDOWN_TIMEOUT_MS, ends the process without waiting any longer.
 */
async function shutdown(signal: string): Promise<void> {
  if (draining) {
    app.log.warn({ signal }, 'second signal during shutdown, exiting now');
    process.exit(1);
  }
  draining = true;
  app.log.info({ signal, drainDelayMs: env.SHUTDOWN_DRAIN_DELAY_MS }, 'shutting down');
  const deadline = setTimeout(() => {
    app.log.error({ timeoutMs: env.SHUTDOWN_TIMEOUT_MS }, 'shutdown took too long, exiting with requests in flight');
    process.exit(1);
  }, env.SHUTDOWN_TIMEOUT_MS);
  deadline.unref();
  if (env.SHUTDOWN_DRAIN_DELAY_MS > 0) {
    await new Promise((resolve) => setTimeout(resolve, env.SHUTDOWN_DRAIN_DELAY_MS));
  }
  await sharedCounterPurgeJob.stop();
  await expiryJob.stop();
  await sessionPurgeJob.stop();
  await idempotencyPurgeJob.stop();
  await authTokenPurgeJob.stop();
  await reminderJob?.stop();
  await app.close();
  await metricsServer?.close();
  await auth.drain();
  await database.close();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

try {
  await warmUpPasswordHashing();
  await app.listen({ host: env.API_HOST, port: env.API_PORT });
  if (env.METRICS_PORT !== undefined) await metricsServer?.listen({ host: env.METRICS_HOST, port: env.METRICS_PORT });
} catch (error) {
  app.log.error(error);
  await database.close();
  process.exit(1);
}
