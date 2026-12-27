import { and, asc, desc, eq, gt, inArray, lt, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import { conflict, notFound } from '../../common/errors.js';
import { uuidv7 } from '../../common/id.js';
import type { ShortCache } from '../../common/short-cache.js';
import { DEFAULT_PLATFORM_TIME_ZONE } from '../../domain/calendar.js';
import type { PlatformScope } from '../../domain/platform-scope.js';
import { renewalOf, type Renewal } from '../../domain/renewal.js';
import { isEntitled } from '../../domain/subscription-state.js';
import type { Database } from '../client.js';
import { isDuplicateEntry } from '../errors.js';
import { retryOnDeadlock } from '../retry.js';
import { wordMatch } from '../tenant-search.js';
import {
  auditLogs,
  plans,
  products,
  subscriptions,
  tenants,
  users,
  type SubscriptionStatus,
  type TenantStatus,
} from '../schema/index.js';
import type { AdminContext } from './catalog-admin.repository.js';
import { issueToken } from './auth-tokens.repository.js';
import { INVITE_TAKEN_MESSAGE, type InvitationToken } from './members.repository.js';
import { ALL_WAITING, createRenewalWindow } from './renewal-window.js';
import { assertSafeMetadata } from './tenant-audit-logs.repository.js';

type Tx = Parameters<Parameters<Database['db']['transaction']>[0]>[0];

export interface AdminTenantView {
  id: string;
  name: string;
  status: TenantStatus;
  closedAt: Date | null;
  createdAt: Date;
  userCount: number;
}

/** One subscription of a company in the list: which plan of which system, and where it stands. */
export interface AdminTenantPlan {
  productCode: string;
  productName: string;
  planCode: string;
  status: SubscriptionStatus;
  /** Whether it gives access right now (status AND end date). */
  entitled: boolean;
}

/** The subscription of a company that is first in the renewals list, with its countdown. */
export interface AdminTenantRenewal extends Renewal {
  subscriptionId: string;
  productCode: string;
  productName: string;
  planCode: string;
}

export interface AdminTenantListItem extends AdminTenantView {
  subscriptionCount: number;
  /** One entry per subscription (a company has at most one per system), ordered by system name. */
  plans: AdminTenantPlan[];
  /** Null when the company has nothing waiting for a renewal. */
  nearestRenewal: AdminTenantRenewal | null;
}

export type AdminTenantsSort = 'created' | 'renewal';

export interface AdminTenantsQuery {
  status?: TenantStatus;
  search?: string;
  /** `created`: newest company first (default). `renewal`: nearest renewal first, none last. */
  sort?: AdminTenantsSort;
  limit: number;
  /** Rows to skip, for `sort: 'created'` only: kept for callers that page by number. */
  offset?: number;
  /**
   * Keyset position: only rows after this one in the order of `sort`. For `created` it is the
   * company's creation time and id; for `renewal` the end date and SUBSCRIPTION id of the nearest
   * renewal, or `at: null` and the company id once the list is past the companies that have one.
   */
  after?: { at: Date | null; id: string };
}

export interface AdminTenantsPage {
  items: AdminTenantListItem[];
  /** The position to continue from, or null on the last page. */
  next: { at: Date | null; id: string } | null;
  /** Companies matching the filters, on every page. */
  total: number;
}

/** The subscriptions table under a second name, for "is there an earlier one of this company". */
const earlier = alias(subscriptions, 'earlier');

const userCount = sql<number>`count(${users.id})`.mapWith(Number);
// Every selected tenant column is grouped explicitly, so the query also works with ONLY_FULL_GROUP_BY.
const groupColumns = [tenants.id, tenants.name, tenants.status, tenants.closedAt, tenants.createdAt] as const;

/**
 * Companies as seen by platform staff (ADR-0011): list, suspend and reactivate.
 * Suspending takes effect on the very next request of every user of the company, because
 * authentication reads the company status from the database each time. The mandatory reason and
 * the status change are written in ONE transaction (no change without a trace).
 */
export function createTenantsAdminRepository(
  db: Database['db'],
  options: { now?: () => Date; timeZone?: string } = {},
) {
  const clock = options.now ?? (() => new Date());
  /** The platform business time zone, for the renewal countdown only (ADR-0047). */
  const timeZone = options.timeZone ?? DEFAULT_PLATFORM_TIME_ZONE;
  const window = createRenewalWindow(timeZone);

  async function viewOf(exec: Pick<Database['db'], 'select'>, id: string): Promise<AdminTenantView> {
    const [row] = await exec
      .select({
        id: tenants.id,
        name: tenants.name,
        status: tenants.status,
        closedAt: tenants.closedAt,
        createdAt: tenants.createdAt,
        userCount,
      })
      .from(tenants)
      .leftJoin(users, eq(users.tenantId, tenants.id))
      .where(eq(tenants.id, id))
      .groupBy(...groupColumns)
      .limit(1);
    if (row === undefined) throw notFound();
    return row;
  }

  async function audit(
    tx: Tx,
    ctx: AdminContext,
    action: string,
    tenantId: string,
    metadata: Record<string, unknown>,
  ): Promise<void> {
    assertSafeMetadata(metadata);
    await tx.insert(auditLogs).values({
      id: uuidv7(),
      actorUserId: ctx.actorUserId,
      tenantId,
      action,
      targetType: 'tenant',
      targetId: tenantId,
      metadata,
      requestId: ctx.requestId ?? null,
    });
  }

  /** Locks the company row, so two staff members cannot suspend/reactivate it at the same time. */
  async function lockStatus(tx: Tx, id: string): Promise<TenantStatus> {
    const [row] = await tx
      .select({ status: tenants.status })
      .from(tenants)
      .where(eq(tenants.id, id))
      .limit(1)
      .for('update');
    if (row === undefined) throw notFound();
    return row.status;
  }

  return {
    /**
     * A company staff set up for a customer (ADR-0066): the company, its owner as an invited person
     * without a password, and the token that lets the owner choose one. All or nothing.
     */
    async create(
      ctx: PlatformScope,
      input: { name: string; ownerEmail: string },
      token: InvitationToken,
    ): Promise<{ tenant: AdminTenantView; ownerId: string }> {
      const tenantId = uuidv7();
      const ownerId = uuidv7();
      try {
        return await db.transaction(async (tx) => {
          await tx.insert(tenants).values({ id: tenantId, name: input.name });
          await tx.insert(users).values({
            id: ownerId,
            email: input.ownerEmail,
            status: 'invited',
            tenantId,
            tenantRole: 'owner',
          });
          await issueToken(tx, { userId: ownerId, purpose: 'invitation', email: input.ownerEmail, ...token }, clock());
          await audit(tx, ctx, 'tenant.created_by_staff', tenantId, { ownerId });
          return { tenant: await viewOf(tx, tenantId), ownerId };
        });
      } catch (error) {
        if (isDuplicateEntry(error)) throw conflict(INVITE_TAKEN_MESSAGE);
        throw error;
      }
    },

    /**
     * A fresh link for a company owner who has not joined yet. Only for an owner, and only while
     * invited: staff can never make a link into an account somebody already uses. A company that
     * already has an owner inside renews its own invitations, so staff cannot take one of those.
     */
    async renewOwnerInvitation(ctx: PlatformScope, tenantId: string, token: InvitationToken): Promise<{ ownerId: string }> {
      return retryOnDeadlock(() =>
        db.transaction(async (tx) => {
          if ((await lockStatus(tx, tenantId)) !== 'active') throw conflict('The company is not active');
          const [owner] = await tx
            .select({ id: users.id, email: users.email, status: users.status })
            .from(users)
            .where(and(eq(users.tenantId, tenantId), eq(users.tenantRole, 'owner'), inArray(users.status, ['active', 'invited'])))
            // 'active' sorts before 'invited': an owner who is already inside is seen first.
            .orderBy(asc(users.status), asc(users.id))
            .limit(1)
            .for('update');
          if (owner?.status !== 'invited') throw conflict('This company has no owner waiting to join');
          await issueToken(tx, { userId: owner.id, purpose: 'invitation', email: owner.email, ...token }, clock());
          await audit(tx, ctx, 'tenant.owner_invitation_renewed', tenantId, { ownerId: owner.id });
          return { ownerId: owner.id };
        }),
      );
    },

    /**
     * The staff companies list (ADR-0054). Each company carries its member count, its plans and
     * its nearest renewal: the first of its subscriptions in the renewals list (`within=all` with
     * overdue), decided by the same window rule and the same `renewalOf` as that list.
     *
     * Five statements whatever the page size (by nearest renewal: five while the dated companies
     * fill the page, six from the page where they run out): the page of ids, the total,
     * the company rows, the member counts and the subscriptions of the page's companies (the first
     * two or three only when the page is empty). Keyset paging on (created_at, id), or in the order
     * of the renewals list with the companies that have no renewal last; `offset` is still honored
     * under the default sort for callers that have not moved to the cursor.
     */
    async list(_ctx: PlatformScope, query: AdminTenantsQuery, totals?: ShortCache): Promise<AdminTenantsPage> {
      const now = clock();
      const sort = query.sort ?? 'created';
      // Search by word through the FULLTEXT index, or "name starts with" on the name index when
      // the text has no searchable word (ADR-0035). Both are index reads; the old `LIKE '%text%'`
      // read every company. The text is always a bound value, never part of the SQL.
      const matches = query.search === undefined ? undefined : wordMatch(tenants.name, query.search);
      const filter = and(query.status === undefined ? undefined : eq(tenants.status, query.status), matches);
      const waiting = window.where(ALL_WAITING, now, undefined);
      const after = query.after;

      // Page the company ids first. Grouping the join with users in the same statement makes
      // MariaDB sort every company in a temporary table before LIMIT (ADR-0018); the details are
      // read only for the page's companies.
      let page: Array<{ id: string; at: Date | null; key: string }>;
      if (sort === 'renewal') {
        // A company's nearest renewal is its FIRST row in the renewals list, so the companies in
        // this order are that list with every later row of the same company left out. Two reads,
        // both of which stop as soon as the page is full instead of ranking every company:
        //  1. dated: walk the end-date index in (end, subscription id) order and keep a row only
        //     when no earlier waiting row of the same company exists;
        //  2. undated: companies with nothing waiting, in id order. They come after all the others.
        const end = subscriptions.currentPeriodEnd;
        const earlierWaiting = window.where(ALL_WAITING, now, undefined, earlier);
        const isFirstOfCompany = sql`not exists (
          select 1 from ${subscriptions} as earlier
          where ${earlier.tenantId} = ${subscriptions.tenantId} and ${earlierWaiting}
            and (${earlier.currentPeriodEnd} < ${end}
              or (${earlier.currentPeriodEnd} = ${end} and ${earlier.id} < ${subscriptions.id}))
        )`;
        const nothingWaiting = sql`not exists (
          select 1 from ${subscriptions} as earlier
          where ${earlier.tenantId} = ${tenants.id} and ${earlierWaiting}
        )`;
        const datedPosition =
          after === undefined
            ? undefined
            : after.at === null
              ? sql`false`
              : or(gt(end, after.at), and(eq(end, after.at), gt(subscriptions.id, after.id)));
        const datedBase = db.select({ id: subscriptions.tenantId, at: end, key: subscriptions.id }).from(subscriptions);
        // Without a company filter the companies table is not touched at all.
        const dated = await (filter === undefined ? datedBase : datedBase.innerJoin(tenants, eq(tenants.id, subscriptions.tenantId)))
          .where(and(waiting, isFirstOfCompany, filter, datedPosition))
          .orderBy(asc(end), asc(subscriptions.id))
          .limit(query.limit + 1);
        // The undated companies come after every dated one, so they are read only when the dated
        // rows do not fill the page (round 6). Their statement has to look at every waiting
        // subscription to know which companies have none (36 to 40 ms on 20,000 companies), and on
        // every page but the last ones its rows were thrown away by the slice below.
        const undated =
          dated.length > query.limit
            ? []
            : await db
                .select({ id: tenants.id })
                .from(tenants)
                .where(
                  and(filter, nothingWaiting, after === undefined || after.at !== null ? undefined : gt(tenants.id, after.id)),
                )
                .orderBy(asc(tenants.id))
                .limit(query.limit + 1);
        page = [...dated, ...undated.map((row) => ({ id: row.id, at: null, key: row.id }))].slice(0, query.limit + 1);
      } else {
        const position =
          after === undefined || after.at === null
            ? undefined
            : or(lt(tenants.createdAt, after.at), and(eq(tenants.createdAt, after.at), lt(tenants.id, after.id)));
        const rows = await db
          .select({ id: tenants.id, at: tenants.createdAt })
          .from(tenants)
          .where(and(filter, position))
          .orderBy(desc(tenants.createdAt), desc(tenants.id))
          .limit(query.limit + 1)
          .offset(query.offset ?? 0);
        page = rows.map((row) => ({ ...row, key: row.id }));
      }
      const countRows = async (): Promise<number> => {
        const [counted] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(tenants).where(filter);
        return counted?.n ?? 0;
      };
      // Counting every company costs the same on each page and grows with the platform. Without a
      // search there are only a few different totals, so they are remembered for a few seconds.
      const total =
        totals === undefined || matches !== undefined
          ? await countRows()
          : await totals.get(`companies-total:${query.status ?? 'all'}`, countRows);
      const shown = page.slice(0, query.limit);
      const last = shown.at(-1);
      const next = page.length > query.limit && last !== undefined ? { at: last.at, id: last.key } : null;
      if (shown.length === 0) return { items: [], next, total };
      const ids = shown.map((row) => row.id);
      // Rows and counts are read separately. One join grouped by all five company columns made
      // MariaDB copy every user row of the page's companies into a temporary table and sort it
      // (about 15,000 rows for a page of 50 companies with 300 people each). Grouped by the
      // company's primary key alone, the same join is read in key order from two indexes with no
      // temporary table (docs/performance/load-500x300.md).
      const [rows, counts, subs] = await Promise.all([
        db
          .select({
            id: tenants.id,
            name: tenants.name,
            status: tenants.status,
            closedAt: tenants.closedAt,
            createdAt: tenants.createdAt,
          })
          .from(tenants)
          .where(inArray(tenants.id, ids)),
        db
          .select({ id: tenants.id, userCount })
          .from(tenants)
          .leftJoin(users, eq(users.tenantId, tenants.id))
          .where(inArray(tenants.id, ids))
          .groupBy(tenants.id),
        // Every subscription of the page's companies (one per product at most), each marked by
        // the database with whether the window rule holds for it: the rule is evaluated in one
        // place for the sort above and for the item below.
        db
          .select({
            id: subscriptions.id,
            tenantId: subscriptions.tenantId,
            status: subscriptions.status,
            trialEndsAt: subscriptions.trialEndsAt,
            currentPeriodEnd: subscriptions.currentPeriodEnd,
            productCode: products.code,
            productName: products.name,
            planCode: plans.code,
            waiting: sql<number>`coalesce((${waiting}), 0)`.mapWith(Number),
          })
          .from(subscriptions)
          .innerJoin(products, eq(products.id, subscriptions.productId))
          .innerJoin(plans, eq(plans.id, subscriptions.planId))
          .where(inArray(subscriptions.tenantId, ids)),
      ]);
      const countOf = new Map(counts.map((row) => [row.id, row.userCount]));
      const subsOf = new Map<string, typeof subs>();
      for (const sub of subs) subsOf.set(sub.tenantId, [...(subsOf.get(sub.tenantId) ?? []), sub]);
      const byId = new Map(rows.map((row) => [row.id, row]));
      const items = ids.flatMap((id): AdminTenantListItem[] => {
        const row = byId.get(id);
        if (row === undefined) return [];
        const own = [...(subsOf.get(id) ?? [])].sort(
          (a, b) => a.productName.localeCompare(b.productName) || (a.productCode < b.productCode ? -1 : 1),
        );
        // The same order as the renewals list: earliest end date first, id as the tie-break.
        const first = own
          .filter((sub) => sub.waiting === 1 && sub.currentPeriodEnd !== null)
          .sort(
            (a, b) =>
              (a.currentPeriodEnd?.getTime() ?? 0) - (b.currentPeriodEnd?.getTime() ?? 0) || (a.id < b.id ? -1 : 1),
          )[0];
        return [
          {
            ...row,
            userCount: countOf.get(id) ?? 0,
            subscriptionCount: own.length,
            plans: own.map((sub) => ({
              productCode: sub.productCode,
              productName: sub.productName,
              planCode: sub.planCode,
              status: sub.status,
              entitled: isEntitled(sub, now),
            })),
            nearestRenewal:
              first === undefined
                ? null
                : {
                    subscriptionId: first.id,
                    productCode: first.productCode,
                    productName: first.productName,
                    planCode: first.planCode,
                    ...renewalOf(first, now, timeZone),
                  },
          },
        ];
      });
      return { items, next, total };
    },

    async suspend(ctx: AdminContext, id: string, reason: string): Promise<AdminTenantView> {
      return db.transaction(async (tx) => {
        const status = await lockStatus(tx, id);
        if (status !== 'active') throw conflict('Only an active company can be suspended');
        await tx.update(tenants).set({ status: 'suspended' }).where(eq(tenants.id, id));
        await audit(tx, ctx, 'tenant.suspended', id, { reason });
        return viewOf(tx, id);
      });
    },

    async reactivate(ctx: AdminContext, id: string, reason?: string): Promise<AdminTenantView> {
      return db.transaction(async (tx) => {
        const status = await lockStatus(tx, id);
        if (status !== 'suspended') throw conflict('Only a suspended company can be reactivated');
        await tx.update(tenants).set({ status: 'active' }).where(eq(tenants.id, id));
        await audit(tx, ctx, 'tenant.reactivated', id, reason === undefined ? {} : { reason });
        return viewOf(tx, id);
      });
    },
  };
}

export type TenantsAdminRepository = ReturnType<typeof createTenantsAdminRepository>;
