import path from 'node:path';
import { existsSync } from 'node:fs';

// Tests must NEVER touch development data: always target the dedicated test database.
const rootEnv = path.resolve(import.meta.dirname, '../../../.env');
if (existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
}

process.env['NODE_ENV'] = 'test';
// Tests never use the developer's real secret.
process.env['JWT_ACCESS_SECRET'] = 'test-only-access-secret-not-used-anywhere-else-0123456789';

// Integration tests change rows directly in the database, behind the API's back, and read the
// dashboard straight after. The dashboard cache (ADR-0053) is therefore off unless a test turns it
// on for itself; it has its own tests (short-cache.test.ts and the cache block in
// dashboard-admin.integration.test.ts). Forced, not defaulted: `.env.example` ships 5000, so a
// developer's copied `.env` used to leave the cache on and fail those tests.
process.env['DASHBOARD_CACHE_TTL_MS'] = '0';

const url = process.env['DATABASE_URL'];
if (url !== undefined && url !== '') {
  const parsed = new URL(url);
  parsed.pathname = '/axor_test';
  process.env['DATABASE_URL'] = parsed.toString();
}
