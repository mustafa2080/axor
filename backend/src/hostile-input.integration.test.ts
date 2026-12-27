import { mkdtempSync } from 'node:fs';
import { type AddressInfo, connect, createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { uuidv7 } from './common/id.js';
import { encodeSortCursor, encodeTimeCursor } from './common/cursor.js';
import { loadEnv } from './config/env.js';
import { createDatabase } from './database/client.js';
import { runMigrations } from './database/migrate.js';
import { createAuditAdminRepository } from './database/repositories/audit-admin.repository.js';
import { createCatalogAdminRepository } from './database/repositories/catalog-admin.repository.js';
import { createCatalogRepository } from './database/repositories/catalog.repository.js';
import { createCompanyProfileRepository } from './database/repositories/company-profile.repository.js';
import { createDashboardAdminRepository } from './database/repositories/dashboard-admin.repository.js';
import { createIdempotencyKeysRepository } from './database/repositories/idempotency-keys.repository.js';
import { createMembersRepository } from './database/repositories/members.repository.js';
import { createOverviewAdminRepository } from './database/repositories/overview-admin.repository.js';
import { createPlatformUsersAdminRepository } from './database/repositories/platform-users-admin.repository.js';
import { createSiteSettingsRepository } from './database/repositories/site-settings.repository.js';
import { createSubscriptionsRepository } from './database/repositories/subscriptions.repository.js';
import { createSupportAdminRepository } from './database/repositories/support-admin.repository.js';
import { createSupportRepository } from './database/repositories/support.repository.js';
import { createSystemLinksRepository } from './database/repositories/system-links.repository.js';
import { createTenantsAdminRepository } from './database/repositories/tenants-admin.repository.js';
import * as schema from './database/schema/index.js';
import { createAccessTokenService } from './modules/auth/access-token.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { createConsoleMailer } from './modules/auth/mailer.js';
import { hashPassword } from './modules/auth/password.js';
import { createIdempotency } from './modules/idempotency/idempotency.js';
import { createMediaStore } from './modules/media/media-store.js';
import { INVENTORY, SIGNED } from './modules/route-inventory.js';
import { signRequest } from './modules/systems/request-signature.js';
import { truncateDomainTables } from './test/db-helpers.js';

// No input may break the server. Every route of the inventory is called with a request that works,
// then with the same request where one part at a time is replaced by something a broken client, a
// bored person or an attacker would send. Whatever comes back must be a deliberate answer: never a
// 5xx, always the unified error shape, and never a word about the database or the code.
// The same requests are then sent several at once (a double click, two tabs), and at the end every
// read must still work on whatever the accepted values left in the database.
const SECRET = 'hostile-input-test-secret-0123456789abcdef';
const env = loadEnv({
  ...process.env,
  AUTH_EMAIL_ENABLED: 'true',
  LINKED_SYSTEMS: 'stark',
  SYSTEM_STARK_URL: 'http://localhost:8000',
  SYSTEM_STARK_SECRET: SECRET,
});
const database = createDatabase(env.DATABASE_URL);
const { db } = database;
const ORIGIN = new URL(env.WEB_ORIGIN).origin;
const PASSWORD = 'correct horse battery staple 42';
const DAY_MS = 86_400_000;
const media = createMediaStore(mkdtempSync(path.join(tmpdir(), 'axor-hostile-media-')));

type Caller = 'tenantOwner' | 'platformOwner' | 'changer';
interface Good {
  as: Caller | null;
  url: string;
  body?: unknown;
  /** Query parameters the route knows, with a value that works. */
  query?: Record<string, string>;
  contentType?: string;
  /** Whose session cookie to send; `refresh` spends its own, so the other one stays valid. */
  cookie?: true | 'refresh';
  signed?: boolean;
}

const ids = {
  tenant: '', other: '', target: '', member: '', invited: '', staff: '', product: '', activity: '', plan: '', version: '',
  trial: '', active: '', cancel: '', ticket: '', otherTicket: '', notice: '', oldNotice: '', newTenant: '', image: '', imageUrl: '',
};
const tokens = new Map<Caller, string>();
let cookie = '';
let refreshCookie = '';
let image: Buffer;
let counter = 0;
const unique = () => `u${(counter += 1)}`;
const iso = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString();
const version = { priceMinor: 150_000, currency: 'EGP', billingPeriod: 'monthly', trialDays: 14, limits: { users: 500 }, features: { api: true } };
const paging = { limit: '20' };
const deepPaging = { limit: '20', offset: '0' };
const timeCursor = () => encodeTimeCursor({ at: new Date(), id: uuidv7() });

// One working request per route. `unique()` keeps the ones that create something repeatable.
const GOOD: Record<string, () => Good> = {
  'GET /api/v1/health': () => ({ as: null, url: '/health' }),
  'GET /api/v1/health/ready': () => ({ as: null, url: '/health/ready' }),
  'GET /api/v1/catalog/products': () => ({ as: null, url: '/catalog/products' }),
  'GET /api/v1/catalog/products/:productCode/plans': () => ({ as: null, url: '/catalog/products/stark/plans', query: { activity: 'shipping' } }),
  'GET /api/v1/site/home': () => ({ as: null, url: '/site/home' }),
  'GET /api/v1/site/pages/:key': () => ({ as: null, url: '/site/pages/faq' }),
  'GET /api/v1/media/:name': () => ({ as: null, url: ids.imageUrl }),
  'GET /api/v1/auth/me': () => ({ as: 'tenantOwner', url: '/auth/me' }),
  'GET /api/v1/auth/sessions': () => ({ as: 'tenantOwner', url: '/auth/sessions', cookie: true }),
  'GET /api/v1/subscriptions': () => ({ as: 'tenantOwner', url: '/subscriptions' }),
  'GET /api/v1/members': () => ({ as: 'tenantOwner', url: '/members', query: { ...deepPaging, q: 'mona', role: 'member', status: 'active', cursor: timeCursor() } }),
  'GET /api/v1/members/usage': () => ({ as: 'tenantOwner', url: '/members/usage' }),
  'GET /api/v1/company/profile': () => ({ as: 'tenantOwner', url: '/company/profile' }),
  'GET /api/v1/company/audit-logs': () => ({ as: 'tenantOwner', url: '/company/audit-logs', query: { ...paging, action: 'auth.login', from: '2026-01-01', to: '2026-12-31', cursor: timeCursor() } }),
  'GET /api/v1/company/tickets': () => ({ as: 'tenantOwner', url: '/company/tickets', query: { ...paging, status: 'open', kind: 'question', q: 'hello', cursor: timeCursor() } }),
  'GET /api/v1/company/tickets/:id': () => ({ as: 'tenantOwner', url: `/company/tickets/${ids.ticket}` }),
  'GET /api/v1/company/notifications': () => ({ as: 'tenantOwner', url: '/company/notifications' }),
  'GET /api/v1/company/systems': () => ({ as: 'tenantOwner', url: '/company/systems' }),
  'GET /api/v1/admin/site/home': () => ({ as: 'platformOwner', url: '/admin/site/home' }),
  'GET /api/v1/admin/site/pages/:key': () => ({ as: 'platformOwner', url: '/admin/site/pages/faq' }),
  'GET /api/v1/admin/media': () => ({ as: 'platformOwner', url: '/admin/media' }),
  'GET /api/v1/admin/subscriptions': () => ({ as: 'platformOwner', url: '/admin/subscriptions', query: { ...deepPaging, status: 'active', productCode: 'stark', q: 'main', cursor: timeCursor() } }),
  'GET /api/v1/admin/catalog': () => ({ as: 'platformOwner', url: '/admin/catalog', query: deepPaging }),
  'GET /api/v1/admin/audit-logs': () => ({ as: 'platformOwner', url: '/admin/audit-logs', query: { ...deepPaging, action: 'auth.login', tenantId: ids.tenant, actorUserId: ids.member, from: '2026-01-01', to: '2026-12-31', before: `${iso(0)}_${uuidv7()}` } }),
  'GET /api/v1/admin/tenants': () => ({ as: 'platformOwner', url: '/admin/tenants', query: { ...deepPaging, status: 'active', q: 'main', sort: 'renewal', cursor: encodeSortCursor('renewal', { at: new Date(), id: uuidv7() }) } }),
  'GET /api/v1/admin/tenants/:id': () => ({ as: 'platformOwner', url: `/admin/tenants/${ids.tenant}` }),
  'GET /api/v1/admin/tenants/:id/members': () => ({ as: 'platformOwner', url: `/admin/tenants/${ids.tenant}/members`, query: { ...paging, cursor: timeCursor() } }),
  'GET /api/v1/admin/tenants/:id/events': () => ({ as: 'platformOwner', url: `/admin/tenants/${ids.tenant}/events`, query: { ...paging, cursor: timeCursor() } }),
  'GET /api/v1/admin/overview': () => ({ as: 'platformOwner', url: '/admin/overview' }),
  'GET /api/v1/admin/dashboard': () => ({ as: 'platformOwner', url: '/admin/dashboard' }),
  'GET /api/v1/admin/renewals': () => ({ as: 'platformOwner', url: '/admin/renewals', query: { ...paging, within: 'all', includeOverdue: 'true', productCode: 'stark', status: 'active', q: 'main', cursor: timeCursor() } }),
  'GET /api/v1/admin/renewals/calendar': () => ({ as: 'platformOwner', url: '/admin/renewals/calendar', query: { month: '2026-12' } }),
  'GET /api/v1/admin/renewals/calendar/day': () => ({ as: 'platformOwner', url: '/admin/renewals/calendar/day', query: { date: '2026-12-31' } }),
  'GET /api/v1/admin/renewals/forecast': () => ({ as: 'platformOwner', url: '/admin/renewals/forecast' }),
  'GET /api/v1/admin/search': () => ({ as: 'platformOwner', url: '/admin/search', query: { q: 'main' } }),
  'GET /api/v1/admin/permissions': () => ({ as: 'platformOwner', url: '/admin/permissions' }),
  'GET /api/v1/admin/settings': () => ({ as: 'platformOwner', url: '/admin/settings' }),
  'GET /api/v1/admin/exports/companies.csv': () => ({ as: 'platformOwner', url: '/admin/exports/companies.csv', query: { status: 'active' } }),
  'GET /api/v1/admin/exports/renewals.csv': () => ({ as: 'platformOwner', url: '/admin/exports/renewals.csv', query: { within: 'all', includeOverdue: 'true', productCode: 'stark', q: 'main' } }),
  'GET /api/v1/admin/tickets': () => ({ as: 'platformOwner', url: '/admin/tickets', query: { ...paging, status: 'open', kind: 'question', q: 'hello', cursor: timeCursor() } }),
  'GET /api/v1/admin/tickets/waiting': () => ({ as: 'platformOwner', url: '/admin/tickets/waiting' }),
  'GET /api/v1/admin/tickets/:id': () => ({ as: 'platformOwner', url: `/admin/tickets/${ids.ticket}` }),
  'GET /api/v1/admin/notifications': () => ({ as: 'platformOwner', url: '/admin/notifications' }),
  'GET /api/v1/admin/announcements': () => ({ as: 'platformOwner', url: '/admin/announcements', query: { ...paging, state: 'live', cursor: timeCursor() } }),
  'GET /api/v1/admin/platform-users': () => ({ as: 'platformOwner', url: '/admin/platform-users' }),
  'GET /api/v1/integrations/:code/tenants/:tenantId': () => ({ as: null, signed: true, url: `/integrations/stark/tenants/${ids.tenant}` }),
  'GET /api/v1/integrations/:code/tenants/:tenantId/users/:userId': () => ({ as: null, signed: true, url: `/integrations/stark/tenants/${ids.tenant}/users/${ids.member}` }),

  'POST /api/v1/auth/register': () => ({ as: null, url: '/auth/register', body: { companyName: 'Registered Co', email: `${unique()}@hostile.test`, password: PASSWORD } }),
  'POST /api/v1/auth/login': () => ({ as: null, url: '/auth/login', body: { email: 'member@hostile.test', password: PASSWORD } }),
  'POST /api/v1/auth/refresh': () => ({ as: null, url: '/auth/refresh', cookie: 'refresh' }),
  'POST /api/v1/auth/logout': () => ({ as: null, url: '/auth/logout', body: {} }),
  'PATCH /api/v1/auth/me': () => ({ as: 'tenantOwner', url: '/auth/me', body: { fullName: 'Mona Adel' } }),
  'POST /api/v1/auth/change-password': () => ({ as: 'changer', url: '/auth/change-password', body: { currentPassword: 'not the password 1234', newPassword: 'another long passphrase 77' } }),
  'POST /api/v1/auth/sessions/revoke-others': () => ({ as: 'tenantOwner', url: '/auth/sessions/revoke-others', cookie: true, body: {} }),
  'POST /api/v1/auth/password-reset/request': () => ({ as: null, url: '/auth/password-reset/request', body: { email: 'nobody@hostile.test' } }),
  'POST /api/v1/auth/password-reset/confirm': () => ({ as: null, url: '/auth/password-reset/confirm', body: { token: 'x'.repeat(43), newPassword: 'another long passphrase 77' } }),
  'POST /api/v1/auth/email-verification/request': () => ({ as: 'tenantOwner', url: '/auth/email-verification/request', body: {} }),
  'POST /api/v1/auth/email-verification/confirm': () => ({ as: null, url: '/auth/email-verification/confirm', body: { token: 'x'.repeat(43) } }),
  'POST /api/v1/auth/invitation/preview': () => ({ as: null, url: '/auth/invitation/preview', body: { token: 'x'.repeat(43) } }),
  'POST /api/v1/auth/invitation/accept': () => ({ as: null, url: '/auth/invitation/accept', body: { token: 'x'.repeat(43), password: PASSWORD, fullName: 'New Person' } }),
  'PUT /api/v1/admin/site/home': () => ({ as: 'platformOwner', url: '/admin/site/home', body: { expectedVersion: 0, content: null } }),
  'PUT /api/v1/admin/site/pages/:key': () => ({
    as: 'platformOwner',
    url: '/admin/site/pages/faq',
    body: { expectedVersion: 0, content: { title: 'Questions', items: [{ question: 'How?', answer: ['Like this.'] }] } },
  }),
  'POST /api/v1/admin/media': () => ({ as: 'platformOwner', url: '/admin/media', body: image, contentType: 'image/jpeg' }),
  'DELETE /api/v1/admin/media/:id': () => ({ as: 'platformOwner', url: `/admin/media/${ids.image}` }),
  'POST /api/v1/subscriptions/trial': () => ({ as: 'tenantOwner', url: '/subscriptions/trial', body: { productCode: 'caprina', planCode: 'basic' } }),
  'POST /api/v1/subscriptions/:productCode/cancel': () => ({ as: 'tenantOwner', url: '/subscriptions/caprina/cancel', body: {} }),
  'POST /api/v1/admin/tenants/:id/subscriptions': () => ({ as: 'platformOwner', url: `/admin/tenants/${ids.target}/subscriptions`, body: { productCode: 'stark', planCode: 'basic', kind: 'paid', days: 30 } }),
  'POST /api/v1/admin/subscriptions/:id/activate': () => ({ as: 'platformOwner', url: `/admin/subscriptions/${ids.active}/activate`, body: { currentPeriodEnd: iso(40) } }),
  'POST /api/v1/admin/subscriptions/:id/cancel': () => ({ as: 'platformOwner', url: `/admin/subscriptions/${ids.cancel}/cancel`, body: {} }),
  'POST /api/v1/admin/subscriptions/:id/extend-trial': () => ({ as: 'platformOwner', url: `/admin/subscriptions/${ids.trial}/extend-trial`, body: { days: 7 } }),
  'POST /api/v1/admin/subscriptions/:id/renew': () => ({ as: 'platformOwner', url: `/admin/subscriptions/${ids.active}/renew`, body: { days: 30 } }),
  'POST /api/v1/admin/subscriptions/:id/change-plan': () => ({ as: 'platformOwner', url: `/admin/subscriptions/${ids.active}/change-plan`, body: { planCode: 'pro' } }),
  'POST /api/v1/admin/catalog/products': () => ({ as: 'platformOwner', url: '/admin/catalog/products', body: { code: unique(), name: 'Fresh product', status: 'available' } }),
  'PATCH /api/v1/admin/catalog/products/:id': () => ({ as: 'platformOwner', url: `/admin/catalog/products/${ids.product}`, body: { name: 'Fresh product 2', status: 'available' } }),
  'POST /api/v1/admin/catalog/products/:id/activities': () => ({ as: 'platformOwner', url: `/admin/catalog/products/${ids.product}/activities`, body: { code: unique(), name: 'Retail', status: 'active' } }),
  'PATCH /api/v1/admin/catalog/activities/:id': () => ({ as: 'platformOwner', url: `/admin/catalog/activities/${ids.activity}`, body: { name: 'Shipping', status: 'active' } }),
  'POST /api/v1/admin/catalog/products/:id/plans': () => ({ as: 'platformOwner', url: `/admin/catalog/products/${ids.product}/plans`, body: { code: unique(), activityCode: null, status: 'active', version } }),
  'POST /api/v1/admin/catalog/plans/:id/versions': () => ({ as: 'platformOwner', url: `/admin/catalog/plans/${ids.plan}/versions`, body: version }),
  'PATCH /api/v1/admin/catalog/plans/:id': () => ({ as: 'platformOwner', url: `/admin/catalog/plans/${ids.plan}`, body: { status: 'active', currentVersionId: ids.version } }),
  'POST /api/v1/members/invitations': () => ({ as: 'tenantOwner', url: '/members/invitations', body: { email: `${unique()}@hostile.test`, role: 'member' } }),
  'POST /api/v1/members/:id/invitation': () => ({ as: 'tenantOwner', url: `/members/${ids.invited}/invitation`, body: {} }),
  'DELETE /api/v1/members/:id/invitation': () => ({ as: 'tenantOwner', url: `/members/${ids.invited}/invitation` }),
  'PATCH /api/v1/members/:id/role': () => ({ as: 'tenantOwner', url: `/members/${ids.member}/role`, body: { role: 'member' } }),
  'POST /api/v1/members/:id/disable': () => ({ as: 'tenantOwner', url: `/members/${ids.member}/disable`, body: {} }),
  'POST /api/v1/members/:id/enable': () => ({ as: 'tenantOwner', url: `/members/${ids.member}/enable`, body: {} }),
  'POST /api/v1/admin/tenants': () => ({ as: 'platformOwner', url: '/admin/tenants', body: { companyName: 'Set up by staff', ownerEmail: `${unique()}@hostile.test` } }),
  'POST /api/v1/admin/tenants/:id/owner-invitation': () => ({ as: 'platformOwner', url: `/admin/tenants/${ids.newTenant}/owner-invitation`, body: {} }),
  'POST /api/v1/admin/tenants/:id/suspend': () => ({ as: 'platformOwner', url: `/admin/tenants/${ids.target}/suspend`, body: { reason: 'Unpaid invoice', currentPassword: PASSWORD } }),
  'POST /api/v1/admin/tenants/:id/reactivate': () => ({ as: 'platformOwner', url: `/admin/tenants/${ids.target}/reactivate`, body: { reason: 'Paid' } }),
  'PATCH /api/v1/admin/tenants/:id': () => ({
    as: 'platformOwner',
    url: `/admin/tenants/${ids.other}`,
    body: { email: 'info@hostile.test', phone: '+201001234567', address: '1 Street', city: 'Giza', commercialRegistrationNo: '123-45', staffNote: 'Called.' },
  }),
  'PATCH /api/v1/company/profile': () => ({
    as: 'tenantOwner',
    url: '/company/profile',
    body: { email: 'info@hostile.test', phone: '+201001234567', address: '1 Street', city: 'Cairo', commercialRegistrationNo: '123-45' },
  }),
  'POST /api/v1/company/tickets': () => ({ as: 'tenantOwner', url: '/company/tickets', body: { kind: 'question', subject: 'A question', message: 'How do I add a branch?' } }),
  'POST /api/v1/company/tickets/:id/messages': () => ({ as: 'tenantOwner', url: `/company/tickets/${ids.ticket}/messages`, body: { message: 'One more thing.' } }),
  'POST /api/v1/company/tickets/:id/close': () => ({ as: 'tenantOwner', url: `/company/tickets/${ids.ticket}/close`, body: {} }),
  'POST /api/v1/company/notifications/seen': () => ({ as: 'tenantOwner', url: '/company/notifications/seen', body: { until: iso(0) } }),
  'POST /api/v1/company/systems/:code/sign-in': () => ({ as: 'tenantOwner', url: '/company/systems/stark/sign-in', body: {} }),
  'POST /api/v1/integrations/:code/sign-in/exchange': () => ({ as: null, signed: true, url: '/integrations/stark/sign-in/exchange', body: { code: 'x'.repeat(43) } }),
  'POST /api/v1/admin/tickets/:id/messages': () => ({ as: 'platformOwner', url: `/admin/tickets/${ids.otherTicket}/messages`, body: { message: 'Here is how.' } }),
  'POST /api/v1/admin/tickets/:id/close': () => ({ as: 'platformOwner', url: `/admin/tickets/${ids.otherTicket}/close`, body: {} }),
  'POST /api/v1/admin/notifications/seen': () => ({ as: 'platformOwner', url: '/admin/notifications/seen', body: { until: iso(0) } }),
  'POST /api/v1/admin/announcements': () => ({ as: 'platformOwner', url: '/admin/announcements', body: { tenantId: ids.tenant, level: 'info', title: 'Maintenance', body: 'Tonight at ten.', days: 2 } }),
  'PATCH /api/v1/admin/announcements/:id': () => ({ as: 'platformOwner', url: `/admin/announcements/${ids.notice}`, body: { level: 'info', title: 'Maintenance tonight', body: 'At ten.', days: 3 } }),
  'POST /api/v1/admin/announcements/:id/end': () => ({ as: 'platformOwner', url: `/admin/announcements/${ids.notice}/end`, body: {} }),
  'DELETE /api/v1/admin/announcements/:id': () => ({ as: 'platformOwner', url: `/admin/announcements/${ids.oldNotice}` }),
  'POST /api/v1/admin/platform-users': () => ({
    as: 'platformOwner',
    url: '/admin/platform-users',
    body: { email: `${unique()}@hostile.test`, fullName: 'New Staff', role: 'support', password: 'another long passphrase 77', currentPassword: PASSWORD },
  }),
  'PATCH /api/v1/admin/platform-users/:id/role': () => ({ as: 'platformOwner', url: `/admin/platform-users/${ids.staff}/role`, body: { role: 'admin', currentPassword: PASSWORD } }),
  'POST /api/v1/admin/platform-users/:id/disable': () => ({ as: 'platformOwner', url: `/admin/platform-users/${ids.staff}/disable`, body: { currentPassword: PASSWORD } }),
  'POST /api/v1/admin/platform-users/:id/enable': () => ({ as: 'platformOwner', url: `/admin/platform-users/${ids.staff}/enable`, body: { currentPassword: PASSWORD } }),
  'POST /api/v1/admin/platform-users/:id/reset-mfa': () => ({ as: 'platformOwner', url: `/admin/platform-users/${ids.staff}/reset-mfa`, body: { currentPassword: PASSWORD } }),
};

const ZERO_ID = '00000000-0000-0000-0000-000000000000';
/** Text that has broken servers before: encodings, search syntax, SQL, markup, paths, sizes. */
const TEXTS = [
  '', ' ', '\u0000', 'a\u0000b', '\ud800', '😀'.repeat(60), '\u202eabc', '\u200b', 'İıßﬀ', 'e\u0301'.repeat(40), 'ا', 'شركة النور',
  "' OR 1=1 -- ", '"; DROP TABLE users; #', '%', '_', '\\', '*', '+', '-', '~', '+-<>()~*"@', '"unclosed', '(a', '@5', 'a*b*c', '+++a', '<script>alert(1)</script>',
  '../../etc/passwd', '${7*7}', '{{7*7}}', '__proto__', 'constructor', 'null', 'undefined', 'NaN', '-1', '1e400', '0x10', '9'.repeat(400), 'a'.repeat(255), 'a'.repeat(20_000),
  '0000-01-01', '2026-02-31', '9999-12-31', '2026-13', '0000-00', '9999-12', '0001-01',
  '0000-01-01T00:00:00Z', '0001-01-01T00:00:00.000Z', '1969-12-31T23:59:59Z', '2038-01-19T03:14:08Z', '9999-12-31T23:59:59.999Z', '2026-12-28T10:00:00+14:00',
  `0000-01-01T00:00:00.000Z_${ZERO_ID}`, `9999-12-31T23:59:59.999Z_${ZERO_ID}`, `2026-02-31T00:00:00.000Z_${ZERO_ID}`,
  ZERO_ID, 'FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF',
  encodeTimeCursor({ at: new Date('0000-01-01T00:00:00.000Z'), id: ZERO_ID }), encodeTimeCursor({ at: new Date('9999-12-31T23:59:59.999Z'), id: ZERO_ID }),
  encodeSortCursor('renewal', { at: null, id: ZERO_ID }), encodeSortCursor('renewal', { at: new Date('0000-01-01T00:00:00.000Z'), id: ZERO_ID }),
  encodeSortCursor('created', { at: null, id: ZERO_ID }), Buffer.from('null').toString('base64url'),
];
const VALUES: unknown[] = [
  ...TEXTS, null, true, 0, -0, -1, 1, 0.5, 90, 365, 1830, 1_000_000, 2_147_483_647, 2_147_483_648, 1e12, Number.MAX_SAFE_INTEGER, 1e300,
  [], {}, [null], [[]], { $ne: null }, { toString: 'x' }, JSON.parse('{"__proto__":{"admin":true}}'), Array(2000).fill('x'),
];
/** Whole bodies that are not the object a route expects. */
const RAW_BODIES: Array<[contentType: string | undefined, body: string]> = [
  ['application/json', ''], ['application/json', 'null'], ['application/json', '[]'], ['application/json', '"x"'], ['application/json', '1'],
  ['application/json', '{'], ['application/json', '{"a":'], ['application/json', '['.repeat(20_000)], ['application/json', '{"a":'.repeat(5_000) + '1' + '}'.repeat(5_000)],
  ['application/json', '{"__proto__":{"x":1}}'], ['application/json', '\ufeff{}'], ['application/json; charset=utf-16', '{}'],
  ['text/plain', 'x'], ['application/x-www-form-urlencoded', 'a=1'], ['multipart/form-data; boundary=x', '--x--'], ['multipart/form-data', 'x'],
  ['application/xml', '<a/>'], ['nonsense', 'x'], [undefined, 'x'], ['image/jpeg', 'not an image'], ['image/png', '\u0089PNG\r\n\u001a\n'],
];
const PATH_PARTS = ['%00', '%ff', '%', '%zz', '..%2f..%2fetc%2fpasswd', '%F0%9F%98%80', "'", ZERO_ID, ZERO_ID.toUpperCase(), 'a'.repeat(300), '-1', 'null', '__proto__', ' ', '%0d%0aSet-Cookie:x=1'];

/** How often each route gave each answer: proves the sweep reached the code behind the validation. */
const seen = new Map<string, number>();
let app: ReturnType<typeof buildApp>;
let auth: ReturnType<typeof createAuthService>;

function newApp(source = database) {
  const { db } = source;
  auth = createAuthService({
    db,
    accessTokens: createAccessTokenService({ secret: env.JWT_ACCESS_SECRET, ttlSeconds: 3600, issuer: 'axor-api', audience: 'axor-web' }),
    refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
    mailer: createConsoleMailer({ nodeEnv: 'test', sink: () => {} }),
    webOrigin: ORIGIN,
  });
  return buildApp(env, {
    checkDatabase: () => source.ping(),
    auth,
    catalog: createCatalogRepository(db),
    catalogAdmin: createCatalogAdminRepository(db),
    subscriptions: createSubscriptionsRepository(db),
    idempotency: createIdempotency(createIdempotencyKeysRepository(db)),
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

/** Rate limits have their own tests: when one answers, a new app (empty counters) takes over. */
async function freshApp() {
  await app.close();
  await auth.drain();
  app = newApp();
}

interface Sent {
  query?: string;
  raw?: { contentType: string | undefined; body: string };
  body?: unknown;
  url?: string;
  headers?: Record<string, string>;
}

function send(key: string, good: Good, change: Sent = {}) {
  const method = key.split(' ', 1)[0] as 'GET';
  const query = change.query ?? (good.query === undefined ? '' : `?${new URLSearchParams(good.query).toString()}`);
  const url = `/api/v1${change.url ?? good.url}${query}`;
  const contentType = change.raw === undefined ? (good.contentType ?? (good.body === undefined ? undefined : 'application/json')) : change.raw.contentType;
  const chosen = 'body' in change ? change.body : good.body;
  const payload = change.raw?.body ?? (chosen === undefined || Buffer.isBuffer(chosen) ? chosen : JSON.stringify(chosen));
  const timestamp = String(Math.floor(Date.now() / 1000));
  const token = good.as === null ? undefined : tokens.get(good.as);
  return app.inject({
    method,
    url,
    remoteAddress: `10.40.${Math.floor((counter += 1) / 250) % 250}.${(counter % 250) + 1}`,
    headers: {
      origin: ORIGIN,
      ...(contentType !== undefined && { 'content-type': contentType }),
      ...(token !== undefined && { authorization: `Bearer ${token}` }),
      ...(good.cookie !== undefined && { cookie: good.cookie === true ? cookie : refreshCookie }),
      ...(good.signed === true && {
        'x-axor-system': 'stark',
        'x-axor-timestamp': timestamp,
        'x-axor-signature': signRequest(SECRET, timestamp, method, url, typeof payload === 'string' ? payload : ''),
      }),
      ...change.headers,
    },
    ...(payload !== undefined && { payload: payload as string }),
  });
}

const LIMITED = Symbol('rate limited');
const LEAK = /select |insert |update `|ER_[A-Z]|mysql|mariadb|drizzle|node_modules|\.ts:|\.js:|at [A-Za-z.]+ \(|SQL|axor_test/;

/** Sends one request and returns what is wrong with the answer, null, or that a rate limit answered. */
async function problemOf(key: string, good: Good, change: Sent): Promise<string | null | typeof LIMITED> {
  const res = await send(key, good, change);
  if (res.statusCode === 429) return LIMITED;
  seen.set(`${key} ${res.statusCode}`, (seen.get(`${key} ${res.statusCode}`) ?? 0) + 1);
  if (res.statusCode >= 500) return `${res.statusCode} ${res.body.slice(0, 160)}`;
  if (res.statusCode < 400 || res.statusCode === 304) return null;
  let error: { code?: unknown; message?: unknown } | undefined;
  try {
    error = res.json<{ error?: { code?: unknown; message?: unknown } }>().error;
  } catch {
    return `${res.statusCode} is not JSON: ${res.body.slice(0, 160)}`;
  }
  if (typeof error?.code !== 'string' || typeof error.message !== 'string') return `${res.statusCode} has no error shape: ${res.body.slice(0, 160)}`;
  return LEAK.test(res.body) ? `${res.statusCode} says too much: ${res.body.slice(0, 200)}` : null;
}

/** Runs every case, eight at a time. The ones a rate limit answered go again on a new app (empty counters). */
async function runAll(key: string, cases: Array<{ what: string; good: Good; change: Sent }>): Promise<string[]> {
  const problems: string[] = [];
  let queue = cases;
  while (queue.length > 0) {
    await freshApp();
    const limited: typeof cases = [];
    const now = queue.slice(0, 110);
    let index = 0;
    const worker = async () => {
      for (let item = now[index++]; item !== undefined; item = now[index++]) {
        const problem = await problemOf(key, item.good, item.change);
        if (problem === LIMITED) limited.push(item);
        else if (problem !== null) problems.push(`${item.what}: ${problem}`);
      }
    };
    await Promise.all(Array.from({ length: 8 }, worker));
    if (limited.length === now.length) throw new Error(`${key}: a new app still answers 429`);
    queue = [...limited, ...queue.slice(110)];
  }
  return problems;
}

/** Every place in a body that can hold something else: each field, however deep. */
function placesIn(value: unknown, at: Array<string | number> = []): Array<Array<string | number>> {
  if (typeof value !== 'object' || value === null || Buffer.isBuffer(value)) return [];
  const keys = Array.isArray(value) ? value.map((_, index) => index) : Object.keys(value);
  return keys.flatMap((key) => [[...at, key], ...placesIn((value as Record<string | number, unknown>)[key], [...at, key])]);
}
function withValue(body: unknown, place: Array<string | number>, value: unknown): unknown {
  const copy = structuredClone(body) as Record<string | number, unknown>;
  let holder = copy;
  for (const step of place.slice(0, -1)) holder = holder[step] as Record<string | number, unknown>;
  const last = place.at(-1) as string | number;
  if (value === undefined) delete holder[last];
  else holder[last] = value;
  return copy;
}
/** A third of the values for each field, a different third for the next: HOSTILE_FULL=1 sends all of them. */
const share = <T>(values: T[], index: number): T[] => (process.env['HOSTILE_FULL'] === '1' ? values : values.filter((_, at) => at % 3 === index % 3));
const show = (value: unknown) => (JSON.stringify(value) ?? 'missing').slice(0, 60);

async function seed(): Promise<void> {
  const passwordHash = await hashPassword(PASSWORD);
  const caprina = uuidv7();
  const pro = uuidv7();
  const caprinaPlan = uuidv7();
  const proVersion = uuidv7();
  const caprinaVersion = uuidv7();
  for (const key of ['tenant', 'other', 'target', 'member', 'invited', 'staff', 'product', 'activity', 'plan', 'version', 'trial', 'active', 'cancel', 'ticket', 'otherTicket', 'notice', 'oldNotice', 'newTenant'] as const) ids[key] = uuidv7();
  await db.insert(schema.products).values([
    { id: ids.product, code: 'stark', name: 'STARK', status: 'available' },
    { id: caprina, code: 'caprina', name: 'CAPRINA', status: 'available' },
  ]);
  await db.insert(schema.businessActivities).values({ id: ids.activity, productId: ids.product, code: 'shipping', name: 'Shipping' });
  await db.insert(schema.plans).values([
    { id: ids.plan, productId: ids.product, code: 'basic', currentVersionId: ids.version },
    { id: pro, productId: ids.product, code: 'pro', currentVersionId: proVersion },
    { id: caprinaPlan, productId: caprina, code: 'basic', currentVersionId: caprinaVersion },
  ]);
  const row = { priceMinor: 150_000, currency: 'EGP', billingPeriod: 'monthly' as const, trialDays: 14, limits: { users: 5000 }, features: {}, version: 1 };
  await db.insert(schema.planVersions).values([
    { id: ids.version, planId: ids.plan, ...row },
    { id: proVersion, planId: pro, ...row },
    { id: caprinaVersion, planId: caprinaPlan, ...row },
  ]);
  await db.insert(schema.tenants).values([
    { id: ids.tenant, name: 'Main company' },
    { id: ids.other, name: 'Other company' },
    { id: ids.target, name: 'Third company' },
    { id: ids.newTenant, name: 'Not joined yet' },
  ]);
  const owner = uuidv7();
  const otherOwner = uuidv7();
  await db.insert(schema.users).values([
    { id: owner, email: 'owner@hostile.test', passwordHash, tenantId: ids.tenant, tenantRole: 'owner' },
    { id: ids.member, email: 'member@hostile.test', passwordHash, tenantId: ids.tenant, tenantRole: 'member' },
    { id: uuidv7(), email: 'changer@hostile.test', passwordHash, tenantId: ids.tenant, tenantRole: 'member' },
    { id: ids.invited, email: 'invited@hostile.test', tenantId: ids.tenant, tenantRole: 'member', status: 'invited' },
    { id: uuidv7(), email: 'invited-owner@hostile.test', tenantId: ids.newTenant, tenantRole: 'owner', status: 'invited' },
    { id: otherOwner, email: 'other@hostile.test', passwordHash, tenantId: ids.other, tenantRole: 'owner' },
    { id: uuidv7(), email: 'platform@hostile.test', passwordHash, platformRole: 'owner' },
    { id: ids.staff, email: 'staff@hostile.test', passwordHash, platformRole: 'support' },
  ]);
  const end = new Date(Date.now() + 5 * DAY_MS);
  const subscription = { productId: ids.product, planId: ids.plan, currentPeriodEnd: end };
  await db.insert(schema.subscriptions).values([
    { ...subscription, id: ids.trial, tenantId: ids.tenant, status: 'trialing', trialEndsAt: end },
    { ...subscription, id: ids.active, tenantId: ids.other, status: 'active' },
    { ...subscription, id: ids.cancel, tenantId: ids.other, productId: caprina, planId: caprinaPlan, status: 'active' },
  ]);
  const ticket = { kind: 'question' as const, subject: 'Hello there', status: 'open' as const, lastMessageAt: new Date(), lastMessageSide: 'company' as const };
  await db.insert(schema.supportTickets).values([
    { ...ticket, id: ids.ticket, tenantId: ids.tenant, openedBy: owner },
    { ...ticket, id: ids.otherTicket, tenantId: ids.other, openedBy: otherOwner },
  ]);
  const notice = { tenantId: null, level: 'info' as const, title: 'Notice', body: 'Text', createdBy: owner, createdAt: new Date() };
  await db.insert(schema.announcements).values([{ ...notice, id: ids.notice }, { ...notice, id: ids.oldNotice }]);
  await db.insert(schema.userMfa).values({ id: uuidv7(), userId: ids.staff, sealedSecret: 'v1.test', confirmedAt: new Date(), createdAt: new Date() });
  image = await sharp({ create: { width: 32, height: 24, channels: 3, background: '#2050a0' } }).jpeg().toBuffer();
  const saved = await media.save(image);
  ids.imageUrl = saved.url.replace('/api/v1', '');
  // Another image: the one above must still be there for the reads at the end.
  ids.image = (await media.save(await sharp(image).negate().jpeg().toBuffer())).id;
}

beforeAll(async () => {
  expect(new URL(env.DATABASE_URL).pathname).toBe('/axor_test');
  await runMigrations(env.DATABASE_URL);
  await truncateDomainTables(db);
  await seed();
  app = newApp();
  for (const [caller, email] of [['tenantOwner', 'owner'], ['platformOwner', 'platform'], ['changer', 'changer']] as const) {
    const res = await app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: { origin: ORIGIN }, payload: { email: `${email}@hostile.test`, password: PASSWORD } });
    expect(res.statusCode, caller).toBe(200);
    tokens.set(caller, res.json<{ data: { accessToken: string } }>().data.accessToken);
    if (caller === 'changer') refreshCookie = String(res.headers['set-cookie']).split(';')[0] ?? '';
    if (caller === 'tenantOwner') cookie = String(res.headers['set-cookie']).split(';')[0] ?? '';
  }
});

afterAll(async () => {
  await app.close();
  await auth.drain();
  await database.close();
});

const routes = Object.keys(GOOD);

describe('no input breaks the server', () => {
  it('has a working request for every route of the inventory', () => {
    expect([...routes].sort()).toEqual(Object.keys(INVENTORY).sort());
    expect(Object.values(INVENTORY).filter((rule) => rule === SIGNED)).toHaveLength(3);
  });

  it.each(routes)('%s', async (key) => {
    const make = GOOD[key]!;
    const good = make();
    const cases: Parameters<typeof runAll>[1] = [];
    const add = (what: string, request: Good, change: Sent) => cases.push({ what, good: request, change });
    // Alone and first: it must work on untouched rows.
    const problems = await runAll(key, [{ what: 'the working request', good, change: {} }]);

    for (const [index, place] of placesIn(good.body).entries()) {
      for (const value of [undefined, ...share(VALUES, index)]) {
        const request = make();
        add(`body ${place.join('.')} = ${show(value)}`, request, { body: withValue(request.body, place, value) });
      }
    }
    if (!key.startsWith('GET')) {
      for (const [contentType, body] of RAW_BODIES) {
        add(`raw ${contentType} ${body.slice(0, 20)}`, make(), { raw: { contentType, body } });
      }
      for (const idempotencyKey of ['', 'x', 'é', 'a'.repeat(5000), '0123456789abcdef']) {
        add(`Idempotency-Key ${idempotencyKey.slice(0, 20)}`, make(), { headers: { 'idempotency-key': idempotencyKey } });
      }
    }
    for (const [index, name] of [...Object.keys(good.query ?? {}), 'unknown'].entries()) {
      for (const value of share(TEXTS, index)) {
        const query = new URLSearchParams({ ...good.query, [name]: value.slice(0, 3000) });
        add(`query ${name} = ${show(value)}`, good, { query: `?${query.toString()}` });
      }
      for (const query of [`?${name}`, `?${name}=1&${name}=2`, `?${name}[]=1`, `?${name}[a]=1`, `?${name}=%ff`, `?${name}=%00`, `?${name}=%`]) {
        add(`query ${query}`, good, { query });
      }
    }
    // Every part of the path that is a parameter in the route's template.
    const template = key.split(' ')[1]!.replace('/api/v1', '').split('/');
    const actual = good.url.split('/');
    for (const [index, part] of template.entries()) {
      if (!part.startsWith(':')) continue;
      for (const value of PATH_PARTS) {
        add(`path ${part} = ${value.slice(0, 30)}`, good, { url: actual.with(index, value).join('/') });
      }
    }
    for (const headers of [
      { authorization: 'Bearer' }, { authorization: `Bearer ${'a.'.repeat(4000)}` }, { authorization: 'Basic eDp5' }, { cookie: 'axor_refresh=%' }, { cookie: ';;;=;' },
      { 'user-agent': '\u00e9'.repeat(2000) }, { 'accept-encoding': 'nonsense;q=x' }, { 'x-forwarded-for': "' OR 1=1, ::1, junk" }, { 'x-request-id': 'a'.repeat(5000) }, { origin: 'null' }, { origin: 'nonsense' },
    ] as unknown as Array<Record<string, string>>) {
      add(`header ${show(headers)}`, make(), { headers });
    }
    problems.push(...(await runAll(key, cases)));
    expect(problems).toEqual([]);
  }, 180_000);
});

describe('the same request several times at once', () => {
  it.each(routes.filter((key) => !key.startsWith('GET')))('%s', async (key) => {
    await freshApp();
    const good = GOOD[key]!();
    const answers = await Promise.all(Array.from({ length: 8 }, () => send(key, good)));
    expect(answers.map((res) => `${res.statusCode} ${res.statusCode >= 500 ? res.body : ''}`).filter((text) => text.startsWith('5'))).toEqual([]);
  });
});

describe('different changes to the same rows at the same moment', () => {
  it('end in a deliberate answer each: a deadlock or a lost race is never a 500', async () => {
    await freshApp();
    const writes = routes.filter((key) => !key.startsWith('GET') && !key.includes('/auth/') && !key.includes('media'));
    // A fixed sequence (Park-Miller), so a failure can be repeated.
    let state = 20261228;
    const next = (below: number) => (state = (state * 48_271) % 2_147_483_647) % below;
    const failures = new Map<string, number>();
    for (let round = 0; round < 60; round += 1) {
      const keys = Array.from({ length: 16 }, () => writes[next(writes.length)]!);
      const answers = await Promise.all(keys.map((key) => send(key, GOOD[key]!())));
      for (const [index, res] of answers.entries()) {
        if (res.statusCode >= 500) failures.set(`${keys[index]} ${res.body}`, (failures.get(`${keys[index]} ${res.body}`) ?? 0) + 1);
      }
      if (answers.some((res) => res.statusCode === 429)) await freshApp();
    }
    expect([...failures]).toEqual([]);
  }, 180_000);
});

describe('the database goes away and comes back', () => {
  // A plain TCP relay in front of the real database: cutting it is a crash or a network failure.
  const target = new URL(env.DATABASE_URL);
  const open = new Set<Socket>();
  let up = true;
  const relay = createServer((client) => {
    if (!up) return void client.destroy();
    const upstream = connect(Number(target.port || 3306), target.hostname);
    for (const [from, to] of [[client, upstream], [upstream, client]] as const) {
      open.add(from);
      from.on('error', () => to.destroy()).on('close', () => (open.delete(from), to.destroy()));
      from.pipe(to);
    }
  });
  const cut = () => {
    up = false;
    for (const socket of open) socket.destroy();
  };

  it('every route answers 503 while it is away, 503 or its normal answer when it breaks halfway, and works again afterwards', async () => {
    await new Promise<void>((resolve) => relay.listen(0, '127.0.0.1', resolve));
    const through = new URL(env.DATABASE_URL);
    through.hostname = '127.0.0.1';
    through.port = String((relay.address() as AddressInfo).port);
    const relayed = createDatabase(through.href);
    await app.close();
    await auth.drain();
    const problems: string[] = [];
    const all = async (allowed: (status: number) => boolean, when: string) => {
      app = newApp(relayed);
      const answers = await Promise.all(routes.map((key) => send(key, GOOD[key]!())));
      for (const [index, res] of answers.entries()) {
        if (!allowed(res.statusCode)) problems.push(`${when} ${routes[index]}: ${res.statusCode} ${res.body.slice(0, 120)}`);
        if (LEAK.test(res.body) && !routes[index]!.includes('.csv')) problems.push(`${when} ${routes[index]} says too much: ${res.body.slice(0, 160)}`);
      }
      await app.close();
      await auth.drain();
    };
    cut();
    // Liveness, files and the answers that need no database keep working.
    await all((status) => status === 503 || status < 500, 'away');
    up = true;
    for (const delay of [2, 10, 30]) {
      setTimeout(cut, delay);
      await all((status) => status === 503 || status < 500, 'halfway');
      up = true;
    }
    await all((status) => status < 500, 'back');
    await relayed.close();
    cut();
    await new Promise((resolve) => relay.close(resolve));
    app = newApp();
    expect(problems).toEqual([]);
  }, 60_000);
});

describe('after all of that', () => {
  it('the sweep got past validation: every route also gave an answer that is not a refusal of the input', () => {
    const passed = routes.filter((key) => [...seen].some(([answer]) => answer.startsWith(`${key} 2`)));
    if (process.env['SHOW_SWEEP'] === '1') console.log(JSON.stringify([...seen]));
    // These need a one-time link or code, which has its own tests; here they only ever refuse.
    const refuseHere = [
      'POST /api/v1/auth/change-password', 'POST /api/v1/auth/email-verification/confirm', 'POST /api/v1/auth/invitation/accept', 'POST /api/v1/auth/invitation/preview',
      'POST /api/v1/auth/password-reset/confirm', 'POST /api/v1/integrations/:code/sign-in/exchange',
    ];
    expect(routes.filter((key) => !passed.includes(key) && !refuseHere.includes(key))).toEqual([]);
  });

  it.each(routes.filter((key) => key.startsWith('GET')))('%s still answers', async (key) => {
    const { query: _query, ...good } = GOOD[key]!();
    const required: Record<string, string> = { 'GET /api/v1/admin/search': '?q=ma', 'GET /api/v1/admin/renewals/calendar/day': '?date=2026-12-31' };
    let res = await send(key, good, { query: required[key] ?? '' });
    if (res.statusCode === 429) {
      await freshApp();
      res = await send(key, good, { query: required[key] ?? '' });
    }
    expect(res.statusCode, res.body.slice(0, 300)).toBeLessThan(400);
  });
});
