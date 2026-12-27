import { sql } from 'drizzle-orm';
import { boolean, check, index, mysqlTable, uniqueIndex, varchar } from 'drizzle-orm/mysql-core';
import { createdAt, dateTime, id, updatedAt, uuidRef } from './columns.js';
import type { PlatformRole, TenantRole, UserStatus } from './enums.js';
import { tenants } from './tenants.js';

export const users = mysqlTable(
  'users',
  {
    id: id(),
    /** Stored normalized (trim + lowercase). */
    email: varchar('email', { length: 320 }).notNull(),
    /** Argon2id hash. Null for an invited user who has not set a password yet. */
    passwordHash: varchar('password_hash', { length: 255 }),
    /** Optional display name the person chose for themselves (ADR-0013). Never used for login. */
    fullName: varchar('full_name', { length: 100 }),
    status: varchar('status', { length: 20 }).$type<UserStatus>().notNull().default('active'),
    /** A user belongs to at most one company (ADR-0003 #1). Null for platform staff. */
    tenantId: uuidRef('tenant_id').references(() => tenants.id),
    tenantRole: varchar('tenant_role', { length: 20 }).$type<TenantRole>(),
    platformRole: varchar('platform_role', { length: 20 }).$type<PlatformRole>(),
    emailVerifiedAt: dateTime('email_verified_at'),
    /**
     * Set whenever the password changes. Access tokens issued before it are rejected, so a
     * password change signs out every other device immediately instead of after the token expires.
     */
    passwordChangedAt: dateTime('password_changed_at'),
    /**
     * True while the password is one somebody else chose (a platform owner creating a staff
     * account, ADR-0048). Until the person sets their own, the session may only read `/auth/me`
     * and change the password. Cleared by a password change or a password reset.
     */
    mustChangePassword: boolean('must_change_password').notNull().default(false),
    /** Notifications up to this moment count as read (ADR-0066). Null = never opened the list. */
    notificationsSeenAt: dateTime('notifications_seen_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('users_email_uq').on(t.email),
    // Company member list (oldest first) and the owner/seat checks that lock or count one company's
    // users (ADR-0018). Both start with tenant_id, so they also serve the tenant_id foreign key.
    index('users_tenant_created_idx').on(t.tenantId, t.createdAt, t.id),
    index('users_tenant_role_status_idx').on(t.tenantId, t.tenantRole, t.status),
    // Either a company user (tenant + tenant role, no platform role) or platform staff (the reverse).
    check(
      'users_scope_chk',
      sql`(${t.tenantId} IS NOT NULL AND ${t.tenantRole} IS NOT NULL AND ${t.platformRole} IS NULL)
        OR (${t.tenantId} IS NULL AND ${t.tenantRole} IS NULL AND ${t.platformRole} IS NOT NULL)`,
    ),
  ],
);
