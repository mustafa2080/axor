import type { TenantStatus } from '../database/schema/index.js';
import type { Renewal } from './renewal.js';

// Company health for platform staff (ADR-0050). Pure and deliberately simple: a level plus the
// machine-readable reasons that produced it, from signals that really exist in the database.
// It is a triage aid, not a score: nothing here is estimated or predicted.

export const healthLevels = ['good', 'attention', 'at_risk', 'critical'] as const;
export type HealthLevel = (typeof healthLevels)[number];

export const healthReasonCodes = [
  'company_suspended',
  'company_closed',
  'no_subscription',
  'no_entitled_subscription',
  'renewal_overdue',
  'renewal_within_7',
  'renewal_within_14',
  'no_recent_sign_in',
  'seats_full',
  'seats_nearly_full',
] as const;
export type HealthReasonCode = (typeof healthReasonCodes)[number];

export interface HealthReason {
  code: HealthReasonCode;
  severity: Exclude<HealthLevel, 'good'>;
}

/** No member session activity for this many days counts as "no recent sign-in". */
export const HEALTH_INACTIVE_DAYS = 14;
/** Seats used at or above this share of the limit count as "nearly full". */
export const HEALTH_SEATS_NEARLY_FULL_RATIO = 0.9;

const SEVERITY: Record<HealthReasonCode, HealthReason['severity']> = {
  company_suspended: 'critical',
  company_closed: 'critical',
  no_entitled_subscription: 'critical',
  renewal_overdue: 'at_risk',
  renewal_within_7: 'at_risk',
  no_recent_sign_in: 'at_risk',
  no_subscription: 'attention',
  renewal_within_14: 'attention',
  seats_full: 'attention',
  seats_nearly_full: 'attention',
};

const RANK: Record<HealthLevel, number> = { good: 0, attention: 1, at_risk: 2, critical: 3 };

export interface HealthInput {
  status: TenantStatus;
  subscriptions: ReadonlyArray<{ entitled: boolean; renewal: Pick<Renewal, 'state' | 'band'> }>;
  seats: { used: number; limit: number | null };
  /**
   * The newest session activity (sign-in or session refresh) of any member, or null when there is
   * none on record. Session rows are deleted a week after they expire (ADR-0025), so null means
   * "nobody signed in for longer than the session lifetime", not "unknown".
   */
  lastMemberActivityAt: Date | null;
}

export interface CompanyHealth {
  level: HealthLevel;
  /** Most severe first, then in the fixed order of `healthReasonCodes`. Empty when `good`. */
  reasons: HealthReason[];
}

export function companyHealthOf(input: HealthInput, now: Date): CompanyHealth {
  const found = new Set<HealthReasonCode>();

  if (input.status === 'suspended') found.add('company_suspended');
  if (input.status === 'closed') found.add('company_closed');

  // Canceled subscriptions are over by the company's or staff's decision: they are neither
  // "overdue" nor "about to end".
  const live = input.subscriptions.filter((subscription) => subscription.renewal.state !== 'canceled');
  if (input.subscriptions.length === 0) found.add('no_subscription');
  else if (!input.subscriptions.some((subscription) => subscription.entitled)) {
    found.add('no_entitled_subscription');
  }
  for (const subscription of live) {
    if (subscription.renewal.band === 'overdue') found.add('renewal_overdue');
    else if (subscription.renewal.band === 'within_7') found.add('renewal_within_7');
    else if (subscription.renewal.band === 'within_14') found.add('renewal_within_14');
  }

  const inactiveSince = now.getTime() - HEALTH_INACTIVE_DAYS * 86_400_000;
  if (input.lastMemberActivityAt === null || input.lastMemberActivityAt.getTime() < inactiveSince) {
    found.add('no_recent_sign_in');
  }

  const { used, limit } = input.seats;
  if (limit !== null && limit > 0) {
    if (used >= limit) found.add('seats_full');
    else if (used / limit >= HEALTH_SEATS_NEARLY_FULL_RATIO) found.add('seats_nearly_full');
  } else if (limit === 0) {
    found.add('seats_full');
  }

  const reasons = healthReasonCodes
    .filter((code) => found.has(code))
    .map((code) => ({ code, severity: SEVERITY[code] }))
    .sort((a, b) => RANK[b.severity] - RANK[a.severity]);
  const level = reasons.reduce<HealthLevel>(
    (worst, reason) => (RANK[reason.severity] > RANK[worst] ? reason.severity : worst),
    'good',
  );
  return { level, reasons };
}
