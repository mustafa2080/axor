import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { clientArgs, connectionFrom } from './db-backup.mjs';

test('connectionFrom reads the parts of DATABASE_URL and decodes them', () => {
  const c = connectionFrom('mysql://app%40x:p%2Fw@db.internal/axor_prod');
  assert.deepEqual(c, { host: 'db.internal', port: '3306', user: 'app@x', password: 'p/w', database: 'axor_prod' });
});

test('connectionFrom refuses a missing URL and a database name that could break out of quoting', () => {
  assert.throws(() => connectionFrom(undefined));
  assert.throws(() => connectionFrom(''));
  assert.throws(() => connectionFrom('mysql://u:p@h/ax`or'));
  assert.throws(() => connectionFrom('mysql://u:p@h/'));
});

test('the password is never part of the command line', () => {
  const c = connectionFrom('mysql://u:super-secret-value@h:3307/axor');
  assert.ok(!clientArgs(c).join(' ').includes('super-secret-value'));
  assert.ok(clientArgs(c).includes('--port=3307'));
});

test('run as a command it does the work, and never ends as a success without a backup', () => {
  const script = fileURLToPath(new URL('./db-backup.mjs', import.meta.url));
  const run = spawnSync(process.execPath, [script], { env: { ...process.env, DATABASE_URL: '' }, encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /backup FAILED: DATABASE_URL is not set/);
});
