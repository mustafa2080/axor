import { perInstance } from '../../common/rate-share.js';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { decodeSortCursor, encodeSortCursor } from '../../common/cursor.js';
import { badRequest, tooManyRequests } from '../../common/errors.js';
import { userAgentOf } from '../../common/request.js';
import { ok } from '../../common/response.js';
import type { ShortCache } from '../../common/short-cache.js';
import { intParam, isBlank, parseInput, requiredText } from '../../common/validation.js';
import type { TenantsAdminRepository } from '../../database/repositories/tenants-admin.repository.js';
import { tenantStatuses } from '../../database/schema/index.js';
import { createAuthenticate, rateKeyOf } from '../auth/authenticate.js';
import type { AuthService } from '../auth/auth.service.js';
import { createInvitationLink } from '../auth/invitation-link.js';
import type { PlatformPermission } from '../authz/permissions.js';
import { requirePlatformScope, type PlatformScope } from '../../domain/platform-scope.js';
import { searchText } from '../list-filters.js';

const uuid = z.string().toLowerCase().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'Invalid id');
const idParams = z.strictObject({ id: uuid });
const listQuery = z.strictObject({
  status: z.enum(tenantStatuses).optional(),
  // Words of a company name: each must start a word of the name (ADR-0035).
  q: searchText,
  // `created`: newest company first. `renewal`: nearest renewal first, companies without one last.
  sort: z.enum(['created', 'renewal']).default('created'),
  limit: intParam({ min: 1, max: 100, default: 20 }),
  // Paging by number, kept for older callers. New callers pass `cursor` and leave this at 0.
  offset: intParam({ min: 0, max: 100_000, default: 0 }),
  cursor: z.string().min(1).max(240).optional(),
});
const reason = z
  .string()
  .trim()
  .min(3)
  .max(500)
  // Three invisible characters are not a reason: the audit trail would keep a blank one.
  .refine((value) => !isBlank(value), 'A reason is required');
// Suspending needs a written reason (it goes into the audit trail); reactivating may carry one.
// It also needs the staff member's own password again (step-up, ADR-0034): suspending locks a whole
// company out, so a borrowed session or a stolen access token must not be enough.
const suspendBody = z.strictObject({ reason, currentPassword: z.string().min(1).max(256) });
const createBody = z.strictObject({
  companyName: requiredText({ min: 2, max: 200 }),
  ownerEmail: z.string().trim().toLowerCase().max(320).pipe(z.email()),
});
const reactivateBody = z.strictObject({ reason: reason.optional() });

/**
 * /admin/tenants: companies for platform staff (ADR-0011).
 * Reading needs `platform:tenants:read` (owner, admin, support); suspending and reactivating need
 * `platform:tenants:manage` (owner, admin), and so does setting up a company for a customer
 * (ADR-0066). Company users always get 403.
 */
export function tenantsAdminRoutes(auth: AuthService, tenants: TenantsAdminRepository, webOrigin: string, cache?: ShortCache) {
  const authenticate = createAuthenticate(auth);

  function contextOf(request: FastifyRequest, permission: PlatformPermission): PlatformScope {
    return requirePlatformScope(request.auth?.principal, permission, request.id);
  }

  return async function registerTenantsAdminRoutes(app: FastifyInstance): Promise<void> {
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

    app.get('/admin/tenants', async (request) => {
      // Each row carries the company's plans and nearest renewal, so the list needs the right to
      // read subscriptions too (owner, admin and support hold both).
      contextOf(request, 'platform:tenants:read');
      const ctx = contextOf(request, 'platform:subscriptions:read');
      const query = parseInput(listQuery, request.query);
      if (query.cursor !== undefined && query.offset > 0) {
        throw badRequest('Use either `cursor` or `offset`, not both');
      }
      if (query.sort === 'renewal' && query.offset > 0) {
        throw badRequest('The list by nearest renewal is paged by `cursor` only');
      }
      const page = await tenants.list(ctx, {
        sort: query.sort,
        limit: query.limit,
        ...(query.sort === 'created' && { offset: query.offset }),
        ...(query.status !== undefined && { status: query.status }),
        ...(query.q !== undefined && { search: query.q }),
        ...(query.cursor !== undefined && { after: decodeSortCursor(query.cursor, query.sort) }),
      }, cache);
      return ok(page.items, {
        limit: query.limit,
        offset: query.offset,
        sort: query.sort,
        total: page.total,
        nextCursor: page.next === null ? null : encodeSortCursor(query.sort, page.next),
      });
    });

    // The owner's link is in this answer and nowhere else: only its digest is stored.
    app.post('/admin/tenants', async (request, reply) => {
      const ctx = contextOf(request, 'platform:tenants:manage');
      const body = parseInput(createBody, request.body);
      const { stored, link } = createInvitationLink(webOrigin);
      const { tenant } = await tenants.create(ctx, { name: body.companyName, ownerEmail: body.ownerEmail }, stored);
      void reply.code(201);
      return ok({ tenant, link, expiresAt: stored.expiresAt.toISOString() });
    });

    app.post('/admin/tenants/:id/owner-invitation', async (request) => {
      const ctx = contextOf(request, 'platform:tenants:manage');
      const { id } = parseInput(idParams, request.params);
      const { stored, link } = createInvitationLink(webOrigin);
      await tenants.renewOwnerInvitation(ctx, id, stored);
      return ok({ link, expiresAt: stored.expiresAt.toISOString() });
    });

    app.post('/admin/tenants/:id/suspend', async (request) => {
      const ctx = contextOf(request, 'platform:tenants:manage');
      const { id } = parseInput(idParams, request.params);
      const body = parseInput(suspendBody, request.body);
      await auth.confirmPassword(ctx.actorUserId, body.currentPassword, 'tenant.suspend', {
        ip: request.ip,
        requestId: request.id,
        userAgent: userAgentOf(request.headers),
        log: request.log,
      });
      return ok(await tenants.suspend(ctx, id, body.reason));
    });

    app.post('/admin/tenants/:id/reactivate', async (request) => {
      const ctx = contextOf(request, 'platform:tenants:manage');
      const { id } = parseInput(idParams, request.params);
      const body = parseInput(reactivateBody, request.body ?? {});
      return ok(await tenants.reactivate(ctx, id, body.reason));
    });
  };
}
