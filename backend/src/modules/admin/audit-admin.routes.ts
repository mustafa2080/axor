import { perInstance } from '../../common/rate-share.js';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { badRequest, tooManyRequests } from '../../common/errors.js';
import { ok } from '../../common/response.js';
import { intParam, parseInput } from '../../common/validation.js';
import type { AuditAdminRepository } from '../../database/repositories/audit-admin.repository.js';
import { createAuthenticate, rateKeyOf } from '../auth/authenticate.js';
import type { AuthService } from '../auth/auth.service.js';
import { requirePlatformScope } from '../../domain/platform-scope.js';
import { dayRange, instantsOf, sent } from '../list-filters.js';

const uuid = z.string().toLowerCase().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'Invalid id');
const listQuery = z.strictObject({
  action: z
    .string()
    .max(100)
    .regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/, 'Invalid action')
    .optional(),
  tenantId: uuid.optional(),
  actorUserId: uuid.optional(),
  ...dayRange,
  limit: intParam({ min: 1, max: 100, default: 50 }),
  offset: intParam({ min: 0, max: 100_000, default: 0 }),
  /**
   * Keyset paging: the `nextCursor` of the previous page. With it the page starts right after
   * that entry however deep it is; `offset` must then be left at 0.
   */
  before: z
    .string()
    .regex(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
      'Invalid cursor',
    )
    .optional(),
});

function parseCursor(cursor: string): { createdAt: Date; id: string } {
  const at = cursor.indexOf('_');
  const createdAt = new Date(cursor.slice(0, at));
  if (Number.isNaN(createdAt.getTime())) throw badRequest('Invalid cursor');
  return { createdAt, id: cursor.slice(at + 1) };
}

/**
 * GET /admin/audit-logs: the audit trail for platform staff (ADR-0010).
 * Needs `platform:audit:read` (platform owner and admin; support does not have it). Company users
 * always get 403. Read-only: there is no way to change or delete an entry through the API.
 */
export function auditAdminRoutes(auth: AuthService, audit: AuditAdminRepository, timeZone: string) {
  const authenticate = createAuthenticate(auth);

  function requireAuditReader(request: FastifyRequest): void {
    requirePlatformScope(request.auth?.principal, 'platform:audit:read', request.id);
  }

  return async function registerAuditAdminRoutes(app: FastifyInstance): Promise<void> {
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

    app.get('/admin/audit-logs', async (request) => {
      requireAuditReader(request);
      const query = parseInput(listQuery, request.query);
      if (query.before !== undefined && query.offset > 0) {
        throw badRequest('Use either `before` or `offset`, not both');
      }
      const items = await audit.list({
        limit: query.limit,
        offset: query.offset,
        ...sent({ action: query.action, tenantId: query.tenantId, actorUserId: query.actorUserId }),
        ...instantsOf(query, timeZone),
        ...(query.before !== undefined && { before: parseCursor(query.before) }),
      });
      // A full page may have more after it: hand back where the next one starts. A short page is the end.
      const last = items.length === query.limit ? items.at(-1) : undefined;
      return ok(items, {
        limit: query.limit,
        offset: query.offset,
        nextCursor: last === undefined ? null : `${last.createdAt}_${last.id}`,
      });
    });
  };
}
