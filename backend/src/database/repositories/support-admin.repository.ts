import { and, asc, count, desc, eq, gt, inArray, isNull, lt, lte, or, sql, type SQL } from 'drizzle-orm';
import type { TimeCursor } from '../../common/cursor.js';
import { conflict, notFound } from '../../common/errors.js';
import { uuidv7 } from '../../common/id.js';
import { DEFAULT_PLATFORM_TIME_ZONE, dayNumberOf, startOfDay } from '../../domain/calendar.js';
import type { PlatformScope } from '../../domain/platform-scope.js';
import { renewalNoticeOf } from '../../domain/renewal.js';
import { RUNNING_SUBSCRIPTION_STATUSES } from '../../domain/subscription-state.js';
import { MAX_TICKET_MESSAGES, statusAfterMessage } from '../../domain/ticket-policy.js';
import type { Database } from '../client.js';
import { retryOnDeadlock } from '../retry.js';
import { wordMatch } from '../tenant-search.js';
import {
  announcements,
  auditLogs,
  products,
  subscriptions,
  supportMessages,
  supportTickets,
  tenants,
  users,
  type AnnouncementLevel,
  type TicketSide,
} from '../schema/index.js';
import { ticketColumns, type TicketsQuery, type TicketView } from './support.repository.js';
import { assertSafeMetadata } from './tenant-audit-logs.repository.js';

type Tx = Parameters<Parameters<Database['db']['transaction']>[0]>[0];

export interface AdminTicketView extends TicketView {
  tenantId: string;
  tenantName: string;
}

export interface AdminTicketMessageView {
  id: string;
  side: TicketSide;
  authorEmail: string;
  authorName: string | null;
  body: string;
  createdAt: Date;
}

export interface AdminTicketDetailView extends AdminTicketView {
  messages: AdminTicketMessageView[];
}

export interface AnnouncementView {
  id: string;
  /** null = every company. */
  tenantId: string | null;
  tenantName: string | null;
  level: AnnouncementLevel;
  title: string;
  body: string;
  createdAt: Date;
  endsAt: Date | null;
}

/** One line of the staff bell, before it is marked read or unread for the person asking. */
export interface StaffNotificationView {
  kind: 'ticket' | 'renewal';
  /** The request, or the subscription. */
  id: string;
  tenantId: string;
  tenantName: string;
  /** The request's subject, or the name of the system. */
  title: string;
  /** Days until the subscription ends (0 = today); null for a request. */
  daysRemaining: number | null;
  at: Date;
}

/** Each half of the staff bell has its own room, so a day with many renewals never hides a request. */
const STAFF_FEED_SIZE = 10;
/** Staff hear of a subscription once, a week before its end. The full list is the renewals page. */
const STAFF_RENEWAL_LEAD_DAYS = 7;

const adminTicketColumns = { ...ticketColumns, tenantId: supportTickets.tenantId, tenantName: sql<string>`${tenants.name}` } as const;

const announcementColumns = {
  id: announcements.id,
  tenantId: announcements.tenantId,
  tenantName: tenants.name,
  level: announcements.level,
  title: announcements.title,
  body: announcements.body,
  createdAt: announcements.createdAt,
  endsAt: announcements.endsAt,
} as const;

/**
 * Requests from every company, and platform notices, for staff (ADR-0066). Every method takes the
 * branded PlatformScope first; the company half is support.repository.ts.
 */
export function createSupportAdminRepository(
  db: Database['db'],
  clock: () => Date = () => new Date(),
  timeZone: string = DEFAULT_PLATFORM_TIME_ZONE,
) {
  async function audit(
    tx: Tx,
    ctx: PlatformScope,
    row: { tenantId: string | null; action: string; targetType: string; targetId: string; metadata: Record<string, unknown> },
  ): Promise<void> {
    assertSafeMetadata(row.metadata);
    await tx.insert(auditLogs).values({
      id: uuidv7(),
      actorUserId: ctx.actorUserId,
      requestId: ctx.requestId ?? null,
      ...row,
    });
  }

  async function detail(exec: Pick<Database['db'], 'select'>, ticketId: string): Promise<AdminTicketDetailView> {
    const [ticket] = await exec
      .select(adminTicketColumns)
      .from(supportTickets)
      .innerJoin(tenants, eq(tenants.id, supportTickets.tenantId))
      .where(eq(supportTickets.id, ticketId))
      .limit(1);
    if (ticket === undefined) throw notFound();
    const messages = await exec
      .select({
        id: supportMessages.id,
        side: supportMessages.side,
        authorEmail: users.email,
        authorName: users.fullName,
        body: supportMessages.body,
        createdAt: supportMessages.createdAt,
      })
      .from(supportMessages)
      .innerJoin(users, eq(users.id, supportMessages.authorId))
      .where(eq(supportMessages.ticketId, ticketId))
      .orderBy(asc(supportMessages.createdAt), asc(supportMessages.id))
      .limit(MAX_TICKET_MESSAGES);
    return { ...ticket, messages };
  }

  async function lockTicket(tx: Tx, ticketId: string) {
    const [row] = await tx
      .select({ ...ticketColumns, tenantId: supportTickets.tenantId })
      .from(supportTickets)
      .where(eq(supportTickets.id, ticketId))
      .limit(1)
      .for('update');
    if (row === undefined) throw notFound();
    return row;
  }

  async function announcementOf(exec: Pick<Database['db'], 'select'>, id: string): Promise<AnnouncementView> {
    const [row] = await exec
      .select(announcementColumns)
      .from(announcements)
      .leftJoin(tenants, eq(tenants.id, announcements.tenantId))
      .where(eq(announcements.id, id))
      .limit(1);
    if (row === undefined) throw notFound();
    return row;
  }

  async function lockAnnouncement(tx: Tx, id: string) {
    const [row] = await tx
      .select({ tenantId: announcements.tenantId, title: announcements.title, endsAt: announcements.endsAt })
      .from(announcements)
      .where(eq(announcements.id, id))
      .limit(1)
      .for('update');
    if (row === undefined) throw notFound();
    return row;
  }

  return {
    /** The queue. Waiting requests come longest-waiting first; every other view newest first. */
    async listTickets(_ctx: PlatformScope, query: TicketsQuery): Promise<AdminTicketView[]> {
      const oldestFirst = query.status === 'open';
      const [past, order] = oldestFirst ? [gt, asc] : [lt, desc];
      // Every request has a company, so both joins give the same rows. LEFT makes the index of
      // `support_tickets` lead: with an inner join the optimizer sometimes started from `tenants` and
      // sorted every request. A company-name search is the one that must start from `tenants`.
      const page = (matches?: SQL, join: 'leftJoin' | 'innerJoin' = 'leftJoin') =>
        db
          .select(adminTicketColumns)
          .from(supportTickets)
          [join](tenants, eq(tenants.id, supportTickets.tenantId))
          .where(
            and(
              matches,
              query.status === undefined ? undefined : eq(supportTickets.status, query.status),
              query.kind === undefined ? undefined : eq(supportTickets.kind, query.kind),
              query.after === undefined
                ? undefined
                : or(
                    past(supportTickets.lastMessageAt, query.after.at),
                    and(eq(supportTickets.lastMessageAt, query.after.at), past(supportTickets.id, query.after.id)),
                  ),
            ),
          )
          .orderBy(order(supportTickets.lastMessageAt), order(supportTickets.id))
          .limit(query.limit);
      if (query.search === undefined) return page();
      // By subject or by company name. One OR across two tables can use neither word index, so each
      // side is read as its own page and the two are merged in the list's order.
      const [bySubject, byCompany] = await Promise.all([
        page(wordMatch(supportTickets.subject, query.search)),
        page(wordMatch(tenants.name, query.search), 'innerJoin'),
      ]);
      const sign = oldestFirst ? 1 : -1;
      return [...new Map([...bySubject, ...byCompany].map((ticket) => [ticket.id, ticket])).values()]
        .sort((a, b) => sign * (a.lastMessageAt.getTime() - b.lastMessageAt.getTime() || (a.id < b.id ? -1 : 1)))
        .slice(0, query.limit);
    },

    /** Requests waiting for staff: the number beside the menu entry. */
    async countWaiting(_ctx: PlatformScope): Promise<number> {
      const [row] = await db.select({ value: count() }).from(supportTickets).where(eq(supportTickets.status, 'open'));
      return row?.value ?? 0;
    },

    /**
     * The staff bell: the newest waiting requests, and the subscriptions that most recently came
     * within a week of their end. The same for everyone who may read it; what is new for one person
     * is decided with `notificationsSeenAt`.
     */
    async notifications(_ctx: PlatformScope): Promise<StaffNotificationView[]> {
      const now = clock();
      const [waiting, ending] = await Promise.all([
        db
          .select({ id: supportTickets.id, title: supportTickets.subject, tenantId: supportTickets.tenantId, at: supportTickets.lastMessageAt })
          .from(supportTickets)
          .where(eq(supportTickets.status, 'open'))
          .orderBy(desc(supportTickets.lastMessageAt), desc(supportTickets.id))
          .limit(STAFF_FEED_SIZE),
        db
          .select({ id: subscriptions.id })
          .from(subscriptions)
          .where(
            and(
              gt(subscriptions.currentPeriodEnd, now),
              lt(subscriptions.currentPeriodEnd, startOfDay(dayNumberOf(now, timeZone) + STAFF_RENEWAL_LEAD_DAYS + 1, timeZone)),
              inArray(subscriptions.status, RUNNING_SUBSCRIPTION_STATUSES),
            ),
          )
          .orderBy(desc(subscriptions.currentPeriodEnd), desc(subscriptions.id))
          .limit(STAFF_FEED_SIZE),
      ]);
      const [companies, details] = await Promise.all([
        waiting.length === 0
          ? []
          : db.select({ id: tenants.id, name: tenants.name }).from(tenants).where(inArray(tenants.id, waiting.map((row) => row.tenantId))),
        ending.length === 0
          ? []
          : db
              .select({
                id: subscriptions.id,
                tenantId: subscriptions.tenantId,
                tenantName: tenants.name,
                title: products.name,
                status: subscriptions.status,
                trialEndsAt: subscriptions.trialEndsAt,
                currentPeriodEnd: subscriptions.currentPeriodEnd,
              })
              .from(subscriptions)
              .innerJoin(tenants, eq(tenants.id, subscriptions.tenantId))
              .innerJoin(products, eq(products.id, subscriptions.productId))
              .where(inArray(subscriptions.id, ending.map((row) => row.id))),
      ]);
      const nameOf = new Map(companies.map((company) => [company.id, company.name]));
      return [
        ...waiting.map((row) => ({ kind: 'ticket' as const, daysRemaining: null, tenantName: nameOf.get(row.tenantId) ?? '', ...row })),
        ...details.flatMap(({ id, tenantId, tenantName, title, ...subscription }) => {
          const notice = renewalNoticeOf(subscription, now, timeZone, [STAFF_RENEWAL_LEAD_DAYS]);
          return notice === null ? [] : [{ kind: 'renewal' as const, id, tenantId, tenantName, title, ...notice }];
        }),
      ].toSorted((a, b) => b.at.getTime() - a.at.getTime() || (a.id < b.id ? 1 : -1));
    },

    /** Up to when this staff member has read the bell. One who never opened it: since they joined. */
    async notificationsSeenAt(ctx: PlatformScope): Promise<Date> {
      const [me] = await db
        .select({ seenAt: users.notificationsSeenAt, joinedAt: users.createdAt })
        .from(users)
        .where(and(eq(users.id, ctx.actorUserId), isNull(users.tenantId)))
        .limit(1);
      return me?.seenAt ?? me?.joinedAt ?? clock();
    },

    /** As in support.repository.ts: up to the newest item that was on the screen, and only forward. */
    async markNotificationsSeen(ctx: PlatformScope, until: Date): Promise<void> {
      const now = clock();
      const seenAt = until > now ? now : until;
      await db
        .update(users)
        .set({ notificationsSeenAt: seenAt })
        .where(
          and(
            eq(users.id, ctx.actorUserId),
            isNull(users.tenantId),
            or(isNull(users.notificationsSeenAt), lt(users.notificationsSeenAt, seenAt)),
          ),
        );
    },

    async getTicket(_ctx: PlatformScope, ticketId: string): Promise<AdminTicketDetailView> {
      return detail(db, ticketId);
    },

    async replyToTicket(ctx: PlatformScope, ticketId: string, body: string): Promise<AdminTicketDetailView> {
      return retryOnDeadlock(() =>
        db.transaction(async (tx) => {
          const ticket = await lockTicket(tx, ticketId);
          const status = statusAfterMessage(ticket.status, 'platform');
          if (status === null) throw conflict('This request is closed');
          if (ticket.messageCount >= MAX_TICKET_MESSAGES) throw conflict('This request is full. Close it.');
          const now = clock();
          await tx.insert(supportMessages).values({
            id: uuidv7(),
            ticketId,
            tenantId: ticket.tenantId,
            authorId: ctx.actorUserId,
            side: 'platform',
            body,
            createdAt: now,
          });
          await tx
            .update(supportTickets)
            .set({ status, lastMessageAt: now, lastMessageSide: 'platform', messageCount: ticket.messageCount + 1 })
            .where(eq(supportTickets.id, ticketId));
          await audit(tx, ctx, {
            tenantId: ticket.tenantId,
            action: 'support.ticket_answered',
            targetType: 'ticket',
            targetId: ticketId,
            metadata: { kind: ticket.kind },
          });
          return detail(tx, ticketId);
        }),
      );
    },

    async closeTicket(ctx: PlatformScope, ticketId: string): Promise<AdminTicketDetailView> {
      return retryOnDeadlock(() =>
        db.transaction(async (tx) => {
          const ticket = await lockTicket(tx, ticketId);
          if (ticket.status !== 'closed') {
            await tx.update(supportTickets).set({ status: 'closed' }).where(eq(supportTickets.id, ticketId));
            await audit(tx, ctx, {
              tenantId: ticket.tenantId,
              action: 'support.ticket_closed',
              targetType: 'ticket',
              targetId: ticketId,
              metadata: { kind: ticket.kind },
            });
          }
          return detail(tx, ticketId);
        }),
      );
    },

    async listAnnouncements(
      _ctx: PlatformScope,
      query: { state?: 'live' | 'ended'; limit: number; after?: TimeCursor },
    ): Promise<AnnouncementView[]> {
      const now = clock();
      return db
        .select(announcementColumns)
        .from(announcements)
        .leftJoin(tenants, eq(tenants.id, announcements.tenantId))
        .where(
          and(
            query.state === undefined
              ? undefined
              : query.state === 'live'
                ? or(isNull(announcements.endsAt), gt(announcements.endsAt, now))
                : lte(announcements.endsAt, now),
            query.after === undefined
              ? undefined
              : or(
                  lt(announcements.createdAt, query.after.at),
                  and(eq(announcements.createdAt, query.after.at), lt(announcements.id, query.after.id)),
                ),
          ),
        )
        .orderBy(desc(announcements.createdAt), desc(announcements.id))
        .limit(query.limit);
    },

    async publishAnnouncement(
      ctx: PlatformScope,
      input: { tenantId: string | null; level: AnnouncementLevel; title: string; body: string; endsAt: Date | null },
    ): Promise<AnnouncementView> {
      return db.transaction(async (tx) => {
        if (input.tenantId !== null) {
          const [company] = await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, input.tenantId)).limit(1);
          if (company === undefined) throw notFound('Company not found');
        }
        const id = uuidv7();
        await tx.insert(announcements).values({
          id,
          tenantId: input.tenantId,
          level: input.level,
          title: input.title,
          body: input.body,
          createdBy: ctx.actorUserId,
          createdAt: clock(),
          endsAt: input.endsAt,
        });
        await audit(tx, ctx, {
          tenantId: input.tenantId,
          action: 'announcement.published',
          targetType: 'announcement',
          targetId: id,
          metadata: { level: input.level, everyone: input.tenantId === null },
        });
        return announcementOf(tx, id);
      });
    },

    /** Corrects a notice that is still showing. One that ended is history: publish a new one instead. */
    async editAnnouncement(
      ctx: PlatformScope,
      id: string,
      patch: { level?: AnnouncementLevel; title?: string; body?: string; endsAt?: Date | null },
    ): Promise<AnnouncementView> {
      return db.transaction(async (tx) => {
        const current = await lockAnnouncement(tx, id);
        if (current.endsAt !== null && current.endsAt.getTime() <= clock().getTime()) throw conflict('This notice already ended');
        await tx.update(announcements).set(patch).where(eq(announcements.id, id));
        await audit(tx, ctx, {
          tenantId: current.tenantId,
          action: 'announcement.edited',
          targetType: 'announcement',
          targetId: id,
          metadata: { fields: Object.keys(patch) },
        });
        return announcementOf(tx, id);
      });
    },

    /** Removes a notice from every list, for one published by mistake. The trail keeps its title. */
    async deleteAnnouncement(ctx: PlatformScope, id: string): Promise<void> {
      await db.transaction(async (tx) => {
        const current = await lockAnnouncement(tx, id);
        await tx.delete(announcements).where(eq(announcements.id, id));
        await audit(tx, ctx, {
          tenantId: current.tenantId,
          action: 'announcement.deleted',
          targetType: 'announcement',
          targetId: id,
          metadata: { title: current.title, everyone: current.tenantId === null },
        });
      });
    },

    /** Stops showing a notice now. One that already ended keeps its end date. */
    async endAnnouncement(ctx: PlatformScope, id: string): Promise<AnnouncementView> {
      return db.transaction(async (tx) => {
        const now = clock();
        const [result] = await tx
          .update(announcements)
          .set({ endsAt: now })
          .where(and(eq(announcements.id, id), or(isNull(announcements.endsAt), gt(announcements.endsAt, now))));
        const view = await announcementOf(tx, id);
        if (result.affectedRows > 0) {
          await audit(tx, ctx, {
            tenantId: view.tenantId,
            action: 'announcement.ended',
            targetType: 'announcement',
            targetId: id,
            metadata: {},
          });
        }
        return view;
      });
    },
  };
}

export type SupportAdminRepository = ReturnType<typeof createSupportAdminRepository>;
