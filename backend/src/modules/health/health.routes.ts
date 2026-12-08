import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import { tooManyRequests } from '../../common/errors.js';

export interface HealthDeps {
  checkDatabase: () => Promise<void>;
  /**
   * True from the moment shutdown starts (ADR-0041): readiness answers 503 so the load balancer
   * stops sending new requests, while liveness and the requests in flight carry on.
   */
  isDraining?: () => boolean;
  /** Test hook: a shorter wait than READINESS_TIMEOUT_MS. */
  readinessTimeoutMs?: number;
}

export const HEALTH_MAX_PER_MINUTE = 300;
/**
 * Longest the readiness probe waits for the database (ADR-0043). A database that is frozen or
 * behind a dead network path does not refuse the query, it just never answers; without a limit the
 * probe would hang with it and the load balancer would learn nothing.
 */
export const READINESS_TIMEOUT_MS = 2_000;

function withTimeout(work: Promise<void>, ms: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`readiness check did not answer in ${ms} ms`)), ms);
    timer.unref();
    work.then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

/**
 * /health       liveness: the process is up.
 * /health/ready readiness: dependencies (database) answer within READINESS_TIMEOUT_MS. Never exposes
 *               error details. Both answers are `no-store`: a probe must never be served from a cache.
 * Rate limited per IP: readiness runs a database query, so it must not be a free way to load the
 * pool. 300 a minute is far above any load balancer probe.
 */
export function healthRoutes(deps: HealthDeps) {
  return async function registerHealthRoutes(app: FastifyInstance): Promise<void> {
    await app.register(rateLimit, {
      max: HEALTH_MAX_PER_MINUTE,
      timeWindow: '1 minute',
      errorResponseBuilder: (_request, context) => tooManyRequests(Math.ceil(context.ttl / 1000)),
    });

    app.addHook('onSend', async (_request, reply, payload) => {
      void reply.header('cache-control', 'no-store');
      return payload;
    });

    app.get('/health', async () => ({ status: 'ok' }));

    app.get('/health/ready', async (request, reply) => {
      if (deps.isDraining?.() === true) {
        return reply.code(503).header('retry-after', '5').send({ status: 'draining' });
      }
      try {
        await withTimeout(deps.checkDatabase(), deps.readinessTimeoutMs ?? READINESS_TIMEOUT_MS);
        return { status: 'ready' };
      } catch (error) {
        request.log.error({ err: error }, 'readiness check failed');
        return reply.code(503).header('retry-after', '5').send({ status: 'unavailable' });
      }
    });
  };
}
