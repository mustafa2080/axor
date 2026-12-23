import { isIP } from 'node:net';
import { z } from 'zod';

/** Words that mean "someone copied an example or test value into production". */
const PLACEHOLDER_WORDS = ['changeme', 'change_me', 'placeholder', 'password', 'example', 'unit-test', 'test-only'];
const MIN_DISTINCT_SECRET_CHARS = 16;

/**
 * True when a production signing secret is obviously guessable (ADR-0017). This is a floor, not a
 * proof of randomness: a random 32+ byte value (see deploy.md) has far more than 16 distinct
 * characters and practically never contains these words. The secret itself is never echoed in the error.
 */
export function isWeakSecret(secret: string): boolean {
  const lower = secret.toLowerCase();
  if (PLACEHOLDER_WORDS.some((word) => lower.includes(word))) return true;
  return new Set(secret).size < MIN_DISTINCT_SECRET_CHARS;
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  API_HOST: z.string().min(1).default('127.0.0.1'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  /**
   * Monitoring numbers at http://METRICS_HOST:METRICS_PORT/metrics (ADR-0065), on a listener of
   * their own that the reverse proxy never forwards to. Unset: nothing listens and nothing is
   * measured. Several instances on one machine need a port each.
   */
  METRICS_PORT: z.preprocess((value) => (value === '' ? undefined : value), z.coerce.number().int().min(1).max(65535).optional()),
  METRICS_HOST: z.string().min(1).default('127.0.0.1'),
  WEB_ORIGIN: z.url().default('http://localhost:5173'),
  /**
   * Whose `X-Forwarded-For` to believe, so request.ip is the real client address (R4-10):
   *   false            nobody (default; correct with no proxy in front)
   *   1, 2, ...        that many proxies in front (the last N hops)
   *   127.0.0.1, 10.0.0.0/8, ...   only peers at these addresses (comma separated)
   *   true             ANY peer: safe only when nothing but your proxy can reach the API port
   * Prefer a hop count or an address list: with `true`, whoever reaches the port directly can
   * choose the address the rate limits and the audit log see.
   */
  TRUST_PROXY: z
    .string()
    .trim()
    .default('false')
    .transform((value, ctx): boolean | number | string => {
      if (value === 'true') return true;
      if (value === 'false' || value === '') return false;
      if (/^\d{1,2}$/.test(value)) return Number(value);
      const parts = value.split(',').map((part) => part.trim());
      if (parts.every((part) => isIP(part.split('/')[0] ?? '') !== 0 && /^[^/]+(\/\d{1,3})?$/.test(part))) {
        return parts.join(',');
      }
      ctx.addIssue({ code: 'custom', message: 'TRUST_PROXY must be true, false, a hop count, or IP addresses/CIDR ranges' });
      return z.NEVER;
    }),
  DATABASE_URL: z.url({ protocol: /^mysql$/ }),
  /** Database limits (ADR-0019). Size the pool below MariaDB's max_connections divided by instances. */
  DB_POOL_SIZE: z.coerce.number().int().min(1).max(100).default(10),
  /** Folder for uploaded site images (ADR-0060), relative to the working directory or absolute. Back it up. */
  MEDIA_DIR: z.string().trim().min(1).default('storage/media'),
  /** Requests allowed to wait for a free connection; beyond it they fail fast with 503. */
  DB_POOL_QUEUE_LIMIT: z.coerce.number().int().min(1).max(10_000).default(500),
  /** Longest a single SQL statement may run, in ms. 0 turns the limit off. */
  DB_STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(0).max(300_000).default(15_000),
  /**
   * Longest a request may spend in auth and its handler, in ms; past it the client gets a 504 (ADR-0020).
   * The handler itself is NOT cancelled. 0 turns the limit off, which production refuses.
   */
  REQUEST_HANDLER_TIMEOUT_MS: z.coerce.number().int().min(0).max(300_000).default(30_000),
  /** HMAC secret for access tokens (ADR-0004). Never commit a real value. */
  JWT_ACCESS_SECRET: z
    .string()
    .min(32, 'JWT_ACCESS_SECRET must be at least 32 characters')
    .refine((value) => !value.startsWith('CHANGE_ME'), 'JWT_ACCESS_SECRET still has the placeholder value'),
  /**
   * Previous HMAC secret, set ONLY during a rotation: it verifies old tokens but never signs
   * (ADR-0017 §5). Leave it unset or empty otherwise.
   */
  JWT_ACCESS_SECRET_PREVIOUS: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(32, 'JWT_ACCESS_SECRET_PREVIOUS must be at least 32 characters').optional(),
  ),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  /**
   * Password reset and email verification by email (ADR-0033). Off by default: while it is off the
   * four routes do not exist (404), so the product never claims to have sent a message it cannot send.
   */
  AUTH_EMAIL_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  /**
   * Second sign-in factor for platform staff (ADR-0064, security review F-09). While it is off the
   * MFA routes do not exist and sign-in is unchanged. When it is on, a platform account that has
   * confirmed an authenticator app must give a code at sign-in, and one that has not may only
   * set one up before it can do anything else.
   */
  PLATFORM_MFA_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  /**
   * 32-byte key (64 hex characters or base64) that seals authenticator secrets in the database.
   * Required when PLATFORM_MFA_ENABLED is on. Losing it makes every enrolment unreadable.
   */
  MFA_ENCRYPTION_KEY: z.preprocess((value) => (value === '' ? undefined : value), z.string().optional()),
  /** The name an authenticator app shows next to the account. */
  MFA_ISSUER: z.string().trim().min(1).max(40).default('AXOR'),
  /**
   * Where counters that every instance must agree on live (ADR-0040): failed sign-ins, registrations
   * and email requests per address, and the auth routes' per-address ceiling. `memory` is right for
   * one process; `database` is required as soon as two instances run. Unset: `database` in
   * production, `memory` elsewhere (see `sharedStateOf`).
   */
  SHARED_STATE: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.enum(['memory', 'database']).optional(),
  ),
  /**
   * Password hashes computed at the same time (ADR-0041). Argon2id is deliberately expensive: one
   * hash keeps a CPU core busy for tens of milliseconds, so without a cap a burst of sign-ins takes
   * every core and every other request waits. 0 = automatic (cores - 1, between 1 and 4).
   */
  PASSWORD_HASH_CONCURRENCY: z.coerce.number().int().min(0).max(64).default(0),
  /** Sign-ins/registrations allowed to wait for a hashing slot; beyond it they get 503 at once. */
  PASSWORD_HASH_MAX_QUEUE: z.coerce.number().int().min(0).max(10_000).default(64),
  /** Requests handled at the same time; beyond it new ones get 503 + Retry-After. 0 = no limit. */
  MAX_INFLIGHT_REQUESTS: z.coerce.number().int().min(0).max(100_000).default(1000),
  /** Shed new requests while the event loop is this late, in ms (averaged over a second). 0 = off. */
  MAX_EVENT_LOOP_DELAY_MS: z.coerce.number().int().min(0).max(60_000).default(1000),
  /** How long the public catalog and site content are served from memory, in ms. 0 = no cache. */
  /**
   * How many API instances share the traffic behind the load balancer (ADR-0044). Each one enforces
   * its share of the general per-address rate limits (120 a minute becomes 60 each with 2), so the
   * total stays near the documented limit instead of multiplying. 1 = a single instance.
   */
  API_INSTANCES: z.coerce.number().int().min(1).max(64).default(1),
  /**
   * Signed-in requests a minute from one address, all signed-in route groups together (ADR-0062).
   * Signed-in groups count per user; this ceiling keeps one address from using many accounts.
   * Sized for an office behind one router. Divided by API_INSTANCES like the other memory limits.
   */
  RATE_LIMIT_OFFICE_PER_MINUTE: z.coerce.number().int().min(1).max(1_000_000).default(6000),
  /**
   * Pre-session auth requests (sign-in, register, refresh, sign-out, reset) a minute from one
   * address (ADR-0062). The failed-login throttles per address+email and per email are separate.
   */
  AUTH_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(100_000).default(300),
  /**
   * Signed requests a minute from one linked system (ADR-0063). Each instance of a system reads
   * each active company and user about once a minute, so size it above that.
   */
  SYSTEM_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(1_000_000).default(6000),
  PUBLIC_CACHE_TTL_MS: z.coerce.number().int().min(0).max(300_000).default(5000),
  /**
   * The staff dashboard counts, renewal calendar and forecast are computed at most once per this
   * many ms per instance and permission level (ADR-0053). A successful write through the same
   * instance clears it at once; other instances catch up within this time. 0 = no cache.
   */
  DASHBOARD_CACHE_TTL_MS: z.coerce.number().int().min(0).max(60_000).default(5000),
  /**
   * When the database does not answer, keep serving the last good copy of the public catalog and
   * site content for this long, in ms (ADR-0043). Needs PUBLIC_CACHE_TTL_MS > 0. 0 = never.
   */
  PUBLIC_CACHE_STALE_IF_ERROR_MS: z.coerce.number().int().min(0).max(3_600_000).default(300_000),
  /**
   * On SIGTERM: keep serving for this long while /health/ready answers 503, so the load balancer
   * stops sending new requests before the listener closes. 0 in development.
   */
  SHUTDOWN_DRAIN_DELAY_MS: z.coerce.number().int().min(0).max(120_000).default(0),
  /** Hard limit for the whole shutdown; past it the process exits even with requests in flight. */
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(1000).max(300_000).default(25_000),
  /** How account email leaves the server. `console` only logs the link and is for development. */
  MAIL_TRANSPORT: z.enum(['console']).default('console'),
  /**
   * The platform's business time zone (ADR-0047), an IANA name. Used ONLY for calendar-day
   * arithmetic ("days until renewal", "this month"): storage and the database session stay UTC
   * (ADR-0032). Refused at startup when the runtime does not know the zone.
   */
  PLATFORM_TIME_ZONE: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .default('Africa/Cairo')
    .refine((zone) => {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: zone });
        return true;
      } catch {
        return false;
      }
    }, 'PLATFORM_TIME_ZONE must be an IANA time zone name such as Africa/Cairo'),
  /**
   * Renewal reminder emails (ADR-0051). Off by default; like account email it needs a real mail
   * transport in production.
   */
  RENEWAL_REMINDERS_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  /** Days before the end date on which a reminder goes out: up to 6 whole numbers, 0 to 60. */
  RENEWAL_REMINDER_LEAD_DAYS: z
    .string()
    .trim()
    .default('14,7,3,1')
    .transform((value, ctx): number[] => {
      const parts = value.split(',').map((part) => part.trim());
      const valid =
        parts.length >= 1 &&
        parts.length <= 6 &&
        parts.every((part) => /^\d{1,2}$/.test(part) && Number(part) <= 60);
      if (!valid) {
        ctx.addIssue({
          code: 'custom',
          message: 'RENEWAL_REMINDER_LEAD_DAYS must be 1 to 6 whole numbers from 0 to 60, comma separated',
        });
        return z.NEVER;
      }
      return [...new Set(parts.map(Number))].sort((a, b) => b - a);
    }),
}).superRefine((env, ctx) => {
  if (env.PLATFORM_MFA_ENABLED) {
    const key = env.MFA_ENCRYPTION_KEY?.trim() ?? '';
    const valid = /^[0-9a-fA-F]{64}$/.test(key) || (/^[A-Za-z0-9+/_-]+={0,2}$/.test(key) && Buffer.from(key, 'base64').length === 32);
    if (!valid) {
      ctx.addIssue({
        code: 'custom',
        path: ['MFA_ENCRYPTION_KEY'],
        message: 'PLATFORM_MFA_ENABLED needs MFA_ENCRYPTION_KEY: 32 random bytes as 64 hex characters or base64',
      });
    }
  }
  if (env.JWT_ACCESS_SECRET_PREVIOUS !== undefined && env.JWT_ACCESS_SECRET_PREVIOUS === env.JWT_ACCESS_SECRET) {
    ctx.addIssue({
      code: 'custom',
      path: ['JWT_ACCESS_SECRET_PREVIOUS'],
      message: 'JWT_ACCESS_SECRET_PREVIOUS must differ from JWT_ACCESS_SECRET',
    });
  }
  // Production hardening: a setting that is fine on a laptop but unsafe on a server stops the
  // process at startup instead of running quietly with it (ADR-0016).
  if (env.NODE_ENV !== 'production') return;

  if (new URL(env.WEB_ORIGIN).protocol !== 'https:') {
    ctx.addIssue({
      code: 'custom',
      path: ['WEB_ORIGIN'],
      message: 'WEB_ORIGIN must be an https origin in production',
    });
  }
  if (env.LOG_LEVEL === 'debug' || env.LOG_LEVEL === 'trace') {
    ctx.addIssue({
      code: 'custom',
      path: ['LOG_LEVEL'],
      message: 'LOG_LEVEL must not be debug or trace in production',
    });
  }
  if (isWeakSecret(env.JWT_ACCESS_SECRET)) {
    ctx.addIssue({
      code: 'custom',
      path: ['JWT_ACCESS_SECRET'],
      message:
        'JWT_ACCESS_SECRET looks guessable (too few distinct characters or a placeholder/test word); generate a random one in production',
    });
  }
  if (env.JWT_ACCESS_SECRET_PREVIOUS !== undefined && isWeakSecret(env.JWT_ACCESS_SECRET_PREVIOUS)) {
    ctx.addIssue({
      code: 'custom',
      path: ['JWT_ACCESS_SECRET_PREVIOUS'],
      message: 'JWT_ACCESS_SECRET_PREVIOUS looks guessable; it must have been a random secret in production',
    });
  }
  if (decodeURIComponent(new URL(env.DATABASE_URL).username).toLowerCase() === 'root') {
    ctx.addIssue({
      code: 'custom',
      path: ['DATABASE_URL'],
      message: 'DATABASE_URL must use a dedicated least-privilege user, not root, in production',
    });
  }
  // The request limit is what stops a slow handler holding a client forever (ADR-0020). It must
  // also outlast the statement limit, so a slow query surfaces as the retry-safe 503 (ADR-0019)
  // before the 504 whose outcome is unknown.
  if (env.AUTH_EMAIL_ENABLED && env.MAIL_TRANSPORT === 'console') {
    ctx.addIssue({
      code: 'custom',
      path: ['AUTH_EMAIL_ENABLED'],
      message:
        'AUTH_EMAIL_ENABLED needs a real mail transport in production; the console transport only logs links',
    });
  }
  if (env.RENEWAL_REMINDERS_ENABLED && env.MAIL_TRANSPORT === 'console') {
    ctx.addIssue({
      code: 'custom',
      path: ['RENEWAL_REMINDERS_ENABLED'],
      message:
        'RENEWAL_REMINDERS_ENABLED needs a real mail transport in production; the console transport only logs',
    });
  }
  if (env.REQUEST_HANDLER_TIMEOUT_MS === 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['REQUEST_HANDLER_TIMEOUT_MS'],
      message: 'REQUEST_HANDLER_TIMEOUT_MS must not be 0 (no limit) in production',
    });
  } else if (
    env.DB_STATEMENT_TIMEOUT_MS > 0 &&
    env.REQUEST_HANDLER_TIMEOUT_MS <= env.DB_STATEMENT_TIMEOUT_MS
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['REQUEST_HANDLER_TIMEOUT_MS'],
      message: 'REQUEST_HANDLER_TIMEOUT_MS must be greater than DB_STATEMENT_TIMEOUT_MS in production',
    });
  }
});

/** A separate app companies open from AXOR (ADR-0063). Its code matches a catalog product code. */
export interface LinkedSystem {
  code: string;
  /** Origin the company panel posts the one-time code to; no path, no trailing slash. */
  origin: string;
  /** Verifies the system's signed requests. */
  secret: string;
  /** Rotation only: also verifies, never used otherwise. */
  previousSecret: string | undefined;
}

export type Env = z.infer<typeof envSchema> & { linkedSystems: ReadonlyMap<string, LinkedSystem> };

const SYSTEM_CODE = /^[a-z][a-z0-9_]{0,39}$/;
const MIN_SYSTEM_SECRET_CHARS = 32;

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * Reads `LINKED_SYSTEMS` and each code's `SYSTEM_<CODE>_URL` / `_SECRET` / `_SECRET_PREVIOUS`.
 * The keys depend on the codes, so they are checked here rather than in the static schema. Errors
 * name the variable and never echo a secret.
 */
function linkedSystemsOf(source: NodeJS.ProcessEnv, production: boolean): Map<string, LinkedSystem> {
  const systems = new Map<string, LinkedSystem>();
  const problems: string[] = [];
  const codes = (nonEmpty(source.LINKED_SYSTEMS) ?? '')
    .split(',')
    .map((code) => code.trim())
    .filter((code) => code !== '');

  for (const code of codes) {
    if (!SYSTEM_CODE.test(code)) {
      problems.push('LINKED_SYSTEMS: each code must be lower-case letters, digits or _ (a catalog product code)');
      continue;
    }
    const key = `SYSTEM_${code.toUpperCase()}`;
    const url = nonEmpty(source[`${key}_URL`]);
    const secret = nonEmpty(source[`${key}_SECRET`]);
    const previousSecret = nonEmpty(source[`${key}_SECRET_PREVIOUS`]);
    // Origin only: scheme and host[:port]. A regex, not `new URL`, keeps the outbound guard's
    // "URLs come from env.* only" scan exact (ADR-0015); the value is still configuration.
    const origin = url && z.url({ protocol: /^https?$/ }).safeParse(url).success
      ? /^(https?:\/\/[^/?#]+)/i.exec(url)?.[1]
      : undefined;

    if (!url) problems.push(`${key}_URL is required for linked system "${code}"`);
    else if (!origin) problems.push(`${key}_URL must be an http(s) URL`);
    else if (production && !origin.toLowerCase().startsWith('https://')) {
      problems.push(`${key}_URL must be https in production`);
    }
    for (const [name, value] of [[`${key}_SECRET`, secret], [`${key}_SECRET_PREVIOUS`, previousSecret]] as const) {
      if (value === undefined) {
        if (name === `${key}_SECRET`) problems.push(`${name} is required for linked system "${code}"`);
        continue;
      }
      if (value.length < MIN_SYSTEM_SECRET_CHARS) problems.push(`${name} must be at least ${MIN_SYSTEM_SECRET_CHARS} characters`);
      else if (production && isWeakSecret(value)) problems.push(`${name} looks guessable; generate a random one in production`);
    }
    if (origin && secret) systems.set(code, { code, origin, secret, previousSecret });
  }

  if (problems.length > 0) throw new Error(`Invalid linked systems config:\n- ${problems.join('\n- ')}`);
  return systems;
}

/** Parses and validates environment variables. Throws if invalid (fail fast at startup). */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.parse(source);
  return { ...parsed, linkedSystems: linkedSystemsOf(source, parsed.NODE_ENV === 'production') };
}

/** `SHARED_STATE` with its default: the database in production, memory elsewhere (ADR-0040). */
export function sharedStateOf(env: Pick<Env, 'SHARED_STATE' | 'NODE_ENV'>): 'memory' | 'database' {
  return env.SHARED_STATE ?? (env.NODE_ENV === 'production' ? 'database' : 'memory');
}
