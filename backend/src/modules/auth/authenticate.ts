import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppError, unauthorized } from '../../common/errors.js';
import type { AuthService, AuthenticatedUser } from './auth.service.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Set by the `authenticate` hook. Built from the database, never from the request body. */
    auth?: AuthenticatedUser;
  }
}

export interface AuthenticateOptions {
  /**
   * Only for the endpoints a person needs in order to replace a password somebody else chose for
   * them (ADR-0048): reading who they are, and changing the password. Everything else refuses such
   * a session, so leaving this out is the safe default for every new route.
   */
  allowPendingPasswordChange?: boolean;
}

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
  return async function authenticate(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
    const header = request.headers.authorization;
    const match = typeof header === 'string' ? /^Bearer ([\w.~-]{1,2048})$/.exec(header) : null;
    const token = match?.[1];
    if (token === undefined) throw unauthorized();
    const user = await auth.authenticate(token);
    if (user.mustChangePassword && !allowPending) throw passwordChangeRequired();
    request.auth = user;
  };
}
