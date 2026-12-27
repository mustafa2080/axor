import type { TicketSide, TicketStatus } from '../database/schema/index.js';

// The life of a company's request (ADR-0066), as pure rules. open = waiting for staff,
// answered = waiting for the company, closed = done.

/** A request keeps at most this many messages, so reading one is always a bounded read. */
export const MAX_TICKET_MESSAGES = 200;
/** Longest single message, in characters. */
export const MAX_MESSAGE_LENGTH = 4000;
/** Requests one company may have waiting at once. */
export const MAX_OPEN_TICKETS = 20;

/**
 * The status after a message, or null when that side may not write to it. A company's message
 * (re)opens the request, also a closed one; staff do not write to a request that is closed.
 */
export function statusAfterMessage(current: TicketStatus, side: TicketSide): TicketStatus | null {
  if (side === 'company') return 'open';
  return current === 'closed' ? null : 'answered';
}
