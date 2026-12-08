/**
 * Command line for the demo set (docs/demo-accounts.md):
 *
 *   pnpm demo:seed      pnpm demo:remove      pnpm demo:list
 *
 * Reads DATABASE_URL, PLATFORM_TIME_ZONE, NODE_ENV, WEB_ORIGIN and DEMO_SEED_PASSWORD from the
 * environment (the package script loads the root .env). Exits 1 with one line when it refuses.
 */
import { createDatabase } from '../../database/client.js';
import { DEFAULT_PLATFORM_TIME_ZONE, isValidTimeZone } from '../../domain/calendar.js';
import { DemoRefusedError, assertDemoAllowed, demoAccounts, demoPassword, removeDemoSet, seedDemoSet, type DemoAccount } from './demo-seed.js';
import { DEMO_PASSWORD_ENV } from './demo-set.js';

const print = (line = ''): void => void process.stdout.write(`${line}\n`);

function fail(message: string): never {
  process.stderr.write(`demo: ${message}\n`);
  process.exit(1);
}

function table(accounts: DemoAccount[]): void {
  const rows = accounts.map((account) => [
    account.email,
    account.scope === 'platform' ? `platform ${account.role}` : `company ${account.role}`,
    account.company ?? '-',
    account.canSignIn ? 'signs in' : account.status === 'active' ? 'refused: company suspended' : `refused: ${account.status}`,
  ]);
  const head = ['email', 'role', 'company', 'sign-in'];
  const widths = head.map((title, column) => Math.max(title.length, ...rows.map((row) => (row[column] as string).length)));
  const line = (cells: string[]): string => cells.map((cell, column) => cell.padEnd(widths[column] as number)).join('  ');
  print(line(head));
  for (const row of rows) print(line(row));
}

async function main(): Promise<void> {
  const command = process.argv[2];
  if (command !== 'seed' && command !== 'remove' && command !== 'list') fail('usage: demo seed | remove | list');
  if (command === 'list') {
    table(demoAccounts());
    return;
  }
  // First of all: never in production.
  assertDemoAllowed(process.env);
  const url = process.env['DATABASE_URL'];
  if (url === undefined || url === '') fail('DATABASE_URL is not set (copy .env.example to .env)');
  const timeZone = process.env['PLATFORM_TIME_ZONE'] ?? DEFAULT_PLATFORM_TIME_ZONE;
  if (!isValidTimeZone(timeZone)) fail('PLATFORM_TIME_ZONE is not a known time zone');
  const databaseName = decodeURIComponent(new URL(url).pathname.slice(1));
  const database = createDatabase(url, { poolSize: 2 });
  try {
    if (command === 'remove') {
      const report = await removeDemoSet(database.db);
      print(
        `Removed from ${databaseName}: ${report.companies} demo companies, ${report.users} users, ${report.subscriptions} subscriptions, ` +
          `${report.subscriptionEvents} history rows, ${report.auditRows} audit rows, ${report.sessions} sessions, ${report.catalogRows} demo catalog rows.`,
      );
      if (report.catalogKept.length > 0) {
        print(`Kept (used by data that is not demo data): product ${report.catalogKept.join(', ')}.`);
      }
      if (report.actorsCleared > 0) {
        print(`${report.actorsCleared} history rows of real companies named a demo staff member as the actor: the rows stay, the name is cleared.`);
      }
      return;
    }
    const password = demoPassword(process.env);
    const report = await seedDemoSet(database.db, { now: new Date(), timeZone, password });
    print(`Demo set written to ${databaseName} (time zone ${timeZone}): ${report.companies} companies, ${report.accounts.length} accounts, ${report.subscriptions} subscriptions.`);
    if (report.removed.companies > 0) print('The previous demo set was replaced: everything is back to its first state.');
    print(report.catalogCreated.length > 0 ? `Catalog created: ${report.catalogCreated.join('; ')}.` : 'Catalog: the existing products and plans were used as they are.');
    print(`Plans used: ${report.plans.small} (small), ${report.plans.large} (large), ${report.plans.seats} for the seats company (${report.plans.seatsState}${report.plans.seatsUsed === null ? '' : `, ${report.plans.seatsUsed} people`}).`);
    print();
    table(report.accounts);
    print();
    print(
      process.env[DEMO_PASSWORD_ENV] === undefined || process.env[DEMO_PASSWORD_ENV] === ''
        ? 'Password of every account: the documented demo password (docs/demo-accounts.md).'
        : `Password of every account: the value of ${DEMO_PASSWORD_ENV}.`,
    );
    print('Local trial only. Remove with: pnpm demo:remove');
  } finally {
    await database.close();
  }
}

try {
  await main();
} catch (error) {
  if (error instanceof DemoRefusedError) fail(error.message);
  const code = (error as { code?: string; cause?: { code?: string } }).cause?.code ?? (error as { code?: string }).code;
  if (code === 'ER_NO_SUCH_TABLE') fail('the database has no AXOR tables yet: run `pnpm db:migrate` first');
  if (code === 'ER_DUP_ENTRY') fail('a record that is NOT demo data already uses a demo email address or a demo catalog code; nothing was changed');
  throw error;
}
