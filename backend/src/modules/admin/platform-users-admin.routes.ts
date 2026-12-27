import { perInstance } from '../../common/rate-share.js';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AppError, tooManyRequests } from '../../common/errors.js';
import { userAgentOf } from '../../common/request.js';
import { ok } from '../../common/response.js';
import { nullIfBlank, parseInput } from '../../common/validation.js';
import type { PlatformUsersAdminRepository } from '../../database/repositories/platform-users-admin.repository.js';
import { platformRoles } from '../../database/schema/index.js';
import { requirePlatformScope, type PlatformScope } from '../../domain/platform-scope.js';
import { createAuthenticate, rateKeyOf } from '../auth/authenticate.js';
import type { AuthService } from '../auth/auth.service.js';
import { hashPassword } from '../auth/password.js';
import { checkPasswordPolicy, type PasswordIssue } from '../auth/password-policy.js';

const uuid = z.string().toLowerCase().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'Invalid id');
const idParams = z.strictObject({ id: uuid });
const noQuery = z.strictObject({});
// Every change here needs the owner's own password again (step-up, ADR-0034): handing out or
// taking away platform access must not be possible with a borrowed session or a stolen token.
const currentPassword = z.string().min(1).max(256);
const createBody = z.strictObject({
  email: z.string().trim().max(320).pipe(z.email()),
  // No control characters or line breaks (R6-S03): the name is shown in lists and may one day be
  // written into a mail header. Same rule as the person's own PATCH /auth/me.
  fullName: z
    .union([
      z.null(),
      z
        .string()
        .trim()
        .max(100)
        .refine((value) => !/\p{Cc}/u.test(value), 'Name has invalid characters'),
    ])
    .optional(),
  role: z.enum(platformRoles),
  // The initial password. Its own rules (length, common, contains the email) are the password policy's.
  password: z.string().min(1).max(256),
  currentPassword,
});
const roleBody = z.strictObject({ role: z.enum(platformRoles), currentPassword });
const confirmBody = z.strictObject({ currentPassword });

const PASSWORD_ISSUE_MESSAGES: Record<PasswordIssue, string> = {
  too_short: 'Password is too short',
  too_long: 'Password is too long',
  too_common: 'Password is too common',
  contains_email: 'Password must not contain the email address',
};

/**
 * /admin/platform-users: the platform's own staff accounts (ADR-0048).
 * Everything here, the list included, needs `platform:users:manage`: the owner only. Each write
 * needs the owner's password again and is audited in the transaction that makes the change. The
 * rules about oneself and the last owner live in the repository, on locked rows.
 */
export function platformUsersAdminRoutes(auth: AuthService, staff: PlatformUsersAdminRepository) {
  const authenticate = createAuthenticate(auth);

  function contextOf(request: FastifyRequest): PlatformScope {
    return requirePlatformScope(request.auth?.principal, 'platform:users:manage', request.id);
  }
  function stepUp(request: FastifyRequest, ctx: PlatformScope, password: string, action: string): Promise<void> {
    return auth.confirmPassword(ctx.actorUserId, password, action, {
      ip: request.ip,
      requestId: request.id,
      userAgent: userAgentOf(request.headers),
      log: request.log,
    });
  }

  return async function registerPlatformUsersAdminRoutes(app: FastifyInstance): Promise<void> {
    // Per signed-in user, plus one per-address ceiling for all signed-in groups (ADR-0062).
    app.addHook('onRequest', app.officeCeiling);
    await app.register(rateLimit, {
      max: () => perInstance(30),
      keyGenerator: rateKeyOf(auth),
      timeWindow: '1 minute',
      errorResponseBuilder: (_request, context) => tooManyRequests(Math.ceil(context.ttl / 1000)),
    });
    app.addHook('preHandler', authenticate);
    app.addHook('onSend', async (_request, reply, payload) => {
      void reply.header('cache-control', 'no-store');
      return payload;
    });

    app.get('/admin/platform-users', async (request) => {
      const ctx = contextOf(request);
      parseInput(noQuery, request.query);
      return ok(await staff.list(ctx));
    });

    app.post('/admin/platform-users', async (request, reply) => {
      const ctx = contextOf(request);
      const body = parseInput(createBody, request.body);
      const email = body.email.toLowerCase();
      const issues = checkPasswordPolicy(body.password, { email });
      if (issues.length > 0) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'Request validation failed',
          issues.map((issue) => ({ path: 'password', message: PASSWORD_ISSUE_MESSAGES[issue] })),
        );
      }
      await stepUp(request, ctx, body.currentPassword, 'platform_user.create');
      const created = await staff.create(ctx, {
        email,
        fullName: nullIfBlank(body.fullName),
        role: body.role,
        passwordHash: await hashPassword(body.password),
      });
      return reply.code(201).send(ok(created));
    });

    app.patch('/admin/platform-users/:id/role', async (request) => {
      const ctx = contextOf(request);
      const { id } = parseInput(idParams, request.params);
      const body = parseInput(roleBody, request.body);
      await stepUp(request, ctx, body.currentPassword, 'platform_user.change_role');
      return ok(await staff.changeRole(ctx, id.toLowerCase(), body.role));
    });

    app.post('/admin/platform-users/:id/disable', async (request) => {
      const ctx = contextOf(request);
      const { id } = parseInput(idParams, request.params);
      const body = parseInput(confirmBody, request.body);
      await stepUp(request, ctx, body.currentPassword, 'platform_user.disable');
      return ok(await staff.disable(ctx, id.toLowerCase()));
    });

    app.post('/admin/platform-users/:id/enable', async (request) => {
      const ctx = contextOf(request);
      const { id } = parseInput(idParams, request.params);
      const body = parseInput(confirmBody, request.body);
      await stepUp(request, ctx, body.currentPassword, 'platform_user.enable');
      return ok(await staff.enable(ctx, id.toLowerCase()));
    });

    app.post('/admin/platform-users/:id/reset-mfa', async (request) => {
      const ctx = contextOf(request);
      const { id } = parseInput(idParams, request.params);
      const body = parseInput(confirmBody, request.body);
      await stepUp(request, ctx, body.currentPassword, 'platform_user.reset_mfa');
      return ok(await staff.resetMfa(ctx, id.toLowerCase()));
    });
  };
}
