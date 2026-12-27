import { and, asc, count, eq, gt, inArray, isNull, or } from 'drizzle-orm';
import { conflict, forbidden, notFound, planLimitReached, unauthorized } from '../../common/errors.js';
import type { TimeCursor } from '../../common/cursor.js';
import { uuidv7 } from '../../common/id.js';
import type { TenantScope } from '../../domain/tenant-scope.js';
import { canAssignRole, canManageMember } from '../../domain/member-policy.js';
import { hasFreeSeat, resolveUserSeatLimit, SEAT_HOLDING_USER_STATUSES } from '../../domain/entitlements.js';
import { assertTenantActive } from './tenant-guard.js';
import type { Database } from '../client.js';
import { isDuplicateEntry } from '../errors.js';
import { retryOnDeadlock } from '../retry.js';
import { containsText } from '../tenant-search.js';
import {
  auditLogs,
  authTokens,
  refreshSessions,
  tenants,
  users,
  type TenantRole,
  type UserStatus,
} from '../schema/index.js';
import { issueToken } from './auth-tokens.repository.js';
import { loadTenantSubscriptionViews } from './subscriptions.repository.js';
import { assertSafeMetadata } from './tenant-audit-logs.repository.js';

type Tx = Parameters<Parameters<Database['db']['transaction']>[0]>[0];

/** Columns safe to return to callers. `password_hash` is deliberately not selectable here. */
const publicColumns = {
  id: users.id,
  email: users.email,
  fullName: users.fullName,
  status: users.status,
  tenantRole: users.tenantRole,
  emailVerifiedAt: users.emailVerifiedAt,
  createdAt: users.createdAt,
} as const;

export interface MembersQuery {
  limit: number;
  offset: number;
  after?: TimeCursor;
  /** Part of a name or an email address. */
  search?: string;
  role?: TenantRole;
  status?: UserStatus;
}

export interface MemberView {
  id: string;
  email: string;
  fullName: string | null;
  status: UserStatus;
  tenantRole: TenantRole;
  emailVerifiedAt: Date | null;
  createdAt: Date;
}

export const LAST_OWNER_MESSAGE = 'A company must keep at least one active owner';
export const USER_LIMIT_MESSAGE =
  'Your plan does not allow more users. Upgrade your plan to re-enable this member.';
export const INVITE_LIMIT_MESSAGE = 'Your plan does not allow more users. Upgrade your plan to invite more people.';
/** Said whether the address has an account here, in another company or as staff: never which. */
export const INVITE_TAKEN_MESSAGE = 'This email cannot be invited';
/**
 * Unanswered invitations one company may hold, on top of the plan limit. An invited address cannot
 * register elsewhere, so a company without a limited plan must not be able to hold any number of them.
 */
export const MAX_PENDING_INVITATIONS = 50;

/** The digest and end date of a link the route made. The link itself never reaches the database. */
export interface InvitationToken {
  tokenHash: string;
  expiresAt: Date;
}

/**
 * Company members: listing, role changes, disabling and re-enabling (ADR-0011).
 *
 *  - Every statement is constrained by `scope.tenantId`: a user id of another company simply does
 *    not exist here (404), exactly like in TenantUsersRepository.
 *  - Each change locks the company's active owners (fixed order) and then the target row, so two
 *    concurrent changes cannot both remove "the other" last owner.
 *  - The change, the session revocation and the audit row are ONE transaction: no change without
 *    a trace, no half-disabled user.
 *  - Re-enabling takes a seat, so it is checked against the `users` limit of the company's plans
 *    (ADR-0012). The company row is locked first, so two re-enables cannot both take the last seat.
 *  - An invitation (ADR-0066) is a user row with status `invited` and no password plus a one-time
 *    token. It holds a seat from the start, under the same locks as re-enabling.
 */
export function createMembersRepository(db: Database['db'], clock: () => Date = () => new Date()) {
  /**
   * Locks, in a fixed order, the company's active owners and then the acting user and the target
   * together. The acting user is re-read here on purpose (R4-15): the role the route checked came
   * from the token lookup at the start of the request, and an admin who was disabled or demoted a
   * millisecond ago must not commit one last change. Disabled -> the same 401 the next request
   * gets; a different role than the one the policy was evaluated with -> 403.
   */
  async function lockTarget(tx: Tx, scope: TenantScope, actorRole: TenantRole, userId: string) {
    const owners = await tx
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.tenantId, scope.tenantId),
          eq(users.tenantRole, 'owner'),
          eq(users.status, 'active'),
        ),
      )
      .orderBy(asc(users.id))
      .for('update');
    const rows = await tx
      .select(publicColumns)
      .from(users)
      .where(
        and(inArray(users.id, [scope.actorUserId, userId]), eq(users.tenantId, scope.tenantId)),
      )
      .orderBy(asc(users.id))
      .for('update');
    const actor = rows.find((candidate) => candidate.id === scope.actorUserId);
    if (actor === undefined || actor.status !== 'active') {
      throw unauthorized('Invalid or expired token');
    }
    if (actor.tenantRole !== actorRole) throw forbidden();
    const row = rows.find((candidate) => candidate.id === userId);
    if (row === undefined || row.tenantRole === null) throw notFound();
    const target: MemberView = { ...row, tenantRole: row.tenantRole };
    return { activeOwners: owners.length, target };
  }

  async function audit(
    tx: Tx,
    scope: TenantScope,
    action: string,
    targetId: string,
    metadata: Record<string, unknown>,
    requestId: string | undefined,
  ): Promise<void> {
    assertSafeMetadata(metadata);
    await tx.insert(auditLogs).values({
      id: uuidv7(),
      tenantId: scope.tenantId,
      actorUserId: scope.actorUserId,
      action,
      targetType: 'user',
      targetId,
      metadata,
      requestId: requestId ?? null,
    });
  }

  /** Company row first, exclusively: it serializes every seat-taking change of this company. */
  async function lockCompany(tx: Tx, scope: TenantScope): Promise<void> {
    const [company] = await tx
      .select({ status: tenants.status })
      .from(tenants)
      .where(eq(tenants.id, scope.tenantId))
      .limit(1)
      .for('update');
    // Same rule as assertTenantActive, on the exclusive lock this path already takes.
    if (company?.status !== 'active') throw unauthorized('Invalid or expired token');
  }

  /** 409 unless one more person fits the plans that entitle the company right now. Needs lockCompany. */
  async function assertFreeSeat(tx: Tx, scope: TenantScope, message: string): Promise<void> {
    const views = await loadTenantSubscriptionViews(tx, scope.tenantId, clock());
    const limit = resolveUserSeatLimit(
      views.map((view) => ({ entitled: view.entitled, limits: view.version?.limits ?? null })),
    );
    if (limit.kind === 'none') return;
    // Active and invited people hold a seat; disabled ones do not.
    const [row] = await tx
      .select({ occupied: count() })
      .from(users)
      .where(and(eq(users.tenantId, scope.tenantId), inArray(users.status, SEAT_HOLDING_USER_STATUSES)));
    if (!hasFreeSeat(limit, row?.occupied ?? 0)) throw planLimitReached(message);
  }

  /** The invited person behind an id, locked, if this actor may manage them. */
  async function lockInvited(tx: Tx, scope: TenantScope, actorRole: TenantRole, userId: string): Promise<MemberView> {
    const { target } = await lockTarget(tx, scope, actorRole, userId);
    if (!canManageMember(actorRole, target.tenantRole)) throw forbidden();
    if (target.status !== 'invited') throw conflict('This person already joined');
    return target;
  }

  return {
    /** Adds an invited person and the token that lets them join. The link is the route's to hand over. */
    async invite(
      scope: TenantScope,
      actorRole: TenantRole,
      person: { email: string; role: TenantRole },
      token: InvitationToken,
      requestId?: string,
    ): Promise<MemberView> {
      const id = uuidv7();
      try {
        return await retryOnDeadlock(() =>
          db.transaction(async (tx) => {
            await lockCompany(tx, scope);
            // The acting user is re-read under lock, for the reason given at lockTarget.
            await lockTarget(tx, scope, actorRole, scope.actorUserId);
            if (!canAssignRole(actorRole, person.role)) throw forbidden();
            const [pending] = await tx
              .select({ value: count() })
              .from(users)
              .where(and(eq(users.tenantId, scope.tenantId), eq(users.status, 'invited')));
            if ((pending?.value ?? 0) >= MAX_PENDING_INVITATIONS) {
              throw conflict('Too many unanswered invitations. Cancel some first.');
            }
            await assertFreeSeat(tx, scope, INVITE_LIMIT_MESSAGE);
            const now = clock();
            await tx.insert(users).values({
              id,
              email: person.email,
              status: 'invited',
              tenantId: scope.tenantId,
              tenantRole: person.role,
              createdAt: now,
            });
            await issueToken(tx, { userId: id, purpose: 'invitation', email: person.email, ...token }, now);
            await audit(tx, scope, 'member.invited', id, { role: person.role }, requestId);
            return {
              id,
              email: person.email,
              fullName: null,
              status: 'invited' as const,
              tenantRole: person.role,
              emailVerifiedAt: null,
              createdAt: now,
            };
          }),
        );
      } catch (error) {
        if (isDuplicateEntry(error)) throw conflict(INVITE_TAKEN_MESSAGE);
        throw error;
      }
    },

    /** A fresh link for somebody who has not joined yet. The old one stops working. */
    renewInvitation(
      scope: TenantScope,
      actorRole: TenantRole,
      userId: string,
      token: InvitationToken,
      requestId?: string,
    ): Promise<MemberView> {
      return retryOnDeadlock(() =>
        db.transaction(async (tx) => {
          await assertTenantActive(tx, scope.tenantId);
          const target = await lockInvited(tx, scope, actorRole, userId);
          await issueToken(tx, { userId, purpose: 'invitation', email: target.email, ...token }, clock());
          await audit(tx, scope, 'member.invitation_renewed', userId, { role: target.tenantRole }, requestId);
          return target;
        }),
      );
    },

    /**
     * Takes an unanswered invitation back. The row goes with its tokens: nobody ever signed in with
     * it, it would keep a seat, and it would keep the address from registering on its own.
     */
    cancelInvitation(scope: TenantScope, actorRole: TenantRole, userId: string, requestId?: string): Promise<void> {
      return retryOnDeadlock(() =>
        db.transaction(async (tx) => {
          await assertTenantActive(tx, scope.tenantId);
          const target = await lockInvited(tx, scope, actorRole, userId);
          await tx.delete(authTokens).where(eq(authTokens.userId, userId));
          await tx
            .delete(users)
            .where(and(eq(users.id, userId), eq(users.tenantId, scope.tenantId), eq(users.status, 'invited')));
          await audit(tx, scope, 'member.invitation_canceled', userId, { role: target.tenantRole }, requestId);
        }),
      );
    },

    /** Oldest first, by keyset (`after`); `offset` stays for callers that have not moved to it. */
    async list(scope: TenantScope, page: MembersQuery) {
      return db
        .select(publicColumns)
        .from(users)
        .where(
          and(
            eq(users.tenantId, scope.tenantId),
            page.role === undefined ? undefined : eq(users.tenantRole, page.role),
            page.status === undefined ? undefined : eq(users.status, page.status),
            page.search === undefined ? undefined : or(containsText(users.fullName, page.search), containsText(users.email, page.search)),
            page.after === undefined
              ? undefined
              : or(gt(users.createdAt, page.after.at), and(eq(users.createdAt, page.after.at), gt(users.id, page.after.id))),
          ),
        )
        .orderBy(asc(users.createdAt), asc(users.id))
        .limit(page.limit)
        .offset(page.offset);
    },

    /**
     * Seats in use against the plan limit (ADR-0012), for the company's own screen. `limit` is
     * null when no entitled plan caps people. The same rule the enforcement uses, read-only.
     */
    async seatUsage(scope: TenantScope): Promise<{ used: number; limit: number | null }> {
      return db.transaction(async (tx) => {
        const views = await loadTenantSubscriptionViews(tx, scope.tenantId, clock());
        const limit = resolveUserSeatLimit(
          views.map((view) => ({ entitled: view.entitled, limits: view.version?.limits ?? null })),
        );
        const [row] = await tx
          .select({ occupied: count() })
          .from(users)
          .where(and(eq(users.tenantId, scope.tenantId), inArray(users.status, SEAT_HOLDING_USER_STATUSES)));
        return { used: row?.occupied ?? 0, limit: limit.kind === 'max' ? limit.max : null };
      });
    },

    /** Owner: any role. Admin: only between member and read_only. Never leaves a company ownerless. */
    changeRole(
      scope: TenantScope,
      actorRole: TenantRole,
      userId: string,
      newRole: TenantRole,
      requestId?: string,
    ): Promise<MemberView> {
      return retryOnDeadlock(() =>
        db.transaction(async (tx) => {
          await assertTenantActive(tx, scope.tenantId);
          const { activeOwners, target } = await lockTarget(tx, scope, actorRole, userId);
          if (!canManageMember(actorRole, target.tenantRole) || !canAssignRole(actorRole, newRole)) {
            throw forbidden();
          }
          if (target.tenantRole === newRole) return target;
          // The link is already in somebody's hands and takes its role from this row: raising the role
          // here would raise what the old link gives.
          if (target.status === 'invited') throw conflict('This person has not joined yet: cancel the invitation and send one with the new role');
          if (target.tenantRole === 'owner' && target.status === 'active' && activeOwners <= 1) {
            throw conflict(LAST_OWNER_MESSAGE);
          }
          await tx
            .update(users)
            .set({ tenantRole: newRole })
            .where(and(eq(users.id, userId), eq(users.tenantId, scope.tenantId)));
          await audit(
            tx,
            scope,
            'member.role_changed',
            userId,
            { from: target.tenantRole, to: newRole },
            requestId,
          );
          return { ...target, tenantRole: newRole };
        }),
      );
    },

    /** Blocks the user at once (status is checked on every request) and ends all their sessions. */
    disable(
      scope: TenantScope,
      actorRole: TenantRole,
      userId: string,
      requestId?: string,
    ): Promise<MemberView> {
      return retryOnDeadlock(() =>
        db.transaction(async (tx) => {
          await assertTenantActive(tx, scope.tenantId);
          const { activeOwners, target } = await lockTarget(tx, scope, actorRole, userId);
          if (!canManageMember(actorRole, target.tenantRole)) throw forbidden();
          if (target.status === 'disabled') return target;
          if (target.status !== 'active') throw conflict('Only an active user can be disabled');
          if (target.tenantRole === 'owner' && activeOwners <= 1) throw conflict(LAST_OWNER_MESSAGE);
          await tx
            .update(users)
            .set({ status: 'disabled' })
            .where(and(eq(users.id, userId), eq(users.tenantId, scope.tenantId)));
          await tx
            .update(refreshSessions)
            .set({ revokedAt: new Date() })
            .where(and(eq(refreshSessions.userId, userId), isNull(refreshSessions.revokedAt)));
          await audit(tx, scope, 'member.disabled', userId, { role: target.tenantRole }, requestId);
          return { ...target, status: 'disabled' as const };
        }),
      );
    },

    /** Only a disabled user comes back; an invited user has to finish the invitation instead. */
    enable(
      scope: TenantScope,
      actorRole: TenantRole,
      userId: string,
      requestId?: string,
    ): Promise<MemberView> {
      return retryOnDeadlock(() =>
        db.transaction(async (tx) => {
          await lockCompany(tx, scope);
          const { target } = await lockTarget(tx, scope, actorRole, userId);
          if (!canManageMember(actorRole, target.tenantRole)) throw forbidden();
          if (target.status === 'active') return target;
          if (target.status !== 'disabled') throw conflict('Only a disabled user can be enabled');
          await assertFreeSeat(tx, scope, USER_LIMIT_MESSAGE);
          await tx
            .update(users)
            .set({ status: 'active' })
            .where(and(eq(users.id, userId), eq(users.tenantId, scope.tenantId)));
          await audit(tx, scope, 'member.enabled', userId, { role: target.tenantRole }, requestId);
          return { ...target, status: 'active' as const };
        }),
      );
    },
  };
}

export type MembersRepository = ReturnType<typeof createMembersRepository>;
