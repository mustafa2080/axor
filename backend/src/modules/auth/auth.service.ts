import { and, asc, eq, gt, inArray, isNull, min, ne } from 'drizzle-orm';
import { AppError, conflict, forbidden, tooManyRequests, unauthorized } from '../../common/errors.js';
import { uuidv7 } from '../../common/id.js';
import { createKeyedSerial } from '../../common/keyed-serial.js';
import type { Database } from '../../database/client.js';
import {
  createAuthAuditLogsRepository,
  type AuthAuditEvent,
  type AuthAuditLogsRepository,
} from '../../database/repositories/auth-audit-logs.repository.js';
import { createAuthTokensRepository } from '../../database/repositories/auth-tokens.repository.js';
import { createMfaRepository, type MfaRecord } from '../../database/repositories/mfa.repository.js';
import { createRefreshSessionsRepository } from '../../database/repositories/refresh-sessions.repository.js';
import { TenantAuditLogsRepository } from '../../database/repositories/tenant-audit-logs.repository.js';
import { isDuplicateEntry } from '../../database/errors.js';
import { retryOnDeadlock } from '../../database/retry.js';
import { refreshSessions, tenants, users } from '../../database/schema/index.js';
import type { AuthTokenPurpose, TenantRole } from '../../database/schema/index.js';
import type { Principal } from '../authz/principal.js';
import { requireTenantScope } from '../authz/tenant-scope.js';
import type { AccessTokenService } from './access-token.js';
import { memoryThrottles, type ThrottleFactory } from './login-throttle.js';
import type { Mailer, MailTemplate } from './mailer.js';
import { hashPassword, verifyPassword } from './password.js';
import { checkPasswordPolicy } from './password-policy.js';
import type { PasswordIssue } from './password-policy.js';
import { generateRefreshToken, hashRefreshToken, isWellFormedRefreshToken } from './refresh-token.js';
import {
  base32Encode,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  normalizeRecoveryCode,
  openSecret,
  otpauthUri,
  sealSecret,
  verifyTotp,
} from './totp.js';

export interface AuthContext {
  ip: string;
  userAgent: string | null;
  /** Correlates audit records with the request log. */
  requestId?: string;
  /** Fastify's request.log satisfies this. Used for security events only (never secrets). */
  log: { warn: (obj: object, msg: string) => void };
}

export interface AuthenticatedUser {
  principal: Principal;
  email: string;
  fullName: string | null;
  /** Whether the person confirmed this address through an emailed link (ADR-0033). */
  emailVerified: boolean;
  /** The password was chosen by somebody else and must be replaced first (ADR-0048). */
  mustChangePassword: boolean;
  /**
   * Only present while the second factor is switched on (ADR-0064). True for a platform account
   * that has not confirmed an authenticator app yet: it may only set one up, nothing else.
   */
  mfaSetupRequired?: boolean;
}

/** What a correct password leads to: a session, or a ticket for the second step (ADR-0064). */
export type SignInResult =
  | { status: 'session'; session: SessionTokens }
  | { status: 'mfa_required'; challengeToken: string; challengeExpiresAt: Date };

export interface MfaStatus {
  /** An authenticator app is confirmed and asked for at every sign-in. */
  enabled: boolean;
  /** A set-up was started and has not been confirmed with a first code. */
  pending: boolean;
  recoveryCodesLeft: number;
}

export interface MfaSetup {
  /** The secret in base32, for typing into an authenticator app by hand. */
  secret: string;
  /** The otpauth:// link the web app turns into a QR code. */
  otpauthUri: string;
}

export interface SessionTokens {
  accessToken: string;
  accessTokenExpiresAt: Date;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
  user: AuthenticatedUser;
}

export interface AuthServiceDeps {
  db: Database['db'];
  accessTokens: AccessTokenService;
  refreshTtlDays: number;
  /**
   * Account email (ADR-0033). Both are needed for password reset and email verification; without
   * them those methods refuse to run (the routes are not registered either).
   */
  mailer?: Mailer;
  /** The configured web origin (scheme and host, no path). Links in emails are built from this and nothing else. */
  webOrigin?: string;
  /**
   * Where the throttles count (ADR-0040). Default: this process's memory. With more than one API
   * instance the server passes the database-backed factory, so the limits hold across instances.
   */
  throttles?: ThrottleFactory;
  /**
   * Second sign-in factor for platform staff (ADR-0064). Present only when PLATFORM_MFA_ENABLED is
   * on; without it sign-in is exactly as before. `key` seals authenticator secrets at rest.
   */
  mfa?: { key: Buffer; issuer: string };
  /** Test hook: replace the audit writer (e.g. with one that fails). */
  audit?: AuthAuditLogsRepository;
  /** Test hook. */
  clock?: () => Date;
}

type UserRow = typeof users.$inferSelect;
interface LoadedUser {
  user: UserRow;
  tenantStatus: string | null;
}

const WINDOW_MS = 15 * 60 * 1000;
const REGISTRATION_WINDOW_MS = 60 * 60 * 1000;
const invalidCredentials = () => unauthorized('Invalid email or password');
const invalidSession = () => unauthorized('Invalid or expired session');
/** One answer for an unknown, used, expired or wrong-purpose email token. */
const invalidEmailToken = () =>
  new AppError(400, 'INVALID_OR_EXPIRED_TOKEN', 'This link is invalid or has expired');

export const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;
export const EMAIL_VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

// Where each kind of link lands in the web app (the application lives under /app since ADR-0055;
// the old /#/ form still redirects). The token rides after the `#`, so it is never
// sent to a server in a URL.
type MailedPurpose = Exclude<AuthTokenPurpose, 'invitation'>;
const emailLinkPath = (purpose: MailedPurpose): string =>
  purpose === 'email_verify' ? '/app#/verify-email' : '/app#/reset-password';
const EMAIL_TEMPLATES: Record<MailedPurpose, MailTemplate> = {
  password_reset: 'password_reset',
  email_verify: 'email_verify',
};

export interface SessionSummary {
  /** The session family: one sign-in on one device, across all its token rotations. */
  id: string;
  createdAt: Date;
  lastUsedAt: Date;
  userAgent: string | null;
  current: boolean;
}

/** What an invited person sees before they join (ADR-0066). */
export interface InvitationPreview {
  companyName: string;
  email: string;
  role: TenantRole;
}

export interface RegisterInput {
  companyName: string;
  email: string;
  password: string;
}

const PASSWORD_ISSUE_MESSAGES: Record<PasswordIssue, string> = {
  too_short: 'Password is too short',
  too_long: 'Password is too long',
  too_common: 'Password is too common',
  contains_email: 'Password must not contain your email address',
};

/** The Principal is built ONLY here, from the database record (ADR-0003 §5, ADR-0004 §2). */
function toPrincipal(
  user: Pick<UserRow, 'id' | 'tenantId' | 'tenantRole' | 'platformRole'>,
): Principal | null {
  if (user.tenantId !== null && user.tenantRole !== null && user.platformRole === null) {
    return { kind: 'tenant', userId: user.id, tenantId: user.tenantId, role: user.tenantRole };
  }
  if (user.tenantId === null && user.platformRole !== null) {
    return { kind: 'platform', userId: user.id, role: user.platformRole };
  }
  return null;
}

/** Active user, and (for company users) an active company. */
function mayAuthenticate({
  user,
  tenantStatus,
}: {
  user: Pick<UserRow, 'status' | 'tenantId'>;
  tenantStatus: string | null;
}): boolean {
  return user.status === 'active' && (user.tenantId === null || tenantStatus === 'active');
}

export function createAuthService(deps: AuthServiceDeps) {
  const { db, accessTokens } = deps;
  const now = deps.clock ?? (() => new Date());
  const sessions = createRefreshSessionsRepository(db);
  const auditLogs = deps.audit ?? createAuthAuditLogsRepository(db);
  const emailTokens = createAuthTokensRepository(db);
  const mfaStore = createMfaRepository(db);
  // Mail sends that were deliberately not awaited. See `sendTokenEmail`.
  const pendingMails = new Set<Promise<void>>();
  // Audit writes that were deliberately not awaited (failed logins). See `recordAudit`.
  const pendingAudits = new Set<Promise<void>>();

  /**
   * Writes an auth audit event. It never throws and never fails the request: a broken audit table
   * must not lock people out (audit_logs has no FKs by design). Caller IP and user agent are added
   * here; credentials never are (the repository rejects sensitive metadata keys).
   */
  function recordAudit(
    event: Omit<AuthAuditEvent, 'requestId'>,
    ctx: AuthContext,
    options: { wait: boolean },
  ): Promise<void> {
    const write = auditLogs
      .record({
        ...event,
        metadata: {
          ip: ctx.ip,
          ...(ctx.userAgent !== null && { userAgent: ctx.userAgent.slice(0, 255) }),
          ...event.metadata,
        },
        ...(ctx.requestId !== undefined && { requestId: ctx.requestId }),
      })
      .catch(() => {
        ctx.log.warn(
          { event: 'audit_write_failed', action: event.action, userId: event.userId },
          'could not record auth audit event',
        );
      });
    if (options.wait) return write;
    // Failed logins must take the same time whether or not the account exists, and an unknown
    // account writes nothing. So the write for a known account runs in the background.
    pendingAudits.add(write);
    void write.finally(() => pendingAudits.delete(write));
    return Promise.resolve();
  }
  // In memory by default; the server passes the shared (database) factory in production (ADR-0040).
  const throttle = deps.throttles ?? memoryThrottles;
  // 5 failures per (ip + email) and 30 per email across all IPs, per 15 minutes (ADR-0004 §6).
  // Only the (ip + email) key escalates (15 min, 30 min, 1 h ... up to 24 h): an attacker can only
  // reach it from his own address. The email-only key stays a flat window, because a longer block
  // there would let anyone lock a victim out of their own account (ADR-0004 §6).
  // Password checks for one account run one at a time in this process (R4-04). Each of them is
  // "read the failure count, verify (slow), record the failure", so a parallel burst used to read
  // the count before anyone had written it: 30 guesses at once in a window meant to allow 5.
  // A person signing in sends one request and never waits; only a burst on one account queues.
  const oneGuessAtATime = createKeyedSerial();

  const byIpAndEmail = throttle('login:ip-email', {
    maxFailures: 5,
    windowMs: WINDOW_MS,
    escalation: { maxBlockMs: 24 * 60 * 60 * 1000, memoryMs: 24 * 60 * 60 * 1000 },
  });
  const byEmail = throttle('login:email', { maxFailures: 30, windowMs: WINDOW_MS });
  // Registrations cost an Argon2 hash and create rows: 5 attempts per IP per hour (ADR-0004 §10).
  const registrationsByIp = throttle('register:ip', {
    maxFailures: 5,
    windowMs: REGISTRATION_WINDOW_MS,
  });

  // Wrong "current password" answers on the change-password endpoint: 5 per user per 15 minutes,
  // so a stolen access token cannot be used to guess the password (ADR-0004 §14).
  const changePasswordFailures = throttle('password-change:user', { maxFailures: 5, windowMs: WINDOW_MS });

  // Email requests are COUNTED (not failures): 3 an hour and one a minute per address, 10 an hour
  // per IP (ADR-0033). Over the limit the caller still gets the usual answer and nothing is sent,
  // because a 429 here would reveal that the address has an account.
  const resetByEmail = throttle('reset:email', { maxFailures: 3, windowMs: HOUR_MS });
  const resetGapByEmail = throttle('reset-gap:email', { maxFailures: 1, windowMs: 60 * 1000 });
  const resetByIp = throttle('reset:ip', { maxFailures: 10, windowMs: HOUR_MS });
  const verifyByUser = throttle('verify:user', { maxFailures: 3, windowMs: HOUR_MS });
  // Wrong or dead email tokens per IP: 10 per 15 minutes. The token has 256 random bits, so this
  // is not what stops guessing; it stops the endpoint from being hammered.
  const emailTokenFailuresByIp = throttle('email-token:ip', { maxFailures: 10, windowMs: WINDOW_MS });

  // Wrong second-factor codes (ADR-0064). A code is six digits and three are valid at any moment,
  // so guessing is bounded here, not by the code: 5 per (ip + account) with escalation, and 10 per
  // account across all addresses, per 15 minutes. Whoever gets this far already knows the password.
  const mfaByIpAndUser = throttle('mfa:ip-user', {
    maxFailures: 5,
    windowMs: WINDOW_MS,
    escalation: { maxBlockMs: 24 * 60 * 60 * 1000, memoryMs: 24 * 60 * 60 * 1000 },
  });
  const mfaByUser = throttle('mfa:user', { maxFailures: 10, windowMs: WINDOW_MS });
  // Wrong codes while setting up or renewing recovery codes, from a signed-in session.
  const mfaManageFailures = throttle('mfa-manage:user', { maxFailures: 5, windowMs: WINDOW_MS });

  function requireMail(): { mailer: Mailer; webOrigin: string } {
    if (deps.mailer === undefined || deps.webOrigin === undefined) {
      throw new Error('Account email is not configured');
    }
    return { mailer: deps.mailer, webOrigin: deps.webOrigin.replace(/\/+$/, '') };
  }

  /**
   * Issues a one-time token and sends its link. The send is NOT awaited: the answer must take the
   * same time whether or not anything is sent, and must not depend on a mail provider. A failed
   * send is logged by kind only; the person asks again.
   */
  async function sendTokenEmail(
    user: UserRow,
    purpose: MailedPurpose,
    ttlMs: number,
    ctx: AuthContext,
  ): Promise<void> {
    const { mailer, webOrigin } = requireMail();
    const issuedAt = now();
    const fresh = generateRefreshToken();
    await emailTokens.issue(
      {
        userId: user.id,
        purpose,
        tokenHash: fresh.tokenHash,
        email: user.email,
        expiresAt: new Date(issuedAt.getTime() + ttlMs),
      },
      issuedAt,
    );
    const link = `${webOrigin}${emailLinkPath(purpose)}?token=${fresh.token}`;
    const send = mailer
      .send({ to: user.email, template: EMAIL_TEMPLATES[purpose], link })
      .catch(() => {
        ctx.log.warn({ event: 'mail_send_failed', template: EMAIL_TEMPLATES[purpose] }, 'could not send account email');
      });
    pendingMails.add(send);
    void send.finally(() => pendingMails.delete(send));
  }

  async function loadUser(where: ReturnType<typeof eq>): Promise<LoadedUser | null> {
    const [row] = await db
      .select({ user: users, tenantStatus: tenants.status })
      .from(users)
      .leftJoin(tenants, eq(users.tenantId, tenants.id))
      .where(where)
      .limit(1);
    return row ?? null;
  }

  function refreshExpiry(): Date {
    return new Date(now().getTime() + deps.refreshTtlDays * 24 * 60 * 60 * 1000);
  }

  async function issueTokens(
    loaded: LoadedUser,
    refresh: { token: string; expiresAt: Date },
  ): Promise<SessionTokens> {
    const principal = toPrincipal(loaded.user);
    if (principal === null) throw invalidSession();
    const access = await accessTokens.sign(loaded.user.id);
    return {
      accessToken: access.token,
      accessTokenExpiresAt: access.expiresAt,
      refreshToken: refresh.token,
      refreshTokenExpiresAt: refresh.expiresAt,
      user: {
        principal,
        email: loaded.user.email,
        fullName: loaded.user.fullName,
        emailVerified: loaded.user.emailVerifiedAt !== null,
        mustChangePassword: loaded.user.mustChangePassword,
        ...(deps.mfa !== undefined && {
          mfaSetupRequired: await mfaSetupRequiredFor(principal, loaded.user.id),
        }),
      },
    };
  }

  // --- Second factor for platform staff (ADR-0064) ------------------------------------------------

  function requireMfa(): { key: Buffer; issuer: string } {
    if (deps.mfa === undefined) throw new Error('Two-step verification is not configured');
    return deps.mfa;
  }

  /** True for a platform account without a confirmed authenticator app, while the feature is on. */
  async function mfaSetupRequiredFor(principal: Principal, userId: string): Promise<boolean> {
    if (deps.mfa === undefined || principal.kind !== 'platform') return false;
    const record = await mfaStore.get(userId);
    return record === null || !record.confirmed;
  }

  /** The user behind a signed-in MFA call, who must be an active platform account. */
  async function platformUserForMfa(userId: string): Promise<LoadedUser> {
    const loaded = await loadUser(eq(users.id, userId));
    if (loaded === null || !mayAuthenticate(loaded)) throw invalidSession();
    if (toPrincipal(loaded.user)?.kind !== 'platform') {
      throw forbidden('Two-step verification is for platform accounts');
    }
    return loaded;
  }

  const invalidMfaCode = (status: 400 | 401) =>
    new AppError(status, 'INVALID_MFA_CODE', 'That code is not valid');

  /**
   * Accepts one authenticator code or one recovery code, and spends it in the same step so it can
   * never be used twice, even by two requests at the same moment. Returns how it was accepted.
   */
  async function acceptSecondFactor(
    userId: string,
    record: MfaRecord,
    submitted: string,
  ): Promise<'totp' | 'recovery' | null> {
    // Recovery codes first: they must still work when the secret cannot be opened (a lost key).
    const recovery = normalizeRecoveryCode(submitted);
    if (/^[A-Z0-9]{10}$/.test(recovery)) {
      return (await mfaStore.spendRecoveryCode(userId, hashRecoveryCode(recovery), now())) ? 'recovery' : null;
    }
    const secret = openSecret(record.sealedSecret, requireMfa().key, userId);
    const step = verifyTotp(secret, submitted, now(), record.lastUsedStep);
    return step !== null && (await mfaStore.spendStep(userId, step)) ? 'totp' : null;
  }

  /** The second step of sign-in: a ticket from `signIn` plus an authenticator or recovery code. */
  async function completeMfaLogin(
    challengeToken: string,
    code: string,
    ctx: AuthContext,
  ): Promise<SessionTokens> {
    requireMfa();
    const { userId } = await accessTokens.verifyMfaChallenge(challengeToken);
    return oneGuessAtATime.run(`mfa|${userId}`, async () => {
      const ipUserKey = `${ctx.ip}|${userId}`;
      const wait = Math.max(
        await mfaByIpAndUser.retryAfterSeconds(ipUserKey),
        await mfaByUser.retryAfterSeconds(userId),
      );
      if (wait > 0) throw tooManyRequests(wait);

      const loaded = await loadUser(eq(users.id, userId));
      const record = loaded === null ? null : await mfaStore.get(userId);
      if (loaded === null || !mayAuthenticate(loaded) || record === null || !record.confirmed) {
        throw invalidSession();
      }
      const method = await acceptSecondFactor(userId, record, code);
      if (method === null) {
        await mfaByIpAndUser.recordFailure(ipUserKey);
        await mfaByUser.recordFailure(userId);
        await recordAudit(
          {
            action: 'auth.mfa_failed',
            userId,
            tenantId: loaded.user.tenantId,
            metadata: { step: 'sign_in' },
          },
          ctx,
          { wait: false },
        );
        throw invalidMfaCode(401);
      }
      await mfaByIpAndUser.reset(ipUserKey);
      const session = await openSession(loaded, ctx);
      await recordAudit(
        {
          action: method === 'recovery' ? 'auth.mfa_recovery_used' : 'auth.mfa_verified',
          userId,
          tenantId: loaded.user.tenantId,
        },
        ctx,
        { wait: true },
      );
      return session;
    });
  }

  /** Starts (or restarts, while unconfirmed) the authenticator set-up for a platform account. */
  async function beginMfaSetup(userId: string, ctx: AuthContext): Promise<MfaSetup> {
    const { key, issuer } = requireMfa();
    const loaded = await platformUserForMfa(userId);
    const secret = generateTotpSecret();
    const started = await mfaStore.startEnrolment(userId, sealSecret(secret, key, userId), now());
    if (!started) throw conflict('Two-step verification is already on');
    await recordAudit(
      { action: 'auth.mfa_setup_started', userId, tenantId: loaded.user.tenantId },
      ctx,
      { wait: true },
    );
    return { secret: base32Encode(secret), otpauthUri: otpauthUri(secret, loaded.user.email, issuer) };
  }

  /** Proves the app works with a first code, turns the factor on, and hands out recovery codes once. */
  async function confirmMfaSetup(
    userId: string,
    code: string,
    ctx: AuthContext,
  ): Promise<{ recoveryCodes: string[] }> {
    const { key } = requireMfa();
    return oneGuessAtATime.run(`mfa-manage|${userId}`, async () => {
      const loaded = await platformUserForMfa(userId);
      const wait = await mfaManageFailures.retryAfterSeconds(userId);
      if (wait > 0) throw tooManyRequests(wait);
      const record = await mfaStore.get(userId);
      if (record === null || record.confirmed) throw conflict('There is no set-up waiting for a code');
      const step = verifyTotp(openSecret(record.sealedSecret, key, userId), code, now(), null);
      if (step === null) {
        await mfaManageFailures.recordFailure(userId);
        await recordAudit(
          {
            action: 'auth.mfa_failed',
            userId,
            tenantId: loaded.user.tenantId,
            metadata: { step: 'setup' },
          },
          ctx,
          { wait: false },
        );
        throw invalidMfaCode(400);
      }
      const recoveryCodes = generateRecoveryCodes();
      const confirmed = await mfaStore.confirmEnrolment(
        userId,
        step,
        recoveryCodes.map(hashRecoveryCode),
        now(),
      );
      if (!confirmed) throw conflict('There is no set-up waiting for a code');
      await mfaManageFailures.reset(userId);
      await recordAudit(
        { action: 'auth.mfa_enabled', userId, tenantId: loaded.user.tenantId },
        ctx,
        { wait: true },
      );
      return { recoveryCodes };
    });
  }

  /** Replaces all recovery codes after a fresh authenticator code. The old ones stop working. */
  async function regenerateMfaRecoveryCodes(
    userId: string,
    code: string,
    ctx: AuthContext,
  ): Promise<{ recoveryCodes: string[] }> {
    const { key } = requireMfa();
    return oneGuessAtATime.run(`mfa-manage|${userId}`, async () => {
      const loaded = await platformUserForMfa(userId);
      const wait = await mfaManageFailures.retryAfterSeconds(userId);
      if (wait > 0) throw tooManyRequests(wait);
      const record = await mfaStore.get(userId);
      if (record === null || !record.confirmed) throw conflict('Two-step verification is not on');
      // Only an authenticator code counts here: a recovery code cannot mint more recovery codes.
      const step = verifyTotp(openSecret(record.sealedSecret, key, userId), code, now(), record.lastUsedStep);
      if (step === null || !(await mfaStore.spendStep(userId, step))) {
        await mfaManageFailures.recordFailure(userId);
        await recordAudit(
          {
            action: 'auth.mfa_failed',
            userId,
            tenantId: loaded.user.tenantId,
            metadata: { step: 'recovery_codes' },
          },
          ctx,
          { wait: false },
        );
        throw invalidMfaCode(400);
      }
      const recoveryCodes = generateRecoveryCodes();
      await mfaStore.replaceRecoveryCodes(userId, recoveryCodes.map(hashRecoveryCode), now());
      await mfaManageFailures.reset(userId);
      await recordAudit(
        { action: 'auth.mfa_recovery_regenerated', userId, tenantId: loaded.user.tenantId },
        ctx,
        { wait: true },
      );
      return { recoveryCodes };
    });
  }

  async function mfaStatus(userId: string): Promise<MfaStatus> {
    requireMfa();
    await platformUserForMfa(userId);
    const record = await mfaStore.get(userId);
    return {
      enabled: record?.confirmed === true,
      pending: record !== null && !record.confirmed,
      recoveryCodesLeft: record?.confirmed === true ? await mfaStore.unusedRecoveryCodeCount(userId) : 0,
    };
  }

  /**
   * The database compares emails loosely (accent- and width-insensitive collation), the throttle
   * keys do not: `ádmin@x.com` would reach the `admin@x.com` account with a fresh counter every
   * time (R4-01). A row whose stored email is not exactly the normalized input is "not found".
   * The stored side is lower-cased the same way, so a row written with capitals by an older import
   * or by hand still signs in; only accent and width variants are refused.
   */
  function exactEmail(loaded: LoadedUser | null, normalized: string): LoadedUser | null {
    return loaded !== null && loaded.user.email.trim().toLowerCase() === normalized ? loaded : null;
  }

  /** Starts a brand-new session family (login, registration). */
  async function openSession(loaded: LoadedUser, ctx: AuthContext): Promise<SessionTokens> {
    const refresh = generateRefreshToken();
    const expiresAt = refreshExpiry();
    await sessions.create({
      userId: loaded.user.id,
      familyId: uuidv7(),
      tokenHash: refresh.tokenHash,
      expiresAt,
      userAgent: ctx.userAgent,
    });
    return issueTokens(loaded, { token: refresh.token, expiresAt });
  }

  /**
   * Password step of sign-in. With the second factor off (the default) it always ends in a
   * session. With it on, a platform account that has confirmed an authenticator app gets a
   * five-minute ticket instead, to be exchanged with a code in `completeMfaLogin`.
   */
  async function signIn(email: string, password: string, ctx: AuthContext): Promise<SignInResult> {
      const emailKey = email.trim().toLowerCase();
      const ipEmailKey = `${ctx.ip}|${emailKey}`;
      return oneGuessAtATime.run(`login|${emailKey}`, async () => {

        const wait = Math.max(
          await byIpAndEmail.retryAfterSeconds(ipEmailKey),
          await byEmail.retryAfterSeconds(emailKey),
        );
        if (wait > 0) throw tooManyRequests(wait);

        const loaded = exactEmail(await loadUser(eq(users.email, emailKey)), emailKey);
        // Always verify, even for an unknown account, so timing does not reveal whether it exists.
        const passwordOk = await verifyPassword(loaded?.user.passwordHash ?? null, password);

        if (loaded === null || !passwordOk || !mayAuthenticate(loaded)) {
          await byIpAndEmail.recordFailure(ipEmailKey);
          await byEmail.recordFailure(emailKey);
          if (loaded === null) {
            // Nothing to attribute it to and nothing to write: the request log is the only record.
            ctx.log.warn({ event: 'login_failed', knownAccount: false }, 'failed login');
          } else {
            // The reason is for administrators only; the client always gets the same 401.
            const reason = !passwordOk
              ? 'invalid_password'
              : loaded.user.status !== 'active'
                ? 'user_disabled'
                : 'tenant_inactive';
            await recordAudit(
              {
                action: 'auth.login_failed',
                userId: loaded.user.id,
                tenantId: loaded.user.tenantId,
                metadata: { reason },
              },
              ctx,
              { wait: false },
            );
          }
          throw invalidCredentials();
        }
        await byIpAndEmail.reset(ipEmailKey);
        // The password was right. A platform account with a confirmed authenticator app is not in
        // yet: it holds a short-lived ticket that opens nothing by itself (ADR-0064).
        const principal = toPrincipal(loaded.user);
        if (deps.mfa !== undefined && principal?.kind === 'platform') {
          const record = await mfaStore.get(loaded.user.id);
          if (record?.confirmed === true) {
            const challenge = await accessTokens.signMfaChallenge(loaded.user.id);
            return {
              status: 'mfa_required',
              challengeToken: challenge.token,
              challengeExpiresAt: challenge.expiresAt,
            };
          }
        }
        const session = await openSession(loaded, ctx);
        await recordAudit(
          { action: 'auth.login', userId: loaded.user.id, tenantId: loaded.user.tenantId },
          ctx,
          { wait: true },
        );
        return { status: 'session', session };
      });
  }

  /**
   * The invited person behind a live invitation token, or null: unknown, used, replaced or expired
   * link, somebody who already joined, or a company that is not active. All look the same outside.
   */
  async function loadInvitation(tokenHash: string): Promise<{ loaded: LoadedUser; preview: InvitationPreview } | null> {
    const seen = await emailTokens.peek(tokenHash, 'invitation', now());
    if (seen === null) return null;
    const [row] = await db
      .select({ user: users, tenantStatus: tenants.status, companyName: tenants.name })
      .from(users)
      .innerJoin(tenants, eq(users.tenantId, tenants.id))
      .where(eq(users.id, seen.userId))
      .limit(1);
    if (row === undefined || row.user.status !== 'invited' || row.tenantStatus !== 'active') return null;
    if (row.user.email !== seen.email || row.user.tenantRole === null) return null;
    return {
      loaded: { user: row.user, tenantStatus: row.tenantStatus },
      preview: { companyName: row.companyName, email: row.user.email, role: row.user.tenantRole },
    };
  }

  /** Runs `read` for a well-formed link token; a dead one counts against the address (10 per 15 minutes). */
  async function withInvitation<T>(
    token: string,
    ctx: AuthContext,
    read: (tokenHash: string, found: { loaded: LoadedUser; preview: InvitationPreview }) => Promise<T | null>,
  ): Promise<T> {
    const wait = await emailTokenFailuresByIp.retryAfterSeconds(ctx.ip);
    if (wait > 0) throw tooManyRequests(wait);
    if (isWellFormedRefreshToken(token)) {
      const tokenHash = hashRefreshToken(token);
      const found = await loadInvitation(tokenHash);
      const result = found === null ? null : await read(tokenHash, found);
      if (result !== null) return result;
    }
    await emailTokenFailuresByIp.recordFailure(ctx.ip);
    throw invalidEmailToken();
  }

  return {
    signIn,
    completeMfaLogin,

    /** Which company invites whom, for the page the link opens. Does not use the link up. */
    previewInvitation(token: string, ctx: AuthContext): Promise<InvitationPreview> {
      return withInvitation(token, ctx, async (_tokenHash, { preview }) => preview);
    },

    /**
     * Joins a company (ADR-0066): sets the person's own password, makes the account active and opens
     * a session. The link is spent in the same transaction, so of two uses at once one wins. Company
     * and role come from the invited row, never from the request. The address is NOT marked verified:
     * the link was handed over by the inviter, which proves nothing about the mailbox.
     */
    acceptInvitation(
      input: { token: string; password: string; fullName: string | null },
      ctx: AuthContext,
    ): Promise<SessionTokens> {
      return withInvitation(input.token, ctx, async (tokenHash, { loaded }) => {
        const { user } = loaded;
        const issues = checkPasswordPolicy(input.password, { email: user.email });
        if (issues.length > 0) {
          throw new AppError(
            400,
            'VALIDATION_ERROR',
            'Request validation failed',
            issues.map((issue) => ({ path: 'password', message: PASSWORD_ISSUE_MESSAGES[issue] })),
          );
        }
        const passwordHash = await hashPassword(input.password);
        const at = now();
        const joined = await retryOnDeadlock<boolean>(() =>
          db.transaction(async (tx) => {
            // Company, then token, then person: the company row is what suspension locks.
            const [company] = await tx
              .select({ status: tenants.status })
              .from(tenants)
              .where(eq(tenants.id, user.tenantId ?? ''))
              .limit(1)
              .for('update');
            if (company?.status !== 'active') return false;
            const token = await emailTokens.consume(tx, tokenHash, 'invitation', at);
            if (token === null || token.userId !== user.id) return false;
            const [result] = await tx
              .update(users)
              .set({ passwordHash, passwordChangedAt: at, status: 'active', fullName: input.fullName })
              .where(and(eq(users.id, user.id), eq(users.status, 'invited')));
            return result.affectedRows === 1;
          }),
        );
        if (!joined) return null;
        const fresh = await loadUser(eq(users.id, user.id));
        if (fresh === null || !mayAuthenticate(fresh)) return null;
        const session = await openSession(fresh, ctx);
        await recordAudit({ action: 'member.joined', userId: user.id, tenantId: user.tenantId }, ctx, { wait: true });
        return session;
      });
    },
    beginMfaSetup,
    confirmMfaSetup,
    regenerateMfaRecoveryCodes,
    mfaStatus,

    /** Password sign-in for callers that only handle a finished session. See `signIn`. */
    async login(email: string, password: string, ctx: AuthContext): Promise<SessionTokens> {
      const result = await signIn(email, password, ctx);
      if (result.status === 'session') return result.session;
      throw forbidden('A second sign-in step is required');
    },

    /**
     * Creates a company and its owner in ONE transaction, then signs the owner in.
     * Role and tenant are fixed here (never taken from the request). Trials/subscriptions are
     * not started here: they need the plan catalog (phase D).
     */
    async register(input: RegisterInput, ctx: AuthContext): Promise<SessionTokens> {
      const email = input.email.trim().toLowerCase();

      const issues = checkPasswordPolicy(input.password, { email });
      if (issues.length > 0) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'Request validation failed',
          issues.map((issue) => ({ path: 'password', message: PASSWORD_ISSUE_MESSAGES[issue] })),
        );
      }

      // Counted from here on: only attempts that cost a hash and a transaction.
      const wait = await registrationsByIp.retryAfterSeconds(ctx.ip);
      if (wait > 0) throw tooManyRequests(wait);
      await registrationsByIp.recordFailure(ctx.ip);

      // Hash BEFORE touching the database so a taken email costs the same time as a free one.
      const passwordHash = await hashPassword(input.password);

      const tenantId = uuidv7();
      const userId = uuidv7();
      try {
        await db.transaction(async (tx) => {
          await tx.insert(tenants).values({ id: tenantId, name: input.companyName.trim() });
          await tx.insert(users).values({
            id: userId,
            email,
            passwordHash,
            tenantId,
            tenantRole: 'owner',
          });
        });
      } catch (error) {
        // Registration needs an explicit answer, so a taken email is visible here. Mitigated by the
        // per-IP limits above; the full fix is email verification (ADR-0004 §10).
        if (isDuplicateEntry(error)) throw conflict('This email is already registered');
        throw error;
      }

      // Audit never blocks or fails a registration (audit_logs has no FKs by design).
      try {
        const scope = requireTenantScope({ kind: 'tenant', userId, tenantId, role: 'owner' });
        await new TenantAuditLogsRepository(db, scope).record({
          action: 'tenant.registered',
          targetType: 'tenant',
          targetId: tenantId,
          ...(ctx.requestId !== undefined && { requestId: ctx.requestId }),
        });
      } catch {
        ctx.log.warn({ event: 'audit_write_failed', tenantId }, 'could not record registration');
      }

      const loaded = await loadUser(eq(users.id, userId));
      if (loaded === null) throw invalidSession();
      // With account email on, a new owner gets a verification link right away. Never blocks or
      // fails the registration.
      if (deps.mailer !== undefined && deps.webOrigin !== undefined) {
        try {
          await verifyByUser.recordFailure(userId);
          await sendTokenEmail(loaded.user, 'email_verify', EMAIL_VERIFY_TTL_MS, ctx);
        } catch {
          ctx.log.warn({ event: 'mail_send_failed', template: 'email_verify' }, 'could not issue verification link');
        }
      }
      return openSession(loaded, ctx);
    },

    /**
     * Step one of a password reset (ADR-0033). It resolves the same way for every input: unknown
     * address, disabled account, suspended company, account without a password, or over the limit.
     * Only a live account with a password gets a link.
     */
    async requestPasswordReset(emailInput: string, ctx: AuthContext): Promise<void> {
      requireMail();
      const email = emailInput.trim().toLowerCase();
      const limited =
        await resetByIp.retryAfterSeconds(ctx.ip) > 0 ||
        await resetByEmail.retryAfterSeconds(email) > 0 ||
        await resetGapByEmail.retryAfterSeconds(email) > 0;
      await resetByIp.recordFailure(ctx.ip);
      if (limited) {
        ctx.log.warn({ event: 'password_reset_request_limited' }, 'password reset request over the limit');
        return;
      }
      await resetByEmail.recordFailure(email);
      await resetGapByEmail.recordFailure(email);

      const loaded = exactEmail(await loadUser(eq(users.email, email)), email);
      if (loaded === null || !mayAuthenticate(loaded) || loaded.user.passwordHash === null) {
        ctx.log.warn(
          { event: 'password_reset_requested', eligible: false },
          'password reset requested for an account that cannot use it',
        );
        return;
      }
      await sendTokenEmail(loaded.user, 'password_reset', PASSWORD_RESET_TTL_MS, ctx);
      await recordAudit(
        { action: 'auth.password_reset_requested', userId: loaded.user.id, tenantId: loaded.user.tenantId },
        ctx,
        { wait: false },
      );
    },

    /**
     * Step two: sets a new password with a link token. Like `changePassword` it revokes every
     * session, and it does NOT sign the person in: an emailed token never becomes a session.
     * A password the policy refuses leaves the token usable.
     */
    async confirmPasswordReset(
      input: { token: string; newPassword: string },
      ctx: AuthContext,
    ): Promise<void> {
      const wait = await emailTokenFailuresByIp.retryAfterSeconds(ctx.ip);
      if (wait > 0) throw tooManyRequests(wait);
      const fail = async () => {
        await emailTokenFailuresByIp.recordFailure(ctx.ip);
        return invalidEmailToken();
      };
      if (!isWellFormedRefreshToken(input.token)) throw await fail();
      const tokenHash = hashRefreshToken(input.token);

      // Cheap look first: a dead token never costs an Argon2 hash.
      const seen = await emailTokens.peek(tokenHash, 'password_reset', now());
      if (seen === null) throw await fail();
      const loaded = await loadUser(eq(users.id, seen.userId));
      if (loaded === null || !mayAuthenticate(loaded) || loaded.user.email !== seen.email) throw await fail();

      const issues = checkPasswordPolicy(input.newPassword, { email: loaded.user.email });
      if (issues.length > 0) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'Request validation failed',
          issues.map((issue) => ({ path: 'newPassword', message: PASSWORD_ISSUE_MESSAGES[issue] })),
        );
      }
      const newHash = await hashPassword(input.newPassword);
      const changedAt = now();
      const userId = loaded.user.id;

      const done = await retryOnDeadlock<boolean>(() =>
        db.transaction(async (tx) => {
          // The decision is taken again here, under a row lock: of two uses of one link, one wins.
          const token = await emailTokens.consume(tx, tokenHash, 'password_reset', changedAt);
          if (token === null || token.userId !== userId) return false;
          await tx
            .update(users)
            .set({
              passwordHash: newHash,
              passwordChangedAt: changedAt,
              // The person chose this password themselves (ADR-0048).
              mustChangePassword: false,
              // Using the link proves control of the mailbox it was sent to.
              ...(loaded.user.emailVerifiedAt === null && { emailVerifiedAt: changedAt }),
            })
            .where(eq(users.id, userId));
          await tx
            .update(refreshSessions)
            .set({ revokedAt: changedAt })
            .where(and(eq(refreshSessions.userId, userId), isNull(refreshSessions.revokedAt)));
          await emailTokens.cancelForUser(tx, userId, changedAt, 'password_reset');
          return true;
        }),
      );
      if (!done) throw await fail();
      await changePasswordFailures.reset(userId);
      await recordAudit(
        { action: 'auth.password_reset_completed', userId, tenantId: loaded.user.tenantId },
        ctx,
        { wait: true },
      );
    },

    /** Sends a verification link to the signed-in person's own address. Nothing is sent once verified. */
    async requestEmailVerification(userId: string, ctx: AuthContext): Promise<void> {
      requireMail();
      const loaded = await loadUser(eq(users.id, userId));
      if (loaded === null || !mayAuthenticate(loaded)) throw invalidSession();
      if (loaded.user.emailVerifiedAt !== null) return;
      const wait = await verifyByUser.retryAfterSeconds(userId);
      if (wait > 0) throw tooManyRequests(wait);
      await verifyByUser.recordFailure(userId);
      await sendTokenEmail(loaded.user, 'email_verify', EMAIL_VERIFY_TTL_MS, ctx);
      await recordAudit(
        { action: 'auth.email_verification_requested', userId, tenantId: loaded.user.tenantId },
        ctx,
        { wait: true },
      );
    },

    /**
     * Confirms an address with a link token. No sign-in needed: the link may be opened on another
     * device, and the token is the authorization. The address must still be the user's.
     */
    async confirmEmailVerification(tokenInput: string, ctx: AuthContext): Promise<void> {
      const wait = await emailTokenFailuresByIp.retryAfterSeconds(ctx.ip);
      if (wait > 0) throw tooManyRequests(wait);
      const fail = async () => {
        await emailTokenFailuresByIp.recordFailure(ctx.ip);
        return invalidEmailToken();
      };
      if (!isWellFormedRefreshToken(tokenInput)) throw await fail();
      const tokenHash = hashRefreshToken(tokenInput);
      const at = now();

      const verified = await retryOnDeadlock<{ userId: string; tenantId: string | null } | null>(() =>
        db.transaction(async (tx) => {
          const token = await emailTokens.consume(tx, tokenHash, 'email_verify', at);
          if (token === null) return null;
          const [user] = await tx
            .select({ id: users.id, email: users.email, tenantId: users.tenantId, emailVerifiedAt: users.emailVerifiedAt })
            .from(users)
            .where(eq(users.id, token.userId))
            .limit(1);
          if (user === undefined || user.email !== token.email) return null;
          if (user.emailVerifiedAt === null) {
            await tx.update(users).set({ emailVerifiedAt: at }).where(eq(users.id, user.id));
          }
          return { userId: user.id, tenantId: user.tenantId };
        }),
      );
      if (verified === null) throw await fail();
      await recordAudit(
        { action: 'auth.email_verified', userId: verified.userId, tenantId: verified.tenantId },
        ctx,
        { wait: true },
      );
    },

    /**
     * The signed-in person's live sessions, one per device sign-in. `currentToken` is the refresh
     * cookie of the caller, used only to mark which one is this device.
     */
    async listSessions(userId: string, currentToken: string | null): Promise<SessionSummary[]> {
      const at = now();
      const live = await db
        .select({
          familyId: refreshSessions.familyId,
          tokenHash: refreshSessions.tokenHash,
          userAgent: refreshSessions.userAgent,
          lastUsedAt: refreshSessions.createdAt,
        })
        .from(refreshSessions)
        .where(
          and(
            eq(refreshSessions.userId, userId),
            isNull(refreshSessions.revokedAt),
            gt(refreshSessions.expiresAt, at),
          ),
        )
        .orderBy(asc(refreshSessions.createdAt))
        .limit(100);
      const currentHash = currentToken === null ? null : hashRefreshToken(currentToken);
      // When each device signed in: the oldest row still stored for its family (rows older than
      // the purge grace are gone, so this is a lower bound for very old sessions). One query.
      const firstSeen = new Map<string, Date>();
      if (live.length > 0) {
        const rows = await db
          .select({ familyId: refreshSessions.familyId, createdAt: min(refreshSessions.createdAt) })
          .from(refreshSessions)
          .where(inArray(refreshSessions.familyId, live.map((row) => row.familyId)))
          .groupBy(refreshSessions.familyId);
        for (const row of rows) {
          if (row.createdAt !== null) firstSeen.set(row.familyId, new Date(row.createdAt));
        }
      }
      const result = live.map((row): SessionSummary => ({
        id: row.familyId,
        createdAt: firstSeen.get(row.familyId) ?? row.lastUsedAt,
        lastUsedAt: row.lastUsedAt,
        userAgent: row.userAgent,
        current: currentHash !== null && row.tokenHash === currentHash,
      }));
      return result;
    },

    /**
     * Signs out every other device. Needs the caller's own live refresh token: without one there
     * is no "this device" to keep, and the request is refused instead of signing everything out.
     */
    async revokeOtherSessions(userId: string, currentToken: string, ctx: AuthContext): Promise<number> {
      const at = now();
      const [current] = await db
        .select({ familyId: refreshSessions.familyId })
        .from(refreshSessions)
        .where(
          and(
            eq(refreshSessions.tokenHash, hashRefreshToken(currentToken)),
            eq(refreshSessions.userId, userId),
            isNull(refreshSessions.revokedAt),
            gt(refreshSessions.expiresAt, at),
          ),
        )
        .limit(1);
      if (current === undefined) throw invalidSession();
      const [result] = await db
        .update(refreshSessions)
        .set({ revokedAt: at })
        .where(
          and(
            eq(refreshSessions.userId, userId),
            isNull(refreshSessions.revokedAt),
            ne(refreshSessions.familyId, current.familyId),
          ),
        );
      const loaded = await loadUser(eq(users.id, userId));
      await recordAudit(
        {
          action: 'auth.sessions_revoked',
          userId,
          tenantId: loaded?.user.tenantId ?? null,
          metadata: { revoked: result.affectedRows },
        },
        ctx,
        { wait: true },
      );
      return result.affectedRows;
    },

    /**
     * Step-up check before a sensitive action (ADR-0034): the signed-in person proves again that
     * they know their password. A stolen access token alone is then not enough to, say, suspend
     * a company. Wrong answers share the change-password throttle (5 per 15 minutes per user)
     * and are audited with the action they were trying to confirm.
     */
    async confirmPassword(
      userId: string,
      password: string,
      action: string,
      ctx: AuthContext,
    ): Promise<void> {
      return oneGuessAtATime.run(`password|${userId}`, async () => {
        const wait = await changePasswordFailures.retryAfterSeconds(userId);
        if (wait > 0) throw tooManyRequests(wait);
        const loaded = await loadUser(eq(users.id, userId));
        if (loaded === null || !mayAuthenticate(loaded)) throw invalidSession();
        const matches = await verifyPassword(loaded.user.passwordHash, password);
        if (!matches) {
          await changePasswordFailures.recordFailure(userId);
          await recordAudit(
            {
              action: 'auth.step_up_failed',
              userId,
              tenantId: loaded.user.tenantId,
              metadata: { for: action },
            },
            ctx,
            { wait: true },
          );
          throw new AppError(400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect');
        }
        await changePasswordFailures.reset(userId);
      });
    },

    /**
     * Changes the password of an already authenticated user (ADR-0004 §14). Needs the current
     * password. In ONE transaction it stores the new hash, stamps `password_changed_at` and revokes
     * every refresh session; access tokens issued before the stamp are rejected by `authenticate`.
     * The caller gets a brand-new session so the device that made the change stays signed in.
     */
    async changePassword(
      userId: string,
      input: { currentPassword: string; newPassword: string },
      ctx: AuthContext,
    ): Promise<SessionTokens> {
      return oneGuessAtATime.run(`password|${userId}`, async () => {
        const wait = await changePasswordFailures.retryAfterSeconds(userId);
        if (wait > 0) throw tooManyRequests(wait);

        const loaded = await loadUser(eq(users.id, userId));
        if (loaded === null || !mayAuthenticate(loaded)) throw invalidSession();
        const { user } = loaded;

        const currentOk = await verifyPassword(user.passwordHash, input.currentPassword);
        if (!currentOk) {
          await changePasswordFailures.recordFailure(userId);
          await recordAudit(
            {
              action: 'auth.password_change_failed',
              userId,
              tenantId: user.tenantId,
              metadata: { reason: 'invalid_current_password' },
            },
            ctx,
            { wait: true },
          );
          throw new AppError(400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect');
        }

        const issues = checkPasswordPolicy(input.newPassword, { email: user.email });
        const problems = issues.map((issue) => ({
          path: 'newPassword',
          message: PASSWORD_ISSUE_MESSAGES[issue],
        }));
        if (input.newPassword.normalize('NFKC') === input.currentPassword.normalize('NFKC')) {
          problems.push({ path: 'newPassword', message: 'New password must differ from the current one' });
        }
        if (problems.length > 0) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Request validation failed', problems);
        }

        const newHash = await hashPassword(input.newPassword);
        const changedAt = now();
        // A concurrent refresh locks the same session rows; retry if InnoDB picks us as the victim.
        await retryOnDeadlock<void>(() =>
          db.transaction(async (tx) => {
            await tx
              .update(users)
              .set({ passwordHash: newHash, passwordChangedAt: changedAt, mustChangePassword: false })
              .where(eq(users.id, userId));
            await tx
              .update(refreshSessions)
              .set({ revokedAt: changedAt })
              .where(and(eq(refreshSessions.userId, userId), isNull(refreshSessions.revokedAt)));
            // A reset link that is still live must not outlive a password change (ADR-0033).
            await emailTokens.cancelForUser(tx, userId, changedAt, 'password_reset');
          }),
        );
        await changePasswordFailures.reset(userId);

        await recordAudit(
          { action: 'auth.password_changed', userId, tenantId: user.tenantId },
          ctx,
          { wait: true },
        );
        const updated = await loadUser(eq(users.id, userId));
        if (updated === null) throw invalidSession();
        return openSession(updated, ctx);
      });
    },

    /**
     * Sets or clears the signed-in person's own display name (ADR-0013). The audit row records
     * that the name changed, never the name itself.
     */
    async updateProfile(
      userId: string,
      input: { fullName: string | null },
      ctx: AuthContext,
    ): Promise<AuthenticatedUser> {
      const loaded = await loadUser(eq(users.id, userId));
      if (loaded === null || !mayAuthenticate(loaded)) throw invalidSession();
      await db.update(users).set({ fullName: input.fullName }).where(eq(users.id, userId));
      await recordAudit(
        {
          action: 'auth.profile_updated',
          userId,
          tenantId: loaded.user.tenantId,
          metadata: { field: 'full_name', cleared: input.fullName === null },
        },
        ctx,
        { wait: true },
      );
      const updated = await loadUser(eq(users.id, userId));
      const principal = updated === null ? null : toPrincipal(updated.user);
      if (updated === null || principal === null) throw invalidSession();
      return {
        principal,
        email: updated.user.email,
        fullName: updated.user.fullName,
        emailVerified: updated.user.emailVerifiedAt !== null,
        mustChangePassword: updated.user.mustChangePassword,
      };
    },

    async refresh(token: string, ctx: AuthContext): Promise<SessionTokens> {
      const next = generateRefreshToken();
      const expiresAt = refreshExpiry();
      const result = await sessions.rotate(
        hashRefreshToken(token),
        { tokenHash: next.tokenHash, expiresAt, userAgent: ctx.userAgent },
        now(),
      );

      if (result.status === 'reuse_detected') {
        ctx.log.warn(
          { event: 'refresh_token_reuse', userId: result.userId, familyId: result.familyId },
          'refresh token reuse detected: session family revoked',
        );
        const owner = await loadUser(eq(users.id, result.userId));
        if (owner !== null) {
          await recordAudit(
            {
              action: 'auth.refresh_reuse_detected',
              userId: owner.user.id,
              tenantId: owner.user.tenantId,
              metadata: { familyId: result.familyId },
            },
            ctx,
            { wait: true },
          );
        }
        throw invalidSession();
      }
      if (result.status === 'invalid') throw invalidSession();

      const loaded = await loadUser(eq(users.id, result.userId));
      if (loaded === null || !mayAuthenticate(loaded)) {
        await sessions.revokeFamily(result.familyId, now());
        throw invalidSession();
      }
      return issueTokens(loaded, { token: next.token, expiresAt });
    },

    /** Idempotent: an unknown or already-revoked token is not an error (and is not audited). */
    async logout(token: string, ctx: AuthContext): Promise<void> {
      const ended = await sessions.revokeFamilyByTokenHash(hashRefreshToken(token), now());
      if (ended === null) return;
      const owner = await loadUser(eq(users.id, ended.userId));
      if (owner === null) return;
      await recordAudit(
        { action: 'auth.logout', userId: owner.user.id, tenantId: owner.user.tenantId },
        ctx,
        { wait: true },
      );
    },

    /** Waits for audit writes that were not awaited by their request. Call before closing the DB. */
    async drain(): Promise<void> {
      await Promise.all([...pendingAudits, ...pendingMails]);
    },

    /**
     * The user id of a genuine, unexpired access token, or null. Only the token check, no database:
     * it picks the rate-limit counter before `authenticate` runs (ADR-0062), never grants access.
     */
    async verifiedUserId(accessToken: string): Promise<string | null> {
      try {
        return (await accessTokens.verify(accessToken)).userId;
      } catch {
        return null;
      }
    },

    /** Resolves a Bearer access token to the current, database-backed identity. */
    async authenticate(accessToken: string): Promise<AuthenticatedUser> {
      const verified = await accessTokens.verify(accessToken);
      // Runs on EVERY authenticated request, so it reads only what the identity needs (ADR-0035):
      // never the password hash, which `loadUser` carries for the sign-in paths.
      const [loaded] = await db
        .select({
          user: {
            id: users.id,
            email: users.email,
            fullName: users.fullName,
            status: users.status,
            tenantId: users.tenantId,
            tenantRole: users.tenantRole,
            platformRole: users.platformRole,
            emailVerifiedAt: users.emailVerifiedAt,
            passwordChangedAt: users.passwordChangedAt,
            mustChangePassword: users.mustChangePassword,
          },
          tenantStatus: tenants.status,
        })
        .from(users)
        .leftJoin(tenants, eq(users.tenantId, tenants.id))
        .where(eq(users.id, verified.userId))
        .limit(1);
      const principal = loaded === undefined ? null : toPrincipal(loaded.user);
      if (loaded === undefined || principal === null || !mayAuthenticate(loaded)) {
        throw unauthorized('Invalid or expired token');
      }
      // A password change signs out every token issued before it (compared in whole seconds,
      // because JWT `iat` has no sub-second precision). Tokens minted by the change itself pass.
      const changedAt = loaded.user.passwordChangedAt;
      if (
        changedAt !== null &&
        Math.floor(verified.issuedAt.getTime() / 1000) < Math.floor(changedAt.getTime() / 1000)
      ) {
        throw unauthorized('Invalid or expired token');
      }
      return {
        principal,
        email: loaded.user.email,
        fullName: loaded.user.fullName,
        emailVerified: loaded.user.emailVerifiedAt !== null,
        mustChangePassword: loaded.user.mustChangePassword,
        ...(deps.mfa !== undefined && {
          mfaSetupRequired: await mfaSetupRequiredFor(principal, loaded.user.id),
        }),
      };
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
