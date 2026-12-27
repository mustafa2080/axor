import { describe, expect, it } from 'vitest';
import { subscriptionStatuses } from '../database/schema/index.js';
import { isEntitled } from './subscription-state.js';
import { DEFAULT_REMINDER_LEAD_DAYS, renewalBands, renewalNoticeOf, renewalOf, renewalStates } from './renewal.js';

const CAIRO = 'Africa/Cairo';
const utc = (text: string) => new Date(`${text}Z`);
// 1 December 2026, 10:00 in Cairo (winter, UTC+2).
const NOW = utc('2026-12-01T08:00:00');
const inDays = (days: number, hour = 8) => new Date(Date.UTC(2026, 11, 1 + days, hour));

describe('renewal countdown (ADR-0047)', () => {
  it('uses the trial end for a trial and the period end otherwise', () => {
    const trialEnd = inDays(5);
    const periodEnd = inDays(40);
    expect(renewalOf({ status: 'trialing', trialEndsAt: trialEnd, currentPeriodEnd: periodEnd }, NOW, CAIRO).endsAt).toBe(trialEnd);
    expect(renewalOf({ status: 'active', trialEndsAt: trialEnd, currentPeriodEnd: periodEnd }, NOW, CAIRO).endsAt).toBe(periodEnd);
    // A trial row without trial_ends_at falls back to the period end the entitlement check uses.
    expect(renewalOf({ status: 'trialing', trialEndsAt: null, currentPeriodEnd: periodEnd }, NOW, CAIRO).endsAt).toBe(periodEnd);
  });

  it('counts calendar days in the platform zone: 0 is today, negative is in the past', () => {
    const at = (end: Date) =>
      renewalOf({ status: 'active', trialEndsAt: null, currentPeriodEnd: end }, NOW, CAIRO).daysRemaining;
    expect(at(utc('2026-12-01T20:00:00'))).toBe(0); // 22:00 tonight
    expect(at(utc('2026-12-01T22:30:00'))).toBe(1); // 00:30 tomorrow in Cairo, still 1 Dec in UTC
    expect(at(inDays(7))).toBe(7);
    expect(at(inDays(30))).toBe(30);
    expect(at(utc('2026-11-30T21:00:00'))).toBe(-1); // 23:00 yesterday
    expect(at(utc('2026-11-01T08:00:00'))).toBe(-30);
  });

  it('never returns a fraction, NaN or -0', () => {
    for (let minutes = -3000; minutes <= 3000; minutes += 37) {
      const end = new Date(NOW.getTime() + minutes * 60_000);
      const days = renewalOf({ status: 'active', trialEndsAt: null, currentPeriodEnd: end }, NOW, CAIRO).daysRemaining;
      expect(Number.isInteger(days)).toBe(true);
      expect(Object.is(days, -0)).toBe(false);
    }
  });

  it('has no end date, no days and no band when the dates are missing', () => {
    for (const status of ['trialing', 'active'] as const) {
      expect(renewalOf({ status, trialEndsAt: null, currentPeriodEnd: null }, NOW, CAIRO)).toEqual({
        endsAt: null,
        daysRemaining: null,
        state: 'no_end_date',
        band: 'none',
      });
    }
    // Ended subscriptions keep their own state even without a date.
    expect(renewalOf({ status: 'expired', trialEndsAt: null, currentPeriodEnd: null }, NOW, CAIRO)).toEqual({
      endsAt: null,
      daysRemaining: null,
      state: 'expired',
      band: 'overdue',
    });
    expect(renewalOf({ status: 'canceled', trialEndsAt: null, currentPeriodEnd: null }, NOW, CAIRO)).toEqual({
      endsAt: null,
      daysRemaining: null,
      state: 'canceled',
      band: 'none',
    });
  });

  it.each([
    [0, 'within_7'],
    [1, 'within_7'],
    [7, 'within_7'],
    [8, 'within_14'],
    [14, 'within_14'],
    [15, 'within_30'],
    [30, 'within_30'],
    [31, 'later'],
    [400, 'later'],
  ] as const)('a running subscription ending in %i days is in band %s', (days, band) => {
    // 12:00 UTC so day 0 is still ahead of NOW.
    const end = inDays(days, 12);
    expect(renewalOf({ status: 'active', trialEndsAt: null, currentPeriodEnd: end }, NOW, CAIRO)).toMatchObject({
      state: 'active',
      band,
      daysRemaining: days,
    });
    expect(renewalOf({ status: 'trialing', trialEndsAt: end, currentPeriodEnd: end }, NOW, CAIRO)).toMatchObject({
      state: 'trial',
      band,
    });
  });

  it('reads a running status whose end has passed as expired and overdue (the job may lag)', () => {
    const earlierToday = utc('2026-12-01T07:59:59');
    const result = renewalOf({ status: 'active', trialEndsAt: null, currentPeriodEnd: earlierToday }, NOW, CAIRO);
    expect(result).toMatchObject({ state: 'expired', band: 'overdue', daysRemaining: 0 });
    // Exactly at the end instant access has stopped (same boundary as isEntitled).
    expect(renewalOf({ status: 'active', trialEndsAt: null, currentPeriodEnd: NOW }, NOW, CAIRO).state).toBe('expired');
  });

  it('past_due and expired are overdue; canceled is not waiting for anything', () => {
    const end = inDays(-3);
    expect(renewalOf({ status: 'past_due', trialEndsAt: null, currentPeriodEnd: inDays(10) }, NOW, CAIRO)).toMatchObject({
      state: 'past_due',
      band: 'overdue',
      daysRemaining: 10,
    });
    expect(renewalOf({ status: 'expired', trialEndsAt: null, currentPeriodEnd: end }, NOW, CAIRO)).toMatchObject({
      state: 'expired',
      band: 'overdue',
      daysRemaining: -3,
    });
    expect(renewalOf({ status: 'canceled', trialEndsAt: null, currentPeriodEnd: inDays(10) }, NOW, CAIRO)).toMatchObject({
      state: 'canceled',
      band: 'none',
      daysRemaining: 10,
    });
  });

  it('agrees with isEntitled for every status and both sides of the end date', () => {
    for (const status of subscriptionStatuses) {
      for (const end of [null, inDays(-1), inDays(1)]) {
        const input = { status, trialEndsAt: end, currentPeriodEnd: end };
        const renewal = renewalOf(input, NOW, CAIRO);
        const running = renewal.state === 'trial' || renewal.state === 'active';
        expect(running, `${status} ${String(end)}`).toBe(isEntitled(input, NOW));
        expect(renewalStates).toContain(renewal.state);
        expect(renewalBands).toContain(renewal.band);
      }
    }
  });

  it('is DST-safe: days are counted across the Egyptian clock changes without drifting', () => {
    // 20 April 2026 10:00 Cairo (UTC+2). The clocks go forward on the 24th.
    const before = utc('2026-04-20T08:00:00');
    // Ends 27 April 00:30 Cairo summer time = 26 April 21:30 UTC: seven calendar days ahead,
    // although only 6 days 13.5 hours of real time separate the two instants.
    const end = utc('2026-04-26T21:30:00');
    expect(renewalOf({ status: 'active', trialEndsAt: null, currentPeriodEnd: end }, before, CAIRO).daysRemaining).toBe(7);
    // The fall-back day: 28 October 23:30 Cairo to 30 October 00:30 Cairo is two calendar days.
    const autumn = utc('2026-10-28T20:30:00');
    const autumnEnd = utc('2026-10-29T22:30:00');
    expect(renewalOf({ status: 'active', trialEndsAt: null, currentPeriodEnd: autumnEnd }, autumn, CAIRO).daysRemaining).toBe(2);
  });

  it('depends on the zone it is given, not on the machine', () => {
    const end = utc('2026-12-01T22:30:00');
    const input = { status: 'active' as const, trialEndsAt: null, currentPeriodEnd: end };
    expect(renewalOf(input, NOW, CAIRO).daysRemaining).toBe(1);
    expect(renewalOf(input, NOW, 'UTC').daysRemaining).toBe(0);
    expect(renewalOf(input, NOW, 'Pacific/Kiritimati').daysRemaining).toBe(1);
  });
});

describe('the "ends soon" notice (ADR-0066)', () => {
  const noticeAt = (now: Date, end: Date, status: (typeof subscriptionStatuses)[number] = 'active') =>
    renewalNoticeOf({ status, trialEndsAt: null, currentPeriodEnd: end }, now, CAIRO, DEFAULT_REMINDER_LEAD_DAYS);
  const end = utc('2026-12-20T12:00:00');

  it('is new again at each lead, from midnight in the platform zone, and says the days left today', () => {
    const on = (day: number) => noticeAt(utc(`2026-12-${String(day).padStart(2, '0')}T08:00:00`), end);
    expect(on(5)).toBeNull(); // 15 days left
    expect(on(6)).toEqual({ daysRemaining: 14, at: utc('2026-12-05T22:00:00') });
    expect(on(12)).toEqual({ daysRemaining: 8, at: utc('2026-12-05T22:00:00') });
    expect(on(13)).toEqual({ daysRemaining: 7, at: utc('2026-12-12T22:00:00') });
    expect(on(17)).toEqual({ daysRemaining: 3, at: utc('2026-12-16T22:00:00') });
    expect(on(20)).toEqual({ daysRemaining: 0, at: utc('2026-12-18T22:00:00') });
  });

  it('is never in the future, and is silent once the end passed or when nobody waits for a renewal', () => {
    expect(noticeAt(utc('2026-12-20T12:00:01'), end)).toBeNull();
    for (const status of ['canceled', 'expired', 'past_due'] as const) expect(noticeAt(inDays(16), end, status)).toBeNull();
    for (let hour = 0; hour < 24 * 20; hour += 5) {
      const now = new Date(NOW.getTime() + hour * 3_600_000);
      const notice = noticeAt(now, end);
      if (notice !== null) expect(notice.at.getTime()).toBeLessThanOrEqual(now.getTime());
    }
  });
});
