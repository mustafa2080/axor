import type { AnyMySqlColumn } from 'drizzle-orm/mysql-core';
import { and, eq, gt, lt, ne, type SQL } from 'drizzle-orm';
import { dayNumberOf, startOfDay } from '../../domain/calendar.js';
import { subscriptions, type SubscriptionStatus } from '../schema/index.js';

// Which subscriptions are "waiting for a renewal" in a window (ADR-0047, ADR-0054). ONE rule,
// used by the renewals list, its export, the dashboard figures, the forecast and the nearest
// renewal of each company in the staff companies list, so two screens can never disagree about
// who is inside "30 days". It builds a filter only: the caller owns the statement.

/** A subscription that ended up to this many days ago still counts as "overdue" (waiting for renewal). */
export const OVERDUE_LOOKBACK_DAYS = 90;
const DAY_MS = 86_400_000;

export type RenewalWindow = 7 | 14 | 30 | 'all';

export interface RenewalsQuery {
  within: RenewalWindow;
  includeOverdue: boolean;
  productCode?: string;
  status?: SubscriptionStatus;
  /** Company name. Applied by the caller, on the companies table: the window rule never sees it. */
  search?: string;
}

/** Everything waiting for a renewal: overdue (within the lookback) and upcoming, whatever the date. */
export const ALL_WAITING: RenewalsQuery = { within: 'all', includeOverdue: true };

export function createRenewalWindow(timeZone: string) {
  /**
   * The first instant AFTER the calendar day that is `days` days from today, in the platform
   * zone. "Within N days" means `daysRemaining <= N`: the rest of today and N whole days.
   */
  const endOfDayIn = (now: Date, days: number): Date => startOfDay(dayNumberOf(now, timeZone) + days + 1, timeZone);
  const overdueFloor = (now: Date): Date => new Date(now.getTime() - OVERDUE_LOOKBACK_DAYS * DAY_MS);

  /**
   * The range and status filter of a renewals query. All of it is on columns of
   * `subscriptions_period_end_idx`, so a page of ids is read from the index alone.
   */
  function where(
    query: RenewalsQuery,
    now: Date,
    productId: string | undefined,
    /** The subscriptions table, or an alias of it when the rule is applied inside a subquery. */
    table: Record<'currentPeriodEnd' | 'status' | 'productId', AnyMySqlColumn> = subscriptions,
  ): SQL | undefined {
    return and(
      gt(table.currentPeriodEnd, query.includeOverdue ? overdueFloor(now) : now),
      query.within === 'all' ? undefined : lt(table.currentPeriodEnd, endOfDayIn(now, query.within)),
      query.status === undefined ? ne(table.status, 'canceled') : eq(table.status, query.status),
      productId === undefined ? undefined : eq(table.productId, productId),
    );
  }

  return { endOfDayIn, overdueFloor, where };
}

export type RenewalWindowRule = ReturnType<typeof createRenewalWindow>;
