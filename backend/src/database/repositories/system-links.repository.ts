import { createHash, randomBytes } from 'node:crypto';
import { and, asc, eq, gt, inArray, isNull } from 'drizzle-orm';
import { uuidv7 } from '../../common/id.js';
import type { TenantScope } from '../../domain/tenant-scope.js';
import type { Database } from '../client.js';
import { assertSafeMetadata } from './tenant-audit-logs.repository.js';
import {
  auditLogs,
  products,
  subscriptions,
  systemSignInCodes,
  tenants,
  users,
  type SubscriptionStatus,
  type TenantRole,
  type TenantStatus,
  type UserStatus,
} from '../schema/index.js';

/** How long a sign-in code may wait for the system's exchange (ADR-0063). */
export const SIGN_IN_CODE_TTL_MS = 60_000;

const hashOf = (code: string) => createHash('sha256').update(code).digest('hex');

export interface SystemSubscriptionRow {
  productId: string;
  code: string;
  name: string;
  tenantStatus: TenantStatus;
  subscription: { status: SubscriptionStatus; currentPeriodEnd: Date | null };
}

export interface ExchangedCode {
  tenantId: string;
  user: {
    id: string;
    email: string;
    fullName: string | null;
    status: UserStatus;
    tenantId: string | null;
    tenantRole: TenantRole | null;
  };
  tenant: { id: string; name: string; status: TenantStatus };
  subscription: { status: SubscriptionStatus; currentPeriodEnd: Date | null } | null;
}

/**
 * Linked systems (ADR-0063). Company-side methods take a TenantScope; system-side methods take the
 * system's product code, so a system can only ever read companies subscribed to its own product.
 */
export function createSystemLinksRepository(db: Database['db']) {
  return {
    /** The company's subscriptions to the given linked systems, with the company's status. One statement. */
    async listOwn(scope: TenantScope, codes: readonly string[]): Promise<SystemSubscriptionRow[]> {
      if (codes.length === 0) return [];
      const rows = await db
        .select({
          productId: products.id,
          code: products.code,
          name: products.name,
          tenantStatus: tenants.status,
          status: subscriptions.status,
          currentPeriodEnd: subscriptions.currentPeriodEnd,
        })
        .from(subscriptions)
        .innerJoin(products, eq(products.id, subscriptions.productId))
        .innerJoin(tenants, eq(tenants.id, subscriptions.tenantId))
        .where(and(eq(subscriptions.tenantId, scope.tenantId), inArray(products.code, [...codes])))
        .orderBy(asc(products.code));
      return rows.map((row) => ({
        productId: row.productId,
        code: row.code,
        name: row.name,
        tenantStatus: row.tenantStatus,
        subscription: { status: row.status, currentPeriodEnd: row.currentPeriodEnd },
      }));
    },

    /**
     * Stores a new code's hash and the audit row in one transaction (two statements) and returns
     * the code. The caller has already checked role and access.
     */
    async createCode(
      scope: TenantScope,
      system: { productId: string; code: string },
      now: Date,
      requestId: string | null,
    ): Promise<string> {
      const code = randomBytes(32).toString('base64url');
      const metadata = { system: system.code };
      assertSafeMetadata(metadata);
      await db.transaction(async (tx) => {
        await tx.insert(systemSignInCodes).values({
          id: uuidv7(now.getTime()),
          codeHash: hashOf(code),
          userId: scope.actorUserId,
          tenantId: scope.tenantId,
          productId: system.productId,
          expiresAt: new Date(now.getTime() + SIGN_IN_CODE_TTL_MS),
          createdAt: now,
        });
        await tx.insert(auditLogs).values({
          id: uuidv7(now.getTime()),
          tenantId: scope.tenantId,
          actorUserId: scope.actorUserId,
          action: 'system.sign_in',
          targetType: 'product',
          targetId: system.productId,
          metadata,
          requestId,
        });
      });
      return code;
    },

    /**
     * Marks the code used, once, if it is fresh and was made for this system, then reads who and
     * what it opens. Two statements; the conditional UPDATE is what makes it single use under
     * concurrency. Returns null for an unknown, used, expired or other-system code alike.
     */
    async exchangeCode(systemCode: string, code: string, now: Date): Promise<ExchangedCode | null> {
      const codeHash = hashOf(code);
      const [result] = await db
        .update(systemSignInCodes)
        .set({ usedAt: now })
        .where(
          and(
            eq(systemSignInCodes.codeHash, codeHash),
            isNull(systemSignInCodes.usedAt),
            gt(systemSignInCodes.expiresAt, now),
            inArray(systemSignInCodes.productId, db.select({ id: products.id }).from(products).where(eq(products.code, systemCode))),
          ),
        );
      if (result.affectedRows !== 1) return null;

      const [row] = await db
        .select({
          tenantId: systemSignInCodes.tenantId,
          user: {
            id: users.id,
            email: users.email,
            fullName: users.fullName,
            status: users.status,
            tenantId: users.tenantId,
            tenantRole: users.tenantRole,
          },
          tenant: { id: tenants.id, name: tenants.name, status: tenants.status },
          subStatus: subscriptions.status,
          subPeriodEnd: subscriptions.currentPeriodEnd,
        })
        .from(systemSignInCodes)
        .innerJoin(users, eq(users.id, systemSignInCodes.userId))
        .innerJoin(tenants, eq(tenants.id, systemSignInCodes.tenantId))
        .leftJoin(
          subscriptions,
          and(eq(subscriptions.tenantId, systemSignInCodes.tenantId), eq(subscriptions.productId, systemSignInCodes.productId)),
        )
        .where(eq(systemSignInCodes.codeHash, codeHash))
        .limit(1);
      if (row === undefined) return null;
      return {
        tenantId: row.tenantId,
        user: row.user,
        tenant: row.tenant,
        subscription: row.subStatus === null ? null : { status: row.subStatus, currentPeriodEnd: row.subPeriodEnd },
      };
    },

    /**
     * A company's state for the given system, or null when it never subscribed to that system's
     * product (so a system cannot read other companies). One statement.
     */
    async tenantState(systemCode: string, tenantId: string): Promise<Omit<ExchangedCode, 'tenantId' | 'user'> | null> {
      const [row] = await db
        .select({
          tenant: { id: tenants.id, name: tenants.name, status: tenants.status },
          subStatus: subscriptions.status,
          subPeriodEnd: subscriptions.currentPeriodEnd,
        })
        .from(subscriptions)
        .innerJoin(products, eq(products.id, subscriptions.productId))
        .innerJoin(tenants, eq(tenants.id, subscriptions.tenantId))
        .where(and(eq(subscriptions.tenantId, tenantId), eq(products.code, systemCode)))
        .limit(1);
      if (row === undefined) return null;
      return { tenant: row.tenant, subscription: { status: row.subStatus, currentPeriodEnd: row.subPeriodEnd } };
    },

    /**
     * A user's status and role in a company subscribed to the system's product, or null when there
     * is no such user in that company or the company never subscribed. One statement.
     */
    async userState(systemCode: string, tenantId: string, userId: string): Promise<{ status: UserStatus; tenantRole: TenantRole | null } | null> {
      const [row] = await db
        .select({ status: users.status, tenantRole: users.tenantRole })
        .from(users)
        .innerJoin(subscriptions, eq(subscriptions.tenantId, users.tenantId))
        .innerJoin(products, eq(products.id, subscriptions.productId))
        .where(and(eq(users.id, userId), eq(users.tenantId, tenantId), eq(products.code, systemCode)))
        .limit(1);
      return row ?? null;
    },
  };
}

export type SystemLinksRepository = ReturnType<typeof createSystemLinksRepository>;
