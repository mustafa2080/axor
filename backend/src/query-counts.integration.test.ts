import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { uuidv7 } from './common/id.js';
import { loadEnv } from './config/env.js';
import { createDatabase } from './database/client.js';
import { runMigrations } from './database/migrate.js';
import { createAuditAdminRepository } from './database/repositories/audit-admin.repository.js';
import { createCatalogAdminRepository } from './database/repositories/catalog-admin.repository.js';
import { createCatalogRepository } from './database/repositories/catalog.repository.js';
import { createCompanyProfileRepository } from './database/repositories/company-profile.repository.js';
import { createDashboardAdminRepository } from './database/repositories/dashboard-admin.repository.js';
import { createMembersRepository } from './database/repositories/members.repository.js';
import { createSupportRepository } from './database/repositories/support.repository.js';
import { createSupportAdminRepository } from './database/repositories/support-admin.repository.js';
import { createOverviewAdminRepository } from './database/repositories/overview-admin.repository.js';
import { createPlatformUsersAdminRepository } from './database/repositories/platform-users-admin.repository.js';
import { createSystemLinksRepository } from './database/repositories/system-links.repository.js';
import { createSiteSettingsRepository } from './database/repositories/site-settings.repository.js';
import { createSubscriptionsRepository } from './database/repositories/subscriptions.repository.js';
import { createTenantsAdminRepository } from './database/repositories/tenants-admin.repository.js';
import * as schema from './database/schema/index.js';
import { createAccessTokenService } from './modules/auth/access-token.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { createConsoleMailer, type MailMessage } from './modules/auth/mailer.js';
import { hashPassword } from './modules/auth/password.js';
import { createMediaStore } from './modules/media/media-store.js';
import { INVENTORY } from './modules/route-inventory.js';
import { signRequest } from './modules/systems/request-signature.js';
import { truncateDomainTables } from './test/db-helpers.js';

// Query-count guard over the WHOLE API (round 6, ADR-0056). The repository-level guard in
// database/query-plans.integration.test.ts covers the methods someone remembered to list; this one
// walks the route inventory, so a route nobody listed cannot escape it. Three guarantees:
//
//  1. Every route in the inventory is called here, successfully (2xx), through the real HTTP stack
//     on a real MariaDB, and the SQL statements it sends are counted (authentication, transaction
//     control and the audit write included). A new route without an entry below fails.
//  2. N+1: every GET is called twice, on a small dataset and after the dataset has grown (more
//     companies, members, subscriptions, events, audit rows, sessions, staff, products). The count
//     must be IDENTICAL, and for every list the second answer must really hold more rows, so "the
//     count did not grow" cannot be true by accident.
//  3. The counts are pinned in docs/performance/query-counts.md. A change that makes any route
//     send one more (or one less) statement fails until the table is regenerated on purpose:
//       UPDATE_QUERY_COUNTS=1 flock <lock> pnpm --filter backend exec vitest run src/query-counts.integration.test.ts
//
// The caches are OFF here (public cache and dashboard cache), so the numbers are the uncached cost.
// The readiness probe pings through the pool, not through Drizzle, so it shows 0.
const env = loadEnv({
  ...process.env,
  AUTH_EMAIL_ENABLED: 'true',
  PUBLIC_CACHE_TTL_MS: '0',
  PUBLIC_CACHE_STALE_IF_ERROR_MS: '0',
  DASHBOARD_CACHE_TTL_MS: '0',
  // One linked system (ADR-0063), test values only. STARK here: the main company's CAPRINA
  // subscription is started and canceled by the subscription routes measured before it.
  LINKED_SYSTEMS: 'stark',
  SYSTEM_STARK_URL: 'http://localhost:8000',
  SYSTEM_STARK_SECRET: 'query-counts-test-secret-0123456789abcdef',
});
const systemSecret = 'query-counts-test-secret-0123456789abcdef';
let statements = 0;
const database = createDatabase(env.DATABASE_URL, { onQuery: () => (statements += 1) });
const { db } = database;

const DOC = path.resolve(import.meta.dirname, '../../docs/performance/query-counts.md');
const BEGIN = '<!-- query-counts:begin -->';
const END = '<!-- query-counts:end -->';
const ORIGIN = new URL(env.WEB_ORIGIN).origin;
const PASSWORD = 'correct horse battery staple 42';
const NEW_PASSWORD = 'another long passphrase for tests 77';
const DAY_MS = 86_400_000;
const GROWTH_COMPANIES = 60;

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
type Caller =
  | 'tenantOwner'
  | 'tenantAdmin'
  | 'tenantMember'
  | 'platformOwner'
  | 'changer'
  | 'resetter'
  | 'verifier'
  | 'revoker';
const CALLERS: Caller[] = ['tenantOwner', 'tenantAdmin', 'tenantMember', 'platformOwner', 'changer', 'resetter', 'verifier', 'revoker'];
// Uploaded site images (ADR-0060) live in a temp folder; one is saved before the reads are measured.
const media = createMediaStore(mkdtempSync(path.join(tmpdir(), 'axor-query-counts-media-')));
let image: Buffer;
let uploadedUrl = '';
let deletableId = '';

const emailOf = (caller: Caller) => `${caller.toLowerCase()}@query-counts.test`;

interface Request {
  /** null: no credentials. */
  as: Caller | null;
  url: string;
  payload?: unknown;
  /** Body type when the payload is not JSON (the image upload, ADR-0060). */
  contentType?: string;
  /** Send the caller's refresh cookie (refresh, logout, sessions). */
  cookie?: boolean;
  /** Extra headers (the linked-system signature, ADR-0063). */
  headers?: Record<string, string>;
}
interface Spec {
  /** Async when it must prepare something first; what it sends is not counted. */
  request: () => Request | Promise<Request>;
  /** For lists: how many rows the answer holds. Must be larger after the dataset has grown. */
  rows?: (body: string) => number;
}

const data = (body: string): unknown => (JSON.parse(body) as { data: unknown }).data;
const listLength = (body: string): number => (data(body) as unknown[]).length;
const csvRows = (body: string): number => body.split('\r\n').filter((line) => line !== '').length - 1;

// Ids filled by the seed.
const ids = {
  tenant: '',
  otherTenant: '',
  suspendTenant: '',
  member: '',
  staff: '',
  stark: '',
  activity: '',
  basicPlan: '',
  trialingSub: '',
  activeSub: '',
  cancelSub: '',
  ticket: '',
  otherTicket: '',
};
const created = { productId: '', activityId: '', planId: '', staffId: '', tenantId: '', invitation: '', announcementId: '' };
const invitedId = async (): Promise<string> => {
  const [row] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, 'invited@query-counts.test'));
  return row?.id ?? '';
};
/** Requests with messages, and notices, for the lists that show them. */
async function addTickets(tenantId: string, howMany: number, status: 'open' | 'answered'): Promise<string[]> {
  const [author] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.tenantId, tenantId)).limit(1);
  const rows = Array.from({ length: howMany }, (_, index) => ({
    id: uuidv7(),
    tenantId,
    openedBy: author?.id ?? '',
    kind: 'question' as const,
    subject: `Request ${index}`,
    status,
    lastMessageAt: new Date(Date.now() - index * 1000),
    lastMessageSide: 'company' as const,
  }));
  await db.insert(schema.supportTickets).values(rows);
  await db.insert(schema.supportMessages).values(
    rows.map((row) => ({ id: uuidv7(), ticketId: row.id, tenantId, authorId: row.openedBy, side: 'company' as const, body: 'Hello', createdAt: new Date() })),
  );
  await db.insert(schema.announcements).values(
    Array.from({ length: howMany }, (_, index) => ({
      id: uuidv7(),
      tenantId: index % 2 === 0 ? null : tenantId,
      level: 'info' as const,
      title: `Notice ${index}`,
      body: 'Text',
      createdBy: author?.id ?? '',
      createdAt: new Date(),
    })),
  );
  return rows.map((row) => row.id);
}
const outbox: MailMessage[] = [];
const tokenOf = (message: MailMessage | undefined) =>
  new URL((message?.link ?? '').replace('#/', '/')).searchParams.get('token') ?? '';
const lastMail = (template: MailMessage['template']) => tokenOf(outbox.filter((m) => m.template === template).at(-1));

const tokens = new Map<Caller, string>();
const cookies = new Map<Caller, string>();
const services: Array<ReturnType<typeof createAuthService>> = [];
let app: ReturnType<typeof buildApp>;
let auth: ReturnType<typeof createAuthService>;
let passwordHash: string;
let requestNumber = 0;

const month = new Intl.DateTimeFormat('en-CA', { timeZone: env.PLATFORM_TIME_ZONE, year: 'numeric', month: '2-digit' });
const day = new Intl.DateTimeFormat('en-CA', { timeZone: env.PLATFORM_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
/** Every seeded end date is five days from now, so one calendar day (and its month) holds them all. */
const endsAt = new Date(Date.now() + 5 * DAY_MS);

const version = { priceMinor: 150_000, currency: 'EGP', billingPeriod: 'monthly', trialDays: 14, limits: { users: 500 }, features: { api: true } };

// One entry per route of the inventory. Reads first; the writes run once, in this order, after
// both read passes (some of them depend on an earlier one).
const SPECS: Record<string, Spec> = {
  'GET /api/v1/health': { request: () => ({ as: null, url: '/health' }) },
  'GET /api/v1/health/ready': { request: () => ({ as: null, url: '/health/ready' }) },
  'GET /api/v1/catalog/products': { request: () => ({ as: null, url: '/catalog/products' }), rows: listLength },
  'GET /api/v1/catalog/products/:productCode/plans': {
    request: () => ({ as: null, url: '/catalog/products/stark/plans' }),
    rows: listLength,
  },
  'GET /api/v1/auth/me': { request: () => ({ as: 'tenantOwner', url: '/auth/me' }) },
  'GET /api/v1/auth/sessions': { request: () => ({ as: 'tenantOwner', url: '/auth/sessions', cookie: true }), rows: listLength },
  'GET /api/v1/site/home': { request: () => ({ as: null, url: '/site/home' }) },
  // Files, not the database (ADR-0060): the read touches no table.
  'GET /api/v1/media/:name': { request: () => ({ as: null, url: uploadedUrl.replace('/api/v1', '') }) },
  'GET /api/v1/admin/media': { request: () => ({ as: 'platformOwner', url: '/admin/media' }) },
  'DELETE /api/v1/admin/media/:id': { request: () => ({ as: 'platformOwner', url: `/admin/media/${deletableId}` }) },
  'POST /api/v1/admin/media': { request: () => ({ as: 'platformOwner', url: '/admin/media', payload: image, contentType: 'image/jpeg' }) },
  'GET /api/v1/site/pages/:key': { request: () => ({ as: null, url: '/site/pages/faq' }) },
  'GET /api/v1/admin/site/home': { request: () => ({ as: 'platformOwner', url: '/admin/site/home' }) },
  'GET /api/v1/admin/site/pages/:key': { request: () => ({ as: 'platformOwner', url: '/admin/site/pages/faq' }) },
  'GET /api/v1/subscriptions': { request: () => ({ as: 'tenantOwner', url: '/subscriptions' }), rows: listLength },
  'GET /api/v1/admin/subscriptions': { request: () => ({ as: 'platformOwner', url: '/admin/subscriptions?limit=100' }), rows: listLength },
  'GET /api/v1/admin/catalog': { request: () => ({ as: 'platformOwner', url: '/admin/catalog?limit=100' }), rows: listLength },
  'GET /api/v1/admin/audit-logs': { request: () => ({ as: 'platformOwner', url: '/admin/audit-logs?limit=100' }), rows: listLength },
  'GET /api/v1/members': { request: () => ({ as: 'tenantOwner', url: '/members?limit=100' }), rows: listLength },
  'GET /api/v1/members/usage': { request: () => ({ as: 'tenantOwner', url: '/members/usage' }) },
  'GET /api/v1/admin/tenants': { request: () => ({ as: 'platformOwner', url: '/admin/tenants?limit=100&sort=renewal' }), rows: listLength },
  'GET /api/v1/admin/overview': { request: () => ({ as: 'platformOwner', url: '/admin/overview' }) },
  'GET /api/v1/company/profile': { request: () => ({ as: 'tenantOwner', url: '/company/profile' }) },
  'GET /api/v1/company/audit-logs': { request: () => ({ as: 'tenantOwner', url: '/company/audit-logs?limit=100' }), rows: listLength },
  'GET /api/v1/admin/dashboard': { request: () => ({ as: 'platformOwner', url: '/admin/dashboard' }) },
  'GET /api/v1/admin/renewals': {
    request: () => ({ as: 'platformOwner', url: '/admin/renewals?within=all&includeOverdue=true&limit=100&productCode=stark' }),
    rows: listLength,
  },
  'GET /api/v1/admin/renewals/calendar': {
    request: () => ({ as: 'platformOwner', url: `/admin/renewals/calendar?month=${month.format(endsAt)}` }),
    rows: (body) => (data(body) as { total: number }).total,
  },
  'GET /api/v1/admin/renewals/calendar/day': {
    request: () => ({ as: 'platformOwner', url: `/admin/renewals/calendar/day?date=${day.format(endsAt)}` }),
    rows: (body) => (data(body) as { items: unknown[] }).items.length,
  },
  'GET /api/v1/admin/renewals/forecast': {
    request: () => ({ as: 'platformOwner', url: '/admin/renewals/forecast' }),
    rows: (body) => {
      const totals = (data(body) as { totals: { trial: { count: number }; paid: { count: number } } }).totals;
      return totals.trial.count + totals.paid.count;
    },
  },
  'GET /api/v1/admin/search': {
    request: () => ({ as: 'platformOwner', url: '/admin/search?q=grown' }),
    rows: (body) => {
      const found = data(body) as { companies: unknown[]; users: unknown[] };
      return found.companies.length + found.users.length + 1;
    },
  },
  'GET /api/v1/admin/tenants/:id': { request: () => ({ as: 'platformOwner', url: `/admin/tenants/${ids.tenant}` }) },
  'GET /api/v1/admin/tenants/:id/members': {
    request: () => ({ as: 'platformOwner', url: `/admin/tenants/${ids.tenant}/members?limit=100` }),
    rows: listLength,
  },
  'GET /api/v1/admin/tenants/:id/events': {
    request: () => ({ as: 'platformOwner', url: `/admin/tenants/${ids.tenant}/events?limit=100` }),
    rows: listLength,
  },
  'GET /api/v1/admin/permissions': { request: () => ({ as: 'platformOwner', url: '/admin/permissions' }) },
  'GET /api/v1/admin/settings': { request: () => ({ as: 'platformOwner', url: '/admin/settings' }) },
  'GET /api/v1/admin/exports/companies.csv': { request: () => ({ as: 'platformOwner', url: '/admin/exports/companies.csv' }), rows: csvRows },
  'GET /api/v1/admin/exports/renewals.csv': {
    request: () => ({ as: 'platformOwner', url: '/admin/exports/renewals.csv?within=all&includeOverdue=true' }),
    rows: csvRows,
  },
  'GET /api/v1/company/tickets': { request: () => ({ as: 'tenantOwner', url: '/company/tickets?limit=100' }), rows: listLength },
  'GET /api/v1/company/tickets/:id': {
    request: () => ({ as: 'tenantOwner', url: `/company/tickets/${ids.ticket}` }),
    rows: (body) => (data(body) as { messages: unknown[] }).messages.length,
  },
  'GET /api/v1/company/notifications': { request: () => ({ as: 'tenantOwner', url: '/company/notifications' }), rows: listLength },
  'GET /api/v1/admin/tickets': { request: () => ({ as: 'platformOwner', url: '/admin/tickets?limit=100' }), rows: listLength },
  'GET /api/v1/admin/tickets/waiting': { request: () => ({ as: 'platformOwner', url: '/admin/tickets/waiting' }) },
  'GET /api/v1/admin/notifications': { request: () => ({ as: 'platformOwner', url: '/admin/notifications' }), rows: listLength },
  'GET /api/v1/admin/tickets/:id': {
    request: () => ({ as: 'platformOwner', url: `/admin/tickets/${ids.ticket}` }),
    rows: (body) => (data(body) as { messages: unknown[] }).messages.length,
  },
  'GET /api/v1/admin/announcements': { request: () => ({ as: 'platformOwner', url: '/admin/announcements?limit=100' }), rows: listLength },
  'GET /api/v1/admin/platform-users': { request: () => ({ as: 'platformOwner', url: '/admin/platform-users' }), rows: listLength },

  // Writes, in running order.
  'POST /api/v1/auth/register': {
    request: () => ({ as: null, url: '/auth/register', payload: { companyName: 'Registered Co', email: 'new-owner@query-counts.test', password: PASSWORD } }),
  },
  'POST /api/v1/auth/login': { request: () => ({ as: null, url: '/auth/login', payload: { email: emailOf('tenantMember'), password: PASSWORD } }) },
  'POST /api/v1/auth/refresh': { request: () => ({ as: null, url: '/auth/refresh', cookie: true }) },
  'PATCH /api/v1/auth/me': { request: () => ({ as: 'tenantOwner', url: '/auth/me', payload: { fullName: 'Mona Adel' } }) },
  'POST /api/v1/auth/sessions/revoke-others': { request: () => ({ as: 'revoker', url: '/auth/sessions/revoke-others', cookie: true, payload: {} }) },
  'POST /api/v1/auth/change-password': {
    request: () => ({ as: 'changer', url: '/auth/change-password', payload: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD } }),
  },
  'POST /api/v1/auth/password-reset/request': { request: () => ({ as: null, url: '/auth/password-reset/request', payload: { email: emailOf('resetter') } }) },
  'POST /api/v1/auth/password-reset/confirm': {
    request: () => ({ as: null, url: '/auth/password-reset/confirm', payload: { token: lastMail('password_reset'), newPassword: NEW_PASSWORD } }),
  },
  'POST /api/v1/auth/email-verification/request': { request: () => ({ as: 'verifier', url: '/auth/email-verification/request', payload: {} }) },
  'POST /api/v1/auth/email-verification/confirm': {
    request: () => ({ as: null, url: '/auth/email-verification/confirm', payload: { token: lastMail('email_verify') } }),
  },
  'POST /api/v1/auth/logout': { request: () => ({ as: null, url: '/auth/logout', cookie: true, payload: {} }) },
  'PUT /api/v1/admin/site/home': { request: () => ({ as: 'platformOwner', url: '/admin/site/home', payload: { expectedVersion: 0, content: null } }) },
  'PUT /api/v1/admin/site/pages/:key': {
    request: () => ({
      as: 'platformOwner',
      url: '/admin/site/pages/faq',
      payload: { expectedVersion: 0, content: { title: 'Questions', items: [{ question: 'How?', answer: ['Like this.'] }] } },
    }),
  },
  'POST /api/v1/subscriptions/trial': { request: () => ({ as: 'tenantOwner', url: '/subscriptions/trial', payload: { productCode: 'caprina', planCode: 'basic' } }) },
  'POST /api/v1/subscriptions/:productCode/cancel': { request: () => ({ as: 'tenantOwner', url: '/subscriptions/caprina/cancel', payload: {} }) },
  'POST /api/v1/admin/subscriptions/:id/extend-trial': {
    request: () => ({ as: 'platformOwner', url: `/admin/subscriptions/${ids.trialingSub}/extend-trial`, payload: { days: 7 } }),
  },
  'POST /api/v1/admin/subscriptions/:id/activate': {
    request: () => ({
      as: 'platformOwner',
      url: `/admin/subscriptions/${ids.trialingSub}/activate`,
      payload: { currentPeriodEnd: new Date(Date.now() + 40 * DAY_MS).toISOString() },
    }),
  },
  'POST /api/v1/admin/subscriptions/:id/renew': { request: () => ({ as: 'platformOwner', url: `/admin/subscriptions/${ids.activeSub}/renew`, payload: { days: 30 } }) },
  'POST /api/v1/admin/subscriptions/:id/change-plan': {
    request: () => ({ as: 'platformOwner', url: `/admin/subscriptions/${ids.activeSub}/change-plan`, payload: { planCode: 'pro' } }),
  },
  'POST /api/v1/admin/subscriptions/:id/cancel': { request: () => ({ as: 'platformOwner', url: `/admin/subscriptions/${ids.cancelSub}/cancel`, payload: {} }) },
  'POST /api/v1/admin/catalog/products': { request: () => ({ as: 'platformOwner', url: '/admin/catalog/products', payload: { code: 'fresh', name: 'Fresh product' } }) },
  'PATCH /api/v1/admin/catalog/products/:id': {
    request: () => ({ as: 'platformOwner', url: `/admin/catalog/products/${created.productId}`, payload: { name: 'Fresh product 2' } }),
  },
  'POST /api/v1/admin/catalog/products/:id/activities': {
    request: () => ({ as: 'platformOwner', url: `/admin/catalog/products/${created.productId}/activities`, payload: { code: 'retail', name: 'Retail' } }),
  },
  'PATCH /api/v1/admin/catalog/activities/:id': {
    request: () => ({ as: 'platformOwner', url: `/admin/catalog/activities/${created.activityId}`, payload: { name: 'Retail 2' } }),
  },
  'POST /api/v1/admin/catalog/products/:id/plans': {
    request: () => ({ as: 'platformOwner', url: `/admin/catalog/products/${created.productId}/plans`, payload: { code: 'starter', version } }),
  },
  'POST /api/v1/admin/catalog/plans/:id/versions': {
    request: () => ({ as: 'platformOwner', url: `/admin/catalog/plans/${created.planId}/versions`, payload: { ...version, priceMinor: 175_000 } }),
  },
  'PATCH /api/v1/admin/catalog/plans/:id': {
    request: () => ({ as: 'platformOwner', url: `/admin/catalog/plans/${created.planId}`, payload: { status: 'archived' } }),
  },
  'POST /api/v1/members/invitations': {
    request: () => ({ as: 'tenantOwner', url: '/members/invitations', payload: { email: 'invited@query-counts.test', role: 'member' } }),
  },
  'POST /api/v1/members/:id/invitation': { request: async () => ({ as: 'tenantOwner', url: `/members/${await invitedId()}/invitation`, payload: {} }) },
  'DELETE /api/v1/members/:id/invitation': { request: async () => ({ as: 'tenantOwner', url: `/members/${await invitedId()}/invitation` }) },
  'POST /api/v1/admin/tenants': {
    request: () => ({ as: 'platformOwner', url: '/admin/tenants', payload: { companyName: 'Set up by staff', ownerEmail: 'invited-owner@query-counts.test' } }),
  },
  'POST /api/v1/admin/tenants/:id/owner-invitation': {
    request: () => ({ as: 'platformOwner', url: `/admin/tenants/${created.tenantId}/owner-invitation`, payload: {} }),
  },
  'POST /api/v1/auth/invitation/preview': { request: () => ({ as: null, url: '/auth/invitation/preview', payload: { token: created.invitation } }) },
  'POST /api/v1/auth/invitation/accept': {
    request: () => ({ as: null, url: '/auth/invitation/accept', payload: { token: created.invitation, password: PASSWORD, fullName: 'Invited Owner' } }),
  },
  'POST /api/v1/company/tickets': {
    request: () => ({ as: 'tenantOwner', url: '/company/tickets', payload: { kind: 'question', subject: 'A question', message: 'How do I add a branch?' } }),
  },
  'POST /api/v1/company/tickets/:id/messages': {
    request: () => ({ as: 'tenantOwner', url: `/company/tickets/${ids.ticket}/messages`, payload: { message: 'One more thing.' } }),
  },
  'POST /api/v1/admin/tickets/:id/messages': {
    request: () => ({ as: 'platformOwner', url: `/admin/tickets/${ids.ticket}/messages`, payload: { message: 'Here is how.' } }),
  },
  'POST /api/v1/company/tickets/:id/close': { request: () => ({ as: 'tenantOwner', url: `/company/tickets/${ids.ticket}/close`, payload: {} }) },
  'POST /api/v1/admin/tickets/:id/close': { request: () => ({ as: 'platformOwner', url: `/admin/tickets/${ids.otherTicket}/close`, payload: {} }) },
  'POST /api/v1/company/notifications/seen': { request: () => ({ as: 'tenantOwner', url: '/company/notifications/seen', payload: { until: new Date().toISOString() } }) },
  'POST /api/v1/admin/notifications/seen': { request: () => ({ as: 'platformOwner', url: '/admin/notifications/seen', payload: { until: new Date().toISOString() } }) },
  'POST /api/v1/admin/announcements': {
    request: () => ({ as: 'platformOwner', url: '/admin/announcements', payload: { level: 'info', title: 'Maintenance', body: 'Tonight at ten.', days: 2 } }),
  },
  'PATCH /api/v1/admin/announcements/:id': {
    request: () => ({ as: 'platformOwner', url: `/admin/announcements/${created.announcementId}`, payload: { title: 'Maintenance tonight' } }),
  },
  'POST /api/v1/admin/announcements/:id/end': {
    request: () => ({ as: 'platformOwner', url: `/admin/announcements/${created.announcementId}/end`, payload: {} }),
  },
  'DELETE /api/v1/admin/announcements/:id': { request: () => ({ as: 'platformOwner', url: `/admin/announcements/${created.announcementId}` }) },
  'POST /api/v1/admin/tenants/:id/subscriptions': {
    request: () => ({
      as: 'platformOwner',
      url: `/admin/tenants/${created.tenantId}/subscriptions`,
      payload: { productCode: 'stark', planCode: 'basic', kind: 'paid', days: 30 },
    }),
  },
  'PATCH /api/v1/members/:id/role': { request: () => ({ as: 'tenantOwner', url: `/members/${ids.member}/role`, payload: { role: 'read_only' } }) },
  'POST /api/v1/members/:id/disable': { request: () => ({ as: 'tenantOwner', url: `/members/${ids.member}/disable`, payload: {} }) },
  'POST /api/v1/members/:id/enable': { request: () => ({ as: 'tenantOwner', url: `/members/${ids.member}/enable`, payload: {} }) },
  'GET /api/v1/company/systems': { request: () => ({ as: 'tenantOwner', url: '/company/systems' }) },
  'POST /api/v1/company/systems/:code/sign-in': { request: () => ({ as: 'tenantOwner', url: '/company/systems/stark/sign-in' }) },
  'POST /api/v1/integrations/:code/sign-in/exchange': {
    request: async () => {
      const issued = await app.inject({
        method: 'POST',
        url: '/api/v1/company/systems/stark/sign-in',
        remoteAddress: '10.31.0.1',
        headers: { authorization: `Bearer ${tokens.get('tenantAdmin') ?? ''}` },
      });
      const payload = JSON.stringify({ code: issued.json<{ data: { code: string } }>().data.code });
      const url = '/api/v1/integrations/stark/sign-in/exchange';
      const timestamp = String(Math.floor(Date.now() / 1000));
      const headers = {
        'content-type': 'application/json',
        'x-axor-system': 'stark',
        'x-axor-timestamp': timestamp,
        'x-axor-signature': signRequest(systemSecret, timestamp, 'POST', url, payload),
      };
      return { as: null, url: '/integrations/stark/sign-in/exchange', payload, headers };
    },
  },
  'GET /api/v1/integrations/:code/tenants/:tenantId': {
    request: () => {
      const url = `/api/v1/integrations/stark/tenants/${ids.tenant}`;
      const timestamp = String(Math.floor(Date.now() / 1000));
      const headers = {
        'x-axor-system': 'stark',
        'x-axor-timestamp': timestamp,
        'x-axor-signature': signRequest(systemSecret, timestamp, 'GET', url, ''),
      };
      return { as: null, url: `/integrations/stark/tenants/${ids.tenant}`, headers };
    },
  },
  'GET /api/v1/integrations/:code/tenants/:tenantId/users/:userId': {
    request: () => {
      const path = `/integrations/stark/tenants/${ids.tenant}/users/${ids.member}`;
      const timestamp = String(Math.floor(Date.now() / 1000));
      const headers = {
        'x-axor-system': 'stark',
        'x-axor-timestamp': timestamp,
        'x-axor-signature': signRequest(systemSecret, timestamp, 'GET', `/api/v1${path}`, ''),
      };
      return { as: null, url: path, headers };
    },
  },
  'PATCH /api/v1/company/profile': { request: () => ({ as: 'tenantOwner', url: '/company/profile', payload: { city: 'Cairo', phone: '+201001234567' } }) },
  'PATCH /api/v1/admin/tenants/:id': {
    request: () => ({ as: 'platformOwner', url: `/admin/tenants/${ids.otherTenant}`, payload: { city: 'Giza', staffNote: 'Called on Sunday.' } }),
  },
  'POST /api/v1/admin/tenants/:id/suspend': {
    request: () => ({ as: 'platformOwner', url: `/admin/tenants/${ids.suspendTenant}/suspend`, payload: { reason: 'Unpaid invoice', currentPassword: PASSWORD } }),
  },
  'POST /api/v1/admin/tenants/:id/reactivate': {
    request: () => ({ as: 'platformOwner', url: `/admin/tenants/${ids.suspendTenant}/reactivate`, payload: { reason: 'Paid' } }),
  },
  'POST /api/v1/admin/platform-users': {
    request: () => ({
      as: 'platformOwner',
      url: '/admin/platform-users',
      payload: { email: 'new-staff@query-counts.test', fullName: 'New Staff', role: 'support', password: NEW_PASSWORD, currentPassword: PASSWORD },
    }),
  },
  'PATCH /api/v1/admin/platform-users/:id/role': {
    request: () => ({ as: 'platformOwner', url: `/admin/platform-users/${ids.staff}/role`, payload: { role: 'admin', currentPassword: PASSWORD } }),
  },
  'POST /api/v1/admin/platform-users/:id/disable': {
    request: () => ({ as: 'platformOwner', url: `/admin/platform-users/${ids.staff}/disable`, payload: { currentPassword: PASSWORD } }),
  },
  'POST /api/v1/admin/platform-users/:id/enable': {
    request: () => ({ as: 'platformOwner', url: `/admin/platform-users/${ids.staff}/enable`, payload: { currentPassword: PASSWORD } }),
  },
  'POST /api/v1/admin/platform-users/:id/reset-mfa': {
    request: async () => {
      await db.insert(schema.userMfa).values({ id: uuidv7(), userId: ids.staff, sealedSecret: 'v1.test', confirmedAt: new Date(), createdAt: new Date() });
      return { as: 'platformOwner', url: `/admin/platform-users/${ids.staff}/reset-mfa`, payload: { currentPassword: PASSWORD } };
    },
  },
};

const readKeys = Object.keys(SPECS).filter((key) => key.startsWith('GET '));
const writeKeys = Object.keys(SPECS).filter((key) => !key.startsWith('GET '));

interface Measured {
  status: number;
  count: number;
  rows: number | null;
  body: string;
}
const small = new Map<string, Measured>();
const grown = new Map<string, Measured>();
const writes = new Map<string, Measured>();

function newApp() {
  const accessTokens = createAccessTokenService({
    secret: env.JWT_ACCESS_SECRET,
    ttlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
    issuer: 'axor-api',
    audience: 'axor-web',
  });
  auth = createAuthService({
    db,
    accessTokens,
    refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
    mailer: createConsoleMailer({ nodeEnv: 'test', sink: (message) => void outbox.push(message) }),
    webOrigin: ORIGIN,
  });
  services.push(auth);
  return buildApp(env, {
    checkDatabase: () => database.ping(),
    auth,
    catalog: createCatalogRepository(db),
    catalogAdmin: createCatalogAdminRepository(db),
    subscriptions: createSubscriptionsRepository(db),
    auditAdmin: createAuditAdminRepository(db),
    members: createMembersRepository(db),
    support: createSupportRepository(db),
    supportAdmin: createSupportAdminRepository(db),
    tenantsAdmin: createTenantsAdminRepository(db),
    overviewAdmin: createOverviewAdminRepository(db),
    site: createSiteSettingsRepository(db),
    media,
    companyProfile: createCompanyProfileRepository(db),
    dashboardAdmin: createDashboardAdminRepository(db),
    platformUsersAdmin: createPlatformUsersAdminRepository(db),
    systemLinks: createSystemLinksRepository(db),
  });
}

async function signIn(caller: Caller, password = PASSWORD): Promise<void> {
  requestNumber += 1;
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    remoteAddress: `10.30.${Math.floor(requestNumber / 250)}.${(requestNumber % 250) + 1}`,
    headers: { origin: ORIGIN, 'user-agent': `query-counts/${requestNumber}` },
    payload: { email: emailOf(caller), password },
  });
  expect(res.statusCode, `login ${caller}`).toBe(200);
  tokens.set(caller, res.json<{ data: { accessToken: string } }>().data.accessToken);
  cookies.set(caller, String(res.headers['set-cookie']).split(';')[0] ?? '');
}

/** Runs one route and counts every statement it caused, the detached audit and mail writes included. */
async function measure(key: string): Promise<Measured> {
  const spec = SPECS[key];
  if (spec === undefined) throw new Error(`No request written for ${key}`);
  const request = await spec.request();
  const method = key.split(' ', 1)[0] as Method;
  const token = request.as === null ? undefined : tokens.get(request.as);
  // The cookie-only routes (refresh, logout) act on the session of the caller named here.
  const cookieOf: Caller = request.as ?? (key.endsWith('/logout') ? 'tenantMember' : 'tenantAdmin');
  requestNumber += 1;
  await auth.drain();
  statements = 0;
  const res = await app.inject({
    method,
    url: `/api/v1${request.url}`,
    // One address per request: the route rate limits have their own tests.
    remoteAddress: `10.30.${Math.floor(requestNumber / 250)}.${(requestNumber % 250) + 1}`,
    headers: {
      origin: ORIGIN,
      ...(token !== undefined && { authorization: `Bearer ${token}` }),
      ...(request.cookie === true && { cookie: cookies.get(cookieOf) ?? '' }),
      ...(request.contentType !== undefined && { 'content-type': request.contentType }),
      ...request.headers,
    },
    ...(request.payload !== undefined && { payload: request.payload as object }),
  });
  await auth.drain();
  const count = statements;
  expect(res.statusCode, `${key} -> ${res.body.slice(0, 300)}`).toBeGreaterThanOrEqual(200);
  expect(res.statusCode, `${key} -> ${res.body.slice(0, 300)}`).toBeLessThan(300);
  return { status: res.statusCode, count, rows: spec.rows === undefined ? null : spec.rows(res.body), body: res.body };
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function seedSmall(): Promise<void> {
  const caprina = uuidv7();
  const proPlan = uuidv7();
  const caprinaPlan = uuidv7();
  const basicVersion = uuidv7();
  const proVersion = uuidv7();
  const caprinaVersion = uuidv7();
  ids.stark = uuidv7();
  ids.activity = uuidv7();
  ids.basicPlan = uuidv7();
  await db.insert(schema.products).values([
    { id: ids.stark, code: 'stark', name: 'STARK', status: 'available' },
    { id: caprina, code: 'caprina', name: 'CAPRINA', status: 'available' },
  ]);
  await db.insert(schema.businessActivities).values({ id: ids.activity, productId: ids.stark, code: 'shipping', name: 'Shipping' });
  await db.insert(schema.plans).values([
    { id: ids.basicPlan, productId: ids.stark, code: 'basic', currentVersionId: basicVersion },
    { id: proPlan, productId: ids.stark, code: 'pro', currentVersionId: proVersion },
    { id: caprinaPlan, productId: caprina, code: 'basic', currentVersionId: caprinaVersion },
  ]);
  const versionRow = { priceMinor: 150_000, currency: 'EGP', billingPeriod: 'monthly' as const, trialDays: 14, limits: { users: 500 }, features: {} };
  await db.insert(schema.planVersions).values([
    { id: basicVersion, planId: ids.basicPlan, version: 1, ...versionRow },
    { id: proVersion, planId: proPlan, version: 1, ...versionRow, priceMinor: 400_000 },
    { id: caprinaVersion, planId: caprinaPlan, version: 1, ...versionRow },
  ]);

  ids.tenant = uuidv7();
  ids.otherTenant = uuidv7();
  ids.suspendTenant = uuidv7();
  await db.insert(schema.tenants).values([
    { id: ids.tenant, name: 'Main company' },
    { id: ids.otherTenant, name: 'Other company' },
    { id: ids.suspendTenant, name: 'Third company' },
  ]);
  ids.member = uuidv7();
  ids.staff = uuidv7();
  const tenantCaller = (caller: Caller, tenantRole: 'owner' | 'admin' | 'member') => ({
    id: uuidv7(),
    email: emailOf(caller),
    passwordHash,
    tenantId: ids.tenant,
    tenantRole,
  });
  await db.insert(schema.users).values([
    tenantCaller('tenantOwner', 'owner'),
    tenantCaller('tenantAdmin', 'admin'),
    tenantCaller('tenantMember', 'member'),
    tenantCaller('changer', 'member'),
    tenantCaller('resetter', 'member'),
    tenantCaller('verifier', 'member'),
    tenantCaller('revoker', 'member'),
    { id: ids.member, email: 'target@query-counts.test', passwordHash, tenantId: ids.tenant, tenantRole: 'member' },
    { id: uuidv7(), email: 'owner@other.query-counts.test', passwordHash, tenantId: ids.otherTenant, tenantRole: 'owner' },
    { id: uuidv7(), email: 'owner@third.query-counts.test', passwordHash, tenantId: ids.suspendTenant, tenantRole: 'owner' },
    { id: uuidv7(), email: emailOf('platformOwner'), passwordHash, platformRole: 'owner' },
    { id: ids.staff, email: 'staff-target@query-counts.test', passwordHash, platformRole: 'support' },
  ]);

  ids.trialingSub = uuidv7();
  ids.activeSub = uuidv7();
  ids.cancelSub = uuidv7();
  const sub = (id: string, tenantId: string, status: 'trialing' | 'active') => ({
    id,
    tenantId,
    productId: ids.stark,
    planId: ids.basicPlan,
    status,
    currentPeriodEnd: endsAt,
    ...(status === 'trialing' && { trialEndsAt: endsAt }),
  });
  await db.insert(schema.subscriptions).values([
    sub(ids.trialingSub, ids.tenant, 'trialing'),
    sub(ids.activeSub, ids.otherTenant, 'active'),
    sub(ids.cancelSub, ids.suspendTenant, 'active'),
  ]);
  ids.ticket = (await addTickets(ids.tenant, 1, 'answered'))[0] ?? '';
  ids.otherTicket = (await addTickets(ids.otherTenant, 1, 'open'))[0] ?? '';
  await db.insert(schema.subscriptionEvents).values({
    id: uuidv7(),
    subscriptionId: ids.trialingSub,
    tenantId: ids.tenant,
    type: 'trial.started',
    fromStatus: null,
    toStatus: 'trialing',
    actorUserId: null,
  });
}

/** More of everything a list can return, so a query per row would show as a larger count. */
async function grow(): Promise<void> {
  const tenants = Array.from({ length: GROWTH_COMPANIES }, (_, index) => ({ id: uuidv7(), name: `Grown company ${index}` }));
  await db.insert(schema.tenants).values(tenants);
  const users = [
    ...tenants.flatMap((tenant, index) => [
      { id: uuidv7(), email: `owner@g${index}.query-counts.test`, passwordHash, tenantId: tenant.id, tenantRole: 'owner' as const },
      { id: uuidv7(), email: `grown-member@g${index}.query-counts.test`, tenantId: tenant.id, tenantRole: 'member' as const },
    ]),
    ...Array.from({ length: 40 }, (_, index) => ({
      id: uuidv7(),
      email: `grown-${index}@query-counts.test`,
      tenantId: ids.tenant,
      tenantRole: 'member' as const,
    })),
    ...Array.from({ length: 20 }, (_, index) => ({
      id: uuidv7(),
      email: `staff-${index}@query-counts.test`,
      platformRole: 'support' as const,
    })),
  ];
  for (const part of chunks(users, 200)) await db.insert(schema.users).values(part);

  const products = Array.from({ length: 8 }, (_, index) => ({ id: uuidv7(), code: `extra-${index}`, name: `Extra ${index}`, status: 'available' as const }));
  await db.insert(schema.products).values(products);
  const plans = [
    ...products.map((product) => ({ id: uuidv7(), productId: product.id, code: 'basic', currentVersionId: uuidv7() })),
    ...Array.from({ length: 6 }, (_, index) => ({ id: uuidv7(), productId: ids.stark, code: `tier-${index}`, currentVersionId: uuidv7() })),
  ];
  await db.insert(schema.plans).values(plans);
  await db.insert(schema.planVersions).values(
    plans.map((plan) => ({
      id: plan.currentVersionId,
      planId: plan.id,
      version: 1,
      priceMinor: 90_000,
      currency: 'EGP',
      billingPeriod: 'monthly' as const,
      trialDays: 7,
      limits: { users: 50 },
      features: {},
    })),
  );
  await db.insert(schema.businessActivities).values(
    products.map((product) => ({ id: uuidv7(), productId: product.id, code: 'general', name: 'General' })),
  );

  // Every grown company on STARK, ending on the same day as the small set; the main company gets
  // a subscription to each extra product.
  const subscriptions = [
    ...tenants.map((tenant, index) => ({
      id: uuidv7(),
      tenantId: tenant.id,
      productId: ids.stark,
      planId: ids.basicPlan,
      status: index % 2 === 0 ? ('active' as const) : ('trialing' as const),
      currentPeriodEnd: endsAt,
      ...(index % 2 === 1 && { trialEndsAt: endsAt }),
    })),
    ...products.map((product, index) => ({
      id: uuidv7(),
      tenantId: ids.tenant,
      productId: product.id,
      planId: plans[index]?.id ?? '',
      status: 'active' as const,
      currentPeriodEnd: new Date(endsAt.getTime() + (index + 1) * 60_000),
    })),
  ];
  await db.insert(schema.subscriptions).values(subscriptions);
  await db.insert(schema.subscriptionEvents).values(
    subscriptions.map((subscription) => ({
      id: uuidv7(),
      subscriptionId: subscription.id,
      tenantId: subscription.tenantId,
      type: 'subscription.activated',
      fromStatus: null,
      toStatus: subscription.status,
      actorUserId: null,
    })),
  );
  await db.insert(schema.auditLogs).values(
    Array.from({ length: 150 }, (_, index) => ({
      id: uuidv7(),
      actorUserId: users[index % users.length]?.id ?? null,
      tenantId: tenants[index % tenants.length]?.id ?? null,
      action: 'member.invited',
      targetType: 'user',
      targetId: null,
      metadata: {},
    })),
  );
  await addTickets(ids.tenant, 8, 'answered');
  await addTickets(ids.otherTenant, 8, 'open');
  const [author] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, emailOf('tenantOwner')));
  await db.insert(schema.supportMessages).values(
    Array.from({ length: 12 }, () => ({
      id: uuidv7(),
      ticketId: ids.ticket,
      tenantId: ids.tenant,
      authorId: author?.id ?? '',
      side: 'company' as const,
      body: 'More',
      createdAt: new Date(),
    })),
  );
  // A session per grown member of the main company ("last seen" is read per member).
  await db.insert(schema.refreshSessions).values(
    users
      .filter((user) => 'tenantId' in user && user.tenantId === ids.tenant)
      .map((user) => ({
        id: uuidv7(),
        userId: user.id,
        familyId: uuidv7(),
        tokenHash: `${user.id.replace(/-/g, '')}${'0'.repeat(32)}`,
        expiresAt: new Date(Date.now() + 30 * DAY_MS),
      })),
  );
  // More devices for the caller of "my sessions".
  for (let device = 0; device < 4; device += 1) {
    const before = { token: tokens.get('tenantOwner'), cookie: cookies.get('tenantOwner') };
    await signIn('tenantOwner');
    if (before.token !== undefined) tokens.set('tenantOwner', before.token);
    if (before.cookie !== undefined) cookies.set('tenantOwner', before.cookie);
  }
}

function table(): string {
  const row = (key: string, count: number, rows: string) => `| \`${key.replace('/api/v1', '')}\` | ${count} | ${rows} |`;
  const lines = [
    '| المسار | استعلامات | صفوف الرد (صغير ← كبير) |',
    '|---|---:|---|',
    ...readKeys.map((key) => {
      const a = small.get(key);
      const b = grown.get(key);
      return row(key, b?.count ?? -1, a?.rows === null || a === undefined ? '-' : `${a.rows} ← ${b?.rows ?? '?'}`);
    }),
    ...writeKeys.map((key) => row(key, writes.get(key)?.count ?? -1, '-')),
  ];
  return lines.join('\n');
}

beforeAll(async () => {
  expect(new URL(env.DATABASE_URL).pathname).toBe('/axor_test');
  await runMigrations(env.DATABASE_URL);
  await truncateDomainTables(db);
  passwordHash = await hashPassword(PASSWORD);
  await seedSmall();
  image = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#2050a0' } }).jpeg().toBuffer();
  uploadedUrl = (await media.save(image)).url;
  deletableId = (await media.save(image)).id;
  app = newApp();
  await app.ready();
  for (const caller of CALLERS) await signIn(caller);

  for (const key of readKeys) small.set(key, await measure(key));
  await grow();
  for (const key of readKeys) grown.set(key, await measure(key));
  for (const key of writeKeys) {
    const measured = await measure(key);
    writes.set(key, measured);
    const body = measured.body === '' ? undefined : (JSON.parse(measured.body) as { data?: { id?: string } });
    const id = body?.data?.id ?? '';
    if (key === 'POST /api/v1/admin/announcements') created.announcementId = id;
    if (key === 'POST /api/v1/admin/tenants') {
      created.tenantId = (body?.data as { tenant?: { id?: string } } | undefined)?.tenant?.id ?? '';
    }
    if (key === 'POST /api/v1/admin/tenants/:id/owner-invitation') {
      const link = (body?.data as { link?: string } | undefined)?.link ?? '';
      created.invitation = new URL(link.replace('#/', '/')).searchParams.get('token') ?? '';
    }
    if (key === 'POST /api/v1/admin/catalog/products') created.productId = id;
    if (key === 'POST /api/v1/admin/catalog/products/:id/activities') created.activityId = id;
    if (key === 'POST /api/v1/admin/catalog/products/:id/plans') created.planId = id;
  }
}, 300_000);

afterAll(async () => {
  await app.close();
  for (const service of services) await service.drain();
  await database.close();
});

describe('statements per HTTP request, every route', () => {
  it('has a request written for every route of the inventory, and for nothing else', () => {
    expect(Object.keys(SPECS).sort()).toEqual(Object.keys(INVENTORY).sort());
  });

  it.each(readKeys)('%s sends the same number of statements whatever the amount of data', (key) => {
    const before = small.get(key);
    const after = grown.get(key);
    expect(before).toBeDefined();
    expect(after).toBeDefined();
    expect(after?.count, `${key}: ${before?.count} statements on the small set, ${after?.count} on the grown one`).toBe(before?.count);
  });

  it.each(readKeys.filter((key) => SPECS[key]?.rows !== undefined))('%s really returned more rows the second time', (key) => {
    const before = small.get(key)?.rows ?? 0;
    const after = grown.get(key)?.rows ?? 0;
    expect(after, `${key}: ${before} rows, then ${after}`).toBeGreaterThan(before);
  });

  it('no route sends more than 20 statements', () => {
    const all = [...grown, ...writes].map(([key, measured]) => ({ key, count: measured.count }));
    expect(all.filter((entry) => entry.count > 20)).toEqual([]);
  });

  it('the counts are the ones written in docs/performance/query-counts.md', () => {
    const generated = table();
    const doc = readFileSync(DOC, 'utf8');
    const start = doc.indexOf(BEGIN);
    const end = doc.indexOf(END);
    expect(start, 'the doc has the begin marker').toBeGreaterThanOrEqual(0);
    expect(end, 'the doc has the end marker').toBeGreaterThan(start);
    if (process.env['UPDATE_QUERY_COUNTS'] === '1') {
      writeFileSync(DOC, `${doc.slice(0, start + BEGIN.length)}\n${generated}\n${doc.slice(end)}`);
      return;
    }
    expect(doc.slice(start + BEGIN.length, end).trim()).toBe(generated);
  });
});
