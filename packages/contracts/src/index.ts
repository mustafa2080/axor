// Wire shapes of the AXOR API (ADR-0045). Types only. Dates are ISO strings: this is what the
// browser receives after JSON, not what a repository returns.

export type TenantStatus = 'active' | 'suspended' | 'closed';
export type TenantRole = 'owner' | 'admin' | 'member' | 'read_only';
export type MemberStatus = 'active' | 'invited' | 'disabled';
export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'canceled' | 'expired';
export type BillingPeriod = 'monthly' | 'yearly';

/** A limit of `null` means "no limit". */
export type PlanLimits = Record<string, number | null>;
export type PlanFeatures = Record<string, boolean>;

/** GET /admin/tenants, POST /admin/tenants/:id/suspend|reactivate */
export interface AdminTenant {
  id: string;
  name: string;
  status: TenantStatus;
  closedAt: string | null;
  createdAt: string;
  userCount: number;
}

/** One subscription of a company in the staff companies list. */
export interface AdminTenantPlan {
  productCode: string;
  productName: string;
  planCode: string;
  status: SubscriptionStatus;
  /** Whether it gives access right now (status AND end date). Computed by the server. */
  entitled: boolean;
}

/**
 * The company's subscription that comes first in the renewals list (`within=all` with overdue):
 * the same `Renewal` fields as everywhere else, plus which subscription it is.
 */
export interface AdminTenantRenewal extends Renewal {
  subscriptionId: string;
  productCode: string;
  productName: string;
  planCode: string;
}

/** One row of GET /admin/tenants (ADR-0054): `AdminTenant` plus plans and the nearest renewal. */
export interface AdminTenantListItem extends AdminTenant {
  subscriptionCount: number;
  /** One entry per subscription, ordered by system name; empty when the company has none. */
  plans: AdminTenantPlan[];
  /** null when nothing is waiting for a renewal (no subscription, all canceled, or ended long ago). */
  nearestRenewal: AdminTenantRenewal | null;
}

export type AdminTenantsSort = 'created' | 'renewal';

/** `meta` of GET /admin/tenants. Pass `nextCursor` back as `cursor`; null on the last page. */
export interface AdminTenantsMeta {
  limit: number;
  /** Rows skipped by the older number paging; 0 when paging by cursor. */
  offset: number;
  sort: AdminTenantsSort;
  /** Companies matching the filters, the same on every page. */
  total: number;
  nextCursor: string | null;
}

/** GET /members, PATCH /members/:id/role, POST /members/:id/disable|enable */
export interface Member {
  id: string;
  email: string;
  /** The name the member chose; null when none. */
  fullName: string | null;
  status: MemberStatus;
  tenantRole: TenantRole;
  emailVerifiedAt: string | null;
  createdAt: string;
}

/** GET /members/usage. `limit: null` means no limit. */
export interface MembersUsage {
  seats: { used: number; limit: number | null };
}

/** GET /admin/subscriptions and the staff actions on one subscription. */
export interface AdminSubscription {
  id: string;
  tenantId: string;
  tenantName: string;
  productCode: string;
  planCode: string;
  status: SubscriptionStatus;
  /** Whether the company may use the system right now (status AND end date). Computed by the server. */
  entitled: boolean;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  canceledAt: string | null;
  createdAt: string;
  /** The same countdown object as `CompanySubscription.renewal`; never compute days in the client. */
  renewal: Renewal;
}

export interface CompanyPlanTerms {
  priceMinor: number;
  currency: string;
  billingPeriod: BillingPeriod;
  trialDays: number;
  limits: PlanLimits;
  features: PlanFeatures;
}

/** GET /subscriptions, POST /subscriptions/trial, POST /subscriptions/:productCode/cancel. No internal ids. */
export interface CompanySubscription {
  productCode: string;
  productName: string;
  planCode: string;
  status: SubscriptionStatus;
  entitled: boolean;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  canceledAt: string | null;
  version: (CompanyPlanTerms & { version: number; pinned: boolean }) | null;
  /** The renewal countdown, computed by the server at the time of the request. */
  renewal: Renewal;
}

/** One row of GET /admin/audit-logs. */
export interface AuditEntry {
  id: string;
  createdAt: string;
  action: string;
  actorUserId: string | null;
  actorEmail: string | null;
  tenantId: string | null;
  tenantName: string | null;
  targetType: string | null;
  targetId: string | null;
  /**
   * The target's name for people: company name, user email, system name (for a system or a
   * subscription to it) or plan code. null when there is nothing to show; fall back to the type.
   */
  targetLabel: string | null;
  metadata: Record<string, unknown> | null;
  requestId: string | null;
}

/**
 * One row of GET /company/audit-logs: a company's own trail. Narrower than AuditEntry on purpose:
 * no metadata or request id, and AXOR staff show only as `actorKind: 'platform'` (no email).
 */
export interface CompanyAuditEntry {
  id: string;
  createdAt: string;
  action: string;
  actorKind: 'member' | 'platform' | 'system' | 'unknown';
  /** The member's email; null unless `actorKind` is `member`. */
  actorEmail: string | null;
  targetType: string | null;
  /** A member's email or a subscribed system's name; null otherwise. */
  targetLabel: string | null;
}

export type StatusCounts<S extends string> = Record<S, number> & { total: number };

/** GET /admin/overview. Numbers only: no company name or email. */
export interface PlatformOverview {
  tenants: StatusCounts<TenantStatus>;
  subscriptions: StatusCounts<SubscriptionStatus>;
  trialsEndingSoon: number;
  trialsEndingSoonDays: number;
}

// ---------------------------------------------------------------------------------------------
// Round 5: renewal countdown, company profile, platform control dashboard (docs/api/dashboard.md)
// ---------------------------------------------------------------------------------------------

export type PlatformRole = 'owner' | 'admin' | 'support';

/**
 * Where a subscription stands (ADR-0047).
 *  - `trial` / `active`: running, with an end date in the future.
 *  - `no_end_date`: running, but no end date is recorded.
 *  - `expired`: ended (also a running status whose end date has passed).
 *  - `past_due`, `canceled`: the stored status.
 */
export type RenewalState = 'trial' | 'active' | 'past_due' | 'canceled' | 'expired' | 'no_end_date';
/** How urgent the renewal is. `none`: nothing to wait for (canceled, or no end date). */
export type RenewalBand = 'overdue' | 'within_7' | 'within_14' | 'within_30' | 'later' | 'none';

export interface Renewal {
  /** Trial end for a trial, period end otherwise; null when no date is recorded. */
  endsAt: string | null;
  /**
   * Whole calendar days until `endsAt` in the platform time zone: 0 = ends today, negative = that
   * many days ago, null when there is no date. Always an integer.
   */
  daysRemaining: number | null;
  state: RenewalState;
  band: RenewalBand;
}

/** A company's contact details. Every field is optional; null means "not given". */
export interface CompanyContact {
  email: string | null;
  phone: string | null;
  city: string | null;
  address: string | null;
  commercialRegistrationNo: string | null;
}

/**
 * Body of PATCH /company/profile and (with `staffNote`) PATCH /admin/tenants/:id. Send only the
 * fields to change; null or blank text clears a field.
 */
export type CompanyContactPatch = Partial<CompanyContact>;
export type AdminCompanyPatch = CompanyContactPatch & { staffNote?: string | null };

/** `limit: null` means no limit. */
export interface SeatUsage {
  used: number;
  limit: number | null;
}

/** GET /company/profile, PATCH /company/profile. Never contains the staff note. */
export interface CompanyProfile {
  name: string;
  status: TenantStatus;
  createdAt: string;
  contact: CompanyContact;
  seats: SeatUsage;
  subscriptions: CompanySubscription[];
}

/** GET /admin/dashboard. Numbers only. */
export interface PlatformDashboard {
  generatedAt: string;
  timeZone: string;
  /** Today in the platform time zone, YYYY-MM-DD. */
  today: string;
  companies: StatusCounts<TenantStatus> & { newLast30Days: number };
  subscriptions: StatusCounts<SubscriptionStatus>;
  renewals: {
    overdue: number;
    /** Cumulative: within14 includes within7, within30 includes both. */
    within7: number;
    within14: number;
    within30: number;
    overdueLookbackDays: number;
  };
  trialsEnding: { within7: number; within14: number; within30: number };
  seatsInUse: number;
}

export interface RenewalPrice {
  priceMinor: number;
  currency: string;
  billingPeriod: BillingPeriod;
}

/** One row of GET /admin/renewals and one item of a calendar day. */
export interface RenewalItem {
  subscriptionId: string;
  tenantId: string;
  tenantName: string;
  tenantStatus: TenantStatus;
  productCode: string;
  productName: string;
  planCode: string;
  status: SubscriptionStatus;
  entitled: boolean;
  renewal: Renewal;
  /** null when the plan has no valid version, so no price is known. */
  price: RenewalPrice | null;
}

/** `meta` of the keyset-paged lists: pass `nextCursor` back as `cursor`; null on the last page. */
export interface CursorMeta {
  limit: number;
  nextCursor: string | null;
}

export interface RenewalCalendarDay {
  /** YYYY-MM-DD in the platform time zone. */
  date: string;
  count: number;
  trials: number;
  /** At most `itemsPerDay` items, earliest first; `count` is always exact. */
  items: RenewalItem[];
}

/** GET /admin/renewals/calendar/day?date=YYYY-MM-DD: every subscription ending that day, up to `limit`. */
export interface RenewalCalendarDayItems {
  date: string;
  timeZone: string;
  limit: number;
  items: RenewalItem[];
}

/** GET /admin/renewals/calendar */
export interface RenewalCalendar {
  month: string;
  timeZone: string;
  itemsPerDay: number;
  total: number;
  days: RenewalCalendarDay[];
}

export interface ForecastAmount {
  currency: string;
  count: number;
  /** Sum of plan prices in the smallest unit of `currency`. Never converted. */
  amountMinor: number;
}

export interface ForecastGroup {
  count: number;
  /** Counted in `count` but in no amount: the plan has no valid price. */
  unpriced: number;
  amounts: ForecastAmount[];
}

export interface ForecastWeek {
  index: number;
  from: string;
  to: string;
  trial: ForecastGroup;
  paid: ForecastGroup;
}

/** GET /admin/renewals/forecast */
export interface RenewalForecast {
  timeZone: string;
  days: number;
  from: string;
  to: string;
  weeks: ForecastWeek[];
  totals: { trial: ForecastGroup; paid: ForecastGroup };
}

export type HealthLevel = 'good' | 'attention' | 'at_risk' | 'critical';
export type HealthReasonCode =
  | 'company_suspended'
  | 'company_closed'
  | 'no_subscription'
  | 'no_entitled_subscription'
  | 'renewal_overdue'
  | 'renewal_within_7'
  | 'renewal_within_14'
  | 'no_recent_sign_in'
  | 'seats_full'
  | 'seats_nearly_full';

export interface CompanyHealth {
  level: HealthLevel;
  /** Most severe first; empty when the level is `good`. */
  reasons: Array<{ code: HealthReasonCode; severity: Exclude<HealthLevel, 'good'> }>;
}

/** A company's subscription as staff see it: the company view plus the id staff act on. */
export interface AdminCompanySubscription extends CompanySubscription {
  id: string;
  createdAt: string;
}

/** GET /admin/tenants/:id, PATCH /admin/tenants/:id */
export interface AdminCompanyProfile {
  id: string;
  name: string;
  status: TenantStatus;
  closedAt: string | null;
  createdAt: string;
  contact: CompanyContact;
  /** Internal staff note; never sent to the company. */
  staffNote: string | null;
  members: { active: number; invited: number; disabled: number; total: number };
  seats: SeatUsage;
  subscriptions: AdminCompanySubscription[];
  /** Newest sign-in or session refresh of any member on record; null when none. */
  lastMemberActivityAt: string | null;
  health: CompanyHealth;
}

/** One row of GET /admin/tenants/:id/members */
export interface AdminCompanyMember {
  id: string;
  email: string;
  fullName: string | null;
  role: TenantRole;
  status: MemberStatus;
  createdAt: string;
  /** Newest sign-in or session refresh on record; null when none. */
  lastSeenAt: string | null;
}

/** One row of GET /admin/tenants/:id/events */
export interface AdminCompanyEvent {
  id: string;
  subscriptionId: string;
  productCode: string;
  type: string;
  fromStatus: SubscriptionStatus | null;
  toStatus: SubscriptionStatus;
  actorUserId: string | null;
  actorEmail: string | null;
  createdAt: string;
}

/** GET /admin/search */
export interface AdminSearchResult {
  companies: Array<{ id: string; name: string; status: TenantStatus }>;
  users: Array<{
    id: string;
    email: string;
    fullName: string | null;
    status: MemberStatus;
    role: TenantRole;
    tenantId: string;
    tenantName: string;
  }>;
}

/** GET /admin/platform-users and the staff management actions. */
export interface PlatformUser {
  id: string;
  email: string;
  fullName: string | null;
  role: PlatformRole;
  status: MemberStatus;
  createdAt: string;
  lastSeenAt: string | null;
  /** Still on the initial password the owner chose (ADR-0048). */
  mustChangePassword: boolean;
  /** A confirmed authenticator app (ADR-0064). */
  mfaEnabled: boolean;
}

/**
 * The `user` of POST /auth/login, /auth/register, /auth/refresh, /auth/change-password and the
 * whole answer of GET and PATCH /auth/me.
 */
export interface SessionUser {
  id: string;
  email: string;
  fullName: string | null;
  emailVerified: boolean;
  /**
   * True while the password was chosen by somebody else (ADR-0048). Every endpoint except
   * GET /auth/me and POST /auth/change-password answers 403 `PASSWORD_CHANGE_REQUIRED` until the
   * person changes it; the web app should route to the change-password screen.
   */
  mustChangePassword: boolean;
  /**
   * Present only while the second sign-in factor is switched on (ADR-0064). True = a staff account
   * with no confirmed authenticator app: every endpoint except GET /auth/me and the set-up answers
   * 403 `MFA_SETUP_REQUIRED`; the web app should route to the set-up screen.
   */
  mfaSetupRequired?: boolean;
  kind: 'platform' | 'tenant';
  role: PlatformRole | TenantRole;
  tenantId: string | null;
}

/**
 * The other answer of POST /auth/login (ADR-0064): the password was right and a code is still
 * needed. No session is open; exchange the ticket at POST /auth/mfa/verify before it expires.
 */
export interface MfaChallenge {
  mfaRequired: true;
  mfaToken: string;
  mfaTokenExpiresAt: string;
}

/** GET /auth/mfa */
export interface MfaStatus {
  enabled: boolean;
  /** A set-up was started and not confirmed with a first code. */
  pending: boolean;
  recoveryCodesLeft: number;
}

/** POST /auth/mfa/setup: shown once. */
export interface MfaSetup {
  /** Base32, for typing into an authenticator app. */
  secret: string;
  otpauthUri: string;
}

/** GET /admin/permissions: role -> permission names, from the server's real table. */
export interface PermissionMatrix {
  tenant: Record<TenantRole, readonly string[]>;
  platform: Record<PlatformRole, readonly string[]>;
}

/** GET /admin/settings: effective, non-secret configuration. */
export interface PlatformSettings {
  environment: string;
  timeZone: string;
  instances: number;
  sharedState: 'memory' | 'database';
  accountEmail: { enabled: boolean; transport: string };
  renewalReminders: { enabled: boolean; leadDays: number[] };
  sessions: { accessTokenTtlSeconds: number; refreshTokenTtlDays: number };
  trials: { source: 'plan_version' };
}

/** Body of POST /admin/subscriptions/:id/renew: exactly one of `days` or `until`. */
export interface RenewSubscriptionRequest {
  days?: number;
  until?: string;
  /** The end date the screen was showing; a mismatch answers 409 and changes nothing. */
  expectedPeriodEnd?: string | null;
}

/** Body of POST /admin/subscriptions/:id/change-plan */
export interface ChangePlanRequest {
  planCode: string;
}

/** Body of POST /admin/platform-users */
export interface CreatePlatformUserRequest {
  email: string;
  fullName?: string | null;
  role: PlatformRole;
  /** The initial password; must satisfy the password policy. Never returned. */
  password: string;
  /** The acting owner's own password (step-up). */
  currentPassword: string;
}

// ---------------------------------------------------------------------------------------------
// Catalog: the public offer (/catalog) and the staff management screens (/admin/catalog)
// ---------------------------------------------------------------------------------------------

export type ProductStatus = 'available' | 'coming_soon' | 'disabled';
export type ActivityStatus = 'active' | 'disabled';
export type PlanStatus = 'active' | 'archived';

export interface PublicActivity {
  code: string;
  name: string;
}

/** One row of GET /catalog/products */
export interface PublicProduct {
  code: string;
  name: string;
  status: ProductStatus;
  activities: PublicActivity[];
}

/** One row of GET /catalog/products/:productCode/plans */
export interface PublicPlan {
  code: string;
  /** null = the plan applies to every activity of the product. */
  activity: string | null;
  version: number;
  price: { amountMinor: number; currency: string; billingPeriod: BillingPeriod };
  trialDays: number;
  limits: PlanLimits;
  features: PlanFeatures;
}

/** The terms of a new plan version: the body of POST /admin/catalog/plans/:id/versions. */
export type VersionSpec = CompanyPlanTerms;

export interface AdminActivity {
  id: string;
  code: string;
  name: string;
  status: ActivityStatus;
}

export interface AdminPlanVersion extends VersionSpec {
  id: string;
  version: number;
  createdAt: string;
}

export interface AdminPlan {
  id: string;
  code: string;
  /** null = the plan applies to every activity of the product. */
  activityId: string | null;
  status: PlanStatus;
  currentVersionId: string | null;
  versions: AdminPlanVersion[];
}

/** One row of GET /admin/catalog and the answer of the product changes. */
export interface AdminProduct {
  id: string;
  code: string;
  name: string;
  status: ProductStatus;
  activities: AdminActivity[];
  plans: AdminPlan[];
}

// ---------------------------------------------------------------------------------------------
// Invitations, requests, notices and notifications (ADR-0066)
// ---------------------------------------------------------------------------------------------

/** The link is in this answer only: the server keeps its digest. */
export interface InvitationLink {
  link: string;
  expiresAt: string;
}
/** POST /members/invitations, POST /members/:id/invitation */
export interface MemberInvitation extends InvitationLink {
  member: Member;
}
/** POST /admin/tenants */
export interface CreatedCompany extends InvitationLink {
  tenant: AdminTenant;
}
/** POST /auth/invitation/preview */
export interface InvitationPreview {
  companyName: string;
  email: string;
  role: TenantRole;
}

export type TicketKind = 'question' | 'technical' | 'renewal' | 'upgrade';
/** open = waiting for the platform, answered = waiting for the company. */
export type TicketStatus = 'open' | 'answered' | 'closed';
export type TicketSide = 'company' | 'platform';
export type AnnouncementLevel = 'info' | 'important';

/** One row of GET /company/tickets */
export interface Ticket {
  id: string;
  kind: TicketKind;
  subject: string;
  status: TicketStatus;
  lastMessageAt: string;
  lastMessageSide: TicketSide;
  messageCount: number;
  createdAt: string;
}
export interface TicketMessage {
  id: string;
  side: TicketSide;
  /** null for the platform side: staff are not named to companies. */
  authorName: string | null;
  body: string;
  createdAt: string;
}
/** GET /company/tickets/:id, and the answer of every change to it */
export interface TicketDetail extends Ticket {
  messages: TicketMessage[];
}

/** One row of GET /admin/tickets */
export interface AdminTicket extends Ticket {
  tenantId: string;
  tenantName: string;
}
export interface AdminTicketMessage {
  id: string;
  side: TicketSide;
  authorEmail: string;
  authorName: string | null;
  body: string;
  createdAt: string;
}
export interface AdminTicketDetail extends AdminTicket {
  messages: AdminTicketMessage[];
}

/** One row of GET /admin/announcements */
export interface Announcement {
  id: string;
  /** null = every company. */
  tenantId: string | null;
  tenantName: string | null;
  level: AnnouncementLevel;
  title: string;
  body: string;
  createdAt: string;
  /** null = until staff end it. */
  endsAt: string | null;
}

/** One row of GET /company/notifications; `meta.unread` counts the unread ones. */
export interface CompanyNotification {
  kind: 'announcement' | 'ticket_reply' | 'renewal';
  /** The notice, the request that was answered, or the subscription that ends soon. */
  id: string;
  level: AnnouncementLevel;
  /** For a renewal, the name of the system. */
  title: string;
  /** null unless it is a notice. */
  body: string | null;
  /** Days until the subscription ends (0 = today); null unless it is a renewal. */
  daysRemaining: number | null;
  at: string;
  unread: boolean;
}

/** One row of GET /admin/notifications; `meta.unread` counts the unread ones. */
export interface StaffNotification {
  kind: 'ticket' | 'renewal';
  /** The request waiting for an answer, or the subscription that ends within a week. */
  id: string;
  tenantId: string;
  tenantName: string;
  /** The request's subject, or the name of the system. */
  title: string;
  daysRemaining: number | null;
  at: string;
  unread: boolean;
}

/** The error body of every failed request. */
export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}
