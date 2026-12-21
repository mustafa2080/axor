import { and, asc, eq, gt, inArray, lt, or } from 'drizzle-orm';
import { uuidv7 } from '../../common/id.js';
import { RUNNING_SUBSCRIPTION_STATUSES } from '../../domain/subscription-state.js';
import type { Database } from '../client.js';
import { isDuplicateEntry } from '../errors.js';
import { products, renewalReminders, subscriptions, tenants, users, type SubscriptionStatus } from '../schema/index.js';

export interface ReminderCandidate {
  subscriptionId: string;
  tenantId: string;
  tenantName: string;
  /** The company's contact email, when it gave one. */
  contactEmail: string | null;
  productName: string;
  status: SubscriptionStatus;
  periodEnd: Date;
}

/**
 * Data access of the renewal reminder job (ADR-0051). System work, like the expiry job: it runs
 * with no user and reads across companies, and it is not reachable from any route.
 */
export function createRenewalRemindersRepository(db: Database['db']) {
  return {
    /**
     * Running subscriptions of ACTIVE companies ending in (`from`, `before`), nearest first, keyset
     * on (end date, id). Two statements: a page of ids read from `subscriptions_period_end_idx`
     * alone (in index order, no sort), then the details of those ids. `next` is the position to
     * continue from, or null when this was the last page; a page can hold fewer items than
     * `limit` because suspended and closed companies are dropped in the second step.
     */
    async candidates(query: {
      from: Date;
      before: Date;
      limit: number;
      after?: { at: Date; id: string };
    }): Promise<{ items: ReminderCandidate[]; next: { at: Date; id: string } | null }> {
      const page = await db
        .select({ id: subscriptions.id, at: subscriptions.currentPeriodEnd })
        .from(subscriptions)
        .where(
          and(
            gt(subscriptions.currentPeriodEnd, query.from),
            lt(subscriptions.currentPeriodEnd, query.before),
            inArray(subscriptions.status, RUNNING_SUBSCRIPTION_STATUSES),
            query.after === undefined
              ? undefined
              : or(
                  gt(subscriptions.currentPeriodEnd, query.after.at),
                  and(eq(subscriptions.currentPeriodEnd, query.after.at), gt(subscriptions.id, query.after.id)),
                ),
          ),
        )
        .orderBy(asc(subscriptions.currentPeriodEnd), asc(subscriptions.id))
        .limit(query.limit);
      const last = page.at(-1);
      const next =
        page.length === query.limit && last !== undefined && last.at !== null ? { at: last.at, id: last.id } : null;
      if (page.length === 0) return { items: [], next };
      const rows = await db
        .select({
          subscriptionId: subscriptions.id,
          tenantId: tenants.id,
          tenantName: tenants.name,
          contactEmail: tenants.contactEmail,
          productName: products.name,
          status: subscriptions.status,
          periodEnd: subscriptions.currentPeriodEnd,
        })
        .from(subscriptions)
        .innerJoin(tenants, eq(tenants.id, subscriptions.tenantId))
        .innerJoin(products, eq(products.id, subscriptions.productId))
        .where(
          and(
            inArray(
              subscriptions.id,
              page.map((row) => row.id),
            ),
            eq(tenants.status, 'active'),
          ),
        );
      const byId = new Map(rows.map((row) => [row.subscriptionId, row]));
      const items = page.flatMap((entry) => {
        const row = byId.get(entry.id);
        return row === undefined || row.periodEnd === null ? [] : [{ ...row, periodEnd: row.periodEnd }];
      });
      return { items, next };
    },

    /** The active owners' emails of several companies in ONE statement (no query per company). */
    async ownerEmails(tenantIds: string[]): Promise<Map<string, string[]>> {
      const byTenant = new Map<string, string[]>();
      if (tenantIds.length === 0) return byTenant;
      const rows = await db
        .select({ tenantId: users.tenantId, email: users.email })
        .from(users)
        .where(and(inArray(users.tenantId, tenantIds), eq(users.tenantRole, 'owner'), eq(users.status, 'active')))
        .orderBy(asc(users.tenantId), asc(users.email));
      for (const row of rows) {
        if (row.tenantId === null) continue;
        byTenant.set(row.tenantId, [...(byTenant.get(row.tenantId) ?? []), row.email]);
      }
      return byTenant;
    },

    /**
     * Takes the right to send ONE reminder. True for exactly one caller per (subscription, lead,
     * period end), across instances and restarts: the unique index decides, not a prior read.
     */
    async claim(subscriptionId: string, leadDays: number, periodEnd: Date, now: Date): Promise<boolean> {
      try {
        await db.insert(renewalReminders).values({ id: uuidv7(), subscriptionId, leadDays, periodEnd, sentAt: now });
        return true;
      } catch (error) {
        if (isDuplicateEntry(error)) return false;
        throw error;
      }
    },

    /** Gives the claim back after a failed send, so the next pass tries again. */
    async release(subscriptionId: string, leadDays: number, periodEnd: Date): Promise<void> {
      await db
        .delete(renewalReminders)
        .where(
          and(
            eq(renewalReminders.subscriptionId, subscriptionId),
            eq(renewalReminders.leadDays, leadDays),
            eq(renewalReminders.periodEnd, periodEnd),
          ),
        );
    },
  };
}

export type RenewalRemindersRepository = ReturnType<typeof createRenewalRemindersRepository>;
