import { and, asc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { conflict, forbidden, notFound } from '../../common/errors.js';
import { uuidv7 } from '../../common/id.js';
import { hasPermission } from '../../domain/permissions.js';
import type { PlatformScope } from '../../domain/platform-scope.js';
import { refuseStaffChange, type StaffChange } from '../../domain/platform-staff-policy.js';
import type { Database } from '../client.js';
import { isDuplicateEntry } from '../errors.js';
import {
  auditLogs,
  refreshSessions,
  userMfa,
  userRecoveryCodes,
  users,
  type PlatformRole,
  type UserStatus,
} from '../schema/index.js';
import { assertSafeMetadata } from './tenant-audit-logs.repository.js';

type Tx = Parameters<Parameters<Database['db']['transaction']>[0]>[0];

export interface PlatformUserView {
  id: string;
  email: string;
  fullName: string | null;
  role: PlatformRole;
  status: UserStatus;
  createdAt: Date;
  /** Newest sign-in or session refresh on record; null when there is none. */
  lastSeenAt: Date | null;
  /** Still on the initial password an owner chose; the account can do nothing else until it changes it. */
  mustChangePassword: boolean;
  /** A confirmed authenticator app (ADR-0064). */
  mfaEnabled: boolean;
}

const REFUSALS = {
  self: 'You cannot change your own role or status',
  last_owner: 'The platform must keep at least one active owner',
  not_active: 'Only an active account can be disabled',
  not_disabled: 'Only a disabled account can be enabled',
} as const;

const columns = {
  id: users.id,
  email: users.email,
  fullName: users.fullName,
  role: users.platformRole,
  status: users.status,
  createdAt: users.createdAt,
  mustChangePassword: users.mustChangePassword,
  lastSeenAt: sql<Date | string | null>`(
    select rs.created_at from refresh_sessions rs
          where rs.user_id = users.id
          order by rs.created_at desc limit 1
  )`,
  mfaEnabled: sql<number>`exists (
    select 1 from user_mfa m where m.user_id = users.id and m.confirmed_at is not null
  )`,
};

function toDate(value: Date | string | null): Date | null {
  if (value === null) return null;
  const date = value instanceof Date ? value : new Date(`${String(value).replace(' ', 'T')}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Platform staff accounts (ADR-0048): list, create, change role, disable and enable. Staff rows
 * are the users WITHOUT a company (`tenant_id IS NULL`, enforced by users_scope_chk); every
 * statement here carries that condition, so a company user can never be read or changed through
 * this repository, whatever id is passed. The rules about oneself and the last owner are decided
 * by the pure `refuseStaffChange` on rows locked in the same transaction as the change.
 */
export function createPlatformUsersAdminRepository(db: Database['db']) {
  const isStaff = and(isNull(users.tenantId), isNotNull(users.platformRole));

  /** 403 unless the row is an active staff account whose role may still manage staff. */
  function assertStillManager(actor: { role: PlatformRole | null; status: UserStatus } | undefined): void {
    if (
      actor === undefined ||
      actor.role === null ||
      actor.status !== 'active' ||
      !hasPermission({ kind: 'platform', userId: '', role: actor.role }, 'platform:users:manage')
    ) {
      throw forbidden();
    }
  }

  async function viewOf(exec: Pick<Database['db'], 'select'>, id: string): Promise<PlatformUserView> {
    const [row] = await exec.select(columns).from(users).where(and(eq(users.id, id), isStaff)).limit(1);
    if (row === undefined || row.role === null) throw notFound();
    return { ...row, role: row.role, lastSeenAt: toDate(row.lastSeenAt), mfaEnabled: Number(row.mfaEnabled) === 1 };
  }

  async function audit(
    tx: Tx,
    ctx: PlatformScope,
    action: string,
    targetId: string,
    metadata: Record<string, unknown>,
  ): Promise<void> {
    assertSafeMetadata(metadata);
    await tx.insert(auditLogs).values({
      id: uuidv7(),
      actorUserId: ctx.actorUserId,
      tenantId: null,
      action,
      targetType: 'user',
      targetId,
      metadata,
      requestId: ctx.requestId ?? null,
    });
  }

  /**
   * Sign the person out everywhere now; the access token dies on the next request, because
   * authentication reads the account every time.
   */
  async function signOutEverywhere(tx: Tx, id: string): Promise<void> {
    await tx
      .update(refreshSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshSessions.userId, id), isNull(refreshSessions.revokedAt)));
  }

  /**
   * Locks EVERY staff row, in id order, then decides. Staff are a handful of rows; locking them
   * all makes "is this the last active owner?" a fact for the length of the transaction: two
   * owners demoting each other at the same instant queue here, and the second one is refused.
   */
  async function change(ctx: PlatformScope, id: string, wanted: StaffChange): Promise<PlatformUserView> {
    return db.transaction(async (tx) => {
      const staff = await tx
        .select({ id: users.id, role: users.platformRole, status: users.status })
        .from(users)
        .where(isStaff)
        .orderBy(asc(users.id))
        .for('update');
      // The route checked the actor's role before this transaction began. Checked again here, on
      // the locked rows: an owner who was demoted or disabled a moment ago changes nothing (R6-S02).
      assertStillManager(staff.find((row) => row.id === ctx.actorUserId));
      const target = staff.find((row) => row.id === id);
      if (target === undefined || target.role === null) throw notFound();
      const activeOwners = staff.filter((row) => row.role === 'owner' && row.status === 'active').length;
      const refusal = refuseStaffChange(
        ctx.actorUserId,
        { id: target.id, role: target.role, status: target.status },
        wanted,
        activeOwners,
      );
      if (refusal !== null) throw conflict(REFUSALS[refusal]);

      if (wanted.kind === 'role') {
        if (wanted.to === target.role) return viewOf(tx, id);
        await tx.update(users).set({ platformRole: wanted.to }).where(and(eq(users.id, id), isStaff));
        await audit(tx, ctx, 'platform_user.role_changed', id, { from: target.role, to: wanted.to });
      } else if (wanted.kind === 'disable') {
        await tx.update(users).set({ status: 'disabled' }).where(and(eq(users.id, id), isStaff));
        await signOutEverywhere(tx, id);
        await audit(tx, ctx, 'platform_user.disabled', id, { role: target.role });
      } else if (wanted.kind === 'reset_mfa') {
        await tx.delete(userRecoveryCodes).where(eq(userRecoveryCodes.userId, id));
        const [removed] = await tx.delete(userMfa).where(eq(userMfa.userId, id));
        if (removed.affectedRows !== 1) throw conflict('Two-step verification is not on for this account');
        // The phone may be in other hands: whoever holds it is signed out too.
        await signOutEverywhere(tx, id);
        await audit(tx, ctx, 'platform_user.mfa_reset', id, { role: target.role });
      } else {
        await tx.update(users).set({ status: 'active' }).where(and(eq(users.id, id), isStaff));
        await audit(tx, ctx, 'platform_user.enabled', id, { role: target.role });
      }
      return viewOf(tx, id);
    });
  }

  return {
    /** Staff are few: the whole list, oldest first, in one statement. */
    async list(_ctx: PlatformScope): Promise<PlatformUserView[]> {
      const rows = await db
        .select(columns)
        .from(users)
        .where(isStaff)
        .orderBy(asc(users.createdAt), asc(users.id))
        .limit(500);
      return rows.flatMap((row) =>
        row.role === null
          ? []
          : [{ ...row, role: row.role, lastSeenAt: toDate(row.lastSeenAt), mfaEnabled: Number(row.mfaEnabled) === 1 }],
      );
    },

    /**
     * Creates a staff account that can sign in at once with the initial password the owner chose,
     * and can then do one thing only: choose its own password.
     * Only the HASH reaches this layer; the audit row holds the email and the role, nothing else.
     */
    async create(
      ctx: PlatformScope,
      input: { email: string; fullName: string | null; role: PlatformRole; passwordHash: string },
    ): Promise<PlatformUserView> {
      const id = uuidv7();
      try {
        return await db.transaction(async (tx) => {
          // Same re-check as in `change`, on the actor's own locked row (R6-S02).
          const [actor] = await tx
            .select({ role: users.platformRole, status: users.status })
            .from(users)
            .where(and(eq(users.id, ctx.actorUserId), isStaff))
            .limit(1)
            .for('update');
          assertStillManager(actor);
          await tx.insert(users).values({
            id,
            email: input.email,
            fullName: input.fullName,
            passwordHash: input.passwordHash,
            platformRole: input.role,
            status: 'active',
            // The owner knows this password: the account may only replace it until it does (ADR-0048).
            mustChangePassword: true,
          });
          await audit(tx, ctx, 'platform_user.created', id, { email: input.email, role: input.role });
          return viewOf(tx, id);
        });
      } catch (error) {
        if (isDuplicateEntry(error)) throw conflict('A user with this email already exists');
        throw error;
      }
    },

    changeRole(ctx: PlatformScope, id: string, role: PlatformRole): Promise<PlatformUserView> {
      return change(ctx, id, { kind: 'role', to: role });
    },

    disable(ctx: PlatformScope, id: string): Promise<PlatformUserView> {
      return change(ctx, id, { kind: 'disable' });
    },

    enable(ctx: PlatformScope, id: string): Promise<PlatformUserView> {
      return change(ctx, id, { kind: 'enable' });
    },

    /** For a lost phone (ADR-0064): removes the app and its recovery codes; the next sign-in sets up a new one. */
    resetMfa(ctx: PlatformScope, id: string): Promise<PlatformUserView> {
      return change(ctx, id, { kind: 'reset_mfa' });
    },
  };
}

export type PlatformUsersAdminRepository = ReturnType<typeof createPlatformUsersAdminRepository>;
