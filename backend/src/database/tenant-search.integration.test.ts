import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../common/id.js';
import { loadEnv } from '../config/env.js';
import { requirePlatformScope } from '../domain/platform-scope.js';
import { truncateDomainTables } from '../test/db-helpers.js';
import { createDatabase } from './client.js';
import { runMigrations } from './migrate.js';
import { createTenantsAdminRepository } from './repositories/tenants-admin.repository.js';
import * as schema from './schema/index.js';

// Company search on a real MariaDB (axor_test): what the FULLTEXT index and the name index find
// (ADR-0035). The parsing rules themselves are in tenant-search.test.ts.
const env = loadEnv(process.env);
const database = createDatabase(env.DATABASE_URL);
const { db } = database;
const tenants = createTenantsAdminRepository(db);
const staff = requirePlatformScope({ kind: 'platform', userId: uuidv7(), role: 'support' }, 'platform:tenants:read');
const T0 = Date.parse('2026-11-01T10:00:00.000Z');

// Oldest first here; the list answers newest first.
const NAMES = [
  'Nile Pharma Co',
  'Nile Trading LLC',
  'Delta Pharma Group',
  'The Coffee House',
  'شركة النور للتجارة',
  'مؤسسة النور للمقاولات',
  "O'Brien & Sons Import-Export",
  'AB Motors',
  '100% Cotton_Store',
];

const search = async (text: string, status?: 'active' | 'suspended') =>
  (await tenants.list(staff, { search: text, limit: 50, offset: 0, ...(status !== undefined && { status }) })).items.map(
    (tenant) => tenant.name,
  );

beforeAll(async () => {
  expect(new URL(env.DATABASE_URL).pathname).toBe('/axor_test');
  await runMigrations(env.DATABASE_URL);
  await truncateDomainTables(db);
  await db.insert(schema.tenants).values(
    NAMES.map((name, i) => ({
      id: uuidv7(),
      name,
      status: name === 'Delta Pharma Group' ? ('suspended' as const) : ('active' as const),
      createdAt: new Date(T0 + i * 60_000),
    })),
  );
});

afterAll(async () => {
  await truncateDomainTables(db);
  await database.close();
});

describe('company search by word', () => {
  it('finds a word anywhere in the name, newest first', async () => {
    expect(await search('pharma')).toEqual(['Delta Pharma Group', 'Nile Pharma Co']);
    expect(await search('Nile')).toEqual(['Nile Trading LLC', 'Nile Pharma Co']);
  });

  it('matches the start of a word, in any letter case', async () => {
    expect(await search('PHAR')).toEqual(['Delta Pharma Group', 'Nile Pharma Co']);
    expect(await search('trad')).toEqual(['Nile Trading LLC']);
  });

  it('needs every word typed, in any order', async () => {
    expect(await search('pharma nile')).toEqual(['Nile Pharma Co']);
    expect(await search('nile motors')).toEqual([]);
  });

  it('does not match the middle of a word', async () => {
    expect(await search('harma')).toEqual([]);
  });

  it('works for Arabic names', async () => {
    expect(await search('النور')).toEqual(['مؤسسة النور للمقاولات', 'شركة النور للتجارة']);
    expect(await search('النور للتجارة')).toEqual(['شركة النور للتجارة']);
    expect(await search('للمقا')).toEqual(['مؤسسة النور للمقاولات']);
    // As people type them: no article, no hamza, ه for ة.
    expect(await search('نور')).toEqual(['مؤسسة النور للمقاولات', 'شركة النور للتجارة']);
    expect(await search('شركه تجاره')).toEqual(['شركة النور للتجارة']);
    expect(await search('مقاولات')).toEqual(['مؤسسة النور للمقاولات']);
    expect(await search('نور تجارة عقارات')).toEqual([]);
  });

  it('combines with the status filter', async () => {
    expect(await search('pharma', 'suspended')).toEqual(['Delta Pharma Group']);
    expect(await search('pharma', 'active')).toEqual(['Nile Pharma Co']);
  });

  it('still finds a name through its other words when one typed word is a stopword or too short', async () => {
    expect(await search('the coffee')).toEqual(['The Coffee House']);
    expect(await search('ab motors')).toEqual(['AB Motors']);
  });

  it('treats punctuation in the name and in the text as word breaks', async () => {
    expect(await search('brien')).toEqual(["O'Brien & Sons Import-Export"]);
    expect(await search('export')).toEqual(["O'Brien & Sons Import-Export"]);
    expect(await search("o'brien sons")).toEqual(["O'Brien & Sons Import-Export"]);
    expect(await search('+nile -pharma')).toEqual(['Nile Pharma Co']);
    expect(await search('"nile" (trading) @2 ~x <y >z *')).toEqual(['Nile Trading LLC']);
  });

  it('pages a search like any other list', async () => {
    const page = await tenants.list(staff, { search: 'nile', limit: 1, offset: 1 });
    expect(page.total).toBe(2);
    expect(page.items.map((tenant) => tenant.name)).toEqual(['Nile Pharma Co']);
  });
});

describe('company search with no searchable word: "name starts with"', () => {
  it('uses the start of the name for one or two letters and for stopwords', async () => {
    expect(await search('ab')).toEqual(['AB Motors']);
    expect(await search('n')).toEqual(['Nile Trading LLC', 'Nile Pharma Co']);
    expect(await search('the')).toEqual(['The Coffee House']);
    expect(await search('شر')).toEqual(['شركة النور للتجارة']);
  });

  it('searches for LIKE wildcards literally', async () => {
    expect(await search('%')).toEqual([]);
    expect(await search('_')).toEqual([]);
    expect(await search('10')).toEqual(['100% Cotton_Store']);
  });
});
