import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { uuidv7 } from '../../common/id.js';
import { loadEnv } from '../../config/env.js';
import { createDatabase } from '../../database/client.js';
import { runMigrations } from '../../database/migrate.js';
import {
  createDashboardAdminRepository,
  type DashboardAdminRepository,
} from '../../database/repositories/dashboard-admin.repository.js';
import * as schema from '../../database/schema/index.js';
import { truncateDomainTables } from '../../test/db-helpers.js';
import { createAccessTokenService } from '../auth/access-token.js';
import { createAuthService } from '../auth/auth.service.js';
import { hashPassword } from '../auth/password.js';

// The companies export over a real connection, on a real MariaDB (axor_test), with enough Arabic
// rows that the file is several times larger than what the sockets hold (R6-S12). The same three
// properties as common/csv-stream.test.ts, here through the real route and the real batch reader:
// a slow client gets the whole file, a client that leaves stops the batches, and a batch that
// fails cuts the response at once and is logged as an error.

const env = loadEnv(process.env);
let statements = 0;
const database = createDatabase(env.DATABASE_URL, { onQuery: () => (statements += 1) });
const { db } = database;

const PASSWORD = 'correct horse battery staple 42';
const ORIGIN = new URL(env.WEB_ORIGIN).origin;
const COMPANIES = 10_000; // ten batches of 1000, about 7 MB of CSV
const logLines: string[] = [];

let app: ReturnType<typeof buildApp> | undefined;
let authService: ReturnType<typeof createAuthService> | undefined;

async function serve(wrap: (real: DashboardAdminRepository) => DashboardAdminRepository = (real) => real) {
  logLines.length = 0;
  const logStream = new Writable({
    write(chunk, _encoding, callback) {
      logLines.push(String(chunk));
      callback();
    },
  });
  const accessTokens = createAccessTokenService({
    secret: env.JWT_ACCESS_SECRET,
    ttlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
    issuer: 'axor-api',
    audience: 'axor-web',
  });
  const auth = createAuthService({ db, accessTokens, refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS });
  authService = auth;
  const built = buildApp(
    env,
    {
      checkDatabase: () => database.ping(),
      auth,
      dashboardAdmin: wrap(createDashboardAdminRepository(db, { timeZone: 'Africa/Cairo' })),
    },
    { logStream },
  );
  app = built;
  await built.listen({ port: 0, host: '127.0.0.1' });
  const login = await built.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { origin: ORIGIN },
    payload: { email: 'owner@axor.test', password: PASSWORD },
  });
  expect(login.statusCode).toBe(200);
  const token = login.json<{ data: { accessToken: string } }>().data.accessToken;
  return {
    url: `http://127.0.0.1:${(built.server.address() as AddressInfo).port}/api/v1/admin/exports/companies.csv`,
    headers: { authorization: `Bearer ${token}` },
  };
}

async function until(condition: () => boolean, withinMs: number): Promise<boolean> {
  const deadline = Date.now() + withinMs;
  while (!condition() && Date.now() < deadline) await sleep(10);
  return condition();
}

/** The statement counter stops moving: nothing is reading for anybody any more. */
async function settledStatements(): Promise<number> {
  let last = -1;
  while (last !== statements) {
    last = statements;
    await sleep(300);
  }
  return statements;
}

beforeAll(async () => {
  expect(new URL(env.DATABASE_URL).pathname).toBe('/axor_test');
  await runMigrations(env.DATABASE_URL);
  await truncateDomainTables(db);
  await db.insert(schema.users).values([
    { id: uuidv7(), email: 'owner@axor.test', passwordHash: await hashPassword(PASSWORD), platformRole: 'owner' },
  ]);
  for (let done = 0; done < COMPANIES; done += 2000) {
    await db.insert(schema.tenants).values(
      Array.from({ length: 2000 }, (_, i) => ({
        id: uuidv7(),
        name: `شركة رقم ${done + i}`,
        city: 'القاهرة',
        address: 'ش'.repeat(300),
      })),
    );
  }
});

afterEach(async () => {
  await app?.close();
  app = undefined;
  await authService?.drain();
});

afterAll(async () => {
  await truncateDomainTables(db);
  await database.close();
});

describe('companies export over a real connection (R6-S12)', () => {
  it('reaches a client that stops reading for a while: every company, once, complete', async () => {
    const { url, headers } = await serve();
    const { body, total } = await new Promise<{ body: Buffer; total: string | undefined }>((resolve, reject) => {
      const giveUp = setTimeout(() => reject(new Error('the export stalled: body not finished after 40 s')), 40_000);
      http
        .get(url, { headers }, (res) => {
          expect(res.statusCode).toBe(200);
          const parts: Buffer[] = [];
          res.on('error', reject);
          res.on('end', () => {
            clearTimeout(giveUp);
            resolve({ body: Buffer.concat(parts), total: res.headers['x-export-total']?.toString() });
          });
          // Not reading yet: the server fills every buffer on the way and has to wait.
          setTimeout(() => res.on('data', (part: Buffer) => parts.push(part)), 1000);
        })
        .on('error', reject);
    });
    expect(total).toBe(String(COMPANIES));
    expect(body.length).toBeGreaterThan(6_000_000);
    const lines = body.toString('utf8').split('\r\n');
    expect(lines).toHaveLength(COMPANIES + 2); // header + companies + the final line end
    const names = new Set(lines.slice(1, -1).map((line) => line.split(',')[1]));
    expect(names.size).toBe(COMPANIES);
    expect(names.has('شركة رقم 0')).toBe(true);
    expect(names.has(`شركة رقم ${COMPANIES - 1}`)).toBe(true);
    expect(logLines.some((line) => /"level":[45]0/.test(line))).toBe(false);
  });

  it('stops reading batches when the client goes away, and gives the connections back', async () => {
    const { url, headers } = await serve();
    const before = statements;
    await new Promise<void>((resolve, reject) => {
      const req = http.get(url, { headers }, (res) => {
        res.once('data', () => {
          req.destroy();
          resolve();
        });
        res.on('error', () => undefined);
      });
      req.on('error', (error: NodeJS.ErrnoException) => {
        if (error.code !== 'ECONNRESET') reject(error);
      });
    });
    const used = (await settledStatements()) - before;
    // A whole export is 2 statements a batch for ten batches, plus sign-in, count and audit. A
    // client that left after the first bytes costs the batch in progress and at most the next.
    expect(used).toBeLessThanOrEqual(12);
    expect(await until(() => database.poolStats().free === database.poolStats().open, 2000)).toBe(true);
    expect(database.poolStats().queued).toBe(0);
    expect(logLines.some((line) => /"level":[45]0/.test(line))).toBe(false);
    // And the server is as it was: the next export is whole.
    const again = await fetch(url, { headers });
    expect(again.status).toBe(200);
    expect((await again.text()).split('\r\n')).toHaveLength(COMPANIES + 2);
  });

  it('cuts the response at once when a batch fails in the middle, and logs an error', async () => {
    const { url, headers } = await serve((real) => ({
      ...real,
      async exportCompanies(ctx, query) {
        const result = await real.exportCompanies(ctx, query);
        async function* failing() {
          let sent = 0;
          for await (const row of result.rows) {
            if (sent === 2500) throw new Error('statement killed in the middle of the export');
            sent += 1;
            yield row;
          }
        }
        return { ...result, rows: failing() };
      },
    }));
    const before = statements;
    const started = Date.now();
    const outcome = await new Promise<{ ended: 'complete' | 'cut'; bytes: number; status: number }>((resolve) => {
      http.get(url, { headers }, (res) => {
        let bytes = 0;
        res.on('data', (part: Buffer) => (bytes += part.length));
        res.on('end', () => resolve({ ended: res.complete ? 'complete' : 'cut', bytes, status: res.statusCode ?? 0 }));
        res.on('error', () => resolve({ ended: 'cut', bytes, status: res.statusCode ?? 0 }));
      });
    });
    expect(Date.now() - started).toBeLessThan(5000);
    expect(outcome.status).toBe(200);
    expect(outcome.ended).toBe('cut');
    expect(outcome.bytes).toBeLessThan(2500 * 800);
    // Three batches were read (the failure is in the third), and no more afterwards.
    expect((await settledStatements()) - before).toBeLessThanOrEqual(12);
    expect(await until(() => database.poolStats().free === database.poolStats().open, 2000)).toBe(true);
    const errors = logLines.filter((line) => line.includes('"level":50')).map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ msg: 'export failed after the headers were sent', file: 'companies.csv' });
    expect(typeof errors[0]?.['reqId']).toBe('string');
    const health = await fetch(url.replace('/admin/exports/companies.csv', '/health'));
    expect(health.status).toBe(200);
  });
});
