/**
 * Signs in as EVERY demo account over real HTTP against a running API and checks that each one is
 * allowed and refused exactly what its role says (docs/demo-accounts.md).
 *
 *   pnpm demo:seed
 *   pnpm dev:api                         (in another terminal)
 *   pnpm --filter backend demo:verify [report.md]
 *
 * Where the expectations come from: for every check the permission the route asks for is named
 * here, and "allowed" is computed from the production role table (`permissionMatrix`). The same
 * route is then looked up in the hand-written access table (`modules/route-inventory.ts`); when
 * the two disagree the check is reported as a rule mismatch, whatever the server answers.
 *
 * Writes are aimed at ids that do not exist, so an allowed caller gets 404 (it passed the
 * permission check) and a refused one gets 403: nothing in the demo set changes. The last step
 * reads every company back and compares it with the definition to prove that.
 *
 * The API's own rate limits stay on: a 429 is waited out and the request repeated.
 */
import { writeFileSync } from 'node:fs';
import { uuidv7 } from '../../common/id.js';
import { permissionMatrix, type PlatformPermission, type TenantPermission } from '../../domain/permissions.js';
import { INVENTORY, PUBLIC, RULES, SIGNED, type RouteCaller } from '../../modules/route-inventory.js';
import { demoAccounts, demoPassword, type DemoAccount } from './demo-seed.js';
import { DEMO_COMPANIES, DEMO_STAFF, demoEmail, demoId, memberNumber, membersOf, type DemoCompany } from './demo-set.js';

const API = process.env['DEMO_VERIFY_API'] ?? `http://127.0.0.1:${process.env['API_PORT'] ?? '4000'}/api/v1`;
const ORIGIN = new URL(process.env['WEB_ORIGIN'] ?? 'http://localhost:5173').origin;
const PASSWORD = demoPassword(process.env);
const reportPath = process.argv[2];

const print = (line = ''): void => void process.stdout.write(`${line}\n`);
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

interface Answer {
  status: number;
  body: unknown;
  cookie: string | null;
}

let requests = 0;
let waits = 0;

async function call(method: string, path: string, options: { token?: string; body?: unknown; cookie?: string } = {}): Promise<Answer> {
  for (let attempt = 0; ; attempt += 1) {
    requests += 1;
    const response = await fetch(`${API}${path}`, {
      method,
      headers: {
        origin: ORIGIN,
        'user-agent': 'AXOR demo verify',
        ...(options.body !== undefined && { 'content-type': 'application/json' }),
        ...(options.token !== undefined && { authorization: `Bearer ${options.token}` }),
        ...(options.cookie !== undefined && { cookie: options.cookie }),
      },
      ...(options.body !== undefined && { body: JSON.stringify(options.body) }),
    });
    if (response.status === 429 && attempt < 8) {
      // The server's own limit: wait as long as it says, then ask again.
      const seconds = Number(response.headers.get('retry-after') ?? '5');
      waits += 1;
      await response.arrayBuffer();
      await sleep((Number.isFinite(seconds) ? seconds : 5) * 1000 + 500);
      continue;
    }
    const text = await response.text();
    let body: unknown = text;
    if ((response.headers.get('content-type') ?? '').includes('json')) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
    const setCookie = response.headers.getSetCookie()[0];
    return { status: response.status, body, cookie: setCookie === undefined ? null : (setCookie.split(';')[0] ?? null) };
  }
}

const dataOf = <T>(answer: Answer): T => (answer.body as { data: T }).data;

// ---- The checks --------------------------------------------------------------------------------

interface Check {
  /** The permission group the check stands for. */
  group: string;
  title: string;
  kind: 'allowed-read' | 'write';
  scope: 'platform' | 'tenant' | 'any';
  needs: readonly (PlatformPermission | TenantPermission)[];
  /** `METHOD /api/v1/...` as written in the route inventory. */
  route: string;
  method: string;
  path: string | ((account: Session) => string);
  body?: unknown | ((account: Session) => unknown);
  /** What an allowed caller gets. */
  ok: readonly number[];
}

interface Session {
  account: DemoAccount;
  token: string;
  cookie: string;
  userId: string;
  tenantId: string | null;
  company: DemoCompany | null;
}

const missing = (): string => uuidv7();
const month = new Date().toISOString().slice(0, 7);

const PLATFORM_CHECKS: Check[] = [
  { group: 'platform:tenants:read', title: 'list companies', kind: 'allowed-read', scope: 'platform', needs: ['platform:tenants:read', 'platform:subscriptions:read'], route: 'GET /api/v1/admin/tenants', method: 'GET', path: '/admin/tenants', ok: [200] },
  { group: 'platform:tenants:read', title: 'dashboard figures', kind: 'allowed-read', scope: 'platform', needs: ['platform:tenants:read', 'platform:subscriptions:read'], route: 'GET /api/v1/admin/dashboard', method: 'GET', path: '/admin/dashboard', ok: [200] },
  { group: 'platform:tenants:read', title: 'overview', kind: 'allowed-read', scope: 'platform', needs: ['platform:tenants:read', 'platform:subscriptions:read'], route: 'GET /api/v1/admin/overview', method: 'GET', path: '/admin/overview', ok: [200] },
  { group: 'platform:tenants:read', title: 'company profile (demo company 2)', kind: 'allowed-read', scope: 'platform', needs: ['platform:tenants:read', 'platform:subscriptions:read'], route: 'GET /api/v1/admin/tenants/:id', method: 'GET', path: `/admin/tenants/${demoId('tenant', 2)}`, ok: [200] },
  { group: 'platform:tenants:read', title: 'company history', kind: 'allowed-read', scope: 'platform', needs: ['platform:tenants:read', 'platform:subscriptions:read'], route: 'GET /api/v1/admin/tenants/:id/events', method: 'GET', path: `/admin/tenants/${demoId('tenant', 2)}/events`, ok: [200] },
  { group: 'platform:tenants:read', title: 'search companies', kind: 'allowed-read', scope: 'platform', needs: ['platform:tenants:read', 'platform:subscriptions:read'], route: 'GET /api/v1/admin/search', method: 'GET', path: `/admin/search?q=${encodeURIComponent('تجريبية')}`, ok: [200] },
  { group: 'platform:tenants:read', title: 'permission matrix', kind: 'allowed-read', scope: 'platform', needs: ['platform:tenants:read', 'platform:subscriptions:read'], route: 'GET /api/v1/admin/permissions', method: 'GET', path: '/admin/permissions', ok: [200] },
  { group: 'platform:users:read', title: 'members of a company', kind: 'allowed-read', scope: 'platform', needs: ['platform:tenants:read', 'platform:subscriptions:read', 'platform:users:read'], route: 'GET /api/v1/admin/tenants/:id/members', method: 'GET', path: `/admin/tenants/${demoId('tenant', 2)}/members`, ok: [200] },
  { group: 'platform:subscriptions:read', title: 'list subscriptions', kind: 'allowed-read', scope: 'platform', needs: ['platform:subscriptions:read'], route: 'GET /api/v1/admin/subscriptions', method: 'GET', path: '/admin/subscriptions', ok: [200] },
  { group: 'platform:subscriptions:read', title: 'renewals list', kind: 'allowed-read', scope: 'platform', needs: ['platform:tenants:read', 'platform:subscriptions:read'], route: 'GET /api/v1/admin/renewals', method: 'GET', path: '/admin/renewals?within=30&includeOverdue=true', ok: [200] },
  { group: 'platform:subscriptions:read', title: 'renewal calendar', kind: 'allowed-read', scope: 'platform', needs: ['platform:tenants:read', 'platform:subscriptions:read'], route: 'GET /api/v1/admin/renewals/calendar', method: 'GET', path: `/admin/renewals/calendar?month=${month}`, ok: [200] },
  { group: 'platform:subscriptions:read', title: '30-day forecast', kind: 'allowed-read', scope: 'platform', needs: ['platform:tenants:read', 'platform:subscriptions:read'], route: 'GET /api/v1/admin/renewals/forecast', method: 'GET', path: '/admin/renewals/forecast', ok: [200] },
  { group: 'platform:subscriptions:manage', title: 'renew a subscription', kind: 'write', scope: 'platform', needs: ['platform:subscriptions:manage'], route: 'POST /api/v1/admin/subscriptions/:id/renew', method: 'POST', path: () => `/admin/subscriptions/${missing()}/renew`, body: { days: 30 }, ok: [404] },
  { group: 'platform:subscriptions:manage', title: 'cancel a subscription', kind: 'write', scope: 'platform', needs: ['platform:subscriptions:manage'], route: 'POST /api/v1/admin/subscriptions/:id/cancel', method: 'POST', path: () => `/admin/subscriptions/${missing()}/cancel`, body: {}, ok: [404] },
  { group: 'platform:subscriptions:manage', title: 'change a plan', kind: 'write', scope: 'platform', needs: ['platform:subscriptions:manage'], route: 'POST /api/v1/admin/subscriptions/:id/change-plan', method: 'POST', path: () => `/admin/subscriptions/${missing()}/change-plan`, body: { planCode: 'basic' }, ok: [404] },
  { group: 'platform:tenants:manage', title: 'suspend a company', kind: 'write', scope: 'platform', needs: ['platform:tenants:manage'], route: 'POST /api/v1/admin/tenants/:id/suspend', method: 'POST', path: () => `/admin/tenants/${missing()}/suspend`, body: { reason: 'demo verification', currentPassword: PASSWORD }, ok: [404] },
  { group: 'platform:tenants:manage', title: 'reactivate a company', kind: 'write', scope: 'platform', needs: ['platform:tenants:manage'], route: 'POST /api/v1/admin/tenants/:id/reactivate', method: 'POST', path: () => `/admin/tenants/${missing()}/reactivate`, body: {}, ok: [404] },
  { group: 'platform:tenants:manage', title: 'edit company contact and note', kind: 'write', scope: 'platform', needs: ['platform:tenants:manage'], route: 'PATCH /api/v1/admin/tenants/:id', method: 'PATCH', path: () => `/admin/tenants/${missing()}`, body: { city: 'القاهرة' }, ok: [404] },
  { group: 'platform:plans:manage', title: 'read the catalog editor', kind: 'allowed-read', scope: 'platform', needs: ['platform:plans:manage'], route: 'GET /api/v1/admin/catalog', method: 'GET', path: '/admin/catalog', ok: [200] },
  { group: 'platform:plans:manage', title: 'edit a product', kind: 'write', scope: 'platform', needs: ['platform:plans:manage'], route: 'PATCH /api/v1/admin/catalog/products/:id', method: 'PATCH', path: () => `/admin/catalog/products/${missing()}`, body: { name: 'x' }, ok: [404, 400] },
  { group: 'platform:audit:read', title: 'audit trail', kind: 'allowed-read', scope: 'platform', needs: ['platform:audit:read'], route: 'GET /api/v1/admin/audit-logs', method: 'GET', path: '/admin/audit-logs', ok: [200] },
  { group: 'platform:site:manage', title: 'home page editor', kind: 'allowed-read', scope: 'platform', needs: ['platform:site:manage'], route: 'GET /api/v1/admin/site/home', method: 'GET', path: '/admin/site/home', ok: [200] },
  { group: 'platform:settings:read', title: 'platform settings', kind: 'allowed-read', scope: 'platform', needs: ['platform:settings:read'], route: 'GET /api/v1/admin/settings', method: 'GET', path: '/admin/settings', ok: [200] },
  { group: 'platform:export', title: 'export companies CSV', kind: 'allowed-read', scope: 'platform', needs: ['platform:export'], route: 'GET /api/v1/admin/exports/companies.csv', method: 'GET', path: '/admin/exports/companies.csv', ok: [200] },
  { group: 'platform:users:manage', title: 'list platform staff', kind: 'allowed-read', scope: 'platform', needs: ['platform:users:manage'], route: 'GET /api/v1/admin/platform-users', method: 'GET', path: '/admin/platform-users', ok: [200] },
  { group: 'platform:users:manage', title: 'disable a staff account', kind: 'write', scope: 'platform', needs: ['platform:users:manage'], route: 'POST /api/v1/admin/platform-users/:id/disable', method: 'POST', path: () => `/admin/platform-users/${missing()}/disable`, body: { currentPassword: PASSWORD }, ok: [404] },
];

const TENANT_CHECKS: Check[] = [
  { group: 'tenant:read', title: 'own company profile', kind: 'allowed-read', scope: 'tenant', needs: ['tenant:read'], route: 'GET /api/v1/company/profile', method: 'GET', path: '/company/profile', ok: [200] },
  // Sends the city the company already has: an allowed caller gets 200 and nothing changes.
  { group: 'tenant:update', title: 'edit own company contact', kind: 'write', scope: 'tenant', needs: ['tenant:update'], route: 'PATCH /api/v1/company/profile', method: 'PATCH', path: '/company/profile', body: (s: Session) => ({ city: s.company?.filled === true ? (s.company.city ?? null) : null }), ok: [200] },
  { group: 'users:read', title: 'list members', kind: 'allowed-read', scope: 'tenant', needs: ['users:read'], route: 'GET /api/v1/members', method: 'GET', path: '/members', ok: [200] },
  { group: 'users:read', title: 'seat usage', kind: 'allowed-read', scope: 'tenant', needs: ['users:read'], route: 'GET /api/v1/members/usage', method: 'GET', path: '/members/usage', ok: [200] },
  { group: 'users:update', title: "change a member's role", kind: 'write', scope: 'tenant', needs: ['users:update'], route: 'PATCH /api/v1/members/:id/role', method: 'PATCH', path: () => `/members/${missing()}/role`, body: { role: 'member' }, ok: [404] },
  { group: 'users:disable', title: 'disable a member', kind: 'write', scope: 'tenant', needs: ['users:disable'], route: 'POST /api/v1/members/:id/disable', method: 'POST', path: () => `/members/${missing()}/disable`, body: {}, ok: [404] },
  { group: 'users:disable', title: 'enable a member', kind: 'write', scope: 'tenant', needs: ['users:disable'], route: 'POST /api/v1/members/:id/enable', method: 'POST', path: () => `/members/${missing()}/enable`, body: {}, ok: [404] },
  { group: 'subscription:read', title: 'own subscriptions', kind: 'allowed-read', scope: 'tenant', needs: ['subscription:read'], route: 'GET /api/v1/subscriptions', method: 'GET', path: '/subscriptions', ok: [200] },
  // A product code that does not exist: the owner passes the permission check and gets 404.
  { group: 'subscription:manage', title: 'start a trial', kind: 'write', scope: 'tenant', needs: ['subscription:manage'], route: 'POST /api/v1/subscriptions/trial', method: 'POST', path: '/subscriptions/trial', body: { productCode: 'no-such-system', planCode: 'none' }, ok: [404] },
  { group: 'subscription:manage', title: 'cancel a subscription', kind: 'write', scope: 'tenant', needs: ['subscription:manage'], route: 'POST /api/v1/subscriptions/:productCode/cancel', method: 'POST', path: '/subscriptions/no-such-system/cancel', body: {}, ok: [404] },
];

const ACCOUNT_CHECKS: Check[] = [
  { group: 'signed-in', title: 'own account', kind: 'allowed-read', scope: 'any', needs: [], route: 'GET /api/v1/auth/me', method: 'GET', path: '/auth/me', ok: [200] },
  { group: 'signed-in', title: 'own sessions', kind: 'allowed-read', scope: 'any', needs: [], route: 'GET /api/v1/auth/sessions', method: 'GET', path: '/auth/sessions', ok: [200] },
];

const ALL_CHECKS = [...ACCOUNT_CHECKS, ...PLATFORM_CHECKS, ...TENANT_CHECKS];

function callerOf(account: DemoAccount): RouteCaller {
  if (account.scope === 'platform') return `platform${account.role[0]?.toUpperCase()}${account.role.slice(1)}` as RouteCaller;
  return ({ owner: 'tenantOwner', admin: 'tenantAdmin', member: 'tenantMember', read_only: 'tenantReadOnly' } as const)[account.role as 'owner'];
}

/** Allowed according to the production role table. */
function allowedByMatrix(check: Check, account: DemoAccount): boolean {
  if (check.scope === 'any') return true;
  if ((check.scope === 'platform') !== (account.scope === 'platform')) return false;
  const matrix = permissionMatrix();
  const granted: readonly string[] =
    account.scope === 'platform' ? matrix.platform[account.role as 'owner'] : matrix.tenant[account.role as 'owner'];
  return check.needs.every((permission) => granted.includes(permission));
}

/** Allowed according to the hand-written route inventory. */
function allowedByInventory(check: Check, account: DemoAccount): boolean | null {
  const rule = INVENTORY[check.route];
  if (rule === undefined) return null;
  if (rule === PUBLIC) return true;
  // Signed by a linked system, never a person's token (ADR-0063).
  if (rule === SIGNED) return false;
  return (RULES[rule] as readonly RouteCaller[]).includes(callerOf(account));
}

// ---- Results -----------------------------------------------------------------------------------

interface Result {
  account: string;
  role: string;
  group: string;
  title: string;
  expected: string;
  got: string;
  pass: boolean;
}

const results: Result[] = [];
const defects: string[] = [];

function record(account: DemoAccount, group: string, title: string, expected: string, got: string, pass: boolean): void {
  results.push({ account: account.email, role: `${account.scope} ${account.role}`, group, title, expected, got, pass });
  if (!pass) defects.push(`${account.email} (${account.scope} ${account.role}) — ${group} / ${title}: expected ${expected}, got ${got}`);
}

async function signIn(account: DemoAccount): Promise<Session | null> {
  const answer = await call('POST', '/auth/login', { body: { email: account.email, password: PASSWORD } });
  if (!account.canSignIn) {
    record(account, 'sign-in', `refused (${account.status === 'active' ? 'company suspended' : account.status})`, '401', String(answer.status), answer.status === 401);
    return null;
  }
  if (answer.status !== 200 || answer.cookie === null) {
    record(account, 'sign-in', 'signs in with the demo password', '200', String(answer.status), false);
    return null;
  }
  const data = dataOf<{ accessToken: string; user: { id: string; kind: string; role: string; tenantId: string | null; mustChangePassword: boolean } }>(answer);
  const company = DEMO_COMPANIES.find((candidate) => candidate.key === account.companyKey) ?? null;
  const expectedTenant = company === null ? null : demoId('tenant', company.n);
  const shape = `${data.user.kind} ${data.user.role}, company ${data.user.tenantId ?? 'none'}, mustChangePassword ${String(data.user.mustChangePassword)}`;
  const wanted = `${account.scope === 'platform' ? 'platform' : 'tenant'} ${account.role}, company ${expectedTenant ?? 'none'}, mustChangePassword false`;
  record(account, 'sign-in', 'signs in straight to its role, no forced password change', wanted, shape, shape === wanted);
  return { account, token: data.accessToken, cookie: answer.cookie, userId: data.user.id, tenantId: data.user.tenantId, company };
}

async function runChecks(session: Session): Promise<void> {
  for (const check of ALL_CHECKS) {
    const allowed = allowedByMatrix(check, session.account);
    const inventory = allowedByInventory(check, session.account);
    if (inventory === null || inventory !== allowed) {
      record(session.account, check.group, `${check.title}: RULES DISAGREE`, `matrix says ${allowed ? 'allowed' : 'refused'}`, `route inventory says ${inventory === null ? 'route not listed' : inventory ? 'allowed' : 'refused'}`, false);
      continue;
    }
    const path = typeof check.path === 'function' ? check.path(session) : check.path;
    const body = typeof check.body === 'function' ? (check.body as (s: Session) => unknown)(session) : check.body;
    const answer = await call(check.method, path, { token: session.token, ...(body !== undefined && { body }) });
    const expected = allowed ? check.ok.join(' or ') : '403';
    const pass = allowed ? check.ok.includes(answer.status) : answer.status === 403;
    record(session.account, check.group, `${check.title} [${allowed ? 'allowed' : 'refused'}]`, expected, String(answer.status), pass);
  }
}

/** A company account sees its own company only, and cannot reach into another demo company. */
async function isolation(session: Session): Promise<void> {
  const { account, company } = session;
  if (company === null) return;
  const granted = permissionMatrix().tenant[account.role as 'owner'] as readonly string[];
  const other = DEMO_COMPANIES.find((candidate) => candidate.n === (company.n === 2 ? 3 : 2)) as DemoCompany;
  const otherOwnerId = demoId('user', memberNumber(other, 0));

  const profile = await call('GET', '/company/profile', { token: session.token });
  const name = profile.status === 200 ? dataOf<{ name: string }>(profile).name : `status ${profile.status}`;
  record(account, 'isolation', 'profile is its own company', company.name, name, name === company.name);
  if (profile.status === 200) {
    const text = JSON.stringify(profile.body);
    record(account, 'isolation', 'profile never carries the staff note', 'no staffNote', text.includes('staffNote') || text.includes('ملاحظة تجريبية') ? 'staff note present' : 'no staffNote', !text.includes('staffNote') && !text.includes('ملاحظة تجريبية'));
  }

  if (granted.includes('users:read')) {
    const members = await call('GET', '/members?limit=100', { token: session.token });
    const emails = members.status === 200 ? dataOf<Array<{ email: string }>>(members).map((member) => member.email).sort() : [];
    const expected = membersOf(company, 9).map((member) => demoEmail(member.local)).sort();
    record(account, 'isolation', 'member list is exactly its own company', `${expected.length} own members`, `${emails.length} members${JSON.stringify(emails) === JSON.stringify(expected) ? '' : ' (different set)'}`, JSON.stringify(emails) === JSON.stringify(expected));
  }

  const subs = await call('GET', '/subscriptions', { token: session.token });
  const count = subs.status === 200 ? dataOf<unknown[]>(subs).length : -1;
  record(account, 'isolation', 'sees only its own subscriptions', String(company.subscription === null ? 0 : 1), String(count), count === (company.subscription === null ? 0 : 1));

  // Reaching for a person of ANOTHER company by id: a manager gets "not found", everybody else 403.
  const manage = granted.includes('users:update');
  const role = await call('PATCH', `/members/${otherOwnerId}/role`, { token: session.token, body: { role: 'member' } });
  record(account, 'isolation', "cannot change another company's member", manage ? '404' : '403', String(role.status), role.status === (manage ? 404 : 403));
  const disable = await call('POST', `/members/${otherOwnerId}/disable`, { token: session.token, body: {} });
  record(account, 'isolation', "cannot disable another company's member", manage ? '404' : '403', String(disable.status), disable.status === (manage ? 404 : 403));
  const staffView = await call('GET', `/admin/tenants/${demoId('tenant', other.n)}`, { token: session.token });
  record(account, 'isolation', "cannot open another company through the staff route", '403', String(staffView.status), staffView.status === 403);
}

/** The finer rules inside one role: what a company admin and a platform owner may not do. */
async function finerRules(session: Session): Promise<void> {
  const { account } = session;
  if (account.email === demoEmail('active.admin')) {
    const company = DEMO_COMPANIES[1] as DemoCompany;
    const ownerId = demoId('user', memberNumber(company, 0));
    const memberId = demoId('user', memberNumber(company, 2));
    const demote = await call('PATCH', `/members/${ownerId}/role`, { token: session.token, body: { role: 'member' } });
    record(account, 'member policy', 'a company admin cannot change the owner', '403', String(demote.status), demote.status === 403);
    const promote = await call('PATCH', `/members/${memberId}/role`, { token: session.token, body: { role: 'admin' } });
    record(account, 'member policy', 'a company admin cannot make somebody an admin', '403', String(promote.status), promote.status === 403);
    const disableOwner = await call('POST', `/members/${ownerId}/disable`, { token: session.token, body: {} });
    record(account, 'member policy', 'a company admin cannot disable the owner', '403', String(disableOwner.status), disableOwner.status === 403);
  }
  if (account.email === demoEmail('active.owner')) {
    const disableSelf = await call('POST', `/members/${session.userId}/disable`, { token: session.token, body: {} });
    record(account, 'member policy', 'the only owner cannot disable itself', '409', String(disableSelf.status), disableSelf.status === 409);
  }
  if (account.email === demoEmail('platform.owner')) {
    const disableSelf = await call('POST', `/admin/platform-users/${session.userId}/disable`, { token: session.token, body: { currentPassword: PASSWORD } });
    record(account, 'staff policy', 'a platform owner cannot disable itself', '409', String(disableSelf.status), disableSelf.status === 409);
  }
}

/** Read every company back as the platform owner: the checks above changed nothing. */
async function unchanged(owner: Session): Promise<void> {
  for (const company of DEMO_COMPANIES) {
    const tenantId = demoId('tenant', company.n);
    const detail = await call('GET', `/admin/tenants/${tenantId}`, { token: owner.token });
    const members = await call('GET', `/admin/tenants/${tenantId}/members?limit=100`, { token: owner.token });
    const got = {
      name: detail.status === 200 ? dataOf<{ name: string }>(detail).name : null,
      status: detail.status === 200 ? dataOf<{ status: string }>(detail).status : null,
      members:
        members.status === 200
          ? dataOf<Array<{ email: string; tenantRole?: string; role?: string; status: string }>>(members)
              .map((member) => `${member.email}|${member.tenantRole ?? member.role ?? ''}|${member.status}`)
              .sort()
          : [],
    };
    const want = {
      name: company.name,
      status: company.status,
      members: membersOf(company, 9).map((member) => `${demoEmail(member.local)}|${member.role}|${member.status}`).sort(),
    };
    const same = JSON.stringify(got) === JSON.stringify(want);
    record(owner.account, 'end state', `${company.name}: unchanged after all checks`, 'as seeded', same ? 'as seeded' : JSON.stringify(got), same);
  }
}

async function main(): Promise<void> {
  const health = await call('GET', '/health/ready');
  if (health.status !== 200) throw new Error(`the API at ${API} is not ready (status ${health.status})`);
  const accounts = demoAccounts();
  print(`Verifying ${accounts.length} demo accounts against ${API} (origin ${ORIGIN})`);
  const started = Date.now();
  let ownerSession: Session | null = null;
  for (const account of accounts) {
    const session = await signIn(account);
    if (session === null) continue;
    await runChecks(session);
    await isolation(session);
    await finerRules(session);
    if (account.email === demoEmail(DEMO_STAFF[0]!.local)) {
      ownerSession = session;
      continue; // signed out at the very end, after the end-state read
    }
    const out = await call('POST', '/auth/logout', { cookie: session.cookie });
    record(account, 'sign-out', 'signs out', '204', String(out.status), out.status === 204);
    const after = await call('POST', '/auth/refresh', { cookie: session.cookie });
    record(account, 'sign-out', 'the session is dead after sign-out', '401', String(after.status), after.status === 401);
    print(`  ${account.email}: ${results.filter((result) => result.account === account.email && !result.pass).length} failures`);
  }
  if (ownerSession !== null) {
    await unchanged(ownerSession);
    const out = await call('POST', '/auth/logout', { cookie: ownerSession.cookie });
    record(ownerSession.account, 'sign-out', 'signs out', '204', String(out.status), out.status === 204);
  }

  const failed = results.filter((result) => !result.pass);
  const seconds = Math.round((Date.now() - started) / 1000);
  print();
  print(`${results.length} checks, ${failed.length} failures; ${requests} requests, ${waits} waits for the API's own rate limit; ${seconds} s.`);
  for (const defect of defects) print(`  FAIL ${defect}`);
  if (reportPath !== undefined) writeFileSync(reportPath, markdown(accounts, seconds));
  if (failed.length > 0) process.exitCode = 1;
}

function markdown(accounts: DemoAccount[], seconds: number): string {
  const lines: string[] = [];
  const failed = results.filter((result) => !result.pass);
  lines.push('# Demo accounts: sign-in and permission verification', '');
  lines.push(`- Run: ${new Date().toISOString()} against \`${API}\` (a real server over HTTP; Origin \`${ORIGIN}\`).`);
  lines.push(`- Accounts: ${accounts.length} (${accounts.filter((account) => account.canSignIn).length} sign in, ${accounts.filter((account) => !account.canSignIn).length} are refused by design).`);
  lines.push(`- Checks: **${results.length}**, failures: **${failed.length}**. Requests: ${requests}; waits for the API's own rate limit: ${waits}; ${seconds} s.`);
  lines.push('- Expectations: computed from `domain/permissions.ts` (`permissionMatrix`) per route permission, cross-checked against `modules/route-inventory.ts`.', '');
  lines.push('## Per account', '', '| account | role | checks | allowed (passed) | refused (passed) | failures |', '|---|---|---|---|---|---|');
  for (const account of accounts) {
    const mine = results.filter((result) => result.account === account.email);
    const allowed = mine.filter((result) => result.title.endsWith('[allowed]'));
    const refused = mine.filter((result) => result.title.endsWith('[refused]'));
    lines.push(
      `| ${account.email} | ${account.scope} ${account.role} | ${mine.length} | ${allowed.filter((r) => r.pass).length}/${allowed.length} | ${refused.filter((r) => r.pass).length}/${refused.length} | ${mine.filter((r) => !r.pass).length} |`,
    );
  }
  lines.push('', '## Per role and permission group (allowed = passes the permission check, refused = 403)', '');
  const roles = [...new Set(results.map((result) => result.role))];
  const groups = [...new Set(ALL_CHECKS.map((check) => check.group))];
  lines.push(`| permission group | ${roles.join(' | ')} |`, `|---|${roles.map(() => '---').join('|')}|`);
  for (const group of groups) {
    const cells = roles.map((role) => {
      const mine = results.filter((result) => result.role === role && result.group === group);
      if (mine.length === 0) return '-';
      const allowed = mine.filter((result) => result.title.endsWith('[allowed]')).length;
      const refused = mine.filter((result) => result.title.endsWith('[refused]')).length;
      const bad = mine.filter((result) => !result.pass).length;
      return `${allowed > 0 ? `allowed ×${allowed}` : ''}${allowed > 0 && refused > 0 ? ', ' : ''}${refused > 0 ? `refused ×${refused}` : ''}${bad > 0 ? ` **FAIL ×${bad}**` : ''}`;
    });
    lines.push(`| ${group} | ${cells.join(' | ')} |`);
  }
  lines.push('', '## Failures', '');
  if (failed.length === 0) lines.push('None.');
  for (const defect of defects) lines.push(`- ${defect}`);
  lines.push('', '## Every check', '', '| account | group | check | expected | got | result |', '|---|---|---|---|---|---|');
  for (const result of results) {
    lines.push(`| ${result.account} | ${result.group} | ${result.title} | ${result.expected} | ${result.got} | ${result.pass ? 'pass' : '**FAIL**'} |`);
  }
  return `${lines.join('\n')}\n`;
}

await main();
