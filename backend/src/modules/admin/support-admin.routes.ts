import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { decodeTimeCursor, encodeTimeCursor } from '../../common/cursor.js';
import { badRequest, tooManyRequests } from '../../common/errors.js';
import { perInstance } from '../../common/rate-share.js';
import { ok } from '../../common/response.js';
import type { ShortCache } from '../../common/short-cache.js';
import { intParam, parseInput, requiredText } from '../../common/validation.js';
import type { SupportAdminRepository } from '../../database/repositories/support-admin.repository.js';
import { announcementLevels, ticketKinds, ticketStatuses } from '../../database/schema/index.js';
import { requirePlatformScope, type PlatformScope } from '../../domain/platform-scope.js';
import { MAX_MESSAGE_LENGTH } from '../../domain/ticket-policy.js';
import { createAuthenticate, rateKeyOf } from '../auth/authenticate.js';
import type { AuthService } from '../auth/auth.service.js';
import type { PlatformPermission } from '../authz/permissions.js';
import { withIdempotency, type Idempotency } from '../idempotency/idempotency.js';
import { searchText, sent } from '../list-filters.js';

const uuid = z.string().toLowerCase().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'Invalid id');
const idParams = z.strictObject({ id: uuid });
const noInput = z.strictObject({});
/** The `at` of the newest notification on the screen. */
const seenBody = z.strictObject({ until: z.iso.datetime() });
/** The place in the list where the next page starts: opaque to the client (ADR-0042). */
const cursor = z.string().min(1).max(200).optional();
const page = { limit: intParam({ min: 1, max: 100, default: 20 }), cursor };
const ticketsCursorQuery = z.strictObject({
  status: z.enum(ticketStatuses).optional(),
  kind: z.enum(ticketKinds).optional(),
  /** Words of the subject or of the company name. */
  q: searchText,
  ...page,
});
const announcementsCursorQuery = z.strictObject({ state: z.enum(['live', 'ended']).optional(), ...page });
const replyBody = z.strictObject({ message: requiredText({ min: 1, max: MAX_MESSAGE_LENGTH, multiline: true }) });
const DAY_MS = 24 * 60 * 60 * 1000;
const announcementText = {
  level: z.enum(announcementLevels),
  title: requiredText({ min: 3, max: 120 }),
  body: requiredText({ min: 3, max: 1000, multiline: true }),
};
/** How long it stays up, from now; null = until staff end it. */
const showFor = z.number().int().min(1).max(365).nullable();
const announcementBody = z.strictObject({
  /** The one company it is for; absent or null = every company. */
  tenantId: uuid.nullable().default(null),
  ...announcementText,
  days: showFor.default(null),
});
// Who it is for cannot change: a notice moved to another company would be a different notice.
const announcementPatch = z.strictObject({ ...announcementText, days: showFor }).partial();
const endOf = (days: number | null): Date | null => (days === null ? null : new Date(Date.now() + days * DAY_MS));

/**
 * /admin/tickets, /admin/notifications and /admin/announcements (ADR-0066). Answering companies needs
 * `platform:support:manage` (owner, admin, support); notices need `platform:announcements:manage`
 * (owner, admin), because one reaches every company at once.
 */
export function supportAdminRoutes(auth: AuthService, support: SupportAdminRepository, idempotency?: Idempotency, cache?: ShortCache) {
  const authenticate = createAuthenticate(auth);
  const contextOf = (request: FastifyRequest, permission: PlatformPermission): PlatformScope =>
    requirePlatformScope(request.auth?.principal, permission, request.id);

  return async function registerSupportAdminRoutes(app: FastifyInstance): Promise<void> {
    // Per signed-in user, plus one per-address ceiling for all signed-in groups (ADR-0062).
    app.addHook('onRequest', app.officeCeiling);
    await app.register(rateLimit, {
      max: () => perInstance(120),
      keyGenerator: rateKeyOf(auth),
      timeWindow: '1 minute',
      errorResponseBuilder: (_request, context) => tooManyRequests(Math.ceil(context.ttl / 1000)),
    });
    app.addHook('preHandler', authenticate);
    app.addHook('onSend', async (_request, reply, payload) => {
      void reply.header('cache-control', 'no-store');
      return payload;
    });

    app.get('/admin/tickets', async (request) => {
      const ctx = contextOf(request, 'platform:support:manage');
      const query = parseInput(ticketsCursorQuery, request.query);
      const items = await support.listTickets(ctx, {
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

    // One number for the menu badge, so opening any screen does not read a page of requests.
    app.get('/admin/tickets/waiting', async (request) => {
      const ctx = contextOf(request, 'platform:support:manage');
      parseInput(noInput, request.query);
      // Every open staff screen asks for this number. A staff answer forgets it at once; a new request
      // from a company shows when the few seconds of the cache are over.
      const waiting = () => support.countWaiting(ctx);
      return ok({ waiting: await (cache === undefined ? waiting() : cache.get('tickets-waiting', waiting)) });
    });

    // The bell names requests and subscriptions, so it asks for the right to read both.
    const bellContext = (request: FastifyRequest): PlatformScope => {
      contextOf(request, 'platform:subscriptions:read');
      return contextOf(request, 'platform:support:manage');
    };

    app.get('/admin/notifications', async (request) => {
      const ctx = bellContext(request);
      parseInput(noInput, request.query);
      const feed = () => support.notifications(ctx);
      const [items, seenAt] = await Promise.all([
        cache === undefined ? feed() : cache.get('staff-notifications', feed),
        support.notificationsSeenAt(ctx),
      ]);
      const rows = items.map((item) => ({ ...item, unread: item.at > seenAt }));
      return ok(rows, { unread: rows.filter((item) => item.unread).length });
    });

    // Changes only the caller's own account row.
    app.post('/admin/notifications/seen', async (request, reply) => {
      const ctx = bellContext(request);
      const { until } = parseInput(seenBody, request.body);
      await support.markNotificationsSeen(ctx, new Date(until));
      return reply.code(204).send();
    });

    app.get('/admin/tickets/:id', async (request) => {
      const ctx = contextOf(request, 'platform:support:manage');
      const { id } = parseInput(idParams, request.params);
      return ok(await support.getTicket(ctx, id));
    });

    app.post('/admin/tickets/:id/messages', async (request, reply) => {
      const ctx = contextOf(request, 'platform:support:manage');
      const { id } = parseInput(idParams, request.params);
      const body = parseInput(replyBody, request.body);
      return withIdempotency(idempotency, request, reply, ctx.actorUserId, async () => ({
        status: 201,
        body: ok(await support.replyToTicket(ctx, id, body.message)),
      }));
    });

    app.post('/admin/tickets/:id/close', async (request) => {
      const ctx = contextOf(request, 'platform:support:manage');
      const { id } = parseInput(idParams, request.params);
      return ok(await support.closeTicket(ctx, id));
    });

    app.get('/admin/announcements', async (request) => {
      const ctx = contextOf(request, 'platform:announcements:manage');
      const query = parseInput(announcementsCursorQuery, request.query);
      const items = await support.listAnnouncements(ctx, {
        limit: query.limit,
        ...sent({ state: query.state }),
        ...(query.cursor !== undefined && { after: decodeTimeCursor(query.cursor) }),
      });
      const last = items.length === query.limit ? items.at(-1) : undefined;
      return ok(items, {
        limit: query.limit,
        nextCursor: last === undefined ? null : encodeTimeCursor({ at: last.createdAt, id: last.id }),
      });
    });

    app.post('/admin/announcements', async (request, reply) => {
      const ctx = contextOf(request, 'platform:announcements:manage');
      const body = parseInput(announcementBody, request.body);
      return withIdempotency(idempotency, request, reply, ctx.actorUserId, async () => ({
        status: 201,
        body: ok(
          await support.publishAnnouncement(ctx, {
            tenantId: body.tenantId,
            level: body.level,
            title: body.title,
            body: body.body,
            endsAt: endOf(body.days),
          }),
        ),
      }));
    });

    app.patch('/admin/announcements/:id', async (request) => {
      const ctx = contextOf(request, 'platform:announcements:manage');
      const { id } = parseInput(idParams, request.params);
      const { days, ...text } = parseInput(announcementPatch, request.body);
      const patch = { ...sent(text), ...(days !== undefined && { endsAt: endOf(days) }) };
      if (Object.keys(patch).length === 0) throw badRequest('Nothing to change');
      return ok(await support.editAnnouncement(ctx, id, patch));
    });

    app.delete('/admin/announcements/:id', async (request, reply) => {
      const ctx = contextOf(request, 'platform:announcements:manage');
      const { id } = parseInput(idParams, request.params);
      await support.deleteAnnouncement(ctx, id);
      return reply.code(204).send();
    });

    app.post('/admin/announcements/:id/end', async (request) => {
      const ctx = contextOf(request, 'platform:announcements:manage');
      const { id } = parseInput(idParams, request.params);
      return ok(await support.endAnnouncement(ctx, id));
    });
  };
}
