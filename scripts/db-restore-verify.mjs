#!/usr/bin/env node
/**
 * Restores a backup into a SCRATCH database and verifies it (docs/runbooks/backup-restore.md).
 * A backup nobody has restored is a hope, not a backup: run this after every backup, or at least weekly.
 *
 *   DATABASE_URL=... node scripts/db-restore-verify.mjs --file=/var/backups/axor/axor_axor_<time>.sql.gz \
 *       [--target=axor_restore_check] [--compare-source] [--keep]
 *
 * It never touches the database named in DATABASE_URL except to read from it:
 *  1. checks the file against its .sha256;
 *  2. drops and recreates --target (default <db>_restore_check; refused if it equals the source);
 *  3. loads the dump into it;
 *  4. verifies: every table of the manifest is there, the migration count matches the manifest,
 *     and with --compare-source every table has the same row count and CHECKSUM TABLE as the
 *     source (meaningful only while nothing writes to the source, e.g. right after the backup
 *     on a quiet system or a stopped API);
 *  5. drops the scratch database unless --keep.
 * The database user needs CREATE/DROP on the target name. Exit code 0 only when every check passed.
 */
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import { clientArgs, connectionFrom, query, sha256Of } from './db-backup.mjs';

const option = (name) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const flag = (name) => process.argv.includes(`--${name}`);

async function main() {
  const c = connectionFrom(process.env.DATABASE_URL);
  const file = option('file');
  if (file === undefined || !existsSync(file)) throw new Error('--file=<backup .sql.gz> is required and must exist');
  const target = option('target') ?? `${c.database}_restore_check`;
  if (!/^[A-Za-z0-9_]+$/.test(target)) throw new Error('--target must be letters, digits and _ only');
  if (target === c.database) throw new Error('Refusing to restore over the source database');
  const started = Date.now();

  const shaFile = `${file}.sha256`;
  if (!existsSync(shaFile)) throw new Error(`Checksum file missing: ${shaFile}`);
  const expected = readFileSync(shaFile, 'utf8').trim().split(/\s+/)[0];
  const actual = await sha256Of(file);
  if (expected !== actual) throw new Error('Checksum mismatch: the backup file changed after it was written');
  console.log('1/4 checksum matches');

  await query(c, `DROP DATABASE IF EXISTS \`${target}\`; CREATE DATABASE \`${target}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`, '');
  const client = spawn('mariadb', [...clientArgs(c), target], {
    env: { ...process.env, MYSQL_PWD: c.password },
    stdio: ['pipe', 'ignore', 'pipe'],
  });
  let stderr = '';
  client.stderr.on('data', (chunk) => (stderr += chunk));
  const exit = new Promise((resolve, reject) => {
    client.on('error', reject);
    client.on('close', resolve);
  });
  await pipeline(createReadStream(file), createGunzip(), client.stdin);
  const code = await exit;
  if (code !== 0) throw new Error(`restore failed (mariadb exited with ${code}): ${stderr.trim()}`);
  const restoreSeconds = (Date.now() - started) / 1000;
  console.log(`2/4 restored into ${target} in ${restoreSeconds.toFixed(1)} s`);

  const problems = [];
  const restoredTables = (await query(c, 'SHOW TABLES', target)).map((row) => row[0]);
  const manifestFile = file.replace(/\.sql\.gz$/, '.manifest.json');
  if (existsSync(manifestFile)) {
    const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
    for (const table of manifest.tables) if (!restoredTables.includes(table)) problems.push(`table missing after restore: ${table}`);
    const migrations = Number((await query(c, 'SELECT COUNT(*) FROM __drizzle_migrations', target))[0][0]);
    if (migrations !== manifest.migrationsApplied) problems.push(`migrations: restored ${migrations}, manifest ${manifest.migrationsApplied}`);
    console.log(`3/4 ${restoredTables.length} tables, ${migrations} migrations (manifest: ${manifest.tables.length}, ${manifest.migrationsApplied})`);
  } else {
    console.log(`3/4 ${restoredTables.length} tables (no manifest next to the file, structure not compared)`);
    if (restoredTables.length === 0) problems.push('no tables after restore');
  }

  let rows = 0;
  for (const table of restoredTables) rows += Number((await query(c, `SELECT COUNT(*) FROM \`${table}\``, target))[0][0]);
  if (flag('compare-source')) {
    let same = 0;
    for (const table of restoredTables) {
      const [a, b] = await Promise.all([
        query(c, `SELECT COUNT(*) FROM \`${table}\`; CHECKSUM TABLE \`${table}\``),
        query(c, `SELECT COUNT(*) FROM \`${table}\`; CHECKSUM TABLE \`${table}\``, target),
      ]);
      const left = `${a[0][0]}/${a[1][1]}`;
      const right = `${b[0][0]}/${b[1][1]}`;
      if (left === right) same += 1;
      else problems.push(`${table}: source rows/checksum ${left}, restored ${right}`);
    }
    console.log(`4/4 compared with the source: ${same}/${restoredTables.length} tables identical (row count and CHECKSUM TABLE), ${rows} rows`);
  } else {
    console.log(`4/4 ${rows} rows restored (not compared with the source; pass --compare-source on a quiet system)`);
  }

  if (!flag('keep')) await query(c, `DROP DATABASE \`${target}\``, '');
  if (problems.length > 0) {
    for (const problem of problems) console.error(`  PROBLEM ${problem}`);
    throw new Error(`${problems.length} verification problem(s)`);
  }
  console.log(`restore verified: ${path.basename(file)} (${((Date.now() - started) / 1000).toFixed(1)} s in total)`);
}

main().catch((error) => {
  console.error(`restore verification FAILED: ${error.message}`);
  process.exit(1);
});
