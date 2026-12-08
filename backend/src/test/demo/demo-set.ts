/**
 * The demo set (docs/demo-accounts.md): trial accounts for every role, spread over companies in
 * every state the dashboards show. This file is the DEFINITION only: pure data and pure functions,
 * no database and no clock of its own. `demo-seed.ts` writes it and removes it.
 *
 * How a demo record is recognised (the only thing the remove command trusts):
 *   - every company, user, subscription and catalog row the seed creates has an id that starts
 *     with DEMO_ID_PREFIX. Real ids are UUIDv7 made from the current time and start with `01…`
 *     for the next few thousand years, so the two can never collide;
 *   - every demo user's email ends with `@demo.axor.test` (`.test` is reserved by RFC 2606: mail to
 *     it can never be delivered anywhere).
 * Rows without an id of their own in this scheme (history, audit, sessions) are demo rows when
 * they belong to a demo company or a demo user.
 *
 * Lives under src/test on purpose, next to the load and performance seeds: it is local tooling,
 * never imported by the server.
 */
import type { PlatformRole, SubscriptionStatus, TenantRole, TenantStatus, UserStatus } from '../../database/schema/index.js';
import { dayNumberOf, startOfDay } from '../../domain/calendar.js';

export const DEMO_EMAIL_DOMAIN = 'demo.axor.test';
export const DEMO_ID_PREFIX = 'de300000-0000-7000-8000-';
/** The environment variable that overrides the demo password. */
export const DEMO_PASSWORD_ENV = 'DEMO_SEED_PASSWORD'; // secret-scan:allow: the NAME of an environment variable, not a value
/**
 * NOT a secret: the documented password of the local trial accounts (docs/demo-accounts.md).
 * It passes the password policy and is deliberately not something anybody would use for real.
 */
export const DEMO_DEFAULT_PASSWORD = 'Demo-Local-2468';

const KINDS = { tenant: 0x01, user: 0x02, subscription: 0x03, product: 0x10, activity: 0x11, plan: 0x12, planVersion: 0x13 } as const;
export type DemoIdKind = keyof typeof KINDS;

/** A fixed, UUID-shaped id (version 7, variant 8) inside the demo range. */
export function demoId(kind: DemoIdKind, n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 0xffffffff) throw new Error('demo id number out of range');
  return `${DEMO_ID_PREFIX}${KINDS[kind].toString(16).padStart(2, '0')}${n.toString(16).padStart(10, '0')}`;
}

export const isDemoId = (id: string): boolean => id.startsWith(DEMO_ID_PREFIX);
export const demoEmail = (local: string): string => `${local}@${DEMO_EMAIL_DOMAIN}`;
export const isDemoEmail = (email: string): boolean => email.toLowerCase().endsWith(`@${DEMO_EMAIL_DOMAIN}`);

// ---- Staff -----------------------------------------------------------------------------------

export interface DemoStaff {
  n: number;
  local: string;
  role: PlatformRole;
  fullName: string;
}

/** One account per platform role that exists (`platformRoles` in database/schema/enums.ts). */
export const DEMO_STAFF: readonly DemoStaff[] = [
  { n: 1, local: 'platform.owner', role: 'owner', fullName: 'مالك المنصة (تجريبي)' },
  { n: 2, local: 'platform.admin', role: 'admin', fullName: 'مدير المنصة (تجريبي)' },
  { n: 3, local: 'platform.support', role: 'support', fullName: 'دعم المنصة (تجريبي)' },
];

// ---- Companies -------------------------------------------------------------------------------

export type DemoPlanSlot = 'small' | 'large' | 'seats';

export interface DemoMember {
  local: string;
  role: TenantRole;
  status: UserStatus;
  /** null = the person never chose a display name. */
  fullName: string | null;
}

export type DemoSubscriptionKind = 'trial' | 'active' | 'overdue' | 'canceled';

export interface DemoSubscription {
  kind: DemoSubscriptionKind;
  plan: DemoPlanSlot;
  /** Calendar days from today to the end date, in the platform time zone. Negative = it passed. */
  endInDays: number;
  /** Calendar days ago the subscription began (its trial). */
  startedDaysAgo: number;
}

export interface DemoCompany {
  n: number;
  key: string;
  name: string;
  status: TenantStatus;
  createdDaysAgo: number;
  /** false = every optional field stays NULL. */
  filled: boolean;
  city?: string;
  staffNote?: string;
  subscription: DemoSubscription | null;
  members: readonly DemoMember[];
  /** Days ago of the newest sign-in on record; null = nobody signed in recently. */
  lastSignInDaysAgo: number | null;
  /** When set, the members list is filled with this many extra active members (decided by the plan's seat limit). */
  fillSeats?: true;
}

const owner = (local: string, fullName: string | null): DemoMember => ({ local, role: 'owner', status: 'active', fullName });

/**
 * Nine companies, one per state the dashboards distinguish. Names say what they are: nobody can
 * mistake them for customers. The second one carries all four company roles.
 */
export const DEMO_COMPANIES: readonly DemoCompany[] = [
  {
    n: 1,
    key: 'trial',
    name: 'شركة تجريبية 1 — فترة تجربة',
    status: 'active',
    createdDaysAgo: 4,
    filled: true,
    city: 'القاهرة',
    subscription: { kind: 'trial', plan: 'small', endInDays: 10, startedDaysAgo: 4 },
    members: [owner('trial.owner', 'مالك شركة التجربة')],
    lastSignInDaysAgo: 0,
  },
  {
    n: 2,
    key: 'active',
    name: 'شركة تجريبية 2 — اشتراك نشط',
    status: 'active',
    createdDaysAgo: 200,
    filled: true,
    city: 'الجيزة',
    staffNote: 'ملاحظة تجريبية: الشركة دي فيها كل أدوار الشركة الأربعة.',
    subscription: { kind: 'active', plan: 'large', endInDays: 45, startedDaysAgo: 200 },
    members: [
      owner('active.owner', 'مالك الشركة النشطة'),
      { local: 'active.admin', role: 'admin', status: 'active', fullName: 'مدير الشركة النشطة' },
      { local: 'active.member', role: 'member', status: 'active', fullName: 'عضو الشركة النشطة' },
      { local: 'active.viewer', role: 'read_only', status: 'active', fullName: 'مشاهد الشركة النشطة' },
      { local: 'active.invited', role: 'member', status: 'invited', fullName: null },
      { local: 'active.disabled', role: 'member', status: 'disabled', fullName: 'عضو معطّل (تجريبي)' },
    ],
    lastSignInDaysAgo: 0,
  },
  {
    n: 3,
    key: 'renewal',
    name: 'شركة تجريبية 3 — تجديد خلال أسبوع',
    status: 'active',
    createdDaysAgo: 150,
    filled: true,
    city: 'الإسكندرية',
    subscription: { kind: 'active', plan: 'small', endInDays: 4, startedDaysAgo: 150 },
    members: [owner('renewal.owner', 'مالك شركة التجديد'), { local: 'renewal.admin', role: 'admin', status: 'active', fullName: 'مدير شركة التجديد' }],
    lastSignInDaysAgo: 1,
  },
  {
    n: 4,
    key: 'overdue',
    name: 'شركة تجريبية 4 — اشتراك متأخر',
    status: 'active',
    createdDaysAgo: 80,
    filled: true,
    city: 'المنصورة',
    subscription: { kind: 'overdue', plan: 'small', endInDays: -5, startedDaysAgo: 80 },
    members: [owner('overdue.owner', 'مالك الشركة المتأخرة')],
    lastSignInDaysAgo: 6,
  },
  {
    n: 5,
    key: 'canceled',
    name: 'شركة تجريبية 5 — اشتراك ملغي',
    status: 'active',
    createdDaysAgo: 70,
    filled: true,
    city: 'طنطا',
    subscription: { kind: 'canceled', plan: 'small', endInDays: 18, startedDaysAgo: 70 },
    members: [owner('canceled.owner', 'مالك الشركة الملغية')],
    lastSignInDaysAgo: 12,
  },
  {
    n: 6,
    key: 'suspended',
    name: 'شركة تجريبية 6 — شركة معلّقة',
    status: 'suspended',
    createdDaysAgo: 120,
    filled: true,
    city: 'أسيوط',
    staffNote: 'ملاحظة تجريبية: الشركة معلّقة عشان تشوف شكل التعليق. حساباتها ما بتدخلش لحد ما تتفعّل تاني.',
    subscription: { kind: 'active', plan: 'small', endInDays: 60, startedDaysAgo: 120 },
    members: [owner('suspended.owner', 'مالك الشركة المعلّقة'), { local: 'suspended.member', role: 'member', status: 'active', fullName: 'عضو الشركة المعلّقة' }],
    lastSignInDaysAgo: 3,
  },
  {
    n: 7,
    key: 'nosub',
    name: 'شركة تجريبية 7 — من غير اشتراك',
    status: 'active',
    createdDaysAgo: 2,
    filled: true,
    city: 'بورسعيد',
    subscription: null,
    members: [owner('nosub.owner', 'مالك شركة من غير اشتراك'), { local: 'nosub.member', role: 'member', status: 'active', fullName: 'عضو شركة من غير اشتراك' }],
    lastSignInDaysAgo: 0,
  },
  {
    n: 8,
    key: 'seats',
    name: 'شركة تجريبية 8 — المقاعد قربت تخلص',
    status: 'active',
    createdDaysAgo: 95,
    filled: true,
    city: 'القاهرة',
    subscription: { kind: 'active', plan: 'seats', endInDays: 27, startedDaysAgo: 95 },
    members: [owner('seats.owner', 'مالك شركة المقاعد'), { local: 'seats.admin', role: 'admin', status: 'active', fullName: 'مدير شركة المقاعد' }],
    lastSignInDaysAgo: 2,
    fillSeats: true,
  },
  {
    n: 9,
    key: 'bare',
    name: 'شركة تجريبية 9 — بيانات ناقصة',
    status: 'active',
    createdDaysAgo: 25,
    filled: false,
    subscription: { kind: 'active', plan: 'large', endInDays: 20, startedDaysAgo: 25 },
    members: [owner('bare.owner', null), { local: 'bare.viewer', role: 'read_only', status: 'active', fullName: null }],
    lastSignInDaysAgo: null,
  },
];

/** Stable user number inside the demo range: company number * 100 + position. Staff use 1..99. */
export const memberNumber = (company: DemoCompany, index: number): number => company.n * 100 + index + 1;

// ---- Plans -----------------------------------------------------------------------------------

export interface CatalogPlan {
  id: string;
  code: string;
  /** The `users` limit of the plan's current version: a number, null (unlimited) or undefined (not stated). */
  seats: number | null | undefined;
  trialDays: number;
}

export interface PlanChoice {
  small: CatalogPlan;
  large: CatalogPlan;
  seats: CatalogPlan;
  /** How many seat-holding people the "seats" company gets; null when no plan has a usable limit. */
  seatsUsed: number | null;
  seatsState: 'nearly_full' | 'full' | 'no_limit';
}

/** The largest finite seat limit the demo will fill with generated members. */
export const MAX_FILLED_SEATS = 50;

/**
 * Which of the product's plans the demo companies sit on. Works with the catalog the seed creates
 * and with one that staff already built by hand: the smallest and the largest plan by seat limit,
 * and for the "seats nearly full" company the smallest plan with at least 10 seats (9 of 10 is
 * the first size where "nearly full" is not simply "full").
 */
export function choosePlans(plans: readonly CatalogPlan[]): PlanChoice {
  if (plans.length === 0) throw new Error('the product has no active plan');
  const size = (plan: CatalogPlan): number => (typeof plan.seats === 'number' ? plan.seats : Number.POSITIVE_INFINITY);
  const sorted = [...plans].sort((a, b) => size(a) - size(b) || a.code.localeCompare(b.code));
  const small = sorted[0] as CatalogPlan;
  const large = sorted[sorted.length - 1] as CatalogPlan;
  const finite = sorted.filter((plan) => typeof plan.seats === 'number' && plan.seats >= 2 && plan.seats <= MAX_FILLED_SEATS);
  const roomy = finite.find((plan) => (plan.seats as number) >= 10);
  if (roomy !== undefined) {
    const limit = roomy.seats as number;
    // The smallest head count that is "nearly full" (>= 90%) without being full.
    return { small, large, seats: roomy, seatsUsed: Math.min(limit - 1, Math.ceil(limit * 0.9)), seatsState: 'nearly_full' };
  }
  const tight = finite[finite.length - 1];
  if (tight !== undefined) return { small, large, seats: tight, seatsUsed: tight.seats as number, seatsState: 'full' };
  return { small, large, seats: large, seatsUsed: null, seatsState: 'no_limit' };
}

/** The catalog the seed creates when the database has no `stark` product: the same two plans the project's browser journeys use. */
export const DEMO_CATALOG = {
  stark: { code: 'stark', name: 'STARK', status: 'available' as const },
  caprina: { code: 'caprina', name: 'CAPRINA', status: 'coming_soon' as const },
  activity: { code: 'courier', name: 'شركات الشحن' },
  plans: [
    { code: 'basic', priceMinor: 49_900, users: 3 },
    { code: 'pro', priceMinor: 99_900, users: 10 },
  ],
  currency: 'EGP',
  trialDays: 14,
} as const;

// ---- Dates -----------------------------------------------------------------------------------

export interface DemoClock {
  now: Date;
  /** Local noon of the calendar day `offset` days from today, in the platform time zone. */
  day(offset: number, hour?: number): Date;
}

/**
 * Every demo date is "N calendar days from today in the platform time zone", so the countdowns
 * read the same whatever the hour the seed runs at.
 */
export function demoClock(now: Date, timeZone: string): DemoClock {
  const today = dayNumberOf(now, timeZone);
  return {
    now,
    day(offset, hour = 12) {
      return new Date(startOfDay(today + offset, timeZone).getTime() + hour * 3_600_000);
    },
  };
}

export interface DemoSubscriptionDates {
  status: SubscriptionStatus;
  createdAt: Date;
  trialEndsAt: Date;
  currentPeriodEnd: Date;
  canceledAt: Date | null;
}

export interface DemoHistoryStep {
  type: string;
  from: SubscriptionStatus | null;
  to: SubscriptionStatus;
  at: Date;
  /** Who did it: the company owner, platform staff, or nobody (the expiry job). */
  actor: 'owner' | 'staff' | 'system';
  extra?: Record<string, unknown>;
}

/** The stored dates and the history that leads to them, the way the product itself would have written them. */
export function subscriptionTimeline(
  subscription: DemoSubscription,
  trialDays: number,
  clock: DemoClock,
): { dates: DemoSubscriptionDates; history: DemoHistoryStep[] } {
  const createdAt = clock.day(-subscription.startedDaysAgo, 10);
  const end = clock.day(subscription.endInDays);
  const started: DemoHistoryStep = { type: 'subscription.trial_started', from: null, to: 'trialing', at: createdAt, actor: 'owner', extra: { trialDays } };
  if (subscription.kind === 'trial') {
    return { dates: { status: 'trialing', createdAt, trialEndsAt: end, currentPeriodEnd: end, canceledAt: null }, history: [started] };
  }
  const trialEndsAt = new Date(createdAt.getTime() + trialDays * 86_400_000);
  // Activated two days before the trial would have ended (or at once for a plan without a trial).
  const activatedDaysAgo = Math.max(subscription.startedDaysAgo - Math.max(trialDays - 2, 0), 1);
  const history: DemoHistoryStep[] = [started];
  // A chain that adds up: each renewal happens three days before the period it extends runs out,
  // and the last one leads exactly to the stored end date.
  const lastPeriodDays = subscription.endInDays <= 27 ? 30 : subscription.endInDays <= 57 ? 60 : 90;
  const renewalOffsets: number[] = [];
  for (let offset = subscription.endInDays - lastPeriodDays - 3; offset > -activatedDaysAgo + 1; offset -= 30) {
    renewalOffsets.unshift(offset);
  }
  const count = renewalOffsets.length;
  /** Period end (as a day offset) in force after `done` renewals. */
  const periodEndAfter = (done: number): number =>
    done >= count ? subscription.endInDays : subscription.endInDays - lastPeriodDays - 30 * (count - 1 - done);
  history.push({
    type: 'subscription.activated',
    from: 'trialing',
    to: 'active',
    at: clock.day(-activatedDaysAgo, 11),
    actor: 'staff',
    extra: { periodEnd: clock.day(periodEndAfter(0)).toISOString() },
  });
  renewalOffsets.forEach((offset, index) => {
    history.push({
      type: 'subscription.renewed',
      from: 'active',
      to: 'active',
      at: clock.day(offset, 11),
      actor: 'staff',
      extra: {
        mode: 'days',
        days: index === count - 1 ? lastPeriodDays : 30,
        previousPeriodEnd: clock.day(periodEndAfter(index)).toISOString(),
        periodEnd: clock.day(periodEndAfter(index + 1)).toISOString(),
      },
    });
  });
  if (subscription.kind === 'overdue') {
    // What the expiry job writes when the end date passes: the stored status is `expired`, and the
    // dashboards count it as overdue for 90 days.
    history.push({ type: 'subscription.expired', from: 'active', to: 'expired', at: new Date(end.getTime() + 60_000), actor: 'system' });
    return { dates: { status: 'expired', createdAt, trialEndsAt, currentPeriodEnd: end, canceledAt: null }, history };
  }
  if (subscription.kind === 'canceled') {
    const canceledAt = clock.day(-12, 15);
    history.push({ type: 'subscription.canceled', from: 'active', to: 'canceled', at: canceledAt, actor: 'owner' });
    return { dates: { status: 'canceled', createdAt, trialEndsAt, currentPeriodEnd: end, canceledAt }, history };
  }
  return { dates: { status: 'active', createdAt, trialEndsAt, currentPeriodEnd: end, canceledAt: null }, history };
}

/** The members of a company, with the generated ones of the "seats" company added. */
export function membersOf(company: DemoCompany, seatsUsed: number | null): DemoMember[] {
  const members = [...company.members];
  if (company.fillSeats !== true || seatsUsed === null) return members;
  for (let index = 1; members.filter((member) => member.status !== 'disabled').length < seatsUsed; index += 1) {
    members.push({ local: `${company.key}.member${index}`, role: 'member', status: 'active', fullName: `عضو تجريبي ${index}` });
  }
  return members;
}

/** Whether the account can sign in at all: an active person with a password, in a company that is not suspended. */
export function canSignIn(company: DemoCompany | null, status: UserStatus): boolean {
  return status === 'active' && (company === null || company.status === 'active');
}
