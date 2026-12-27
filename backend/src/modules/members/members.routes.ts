import { perInstance } from '../../common/rate-share.js';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { decodeTimeCursor, encodeTimeCursor } from '../../common/cursor.js';
import { badRequest, forbidden, tooManyRequests, unauthorized } from '../../common/errors.js';
import { ok } from '../../common/response.js';
import { intParam, parseInput } from '../../common/validation.js';
import type { MembersRepository } from '../../database/repositories/members.repository.js';
import { tenantRoles, userStatuses } from '../../database/schema/index.js';
import { createAuthenticate, rateKeyOf } from '../auth/authenticate.js';
import { createInvitationLink } from '../auth/invitation-link.js';
import type { AuthService } from '../auth/auth.service.js';
import type { Permission } from '../authz/permissions.js';
import { authorize } from '../authz/permissions.js';
import { requireTenantScope } from '../authz/tenant-scope.js';
import { searchText, sent } from '../list-filters.js';

const uuid = z.string().toLowerCase().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'Invalid id');
const idParams = z.strictObject({ id: uuid });
const listQuery = z.strictObject({
  limit: intParam({ min: 1, max: 100, default: 50 }),
  offset: intParam({ min: 0, max: 100_000, default: 0 }),
  /** Keyset paging (ADR-0042): the `meta.nextCursor` of the previous page; `offset` stays 0. */
  cursor: z.string().min(1).max(200).optional(),
  /** Part of a name or an email address. */
  q: searchText,
  role: z.enum(tenantRoles).optional(),
  status: z.enum(userStatuses).optional(),
});
// The company and the user's id come from the session and the URL; the body only ever names the role.
// A route that takes no input: an unknown query parameter is a 400, like everywhere else.
const noQuery = z.strictObject({});
const roleBody = z.strictObject({ role: z.enum(tenantRoles) });
const inviteBody = z.strictObject({
  email: z.string().trim().toLowerCase().max(320).pipe(z.email()),
  role: z.enum(tenantRoles),
});

/**
 * /members: the people of the signed-in user's own company (ADR-0011).
 * Reading needs `users:read` (owner, admin, member); changing a role needs `users:update` and
 * disabling or re-enabling needs `users:disable` (owner, admin); inviting needs `users:invite`
 * (owner, admin). Who may touch whom, and the "never leave a company without an owner" rule, are
 * enforced in the repository.
 */
export function membersRoutes(
  auth: AuthService,
  members: MembersRepository,
  webOrigin: string,
) {
  const authenticate = createAuthenticate(auth);

  function actorOf(request: FastifyRequest, permission: Permission) {
    const principal = request.auth?.principal;
    if (principal === undefined) throw unauthorized();
    const scope = requireTenantScope(principal);
    authorize(principal, permission);
    if (principal.kind !== 'tenant') throw forbidden();
    return { scope, role: principal.role };
  }

  return async function registerMembersRoutes(app: FastifyInstance): Promise<void> {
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

    app.get('/members', async (request) => {
      const { scope } = actorOf(request, 'users:read');
      const query = parseInput(listQuery, request.query);
      if (query.cursor !== undefined && query.offset > 0) throw badRequest('Use either `cursor` or `offset`, not both');
      const items = await members.list(scope, {
        limit: query.limit,
        offset: query.offset,
        ...sent({ search: query.q, role: query.role, status: query.status }),
        ...(query.cursor !== undefined && { after: decodeTimeCursor(query.cursor) }),
      });
      const last = items.length === query.limit ? items.at(-1) : undefined;
      return ok(items, {
        limit: query.limit,
        offset: query.offset,
        nextCursor: last === undefined ? null : encodeTimeCursor({ at: last.createdAt, id: last.id }),
      });
    });

    // Seats in use against the plan limit: one small object, for anyone who may see the members.
    app.get('/members/usage', async (request) => {
      const { scope } = actorOf(request, 'users:read');
      parseInput(noQuery, request.query);
      return ok({ seats: await members.seatUsage(scope) });
    });

    // The link is in this answer and nowhere else: only its digest is stored (ADR-0066). No
    // Idempotency-Key here: a stored answer would keep a working link in the database, and a repeat
    // is already harmless (the address is taken, and the link can be renewed).
    // A taken address answers 409, which tells the inviter that it has an account somewhere: few enough
    // tries in an hour that a list of addresses cannot be checked this way.
    const inviteLimit = { config: { rateLimit: { max: () => perInstance(30), timeWindow: '1 hour' } } };
    app.post('/members/invitations', inviteLimit, async (request, reply) => {
      const { scope, role } = actorOf(request, 'users:invite');
      const body = parseInput(inviteBody, request.body);
      const { stored, link } = createInvitationLink(webOrigin);
      const member = await members.invite(scope, role, body, stored, request.id);
      void reply.code(201);
      return ok({ member, link, expiresAt: stored.expiresAt.toISOString() });
    });

    app.post('/members/:id/invitation', async (request) => {
      const { scope, role } = actorOf(request, 'users:invite');
      const { id } = parseInput(idParams, request.params);
      const { stored, link } = createInvitationLink(webOrigin);
      const member = await members.renewInvitation(scope, role, id, stored, request.id);
      return ok({ member, link, expiresAt: stored.expiresAt.toISOString() });
    });

    app.delete('/members/:id/invitation', async (request, reply) => {
      const { scope, role } = actorOf(request, 'users:invite');
      const { id } = parseInput(idParams, request.params);
      await members.cancelInvitation(scope, role, id, request.id);
      return reply.code(204).send();
    });

    app.patch('/members/:id/role', async (request) => {
      const { scope, role } = actorOf(request, 'users:update');
      const { id } = parseInput(idParams, request.params);
      const body = parseInput(roleBody, request.body);
      return ok(await members.changeRole(scope, role, id, body.role, request.id));
    });

    app.post('/members/:id/disable', async (request) => {
      const { scope, role } = actorOf(request, 'users:disable');
      const { id } = parseInput(idParams, request.params);
      return ok(await members.disable(scope, role, id, request.id));
    });

    app.post('/members/:id/enable', async (request) => {
      const { scope, role } = actorOf(request, 'users:disable');
      const { id } = parseInput(idParams, request.params);
      return ok(await members.enable(scope, role, id, request.id));
    });
  };
}
