import { and, count, eq, inArray } from 'drizzle-orm';
import { forbidden, notFound, unauthorized } from '../../common/errors.js';
import { uuidv7 } from '../../common/id.js';
import { DEFAULT_PLATFORM_TIME_ZONE } from '../../domain/calendar.js';
import { resolveUserSeatLimit } from '../../domain/entitlements.js';
import type { TenantScope } from '../../domain/tenant-scope.js';
import type { Database } from '../client.js';
import { auditLogs, tenants, users, type TenantRole, type TenantStatus } from '../schema/index.js';
import {
  loadTenantSubscriptionViews,
  type TenantSubscriptionView,
} from './subscriptions.repository.js';
import { assertSafeMetadata } from './tenant-audit-logs.repository.js';

/** Contact and identity details of a company. Every field is optional: null means "not given". */
export interface CompanyContact {
  email: string | null;
  phone: string | null;
  city: string | null;
  address: string | null;
  commercialRegistrationNo: string | null;
}

/** A change to the contact details: only the fields that are present change. */
export type CompanyContactPatch = Partial<CompanyContact>;

/** What a company sees of itself. The staff note is deliberately not part of this shape. */
export interface CompanyProfileView {
  name: string;
  status: TenantStatus;
  createdAt: Date;
  contact: CompanyContact;
  /** Seats in use against the plan limit; `limit: null` means no limit (ADR-0012). */
  seats: { used: number; limit: number | null };
  subscriptions: TenantSubscriptionView[];
}

/** The columns a COMPANY may read of its own row. `staff_note` is not here and must never be. */
export const companyContactColumns = {
  email: tenants.contactEmail,
  phone: tenants.contactPhone,
  city: tenants.city,
  address: tenants.address,
  commercialRegistrationNo: tenants.commercialRegistrationNo,
} as const;

const CONTACT_COLUMN_OF = {
  email: 'contactEmail',
  phone: 'contactPhone',
  city: 'city',
  address: 'address',
  commercialRegistrationNo: 'commercialRegistrationNo',
} as const satisfies Record<keyof CompanyContact, keyof typeof tenants.$inferInsert>;

export const CONTACT_FIELDS = Object.keys(CONTACT_COLUMN_OF) as Array<keyof CompanyContact>;

/** The fields of `patch` whose value differs from `current`, and the column values to write. */
export function contactChanges(
  current: CompanyContact,
  patch: CompanyContactPatch,
): { fields: Array<keyof CompanyContact>; set: Partial<typeof tenants.$inferInsert> } {
  const fields: Array<keyof CompanyContact> = [];
  const set: Partial<typeof tenants.$inferInsert> = {};
  for (const field of CONTACT_FIELDS) {
    const next = patch[field];
    if (next === undefined || next === current[field]) continue;
    fields.push(field);
    set[CONTACT_COLUMN_OF[field]] = next;
  }
  return { fields, set };
}

/**
 * A company's own profile (ADR-0049). Every statement carries `scope.tenantId`: there is no way to
 * name another company here, so "another company's profile" does not exist for the caller.
 */
export function createCompanyProfileRepository(
  db: Database['db'],
  options: { now?: () => Date; timeZone?: string } = {},
) {
  const clock = options.now ?? (() => new Date());
  const timeZone = options.timeZone ?? DEFAULT_PLATFORM_TIME_ZONE;

  async function view(exec: Pick<Database['db'], 'select'>, scope: TenantScope): Promise<CompanyProfileView> {
    const [company] = await exec
      .select({
        name: tenants.name,
        status: tenants.status,
        createdAt: tenants.createdAt,
        ...companyContactColumns,
      })
      .from(tenants)
      .where(eq(tenants.id, scope.tenantId))
      .limit(1);
    if (company === undefined) throw notFound();
    const subscriptions = await loadTenantSubscriptionViews(exec, scope.tenantId, clock(), timeZone);
    const [seats] = await exec
      .select({ occupied: count() })
      .from(users)
      .where(and(eq(users.tenantId, scope.tenantId), inArray(users.status, ['active', 'invited'])));
    const limit = resolveUserSeatLimit(
      subscriptions.map((item) => ({ entitled: item.entitled, limits: item.version?.limits ?? null })),
    );
    const { name, status, createdAt, ...contact } = company;
    return {
      name,
      status,
      createdAt,
      contact,
      seats: { used: seats?.occupied ?? 0, limit: limit.kind === 'max' ? limit.max : null },
      subscriptions,
    };
  }

  return {
    /** Three statements, four when a subscription has a plan version, whatever the size of the company. */
    getOwn(scope: TenantScope): Promise<CompanyProfileView> {
      return view(db, scope);
    },

    /**
     * Changes the company's own contact details. The acting user is re-read inside the
     * transaction (same reason as R4-15): someone demoted or disabled a moment ago must not
     * commit one last change. The audit row names the changed fields, never their values: an
     * address or a phone number does not belong in the trail.
     */
    async updateOwnContact(
      scope: TenantScope,
      actorRole: TenantRole,
      patch: CompanyContactPatch,
      requestId?: string,
    ): Promise<CompanyProfileView> {
      return db.transaction(async (tx) => {
        // The company row first, exclusively: it is the row this transaction updates. (A shared
        // lock as in assertTenantActive would deadlock two simultaneous edits, each waiting to
        // upgrade.) Same rule as assertTenantActive: a suspended company writes nothing.
        const [current] = await tx
          .select({ status: tenants.status, ...companyContactColumns })
          .from(tenants)
          .where(eq(tenants.id, scope.tenantId))
          .limit(1)
          .for('update');
        if (current?.status !== 'active') throw unauthorized('Invalid or expired token');
        const [actor] = await tx
          .select({ status: users.status, role: users.tenantRole })
          .from(users)
          .where(and(eq(users.id, scope.actorUserId), eq(users.tenantId, scope.tenantId)))
          .limit(1)
          .for('update');
        if (actor === undefined || actor.status !== 'active') throw unauthorized('Invalid or expired token');
        if (actor.role !== actorRole) throw forbidden();
        const { fields, set } = contactChanges(current, patch);
        if (fields.length > 0) {
          await tx.update(tenants).set(set).where(eq(tenants.id, scope.tenantId));
          const metadata = { fields };
          assertSafeMetadata(metadata);
          await tx.insert(auditLogs).values({
            id: uuidv7(),
            tenantId: scope.tenantId,
            actorUserId: scope.actorUserId,
            action: 'tenant.contact_updated',
            targetType: 'tenant',
            targetId: scope.tenantId,
            metadata,
            requestId: requestId ?? null,
          });
        }
        return view(tx, scope);
      });
    },
  };
}

export type CompanyProfileRepository = ReturnType<typeof createCompanyProfileRepository>;
