import { and, asc, count, desc, eq, gt, inArray, isNotNull, lt, ne, or, sql, type SQL } from 'drizzle-orm';
import { notFound } from '../../common/errors.js';
import { uuidv7 } from '../../common/id.js';
import {
  DEFAULT_PLATFORM_TIME_ZONE,
  dateOfDayNumber,
  dayNumberOf,
  dayNumberOfDate,
  formatCalendarDate,
  formatYearMonth,
  localDateString,
  monthRange,
  startOfDay,
  type CalendarDate,
  type YearMonth,
} from '../../domain/calendar.js';
import { companyHealthOf, type CompanyHealth } from '../../domain/company-health.js';
import { resolveUserSeatLimit, SEAT_HOLDING_USER_STATUSES } from '../../domain/entitlements.js';
import type { PlatformScope } from '../../domain/platform-scope.js';
import { renewalOf, type Renewal } from '../../domain/renewal.js';
import { isEntitled, RUNNING_SUBSCRIPTION_STATUSES } from '../../domain/subscription-state.js';
import type { Database, RowDataPacket } from '../client.js';
import {
  auditLogs,
  planVersions,
  plans,
  products,
  subscriptionEvents,
  subscriptionStatuses,
  subscriptions,
  tenantStatuses,
  tenants,
  users,
  type BillingPeriod,
  type SubscriptionStatus,
  type TenantRole,
  type TenantStatus,
  type UserStatus,
} from '../schema/index.js';
import { wordMatch } from '../tenant-search.js';
import {
  companyContactColumns,
  contactChanges,
  type CompanyContact,
  type CompanyContactPatch,
} from './company-profile.repository.js';
import {
  OVERDUE_LOOKBACK_DAYS,
  createRenewalWindow,
  type RenewalWindow,
  type RenewalsQuery,
} from './renewal-window.js';
import { loadStaffSubscriptionViews, type StaffSubscriptionView } from './subscriptions.repository.js';
import { assertSafeMetadata } from './tenant-audit-logs.repository.js';

type Exec = Pick<Database['db'], 'select'>;

// The platform control dashboard for staff (ADR-0049): figures, renewals, company profiles,
// search and exports. Every method takes a PlatformScope, which only `requirePlatformScope` can
// build, so none of this is reachable from a company route. Reads are a constant number of
// statements whatever the size of the platform (pinned by query-count tests).

export { OVERDUE_LOOKBACK_DAYS, type RenewalWindow, type RenewalsQuery };
/** "New companies" looks back this many days. */
export const NEW_COMPANIES_DAYS = 30;
/** The forecast holds what ends within this many days: today and the 30 days after it (ADR-0054). */
export const FORECAST_DAYS = 30;
/** The calendar returns at most this many items per day; the count per day is always exact. */
export const CALENDAR_ITEMS_PER_DAY = 5;
/** One day of the calendar, opened on its own, returns at most this many items. */
export const CALENDAR_DAY_ITEMS_MAX = 200;
/** An export never holds more rows than this; the response says when it was cut. */
export const EXPORT_MAX_ROWS = 50_000;
const EXPORT_BATCH = 1000;
const SEARCH_LIMIT = 8;

export type StatusCounts<S extends string> = Record<S, number> & { total: number };

export interface DashboardView {
  /** When the figures were read. */
  generatedAt: Date;
  timeZone: string;
  /** Today's calendar date in the platform time zone, `YYYY-MM-DD`. */
  today: string;
  companies: StatusCounts<TenantStatus> & { newLast30Days: number };
  subscriptions: StatusCounts<SubscriptionStatus>;
  renewals: {
    /** Ended within the last `overdueLookbackDays` days and not canceled. */
    overdue: number;
    /** Running (trial or paid) and ending within 7 / 14 / 30 calendar days. Cumulative. */
    within7: number;
    within14: number;
    within30: number;
    overdueLookbackDays: number;
  };
  /** The trials among `renewals.within*`. */
  trialsEnding: { within7: number; within14: number; within30: number };
  /** Company members holding a seat (active or invited) across all companies. */
  seatsInUse: number;
}

export interface RenewalPrice {
  priceMinor: number;
  currency: string;
  billingPeriod: BillingPeriod;
}

export interface RenewalItem {
  subscriptionId: string;
  tenantId: string;
  tenantName: string;
  tenantStatus: TenantStatus;
  productCode: string;
  productName: string;
  planCode: string;
  status: SubscriptionStatus;
  entitled: boolean;
  renewal: Renewal;
  /** The price of the plan version the subscription is on; null when the plan has no valid version. */
  price: RenewalPrice | null;
}

export interface RenewalsPageQuery extends RenewalsQuery {
  limit: number;
  /** Keyset position: only rows after this one in (end date, id) order. */
  after?: { at: Date; id: string };
}

export interface RenewalsPage {
  items: RenewalItem[];
  /** The position to continue from, or null on the last page. */
  next: { at: Date; id: string } | null;
}

export interface CalendarDay {
  /** `YYYY-MM-DD` in the platform time zone. */
  date: string;
  /** Subscriptions ending that day (not canceled). Exact. */
  count: number;
  trials: number;
  /** The first `itemsPerDay` of them, earliest first. */
  items: RenewalItem[];
}

export interface RenewalCalendar {
  month: string;
  timeZone: string;
  itemsPerDay: number;
  total: number;
  /** One entry per day of the month, including the days with nothing. */
  days: CalendarDay[];
}

/** Every subscription ending on one calendar day (bounded by `limit`), earliest first. */
export interface RenewalCalendarDayItems {
  /** `YYYY-MM-DD` in the platform time zone. */
  date: string;
  timeZone: string;
  /** The most items one answer carries; a busier day is cut here and `GET /admin/renewals` lists the rest. */
  limit: number;
  items: RenewalItem[];
}

export interface ForecastAmount {
  currency: string;
  count: number;
  /** Sum of the plan prices in the smallest unit of `currency`. Never converted. */
  amountMinor: number;
}

export interface ForecastGroup {
  /** Subscriptions ending in the period. */
  count: number;
  /** Those whose plan has no valid price: counted, but in no amount. */
  unpriced: number;
  /** One entry per currency, ordered by currency code. */
  amounts: ForecastAmount[];
}

export interface ForecastWeek {
  index: number;
  /** First and last calendar day of the week, `YYYY-MM-DD`, both included. */
  from: string;
  to: string;
  trial: ForecastGroup;
  paid: ForecastGroup;
}

export interface RenewalForecast {
  timeZone: string;
  days: number;
  from: string;
  to: string;
  weeks: ForecastWeek[];
  totals: { trial: ForecastGroup; paid: ForecastGroup };
}

export interface CompanyDetail {
  id: string;
  name: string;
  status: TenantStatus;
  closedAt: Date | null;
  createdAt: Date;
  contact: CompanyContact;
  /** Internal note of the platform staff. Never sent to the company. */
  staffNote: string | null;
  members: { active: number; invited: number; disabled: number; total: number };
  seats: { used: number; limit: number | null };
  subscriptions: StaffSubscriptionView[];
  /** Newest session activity of any member; null when none is on record. */
  lastMemberActivityAt: Date | null;
  health: CompanyHealth;
}

export interface CompanyMember {
  id: string;
  email: string;
  fullName: string | null;
  role: TenantRole;
  status: UserStatus;
  createdAt: Date;
  /** Newest sign-in or session refresh on record; null when there is none. */
  lastSeenAt: Date | null;
}

export interface CompanyEvent {
  id: string;
  subscriptionId: string;
  productCode: string;
  type: string;
  fromStatus: SubscriptionStatus | null;
  toStatus: SubscriptionStatus;
  actorUserId: string | null;
  actorEmail: string | null;
  createdAt: Date;
}

export interface KeysetPage<T> {
  items: T[];
  next: { at: Date; id: string } | null;
}

export interface SearchResult {
  companies: Array<{ id: string; name: string; status: TenantStatus }>;
  /** Company users whose email starts with the text. Empty when the caller may not read users. */
  users: Array<{
    id: string;
    email: string;
    fullName: string | null;
    status: UserStatus;
    role: TenantRole;
    tenantId: string;
    tenantName: string;
  }>;
}

export interface CompanyContactAndNotePatch extends CompanyContactPatch {
  staffNote?: string | null;
}

export interface ExportResult<Row> {
  /** Rows that match. */
  total: number;
  /** True when `total` is more than the export holds. */
  truncated: boolean;
  rows: AsyncIterable<Row>;
}

export interface CompanyExportRow {
  id: string;
  name: string;
  status: TenantStatus;
  createdAt: Date;
  contact: CompanyContact;
  members: number;
}

const countAll = sql<number>`count(*)`.mapWith(Number);
const toNumber = (value: unknown): number => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

function tally<S extends string>(
  statuses: readonly S[],
  rows: ReadonlyArray<{ status: string; n: number }>,
): StatusCounts<S> {
  const counts = Object.fromEntries(statuses.map((status) => [status, 0])) as Record<S, number>;
  let total = 0;
  for (const row of rows) {
    const status = statuses.find((known) => known === row.status);
    if (status === undefined) continue;
    counts[status] += row.n;
    total += row.n;
  }
  return { ...counts, total };
}

/** `(end, id)` strictly after the position, in ascending order. */
function afterPosition(position: { at: Date; id: string } | undefined): SQL | undefined {
  if (position === undefined) return undefined;
  return or(
    gt(subscriptions.currentPeriodEnd, position.at),
    and(eq(subscriptions.currentPeriodEnd, position.at), gt(subscriptions.id, position.id)),
  );
}

const emptyGroup = (): ForecastGroup => ({ count: 0, unpriced: 0, amounts: [] });

function addToGroup(group: ForecastGroup, currency: string | null, n: number, amountMinor: number): void {
  group.count += n;
  if (currency === null) {
    group.unpriced += n;
    return;
  }
  const existing = group.amounts.find((amount) => amount.currency === currency);
  if (existing === undefined) {
    group.amounts.push({ currency, count: n, amountMinor });
    group.amounts.sort((a, b) => (a.currency < b.currency ? -1 : a.currency > b.currency ? 1 : 0));
  } else {
    existing.count += n;
    existing.amountMinor += amountMinor;
  }
}

export function createDashboardAdminRepository(
  db: Database['db'],
  options: { now?: () => Date; timeZone?: string } = {},
) {
  const clock = options.now ?? (() => new Date());
  const timeZone = options.timeZone ?? DEFAULT_PLATFORM_TIME_ZONE;

  // The one window rule (renewal-window.ts), shared with the staff companies list.
  const window = createRenewalWindow(timeZone);
  const { endOfDayIn, overdueFloor } = window;
  const renewalsWhere = window.where;

  /** undefined: no product filter. null: the product does not exist, so nothing matches. */
  async function productIdOf(code: string | undefined): Promise<string | null | undefined> {
    if (code === undefined) return undefined;
    const [row] = await db.select({ id: products.id }).from(products).where(eq(products.code, code)).limit(1);
    return row?.id ?? null;
  }

  /** One statement for any number of ids: company, product, plan and the price of the version in force. */
  async function renewalItems(ids: string[], now: Date): Promise<RenewalItem[]> {
    if (ids.length === 0) return [];
    const rows = await db
      .select({
        subscriptionId: subscriptions.id,
        tenantId: tenants.id,
        tenantName: tenants.name,
        tenantStatus: tenants.status,
        productCode: products.code,
        productName: products.name,
        planCode: plans.code,
        status: subscriptions.status,
        trialEndsAt: subscriptions.trialEndsAt,
        currentPeriodEnd: subscriptions.currentPeriodEnd,
        priceMinor: planVersions.priceMinor,
        currency: planVersions.currency,
        billingPeriod: planVersions.billingPeriod,
      })
      .from(subscriptions)
      .innerJoin(tenants, eq(tenants.id, subscriptions.tenantId))
      .innerJoin(products, eq(products.id, subscriptions.productId))
      .innerJoin(plans, eq(plans.id, subscriptions.planId))
      // The pinned version if staff froze one, else the plan's current one; a version of another
      // plan is never honored (same guard as everywhere else).
      .leftJoin(
        planVersions,
        and(
          eq(planVersions.id, sql`coalesce(${subscriptions.pinnedPlanVersionId}, ${plans.currentVersionId})`),
          eq(planVersions.planId, plans.id),
        ),
      )
      .where(inArray(subscriptions.id, ids));
    const byId = new Map(rows.map((row) => [row.subscriptionId, row]));
    return ids.flatMap((id) => {
      const row = byId.get(id);
      if (row === undefined) return [];
      const { priceMinor, currency, billingPeriod, trialEndsAt, currentPeriodEnd, ...rest } = row;
      const dates = { status: row.status, trialEndsAt, currentPeriodEnd };
      return [
        {
          ...rest,
          entitled: isEntitled(dates, now),
          renewal: renewalOf(dates, now, timeZone),
          price:
            priceMinor === null || currency === null || billingPeriod === null
              ? null
              : { priceMinor, currency, billingPeriod },
        },
      ];
    });
  }

  async function renewalsPage(query: RenewalsPageQuery, now: Date, productId: string | undefined): Promise<RenewalsPage> {
    const ids = db.select({ id: subscriptions.id, at: subscriptions.currentPeriodEnd }).from(subscriptions);
    // The companies table is read only when a company name was typed.
    const matches = query.search === undefined ? undefined : wordMatch(tenants.name, query.search);
    const page = await (matches === undefined ? ids : ids.innerJoin(tenants, eq(tenants.id, subscriptions.tenantId)))
      .where(and(renewalsWhere(query, now, productId), matches, afterPosition(query.after)))
      .orderBy(asc(subscriptions.currentPeriodEnd), asc(subscriptions.id))
      .limit(query.limit + 1);
    const shown = page.slice(0, query.limit);
    const last = shown.at(-1);
    return {
      items: await renewalItems(
        shown.map((row) => row.id),
        now,
      ),
      next: page.length > query.limit && last !== undefined && last.at !== null ? { at: last.at, id: last.id } : null,
    };
  }

  async function companyExists(exec: Exec, id: string): Promise<void> {
    const [row] = await exec.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, id)).limit(1);
    if (row === undefined) throw notFound();
  }

  async function companyDetail(exec: Exec, id: string): Promise<CompanyDetail> {
    const now = clock();
    const [company] = await exec
      .select({
        id: tenants.id,
        name: tenants.name,
        status: tenants.status,
        closedAt: tenants.closedAt,
        createdAt: tenants.createdAt,
        staffNote: tenants.staffNote,
        ...companyContactColumns,
      })
      .from(tenants)
      .where(eq(tenants.id, id))
      .limit(1);
    if (company === undefined) throw notFound();
    const views = await loadStaffSubscriptionViews(exec, id, now, timeZone);
    const byStatus = await exec
      .select({ status: users.status, n: count() })
      .from(users)
      .where(eq(users.tenantId, id))
      .groupBy(users.status);
    // The newest session row per member is one seek on (user_id, created_at); the newest of those
    // is the company's last activity. Never a walk over every rotated session.
    const [activity] = await exec
      .select({
        at: sql<Date | string | null>`max((
          select rs.created_at from refresh_sessions rs
          where rs.user_id = users.id
          order by rs.created_at desc limit 1
        ))`,
      })
      .from(users)
      .where(eq(users.tenantId, id));

    const members = { active: 0, invited: 0, disabled: 0, total: 0 };
    for (const row of byStatus) {
      if (row.status === 'active' || row.status === 'invited' || row.status === 'disabled') {
        members[row.status] += row.n;
      }
      members.total += row.n;
    }
    const limit = resolveUserSeatLimit(
      views.map((view) => ({ entitled: view.entitled, limits: view.version?.limits ?? null })),
    );
    const seats = {
      used: SEAT_HOLDING_USER_STATUSES.reduce((total, status) => total + members[status], 0),
      limit: limit.kind === 'max' ? limit.max : null,
    };
    const lastMemberActivityAt = toDate(activity?.at ?? null);
    const { id: companyId, name, status, closedAt, createdAt, staffNote, ...contact } = company;
    return {
      id: companyId,
      name,
      status,
      closedAt,
      createdAt,
      contact,
      staffNote,
      members,
      seats,
      subscriptions: views,
      lastMemberActivityAt,
      health: companyHealthOf({ status, subscriptions: views, seats, lastMemberActivityAt }, now),
    };
  }

  async function writeAudit(
    exec: Pick<Database['db'], 'insert'>,
    ctx: PlatformScope,
    action: string,
    target: { tenantId: string | null; type: string; id: string | null },
    metadata: Record<string, unknown>,
  ): Promise<void> {
    assertSafeMetadata(metadata);
    await exec.insert(auditLogs).values({
      id: uuidv7(),
      actorUserId: ctx.actorUserId,
      tenantId: target.tenantId,
      action,
      targetType: target.type,
      targetId: target.id,
      metadata,
      requestId: ctx.requestId ?? null,
    });
  }

  return {
    /** Four statements, each an aggregate over an index. */
    async dashboard(_ctx: PlatformScope): Promise<DashboardView> {
      const now = clock();
      const end7 = endOfDayIn(now, 7);
      const end14 = endOfDayIn(now, 14);
      const end30 = endOfDayIn(now, 30);
      const end = subscriptions.currentPeriodEnd;
      const running = sql`${inArray(subscriptions.status, RUNNING_SUBSCRIPTION_STATUSES)} and ${end} > ${now}`;
      const trial = sql`${subscriptions.status} = 'trialing' and ${end} > ${now}`;
      const sum = (condition: SQL) => sql<number>`coalesce(sum(${condition}), 0)`.mapWith(Number);
      const [companyRows, subscriptionRows, due, seats] = await Promise.all([
        db
          .select({
            status: tenants.status,
            n: countAll,
            // created_at is filled by the database clock, so it is compared with the database
            // clock: the figure does not depend on the session time zone question (ADR-0032).
            fresh: sum(sql`${tenants.createdAt} >= (current_timestamp(3) - interval ${NEW_COMPANIES_DAYS} day)`),
          })
          .from(tenants)
          .groupBy(tenants.status),
        db.select({ status: subscriptions.status, n: countAll }).from(subscriptions).groupBy(subscriptions.status),
        db
          .select({
            overdue: sum(sql`${end} <= ${now}`),
            within7: sum(sql`${running} and ${end} < ${end7}`),
            within14: sum(sql`${running} and ${end} < ${end14}`),
            within30: sum(sql`${running}`),
            trials7: sum(sql`${trial} and ${end} < ${end7}`),
            trials14: sum(sql`${trial} and ${end} < ${end14}`),
            trials30: sum(sql`${trial}`),
          })
          .from(subscriptions)
          .where(and(gt(end, overdueFloor(now)), lt(end, end30), ne(subscriptions.status, 'canceled'))),
        db
          .select({ n: countAll })
          .from(users)
          .where(and(isNotNull(users.tenantId), inArray(users.status, SEAT_HOLDING_USER_STATUSES))),
      ]);
      const figures = due[0];
      return {
        generatedAt: now,
        timeZone,
        today: localDateString(now, timeZone),
        companies: {
          ...tally(tenantStatuses, companyRows),
          newLast30Days: companyRows.reduce((total, row) => total + row.fresh, 0),
        },
        subscriptions: tally(subscriptionStatuses, subscriptionRows),
        renewals: {
          overdue: figures?.overdue ?? 0,
          within7: figures?.within7 ?? 0,
          within14: figures?.within14 ?? 0,
          within30: figures?.within30 ?? 0,
          overdueLookbackDays: OVERDUE_LOOKBACK_DAYS,
        },
        trialsEnding: {
          within7: figures?.trials7 ?? 0,
          within14: figures?.trials14 ?? 0,
          within30: figures?.trials30 ?? 0,
        },
        seatsInUse: seats[0]?.n ?? 0,
      };
    },

    /** Nearest end date first. Two statements (three with a product filter), whatever the page. */
    async renewals(_ctx: PlatformScope, query: RenewalsPageQuery): Promise<RenewalsPage> {
      const productId = await productIdOf(query.productCode);
      if (productId === null) return { items: [], next: null };
      return renewalsPage(query, clock(), productId);
    },

    /**
     * A month of end dates in the platform time zone. Three statements: the exact count per day,
     * the first few ids per day (both from the index alone), and the details of those ids. A day
     * is "from its first instant to the first instant of the next day" in that zone, so the 23-
     * and 25-hour days around a clock change are whole days too.
     */
    async calendar(_ctx: PlatformScope, month: YearMonth): Promise<RenewalCalendar> {
      const now = clock();
      const range = monthRange(month, timeZone);
      const firstDay = dayNumberOf(range.start, timeZone);
      // Day index = how many day starts (after the first) the end date has reached.
      const starts = Array.from({ length: range.days - 1 }, (_, index) => startOfDay(firstDay + index + 1, timeZone));
      const end = subscriptions.currentPeriodEnd;
      const bucket =
        starts.length === 0
          ? sql`0`
          : sql.join(
              starts.map((start) => sql`(${end} >= ${start})`),
              sql` + `,
            );
      const inMonth = sql`${end} >= ${range.start} and ${end} < ${range.end} and ${subscriptions.status} <> 'canceled'`;
      const [counts] = (await db.execute(
        sql`select ${bucket} as day_index, count(*) as n, coalesce(sum(${subscriptions.status} = 'trialing'), 0) as trials
            from ${subscriptions} where ${inMonth} group by day_index`,
      )) as unknown as [RowDataPacket[]];
      const [firsts] = (await db.execute(
        sql`select ranked.id as id from (
              select ${subscriptions.id} as id,
                     row_number() over (partition by ${bucket} order by ${end}, ${subscriptions.id}) as position
              from ${subscriptions} where ${inMonth}
            ) ranked where ranked.position <= ${CALENDAR_ITEMS_PER_DAY}`,
      )) as unknown as [RowDataPacket[]];
      const items = await renewalItems(
        firsts.map((row) => String(row.id)),
        now,
      );

      const days: CalendarDay[] = Array.from({ length: range.days }, (_, index) => ({
        date: formatCalendarDate(dateOfDayNumber(firstDay + index)),
        count: 0,
        trials: 0,
        items: [],
      }));
      let total = 0;
      for (const row of counts) {
        const day = days[toNumber(row.day_index)];
        if (day === undefined) continue;
        day.count = toNumber(row.n);
        day.trials = toNumber(row.trials);
        total += day.count;
      }
      for (const item of items) {
        if (item.renewal.endsAt === null) continue;
        days[dayNumberOf(item.renewal.endsAt, timeZone) - firstDay]?.items.push(item);
      }
      for (const day of days) {
        day.items.sort(
          (a, b) =>
            (a.renewal.endsAt?.getTime() ?? 0) - (b.renewal.endsAt?.getTime() ?? 0) ||
            (a.subscriptionId < b.subscriptionId ? -1 : 1),
        );
      }
      return { month: formatYearMonth(month), timeZone, itemsPerDay: CALENDAR_ITEMS_PER_DAY, total, days };
    },

    /**
     * One day of the calendar in full: the same rule as `calendar` (not canceled, the day is a
     * whole day of the platform time zone), without the five-a-day cut. Two statements: the ids of
     * the day from the end-date index (bounded), then their details.
     */
    async calendarDay(_ctx: PlatformScope, date: CalendarDate): Promise<RenewalCalendarDayItems> {
      const now = clock();
      const day = dayNumberOfDate(date);
      const end = subscriptions.currentPeriodEnd;
      const [found] = (await db.execute(
        sql`select ${subscriptions.id} as id from ${subscriptions}
            where ${end} >= ${startOfDay(day, timeZone)} and ${end} < ${startOfDay(day + 1, timeZone)}
              and ${subscriptions.status} <> 'canceled'
            order by ${end}, ${subscriptions.id} limit ${CALENDAR_DAY_ITEMS_MAX}`,
      )) as unknown as [RowDataPacket[]];
      const items = await renewalItems(
        found.map((row) => String(row.id)),
        now,
      );
      items.sort(
        (a, b) =>
          (a.renewal.endsAt?.getTime() ?? 0) - (b.renewal.endsAt?.getTime() ?? 0) ||
          (a.subscriptionId < b.subscriptionId ? -1 : 1),
      );
      return { date: formatCalendarDate(date), timeZone, limit: CALENDAR_DAY_ITEMS_MAX, items };
    },

    /**
     * What ends in the next 30 calendar days, per week, trial apart from paid, with the plan
     * prices added up PER CURRENCY. One statement, grouped before it is joined. The amounts are the current prices of the plans
     * those subscriptions are on: what a renewal would be worth, not money received, and never
     * converted between currencies.
     */
    async forecast(_ctx: PlatformScope): Promise<RenewalForecast> {
      const now = clock();
      const today = dayNumberOf(now, timeZone);
      // "Within 30 days" is `daysRemaining <= 30` everywhere (ADR-0054): the rest of today and 30
      // whole days, the same edge as the dashboard figure, the renewals list and the `within_30`
      // band. So the forecast covers FORECAST_DAYS + 1 calendar days and its total equals
      // `dashboard.renewals.within30`.
      const lastDay = today + FORECAST_DAYS;
      const weekCount = Math.ceil((FORECAST_DAYS + 1) / 7);
      const horizon = endOfDayIn(now, FORECAST_DAYS);
      const end = subscriptions.currentPeriodEnd;
      const boundaries = Array.from({ length: weekCount - 1 }, (_, index) => startOfDay(today + (index + 1) * 7, timeZone));
      const week = sql<number>`${sql.join(
        boundaries.map((boundary) => sql`(${end} >= ${boundary})`),
        sql` + `,
      )}`.mapWith(Number);
      // Aggregate BEFORE the join (round 6, ADR-0056). Joined first, the optimizer drove the read
      // from `plans` and fetched every subscription of every plan by its row, whatever its end
      // date: 125 ms on 26,000 subscriptions. Grouped first, the window is one pass over the
      // subscriptions and the prices are looked up once per (week, status, plan) group, a few dozen
      // rows: 25 ms on the same data. The loop below adds the groups up per currency, as before.
      const grouped = db
        .select({
          week: week.as('week'),
          status: subscriptions.status,
          planId: subscriptions.planId,
          pinnedPlanVersionId: subscriptions.pinnedPlanVersionId,
          n: countAll.as('n'),
        })
        .from(subscriptions)
        .where(and(gt(end, now), lt(end, horizon), inArray(subscriptions.status, RUNNING_SUBSCRIPTION_STATUSES)))
        .groupBy(sql`1`, subscriptions.status, subscriptions.planId, subscriptions.pinnedPlanVersionId)
        .as('grouped');
      const rows = await db
        .select({
          week: grouped.week,
          status: grouped.status,
          currency: planVersions.currency,
          n: grouped.n,
          amountMinor: sql<number>`coalesce(${grouped.n} * ${planVersions.priceMinor}, 0)`.mapWith(Number),
        })
        .from(grouped)
        .innerJoin(plans, eq(plans.id, grouped.planId))
        .leftJoin(
          planVersions,
          and(
            eq(planVersions.id, sql`coalesce(${grouped.pinnedPlanVersionId}, ${plans.currentVersionId})`),
            eq(planVersions.planId, plans.id),
          ),
        );

      const weeks: ForecastWeek[] = Array.from({ length: weekCount }, (_, index) => ({
        index: index + 1,
        from: formatCalendarDate(dateOfDayNumber(today + index * 7)),
        to: formatCalendarDate(dateOfDayNumber(Math.min(today + index * 7 + 6, lastDay))),
        trial: emptyGroup(),
        paid: emptyGroup(),
      }));
      const totals = { trial: emptyGroup(), paid: emptyGroup() };
      for (const row of rows) {
        const target = weeks[row.week];
        if (target === undefined) continue;
        const kind = row.status === 'trialing' ? 'trial' : 'paid';
        addToGroup(target[kind], row.currency, row.n, row.amountMinor);
        addToGroup(totals[kind], row.currency, row.n, row.amountMinor);
      }
      return {
        timeZone,
        days: FORECAST_DAYS,
        from: formatCalendarDate(dateOfDayNumber(today)),
        to: formatCalendarDate(dateOfDayNumber(lastDay)),
        weeks,
        totals,
      };
    },

    /** Four statements, five when a subscription has a plan version, whatever the size of the company. */
    company(_ctx: PlatformScope, id: string): Promise<CompanyDetail> {
      return companyDetail(db, id);
    },

    /** Oldest member first, keyset on (created_at, id). Two statements. */
    async companyMembers(
      _ctx: PlatformScope,
      id: string,
      query: { limit: number; after?: { at: Date; id: string } },
    ): Promise<KeysetPage<CompanyMember>> {
      await companyExists(db, id);
      const rows = await db
        .select({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
          role: users.tenantRole,
          status: users.status,
          createdAt: users.createdAt,
          lastSeenAt: sql<Date | string | null>`(
            select rs.created_at from refresh_sessions rs
          where rs.user_id = users.id
          order by rs.created_at desc limit 1
          )`,
        })
        .from(users)
        .where(
          and(
            eq(users.tenantId, id),
            query.after === undefined
              ? undefined
              : or(
                  gt(users.createdAt, query.after.at),
                  and(eq(users.createdAt, query.after.at), gt(users.id, query.after.id)),
                ),
          ),
        )
        .orderBy(asc(users.createdAt), asc(users.id))
        .limit(query.limit + 1);
      const shown = rows.slice(0, query.limit);
      const last = shown.at(-1);
      return {
        items: shown.flatMap((row) =>
          // A company user always has a role (users_scope_chk); a row without one is not shown.
          row.role === null ? [] : [{ ...row, role: row.role, lastSeenAt: toDate(row.lastSeenAt) }],
        ),
        next: rows.length > query.limit && last !== undefined ? { at: last.createdAt, id: last.id } : null,
      };
    },

    /** The company's subscription history, newest first, keyset on (created_at, id). Two statements. */
    async companyEvents(
      _ctx: PlatformScope,
      id: string,
      query: { limit: number; before?: { at: Date; id: string } },
    ): Promise<KeysetPage<CompanyEvent>> {
      await companyExists(db, id);
      const rows = await db
        .select({
          id: subscriptionEvents.id,
          subscriptionId: subscriptionEvents.subscriptionId,
          productCode: products.code,
          type: subscriptionEvents.type,
          fromStatus: subscriptionEvents.fromStatus,
          toStatus: subscriptionEvents.toStatus,
          actorUserId: subscriptionEvents.actorUserId,
          actorEmail: users.email,
          createdAt: subscriptionEvents.createdAt,
        })
        .from(subscriptionEvents)
        .innerJoin(subscriptions, eq(subscriptions.id, subscriptionEvents.subscriptionId))
        .innerJoin(products, eq(products.id, subscriptions.productId))
        .leftJoin(users, eq(users.id, subscriptionEvents.actorUserId))
        .where(
          and(
            eq(subscriptionEvents.tenantId, id),
            query.before === undefined
              ? undefined
              : or(
                  lt(subscriptionEvents.createdAt, query.before.at),
                  and(eq(subscriptionEvents.createdAt, query.before.at), lt(subscriptionEvents.id, query.before.id)),
                ),
          ),
        )
        .orderBy(desc(subscriptionEvents.createdAt), desc(subscriptionEvents.id))
        .limit(query.limit + 1);
      const shown = rows.slice(0, query.limit);
      const last = shown.at(-1);
      return {
        items: shown,
        next: rows.length > query.limit && last !== undefined ? { at: last.createdAt, id: last.id } : null,
      };
    },

    /**
     * Staff edit of a company's contact details and of the internal note. The audit row names the
     * changed fields only: neither contact details nor the note text belong in the trail.
     */
    async updateCompany(ctx: PlatformScope, id: string, patch: CompanyContactAndNotePatch): Promise<CompanyDetail> {
      return db.transaction(async (tx) => {
        const [current] = await tx
          .select({ staffNote: tenants.staffNote, ...companyContactColumns })
          .from(tenants)
          .where(eq(tenants.id, id))
          .limit(1)
          .for('update');
        if (current === undefined) throw notFound();
        const { fields, set } = contactChanges(current, patch);
        const changed: string[] = [...fields];
        if (patch.staffNote !== undefined && patch.staffNote !== current.staffNote) {
          set.staffNote = patch.staffNote;
          changed.push('staffNote');
        }
        if (changed.length > 0) {
          await tx.update(tenants).set(set).where(eq(tenants.id, id));
          await writeAudit(tx, ctx, 'tenant.profile_updated', { tenantId: id, type: 'tenant', id }, { fields: changed });
        }
        return companyDetail(tx, id);
      });
    },

    /** For the command box: a few companies by name and, when allowed, company users by email prefix. */
    async search(_ctx: PlatformScope, text: string, options: { users: boolean }): Promise<SearchResult> {
      const matches = wordMatch(tenants.name, text);
      const email = text.trim().toLowerCase();
      // An email prefix: an index range on users_email_uq. Shorter than three characters would
      // match too much to be useful, and anything with a space is not an email.
      const byEmail = options.users && email.length >= 3 && !/\s/.test(email);
      const [companies, people] = await Promise.all([
        db
          .select({ id: tenants.id, name: tenants.name, status: tenants.status })
          .from(tenants)
          .where(matches)
          .orderBy(asc(tenants.name), asc(tenants.id))
          .limit(SEARCH_LIMIT),
        byEmail
          ? db
              .select({
                id: users.id,
                email: users.email,
                fullName: users.fullName,
                status: users.status,
                role: users.tenantRole,
                tenantId: tenants.id,
                tenantName: tenants.name,
              })
              .from(users)
              // Company users only: the staff list has its own, owner-only route.
              .innerJoin(tenants, eq(tenants.id, users.tenantId))
              .where(sql`${users.email} LIKE ${`${email.replace(/[!%_]/g, (char) => `!${char}`)}%`} ESCAPE '!'`)
              .orderBy(asc(users.email))
              .limit(SEARCH_LIMIT)
          : Promise.resolve([]),
      ]);
      return {
        companies,
        users: people.flatMap((row) => (row.role === null ? [] : [{ ...row, role: row.role }])),
      };
    },

    /**
     * Companies for a spreadsheet. The audit row is committed BEFORE the first row leaves: an
     * export that was not recorded cannot happen. Rows are read in keyset batches while the
     * response is written, so memory does not grow with the number of companies.
     */
    async exportCompanies(ctx: PlatformScope, query: { status?: TenantStatus }): Promise<ExportResult<CompanyExportRow>> {
      const where = query.status === undefined ? undefined : eq(tenants.status, query.status);
      const [counted] = await db.select({ n: countAll }).from(tenants).where(where);
      const total = counted?.n ?? 0;
      await writeAudit(db, ctx, 'export.companies', { tenantId: null, type: 'export', id: null }, {
        status: query.status ?? null,
        rows: Math.min(total, EXPORT_MAX_ROWS),
        truncated: total > EXPORT_MAX_ROWS,
      });
      async function* rows(): AsyncGenerator<CompanyExportRow> {
        let after: string | undefined;
        let sent = 0;
        while (sent < EXPORT_MAX_ROWS) {
          const batch = await db
            .select({
              id: tenants.id,
              name: tenants.name,
              status: tenants.status,
              createdAt: tenants.createdAt,
              ...companyContactColumns,
            })
            .from(tenants)
            .where(and(where, after === undefined ? undefined : gt(tenants.id, after)))
            .orderBy(asc(tenants.id))
            .limit(Math.min(EXPORT_BATCH, EXPORT_MAX_ROWS - sent));
          if (batch.length === 0) return;
          const members = await db
            .select({ tenantId: users.tenantId, n: count() })
            .from(users)
            .where(
              inArray(
                users.tenantId,
                batch.map((row) => row.id),
              ),
            )
            .groupBy(users.tenantId);
          const memberCount = new Map(members.map((row) => [row.tenantId, row.n]));
          for (const row of batch) {
            const { id, name, status, createdAt, ...contact } = row;
            yield { id, name, status, createdAt, contact, members: memberCount.get(id) ?? 0 };
          }
          sent += batch.length;
          after = batch.at(-1)?.id;
          if (batch.length < EXPORT_BATCH) return;
        }
      }
      return { total, truncated: total > EXPORT_MAX_ROWS, rows: rows() };
    },

    /** The renewals list as a spreadsheet: same filters, same order, audited first. */
    async exportRenewals(ctx: PlatformScope, query: RenewalsQuery): Promise<ExportResult<RenewalItem>> {
      const now = clock();
      const productId = await productIdOf(query.productCode);
      const matches = query.search === undefined ? undefined : wordMatch(tenants.name, query.search);
      const counted = db.select({ n: countAll }).from(subscriptions);
      const total =
        productId === null
          ? 0
          : ((
              await (matches === undefined ? counted : counted.innerJoin(tenants, eq(tenants.id, subscriptions.tenantId))).where(
                and(renewalsWhere(query, now, productId), matches),
              )
            )[0]?.n ?? 0);
      await writeAudit(db, ctx, 'export.renewals', { tenantId: null, type: 'export', id: null }, {
        within: query.within,
        includeOverdue: query.includeOverdue,
        productCode: query.productCode ?? null,
        status: query.status ?? null,
        search: query.search ?? null,
        rows: Math.min(total, EXPORT_MAX_ROWS),
        truncated: total > EXPORT_MAX_ROWS,
      });
      async function* rows(): AsyncGenerator<RenewalItem> {
        if (productId === null) return;
        let after: { at: Date; id: string } | undefined;
        let sent = 0;
        while (sent < EXPORT_MAX_ROWS) {
          const page = await renewalsPage(
            { ...query, limit: Math.min(EXPORT_BATCH, EXPORT_MAX_ROWS - sent), ...(after !== undefined && { after }) },
            now,
            productId,
          );
          yield* page.items;
          sent += page.items.length;
          if (page.next === null || page.items.length === 0) return;
          after = page.next;
        }
      }
      return { total, truncated: total > EXPORT_MAX_ROWS, rows: rows() };
    },
  };
}

/** A datetime read through a raw expression arrives as text; the pool is UTC (ADR-0032). */
function toDate(value: Date | string | null): Date | null {
  if (value === null) return null;
  const date = value instanceof Date ? value : new Date(`${String(value).replace(' ', 'T')}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export type DashboardAdminRepository = ReturnType<typeof createDashboardAdminRepository>;
