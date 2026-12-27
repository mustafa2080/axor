import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { createDatabase, type Database, type RowDataPacket } from './client.js';
import { isMissingTable } from './errors.js';

// Resolved from backend/src so it works both from `src` (tsx) and `dist` (compiled).
export const defaultMigrationsFolder = path.resolve(
  import.meta.dirname,
  '../../src/database/migrations',
);

/** Applies pending SQL migrations. Safe to run repeatedly (applied ones are skipped). */
export async function runMigrations(
  databaseUrl: string,
  migrationsFolder: string = defaultMigrationsFolder,
): Promise<void> {
  const database = createDatabase(databaseUrl);
  try {
    await migrate(database.db, { migrationsFolder });
  } finally {
    await database.close();
  }
}

/**
 * The updates this application needs and the database does not have, by name. Updates the database
 * has and the application does not know are fine: an older version may run on a newer database
 * (ADR-0043). Compared by time stamp, as the runner does: the stored hash changes with line endings.
 */
export async function missingMigrations(
  db: Database['db'],
  migrationsFolder: string = defaultMigrationsFolder,
): Promise<string[]> {
  const journal = JSON.parse(await readFile(path.join(migrationsFolder, 'meta/_journal.json'), 'utf8')) as {
    entries: Array<{ when: number; tag: string }>;
  };
  let applied: RowDataPacket[] = [];
  try {
    [applied] = (await db.execute(sql`SELECT created_at FROM __drizzle_migrations`)) as unknown as [RowDataPacket[]];
  } catch (error) {
    // No list of updates at all: a database nobody has set up yet.
    if (!isMissingTable(error)) throw error;
  }
  const have = new Set(applied.map((row) => Number(row['created_at'])));
  return journal.entries.filter((entry) => !have.has(entry.when)).map((entry) => entry.tag);
}
