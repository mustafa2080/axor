import { and, desc, eq, gte, inArray, lt, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import type { Database } from '../client.js';
import { auditLogs, plans, products, subscriptions, tenants, users } from '../schema/index.js';

// The tables a target can point at, under their own names so they can be joined next to the
// actor (users) and the company of the entry (tenants).
const targetTenant = alias(tenants, 'target_tenant');
const targetUser = alias(users, 'target_user');
const targetSubscription = alias(subscriptions, 'target_subscription');
const targetSubscriptionProduct = alias(products, 'target_subscription_product');
const targetProduct = alias(products, 'target_product');
const targetPlan = alias(plans, 'target_plan');

export interface AuditAdminQuery {
  action?: string;
  tenantId?: string;
  actorUserId?: string;
  /** Entries at or after this instant. */
  since?: Date;
  /** Entries before this instant. */
  until?: Date;
  limit: number;
  offset: number;
  /**
   * Keyset position (ADR-0042): only entries strictly OLDER than this one, in the list's own order
   * (newest first, id as the tie-break). The cost of a page no longer depends on how deep it is,
   * unlike `offset`, which makes the database walk past every skipped row.
   */
  before?: { createdAt: Date; id: string };
}

export interface AuditAdminEntry {
  id: string;
  createdAt: string;
  action: string;
  actorUserId: string | null;
  actorEmail: string | null;
  tenantId: string | null;
  tenantName: string | null;
  targetType: string | null;
  targetId: string | null;
  /**
   * What the target is called, for people: the company's name, the user's email, the system's name
   * (for a system or a subscription to it) or the plan's code. null when the entry has no target,
   * the kind has no name to show, or the row it pointed at no longer exists. `targetId` stays.
   */
  targetLabel: string | null;
  metadata: Record<string, unknown> | null;
  requestId: string | null;
}

/**
 * Read side of the audit trail for platform staff (ADR-0010). Insert-only tables stay insert-only:
 * this repository has no write path. audit_logs has no foreign keys on purpose, so names come from
 * LEFT JOINs and a missing user or company simply shows as null instead of dropping the row.
 * Writers already refuse credentials in metadata (assertSafeMetadata), so rows are returned as stored.
 */
export function createAuditAdminRepository(db: Database['db']) {
  return {
    async list(query: AuditAdminQuery): Promise<AuditAdminEntry[]> {
      const filters = [
        query.action === undefined ? undefined : eq(auditLogs.action, query.action),
        query.tenantId === undefined ? undefined : eq(auditLogs.tenantId, query.tenantId),
        query.actorUserId === undefined ? undefined : eq(auditLogs.actorUserId, query.actorUserId),
        query.since === undefined ? undefined : gte(auditLogs.createdAt, query.since),
        query.until === undefined ? undefined : lt(auditLogs.createdAt, query.until),
        query.before === undefined
          ? undefined
          : or(
              lt(auditLogs.createdAt, query.before.createdAt),
              and(eq(auditLogs.createdAt, query.before.createdAt), lt(auditLogs.id, query.before.id)),
            ),
      ].filter((filter) => filter !== undefined);

      const where = filters.length === 0 ? undefined : and(...filters);
      // Page the ids on the index first, then load only that page (ADR-0035). In one statement
      // MariaDB joins users and tenants for every SKIPPED row too, and past a few thousand rows
      // it gives up on the index and sorts the whole trail. The id page is read from the index alone.
      const page = await db
        .select({ id: auditLogs.id })
        .from(auditLogs)
        .where(where)
        .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
        .limit(query.limit)
        .offset(query.offset);
      if (page.length === 0) return [];
      const found = await db
        .select({
          id: auditLogs.id,
          createdAt: auditLogs.createdAt,
          action: auditLogs.action,
          actorUserId: auditLogs.actorUserId,
          actorEmail: users.email,
          tenantId: auditLogs.tenantId,
          tenantName: tenants.name,
          targetType: auditLogs.targetType,
          targetId: auditLogs.targetId,
          targetTenantName: targetTenant.name,
          targetUserEmail: targetUser.email,
          targetSubscriptionProductName: targetSubscriptionProduct.name,
          targetProductName: targetProduct.name,
          targetPlanCode: targetPlan.code,
          metadata: auditLogs.metadata,
          requestId: auditLogs.requestId,
        })
        .from(auditLogs)
        .leftJoin(users, eq(users.id, auditLogs.actorUserId))
        .leftJoin(tenants, eq(tenants.id, auditLogs.tenantId))
        // The target's name, in the SAME statement (no lookup per row): each join is on a primary
        // key and only matches when the entry's target is of that kind.
        .leftJoin(targetTenant, and(eq(auditLogs.targetType, 'tenant'), eq(targetTenant.id, auditLogs.targetId)))
        .leftJoin(targetUser, and(eq(auditLogs.targetType, 'user'), eq(targetUser.id, auditLogs.targetId)))
        .leftJoin(
          targetSubscription,
          and(eq(auditLogs.targetType, 'subscription'), eq(targetSubscription.id, auditLogs.targetId)),
        )
        .leftJoin(targetSubscriptionProduct, eq(targetSubscriptionProduct.id, targetSubscription.productId))
        .leftJoin(targetProduct, and(eq(auditLogs.targetType, 'product'), eq(targetProduct.id, auditLogs.targetId)))
        .leftJoin(targetPlan, and(eq(auditLogs.targetType, 'plan'), eq(targetPlan.id, auditLogs.targetId)))
        .where(
          inArray(
            auditLogs.id,
            page.map((row) => row.id),
          ),
        );
      const byId = new Map(found.map((row) => [row.id, row]));
      const rows = page.flatMap(({ id }) => {
        const row = byId.get(id);
        return row === undefined ? [] : [row];
      });

      return rows.map(
        ({ targetTenantName, targetUserEmail, targetSubscriptionProductName, targetProductName, targetPlanCode, ...row }) => ({
          ...row,
          createdAt: row.createdAt.toISOString(),
          // At most one of these is set: the joins are exclusive by target type.
          targetLabel:
            targetTenantName ?? targetUserEmail ?? targetSubscriptionProductName ?? targetProductName ?? targetPlanCode ?? null,
        }),
      );
    },
  };
}

export type AuditAdminRepository = ReturnType<typeof createAuditAdminRepository>;
