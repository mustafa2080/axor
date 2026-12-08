/**
 * Before/after for the staff dashboard cache (ADR-0053, docs/performance/dashboard-queries.md):
 * the BUILT server over HTTP against the 20k-company perf database, once with
 * DASHBOARD_CACHE_TTL_MS=0 and once with the default, same requests.
 *
 *   pnpm --filter backend build && pnpm --filter backend perf:seed      # once
 *   pnpm --filter backend exec tsx --env-file-if-exists=../.env src/test/perf/dashboard-cache-bench.ts
 *
 * Read-only. Never runs in production and only ever touches the `axor_perf` database.
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import mysql, { type RowDataPacket } from 'mysql2/promise';
import { createAccessTokenService } from '../../modules/auth/access-token.js';

const PORT = 4350;
const ORIGIN = 'https://bench.axor.test';
const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const print = (line: string): void => void process.stdout.write(`${line}\n`);
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function perfDatabaseUrl(): string {
  if (process.env['NODE_ENV'] === 'production') throw new Error('The bench never runs in production');
  const raw = process.env['DATABASE_URL'];
  if (raw === undefined || raw === '') throw new Error('DATABASE_URL is not set (see .env.example)');
  const url = new URL(raw);
  url.pathname = '/axor_perf';
  return url.toString();
}

const PATHS = ['/admin/dashboard', '/admin/renewals/calendar', '/admin/renewals/forecast'] as const;
let address = 0;

async function timed(pathname: string, token: string): Promise<number> {
  address += 1;
  const t0 = performance.now();
  const response = await fetch(`http://127.0.0.1:${PORT}/api/v1${pathname}`, {
    headers: {
      authorization: `Bearer ${token}`,
      origin: ORIGIN,
      // The admin rate limit is per address; a bench is not a rate-limit test.
      'x-forwarded-for': `10.9.${(address >> 8) & 255}.${address & 255}`,
    },
  });
  await response.arrayBuffer();
  if (response.status !== 200) throw new Error(`${pathname} answered ${response.status}`);
  return performance.now() - t0;
}

function stats(values: number[]): string {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p: number): number => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0;
  return `median ${at(50).toFixed(1)} ms, p95 ${at(95).toFixed(1)} ms`;
}

async function measure(ttl: string, databaseUrl: string, secret: string, token: string): Promise<void> {
  const child = spawn(process.execPath, ['dist/server.js'], {
    cwd: backendRoot,
    stdio: ['ignore', 'ignore', 'inherit'],
    env: {
      PATH: process.env['PATH'] ?? '',
      NODE_ENV: 'production',
      LOG_LEVEL: 'warn',
      API_HOST: '127.0.0.1',
      API_PORT: String(PORT),
      DATABASE_URL: databaseUrl,
      JWT_ACCESS_SECRET: secret,
      WEB_ORIGIN: ORIGIN,
      TRUST_PROXY: 'true',
      DASHBOARD_CACHE_TTL_MS: ttl,
    },
  });
  try {
    for (let tries = 0; ; tries += 1) {
      try {
        if ((await fetch(`http://127.0.0.1:${PORT}/api/v1/health/ready`)).status === 200) break;
      } catch {
        // not listening yet
      }
      if (tries > 150) throw new Error('The API did not become ready');
      await sleep(200);
    }
    print(`\nDASHBOARD_CACHE_TTL_MS=${ttl}`);
    for (const pathname of PATHS) await timed(pathname, token); // warm the database pages
    // A: one member of staff opening the screen every 250 ms for 15 s (60 requests per endpoint).
    for (const pathname of PATHS) {
      const values: number[] = [];
      for (let i = 0; i < 60; i += 1) {
        values.push(await timed(pathname, token));
        await sleep(250);
      }
      print(`  one at a time, every 250 ms   ${pathname.padEnd(28)} ${stats(values)}`);
    }
    // B: ten members of staff opening it at the same instant, 12 rounds one second apart.
    for (const pathname of PATHS) {
      const values: number[] = [];
      for (let round = 0; round < 12; round += 1) {
        values.push(...(await Promise.all(Array.from({ length: 10 }, () => timed(pathname, token)))));
        await sleep(1000);
      }
      print(`  ten at the same instant       ${pathname.padEnd(28)} ${stats(values)}`);
    }
  } finally {
    child.kill('SIGTERM');
    await new Promise((resolve) => child.once('exit', resolve));
  }
}

async function main(): Promise<void> {
  const databaseUrl = perfDatabaseUrl();
  const pool = mysql.createPool({ uri: databaseUrl, connectionLimit: 1, timezone: 'Z' });
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT id, (SELECT COUNT(*) FROM subscriptions) AS subscriptions, (SELECT COUNT(*) FROM tenants) AS companies " +
      "FROM users WHERE platform_role = 'owner' AND status = 'active' LIMIT 1",
  );
  await pool.end();
  const staff = rows[0];
  if (staff === undefined) throw new Error('Seed data is missing. Run perf:seed first.');
  print(`Data: ${String(staff['companies'])} companies, ${String(staff['subscriptions'])} subscriptions`);
  const secret = randomBytes(48).toString('base64url');
  const tokens = createAccessTokenService({ secret, ttlSeconds: 3600, issuer: 'axor-api', audience: 'axor-web' });
  const { token } = await tokens.sign(String(staff['id']));
  await measure('0', databaseUrl, secret, token);
  await measure('5000', databaseUrl, secret, token);
}

await main();
