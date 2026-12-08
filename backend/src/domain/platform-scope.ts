import { forbidden, unauthorized } from '../common/errors.js';
import { authorize, type PlatformPermission } from './permissions.js';
import type { Principal } from './principal.js';

declare const platformScopeBrand: unique symbol;

/**
 * Proof that the current request was made by platform staff holding a given permission
 * (ADR-0045). It is the staff-side twin of TenantScope.
 *
 * Every repository method that works across companies (`admin*`, catalog, site content, company
 * suspension) takes one. The brand makes it impossible to build one from a plain object, so a
 * company route cannot call a staff method by accident: the only constructor is
 * `requirePlatformScope`, and it refuses a company user.
 */
export interface PlatformScope {
  readonly [platformScopeBrand]: true;
  /** The staff user performing the action, for audit records. Never taken from the request. */
  readonly actorUserId: string;
  readonly requestId?: string;
}

/**
 * 401 without a principal, 403 for a company user or a staff role without the permission.
 * `permission` is typed as a platform permission, so a tenant permission cannot be passed.
 */
export function requirePlatformScope(
  principal: Principal | undefined,
  permission: PlatformPermission,
  requestId?: string,
): PlatformScope {
  if (principal === undefined) throw unauthorized();
  if (principal.kind !== 'platform') throw forbidden();
  authorize(principal, permission);
  return Object.freeze({
    actorUserId: principal.userId,
    ...(requestId !== undefined && { requestId }),
  }) as unknown as PlatformScope;
}
