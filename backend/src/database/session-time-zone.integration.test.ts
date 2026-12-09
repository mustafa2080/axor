import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { loadEnv } from '../config/env.js';
import { createDatabase } from './client.js';

// ADR-0032: every pooled connection runs in UTC, so a timestamp written by the database
// (DEFAULT CURRENT_TIMESTAMP, NOW()) is the same instant the driver reads back, whatever time zone
// the database server machine is set to.
const env = loadEnv(process.env);
const database = createDatabase(env.DATABASE_URL, { poolSize: 3 });

// A raw `execute` hands DATETIME back as text with no zone ("2026-12-08 15:23:12.991"); `new Date()`
// would read that in the machine's local zone, so the test only passed on UTC machines. Read it as UTC.
const utc = (value: unknown) => (value instanceof Date ? value : new Date(`${String(value).replace(' ', 'T')}Z`));

afterAll(async () => {
  await database.close();
});

describe('session time zone', () => {
  it('is UTC on every connection of the pool', async () => {
    const zones = await Promise.all(
      Array.from({ length: 6 }, async () => {
        const [rows] = await database.db.execute(sql`SELECT @@session.time_zone AS tz`);
        return (rows as unknown as Array<{ tz: string }>)[0]?.tz;
      }),
    );
    expect(new Set(zones)).toEqual(new Set(['+00:00']));
  });

  it('reads NOW() back as the real current instant', async () => {
    const [rows] = await database.db.execute(sql`SELECT NOW(3) AS db_now`);
    const dbNow = (rows as unknown as Array<{ db_now: Date }>)[0]?.db_now as Date;
    expect(Math.abs(utc(dbNow).getTime() - Date.now())).toBeLessThan(60_000);
  });

  it('survives a server whose global time zone is not UTC', async () => {
    // The app user cannot change the global zone; a session that pretends to be such a server shows
    // the shift this setting removes: the same NOW() read through a +02:00 session is two hours off.
    const connection = await database.db.$client.getConnection();
    try {
      await connection.query("SET SESSION time_zone = '+02:00'");
      const [shifted] = await connection.query('SELECT NOW(3) AS db_now');
      const off = utc((shifted as Array<{ db_now: unknown }>)[0]?.db_now).getTime() - Date.now();
      expect(Math.abs(off - 2 * 60 * 60 * 1000)).toBeLessThan(60_000);
      await connection.query("SET SESSION time_zone = '+00:00'");
    } finally {
      connection.release();
    }
  });
});
