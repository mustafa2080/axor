import { perInstance } from '../../common/rate-share.js';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { notFound, tooManyRequests } from '../../common/errors.js';
import { parseInput } from '../../common/validation.js';
import type { MediaStore } from './media-store.js';

const params = z.strictObject({ name: z.string().min(1).max(80) });

/**
 * Public, read-only: the uploaded site images (ADR-0060).
 *   GET /media/:name  ->  image/webp
 * Names are random and a file never changes after it is written, so browsers may keep it for a year.
 */
export function mediaRoutes(media: MediaStore) {
  return async function registerMediaRoutes(app: FastifyInstance): Promise<void> {
    await app.register(rateLimit, {
      max: () => perInstance(600),
      timeWindow: '1 minute',
      errorResponseBuilder: (_request, context) => tooManyRequests(Math.ceil(context.ttl / 1000)),
    });

    app.get('/media/:name', async (request, reply) => {
      const { name } = parseInput(params, request.params);
      const file = await media.read(name);
      if (file === null) throw notFound();
      return reply
        .header('content-type', 'image/webp')
        .header('cache-control', 'public, max-age=31536000, immutable')
        .send(file);
    });
  };
}
