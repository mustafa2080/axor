import { forbidden } from '../common/errors.js';
import type { PlatformRole, TenantRole } from '../database/schema/index.js';
import type { Principal } from './principal.js';

// Static role -> permission table (ADR-0003 §4). Roles live in code, not in the database, until a
// real need for custom roles appears. Two separate scopes: a tenant role never carries a platform
// permission and vice versa (enforced by the types below and by tests).

export const tenantPermissions = [
  'tenant:read',
  'tenant:update',
  'users:read',
  'users:invite',
  'users:update',
  'users:disable',
  'subscription:read',
  'subscription:manage',
  'audit:read',
  /** The company's requests to the platform and its notifications (ADR-0066). */
  'support:read',
  'support:write',
] as const;
export type TenantPermission = (typeof tenantPermissions)[number];

export const platformPermissions = [
  'platform:tenants:read',
  'platform:tenants:manage',
  'platform:plans:manage',
  'platform:subscriptions:read',
  'platform:subscriptions:manage',
  'platform:users:read',
  'platform:audit:read',
  /** Editing the public home page content (ADR-0027). */
  'platform:site:manage',
  /** Entering a company's data is an explicit, audited administrative action (ADR-0003 §4). */
  'platform:tenant-data:access',
  /** Creating staff accounts, changing their role, disabling them (ADR-0048). Owner only. */
  'platform:users:manage',
  /** The read-only view of the effective, non-secret platform configuration (ADR-0049). */
  'platform:settings:read',
  /** CSV exports of companies and renewals (ADR-0049): bulk data leaves the platform. */
  'platform:export',
  /** Reading and answering company requests (ADR-0066). */
  'platform:support:manage',
  /** Notices shown to one company or to all of them (ADR-0066). */
  'platform:announcements:manage',
] as const;
export type PlatformPermission = (typeof platformPermissions)[number];

export type Permission = TenantPermission | PlatformPermission;

const tenantRoleGrants: Record<TenantRole, readonly TenantPermission[]> = {
  owner: tenantPermissions,
  admin: [
    'tenant:read',
    'tenant:update',
    'users:read',
    'users:invite',
    'users:update',
    'users:disable',
    'subscription:read',
    'audit:read',
    'support:read',
    'support:write',
  ],
  member: ['tenant:read', 'users:read', 'subscription:read', 'support:read', 'support:write'],
  read_only: ['tenant:read', 'subscription:read', 'support:read'],
};

const platformRoleGrants: Record<PlatformRole, readonly PlatformPermission[]> = {
  owner: platformPermissions,
  admin: [
    'platform:tenants:read',
    'platform:tenants:manage',
    'platform:plans:manage',
    'platform:subscriptions:read',
    'platform:subscriptions:manage',
    'platform:users:read',
    'platform:audit:read',
    'platform:site:manage',
    'platform:tenant-data:access',
    'platform:settings:read',
    'platform:export',
    'platform:support:manage',
    'platform:announcements:manage',
  ],
  support: ['platform:tenants:read', 'platform:subscriptions:read', 'platform:users:read', 'platform:support:manage'],
};

export function hasPermission(principal: Principal, permission: Permission): boolean {
  const granted: readonly Permission[] =
    principal.kind === 'tenant'
      ? tenantRoleGrants[principal.role]
      : platformRoleGrants[principal.role];
  return granted.includes(permission);
}

/** Throws 403 unless the principal's role grants the permission. Deny by default. */
export function authorize(principal: Principal, permission: Permission): void {
  if (!hasPermission(principal, permission)) {
    throw forbidden();
  }
}

/** Exposed for tests and for documentation generation. */
export function permissionsOf(principal: Principal): readonly Permission[] {
  return principal.kind === 'tenant'
    ? tenantRoleGrants[principal.role]
    : platformRoleGrants[principal.role];
}

/** Role -> permissions for both scopes, for the read-only matrix endpoint (ADR-0048). */
export function permissionMatrix(): {
  tenant: Record<TenantRole, readonly TenantPermission[]>;
  platform: Record<PlatformRole, readonly PlatformPermission[]>;
} {
  return { tenant: tenantRoleGrants, platform: platformRoleGrants };
}
