import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { uuidv7 } from '../../common/id.js';
import { loadEnv } from '../../config/env.js';
import { createDatabase } from '../../database/client.js';
import { runMigrations } from '../../database/migrate.js';
import { createSiteSettingsRepository } from '../../database/repositories/site-settings.repository.js';
import * as schema from '../../database/schema/index.js';
import { truncateDomainTables } from '../../test/db-helpers.js';
import { createAccessTokenService } from '../auth/access-token.js';
import { createAuthService } from '../auth/auth.service.js';
import { hashPassword } from '../auth/password.js';
import { createMediaStore } from './media-store.js';

// /admin/media (staff) and /media/:name (public) on a real MariaDB (axor_test) and a temp folder
// (ADR-0060): who may upload, what an upload accepts, that it is audited, and how files are served.
const env = loadEnv(process.env);
const database = createDatabase(env.DATABASE_URL);
const { db } = database;

const PASSWORD = 'correct horse battery staple 42';
const ORIGIN = new URL(env.WEB_ORIGIN).origin;
const ADMIN = 'admin@axor.test';

let app: ReturnType<typeof buildApp>;
let authService: ReturnType<typeof createAuthService> | undefined;
let passwordHash: string;
let dir: string;
let jpeg: Buffer;
const tokenCache = new Map<string, string>();

function newApp() {
  const accessTokens = createAccessTokenService({
    secret: env.JWT_ACCESS_SECRET,
    ttlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
    issuer: 'axor-api',
    audience: 'axor-web',
  });
  const auth = createAuthService({ db, accessTokens, refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS });
  authService = auth;
  return buildApp(env, {
    checkDatabase: () => database.ping(),
    auth,
    site: createSiteSettingsRepository(db),
    media: createMediaStore(dir),
  });
}

async function login(email: string): Promise<string> {
  const cached = tokenCache.get(email);
  if (cached !== undefined) return cached;
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { origin: ORIGIN },
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  const token = res.json<{ data: { accessToken: string } }>().data.accessToken;
  tokenCache.set(email, token);
  return token;
}

async function upload(as: string | null, body: Buffer | string, contentType = 'image/jpeg') {
  const token = as === null ? null : await login(as);
  return app.inject({
    method: 'POST',
    url: '/api/v1/admin/media',
    headers: { 'content-type': contentType, ...(token === null ? {} : { authorization: `Bearer ${token}` }) },
    payload: body,
  });
}

type Item = { id: string; url: string; width: number; height: number };

beforeAll(async () => {
  expect(new URL(env.DATABASE_URL).pathname).toBe('/axor_test');
  await runMigrations(env.DATABASE_URL);
  passwordHash = await hashPassword(PASSWORD);
  jpeg = await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#2050a0' } }).jpeg().toBuffer();
});

beforeEach(async () => {
  await authService?.drain();
  await truncateDomainTables(db);
  tokenCache.clear();
  if (dir !== undefined) await rm(dir, { recursive: true, force: true });
  dir = await mkdtemp(path.join(tmpdir(), 'axor-media-it-'));
  const tenantId = uuidv7();
  await db.insert(schema.tenants).values({ id: tenantId, name: 'alpha' });
  await db.insert(schema.users).values([
    { id: uuidv7(), email: 'boss@alpha.test', passwordHash, tenantId, tenantRole: 'owner' },
    { id: uuidv7(), email: 'owner@axor.test', passwordHash, platformRole: 'owner' },
    { id: uuidv7(), email: ADMIN, passwordHash, platformRole: 'admin' },
    { id: uuidv7(), email: 'support@axor.test', passwordHash, platformRole: 'support' },
  ]);
  app = newApp();
});

afterAll(async () => {
  await authService?.drain();
  await database.close();
  await rm(dir, { recursive: true, force: true });
});

describe('who may upload', () => {
  it('rejects no token with 401, and company users and support with 403', async () => {
    expect((await upload(null, jpeg)).statusCode).toBe(401);
    for (const who of ['boss@alpha.test', 'support@axor.test']) {
      expect((await upload(who, jpeg)).statusCode, who).toBe(403);
      const token = await login(who);
      const list = await app.inject({ method: 'GET', url: '/api/v1/admin/media', headers: { authorization: `Bearer ${token}` } });
      expect(list.statusCode, who).toBe(403);
    }
  });

  it('lets the owner and admin upload, lists the image, audits it and serves it publicly', async () => {
    for (const who of ['owner@axor.test', ADMIN]) {
      const res = await upload(who, jpeg);
      expect(res.statusCode, who).toBe(201);
      expect(res.headers['cache-control']).toBe('no-store');
    }
    const token = await login(ADMIN);
    const list = await app.inject({ method: 'GET', url: '/api/v1/admin/media', headers: { authorization: `Bearer ${token}` } });
    const items = list.json<{ data: { items: Item[] } }>().data.items;
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ width: 960, height: 640 });

    const audit = await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.targetType, 'site_media'));
    expect(audit.map((row) => row.action)).toEqual(['site.media_uploaded', 'site.media_uploaded']);
    expect(audit.map((row) => row.metadata)).toEqual([{ bytes: jpeg.length }, { bytes: jpeg.length }]);

    const served = await app.inject({ method: 'GET', url: items[0]!.url });
    expect(served.statusCode).toBe(200);
    expect(served.headers['content-type']).toBe('image/webp');
    expect(served.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(served.headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('what an upload accepts', () => {
  it('answers 415 to JSON, multipart or any other type, and 400 to bytes that are not an image', async () => {
    expect((await upload(ADMIN, '{}', 'application/json')).statusCode).toBe(415);
    expect((await upload(ADMIN, 'x', 'multipart/form-data; boundary=x')).statusCode).toBe(415);
    expect((await upload(ADMIN, 'x', 'image/svg+xml')).statusCode).toBe(415);
    const bad = await upload(ADMIN, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/png');
    expect(bad.statusCode).toBe(400);
    expect(bad.json<{ error: { code: string } }>().error.code).toBe('INVALID_IMAGE');
  });

  it('answers 413 above 8 MB', async () => {
    expect((await upload(ADMIN, Buffer.alloc(8 * 1024 * 1024 + 1))).statusCode).toBe(413);
  });

  it('keeps image bodies away from the other admin routes', async () => {
    const token = await login(ADMIN);
    const res = await app.inject({
      method: 'PUT',
      url: '/api/v1/admin/site/home',
      headers: { 'content-type': 'image/jpeg', authorization: `Bearer ${token}` },
      payload: jpeg,
    });
    expect(res.statusCode).toBe(415);
  });
});

describe('the public read', () => {
  it('answers 404 to a missing file or a name of another shape', async () => {
    for (const name of [`${'a'.repeat(32)}-10x10-960.webp`, 'secret.txt', '..%2F..%2Fpackage.json']) {
      expect((await app.inject({ method: 'GET', url: `/api/v1/media/${name}` })).statusCode, name).toBe(404);
    }
  });
});

describe('deleting an image', () => {
  const remove = async (as: string, id: string) =>
    app.inject({ method: 'DELETE', url: `/api/v1/admin/media/${id}`, headers: { authorization: `Bearer ${await login(as)}` } });

  it('refuses an image a saved page still uses, then removes every width once it is free, and audits it', async () => {
    const item = (await upload(ADMIN, jpeg)).json<{ data: Item }>().data;
    await db.insert(schema.siteSettings).values({ id: uuidv7(), settingKey: 'home', content: { hero: { image: item.url } } });

    const refused = await remove(ADMIN, item.id);
    expect(refused.statusCode).toBe(409);
    expect(refused.json<{ error: { code: string } }>().error.code).toBe('MEDIA_IN_USE');
    expect((await app.inject({ method: 'GET', url: item.url })).statusCode).toBe(200);

    await db.update(schema.siteSettings).set({ content: null });
    expect((await remove('owner@axor.test', item.id)).statusCode).toBe(200);
    for (const width of [480, 960, 1440]) {
      const url = item.url.replace('-960.webp', `-${width}.webp`);
      expect((await app.inject({ method: 'GET', url })).statusCode, url).toBe(404);
    }
    expect((await remove(ADMIN, item.id)).statusCode).toBe(404);
    const audit = await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.targetType, 'site_media'));
    expect(audit.map((row) => row.action).sort()).toEqual(['site.media_deleted', 'site.media_uploaded']);
  });

  it('is for owner and admin only, and takes only an image id', async () => {
    const item = (await upload(ADMIN, jpeg)).json<{ data: Item }>().data;
    for (const who of ['boss@alpha.test', 'support@axor.test']) {
      expect((await remove(who, item.id)).statusCode, who).toBe(403);
    }
    expect((await remove(ADMIN, '..%2F..%2Fpackage.json')).statusCode).toBe(400);
  });
});
