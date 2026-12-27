import { perInstance } from '../../common/rate-share.js';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { decodeTimeCursor, encodeTimeCursor } from '../../common/cursor.js';
import { badRequest, forbidden, tooManyRequests, unauthorized } from '../../common/errors.js';
import { ok } from '../../common/response.js';
import { intParam, parseInput } from '../../common/validation.js';
import type { CompanyProfileRepository } from '../../database/repositories/company-profile.repository.js';
import { createAuthenticate, rateKeyOf } from '../auth/authenticate.js';
import type { AuthService } from '../auth/auth.service.js';
import type { Permission } from '../authz/permissions.js';
import { authorize } from '../authz/permissions.js';
import { requireTenantScope } from '../authz/tenant-scope.js';
import { dayRange, instantsOf, sent } from '../list-filters.js';
import { contactFields, sentFields } from './contact-schema.js';

// The route takes no input: an unknown query parameter is a 400, like everywhere else.
const noQuery = z.strictObject({});
// Only contact details. Strict: name, status, staffNote... are rejected, not ignored.
const contactBody = z.strictObject(contactFields);
const cursor = z.string().min(1).max(200).optional();
const auditCursorQuery = z.strictObject({
  action: z
    .string()
    .max(100)
    .regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/, 'Invalid action')
    .optional(),
  ...dayRange,
  limit: intParam({ min: 1, max: 100, default: 50 }),
  cursor,
});

/**
 * /company/profile: the signed-in user's own company (ADR-0049).
 * Reading needs `tenant:read` (every company role); changing the contact details needs
 * `tenant:update` (owner, admin). There is no company id anywhere in the request: the company is
 * the one in the session, so another company's profile cannot even be asked for. The staff note
 * is not part of the answer.
 */
export function companyRoutes(auth: AuthService, company: CompanyProfileRepository, timeZone: string) {
  const authenticate = createAuthenticate(auth);

  function actorOf(request: FastifyRequest, permission: Permission) {
    const principal = request.auth?.principal;
    if (principal === undefined) throw unauthorized();
    const scope = requireTenantScope(principal);
    authorize(principal, permission);
    if (principal.kind !== 'tenant') throw forbidden();
    return { scope, role: principal.role };
  }

  return async function registerCompanyRoutes(app: FastifyInstance): Promise<void> {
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

    app.get('/company/profile', async (request) => {
      const { scope } = actorOf(request, 'tenant:read');
      parseInput(noQuery, request.query);
      return ok(await company.getOwn(scope));
    });

    app.patch('/company/profile', async (request) => {
      const { scope, role } = actorOf(request, 'tenant:update');
      const patch = sentFields(parseInput(contactBody, request.body));
      if (Object.keys(patch).length === 0) throw badRequest('Nothing to change');
      return ok(await company.updateOwnContact(scope, role, patch, request.id));
    });

    // The company's own audit trail (`audit:read`: owner and admin). Newest first, keyset paged.
    app.get('/company/audit-logs', async (request) => {
      const { scope } = actorOf(request, 'audit:read');
      const query = parseInput(auditCursorQuery, request.query);
      const before = query.cursor === undefined ? undefined : decodeTimeCursor(query.cursor);
      const items = await company.listOwnAudit(scope, {
        limit: query.limit,
        ...sent({ action: query.action }),
        ...instantsOf(query, timeZone),
        ...(before !== undefined && { before: { createdAt: before.at, id: before.id } }),
      });
      // A full page may have more after it; a short page is the end.
      const last = items.length === query.limit ? items.at(-1) : undefined;
      return ok(items, {
        limit: query.limit,
        nextCursor: last === undefined ? null : encodeTimeCursor({ at: new Date(last.createdAt), id: last.id }),
      });
    });
  };
}
