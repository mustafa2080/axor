import { generateRefreshToken } from './refresh-token.js';

/** Long enough for someone on leave, short enough that a forgotten link dies. */
export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * A new invitation link (ADR-0066). Only the digest goes to the database; the link is returned once,
 * to the person who invited, because no mail provider is configured. The secret rides after the `#`,
 * so no server on the way ever sees it in a URL.
 */
export function createInvitationLink(webOrigin: string, now: Date = new Date()) {
  const { token, tokenHash } = generateRefreshToken();
  return {
    stored: { tokenHash, expiresAt: new Date(now.getTime() + INVITATION_TTL_MS) },
    link: `${webOrigin}/app#/invitation?token=${token}`,
  };
}
