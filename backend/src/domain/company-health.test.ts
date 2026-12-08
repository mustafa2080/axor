import { describe, expect, it } from 'vitest';
import { companyHealthOf, healthReasonCodes, type HealthInput } from './company-health.js';

const NOW = new Date('2026-12-01T08:00:00Z');
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000);

const healthy: HealthInput = {
  status: 'active',
  subscriptions: [{ entitled: true, renewal: { state: 'active', band: 'later' } }],
  seats: { used: 3, limit: 10 },
  lastMemberActivityAt: daysAgo(1),
};
const codes = (input: HealthInput) => companyHealthOf(input, NOW).reasons.map((reason) => reason.code);

describe('company health (ADR-0050)', () => {
  it('is good with no reasons when nothing is wrong', () => {
    expect(companyHealthOf(healthy, NOW)).toEqual({ level: 'good', reasons: [] });
    // Unlimited seats and a renewal a month away are fine too.
    expect(
      companyHealthOf(
        { ...healthy, seats: { used: 500, limit: null }, subscriptions: [{ entitled: true, renewal: { state: 'trial', band: 'within_30' } }] },
        NOW,
      ).level,
    ).toBe('good');
  });

  it.each([
    ['suspended', 'company_suspended'],
    ['closed', 'company_closed'],
  ] as const)('a %s company is critical', (status, code) => {
    const health = companyHealthOf({ ...healthy, status }, NOW);
    expect(health.level).toBe('critical');
    expect(health.reasons[0]).toEqual({ code, severity: 'critical' });
  });

  it('tells "never subscribed" (attention) from "nothing gives access any more" (critical)', () => {
    expect(companyHealthOf({ ...healthy, subscriptions: [] }, NOW)).toEqual({
      level: 'attention',
      reasons: [{ code: 'no_subscription', severity: 'attention' }],
    });
    const ended = companyHealthOf(
      { ...healthy, subscriptions: [{ entitled: false, renewal: { state: 'expired', band: 'overdue' } }] },
      NOW,
    );
    expect(ended.level).toBe('critical');
    expect(ended.reasons.map((reason) => reason.code)).toEqual(['no_entitled_subscription', 'renewal_overdue']);
  });

  it('a canceled subscription is neither overdue nor ending soon', () => {
    expect(
      codes({
        ...healthy,
        subscriptions: [
          { entitled: true, renewal: { state: 'active', band: 'later' } },
          { entitled: false, renewal: { state: 'canceled', band: 'none' } },
        ],
      }),
    ).toEqual([]);
    expect(codes({ ...healthy, subscriptions: [{ entitled: false, renewal: { state: 'canceled', band: 'none' } }] })).toEqual([
      'no_entitled_subscription',
    ]);
  });

  it('grades the renewal by its band', () => {
    const withBand = (band: 'within_7' | 'within_14' | 'within_30' | 'overdue') =>
      companyHealthOf(
        {
          ...healthy,
          subscriptions: [
            { entitled: true, renewal: { state: 'active', band: 'later' } },
            { entitled: band !== 'overdue', renewal: { state: band === 'overdue' ? 'expired' : 'active', band } },
          ],
        },
        NOW,
      );
    expect(withBand('within_7')).toEqual({ level: 'at_risk', reasons: [{ code: 'renewal_within_7', severity: 'at_risk' }] });
    expect(withBand('within_14')).toEqual({ level: 'attention', reasons: [{ code: 'renewal_within_14', severity: 'attention' }] });
    expect(withBand('within_30').level).toBe('good');
    expect(withBand('overdue')).toEqual({ level: 'at_risk', reasons: [{ code: 'renewal_overdue', severity: 'at_risk' }] });
  });

  it('flags a company nobody signed in to for 14 days, or ever', () => {
    expect(codes({ ...healthy, lastMemberActivityAt: daysAgo(13.9) })).toEqual([]);
    expect(codes({ ...healthy, lastMemberActivityAt: daysAgo(14.1) })).toEqual(['no_recent_sign_in']);
    expect(companyHealthOf({ ...healthy, lastMemberActivityAt: null }, NOW)).toEqual({
      level: 'at_risk',
      reasons: [{ code: 'no_recent_sign_in', severity: 'at_risk' }],
    });
  });

  it('grades seat usage against the limit, and ignores it without a limit', () => {
    expect(codes({ ...healthy, seats: { used: 8, limit: 10 } })).toEqual([]);
    expect(codes({ ...healthy, seats: { used: 9, limit: 10 } })).toEqual(['seats_nearly_full']);
    expect(codes({ ...healthy, seats: { used: 10, limit: 10 } })).toEqual(['seats_full']);
    expect(codes({ ...healthy, seats: { used: 12, limit: 10 } })).toEqual(['seats_full']);
    expect(codes({ ...healthy, seats: { used: 0, limit: 0 } })).toEqual(['seats_full']);
    expect(codes({ ...healthy, seats: { used: 9999, limit: null } })).toEqual([]);
  });

  it('lists the most severe reasons first and takes the worst as the level', () => {
    const health = companyHealthOf(
      {
        status: 'suspended',
        subscriptions: [{ entitled: true, renewal: { state: 'active', band: 'within_14' } }],
        seats: { used: 10, limit: 10 },
        lastMemberActivityAt: null,
      },
      NOW,
    );
    expect(health.level).toBe('critical');
    expect(health.reasons).toEqual([
      { code: 'company_suspended', severity: 'critical' },
      { code: 'no_recent_sign_in', severity: 'at_risk' },
      { code: 'renewal_within_14', severity: 'attention' },
      { code: 'seats_full', severity: 'attention' },
    ]);
    for (const reason of health.reasons) expect(healthReasonCodes).toContain(reason.code);
  });
});
