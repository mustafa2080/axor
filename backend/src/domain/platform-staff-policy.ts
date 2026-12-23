import type { PlatformRole, UserStatus } from '../database/schema/index.js';

// Who may change which platform staff account (ADR-0048). Pure, so the rules that protect the
// platform from locking itself out are tested without a database. The permission to manage staff
// at all (`platform:users:manage`, owner only) is checked before this.

export type StaffChange =
  | { kind: 'role'; to: PlatformRole }
  | { kind: 'disable' }
  | { kind: 'enable' }
  | { kind: 'reset_mfa' };

export type StaffChangeRefusal = 'self' | 'last_owner' | 'not_disabled' | 'not_active';

export interface StaffTarget {
  id: string;
  role: PlatformRole;
  status: UserStatus;
}

/**
 * Null when the change is allowed, otherwise why not.
 *  - Nobody changes their own role or disables/enables themselves: an owner cannot demote or lock
 *    out their own account by a slip, and a second owner has to be involved.
 *  - The last ACTIVE owner can be neither demoted nor disabled.
 *  - Clearing a second factor (ADR-0064) is refused only on oneself: with a borrowed session it
 *    would remove the very check that protects the account.
 */
export function refuseStaffChange(
  actorUserId: string,
  target: StaffTarget,
  change: StaffChange,
  activeOwners: number,
): StaffChangeRefusal | null {
  if (target.id === actorUserId) return 'self';
  if (change.kind === 'reset_mfa') return null;
  const isActiveOwner = target.role === 'owner' && target.status === 'active';
  if (change.kind === 'role') {
    if (isActiveOwner && change.to !== 'owner' && activeOwners <= 1) return 'last_owner';
    return null;
  }
  if (change.kind === 'disable') {
    if (target.status !== 'active') return 'not_active';
    if (isActiveOwner && activeOwners <= 1) return 'last_owner';
    return null;
  }
  if (target.status !== 'disabled') return 'not_disabled';
  return null;
}
