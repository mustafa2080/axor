import { drizzle } from 'drizzle-orm/mysql2';
import mysql, { type RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../../common/id.js';
import { loadEnv } from '../../config/env.js';
import { runMigrations } from '../../database/migrate.js';
import { createCompanyProfileRepository } from '../../database/repositories/company-profile.repository.js';
import { createSubscriptionsRepository } from '../../database/repositories/subscriptions.repository.js';
import { createSupportAdminRepository } from '../../database/repositories/support-admin.repository.js';
import { createSupportRepository } from '../../database/repositories/support.repository.js';
import * as schema from '../../database/schema/index.js';
import { requirePlatformScope } from '../../domain/platform-scope.js';
import { truncateDomainTables } from '../../test/db-helpers.js';
import { requireTenantScope } from '../authz/tenant-scope.js';

// The lists of ADR-0066 on a real volume: the statements the repositories send are captured and
// explained. Each must walk an index in its own order: no full scan, no sort.
const env = loadEnv(process.env);
const pool = mysql.createPool({ uri: env.DATABASE_URL, connectionLimit: 4, timezone: 'Z' });
const captured: Array<{ sql: string; params: unknown[] }> = [];
const db = drizzle({ client: pool, logger: { logQuery: (sql, params) => captured.push({ sql, params }) } });

const TENANTS = 200;
const TICKETS = 20_000;
const NOTICES = 6_000;
const BASE = Date.UTC(2026, 0, 1);
const STATUSES = ['open', 'answered', 'closed', 'closed', 'closed'] as const;
let tenantId = '';
let userId = '';
let ticketId = '';

async function insertAll<T>(rows: T[], insert: (part: T[]) => Promise<unknown>): Promise<void> {
  for (let i = 0; i < rows.length; i += 1000) await insert(rows.slice(i, i + 1000));
}

async function planOf(action: () => Promise<unknown>): Promise<RowDataPacket[]> {
  captured.length = 0;
  await action();
  const plans: RowDataPacket[] = [];
  for (const { sql, params } of captured.slice()) {
    const [rows] = await pool.query<RowDataPacket[]>(`EXPLAIN ${sql}`, params);
    plans.push(...rows);
  }
  return plans;
}

beforeAll(async () => {
  expect(new URL(env.DATABASE_URL).pathname).toBe('/axor_test');
  await runMigrations(env.DATABASE_URL);
  await truncateDomainTables(db);
  const tenants = Array.from({ length: TENANTS }, (_, i) => ({ id: uuidv7(), name: `c${i}` }));
  await db.insert(schema.tenants).values(tenants);
  const users = tenants.map((tenant, i) => ({ id: uuidv7(), email: `o${i}@s.test`, tenantId: tenant.id, tenantRole: 'owner' as const }));
  await db.insert(schema.users).values(users);
  const tickets = Array.from({ length: TICKETS }, (_, i) => ({
    id: uuidv7(),
    tenantId: tenants[i % TENANTS]!.id,
    openedBy: users[i % TENANTS]!.id,
    kind: 'question' as const,
    subject: `s${i}`,
    status: STATUSES[Math.floor(i / TENANTS) % STATUSES.length]!,
    lastMessageAt: new Date(BASE + i * 1000),
    lastMessageSide: 'company' as const,
  }));
  await insertAll(tickets, (part) => db.insert(schema.supportTickets).values(part));
  await insertAll(
    tickets.map((ticket) => ({ id: uuidv7(), ticketId: ticket.id, tenantId: ticket.tenantId, authorId: ticket.openedBy, side: 'company' as const, body: 'b', createdAt: ticket.lastMessageAt })),
    (part) => db.insert(schema.supportMessages).values(part),
  );
  await insertAll(
    Array.from({ length: NOTICES }, (_, i) => ({ id: uuidv7(), tenantId: i % 3 === 0 ? null : tenants[i % TENANTS]!.id, level: 'info' as const, title: 't', body: 'b', createdBy: users[0]!.id, createdAt: new Date(BASE + i * 1000) })),
    (part) => db.insert(schema.announcements).values(part),
  );
  // Two systems, one of them with three customers only: the case a list by date alone reads slowly.
  for (const [code, every] of [['common', 1], ['rare', 70]] as const) {
    const productId = uuidv7();
    const planId = uuidv7();
    await db.insert(schema.products).values({ id: productId, code, name: code });
    await db.insert(schema.plans).values({ id: planId, productId, code: 'basic' });
    await db.insert(schema.subscriptions).values(
      tenants.filter((_, i) => i % every === 0).map((tenant, i) => ({ id: uuidv7(), tenantId: tenant.id, productId, planId, status: 'active' as const, currentPeriodEnd: new Date(Date.now() + ((i % 40) + 0.5) * 86_400_000), createdAt: new Date(BASE + i * 1000) })),
    );
  }
  await insertAll(
    Array.from({ length: TICKETS }, (_, i) => ({ id: uuidv7(), tenantId: tenants[i % 10]!.id, action: 'auth.login', createdAt: new Date(BASE + i * 1000) })),
    (part) => db.insert(schema.auditLogs).values(part),
  );
  await pool.query('ANALYZE TABLE tenants, users, subscriptions, audit_logs, support_tickets, support_messages, announcements');
  tenantId = tenants[7]!.id;
  userId = users[7]!.id;
  ticketId = tickets[7]!.id;
}, 120_000);

afterAll(async () => {
  await truncateDomainTables(db);
  await pool.end();
});

describe('request and notice lists are read in index order', () => {
  const scope = () => requireTenantScope({ kind: 'tenant', userId, tenantId, role: 'owner' });
  const staff = () => requirePlatformScope({ kind: 'platform', userId, role: 'owner' }, 'platform:support:manage');
  const after = { at: new Date(BASE + 10_000_000), id: uuidv7() };
  const company = createSupportRepository(db);
  const admin = createSupportAdminRepository(db);
  const trail = createCompanyProfileRepository(db);
  const cases: Array<[string, () => Promise<unknown>]> = [
    ['company list', () => company.list(scope(), { limit: 20 })],
    ['company list, one status, second page', () => company.list(scope(), { limit: 20, status: 'closed', after })],
    ['company request with messages', () => company.get(scope(), ticketId)],
    ['notifications', () => company.notifications(scope())],
    ['staff queue', () => admin.listTickets(staff(), { limit: 20, status: 'open' })],
    ['staff queue, second page', () => admin.listTickets(staff(), { limit: 20, status: 'open', after })],
    ['staff list, all, second page', () => admin.listTickets(staff(), { limit: 20, after })],
    ['staff list, one kind', () => admin.listTickets(staff(), { limit: 20, kind: 'question' })],
    ['company list, search', () => company.list(scope(), { limit: 20, search: 's7' })],
    ['company trail, days', () => trail.listOwnAudit(scope(), { limit: 20, since: after.at, until: new Date(after.at.getTime() + 1000) })],
    ['staff notices', () => admin.listAnnouncements(staff(), { limit: 20 })],
  ];

  it.each(cases)('%s', async (_name, action) => {
    const plans = await planOf(action);
    expect(plans.length).toBeGreaterThan(0);
    for (const row of plans) {
      const seen = JSON.stringify(row);
      expect(row['type'], seen).not.toBe('ALL');
      expect(row['key'], seen).not.toBeNull();
      expect(String(row['Extra'] ?? ''), seen).not.toMatch(/filesort|temporary/i);
    }
  });

  // A search sorts what it matched, so the rule for it is: each half starts from a word index.
  it('staff search starts from the word indexes, never from the whole table', async () => {
    const plans = await planOf(async () => {
      const found = await admin.listTickets(staff(), { limit: 20, search: 's19999' });
      expect(found.map((ticket) => ticket.subject)).toEqual(['s19999']);
    });
    expect(plans.filter((row) => row['type'] === 'fulltext').map((row) => row['key']).sort()).toEqual(['support_tickets_subject_ft', 'tenants_name_ft']);
    for (const row of plans) expect(row['type'], JSON.stringify(row)).not.toBe('ALL');
  });

  it('the subscriptions of one system come from its own index', async () => {
    const plans = await planOf(() => createSubscriptionsRepository(db).adminList({ limit: 20, offset: 0, productCode: 'rare' }));
    expect(plans.filter((row) => row['table'] === 'subscriptions' && row['key'] === 'subscriptions_product_created_idx')).toHaveLength(1);
    for (const row of plans) expect(String(row['Extra'] ?? ''), JSON.stringify(row)).not.toMatch(/filesort/i);
  });

  it('the staff bell reads both halves from an index, newest first, with no sort', async () => {
    const plans = await planOf(async () => expect((await admin.notifications(staff())).length).toBe(20));
    expect(plans.find((row) => row['table'] === 'support_tickets')?.['key']).toBe('support_tickets_status_last_idx');
    expect(plans.find((row) => row['table'] === 'subscriptions')?.['key']).toBe('subscriptions_period_end_idx');
    for (const row of plans) expect(String(row['Extra'] ?? ''), JSON.stringify(row)).not.toMatch(/filesort|temporary/i);
  });

  it('the waiting count reads the status index only', async () => {
    const [row] = await planOf(() => admin.countWaiting(staff()));
    expect(row?.['key']).toMatch(/^support_tickets_status_last_idx$/);
    expect(String(row?.['Extra'])).toMatch(/Using index/);
  });
});
