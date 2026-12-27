import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { decodeTimeCursor, encodeTimeCursor } from '../../common/cursor.js';
import { tooManyRequests, unauthorized } from '../../common/errors.js';
import { perInstance } from '../../common/rate-share.js';
import { ok } from '../../common/response.js';
import { intParam, parseInput, requiredText } from '../../common/validation.js';
import type { SupportRepository } from '../../database/repositories/support.repository.js';
import { ticketKinds, ticketStatuses } from '../../database/schema/index.js';
import { MAX_MESSAGE_LENGTH } from '../../domain/ticket-policy.js';
import { createAuthenticate, rateKeyOf } from '../auth/authenticate.js';
import type { AuthService } from '../auth/auth.service.js';
import { authorize, type Permission } from '../authz/permissions.js';
import { requireTenantScope } from '../authz/tenant-scope.js';
import { withIdempotency, type Idempotency } from '../idempotency/idempotency.js';
import { searchText, sent } from '../list-filters.js';

const uuid = z.string().toLowerCase().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'Invalid id');
const idParams = z.strictObject({ id: uuid });
const noInput = z.strictObject({});
/** The `at` of the newest notification on the screen. */
const seenBody = z.strictObject({ until: z.iso.datetime() });
/** The place in the list where the next page starts: opaque to the client (ADR-0042). */
const cursor = z.string().min(1).max(200).optional();
const ticketsCursorQuery = z.strictObject({
  status: z.enum(ticketStatuses).optional(),
  kind: z.enum(ticketKinds).optional(),
  q: searchText,
  limit: intParam({ min: 1, max: 100, default: 20 }),
  cursor,
});
const messageText = requiredText({ min: 1, max: MAX_MESSAGE_LENGTH, multiline: true });
const openBody = z.strictObject({
  kind: z.enum(ticketKinds),
  subject: requiredText({ min: 3, max: 150 }),
  message: messageText,
});
const replyBody = z.strictObject({ message: messageText });

/**
 * /company/tickets and /company/notifications (ADR-0066): the signed-in user's own company.
 * Reading needs `support:read` (every company role); writing needs `support:write` (all but
 * read-only). There is no company id anywhere in a request: it comes from the session.
 */
export function supportRoutes(auth: AuthService, support: SupportRepository, idempotency?: Idempotency) {
  const authenticate = createAuthenticate(auth);

  function scopeOf(request: FastifyRequest, permission: Permission) {
    const principal = request.auth?.principal;
    if (principal === undefined) throw unauthorized();
    const scope = requireTenantScope(principal);
    authorize(principal, permission);
    return scope;
  }

  return async function registerSupportRoutes(app: FastifyInstance): Promise<void> {
    // Per signed-in user, plus one per-address ceiling for all signed-in groups (ADR-0062).
    app.addHook('onRequest', app.officeCeiling);
    await app.register(rateLimit, {
      max: () => perInstance(60),
      keyGenerator: rateKeyOf(auth),
      timeWindow: '1 minute',
      errorResponseBuilder: (_request, context) => tooManyRequests(Math.ceil(context.ttl / 1000)),
    });
    app.addHook('preHandler', authenticate);
    app.addHook('onSend', async (_request, reply, payload) => {
      void reply.header('cache-control', 'no-store');
      return payload;
    });

    app.get('/company/tickets', async (request) => {
      const scope = scopeOf(request, 'support:read');
      const query = parseInput(ticketsCursorQuery, request.query);
      const items = await support.list(scope, {
        limit: query.limit,
        ...sent({ status: query.status, kind: query.kind, search: query.q }),
        ...(query.cursor !== undefined && { after: decodeTimeCursor(query.cursor) }),
      });
      const last = items.length === query.limit ? items.at(-1) : undefined;
      return ok(items, {
        limit: query.limit,
        nextCursor: last === undefined ? null : encodeTimeCursor({ at: last.lastMessageAt, id: last.id }),
      });
    });

    app.post('/company/tickets', async (request, reply) => {
      const scope = scopeOf(request, 'support:write');
      const body = parseInput(openBody, request.body);
      return withIdempotency(idempotency, request, reply, scope.actorUserId, async () => ({
        status: 201,
        body: ok(await support.open(scope, { kind: body.kind, subject: body.subject, body: body.message }, request.id)),
      }));
    });

    app.get('/company/tickets/:id', async (request) => {
      const scope = scopeOf(request, 'support:read');
      const { id } = parseInput(idParams, request.params);
      return ok(await support.get(scope, id));
    });

    app.post('/company/tickets/:id/messages', async (request, reply) => {
      const scope = scopeOf(request, 'support:write');
      const { id } = parseInput(idParams, request.params);
      const body = parseInput(replyBody, request.body);
      return withIdempotency(idempotency, request, reply, scope.actorUserId, async () => ({
        status: 201,
        body: ok(await support.reply(scope, id, body.message, request.id)),
      }));
    });

    app.post('/company/tickets/:id/close', async (request) => {
      const scope = scopeOf(request, 'support:write');
      const { id } = parseInput(idParams, request.params);
      return ok(await support.close(scope, id, request.id));
    });

    app.get('/company/notifications', async (request) => {
      const scope = scopeOf(request, 'support:read');
      parseInput(noInput, request.query);
      const { items, unread } = await support.notifications(scope);
      return ok(items, { unread });
    });

    // Changes only the caller's own account row, so reading is enough (a read-only member too).
    app.post('/company/notifications/seen', async (request, reply) => {
      const scope = scopeOf(request, 'support:read');
      const { until } = parseInput(seenBody, request.body);
      await support.markNotificationsSeen(scope, new Date(until));
      return reply.code(204).send();
    });
  };
}
