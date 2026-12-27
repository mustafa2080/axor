import { and, asc, count, desc, eq, gt, inArray, isNull, lt, or } from 'drizzle-orm';
import type { TimeCursor } from '../../common/cursor.js';
import { conflict, notFound } from '../../common/errors.js';
import { uuidv7 } from '../../common/id.js';
import { DEFAULT_PLATFORM_TIME_ZONE, dayNumberOf, startOfDay } from '../../domain/calendar.js';
import { DEFAULT_REMINDER_LEAD_DAYS, renewalNoticeOf } from '../../domain/renewal.js';
import { RUNNING_SUBSCRIPTION_STATUSES } from '../../domain/subscription-state.js';
import type { TenantScope } from '../../domain/tenant-scope.js';
import { MAX_OPEN_TICKETS, MAX_TICKET_MESSAGES, statusAfterMessage } from '../../domain/ticket-policy.js';
import type { Database } from '../client.js';
import { retryOnDeadlock } from '../retry.js';
import { containsText } from '../tenant-search.js';
import {
  announcements,
  auditLogs,
  products,
  subscriptions,
  supportMessages,
  supportTickets,
  users,
  type AnnouncementLevel,
  type TicketKind,
  type TicketSide,
  type TicketStatus,
} from '../schema/index.js';
import { assertSafeMetadata } from './tenant-audit-logs.repository.js';
import { assertTenantActive } from './tenant-guard.js';

type Tx = Parameters<Parameters<Database['db']['transaction']>[0]>[0];

export interface TicketsQuery {
  status?: TicketStatus;
  kind?: TicketKind;
  /** Words of the subject; for staff, of the company name too. */
  search?: string;
  limit: number;
  after?: TimeCursor;
}

export interface TicketView {
  id: string;
  kind: TicketKind;
  subject: string;
  status: TicketStatus;
  lastMessageAt: Date;
  lastMessageSide: TicketSide;
  messageCount: number;
  createdAt: Date;
}

export interface TicketMessageView {
  id: string;
  side: TicketSide;
  /** The company member who wrote it; null for the platform side (staff are not named to companies). */
  authorName: string | null;
  body: string;
  createdAt: Date;
}

export interface TicketDetailView extends TicketView {
  messages: TicketMessageView[];
}

export interface NotificationView {
  kind: 'announcement' | 'ticket_reply' | 'renewal';
  id: string;
  level: AnnouncementLevel;
  /** For a renewal, the name of the system. */
  title: string;
  /** The notice's text; null for the other two. */
  body: string | null;
  /** Days until the subscription ends (0 = today); null unless it is a renewal. */
  daysRemaining: number | null;
  at: Date;
  unread: boolean;
}

export const ticketColumns = {
  id: supportTickets.id,
  kind: supportTickets.kind,
  subject: supportTickets.subject,
  status: supportTickets.status,
  lastMessageAt: supportTickets.lastMessageAt,
  lastMessageSide: supportTickets.lastMessageSide,
  messageCount: supportTickets.messageCount,
  createdAt: supportTickets.createdAt,
} as const;

/** How many notices and replies the bell looks at. Older ones are on their own pages. */
const FEED_SIZE = 20;

/**
 * A company's requests to the platform and its notifications (ADR-0066). The company half: every
 * statement carries `scope.tenantId`, so an id of another company does not exist here (404). The
 * staff half is support-admin.repository.ts.
 */
export function createSupportRepository(
  db: Database['db'],
  clock: () => Date = () => new Date(),
  options: { timeZone?: string; leadDays?: readonly number[] } = {},
) {
  const timeZone = options.timeZone ?? DEFAULT_PLATFORM_TIME_ZONE;
  const leadDays = options.leadDays ?? DEFAULT_REMINDER_LEAD_DAYS;

  async function audit(tx: Tx, scope: TenantScope, action: string, ticketId: string, kind: TicketKind, requestId?: string) {
    const metadata = { kind };
    assertSafeMetadata(metadata);
    await tx.insert(auditLogs).values({
      id: uuidv7(),
      tenantId: scope.tenantId,
      actorUserId: scope.actorUserId,
      action,
      targetType: 'ticket',
      targetId: ticketId,
      metadata,
      requestId: requestId ?? null,
    });
  }

  async function lockTicket(tx: Tx, scope: TenantScope, ticketId: string): Promise<TicketView> {
    const [row] = await tx
      .select(ticketColumns)
      .from(supportTickets)
      .where(and(eq(supportTickets.id, ticketId), eq(supportTickets.tenantId, scope.tenantId)))
      .limit(1)
      .for('update');
    if (row === undefined) throw notFound();
    return row;
  }

  /** 409 when the company already has its share of waiting requests. Needs the exclusive company lock. */
  async function assertRoomForOpen(tx: Tx, scope: TenantScope): Promise<void> {
    const [waiting] = await tx
      .select({ value: count() })
      .from(supportTickets)
      .where(and(eq(supportTickets.tenantId, scope.tenantId), eq(supportTickets.status, 'open')));
    if ((waiting?.value ?? 0) >= MAX_OPEN_TICKETS) {
      throw conflict('Too many requests are waiting. Add to one of them instead.');
    }
  }

  async function detail(exec: Pick<Database['db'], 'select'>, scope: TenantScope, ticketId: string): Promise<TicketDetailView> {
    const [ticket] = await exec
      .select(ticketColumns)
      .from(supportTickets)
      .where(and(eq(supportTickets.id, ticketId), eq(supportTickets.tenantId, scope.tenantId)))
      .limit(1);
    if (ticket === undefined) throw notFound();
    const messages = await exec
      .select({
        id: supportMessages.id,
        side: supportMessages.side,
        authorName: users.fullName,
        authorEmail: users.email,
        body: supportMessages.body,
        createdAt: supportMessages.createdAt,
      })
      .from(supportMessages)
      .innerJoin(users, eq(users.id, supportMessages.authorId))
      .where(and(eq(supportMessages.ticketId, ticketId), eq(supportMessages.tenantId, scope.tenantId)))
      .orderBy(asc(supportMessages.createdAt), asc(supportMessages.id))
      .limit(MAX_TICKET_MESSAGES);
    return {
      ...ticket,
      messages: messages.map(({ authorEmail, authorName, ...message }) => ({
        ...message,
        authorName: message.side === 'platform' ? null : (authorName ?? authorEmail),
      })),
    };
  }

  return {
    /** Newest activity first, by keyset. */
    list(scope: TenantScope, query: TicketsQuery): Promise<TicketView[]> {
      return db
        .select(ticketColumns)
        .from(supportTickets)
        .where(
          and(
            eq(supportTickets.tenantId, scope.tenantId),
            query.status === undefined ? undefined : eq(supportTickets.status, query.status),
            query.kind === undefined ? undefined : eq(supportTickets.kind, query.kind),
            query.search === undefined ? undefined : containsText(supportTickets.subject, query.search),
            query.after === undefined
              ? undefined
              : or(
                  lt(supportTickets.lastMessageAt, query.after.at),
                  and(eq(supportTickets.lastMessageAt, query.after.at), lt(supportTickets.id, query.after.id)),
                ),
          ),
        )
        .orderBy(desc(supportTickets.lastMessageAt), desc(supportTickets.id))
        .limit(query.limit);
    },

    get(scope: TenantScope, ticketId: string): Promise<TicketDetailView> {
      return detail(db, scope, ticketId);
    },

    open(
      scope: TenantScope,
      input: { kind: TicketKind; subject: string; body: string },
      requestId?: string,
    ): Promise<TicketDetailView> {
      return retryOnDeadlock(() =>
        db.transaction(async (tx) => {
          await assertTenantActive(tx, scope.tenantId, 'exclusive');
          await assertRoomForOpen(tx, scope);
          const id = uuidv7();
          const now = clock();
          await tx.insert(supportTickets).values({
            id,
            tenantId: scope.tenantId,
            openedBy: scope.actorUserId,
            kind: input.kind,
            subject: input.subject,
            lastMessageAt: now,
            lastMessageSide: 'company',
            createdAt: now,
          });
          await tx.insert(supportMessages).values({
            id: uuidv7(),
            ticketId: id,
            tenantId: scope.tenantId,
            authorId: scope.actorUserId,
            side: 'company',
            body: input.body,
            createdAt: now,
          });
          await audit(tx, scope, 'support.ticket_opened', id, input.kind, requestId);
          return detail(tx, scope, id);
        }),
      );
    },

    reply(scope: TenantScope, ticketId: string, body: string, requestId?: string): Promise<TicketDetailView> {
      return retryOnDeadlock(() =>
        db.transaction(async (tx) => {
          await assertTenantActive(tx, scope.tenantId, 'exclusive');
          const ticket = await lockTicket(tx, scope, ticketId);
          // Writing to a closed request opens it again, so it counts like a new one.
          if (ticket.status === 'closed') await assertRoomForOpen(tx, scope);
          if (ticket.messageCount >= MAX_TICKET_MESSAGES) throw conflict('This request is full. Open a new one.');
          const now = clock();
          await tx.insert(supportMessages).values({
            id: uuidv7(),
            ticketId,
            tenantId: scope.tenantId,
            authorId: scope.actorUserId,
            side: 'company',
            body,
            createdAt: now,
          });
          await tx
            .update(supportTickets)
            .set({
              status: statusAfterMessage(ticket.status, 'company') ?? ticket.status,
              lastMessageAt: now,
              lastMessageSide: 'company',
              messageCount: ticket.messageCount + 1,
            })
            .where(and(eq(supportTickets.id, ticketId), eq(supportTickets.tenantId, scope.tenantId)));
          await audit(tx, scope, 'support.ticket_replied', ticketId, ticket.kind, requestId);
          return detail(tx, scope, ticketId);
        }),
      );
    },

    /** The company has what it needs. Closing twice is the same as once. */
    close(scope: TenantScope, ticketId: string, requestId?: string): Promise<TicketDetailView> {
      return retryOnDeadlock(() =>
        db.transaction(async (tx) => {
          await assertTenantActive(tx, scope.tenantId);
          const ticket = await lockTicket(tx, scope, ticketId);
          if (ticket.status !== 'closed') {
            await tx
              .update(supportTickets)
              .set({ status: 'closed' })
              .where(and(eq(supportTickets.id, ticketId), eq(supportTickets.tenantId, scope.tenantId)));
            await audit(tx, scope, 'support.ticket_closed', ticketId, ticket.kind, requestId);
          }
          return detail(tx, scope, ticketId);
        }),
      );
    },

    /**
     * What the bell shows: notices for every company, notices for this one, requests the platform
     * answered, and subscriptions that end soon. Short index reads merged here, because one statement
     * with OR over "all companies or mine" cannot use the index for its order.
     */
    async notifications(scope: TenantScope): Promise<{ items: NotificationView[]; unread: number }> {
      const now = clock();
      const live = or(isNull(announcements.endsAt), gt(announcements.endsAt, now));
      const notice = {
        id: announcements.id,
        level: announcements.level,
        title: announcements.title,
        body: announcements.body,
        at: announcements.createdAt,
      };
      const newest = [desc(announcements.createdAt), desc(announcements.id)] as const;
      // The one read here without the company's id: only rows addressed to every company.
      const forEveryone = db
        .select(notice)
        .from(announcements)
        .where(and(isNull(announcements.tenantId), live))
        .orderBy(...newest)
        .limit(FEED_SIZE);
      const [[me], forAll, forUs, replies, ending] = await Promise.all([
        db
          .select({ seenAt: users.notificationsSeenAt, joinedAt: users.createdAt })
          .from(users)
          .where(and(eq(users.id, scope.actorUserId), eq(users.tenantId, scope.tenantId)))
          .limit(1),
        forEveryone,
        db
          .select(notice)
          .from(announcements)
          .where(and(eq(announcements.tenantId, scope.tenantId), live))
          .orderBy(...newest)
          .limit(FEED_SIZE),
        db
          .select({ id: supportTickets.id, title: supportTickets.subject, at: supportTickets.lastMessageAt })
          .from(supportTickets)
          // By who wrote last, not by status: an answer still counts after staff close the request.
          .where(and(eq(supportTickets.tenantId, scope.tenantId), eq(supportTickets.lastMessageSide, 'platform')))
          .orderBy(desc(supportTickets.lastMessageAt), desc(supportTickets.id))
          .limit(FEED_SIZE),
        // One row per system at most (`subscriptions_tenant_product_uq`).
        db
          .select({
            id: subscriptions.id,
            title: products.name,
            status: subscriptions.status,
            trialEndsAt: subscriptions.trialEndsAt,
            currentPeriodEnd: subscriptions.currentPeriodEnd,
            createdAt: subscriptions.createdAt,
          })
          .from(subscriptions)
          .innerJoin(products, eq(products.id, subscriptions.productId))
          .where(
            and(
              eq(subscriptions.tenantId, scope.tenantId),
              inArray(subscriptions.status, RUNNING_SUBSCRIPTION_STATUSES),
              gt(subscriptions.currentPeriodEnd, now),
              lt(subscriptions.currentPeriodEnd, startOfDay(dayNumberOf(now, timeZone) + Math.max(...leadDays) + 1, timeZone)),
            ),
          )
          .limit(FEED_SIZE),
      ]);
      // Someone who never opened the list has read nothing since they joined, not since forever.
      const seen = (me?.seenAt ?? me?.joinedAt ?? now).getTime();
      const items = [
        ...[...forAll, ...forUs].map((row) => ({ kind: 'announcement' as const, daysRemaining: null, ...row })),
        ...replies.map((row) => ({ kind: 'ticket_reply' as const, level: 'info' as const, body: null, daysRemaining: null, ...row })),
        ...ending.flatMap(({ id, title, createdAt, ...subscription }) => {
          const notice = renewalNoticeOf(subscription, now, timeZone, leadDays);
          // A 14-day trial is not "near its end" on the day it starts: wait for the next lead.
          if (notice === null || notice.at < createdAt) return [];
          return [{ kind: 'renewal' as const, id, title, level: 'info' as const, body: null, ...notice }];
        }),
      ]
        .toSorted((a, b) => b.at.getTime() - a.at.getTime() || (a.id < b.id ? 1 : -1))
        .slice(0, FEED_SIZE)
        .map((item) => ({ ...item, unread: item.at.getTime() > seen }));
      return { items, unread: items.filter((item) => item.unread).length };
    },

    /**
     * The person opened the list: read up to `until`, the newest item it showed. Not "up to now": a
     * notice published after the list was loaded was never on the screen. The time only moves forward.
     */
    async markNotificationsSeen(scope: TenantScope, until: Date): Promise<void> {
      const now = clock();
      const seenAt = until > now ? now : until;
      await db
        .update(users)
        .set({ notificationsSeenAt: seenAt })
        .where(
          and(
            eq(users.id, scope.actorUserId),
            eq(users.tenantId, scope.tenantId),
            or(isNull(users.notificationsSeenAt), lt(users.notificationsSeenAt, seenAt)),
          ),
        );
    },
  };
}

export type SupportRepository = ReturnType<typeof createSupportRepository>;
