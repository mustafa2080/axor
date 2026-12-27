import type {
  AdminCompanyEvent,
  AdminCompanyMember,
  AdminCompanyPatch,
  AdminCompanyProfile,
  AdminSearchResult,
  AdminSubscription,
  AdminTenant,
  AdminTenantListItem as AdminTenantListItemContract,
  AuditEntry,
  CompanyAuditEntry as CompanyAuditEntryContract,
  CompanyContactPatch as CompanyContactPatchContract,
  CompanyProfile,
  HealthLevel as HealthLevelContract,
  HealthReasonCode as HealthReasonCodeContract,
  PermissionMatrix,
  PlatformDashboard,
  PlatformRole as PlatformRoleContract,
  PlatformSettings,
  PlatformUser,
  SessionUser,
  RenewalBand as RenewalBandContract,
  RenewalCalendar as RenewalCalendarContract,
  RenewalCalendarDayItems as RenewalCalendarDayItemsContract,
  RenewalForecast as RenewalForecastContract,
  RenewalItem as RenewalItemContract,
  RenewalState as RenewalStateContract,
  BillingPeriod,
  CompanySubscription,
  Member,
  MemberStatus,
  PlatformOverview as PlatformOverviewContract,
  SubscriptionStatus as SubscriptionStatusContract,
  TenantRole as TenantRoleContract,
  TenantStatus as TenantStatusContract,
  ActivityStatus as ActivityStatusContract,
  AdminActivity as AdminActivityContract,
  AdminPlan as AdminPlanContract,
  AdminProduct as AdminProductContract,
  PlanStatus as PlanStatusContract,
  ProductStatus as ProductStatusContract,
  PublicPlan,
  PublicProduct,
  VersionSpec as VersionSpecContract,
  AdminTicket,
  AdminTicketDetail,
  Announcement,
  AnnouncementLevel as AnnouncementLevelContract,
  CompanyNotification,
  StaffNotification,
  InvitationPreview as InvitationPreviewContract,
  Ticket,
  TicketDetail,
  TicketKind as TicketKindContract,
  TicketSide as TicketSideContract,
  TicketStatus as TicketStatusContract,
} from '@axor/contracts';
import { describe, expect, it } from 'vitest';
import type { AuditAdminEntry } from './database/repositories/audit-admin.repository.js';
import type {
  AdminActivity,
  AdminPlan,
  AdminProduct,
  VersionSpec,
} from './database/repositories/catalog-admin.repository.js';
import type { CatalogPlan, CatalogProduct } from './database/repositories/catalog.repository.js';
import type { MemberView } from './database/repositories/members.repository.js';
import type { PlatformOverview } from './database/repositories/overview-admin.repository.js';
import type {
  AdminSubscriptionView,
  TenantSubscriptionView,
} from './database/repositories/subscriptions.repository.js';
import type {
  AdminTenantListItem,
  AdminTenantView,
} from './database/repositories/tenants-admin.repository.js';
import type {
  CompanyAuditEntry,
  CompanyContactPatch,
  CompanyProfileView,
} from './database/repositories/company-profile.repository.js';
import type {
  CompanyContactAndNotePatch,
  CompanyDetail,
  CompanyEvent,
  CompanyMember,
  DashboardView,
  RenewalCalendar,
  RenewalCalendarDayItems,
  RenewalForecast,
  RenewalItem,
  SearchResult,
} from './database/repositories/dashboard-admin.repository.js';
import type { NotificationView, TicketDetailView, TicketView } from './database/repositories/support.repository.js';
import type {
  AdminTicketDetailView,
  AdminTicketView,
  StaffNotificationView,
  AnnouncementView,
} from './database/repositories/support-admin.repository.js';
import type { InvitationPreview } from './modules/auth/auth.service.js';
import type { PlatformUserView } from './database/repositories/platform-users-admin.repository.js';
import { healthLevels, healthReasonCodes } from './domain/company-health.js';
import type { permissionMatrix } from './domain/permissions.js';
import { renewalBands, renewalStates } from './domain/renewal.js';
import type { PlatformSettingsView } from './modules/admin/dashboard-admin.routes.js';
import type { SessionUserView } from './modules/auth/auth.routes.js';
import {
  billingPeriods,
  subscriptionStatuses,
  tenantRoles,
  tenantStatuses,
  userStatuses,
  platformRoles,
  activityStatuses,
  planStatuses,
  productStatuses,
  announcementLevels,
  ticketKinds,
  ticketSides,
  ticketStatuses,
  type ActivityStatus,
  type PlanStatus,
  type ProductStatus,
  type SubscriptionStatus,
  type TenantRole,
  type TenantStatus,
  type UserStatus,
} from './database/schema/index.js';

// The API contract (packages/contracts, ADR-0045) against what the repositories really return.
// The checks are TYPES: `pnpm typecheck` fails when a field is added, removed, renamed or changes
// nullability on one side only. The handlers return the repository views as they are, and JSON
// turns every Date into a string, which is what `Wire` does here.

/** What JSON.stringify makes of a value: Date -> string, the rest unchanged. */
type Wire<T> = T extends Date
  ? string
  : T extends readonly (infer Item)[]
    ? Wire<Item>[]
    : T extends object
      ? { [Key in keyof T]: Wire<T[Key]> }
      : T;

/** True only when A and B are the same type (not merely assignable one way). */
type Same<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? (<T>() => T extends B ? 1 : 2) extends <T>() => T extends A ? 1 : 2
      ? true
      : false
    : false;
/** Mutually assignable: tolerant of intersection vs flattened object, strict on fields. */
type Matches<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

function proven<_Proof extends true>(): true {
  return true;
}

describe('API contract matches the repository views (ADR-0045)', () => {
  it('status and role unions are the same on both sides', () => {
    expect(proven<Same<TenantStatusContract, TenantStatus>>()).toBe(true);
    expect(proven<Same<TenantRoleContract, TenantRole>>()).toBe(true);
    expect(proven<Same<MemberStatus, UserStatus>>()).toBe(true);
    expect(proven<Same<SubscriptionStatusContract, SubscriptionStatus>>()).toBe(true);
    expect(proven<Same<BillingPeriod, (typeof billingPeriods)[number]>>()).toBe(true);
    // And at run time, so a value added to the schema arrays cannot slip past a widened type.
    expect([...tenantStatuses].sort()).toEqual(['active', 'closed', 'suspended']);
    expect([...tenantRoles].sort()).toEqual(['admin', 'member', 'owner', 'read_only']);
    expect([...userStatuses].sort()).toEqual(['active', 'disabled', 'invited']);
    expect([...subscriptionStatuses].sort()).toEqual([
      'active',
      'canceled',
      'expired',
      'past_due',
      'trialing',
    ]);
    expect([...billingPeriods].sort()).toEqual(['monthly', 'yearly']);
  });

  it('every shared response shape is exactly the serialised repository view', () => {
    expect(proven<Matches<Wire<AdminTenantView>, AdminTenant>>()).toBe(true);
    expect(proven<Matches<Wire<AdminTenantListItem>, AdminTenantListItemContract>>()).toBe(true);
    expect(proven<Matches<Wire<MemberView>, Member>>()).toBe(true);
    expect(proven<Matches<Wire<AdminSubscriptionView>, AdminSubscription>>()).toBe(true);
    expect(proven<Matches<Wire<TenantSubscriptionView>, CompanySubscription>>()).toBe(true);
    expect(proven<Matches<Wire<AuditAdminEntry>, AuditEntry>>()).toBe(true);
    expect(proven<Matches<Wire<CompanyAuditEntry>, CompanyAuditEntryContract>>()).toBe(true);
    expect(proven<Matches<Wire<PlatformOverview>, PlatformOverviewContract>>()).toBe(true);
  });

  it('the round-5 unions are the same on both sides', () => {
    expect(proven<Same<RenewalStateContract, (typeof renewalStates)[number]>>()).toBe(true);
    expect(proven<Same<RenewalBandContract, (typeof renewalBands)[number]>>()).toBe(true);
    expect(proven<Same<HealthLevelContract, (typeof healthLevels)[number]>>()).toBe(true);
    expect(proven<Same<HealthReasonCodeContract, (typeof healthReasonCodes)[number]>>()).toBe(true);
    expect(proven<Same<PlatformRoleContract, (typeof platformRoles)[number]>>()).toBe(true);
    expect([...renewalStates].sort()).toEqual(['active', 'canceled', 'expired', 'no_end_date', 'past_due', 'trial']);
    expect([...renewalBands].sort()).toEqual(['later', 'none', 'overdue', 'within_14', 'within_30', 'within_7']);
    expect([...healthLevels].sort()).toEqual(['at_risk', 'attention', 'critical', 'good']);
    expect(healthReasonCodes).toHaveLength(10);
    expect([...platformRoles].sort()).toEqual(['admin', 'owner', 'support']);
  });

  it('every round-5 shape is exactly the serialised repository view', () => {
    expect(proven<Matches<Wire<CompanyProfileView>, CompanyProfile>>()).toBe(true);
    expect(proven<Matches<Wire<DashboardView>, PlatformDashboard>>()).toBe(true);
    expect(proven<Matches<Wire<RenewalItem>, RenewalItemContract>>()).toBe(true);
    expect(proven<Matches<Wire<RenewalCalendar>, RenewalCalendarContract>>()).toBe(true);
    expect(proven<Matches<Wire<RenewalCalendarDayItems>, RenewalCalendarDayItemsContract>>()).toBe(true);
    expect(proven<Matches<Wire<RenewalForecast>, RenewalForecastContract>>()).toBe(true);
    expect(proven<Matches<Wire<CompanyDetail>, AdminCompanyProfile>>()).toBe(true);
    expect(proven<Matches<Wire<CompanyMember>, AdminCompanyMember>>()).toBe(true);
    expect(proven<Matches<Wire<CompanyEvent>, AdminCompanyEvent>>()).toBe(true);
    expect(proven<Matches<Wire<SearchResult>, AdminSearchResult>>()).toBe(true);
    expect(proven<Matches<Wire<PlatformUserView>, PlatformUser>>()).toBe(true);
    expect(proven<Matches<Wire<SessionUserView>, SessionUser>>()).toBe(true);
    expect(proven<Matches<Wire<PlatformSettingsView>, PlatformSettings>>()).toBe(true);
    // Request bodies: what the client may send is what the repository accepts.
    expect(proven<Matches<CompanyContactPatch, CompanyContactPatchContract>>()).toBe(true);
    expect(proven<Matches<CompanyContactAndNotePatch, AdminCompanyPatch>>()).toBe(true);
    // The matrix lists real permission names; the contract only promises strings.
    const matrixFits: ReturnType<typeof permissionMatrix> extends PermissionMatrix ? true : false = true;
    expect(matrixFits).toBe(true);
  });

  it('requests, notices and invitations are the same on both sides (ADR-0066)', () => {
    expect(proven<Same<TicketKindContract, (typeof ticketKinds)[number]>>()).toBe(true);
    expect(proven<Same<TicketStatusContract, (typeof ticketStatuses)[number]>>()).toBe(true);
    expect(proven<Same<TicketSideContract, (typeof ticketSides)[number]>>()).toBe(true);
    expect(proven<Same<AnnouncementLevelContract, (typeof announcementLevels)[number]>>()).toBe(true);
    expect([...ticketKinds].sort()).toEqual(['question', 'renewal', 'technical', 'upgrade']);
    expect([...ticketStatuses].sort()).toEqual(['answered', 'closed', 'open']);
    expect([...ticketSides].sort()).toEqual(['company', 'platform']);
    expect([...announcementLevels].sort()).toEqual(['important', 'info']);
    expect(proven<Matches<Wire<TicketView>, Ticket>>()).toBe(true);
    expect(proven<Matches<Wire<TicketDetailView>, TicketDetail>>()).toBe(true);
    expect(proven<Matches<Wire<AdminTicketView>, AdminTicket>>()).toBe(true);
    expect(proven<Matches<Wire<AdminTicketDetailView>, AdminTicketDetail>>()).toBe(true);
    expect(proven<Matches<Wire<AnnouncementView>, Announcement>>()).toBe(true);
    expect(proven<Matches<Wire<NotificationView>, CompanyNotification>>()).toBe(true);
    expect(proven<Matches<Wire<StaffNotificationView & { unread: boolean }>, StaffNotification>>()).toBe(true);
    expect(proven<Matches<Wire<InvitationPreview>, InvitationPreviewContract>>()).toBe(true);
  });

  it('the catalog shapes are exactly the serialised repository views', () => {
    expect(proven<Same<ProductStatusContract, ProductStatus>>()).toBe(true);
    expect(proven<Same<ActivityStatusContract, ActivityStatus>>()).toBe(true);
    expect(proven<Same<PlanStatusContract, PlanStatus>>()).toBe(true);
    expect([...productStatuses].sort()).toEqual(['available', 'coming_soon', 'disabled']);
    expect([...activityStatuses].sort()).toEqual(['active', 'disabled']);
    expect([...planStatuses].sort()).toEqual(['active', 'archived']);
    // Public catalog.
    expect(proven<Matches<Wire<CatalogProduct>, PublicProduct>>()).toBe(true);
    expect(proven<Matches<Wire<CatalogPlan>, PublicPlan>>()).toBe(true);
    // Staff catalog: the list and product changes answer with a product, the others with one part.
    expect(proven<Matches<Wire<AdminProduct>, AdminProductContract>>()).toBe(true);
    expect(proven<Matches<Wire<AdminActivity>, AdminActivityContract>>()).toBe(true);
    expect(proven<Matches<Wire<AdminPlan>, AdminPlanContract>>()).toBe(true);
    // Request body of a new plan version.
    expect(proven<Matches<VersionSpec, VersionSpecContract>>()).toBe(true);
  });

  it('the company profile type has no staff note, at any depth', () => {
    // @ts-expect-error the staff note is not part of what a company receives
    const leak: keyof CompanyProfile = 'staffNote';
    expect(leak).toBe('staffNote');
  });

  it('the proof helper really rejects a mismatch', () => {
    // @ts-expect-error a missing field is not a match
    proven<Matches<Omit<Wire<AdminTenantView>, 'userCount'>, AdminTenant>>();
    // @ts-expect-error a Date is not a string on the wire
    proven<Matches<AdminTenantView, AdminTenant>>();
    // @ts-expect-error a nullable field is not the same as a required one
    proven<Matches<Wire<MemberView> & { fullName: string }, Member>>();
    expect(true).toBe(true);
  });
});
