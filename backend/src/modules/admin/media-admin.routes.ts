import { perInstance } from '../../common/rate-share.js';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AppError, notFound, tooManyRequests } from '../../common/errors.js';
import { ok } from '../../common/response.js';
import { parseInput } from '../../common/validation.js';
import type { AdminContext } from '../../database/repositories/catalog-admin.repository.js';
import type { SiteSettingsRepository } from '../../database/repositories/site-settings.repository.js';
import { requirePlatformScope } from '../../domain/platform-scope.js';
import { createAuthenticate, rateKeyOf } from '../auth/authenticate.js';
import type { AuthService } from '../auth/auth.service.js';
import { InvalidImageError, MAX_UPLOAD_BYTES, MEDIA_ID } from '../media/media-store.js';
import type { MediaStore } from '../media/media-store.js';

/** The only body formats this plugin reads. They stay unknown (415) to every other route. */
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
/** The raw bytes the image parser below hands over. sharp decides whether they are an image. */
const mediaParams = z.strictObject({ id: z.string().max(48).regex(MEDIA_ID) });
const imageBody = z.custom<Buffer>((value) => Buffer.isBuffer(value) && value.length > 0 && value.length <= MAX_UPLOAD_BYTES, 'Empty or too large');

/**
 * /admin/media: the image library of the site editor (ADR-0060), for owner and admin
 * (`platform:site:manage`, the same as editing the site).
 *   GET  /admin/media  ->  newest images first
 *   POST /admin/media  ->  body = the image bytes, Content-Type image/jpeg|png|webp, at most 8 MB
 *   DELETE /admin/media/:id  ->  only when no saved page uses it (409 MEDIA_IN_USE otherwise)
 * Not multipart: one file per request is all the editor needs, so no form parser is added.
 */
export function mediaAdminRoutes(auth: AuthService, site: SiteSettingsRepository, media: MediaStore) {
  const authenticate = createAuthenticate(auth);

  function contextOf(request: FastifyRequest): AdminContext {
    return requirePlatformScope(request.auth?.principal, 'platform:site:manage', request.id);
  }

  return async function registerMediaAdminRoutes(app: FastifyInstance): Promise<void> {
    // Decoding and resizing is the heaviest work in the API, so uploads get a tighter limit.
    // Per signed-in user, plus one per-address ceiling for all signed-in groups (ADR-0062).
    app.addHook('onRequest', app.officeCeiling);
    await app.register(rateLimit, {
      max: () => perInstance(30),
      keyGenerator: rateKeyOf(auth),
      timeWindow: '1 minute',
      errorResponseBuilder: (_request, context) => tooManyRequests(Math.ceil(context.ttl / 1000)),
    });
    app.addContentTypeParser(IMAGE_TYPES, { parseAs: 'buffer', bodyLimit: MAX_UPLOAD_BYTES }, (_request, body, done) => {
      done(null, body);
    });
    app.addHook('preHandler', authenticate);
    app.addHook('onSend', async (_request, reply, payload) => {
      void reply.header('cache-control', 'no-store');
      return payload;
    });

    app.get('/admin/media', async (request) => {
      contextOf(request);
      return ok({ items: await media.list() });
    });

    app.post('/admin/media', { bodyLimit: MAX_UPLOAD_BYTES }, async (request, reply) => {
      const ctx = contextOf(request);
      const type = String(request.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
      if (!IMAGE_TYPES.includes(type)) {
        throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send the image itself as image/jpeg, image/png or image/webp');
      }
      const body = parseInput(imageBody, request.body);
      let item;
      try {
        item = await media.save(body);
      } catch (error) {
        if (error instanceof InvalidImageError) {
          throw new AppError(400, 'INVALID_IMAGE', 'The file is not a JPEG, PNG or WebP image that can be read');
        }
        throw error;
      }
      await site.recordMediaUpload(ctx, item.id, body.length);
      return reply.status(201).send(ok(item));
    });

    app.delete('/admin/media/:id', async (request) => {
      const ctx = contextOf(request);
      const { id } = parseInput(mediaParams, request.params);
      const usedBy = await site.settingsUsingMedia(id);
      if (usedBy.length > 0) {
        throw new AppError(409, 'MEDIA_IN_USE', `The image is used on: ${usedBy.join(', ')}. Replace it there first`);
      }
      if (!(await media.remove(id))) throw notFound('Image not found');
      await site.recordMediaDelete(ctx, id);
      return ok({ id });
    });
  };
}
