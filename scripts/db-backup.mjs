#!/usr/bin/env node
/**
 * Database backup (docs/runbooks/backup-restore.md).
 *
 *   DATABASE_URL is read from the environment (same variable the API uses; see .env.example)
 *   node --env-file=.env scripts/db-backup.mjs --out=../backups
 *
 * Writes three files into --out (never inside the repository unless you point it there):
 *   axor_<db>_<UTC time>.sql.gz         consistent dump (--single-transaction: no write lock)
 *   axor_<db>_<UTC time>.sql.gz.sha256  checksum of the file, in `sha256sum -c` format
 *   axor_<db>_<UTC time>.manifest.json  tables, migration count and dump size
 * The password goes to the client through the environment (MYSQL_PWD), never on a command line.
 * The dump holds emails and password hashes: encrypt it before it leaves the machine.
 * Exit code 0 only when the dump finished AND its last line is the "Dump completed" marker.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { createGunzip, createGzip } from 'node:zlib';

export function connectionFrom(rawUrl) {
  if (rawUrl === undefined || rawUrl === '') throw new Error('DATABASE_URL is not set');
  const url = new URL(rawUrl);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error('The database name must be letters, digits and _ only');
  return {
    host: url.hostname,
    port: url.port === '' ? '3306' : url.port,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database,
  };
}

export const clientArgs = (c) => [`--host=${c.host}`, `--port=${c.port}`, `--user=${c.user}`, '--protocol=TCP', '--default-character-set=utf8mb4'];

export async function sha256Of(file) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

/** Runs a SQL statement with the mariadb client and returns tab-separated rows. */
export function query(c, sql, database = c.database) {
  return new Promise((resolve, reject) => {
    const child = spawn('mariadb', [...clientArgs(c), '--batch', '--skip-column-names', database, '-e', sql], {
      env: { ...process.env, MYSQL_PWD: c.password },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => (out += chunk));
    child.stderr.on('data', (chunk) => (err += chunk));
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0
        ? resolve(out.split('\n').filter((line) => line !== '').map((line) => line.split('\t')))
        : reject(new Error(`mariadb exited with ${code}: ${err.trim()}`)),
    );
  });
}

const option = (name) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);

async function main() {
  const c = connectionFrom(process.env.DATABASE_URL);
  const outDir = path.resolve(option('out') ?? '.');
  mkdirSync(outDir, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const base = path.join(outDir, `axor_${c.database}_${stamp}`);
  const file = `${base}.sql.gz`;
  const partial = `${file}.partial`;
  const started = Date.now();

  const dump = spawn(
    'mariadb-dump',
    [...clientArgs(c), '--single-transaction', '--quick', '--routines', '--triggers', '--hex-blob', '--skip-lock-tables', c.database],
    { env: { ...process.env, MYSQL_PWD: c.password }, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let stderr = '';
  dump.stderr.on('data', (chunk) => (stderr += chunk));
  const exit = new Promise((resolve, reject) => {
    dump.on('error', reject);
    dump.on('close', resolve);
  });
  try {
    await pipeline(dump.stdout, createGzip({ level: 6 }), createWriteStream(partial, { mode: 0o600 }));
    const code = await exit;
    if (code !== 0) throw new Error(`mariadb-dump exited with ${code}: ${stderr.trim()}`);
    // A dump cut short (disk full, connection lost) has no completion marker on its last line.
    let tail = '';
    await pipeline(createReadStream(partial), createGunzip(), async function* (source) {
      for await (const chunk of source) tail = (tail + chunk.toString('utf8')).slice(-300);
    });
    if (!/-- Dump completed/.test(tail)) throw new Error('The dump is incomplete (no "Dump completed" marker)');
  } catch (error) {
    rmSync(partial, { force: true });
    throw error;
  }
  renameSync(partial, file);

  const digest = await sha256Of(file);
  writeFileSync(`${file}.sha256`, `${digest}  ${path.basename(file)}\n`, { mode: 0o600 });
  const tables = (await query(c, 'SHOW TABLES')).map((row) => row[0]);
  const migrations = Number((await query(c, 'SELECT COUNT(*) FROM __drizzle_migrations'))[0][0]);
  writeFileSync(
    `${base}.manifest.json`,
    `${JSON.stringify({ database: c.database, takenAt: new Date().toISOString(), file: path.basename(file), bytes: statSync(file).size, sha256: digest, tables, migrationsApplied: migrations, seconds: (Date.now() - started) / 1000 }, null, 2)}\n`,
    { mode: 0o600 },
  );
  console.log(`backup written: ${file}`);
  console.log(`  ${statSync(file).size} bytes, ${tables.length} tables, ${migrations} migrations, ${((Date.now() - started) / 1000).toFixed(1)} s`);
  console.log(`  sha256 ${digest}`);
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`backup FAILED: ${error.message}`);
    process.exit(1);
  });
}
