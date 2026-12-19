import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AppError, notFound, tooManyRequests } from '../../common/errors.js';
import { perInstance } from '../../common/rate-share.js';
import { ok } from '../../common/response.js';
import { parseInput } from '../../common/validation.js';
import type { LinkedSystem } from '../../config/env.js';
import type { ExchangedCode, SystemLinksRepository } from '../../database/repositories/system-links.repository.js';
import { hasSystemAccess } from '../../domain/subscription-state.js';
import { verifyRequestSignature } from './request-signature.js';

const systemCode = z.string().max(40);
const codeParams = z.strictObject({ code: systemCode });
const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'Invalid id');
const tenantParams = z.strictObject({ code: systemCode, tenantId: uuid });
const userParams = z.strictObject({ code: systemCode, tenantId: uuid, userId: uuid });
/** The signature hook's view of any route here: :code checked, the rest only bounded (each route checks its own). */
const anyParams = z.strictObject({
  code: systemCode,
  tenantId: z.string().max(100).optional(),
  userId: z.string().max(100).optional(),
});
const exchangeBody = z.strictObject({ code: z.string().min(1).max(100) });

const invalidSignature = () => new AppError(401, 'INVALID_SIGNATURE', 'Invalid request signature');
const invalidCode = () => new AppError(400, 'INVALID_CODE', 'The sign-in code is invalid or has expired');

/** The only company roles that open a system (they enter it as its administrators). */
const OPENING_ROLES = new Set(['owner', 'admin']);

/** Raw JSON body text, kept for the signature check (the parsed body would not hash the same). */
const rawBodies = new WeakMap<FastifyRequest, string>();

function header(request: FastifyRequest, name: string): string | undefined {
  const value = request.headers[name];
  return typeof value === 'string' ? value : undefined;
}

const iso = (date: Date | null) => (date === null ? null : date.toISOString());

type State = Pick<ExchangedCode, 'tenant' | 'subscription'>;

/** The `tenant`, `subscription` and `access` parts shared by the exchange and the state read. */
function stateBody({ tenant, subscription }: State, now: Date) {
  return {
    tenant: { id: tenant.id, name: tenant.name, status: tenant.status, logoUrl: null },
    subscription: subscription === null ? null : { status: subscription.status, currentPeriodEnd: iso(subscription.currentPeriodEnd) },
    access: hasSystemAccess(tenant.status, subscription, now),
  };
}

/**
 * /integrations/:code/... (ADR-0063): called by linked systems, never by browsers. Every request
 * is signed with that system's secret (research D2); any failure is one generic 401. AXOR answers
 * and never calls out (ADR-0015 unchanged).
 */
export function integrationRoutes(
  systemLinks: SystemLinksRepository,
  systems: ReadonlyMap<string, LinkedSystem>,
  maxPerMinute: number,
) {
  return async function registerIntegrationRoutes(app: FastifyInstance): Promise<void> {
    // Scoped to this plugin: keep the body text as received, then parse it with Fastify's own
    // (prototype-poisoning safe) JSON parser.
    const parseJson = app.getDefaultJsonParser('error', 'error');
    app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
      rawBodies.set(request, body as string);
      parseJson(request, body as string, done);
    });

    app.addHook('preHandler', async (request) => {
      const { code } = parseInput(anyParams, request.params);
      const valid = verifyRequestSignature({
        system: systems.get(code),
        routeCode: code,
        systemHeader: header(request, 'x-axor-system'),
        timestamp: header(request, 'x-axor-timestamp'),
        signature: header(request, 'x-axor-signature'),
        method: request.method,
        url: request.url,
        rawBody: rawBodies.get(request) ?? '',
        now: new Date(),
      });
      if (!valid) {
        request.log.warn({ system: code }, 'linked system request refused: bad signature');
        throw invalidSignature();
      }
    });
    // Counted per system, after the signature check, so unsigned traffic cannot use a system's quota.
    const perSystem = app.rateLimit({
      max: () => perInstance(maxPerMinute),
      timeWindow: '1 minute',
      keyGenerator: (request) => `system:${parseInput(anyParams, request.params).code}`,
      errorResponseBuilder: (_request, context) => tooManyRequests(Math.ceil(context.ttl / 1000)),
    });
    app.addHook('preHandler', perSystem);
    app.addHook('onSend', async (_request, reply, payload) => {
      void reply.header('cache-control', 'no-store');
      return payload;
    });

    app.post('/integrations/:code/sign-in/exchange', async (request) => {
      const { code: systemCode } = parseInput(codeParams, request.params);
      const { code } = parseInput(exchangeBody, request.body);
      const now = new Date();
      const exchanged = await systemLinks.exchangeCode(systemCode, code, now);
      // The person must still be an active owner/admin of that company when the system asks.
      if (
        exchanged === null ||
        exchanged.user.status !== 'active' ||
        exchanged.user.tenantId !== exchanged.tenantId ||
        !OPENING_ROLES.has(exchanged.user.tenantRole ?? '')
      ) {
        throw invalidCode();
      }
      const { user } = exchanged;
      return ok({
        user: { id: user.id, email: user.email, fullName: user.fullName, role: user.tenantRole },
        ...stateBody(exchanged, now),
      });
    });

    // The company's current state, read by the system about once a minute (research D6).
    app.get('/integrations/:code/tenants/:tenantId', async (request) => {
      const { code, tenantId } = parseInput(tenantParams, request.params);
      const state = await systemLinks.tenantState(code, tenantId);
      if (state === null) throw notFound();
      return ok(stateBody(state, new Date()));
    });

    // Whether a user may still use the system (research D7). Never 404, so it does not tell
    // whether a user exists.
    app.get('/integrations/:code/tenants/:tenantId/users/:userId', async (request) => {
      const { code, tenantId, userId } = parseInput(userParams, request.params);
      const user = await systemLinks.userState(code, tenantId, userId);
      const active = user !== null && user.status === 'active' && OPENING_ROLES.has(user.tenantRole ?? '');
      return ok({ active, role: active ? user.tenantRole : null });
    });
  };
}
