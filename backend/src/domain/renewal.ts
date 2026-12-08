import type { SubscriptionStatus } from '../database/schema/index.js';
import { calendarDaysBetween } from './calendar.js';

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
