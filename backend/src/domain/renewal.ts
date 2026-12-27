import type { SubscriptionStatus } from '../database/schema/index.js';
import { calendarDaysBetween, dayNumberOf, startOfDay } from './calendar.js';

// The renewal countdown of one subscription (ADR-0047). Pure: the caller passes `now` and the
// platform time zone. One rule for the company's own screen, the staff dashboard, the exports and
// the reminder job, so they can never disagree about "how many days are left".

export const renewalStates = ['trial', 'active', 'past_due', 'canceled', 'expired', 'no_end_date'] as const;
export type RenewalState = (typeof renewalStates)[number];

export const renewalBands = ['overdue', 'within_7', 'within_14', 'within_30', 'later', 'none'] as const;
export type RenewalBand = (typeof renewalBands)[number];

export interface RenewalInput {
  status: SubscriptionStatus;
  trialEndsAt: Date | null;
  currentPeriodEnd: Date | null;
}

export interface Renewal {
  /** Trial end for a trial, period end otherwise; null when the subscription has no end date. */
  endsAt: Date | null;
  /**
   * Whole calendar days from today to the day `endsAt` falls on, in the platform time zone.
   * 0 = it ends today, negative = that many days ago. Null exactly when `endsAt` is null.
   */
  daysRemaining: number | null;
  state: RenewalState;
  band: RenewalBand;
}

/**
 * The date a subscription ends on: the trial end while it is a trial (falling back to the period
 * end, which every writer keeps equal to it), the period end otherwise.
 */
export function renewalEndOf(subscription: RenewalInput): Date | null {
  if (subscription.status === 'trialing') {
    return subscription.trialEndsAt ?? subscription.currentPeriodEnd;
  }
  return subscription.currentPeriodEnd;
}

function stateOf(subscription: RenewalInput, endsAt: Date | null, now: Date): RenewalState {
  switch (subscription.status) {
    case 'canceled':
      return 'canceled';
    case 'expired':
      return 'expired';
    case 'past_due':
      return 'past_due';
    case 'trialing':
    case 'active':
      // Same reading as `isEntitled`: no end date never grants access, and a passed end date has
      // ended even when the expiry job has not updated the stored status yet.
      if (endsAt === null) return 'no_end_date';
      if (endsAt.getTime() <= now.getTime()) return 'expired';
      return subscription.status === 'trialing' ? 'trial' : 'active';
  }
}

function bandOf(state: RenewalState, daysRemaining: number | null): RenewalBand {
  // A canceled subscription is not waiting for a renewal, and without a date there is no countdown.
  if (state === 'canceled' || state === 'no_end_date') return 'none';
  if (state === 'expired' || state === 'past_due') return 'overdue';
  if (daysRemaining === null) return 'none';
  if (daysRemaining <= 7) return 'within_7';
  if (daysRemaining <= 14) return 'within_14';
  if (daysRemaining <= 30) return 'within_30';
  return 'later';
}

export function renewalOf(subscription: RenewalInput, now: Date, timeZone: string): Renewal {
  const endsAt = renewalEndOf(subscription);
  const daysRemaining = endsAt === null ? null : calendarDaysBetween(now, endsAt, timeZone);
  const state = stateOf(subscription, endsAt, now);
  return { endsAt, daysRemaining, state, band: bandOf(state, daysRemaining) };
}

/** Days before the end at which a company is reminded, by email and in its bell (ADR-0051, ADR-0066). */
export const DEFAULT_REMINDER_LEAD_DAYS: readonly number[] = [14, 7, 3, 1];

/**
 * Which configured lead a subscription with `daysRemaining` days left is due for: the SMALLEST
 * lead that is still >= the days remaining. With leads 14, 7, 3, 1: 14..8 days left -> the 14-day
 * reminder, 7..4 -> the 7-day one, 3..2 -> 3, 1..0 -> 1. A pass that was missed (server down on
 * day 14) therefore catches up the next day instead of skipping the reminder. Null when the end is
 * further away than the largest lead, or already past.
 */
export function reminderLeadFor(daysRemaining: number, leadDays: readonly number[]): number | null {
  if (!Number.isInteger(daysRemaining) || daysRemaining < 0) return null;
  let chosen: number | null = null;
  for (const lead of leadDays) {
    if (lead >= daysRemaining && (chosen === null || lead < chosen)) chosen = lead;
  }
  return chosen;
}

/**
 * The "ends soon" notice of a running subscription. It is worked out, not stored: `at` is the first
 * instant of the day the countdown reached the lead it is on now, so it becomes new again at each
 * lead. Null when the end is not near, has passed, or nobody is waiting for a renewal.
 */
export function renewalNoticeOf(
  subscription: RenewalInput,
  now: Date,
  timeZone: string,
  leadDays: readonly number[],
): { daysRemaining: number; at: Date } | null {
  const { endsAt, daysRemaining, state } = renewalOf(subscription, now, timeZone);
  if (endsAt === null || daysRemaining === null || (state !== 'trial' && state !== 'active')) return null;
  const lead = reminderLeadFor(daysRemaining, leadDays);
  return lead === null ? null : { daysRemaining, at: startOfDay(dayNumberOf(endsAt, timeZone) - lead, timeZone) };
}
