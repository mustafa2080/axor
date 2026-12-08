import { describe, expect, it } from 'vitest'
import { SUBSCRIPTION_STATUSES } from '../api/subscriptions.ts'
import { availableActions, dateInputValue, periodEndIso } from './subscription-actions.ts'
import { renewedEnd } from './subscription-actions.ts'

const now = new Date(2026, 9, 22, 12, 0, 0) // 22 أكتوبر 2026 ظهراً بتوقيت الجهاز

describe('availableActions', () => {
  it('matches the backend transition table', () => {
    expect(availableActions('trialing')).toEqual(['extend', 'cancel'])
    expect(availableActions('active')).toEqual(['cancel'])
    expect(availableActions('past_due')).toEqual(['activate', 'cancel'])
    expect(availableActions('canceled')).toEqual(['activate'])
    expect(availableActions('expired')).toEqual(['activate'])
  })

  it('only offers extend on a running trial', () => {
    for (const status of SUBSCRIPTION_STATUSES) {
      expect(availableActions(status).includes('extend')).toBe(status === 'trialing')
    }
  })
})

describe('periodEndIso', () => {
  it('turns a date into the end of that local day', () => {
    const iso = periodEndIso('2026-11-30', now)
    expect(iso).not.toBeNull()
    const end = new Date(iso as string)
    expect([end.getFullYear(), end.getMonth(), end.getDate()]).toEqual([2026, 10, 30])
    expect([end.getHours(), end.getMinutes(), end.getSeconds()]).toEqual([23, 59, 59])
  })

  it('accepts today (end of day is still in the future) but not yesterday', () => {
    expect(periodEndIso('2026-10-22', now)).not.toBeNull()
    expect(periodEndIso('2026-10-21', now)).toBeNull()
  })

  it('rejects malformed and impossible dates', () => {
    expect(periodEndIso('', now)).toBeNull()
    expect(periodEndIso('22/10/2026', now)).toBeNull()
    expect(periodEndIso('2027-02-31', now)).toBeNull()
    expect(periodEndIso('2027-13-01', now)).toBeNull()
  })

  it('rejects dates more than 5 years ahead', () => {
    expect(periodEndIso('2031-10-01', now)).not.toBeNull()
    expect(periodEndIso('2032-01-01', now)).toBeNull()
  })
})

describe('dateInputValue', () => {
  it('formats a date N days ahead and round-trips through periodEndIso', () => {
    expect(dateInputValue(now, 30)).toBe('2026-11-21')
    expect(periodEndIso(dateInputValue(now, 30), now)).not.toBeNull()
  })
})

describe('renewedEnd (the new end shown before confirming a renewal)', () => {
  const now = new Date('2026-12-01T08:00:00.000Z')
  const DAY = 86_400_000
  const iso = (date: Date | null) => (date === null ? null : date.toISOString())

  it('by days: counts from the current end while the subscription is still running', () => {
    expect(iso(renewedEnd({ days: 30 }, { status: 'active', periodEnd: '2026-12-10T10:00:00.000Z' }, now))).toBe('2027-01-09T10:00:00.000Z')
    expect(iso(renewedEnd({ days: 30 }, { status: 'trialing', periodEnd: '2026-12-05T10:00:00.000Z' }, now))).toBe('2027-01-04T10:00:00.000Z')
  })

  it('by days: counts from now when it is not running (ended, canceled, overdue, or its date has passed or is missing)', () => {
    const fromNow = new Date(now.getTime() + 30 * DAY).toISOString()
    for (const status of ['expired', 'canceled', 'past_due']) {
      expect(iso(renewedEnd({ days: 30 }, { status, periodEnd: '2027-06-01T00:00:00.000Z' }, now))).toBe(fromNow)
    }
    expect(iso(renewedEnd({ days: 30 }, { status: 'active', periodEnd: '2026-11-20T10:00:00.000Z' }, now))).toBe(fromNow)
    expect(iso(renewedEnd({ days: 30 }, { status: 'active', periodEnd: now.toISOString() }, now))).toBe(fromNow)
    expect(iso(renewedEnd({ days: 30 }, { status: 'active', periodEnd: null }, now))).toBe(fromNow)
  })

  it('by date: the end of that day, whatever the current state (even when nothing is known about it)', () => {
    const expected = new Date(2027, 0, 15, 23, 59, 59).toISOString()
    expect(iso(renewedEnd({ until: '2027-01-15' }, undefined, now))).toBe(expected)
    expect(iso(renewedEnd({ until: '2027-01-15' }, { status: 'expired', periodEnd: null }, now))).toBe(expected)
  })

  it('shows nothing rather than a guess', () => {
    // The stored period end is not known for a running subscription (a trial row of the renewals list).
    expect(renewedEnd({ days: 30 }, { status: 'trialing', periodEnd: undefined }, now)).toBeNull()
    expect(renewedEnd({ days: 30 }, undefined, now)).toBeNull()
    // Unknown or missing status, unreadable date.
    expect(renewedEnd({ days: 30 }, { status: 'paused', periodEnd: null }, now)).toBeNull()
    expect(renewedEnd({ days: 30 }, { status: null, periodEnd: null }, now)).toBeNull()
    expect(renewedEnd({ days: 30 }, { status: 'active', periodEnd: 'not a date' }, now)).toBeNull()
    // Input the server would refuse.
    for (const days of [null, 0, -1, 1.5, 1831, Number.NaN]) expect(renewedEnd({ days }, { status: 'expired', periodEnd: null }, now)).toBeNull()
    expect(renewedEnd({ until: '2026-11-30' }, undefined, now)).toBeNull()
    expect(renewedEnd({ until: '2033-01-01' }, undefined, now)).toBeNull()
    expect(renewedEnd({ until: '' }, undefined, now)).toBeNull()
    // More than 5 years ahead once added to a far current end.
    expect(renewedEnd({ days: 1830 }, { status: 'active', periodEnd: '2027-12-01T00:00:00.000Z' }, now)).toBeNull()
    expect(renewedEnd({ days: 30 }, { status: 'expired', periodEnd: null }, new Date(Number.NaN))).toBeNull()
  })
})
