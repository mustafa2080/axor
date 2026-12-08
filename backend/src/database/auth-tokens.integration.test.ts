import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '../common/id.js';
import { loadEnv } from '../config/env.js';
import { truncateDomainTables } from '../test/db-helpers.js';
import { createDatabase } from './client.js';
import { runMigrations } from './migrate.js';
import { createAuthTokensRepository } from './repositories/auth-tokens.repository.js';
import * as schema from './schema/index.js';

// Housekeeping of one-time email tokens on a real MariaDB (axor_test). Only the end date decides
// what is purged (ADR-0035): it is the indexed column, so the hourly job no longer reads the table.
const env = loadEnv(process.env);
const database = createDatabase(env.DATABASE_URL);
const { db } = database;
const tokens = createAuthTokensRepository(db);

const NOW = Date.parse('2026-11-20T12:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const hash = (label: string) => createHash('sha256').update(label).digest('hex');
let userId: string;

async function insertToken(label: string, expiresAt: number, usedAt: number | null = null): Promise<void> {
  await db.insert(schema.authTokens).values({
    id: uuidv7(),
    userId,
    purpose: 'password_reset',
    tokenHash: hash(label),
    email: 'owner@acme.test',
    expiresAt: new Date(expiresAt),
    usedAt: usedAt === null ? null : new Date(usedAt),
    createdAt: new Date(expiresAt - HOUR),
  });
}

const remaining = async () =>
  (await db.select({ tokenHash: schema.authTokens.tokenHash }).from(schema.authTokens))
    .map((row) => row.tokenHash)
    .sort();

beforeAll(async () => {
  expect(new URL(env.DATABASE_URL).pathname).toBe('/axor_test');
  await runMigrations(env.DATABASE_URL);
});

beforeEach(async () => {
  await truncateDomainTables(db);
  const tenantId = uuidv7();
  userId = uuidv7();
  await db.insert(schema.tenants).values({ id: tenantId, name: 'Acme' });
  await db.insert(schema.users).values({ id: userId, email: 'owner@acme.test', tenantId, tenantRole: 'owner' });
});

afterAll(async () => {
  await truncateDomainTables(db);
  await database.close();
});

describe('auth token purge', () => {
  const cutoff = new Date(NOW - 24 * HOUR);

  it('deletes tokens that expired before the cutoff, used or not', async () => {
    await insertToken('expired-unused', NOW - 30 * HOUR);
    await insertToken('expired-used', NOW - 30 * HOUR, NOW - 31 * HOUR);
    await insertToken('expired-recently', NOW - 2 * HOUR);
    await insertToken('live', NOW + HOUR);
    expect(await tokens.purgeExpired(cutoff, 100)).toBe(2);
    expect(await remaining()).toEqual([hash('expired-recently'), hash('live')].sort());
  });

  it('keeps a used token until its own end date is past the cutoff', async () => {
    // Used 30 hours ago, but it only expired 10 hours ago: the end date decides, so it stays for now.
    await insertToken('used-long-ago', NOW - 10 * HOUR, NOW - 30 * HOUR);
    expect(await tokens.purgeExpired(cutoff, 100)).toBe(0);
    expect(await remaining()).toEqual([hash('used-long-ago')]);
    // A day later the same row is past the cutoff and goes.
    expect(await tokens.purgeExpired(new Date(NOW), 100)).toBe(1);
    expect(await remaining()).toEqual([]);
  });

  it('never deletes more than the batch size in one call', async () => {
    for (let i = 0; i < 5; i += 1) await insertToken(`old-${i}`, NOW - 48 * HOUR);
    expect(await tokens.purgeExpired(cutoff, 2)).toBe(2);
    expect(await tokens.purgeExpired(cutoff, 2)).toBe(2);
    expect(await tokens.purgeExpired(cutoff, 2)).toBe(1);
    expect(await tokens.purgeExpired(cutoff, 2)).toBe(0);
  });

  it('a purged token cannot be consumed, exactly like an expired one that is still stored', async () => {
    await insertToken('gone', NOW - 48 * HOUR);
    await insertToken('expired-stored', NOW - 2 * HOUR);
    await tokens.purgeExpired(cutoff, 100);
    for (const label of ['gone', 'expired-stored']) {
      expect(await tokens.peek(hash(label), 'password_reset', new Date(NOW)), label).toBeNull();
    }
  });
});
