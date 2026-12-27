// The access table of the whole API, written out by hand (NOT derived from the production
// permission table, so a mistake there cannot hide here). Two readers:
//   - route-guard.integration.test.ts proves every registered route is listed and answers each
//     caller exactly as the table says;
//   - api-reference.test.ts keeps docs/api/routes.md equal to this table.
// Not imported by production code.
export const ROUTE_CALLERS = [
  'tenantOwner',
  'tenantAdmin',
  'tenantMember',
  'tenantReadOnly',
  'platformOwner',
  'platformAdmin',
  'platformSupport',
] as const;
export type RouteCaller = (typeof ROUTE_CALLERS)[number];
const everyone: RouteCaller[] = [...ROUTE_CALLERS];

/** Who may pass each access rule. Written out by hand, not derived from the production table. */
export const RULES = {
  'signed-in': everyone,
  'company-reads-subscriptions': ['tenantOwner', 'tenantAdmin', 'tenantMember', 'tenantReadOnly'],
  'company-manages-subscriptions': ['tenantOwner'],
  'staff-reads-subscriptions': ['platformOwner', 'platformAdmin', 'platformSupport'],
  'staff-manages-subscriptions': ['platformOwner', 'platformAdmin'],
  'staff-manages-catalog': ['platformOwner', 'platformAdmin'],
  'staff-reads-audit': ['platformOwner', 'platformAdmin'],
  'company-reads-members': ['tenantOwner', 'tenantAdmin', 'tenantMember'],
  'company-manages-members': ['tenantOwner', 'tenantAdmin'],
  'staff-reads-tenants': ['platformOwner', 'platformAdmin', 'platformSupport'],
  'staff-reads-overview': ['platformOwner', 'platformAdmin', 'platformSupport'],
  'staff-manages-tenants': ['platformOwner', 'platformAdmin'],
  'staff-manages-site': ['platformOwner', 'platformAdmin'],
  // Round 5 (ADR-0048, ADR-0049).
  'company-reads-profile': ['tenantOwner', 'tenantAdmin', 'tenantMember', 'tenantReadOnly'],
  'company-manages-profile': ['tenantOwner', 'tenantAdmin'],
  'staff-reads-dashboard': ['platformOwner', 'platformAdmin', 'platformSupport'],
  'staff-reads-settings': ['platformOwner', 'platformAdmin'],
  'staff-exports': ['platformOwner', 'platformAdmin'],
  'owner-manages-staff': ['platformOwner'],
  'company-reads-audit': ['tenantOwner', 'tenantAdmin'],
  // Linked systems (ADR-0063).
  'company-reads-systems': ['tenantOwner', 'tenantAdmin', 'tenantMember', 'tenantReadOnly'],
  'company-opens-systems': ['tenantOwner', 'tenantAdmin'],
  // Requests, notices and notifications (ADR-0066).
  'company-reads-support': ['tenantOwner', 'tenantAdmin', 'tenantMember', 'tenantReadOnly'],
  'company-writes-support': ['tenantOwner', 'tenantAdmin', 'tenantMember'],
  'staff-answers-support': ['platformOwner', 'platformAdmin', 'platformSupport'],
  'staff-manages-announcements': ['platformOwner', 'platformAdmin'],
  // A staff member's own second factor (ADR-0064).
  'staff-own-mfa': ['platformOwner', 'platformAdmin', 'platformSupport'],
} satisfies Record<string, RouteCaller[]>;
export type RouteRule = keyof typeof RULES;

/**
 * The only protected routes an account that must still change its password may call (ADR-0048).
 * Every other protected route answers 403 `PASSWORD_CHANGE_REQUIRED` to it, whatever its role.
 */
export const PENDING_PASSWORD_CHANGE_ALLOWED = [
  'GET /api/v1/auth/me',
  'POST /api/v1/auth/change-password',
] as const;

/**
 * The only protected routes a staff account that still owes its authenticator app may call
 * (ADR-0064). Every other protected route answers 403 `MFA_SETUP_REQUIRED` to it. The password
 * change is here because a new account owes both, and the password comes first.
 */
export const PENDING_MFA_SETUP_ALLOWED = [
  'GET /api/v1/auth/me',
  'POST /api/v1/auth/change-password',
  'GET /api/v1/auth/mfa',
  'POST /api/v1/auth/mfa/setup',
  'POST /api/v1/auth/mfa/setup/confirm',
] as const;

export const PUBLIC = 'public';
/** Called by linked systems, not people: no user token, a request signed with the system's secret (ADR-0063). */
export const SIGNED = 'system-signed';
export const INVENTORY: Record<string, RouteRule | typeof PUBLIC | typeof SIGNED> = {
  'GET /api/v1/health': PUBLIC,
  'GET /api/v1/health/ready': PUBLIC,
  'GET /api/v1/catalog/products': PUBLIC,
  'GET /api/v1/catalog/products/:productCode/plans': PUBLIC,
  'POST /api/v1/auth/register': PUBLIC,
  'POST /api/v1/auth/login': PUBLIC,
  'POST /api/v1/auth/refresh': PUBLIC,
  'POST /api/v1/auth/logout': PUBLIC,
  'GET /api/v1/auth/me': 'signed-in',
  'PATCH /api/v1/auth/me': 'signed-in',
  'POST /api/v1/auth/change-password': 'signed-in',
  'GET /api/v1/auth/sessions': 'signed-in',
  'POST /api/v1/auth/sessions/revoke-others': 'signed-in',
  'POST /api/v1/auth/password-reset/request': PUBLIC,
  'POST /api/v1/auth/password-reset/confirm': PUBLIC,
  'POST /api/v1/auth/email-verification/request': 'signed-in',
  'POST /api/v1/auth/email-verification/confirm': PUBLIC,
  // The one-time link is the credential (ADR-0066).
  'POST /api/v1/auth/invitation/preview': PUBLIC,
  'POST /api/v1/auth/invitation/accept': PUBLIC,
  'GET /api/v1/site/home': PUBLIC,
  'GET /api/v1/site/pages/:key': PUBLIC,
  'GET /api/v1/admin/site/home': 'staff-manages-site',
  'PUT /api/v1/admin/site/home': 'staff-manages-site',
  'GET /api/v1/admin/site/pages/:key': 'staff-manages-site',
  'PUT /api/v1/admin/site/pages/:key': 'staff-manages-site',
  'GET /api/v1/media/:name': PUBLIC,
  'GET /api/v1/admin/media': 'staff-manages-site',
  'POST /api/v1/admin/media': 'staff-manages-site',
  'DELETE /api/v1/admin/media/:id': 'staff-manages-site',
  'GET /api/v1/subscriptions': 'company-reads-subscriptions',
  'POST /api/v1/subscriptions/trial': 'company-manages-subscriptions',
  'POST /api/v1/subscriptions/:productCode/cancel': 'company-manages-subscriptions',
  'GET /api/v1/admin/subscriptions': 'staff-reads-subscriptions',
  'POST /api/v1/admin/tenants/:id/subscriptions': 'staff-manages-subscriptions',
  'POST /api/v1/admin/subscriptions/:id/activate': 'staff-manages-subscriptions',
  'POST /api/v1/admin/subscriptions/:id/cancel': 'staff-manages-subscriptions',
  'POST /api/v1/admin/subscriptions/:id/extend-trial': 'staff-manages-subscriptions',
  'GET /api/v1/admin/catalog': 'staff-manages-catalog',
  'POST /api/v1/admin/catalog/products': 'staff-manages-catalog',
  'PATCH /api/v1/admin/catalog/products/:id': 'staff-manages-catalog',
  'POST /api/v1/admin/catalog/products/:id/activities': 'staff-manages-catalog',
  'PATCH /api/v1/admin/catalog/activities/:id': 'staff-manages-catalog',
  'POST /api/v1/admin/catalog/products/:id/plans': 'staff-manages-catalog',
  'POST /api/v1/admin/catalog/plans/:id/versions': 'staff-manages-catalog',
  'PATCH /api/v1/admin/catalog/plans/:id': 'staff-manages-catalog',
  'GET /api/v1/admin/audit-logs': 'staff-reads-audit',
  'GET /api/v1/members': 'company-reads-members',
  'GET /api/v1/members/usage': 'company-reads-members',
  'POST /api/v1/members/invitations': 'company-manages-members',
  'POST /api/v1/members/:id/invitation': 'company-manages-members',
  'DELETE /api/v1/members/:id/invitation': 'company-manages-members',
  'PATCH /api/v1/members/:id/role': 'company-manages-members',
  'POST /api/v1/members/:id/disable': 'company-manages-members',
  'POST /api/v1/members/:id/enable': 'company-manages-members',
  'GET /api/v1/admin/tenants': 'staff-reads-tenants',
  'POST /api/v1/admin/tenants': 'staff-manages-tenants',
  'POST /api/v1/admin/tenants/:id/owner-invitation': 'staff-manages-tenants',
  'POST /api/v1/admin/tenants/:id/suspend': 'staff-manages-tenants',
  'POST /api/v1/admin/tenants/:id/reactivate': 'staff-manages-tenants',
  'GET /api/v1/admin/overview': 'staff-reads-overview',
  'GET /api/v1/company/profile': 'company-reads-profile',
  'PATCH /api/v1/company/profile': 'company-manages-profile',
  'GET /api/v1/company/audit-logs': 'company-reads-audit',
  'GET /api/v1/company/tickets': 'company-reads-support',
  'POST /api/v1/company/tickets': 'company-writes-support',
  'GET /api/v1/company/tickets/:id': 'company-reads-support',
  'POST /api/v1/company/tickets/:id/messages': 'company-writes-support',
  'POST /api/v1/company/tickets/:id/close': 'company-writes-support',
  'GET /api/v1/company/notifications': 'company-reads-support',
  'POST /api/v1/company/notifications/seen': 'company-reads-support',
  'GET /api/v1/admin/tickets': 'staff-answers-support',
  'GET /api/v1/admin/tickets/waiting': 'staff-answers-support',
  'GET /api/v1/admin/notifications': 'staff-answers-support',
  'POST /api/v1/admin/notifications/seen': 'staff-answers-support',
  'GET /api/v1/admin/tickets/:id': 'staff-answers-support',
  'POST /api/v1/admin/tickets/:id/messages': 'staff-answers-support',
  'POST /api/v1/admin/tickets/:id/close': 'staff-answers-support',
  'GET /api/v1/admin/announcements': 'staff-manages-announcements',
  'POST /api/v1/admin/announcements': 'staff-manages-announcements',
  'PATCH /api/v1/admin/announcements/:id': 'staff-manages-announcements',
  'DELETE /api/v1/admin/announcements/:id': 'staff-manages-announcements',
  'POST /api/v1/admin/announcements/:id/end': 'staff-manages-announcements',
  'GET /api/v1/admin/dashboard': 'staff-reads-dashboard',
  'GET /api/v1/admin/renewals': 'staff-reads-dashboard',
  'GET /api/v1/admin/renewals/calendar': 'staff-reads-dashboard',
  'GET /api/v1/admin/renewals/calendar/day': 'staff-reads-dashboard',
  'GET /api/v1/admin/renewals/forecast': 'staff-reads-dashboard',
  'GET /api/v1/admin/search': 'staff-reads-dashboard',
  'GET /api/v1/admin/tenants/:id': 'staff-reads-dashboard',
  'GET /api/v1/admin/tenants/:id/members': 'staff-reads-dashboard',
  'GET /api/v1/admin/tenants/:id/events': 'staff-reads-dashboard',
  'PATCH /api/v1/admin/tenants/:id': 'staff-manages-tenants',
  'GET /api/v1/admin/permissions': 'staff-reads-dashboard',
  'GET /api/v1/admin/settings': 'staff-reads-settings',
  'GET /api/v1/admin/exports/companies.csv': 'staff-exports',
  'GET /api/v1/admin/exports/renewals.csv': 'staff-exports',
  'POST /api/v1/admin/subscriptions/:id/renew': 'staff-manages-subscriptions',
  'POST /api/v1/admin/subscriptions/:id/change-plan': 'staff-manages-subscriptions',
  'GET /api/v1/admin/platform-users': 'owner-manages-staff',
  'POST /api/v1/admin/platform-users': 'owner-manages-staff',
  'PATCH /api/v1/admin/platform-users/:id/role': 'owner-manages-staff',
  'POST /api/v1/admin/platform-users/:id/disable': 'owner-manages-staff',
  'POST /api/v1/admin/platform-users/:id/enable': 'owner-manages-staff',
  'POST /api/v1/admin/platform-users/:id/reset-mfa': 'owner-manages-staff',
  'GET /api/v1/company/systems': 'company-reads-systems',
  'POST /api/v1/company/systems/:code/sign-in': 'company-opens-systems',
  'POST /api/v1/integrations/:code/sign-in/exchange': SIGNED,
  'GET /api/v1/integrations/:code/tenants/:tenantId': SIGNED,
  'GET /api/v1/integrations/:code/tenants/:tenantId/users/:userId': SIGNED,
};

/**
 * The second-factor routes (ADR-0064). They exist only with PLATFORM_MFA_ENABLED, which also changes
 * what every staff account may do, so they are kept apart and proven on an app with it switched on.
 */
export const MFA_INVENTORY: Record<string, RouteRule | typeof PUBLIC> = {
  // The ticket from sign-in is the credential.
  'POST /api/v1/auth/mfa/verify': PUBLIC,
  'GET /api/v1/auth/mfa': 'staff-own-mfa',
  'POST /api/v1/auth/mfa/setup': 'staff-own-mfa',
  'POST /api/v1/auth/mfa/setup/confirm': 'staff-own-mfa',
  'POST /api/v1/auth/mfa/recovery-codes': 'staff-own-mfa',
};
