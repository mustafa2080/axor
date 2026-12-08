import { monitorEventLoopDelay } from 'node:perf_hooks';
import type { FastifyInstance } from 'fastify';

export interface LoadSheddingOptions {
  /** Requests handled at the same time; a new one beyond this is refused. 0 = no limit. */
  maxInflight: number;
  /** Refuse new requests while the event loop's mean delay over the last second exceeds this. 0 = off. */
  maxEventLoopDelayMs: number;
  /** Paths that are never refused (health probes must keep answering under load). */
  exempt?: (url: string) => boolean;
}

export interface LoadShedding {
  inflight(): number;
  eventLoopDelayMs(): number;
  stop(): void;
}

/**
 * Backpressure (ADR-0041). When the process already has more work than it can finish in time,
 * taking more only makes every request slower until all of them time out. So a new request is
 * refused at the door, before parsing, authentication or any database work, with
 * 503 + Retry-After: cheap for the server and honest to the client, who may safely retry because
 * nothing ran. Requests already in progress are never interrupted.
 */
export function registerLoadShedding(app: FastifyInstance, options: LoadSheddingOptions): LoadShedding {
  let inflight = 0;
  let delayMs = 0;
  const histogram = options.maxEventLoopDelayMs > 0 ? monitorEventLoopDelay({ resolution: 20 }) : undefined;
  histogram?.enable();
  const timer =
    histogram === undefined
      ? undefined
      : setInterval(() => {
          // The histogram includes its own 20 ms timer period, so an idle loop reads about 20 ms.
          delayMs = Math.max(0, histogram.mean / 1e6 - 20);
          histogram.reset();
        }, 1000);
  timer?.unref();
  const counted = new WeakSet<object>();

  app.addHook('onRequest', (request, reply, done) => {
    const exempt = options.exempt?.(request.url) ?? false;
    const tooMany = options.maxInflight > 0 && inflight >= options.maxInflight;
    const tooLate = options.maxEventLoopDelayMs > 0 && delayMs > options.maxEventLoopDelayMs;
    if (!exempt && (tooMany || tooLate)) {
      void reply
        .code(503)
        .header('retry-after', '2')
        .header('cache-control', 'no-store')
        .send({ error: { code: 'SERVICE_BUSY', message: 'The service is busy, please try again shortly' } });
      return;
    }
    inflight += 1;
    counted.add(request.raw);
    done();
  });
  const release = (raw: object): void => {
    if (counted.delete(raw)) inflight -= 1;
  };
  app.addHook('onResponse', (request, _reply, done) => {
    release(request.raw);
    done();
  });
  // A client that goes away mid-request never produces onResponse.
  app.addHook('onRequestAbort', (request, done) => {
    release(request.raw);
    done();
  });

  return {
    inflight: () => inflight,
    eventLoopDelayMs: () => Math.round(delayMs),
    stop: () => {
      if (timer !== undefined) clearInterval(timer);
      histogram?.disable();
    },
  };
}
