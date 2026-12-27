import { randomUUID } from 'node:crypto';
import type { Writable } from 'node:stream';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit, { type FastifyRateLimitStoreCtor } from '@fastify/rate-limit';
import Fastify from 'fastify';
import { addressKey, configureInstanceCount, perInstance } from './common/rate-share.js';
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import type { Env } from './config/env.js';
import { AppError, tooManyRequests } from './common/errors.js';
import { databaseUnavailable, isDatabaseBusy } from './database/errors.js';
import { SECRET_PATHS, maskIp, serializeError } from './common/log-safe.js';
import { healthRoutes } from './modules/health/health.routes.js';
import type { HealthDeps } from './modules/health/health.routes.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { rateKeyOf } from './modules/auth/authenticate.js';
import type { AuthService } from './modules/auth/auth.service.js';
import { catalogRoutes } from './modules/catalog/catalog.routes.js';
import type { CatalogRepository } from './database/repositories/catalog.repository.js';
import type { CatalogAdminRepository } from './database/repositories/catalog-admin.repository.js';
import { catalogAdminRoutes } from './modules/admin/catalog-admin.routes.js';
import type { SubscriptionsRepository } from './database/repositories/subscriptions.repository.js';
import { subscriptionsAdminRoutes } from './modules/admin/subscriptions-admin.routes.js';
import { subscriptionsRoutes } from './modules/subscriptions/subscriptions.routes.js';
import type { AuditAdminRepository } from './database/repositories/audit-admin.repository.js';
import { auditAdminRoutes } from './modules/admin/audit-admin.routes.js';
import type { MembersRepository } from './database/repositories/members.repository.js';
import { membersRoutes } from './modules/members/members.routes.js';
import type { SupportRepository } from './database/repositories/support.repository.js';
import { supportRoutes } from './modules/support/support.routes.js';
import type { SupportAdminRepository } from './database/repositories/support-admin.repository.js';
import { supportAdminRoutes } from './modules/admin/support-admin.routes.js';
import type { TenantsAdminRepository } from './database/repositories/tenants-admin.repository.js';
import { tenantsAdminRoutes } from './modules/admin/tenants-admin.routes.js';
import type { OverviewAdminRepository } from './database/repositories/overview-admin.repository.js';
import { overviewAdminRoutes } from './modules/admin/overview-admin.routes.js';
import type { SiteSettingsRepository } from './database/repositories/site-settings.repository.js';
import { siteAdminRoutes } from './modules/admin/site-admin.routes.js';
import { siteRoutes } from './modules/site/site.routes.js';
import { mediaAdminRoutes } from './modules/admin/media-admin.routes.js';
import { mediaRoutes } from './modules/media/media.routes.js';
import type { MediaStore } from './modules/media/media-store.js';
import { registerLoadShedding } from './common/load-shedding.js';
import type { Metrics } from './common/metrics.js';
import { createPublicCache } from './common/public-cache.js';
import { createShortCache } from './common/short-cache.js';
import type { Idempotency } from './modules/idempotency/idempotency.js';
import type { CompanyProfileRepository } from './database/repositories/company-profile.repository.js';
import { companyRoutes } from './modules/company/company.routes.js';
import type { DashboardAdminRepository } from './database/repositories/dashboard-admin.repository.js';
import { dashboardAdminRoutes, type PlatformSettingsView } from './modules/admin/dashboard-admin.routes.js';
import type { PlatformUsersAdminRepository } from './database/repositories/platform-users-admin.repository.js';
import { platformUsersAdminRoutes } from './modules/admin/platform-users-admin.routes.js';
import { sharedStateOf } from './config/env.js';
import type { SystemLinksRepository } from './database/repositories/system-links.repository.js';
import { companySystemsRoutes } from './modules/systems/company-systems.routes.js';
import { integrationRoutes } from './modules/systems/integration.routes.js';

export type AppDeps = HealthDeps & {
  /** Optional so that tests of unrelated parts do not need a database. */
  auth?: AuthService;
  catalog?: CatalogRepository;
  /** Needs `auth` too: every admin route authenticates the caller first. */
  catalogAdmin?: CatalogAdminRepository;
  /** Trials and subscriptions, for companies and for platform staff. Needs `auth` too. */
  subscriptions?: SubscriptionsRepository;
  /** Read-only audit trail for platform staff. Needs `auth` too. */
  auditAdmin?: AuditAdminRepository;
  /** A company's own members (list, role, disable/enable). Needs `auth` too. */
  members?: MembersRepository;
  /** A company's requests to the platform and its notifications (ADR-0066). Needs `auth` too. */
  support?: SupportRepository;
  /** Those requests, and platform notices, for staff (ADR-0066). Needs `auth` too. */
  supportAdmin?: SupportAdminRepository;
  /** Companies for platform staff (list, create, suspend, reactivate). Needs `auth` too. */
  tenantsAdmin?: TenantsAdminRepository;
  /** Platform-wide counts for the admin home (companies, subscriptions, trials). Needs `auth` too. */
  overviewAdmin?: OverviewAdminRepository;
  /** A company's own profile and contact details (ADR-0049). Needs `auth` too. */
  companyProfile?: CompanyProfileRepository;
  /** The platform control dashboard for staff: figures, renewals, company profiles, exports. Needs `auth` too. */
  dashboardAdmin?: DashboardAdminRepository;
  /** Platform staff accounts (ADR-0048). Needs `auth` too. */
  platformUsersAdmin?: PlatformUsersAdminRepository;
  /** Editable site content: public read, and staff edit (needs `auth` for the admin routes). */
  site?: SiteSettingsRepository;
  /** Uploaded site images (ADR-0060): public read, and the staff library (needs `auth` and `site`). */
  media?: MediaStore;
  /**
   * `Idempotency-Key` support for the admin writes that are not repeatable (ADR-0026). Optional:
   * without it those routes behave as before and the header is ignored.
   */
  idempotency?: Idempotency;
  /** Shared counter store for the auth routes' rate limit (ADR-0040). Default: in memory. */
  authRateLimitStore?: FastifyRateLimitStoreCtor;
  /**
   * Linked systems (ADR-0063): the company panel's list and sign-in codes (needs `auth`), and the
   * signed routes the systems call. Registered only when LINKED_SYSTEMS names at least one system.
   */
  systemLinks?: SystemLinksRepository;
};

export interface AppOptions {
  /** Test hook: capture log output instead of writing to stdout. */
  logStream?: Writable;
  /** Where to count requests (ADR-0065). Absent: nothing is measured. */
  metrics?: Metrics;
}

const REQUEST_ID_PATTERN = /^[\w.-]{8,64}$/;

// Request limits (ADR-0015). Every body is a small JSON object, so 64 KiB is far above anything
// legitimate. The time limits cut off slow clients instead of letting them hold connections open.
export const MAX_BODY_BYTES = 65_536;
export const MAX_PARAM_LENGTH = 100;
export const REQUEST_TIMEOUT_MS = 30_000;
export const HEADERS_TIMEOUT_MS = 15_000;
/** Unknown paths per IP per minute: scanners get a 429 instead of free requests. */
export const NOT_FOUND_MAX_PER_MINUTE = 60;

/**
 * Successful writes that do NOT empty the staff dashboard cache (ADR-0053, R6-S07). Every other
 * successful write does, so a route that is missing here costs one extra read and nothing else;
 * a route that is here by mistake would show staff numbers up to DASHBOARD_CACHE_TTL_MS old.
 *
 * The rule for adding one: it writes only the caller's own account row (name, password, email
 * verification time), sessions, or one-time tokens, and can never change a company, a
 * subscription, a plan, or a person's status, role or company. The cached figures read
 * `tenants`, `subscriptions`, plan prices, and a COUNT of company users by status; none of the
 * routes below touches those columns (checked against auth.service.ts; pinned by the cache block
 * of dashboard-admin.integration.test.ts). `POST /auth/register` is NOT here: it creates a company.
 */
export const ACCOUNT_ONLY_WRITES: ReadonlySet<string> = new Set([
  'POST /api/v1/auth/login',
  'POST /api/v1/auth/refresh',
  'POST /api/v1/auth/logout',
  'POST /api/v1/auth/change-password',
  'POST /api/v1/auth/sessions/revoke-others',
  'POST /api/v1/auth/password-reset/request',
  'POST /api/v1/auth/password-reset/confirm',
  'POST /api/v1/auth/email-verification/request',
  'POST /api/v1/auth/email-verification/confirm',
  'PATCH /api/v1/auth/me',
  // One timestamp on the caller's own row (ADR-0066).
  'POST /api/v1/company/notifications/seen',
  'POST /api/v1/admin/notifications/seen',
  // Requests are in none of the cached figures, and companies write them all day.
  'POST /api/v1/company/tickets',
  'POST /api/v1/company/tickets/:id/messages',
  'POST /api/v1/company/tickets/:id/close',
]);

/** Fields that must never reach the logs. */
const REDACTED_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  ...SECRET_PATHS,
];

function loggerOptions(env: Env) {
  return {
    level: env.LOG_LEVEL,
    redact: { paths: REDACTED_PATHS, censor: '[REDACTED]' },
    serializers: {
      // Errors from the database driver carry emails, hashes and bound values (see log-safe.ts).
      err: (error: Error) => serializeError(error),
      // Log the path only: query strings can carry tokens (reset links, etc.). The client IP is
      // masked here; the full address is kept in audit_logs for security events only.
      req: (request: FastifyRequest) => ({
        method: request.method,
        url: request.url.split('?', 1)[0] ?? '',
        remoteAddress: maskIp(request.ip),
      }),
    },
  };
}

/**
 * What the settings screen may show (ADR-0049). Written field by field on purpose: a new
 * environment variable is NOT shown until someone adds it here, so a secret cannot leak by being
 * added to the configuration.
 */
export function platformSettingsOf(env: Env): PlatformSettingsView {
  return {
    environment: env.NODE_ENV,
    timeZone: env.PLATFORM_TIME_ZONE,
    instances: env.API_INSTANCES,
    sharedState: sharedStateOf(env),
    accountEmail: { enabled: env.AUTH_EMAIL_ENABLED, transport: env.MAIL_TRANSPORT },
    renewalReminders: { enabled: env.RENEWAL_REMINDERS_ENABLED, leadDays: [...env.RENEWAL_REMINDER_LEAD_DAYS] },
    sessions: {
      accessTokenTtlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
    },
    trials: { source: 'plan_version' },
  };
}

export function buildApp(env: Env, deps: AppDeps, options: AppOptions = {}) {
  const logger =
    options.logStream !== undefined
      ? { ...loggerOptions(env), stream: options.logStream }
      : env.NODE_ENV === 'test'
        ? false
        : loggerOptions(env);

  const app = Fastify({
    logger,
    // A hop count is given as a function: Fastify's typings leave the number form out.
    trustProxy:
      typeof env.TRUST_PROXY === 'number'
        ? ((hops) => (_address: string, hop: number) => hop < hops)(env.TRUST_PROXY)
        : env.TRUST_PROXY,
    bodyLimit: MAX_BODY_BYTES,
    routerOptions: { maxParamLength: MAX_PARAM_LENGTH },
    requestTimeout: REQUEST_TIMEOUT_MS,
    // An address that cannot be decoded (`%zz`) or has an overlong part is refused by the router
    // before any hook runs: without this it gets Fastify's own body, which repeats the address.
    frameworkErrors: (error, _request, reply) => {
      void (reply as FastifyReply)
        .code(error.statusCode ?? 400)
        .header('x-content-type-options', 'nosniff')
        .send({ error: { code: 'BAD_REQUEST', message: 'Invalid address' } });
    },
    // Accept a well-formed incoming id (for tracing across services); otherwise generate one.
    // Anything else is ignored so clients cannot inject arbitrary text into the logs.
    genReqId: (request) => {
      const incoming = request.headers['x-request-id'];
      return typeof incoming === 'string' && REQUEST_ID_PATTERN.test(incoming)
        ? incoming
        : randomUUID();
    },
  });

  // Slow headers are cut off sooner than slow bodies (requestTimeout above).
  app.server.headersTimeout = HEADERS_TIMEOUT_MS;

  // Backpressure first, before any other hook does work for a request that will be refused
  // (ADR-0041). Health probes are exempt: an orchestrator must still see the process alive.
  const shedding = registerLoadShedding(app, {
    maxInflight: env.MAX_INFLIGHT_REQUESTS,
    maxEventLoopDelayMs: env.MAX_EVENT_LOOP_DELAY_MS,
    // The two probe paths exactly (R4-17): a prefix match would also exempt any future route whose
    // path merely starts with the same letters.
    exempt: (url) => {
      const path = url.split('?', 1)[0];
      return path === '/api/v1/health' || path === '/api/v1/health/ready';
    },
  });
  app.addHook('onClose', async () => shedding.stop());

  // Public catalog and site content from memory (ADR-0042). Any successful admin change to either
  // clears it BEFORE the admin's response leaves, so the next public read is fresh.
  configureInstanceCount(env.API_INSTANCES);
  const publicCache = createPublicCache(env.PUBLIC_CACHE_TTL_MS, undefined, {
    staleIfErrorMs: env.PUBLIC_CACHE_STALE_IF_ERROR_MS,
    onStale: (key, error) => app.log.warn({ err: error, key }, 'serving stale public content'),
  });
  app.addHook('onSend', async (request, reply, payload) => {
    if (
      request.method !== 'GET' &&
      request.method !== 'HEAD' &&
      reply.statusCode < 400 &&
      (request.url.startsWith('/api/v1/admin/catalog') || request.url.startsWith('/api/v1/admin/site'))
    ) {
      publicCache.clear();
    }
    return payload;
  });

  // The staff dashboard aggregates from memory for a few seconds (ADR-0053). Any successful write
  // through this instance clears them BEFORE its response leaves, so the person who renewed a
  // subscription or suspended a company sees the new numbers on the next read. The writes in
  // ACCOUNT_ONLY_WRITES are left out: they change none of these numbers, and a login rush (or any
  // company user editing their own name) would otherwise keep the cache empty exactly when it is
  // needed (R6-S07).
  const dashboardCache = createShortCache(env.DASHBOARD_CACHE_TTL_MS);
  app.addHook('onSend', async (request, reply, payload) => {
    if (
      request.method !== 'GET' &&
      request.method !== 'HEAD' &&
      request.method !== 'OPTIONS' &&
      reply.statusCode < 400 &&
      // The route as registered, not the text of the URL: a query string or a trailing slash
      // cannot move a request into or out of the list. An unknown route has no pattern and clears.
      !ACCOUNT_ONLY_WRITES.has(`${request.method} ${request.routeOptions.url ?? ''}`)
    ) {
      dashboardCache.clear();
    }
    return payload;
  });

  const { metrics } = options;
  if (metrics !== undefined) {
    app.addHook('onResponse', (request, reply, done) => {
      metrics.observe(request.method, request.routeOptions.url ?? 'unmatched', reply.statusCode, reply.elapsedTime / 1000);
      done();
    });
    metrics.addSource(() => [
      { name: 'axor_http_inflight_requests', help: 'Requests being handled now.', type: 'gauge', value: shedding.inflight() },
      { name: 'axor_event_loop_delay_seconds', help: 'Mean event loop delay over the last second.', type: 'gauge', value: shedding.eventLoopDelayMs() / 1000 },
      ...([['public', publicCache], ['dashboard', dashboardCache]] as const).flatMap(([cache, store]) => {
        const { hits, misses } = store.stats();
        return [['hit', hits] as const, ['miss', misses] as const].map(([result, value]) => ({
          name: 'axor_cache_lookups_total',
          help: 'Reads answered from memory (hit) or from the database (miss).',
          type: 'counter' as const,
          labels: { cache, result },
          value,
        }));
      }),
    ]);
  }

  // JSON is the only body format this API reads. Fastify also accepts text/plain by default,
  // which nothing needs; with it removed, any other content type answers 415.
  app.removeContentTypeParser('text/plain');

  app.addHook('onSend', async (request, reply, payload) => {
    void reply.header('x-request-id', request.id);
    return payload;
  });

  // Time limit on auth plus the handler (ADR-0020). Node cannot cancel a running handler, so when
  // the limit passes the client gets a 504 and the work may still finish in the background: a
  // write can complete after its 504. That is why the answer says "unknown outcome" and carries no
  // Retry-After unless the method is safe to repeat. The timer is dropped as soon as any answer
  // starts to be sent, and unref'd so it never keeps the process alive.
  if (env.REQUEST_HANDLER_TIMEOUT_MS > 0) {
    const timers = new WeakMap<FastifyRequest, NodeJS.Timeout>();
    app.addHook('preHandler', (request, reply, done) => {
      const timer = setTimeout(() => {
        if (reply.sent) return;
        request.log.warn(
          { route: request.routeOptions.url, timeoutMs: env.REQUEST_HANDLER_TIMEOUT_MS },
          'request timed out',
        );
        const safeToRepeat = ['GET', 'HEAD', 'OPTIONS'].includes(request.method);
        if (safeToRepeat) void reply.header('retry-after', '5');
        void reply.code(504).send({
          error: {
            code: 'REQUEST_TIMEOUT',
            message: safeToRepeat
              ? 'The request took too long, please try again shortly'
              : 'The request took too long and its outcome is unknown, check the current state before repeating it',
          },
        });
      }, env.REQUEST_HANDLER_TIMEOUT_MS);
      timer.unref();
      timers.set(request, timer);
      done();
    });
    app.addHook('onSend', (request, _reply, payload, done) => {
      clearTimeout(timers.get(request));
      done(null, payload);
    });
  }

  // Browsers may call this API only from the one configured web origin, with credentials
  // (the refresh cookie). Exact match: no wildcard, no regex, never reflecting arbitrary origins.
  void app.register(cors, {
    origin: [new URL(env.WEB_ORIGIN).origin],
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
    // idempotency-key: sent by the web app on writes that must not run twice (ADR-0026).
    allowedHeaders: ['content-type', 'authorization', 'x-request-id', 'idempotency-key'],
    // x-export-*: how many rows an export has and whether it was cut at the cap; a page on
    // another origin cannot read them from the download otherwise.
    exposedHeaders: ['x-request-id', 'retry-after', 'x-export-total', 'x-export-truncated'],
    maxAge: 600,
  });

  // Security headers on every response, including errors and 404s. This is a JSON API: no
  // document it returns may load, embed or be embedded, so the CSP allows nothing at all.
  void app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: 'same-site' },
    referrerPolicy: { policy: 'no-referrer' },
    // HSTS only where HTTPS is guaranteed; never pin a local development host.
    strictTransportSecurity:
      env.NODE_ENV === 'production' ? { maxAge: 31_536_000, includeSubDomains: true } : false,
  });

  // Unknown paths are rate limited too: every other route group has its own limit, and without
  // this one a scanner could probe paths without ever being slowed down. `global: false` keeps
  // this instance from touching the route groups, which register their own limits.
  void app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (_request, context) => tooManyRequests(Math.ceil(context.ttl / 1000)),
  });
  void app.after(() => {
    app.setNotFoundHandler(
      { preHandler: app.rateLimit({ max: NOT_FOUND_MAX_PER_MINUTE, timeWindow: '1 minute' }) },
      (_request, reply) => {
        void reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Resource not found' } });
      },
    );
    // The office ceiling (ADR-0062): signed-in groups count per user, and this ONE counter (one call,
    // one store) caps all signed-in requests from one address together. Requests without a genuine
    // token are skipped here: they are already counted per address by their group.
    if (deps.auth !== undefined) {
      const rateKey = rateKeyOf(deps.auth);
      const ceiling = app.rateLimit({
        max: () => perInstance(env.RATE_LIMIT_OFFICE_PER_MINUTE),
        timeWindow: '1 minute',
        keyGenerator: (request) => addressKey(request.ip),
        allowList: async (request) => !(await rateKey(request)).startsWith('user:'),
      });
      app.decorate('officeCeiling', async (request: FastifyRequest, reply: FastifyReply) => {
        await ceiling.call(app, request, reply);
      });
    }
  });

  // Unified error shape. Never expose stack traces or internal details.
  app.setErrorHandler((error: FastifyError, request, reply) => {
    // 4xx, and the one 503 the application raises itself: refused before any work (ADR-0041).
    if (error instanceof AppError && (error.statusCode < 500 || error.code === 'SERVICE_BUSY')) {
      const retryAfter = (error.details as { retryAfterSeconds?: unknown } | undefined)
        ?.retryAfterSeconds;
      if (typeof retryAfter === 'number') {
        void reply.header('retry-after', String(retryAfter));
      }
      void reply.code(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details !== undefined && { details: error.details }),
        },
      });
      return;
    }

    // Framework-level client errors (invalid JSON, payload too large, unsupported media type...).
    const isClientError =
      !(error instanceof AppError) &&
      error.statusCode !== undefined &&
      error.statusCode >= 400 &&
      error.statusCode < 500;
    if (isClientError) {
      void reply.code(error.statusCode ?? 400).send({
        error: { code: 'BAD_REQUEST', message: error.message },
      });
      return;
    }

    // The database is saturated or a statement ran too long (ADR-0019): nothing was half-applied,
    // so tell the client to retry shortly instead of reporting an opaque 500.
    if (isDatabaseBusy(error)) {
      request.log.warn({ err: error }, 'database busy');
      void reply.header('retry-after', '5');
      void reply.code(503).send({
        error: { code: 'SERVICE_BUSY', message: 'The service is busy, please try again shortly' },
      });
      return;
    }

    // The database is down, restarting or unreachable (ADR-0043): an outage of a dependency, so
    // 503 rather than an opaque 500. Retry-After only when repeating is safe: a read, or a request
    // whose statement provably never reached the database. A write on a connection that broke
    // midway has an unknown outcome, exactly like the 504 above.
    const unavailable = databaseUnavailable(error);
    if (unavailable !== null) {
      request.log.error({ err: error }, 'database unavailable');
      const safeToRepeat = !unavailable.reached || ['GET', 'HEAD', 'OPTIONS'].includes(request.method);
      if (safeToRepeat) void reply.header('retry-after', '5');
      void reply
        .code(503)
        .header('cache-control', 'no-store')
        .send({
          error: {
            code: 'SERVICE_UNAVAILABLE',
            message: safeToRepeat
              ? 'The service is temporarily unavailable, please try again shortly'
              : 'The service became unavailable and the outcome of this request is unknown, check the current state before repeating it',
          },
        });
      return;
    }

    request.log.error({ err: error }, 'unhandled error');
    void reply.code(500).send({
      error: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
    });
  });

  void app.register(healthRoutes(deps), { prefix: '/api/v1' });
  if (deps.auth !== undefined) {
    void app.register(authRoutes(deps.auth, env, deps.authRateLimitStore), { prefix: '/api/v1' });
  }
  if (deps.auth !== undefined && deps.catalogAdmin !== undefined) {
    void app.register(catalogAdminRoutes(deps.auth, deps.catalogAdmin, deps.idempotency), {
      prefix: '/api/v1',
    });
  }
  if (deps.auth !== undefined && deps.subscriptions !== undefined) {
    void app.register(subscriptionsRoutes(deps.auth, deps.subscriptions), { prefix: '/api/v1' });
    void app.register(subscriptionsAdminRoutes(deps.auth, deps.subscriptions, deps.idempotency), {
      prefix: '/api/v1',
    });
  }
  if (deps.auth !== undefined && deps.auditAdmin !== undefined) {
    void app.register(auditAdminRoutes(deps.auth, deps.auditAdmin, env.PLATFORM_TIME_ZONE), { prefix: '/api/v1' });
  }
  if (deps.auth !== undefined && deps.members !== undefined) {
    void app.register(membersRoutes(deps.auth, deps.members, new URL(env.WEB_ORIGIN).origin), { prefix: '/api/v1' });
  }
  if (deps.auth !== undefined && deps.support !== undefined) {
    void app.register(supportRoutes(deps.auth, deps.support, deps.idempotency), { prefix: '/api/v1' });
  }
  if (deps.auth !== undefined && deps.supportAdmin !== undefined) {
    void app.register(supportAdminRoutes(deps.auth, deps.supportAdmin, deps.idempotency, dashboardCache), { prefix: '/api/v1' });
  }
  if (deps.auth !== undefined && deps.tenantsAdmin !== undefined) {
    void app.register(tenantsAdminRoutes(deps.auth, deps.tenantsAdmin, new URL(env.WEB_ORIGIN).origin, dashboardCache), { prefix: '/api/v1' });
  }
  if (deps.auth !== undefined && deps.overviewAdmin !== undefined) {
    void app.register(overviewAdminRoutes(deps.auth, deps.overviewAdmin), { prefix: '/api/v1' });
  }
  if (deps.auth !== undefined && deps.companyProfile !== undefined) {
    void app.register(companyRoutes(deps.auth, deps.companyProfile, env.PLATFORM_TIME_ZONE), { prefix: '/api/v1' });
  }
  if (deps.auth !== undefined && deps.dashboardAdmin !== undefined) {
    void app.register(dashboardAdminRoutes(deps.auth, deps.dashboardAdmin, platformSettingsOf(env), dashboardCache), {
      prefix: '/api/v1',
    });
  }
  if (deps.auth !== undefined && deps.platformUsersAdmin !== undefined) {
    void app.register(platformUsersAdminRoutes(deps.auth, deps.platformUsersAdmin), { prefix: '/api/v1' });
  }
  if (deps.catalog !== undefined) {
    void app.register(catalogRoutes(deps.catalog, publicCache), { prefix: '/api/v1' });
  }
  if (deps.site !== undefined) {
    void app.register(siteRoutes(deps.site, publicCache), { prefix: '/api/v1' });
    if (deps.auth !== undefined) {
      void app.register(siteAdminRoutes(deps.auth, deps.site), { prefix: '/api/v1' });
      if (deps.media !== undefined) {
        void app.register(mediaAdminRoutes(deps.auth, deps.site, deps.media), { prefix: '/api/v1' });
      }
    }
  }
  if (deps.media !== undefined) {
    void app.register(mediaRoutes(deps.media), { prefix: '/api/v1' });
  }
  if (deps.systemLinks !== undefined && env.linkedSystems.size > 0) {
    if (deps.auth !== undefined) {
      void app.register(companySystemsRoutes(deps.auth, deps.systemLinks, env.linkedSystems), { prefix: '/api/v1' });
    }
    void app.register(integrationRoutes(deps.systemLinks, env.linkedSystems, env.SYSTEM_RATE_LIMIT_PER_MINUTE), {
      prefix: '/api/v1',
    });
  }

  return app;
}
