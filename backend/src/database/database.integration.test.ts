import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import { createDatabase } from './client.js';
import { defaultMigrationsFolder, missingMigrations, runMigrations } from './migrate.js';

// Integration tests: run against the dedicated test database (see src/test/setup.ts).
const env = loadEnv(process.env);
const database = createDatabase(env.DATABASE_URL);

afterAll(async () => {
  await database.close();
});

describe('database integration (axor_test)', () => {
  it('targets the test database, never development data', () => {
    expect(new URL(env.DATABASE_URL).pathname).toBe('/axor_test');
  });

  it('applies migrations and is safe to run twice', async () => {
    await runMigrations(env.DATABASE_URL);
    await expect(runMigrations(env.DATABASE_URL)).resolves.toBeUndefined();
  });

  it('names the updates a database does not have yet, so the server can refuse to start on it', async () => {
    await runMigrations(env.DATABASE_URL);
    expect(await missingMigrations(database.db)).toEqual([]);

    // The same updates plus one this database has never seen: an application newer than its database.
    const folder = mkdtempSync(path.join(tmpdir(), 'axor-migrations-'));
    cpSync(defaultMigrationsFolder, folder, { recursive: true });
    const journal = path.join(folder, 'meta/_journal.json');
    const content = JSON.parse(readFileSync(journal, 'utf8')) as { entries: Array<{ when: number; tag: string }> };
    writeFileSync(journal, JSON.stringify({ ...content, entries: [...content.entries, { when: 1, tag: '9999_newer' }] }));
    expect(await missingMigrations(database.db, folder)).toEqual(['9999_newer']);

    // The other way round is allowed (ADR-0043): an older application on a newer database.
    writeFileSync(journal, JSON.stringify({ ...content, entries: content.entries.slice(0, -1) }));
    expect(await missingMigrations(database.db, folder)).toEqual([]);

    // A database that was never set up has no list at all: everything is missing.
    const empty = createDatabase(Object.assign(new URL(env.DATABASE_URL), { pathname: '/information_schema' }).href);
    try {
      expect(await missingMigrations(empty.db)).toHaveLength(content.entries.length);
    } finally {
      await empty.close();
    }
  });

  it('GET /api/v1/health/ready returns ready against the real database', async () => {
    const app = buildApp(env, { checkDatabase: () => database.ping() });
    const res = await app.inject({ method: 'GET', url: '/api/v1/health/ready' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ready' });
  });
});
