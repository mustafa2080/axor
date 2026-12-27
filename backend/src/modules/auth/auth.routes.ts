import { addressKey, perInstance } from '../../common/rate-share.js';
import cookie from '@fastify/cookie';
import rateLimit, { type FastifyRateLimitStoreCtor } from '@fastify/rate-limit';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AppError, forbidden, tooManyRequests, unauthorized } from '../../common/errors.js';
import { userAgentOf } from '../../common/request.js';
import { ok } from '../../common/response.js';
import { isBlank, nullIfBlank, parseInput } from '../../common/validation.js';
import type { Env } from '../../config/env.js';
import { createAuthenticate, rateKeyOf } from './authenticate.js';
import type { AuthContext, AuthService, AuthenticatedUser, SessionTokens } from './auth.service.js';
import { isWellFormedRefreshToken } from './refresh-token.js';

declare module 'fastify' {
  interface FastifyContextConfig {
    /** An auth route that needs a session: rate limited per user, not per address (ADR-0062). */
    perUser?: boolean;
  }
}

/** Per signed-in user on the auth routes that need a session, as before ADR-0062. */
const AUTH_PER_USER_PER_MINUTE = 30;

const loginBody = z.strictObject({
  email: z.string().trim().min(3).max(320),
  password: z.string().min(1).max(256),
});

// Second factor (ADR-0064). The ticket is a signed token and the code is an authenticator code or a
// recovery code; the service decides which, so here only sane size limits.
const mfaVerifyBody = z.strictObject({
  mfaToken: z.string().min(1).max(2048),
  code: z.string().trim().min(6).max(32),
});
const mfaCodeBody = z.strictObject({ code: z.string().trim().min(6).max(32) });

// Strict: role, tenantId, status... sent by a client are rejected, never ignored (mass assignment).
// The password's own rules (length, common, contains email) are enforced by the service policy.
const registerBody = z.strictObject({
  companyName: z
    .string()
    .trim()
    .min(2)
    .max(200)
    .refine(
      (value) =>
        [...value].every((char) => {
          const code = char.codePointAt(0) ?? 0;
          return code > 31 && code !== 127;
        }),
      'Company name has invalid characters',
    )
    // Two zero-width characters pass `min(2)` and would create a company whose name shows nothing.
    .refine((value) => !isBlank(value), 'Company name is required'),
  email: z.string().trim().max(320).pipe(z.email()),
  password: z.string().min(1).max(256),
});

// The new password's rules are enforced by the service policy; here only sane size limits.
const changePasswordBody = z.strictObject({
  currentPassword: z.string().min(1).max(256),
  newPassword: z.string().min(1).max(256),
});

// The token's shape is checked by the service; here only a sane size limit.
const emailBody = z.strictObject({ email: z.string().trim().min(3).max(320) });
const resetConfirmBody = z.strictObject({
  token: z.string().min(1).max(128),
  newPassword: z.string().min(1).max(256),
});
const tokenBody = z.strictObject({ token: z.string().min(1).max(128) });

const COOKIE_PATH = '/api/v1/auth';

// Only the display name can be edited here. Strict: email, role, status... are rejected, not ignored.
// An empty or null name clears it. Control characters are refused so the name is safe to render.
const fullName = z
  .string()
  .trim()
  .max(100)
  .refine(
    (value) =>
      [...value].every((char) => {
        const code = char.codePointAt(0) ?? 0;
        return code > 31 && code !== 127;
      }),
    'Name has invalid characters',
  )
  .nullable();
const updateProfileBody = z.strictObject({ fullName });
// Company and role are not here on purpose: they come from the invited account (ADR-0066).
const acceptInvitationBody = z.strictObject({
  token: z.string().min(1).max(128),
  password: z.string().min(1).max(256),
  fullName: fullName.default(null),
});

function publicUser({
  principal,
  email,
  fullName,
  emailVerified,
  mustChangePassword,
  mfaSetupRequired,
}: AuthenticatedUser) {
  return {
    id: principal.userId,
    email,
    fullName,
    emailVerified,
    mustChangePassword,
    // Only while the second factor is switched on; the web app routes to the set-up screen on it.
    ...(mfaSetupRequired !== undefined && { mfaSetupRequired }),
    kind: principal.kind,
    role: principal.role,
    tenantId: principal.kind === 'tenant' ? principal.tenantId : null,
  };
}

/** What the API calls "the user": `SessionUser` in packages/contracts. */
export type SessionUserView = ReturnType<typeof publicUser>;

/**
 * /auth/login, /auth/refresh, /auth/logout, /auth/me  (ADR-0004).
 * The refresh token only ever travels in an HttpOnly cookie and is never part of a response body.
 */
export function authRoutes(auth: AuthService, env: Env, rateLimitStore?: FastifyRateLimitStoreCtor) {
  const secure = env.NODE_ENV === 'production';
  const cookieName = secure ? '__Secure-axor_rt' : 'axor_rt';
  const webOrigin = new URL(env.WEB_ORIGIN).origin;
  const authenticate = createAuthenticate(auth);
  // The only two authenticated endpoints an account that must change its password may call
  // (ADR-0048). Sign-out and refresh work from the cookie and do not pass through here.
  // A new staff account can owe both steps; the password comes first, so the missing app must not
  // block it, or the account could finish neither (ADR-0064).
  const authenticatePending = createAuthenticate(auth, {
    allowPendingPasswordChange: true,
    allowPendingMfaSetup: true,
  });
  // Reading who you are works in every pending state, so the web app can decide where to send you.
  const authenticateWhoAmI = createAuthenticate(auth, {
    allowPendingPasswordChange: true,
    allowPendingMfaSetup: true,
  });
  // Set-up of the authenticator app: allowed while it is still required, but not while the password
  // still has to be replaced (the password comes first).
  const authenticateMfaSetup = createAuthenticate(auth, { allowPendingMfaSetup: true });

  const cookieOptions = { path: COOKIE_PATH, httpOnly: true, secure, sameSite: 'strict' } as const;

  /** CSRF defence on top of SameSite=Strict: browsers always send Origin on POST. */
  function requireTrustedOrigin(request: FastifyRequest): void {
    if (request.headers.origin !== webOrigin) throw forbidden('Untrusted origin');
  }

  /** The signed-in staff member. A company user is refused here, before the body is looked at. */
  function staffIdOf(request: FastifyRequest): string {
    if (request.auth === undefined) throw unauthorized();
    if (request.auth.principal.kind !== 'platform') throw forbidden();
    return request.auth.principal.userId;
  }

  function contextOf(request: FastifyRequest): AuthContext {
    return {
      ip: request.ip,
      requestId: request.id,
      userAgent: userAgentOf(request.headers),
      log: request.log,
    };
  }

  function sendSession(reply: FastifyReply, session: SessionTokens) {
    void reply.setCookie(cookieName, session.refreshToken, {
      ...cookieOptions,
      expires: session.refreshTokenExpiresAt,
    });
    return ok({
      accessToken: session.accessToken,
      accessTokenExpiresAt: session.accessTokenExpiresAt.toISOString(),
      user: publicUser(session.user),
    });
  }

  return async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
    await app.register(cookie);
    // Per address on every route before a session (sign-in, register, refresh, reset), even when a
    // valid token is attached: a token must not buy extra attempts. Per user on the routes that need
    // a session (ADR-0062). Failed-login throttling lives in the service.
    // With several API instances the count is shared through the database (ADR-0040).
    const rateKey = rateKeyOf(auth);
    await app.register(rateLimit, {
      keyGenerator: (request) =>
        request.routeOptions.config.perUser === true ? rateKey(request) : addressKey(request.ip),
      max: (_request, key) => {
        const max = key.startsWith('user:') ? AUTH_PER_USER_PER_MINUTE : env.AUTH_RATE_LIMIT_PER_MINUTE;
        // Shared store: the count is already cluster-wide. In memory: this instance's share.
        return rateLimitStore !== undefined ? max : perInstance(max);
      },
      timeWindow: '1 minute',
      ...(rateLimitStore !== undefined && { store: rateLimitStore }),
      errorResponseBuilder: (_request, context) => tooManyRequests(Math.ceil(context.ttl / 1000)),
    });
    app.addHook('onSend', async (_request, reply, payload) => {
      void reply.header('cache-control', 'no-store');
      return payload;
    });
    // The routes that need a session: per user, and inside the office ceiling (ADR-0062).
    const signedIn = (preHandler: typeof authenticate) =>
      ({ preHandler, onRequest: app.officeCeiling, config: { perUser: true } }) as const;

    app.post('/auth/register', async (request, reply) => {
      requireTrustedOrigin(request);
      const body = parseInput(registerBody, request.body);
      const session = await auth.register(body, contextOf(request));
      void reply.code(201);
      return sendSession(reply, session);
    });

    // Joining a company by invitation link (ADR-0066). POST for the look too, so the token is never
    // part of a URL that a log or a proxy keeps.
    app.post('/auth/invitation/preview', async (request) => {
      requireTrustedOrigin(request);
      const body = parseInput(tokenBody, request.body);
      return ok(await auth.previewInvitation(body.token, contextOf(request)));
    });

    app.post('/auth/invitation/accept', async (request, reply) => {
      requireTrustedOrigin(request);
      const body = parseInput(acceptInvitationBody, request.body);
      const session = await auth.acceptInvitation(
        { token: body.token, password: body.password, fullName: nullIfBlank(body.fullName) },
        contextOf(request),
      );
      void reply.code(201);
      return sendSession(reply, session);
    });

    app.post('/auth/login', async (request, reply) => {
      requireTrustedOrigin(request);
      const body = parseInput(loginBody, request.body);
      const result = await auth.signIn(body.email, body.password, contextOf(request));
      if (result.status === 'mfa_required') {
        // Right password, second step still to come: a ticket, no session and no cookie.
        return ok({
          mfaRequired: true as const,
          mfaToken: result.challengeToken,
          mfaTokenExpiresAt: result.challengeExpiresAt.toISOString(),
        });
      }
      return sendSession(reply, result.session);
    });

    // Second factor (ADR-0064). The routes exist only while PLATFORM_MFA_ENABLED is on; otherwise
    // they answer 404 like any unknown path.
    if (env.PLATFORM_MFA_ENABLED) {
      // Public like /auth/login: the ticket from login is the only credential. Per address rate limit
      // above, and per account throttles in the service.
      app.post('/auth/mfa/verify', async (request, reply) => {
        requireTrustedOrigin(request);
        const body = parseInput(mfaVerifyBody, request.body);
        return sendSession(
          reply,
          await auth.completeMfaLogin(body.mfaToken, body.code, contextOf(request)),
        );
      });

      app.get('/auth/mfa', signedIn(authenticateMfaSetup), async (request) => {
        return ok(await auth.mfaStatus(staffIdOf(request)));
      });

      // Starts a set-up and returns the secret once. Starting again before confirming replaces it.
      app.post('/auth/mfa/setup', signedIn(authenticateMfaSetup), async (request) => {
        requireTrustedOrigin(request);
        return ok(await auth.beginMfaSetup(staffIdOf(request), contextOf(request)));
      });

      // The first correct code turns it on and returns the recovery codes. They are never shown again.
      app.post('/auth/mfa/setup/confirm', signedIn(authenticateMfaSetup), async (request) => {
        requireTrustedOrigin(request);
        const userId = staffIdOf(request);
        const body = parseInput(mfaCodeBody, request.body);
        return ok(await auth.confirmMfaSetup(userId, body.code, contextOf(request)));
      });

      app.post('/auth/mfa/recovery-codes', signedIn(authenticate), async (request) => {
        requireTrustedOrigin(request);
        const userId = staffIdOf(request);
        const body = parseInput(mfaCodeBody, request.body);
        return ok(await auth.regenerateMfaRecoveryCodes(userId, body.code, contextOf(request)));
      });
    }

    app.post('/auth/refresh', async (request, reply) => {
      requireTrustedOrigin(request);
      const token = request.cookies[cookieName];
      if (token === undefined || token === '') throw unauthorized('Invalid or expired session');
      try {
        // A cookie that is not shaped like one of our tokens is a dead session: no hash, no lookup.
        if (!isWellFormedRefreshToken(token)) throw unauthorized('Invalid or expired session');
        return sendSession(reply, await auth.refresh(token, contextOf(request)));
      } catch (error) {
        // A dead session must not leave a stale cookie behind.
        void reply.clearCookie(cookieName, cookieOptions);
        throw error;
      }
    });

    app.post('/auth/logout', async (request, reply) => {
      requireTrustedOrigin(request);
      const token = request.cookies[cookieName];
      if (token !== undefined && isWellFormedRefreshToken(token)) await auth.logout(token, contextOf(request));
      void reply.clearCookie(cookieName, cookieOptions);
      return reply.code(204).send();
    });

    // Revokes every other session and returns a fresh one for this device (ADR-0004 §14).
    app.post('/auth/change-password', signedIn(authenticatePending), async (request, reply) => {
      requireTrustedOrigin(request);
      if (request.auth === undefined) throw unauthorized();
      const body = parseInput(changePasswordBody, request.body);
      const session = await auth.changePassword(
        request.auth.principal.userId,
        body,
        contextOf(request),
      );
      return sendSession(reply, session);
    });

    // The signed-in person's own live sessions, and "sign out my other devices". The refresh cookie
    // is sent here (same cookie path) and only tells which session is this device.
    app.get('/auth/sessions', signedIn(authenticate), async (request) => {
      if (request.auth === undefined) throw unauthorized();
      const token = request.cookies[cookieName];
      const current = token !== undefined && isWellFormedRefreshToken(token) ? token : null;
      const sessions = await auth.listSessions(request.auth.principal.userId, current);
      return ok(
        sessions.map((session) => ({
          id: session.id,
          createdAt: session.createdAt.toISOString(),
          lastUsedAt: session.lastUsedAt.toISOString(),
          userAgent: session.userAgent,
          current: session.current,
        })),
      );
    });

    app.post('/auth/sessions/revoke-others', signedIn(authenticate), async (request) => {
      requireTrustedOrigin(request);
      if (request.auth === undefined) throw unauthorized();
      const token = request.cookies[cookieName];
      if (token === undefined || !isWellFormedRefreshToken(token)) {
        // Without this device's own session there is nothing to keep: refuse instead of signing
        // everything out.
        throw new AppError(400, 'NO_CURRENT_SESSION', 'This device has no session to keep');
      }
      const revoked = await auth.revokeOtherSessions(
        request.auth.principal.userId,
        token,
        contextOf(request),
      );
      return ok({ revoked });
    });

    // Password reset and email verification (ADR-0033). The routes exist only when account email
    // is switched on; otherwise they answer 404 like any unknown path.
    if (env.AUTH_EMAIL_ENABLED) {
      // Always 202 with the same body: the answer never says whether the address has an account.
      app.post('/auth/password-reset/request', async (request, reply) => {
        requireTrustedOrigin(request);
        const body = parseInput(emailBody, request.body);
        await auth.requestPasswordReset(body.email, contextOf(request));
        void reply.code(202);
        return ok({ accepted: true });
      });

      // No session is opened: the person signs in with the new password.
      app.post('/auth/password-reset/confirm', async (request, reply) => {
        requireTrustedOrigin(request);
        const body = parseInput(resetConfirmBody, request.body);
        await auth.confirmPasswordReset(body, contextOf(request));
        return reply.code(204).send();
      });

      app.post('/auth/email-verification/request', signedIn(authenticate), async (request, reply) => {
        requireTrustedOrigin(request);
        if (request.auth === undefined) throw unauthorized();
        await auth.requestEmailVerification(request.auth.principal.userId, contextOf(request));
        return reply.code(204).send();
      });

      // POST only, so a mail scanner that opens the link cannot use it up.
      app.post('/auth/email-verification/confirm', async (request, reply) => {
        requireTrustedOrigin(request);
        const body = parseInput(tokenBody, request.body);
        await auth.confirmEmailVerification(body.token, contextOf(request));
        return reply.code(204).send();
      });
    }

    app.get('/auth/me', signedIn(authenticateWhoAmI), async (request) => {
      if (request.auth === undefined) throw unauthorized();
      return ok(publicUser(request.auth));
    });

    app.patch('/auth/me', signedIn(authenticate), async (request) => {
      requireTrustedOrigin(request);
      if (request.auth === undefined) throw unauthorized();
      const body = parseInput(updateProfileBody, request.body);
      // One meaning for "no name": null. An empty name, or one made only of spaces and invisible
      // characters (zero-width space, direction marks), is stored as null, never as text.
      const fullName = nullIfBlank(body.fullName);
      const user = await auth.updateProfile(request.auth.principal.userId, { fullName }, contextOf(request));
      return ok(publicUser(user));
    });
  };
}
