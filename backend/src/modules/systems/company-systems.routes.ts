import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AppError, notFound, tooManyRequests, unauthorized } from '../../common/errors.js';
import { perInstance } from '../../common/rate-share.js';
import { ok } from '../../common/response.js';
import { parseInput } from '../../common/validation.js';
import type { LinkedSystem } from '../../config/env.js';
import type { SystemLinksRepository } from '../../database/repositories/system-links.repository.js';
import { SIGN_IN_CODE_TTL_MS } from '../../database/repositories/system-links.repository.js';
import { hasSystemAccess } from '../../domain/subscription-state.js';
import { createAuthenticate, rateKeyOf } from '../auth/authenticate.js';
import type { AuthService } from '../auth/auth.service.js';
import { authorize, hasPermission } from '../authz/permissions.js';
import { requireTenantScope } from '../authz/tenant-scope.js';

const noQuery = z.strictObject({});
const codeParams = z.strictObject({ code: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/) });

/** Opening a system acts as the company's administrator there, so it needs owner or admin. */
const OPEN_PERMISSION = 'tenant:update' as const;

const accessDenied = () =>
  new AppError(403, 'SYSTEM_ACCESS_DENIED', 'This company has no active subscription to this system');

/**
 * /company/systems (ADR-0063): the linked systems the signed-in user's company subscribes to, and
 * a one-time code to open one. The company is the one in the session; nothing in the request can
 * name another.
 */
export function companySystemsRoutes(
  auth: AuthService,
  systemLinks: SystemLinksRepository,
  systems: ReadonlyMap<string, LinkedSystem>,
) {
  const authenticate = createAuthenticate(auth);

  function principalOf(request: FastifyRequest) {
    const principal = request.auth?.principal;
    if (principal === undefined) throw unauthorized();
    return { principal, scope: requireTenantScope(principal) };
  }

  return async function registerCompanySystemsRoutes(app: FastifyInstance): Promise<void> {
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

    app.get('/company/systems', async (request) => {
      const { principal, scope } = principalOf(request);
      authorize(principal, 'tenant:read');
      parseInput(noQuery, request.query);
      const now = new Date();
      const mayOpen = hasPermission(principal, OPEN_PERMISSION);
      const rows = await systemLinks.listOwn(scope, [...systems.keys()]);
      return ok(
        rows.map((row) => {
          const access = hasSystemAccess(row.tenantStatus, row.subscription, now);
          return { code: row.code, name: row.name, access, canOpen: access && mayOpen };
        }),
      );
    });

    app.post(
      '/company/systems/:code/sign-in',
      // Ten codes a minute per user is far above a person pressing a button (contract A).
      { config: { rateLimit: { max: () => perInstance(10), timeWindow: '1 minute' } } },
      async (request) => {
        const { principal, scope } = principalOf(request);
        authorize(principal, OPEN_PERMISSION);
        const { code } = parseInput(codeParams, request.params);
        const system = systems.get(code);
        if (system === undefined) throw notFound();

        const now = new Date();
        const [row] = await systemLinks.listOwn(scope, [code]);
        if (row === undefined || !hasSystemAccess(row.tenantStatus, row.subscription, now)) throw accessDenied();

        const signInCode = await systemLinks.createCode(scope, row, now, request.id);
        return ok({
          action: `${system.origin}/api/axor/sign-in`,
          code: signInCode,
          expiresInSeconds: SIGN_IN_CODE_TTL_MS / 1000,
        });
      },
    );
  };
}
