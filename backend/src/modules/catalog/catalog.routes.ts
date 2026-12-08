import { perInstance } from '../../common/rate-share.js';
import rateLimit from '@fastify/rate-limit';
import type { PublicCache } from '../../common/public-cache.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { notFound, tooManyRequests } from '../../common/errors.js';
import { ok } from '../../common/response.js';
import { parseInput } from '../../common/validation.js';
import type { CatalogRepository } from '../../database/repositories/catalog.repository.js';

const code = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,49}$/, 'Invalid code');
const productParams = z.strictObject({ productCode: code });
// Strict: an unknown query parameter is a 400, never silently ignored.
const plansQuery = z.strictObject({ activity: code.optional() });

/**
 * Public, read-only catalog for the marketing site and the plan picker:
 *   GET /catalog/products
 *   GET /catalog/products/:productCode/plans[?activity=<code>]
 * No authentication: prices and limits are what visitors see. Nothing here accepts a price,
 * duration or entitlement from the client; it only reads what the database says.
 */
export function catalogRoutes(catalog: CatalogRepository, cache: PublicCache) {
  return async function registerCatalogRoutes(app: FastifyInstance): Promise<void> {
    await app.register(rateLimit, {
      max: () => perInstance(120),
      timeWindow: '1 minute',
      errorResponseBuilder: (_request, context) => tooManyRequests(Math.ceil(context.ttl / 1000)),
    });
    app.addHook('onSend', async (_request, reply, payload) => {
      // Same for everyone, so shared caches may keep it briefly.
      // 304 too: it tells the browser its copy is good for another minute.
      if (reply.statusCode === 200 || reply.statusCode === 304) {
        // A stale copy served during a database outage (ADR-0043) must not be kept by anyone.
        void reply.header(
          'cache-control',
          reply.getHeader('warning') === undefined ? 'public, max-age=60' : 'no-store',
        );
      }
      return payload;
    });

    // Served from the short public cache (ADR-0042): serialized and compressed once, with an ETag.
    app.get('/catalog/products', async (request, reply) =>
      cache.send(request, reply, 'catalog:products', async () => ok(await catalog.listProducts())),
    );

    app.get('/catalog/products/:productCode/plans', async (request, reply) => {
      const { productCode } = parseInput(productParams, request.params);
      const { activity } = parseInput(plansQuery, request.query);
      // Codes are validated above (short, [a-z0-9-]), so the key cannot be confused with another.
      const sent = await cache.send(request, reply, `catalog:plans:${productCode}:${activity ?? ''}`, async () => {
        const list = await catalog.listPlans(productCode, activity);
        return list === null ? null : ok(list);
      });
      if (sent === null) throw notFound();
      return sent;
    });
  };
}
