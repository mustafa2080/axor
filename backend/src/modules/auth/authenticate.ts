import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppError, unauthorized } from '../../common/errors.js';
import { addressKey } from '../../common/rate-share.js';
import type { AuthService, AuthenticatedUser } from './auth.service.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Set by the `authenticate` hook. Built from the database, never from the request body. */
    auth?: AuthenticatedUser;
  }
  interface FastifyInstance {
    /**
     * The office ceiling (ADR-0062): one per-address counter for signed-in requests across every
     * signed-in route group. Added by `buildApp`; each signed-in group adds it as an onRequest hook.
     */
    officeCeiling: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

export interface AuthenticateOptions {
  /**
   * Only for the endpoints a person needs in order to replace a password somebody else chose for
   * them (ADR-0048): reading who they are, and changing the password. Everything else refuses such
   * a session, so leaving this out is the safe default for every new route.
   */
  allowPendingPasswordChange?: boolean;
  /**
   * Only for the endpoints a platform account needs in order to set up its authenticator app
   * (ADR-0064), and for reading who it is. While the second factor is on, such an account is
   * refused everywhere else until the app is confirmed. The safe default again is to leave it out.
   */
  allowPendingMfaSetup?: boolean;
}

/** One fixed answer, so the web app can route to the two-step verification set-up screen. */
export const mfaSetupRequired = () =>
  new AppError(403, 'MFA_SETUP_REQUIRED', 'Set up two-step verification before continuing');

/** One fixed answer, so the web app can route to the change-password screen. */
export const passwordChangeRequired = () =>
  new AppError(403, 'PASSWORD_CHANGE_REQUIRED', 'Change your password before continuing');

/**
 * preHandler for protected endpoints: `{ preHandler: authenticate }`.
 * Reads `Authorization: Bearer <access token>` and loads the current user from the database.
 * An account that still has to change its password is refused here, in the one place every
 * protected route goes through, unless the route opted in.
 */
export function createAuthenticate(auth: AuthService, options: AuthenticateOptions = {}) {
  const allowPending = options.allowPendingPasswordChange === true;
  const allowMfaPending = options.allowPendingMfaSetup === true;
  return async function authenticate(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
    const token = bearerToken(request);
    if (token === undefined) throw unauthorized();
    const user = await auth.authenticate(token);
    if (user.mustChangePassword && !allowPending) throw passwordChangeRequired();
    if (user.mfaSetupRequired === true && !allowMfaPending) throw mfaSetupRequired();
    request.auth = user;
  };
}

/** The token of a well-formed `Authorization: Bearer <token>` header, or undefined. */
export function bearerToken(request: FastifyRequest): string | undefined {
  const header = request.headers.authorization;
  const match = typeof header === 'string' ? /^Bearer ([\w.~-]{1,2048})$/.exec(header) : null;
  return match?.[1];
}

// One answer per request, shared by the office ceiling and the group limit: the token is verified once.
const rateKeys = new WeakMap<FastifyRequest, Promise<string>>();

/**
 * Rate-limit key for a signed-in route (ADR-0062): `user:<id>` when the bearer token is genuine and
 * unexpired, otherwise the client address. Only the token check, no database, so a refused request
 * costs no query; `authenticate` still decides access.
 */
export function rateKeyOf(auth: Pick<AuthService, 'verifiedUserId'>) {
  return (request: FastifyRequest): Promise<string> => {
    let key = rateKeys.get(request);
    if (key === undefined) {
      const token = bearerToken(request);
      key = (token === undefined ? Promise.resolve(null) : auth.verifiedUserId(token)).then((userId) =>
        userId === null ? addressKey(request.ip) : `user:${userId}`,
      );
      rateKeys.set(request, key);
    }
    return key;
  };
}
