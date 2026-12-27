import { perInstance } from '../../common/rate-share.js';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { decodeTimeCursor, encodeTimeCursor } from '../../common/cursor.js';
import { badRequest, tooManyRequests } from '../../common/errors.js';
import { ok } from '../../common/response.js';
import { intParam, parseInput } from '../../common/validation.js';
import type { AdminContext } from '../../database/repositories/catalog-admin.repository.js';
import type { AdminSubscriptionsPort } from '../../database/repositories/subscriptions.repository.js';
import { subscriptionStatuses } from '../../database/schema/index.js';
import { createAuthenticate, rateKeyOf } from '../auth/authenticate.js';
import type { AuthService } from '../auth/auth.service.js';
import type { PlatformPermission } from '../authz/permissions.js';
import { requirePlatformScope } from '../../domain/platform-scope.js';
import { type Idempotency, withIdempotency } from '../idempotency/idempotency.js';
import { searchText, sent } from '../list-filters.js';

const uuid = z.string().toLowerCase().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'Invalid id');
const idParams = z.strictObject({ id: uuid });
const code = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,49}$/i, 'Invalid code');
const listQuery = z.strictObject({
  status: z.enum(subscriptionStatuses).optional(),
  productCode: code.optional(),
  /** Company name, by word. */
  q: searchText,
  limit: intParam({ min: 1, max: 100, default: 50 }),
  // Paging by number, kept for callers that have not moved to the cursor.
  offset: intParam({ min: 0, max: 100_000, default: 0 }),
  /** Keyset paging (ADR-0042): the `meta.nextCursor` of the previous page; `offset` stays 0. */
  cursor: z.string().min(1).max(240).optional(),
});
/** A trial or a paid period of `days` from now, on one plan of one system. */
const createBody = z.strictObject({
  productCode: code,
  planCode: code,
  kind: z.enum(['trial', 'paid']),
  days: z.number().int().min(1).max(1830),
});
const activateBody = z.strictObject({ currentPeriodEnd: z.iso.datetime() });
const extendBody = z.strictObject({ days: z.number().int().min(1).max(90) });
// Manual renewal (ADR-0052): exactly one of `days` (added to the current end, or counted from now
// when the subscription has already ended) or `until` (an exact end). `expectedPeriodEnd` is the
// end date the staff member was looking at: when it no longer matches, nothing is changed (409).
const renewBody = z
  .strictObject({
    days: z.number().int().min(1).max(1830).optional(),
    until: z.iso.datetime().optional(),
    expectedPeriodEnd: z.union([z.null(), z.iso.datetime()]).optional(),
  })
  .refine((body) => (body.days === undefined) !== (body.until === undefined), {
    message: 'Send exactly one of days or until',
    path: ['days'],
  });
const changePlanBody = z.strictObject({
  planCode: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,49}$/i, 'Invalid plan code'),
});

/**
 * /admin/subscriptions: subscription management for platform staff (ADR-0007).
 * Reading needs `platform:subscriptions:read` (owner, admin, support); changing anything needs
 * `platform:subscriptions:manage` (owner, admin). Company users always get 403.
 */
export function subscriptionsAdminRoutes(
  auth: AuthService,
  subscriptions: AdminSubscriptionsPort,
  idempotency?: Idempotency,
) {
  const authenticate = createAuthenticate(auth);

  function contextOf(request: FastifyRequest, permission: PlatformPermission): AdminContext {
    return requirePlatformScope(request.auth?.principal, permission, request.id);
  }

  return async function registerSubscriptionsAdminRoutes(app: FastifyInstance): Promise<void> {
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

    app.get('/admin/subscriptions', async (request) => {
      contextOf(request, 'platform:subscriptions:read');
      const query = parseInput(listQuery, request.query);
      if (query.cursor !== undefined && query.offset > 0) {
        throw badRequest('Use either `cursor` or `offset`, not both');
      }
      const items = await subscriptions.adminList({
        limit: query.limit,
        offset: query.offset,
        ...sent({ status: query.status, productCode: query.productCode, search: query.q }),
        ...(query.cursor !== undefined && { before: decodeTimeCursor(query.cursor) }),
      });
      // A full page may have more after it: hand back where the next one starts. A short page is the end.
      const last = items.length === query.limit ? items.at(-1) : undefined;
      return ok(items, {
        limit: query.limit,
        offset: query.offset,
        nextCursor: last === undefined ? null : encodeTimeCursor({ at: last.createdAt, id: last.id }),
      });
    });

    // Staff give a company a system it does not have yet. One per company and system, so a repeated
    // request is a conflict and needs no Idempotency-Key.
    app.post('/admin/tenants/:id/subscriptions', async (request, reply) => {
      const ctx = contextOf(request, 'platform:subscriptions:manage');
      const { id } = parseInput(idParams, request.params);
      const body = parseInput(createBody, request.body);
      const created = await subscriptions.adminCreate(ctx, id, body);
      void reply.code(201);
      return ok(created);
    });

    app.post('/admin/subscriptions/:id/activate', async (request) => {
      const ctx = contextOf(request, 'platform:subscriptions:manage');
      const { id } = parseInput(idParams, request.params);
      const body = parseInput(activateBody, request.body);
      return ok(await subscriptions.adminActivate(ctx, id, new Date(body.currentPeriodEnd)));
    });

    app.post('/admin/subscriptions/:id/cancel', async (request) => {
      const ctx = contextOf(request, 'platform:subscriptions:manage');
      const { id } = parseInput(idParams, request.params);
      return ok(await subscriptions.adminCancel(ctx, id));
    });

    // Not repeatable by nature: every call adds `days` again. With an `Idempotency-Key` (ADR-0026)
    // a retry after a timeout gets the first answer instead of a second extension.
    app.post('/admin/subscriptions/:id/extend-trial', async (request, reply) => {
      const ctx = contextOf(request, 'platform:subscriptions:manage');
      const { id } = parseInput(idParams, request.params);
      const body = parseInput(extendBody, request.body);
      return withIdempotency(idempotency, request, reply, ctx.actorUserId, async () => ({
        status: 200,
        body: ok(await subscriptions.adminExtendTrial(ctx, id, body.days)),
      }));
    });

    // Adds time, so a retry must not add it twice: `Idempotency-Key` (ADR-0026) replays the first
    // answer, and `expectedPeriodEnd` refuses a second staff member working from a stale screen.
    app.post('/admin/subscriptions/:id/renew', async (request, reply) => {
      const ctx = contextOf(request, 'platform:subscriptions:manage');
      const { id } = parseInput(idParams, request.params);
      const body = parseInput(renewBody, request.body);
      return withIdempotency(idempotency, request, reply, ctx.actorUserId, async () => ({
        status: 200,
        body: ok(
          await subscriptions.adminRenew(ctx, id, {
            ...(body.days !== undefined && { days: body.days }),
            ...(body.until !== undefined && { until: new Date(body.until) }),
            ...(body.expectedPeriodEnd !== undefined && {
              expectedPeriodEnd: body.expectedPeriodEnd === null ? null : new Date(body.expectedPeriodEnd),
            }),
          }),
        ),
      }));
    });

    app.post('/admin/subscriptions/:id/change-plan', async (request) => {
      const ctx = contextOf(request, 'platform:subscriptions:manage');
      const { id } = parseInput(idParams, request.params);
      const body = parseInput(changePlanBody, request.body);
      return ok(await subscriptions.adminChangePlan(ctx, id, body.planCode));
    });
  };
}
