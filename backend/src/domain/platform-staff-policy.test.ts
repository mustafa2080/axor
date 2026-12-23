import { describe, expect, it } from 'vitest';
import { refuseStaffChange, type StaffTarget } from './platform-staff-policy.js';

const ME = 'actor';
const target = (over: Partial<StaffTarget> = {}): StaffTarget => ({ id: 'other', role: 'admin', status: 'active', ...over });

describe('platform staff changes (ADR-0048)', () => {
  it('never lets anyone change their own role or status', () => {
    const self = target({ id: ME, role: 'owner' });
    expect(refuseStaffChange(ME, self, { kind: 'role', to: 'admin' }, 5)).toBe('self');
    expect(refuseStaffChange(ME, self, { kind: 'role', to: 'owner' }, 5)).toBe('self');
    expect(refuseStaffChange(ME, self, { kind: 'disable' }, 5)).toBe('self');
    expect(refuseStaffChange(ME, { ...self, status: 'disabled' }, { kind: 'enable' }, 5)).toBe('self');
  });

  it('keeps the last active owner an active owner', () => {
    const owner = target({ role: 'owner' });
    expect(refuseStaffChange(ME, owner, { kind: 'role', to: 'admin' }, 1)).toBe('last_owner');
    expect(refuseStaffChange(ME, owner, { kind: 'disable' }, 1)).toBe('last_owner');
    expect(refuseStaffChange(ME, owner, { kind: 'role', to: 'admin' }, 2)).toBeNull();
    expect(refuseStaffChange(ME, owner, { kind: 'disable' }, 2)).toBeNull();
    // Owner to owner changes nothing, so it is not a demotion.
    expect(refuseStaffChange(ME, owner, { kind: 'role', to: 'owner' }, 1)).toBeNull();
    // A disabled owner is not one of the active owners: demoting it removes nobody.
    expect(refuseStaffChange(ME, target({ role: 'owner', status: 'disabled' }), { kind: 'role', to: 'support' }, 1)).toBeNull();
  });

  it('allows role changes between the other roles, and promotion to owner', () => {
    expect(refuseStaffChange(ME, target({ role: 'support' }), { kind: 'role', to: 'admin' }, 1)).toBeNull();
    expect(refuseStaffChange(ME, target({ role: 'admin' }), { kind: 'role', to: 'owner' }, 1)).toBeNull();
  });

  it("clears another account's second factor whatever its role or status, never one's own (ADR-0064)", () => {
    expect(refuseStaffChange(ME, target({ id: ME, role: 'owner' }), { kind: 'reset_mfa' }, 5)).toBe('self');
    expect(refuseStaffChange(ME, target({ role: 'owner' }), { kind: 'reset_mfa' }, 1)).toBeNull();
    expect(refuseStaffChange(ME, target({ status: 'disabled' }), { kind: 'reset_mfa' }, 1)).toBeNull();
  });

  it('disables only an active account and enables only a disabled one', () => {
    expect(refuseStaffChange(ME, target(), { kind: 'disable' }, 1)).toBeNull();
    expect(refuseStaffChange(ME, target({ status: 'disabled' }), { kind: 'disable' }, 1)).toBe('not_active');
    expect(refuseStaffChange(ME, target({ status: 'invited' }), { kind: 'disable' }, 1)).toBe('not_active');
    expect(refuseStaffChange(ME, target({ status: 'disabled' }), { kind: 'enable' }, 1)).toBeNull();
    expect(refuseStaffChange(ME, target(), { kind: 'enable' }, 1)).toBe('not_disabled');
    expect(refuseStaffChange(ME, target({ status: 'invited' }), { kind: 'enable' }, 1)).toBe('not_disabled');
  });
});
