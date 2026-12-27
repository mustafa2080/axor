import { readFileSync } from 'node:fs';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '../common/id.js';
import { loadEnv } from '../config/env.js';
import { DOMAIN_TABLES, truncateDomainTables } from '../test/db-helpers.js';
import { createDatabase } from './client.js';
import { defaultMigrationsFolder, runMigrations } from './migrate.js';
import * as schema from './schema/index.js';

// Null-safety review 2026-11-29 (ADR-0038, docs/review/2026-11-29-null-safety.md), against the
// real MariaDB test database. The list below IS the decision: every column that may hold NULL,
// and why. A column that becomes nullable (or stops being) without this list changing fails here.
const env = loadEnv(process.env);
const database = createDatabase(env.DATABASE_URL);
const { db } = database;

const NULLABLE: Record<string, string> = {
  'announcements.tenant_id': 'the notice is for every company (ADR-0066)',
  'announcements.ends_at': 'shown until staff end it',
  'audit_logs.actor_user_id': 'the system acts too (the expiry job)',
  'audit_logs.tenant_id': 'platform-level events belong to no company',
  'audit_logs.target_type': 'an event may have no target',
  'audit_logs.target_id': 'an event may have no target',
  'audit_logs.metadata': 'an event may have no details',
  'audit_logs.request_id': 'background jobs have no request',
  'auth_tokens.used_at': 'not used yet',
  'idempotency_keys.response_status': 'the first request is still running',
  'idempotency_keys.response_body': 'the first request is still running',
  'plans.activity_id': 'the plan applies to every activity',
  'plans.current_version_id': 'no foreign key (cycle with plan_versions); readers verify it',
  'refresh_sessions.revoked_at': 'still live',
  'refresh_sessions.replaced_by_id': 'not rotated yet',
  'refresh_sessions.user_agent': 'the client sent none',
  'site_settings.content': 'use the built-in default / not published',
  'site_settings.updated_by': 'no foreign key by design; a seeded row has no author',
  'subscription_events.from_status': 'the first event has no status before it',
  'subscription_events.actor_user_id': 'the system acts too (the expiry job)',
  'subscriptions.pinned_plan_version_id': 'follows the plan’s current version',
  'subscriptions.trial_ends_at': 'never was a trial',
  'subscriptions.current_period_end': 'no period yet; never grants access and the sweep expires it',
  'subscriptions.canceled_at': 'not canceled',
  'system_sign_in_codes.used_at': 'not exchanged yet',
  'tenants.closed_at': 'not closed',
  'tenants.contact_email': 'the company gave no contact email (ADR-0049)',
  'tenants.contact_phone': 'the company gave no phone number',
  'tenants.city': 'the company gave no city',
  'tenants.address': 'the company gave no address',
  'tenants.commercial_registration_no': 'the company gave no registration number',
  'tenants.staff_note': 'staff wrote no internal note',
  'users.password_hash': 'invited, no password yet',
  'users.full_name': 'the person chose no display name',
  'users.tenant_id': 'platform staff (users_scope_chk)',
  'users.tenant_role': 'platform staff (users_scope_chk)',
  'users.platform_role': 'company user (users_scope_chk)',
  'users.email_verified_at': 'not verified yet',
  'users.password_changed_at': 'never changed',
  'users.notifications_seen_at': 'never opened the notifications list (ADR-0066)',
  'user_mfa.confirmed_at': 'set-up started, first code not entered yet (ADR-0064)',
  'user_mfa.last_used_step': 'no code accepted yet',
  'user_recovery_codes.used_at': 'recovery code not used yet',
};

/** Runs a SELECT and returns its rows (drizzle types `execute` as a write result). */
async function selectRows<T>(statement: ReturnType<typeof sql>): Promise<T[]> {
  const [rows] = (await db.execute(statement)) as unknown as [T[]];
  return rows;
}

async function errnoOf(promise: Promise<unknown>): Promise<number | undefined> {
  const error = await promise.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  const cause = (error as { cause?: { errno?: number } } | undefined)?.cause;
  return cause?.errno ?? (error as { errno?: number } | undefined)?.errno;
}

const tableList = sql.join(
  DOMAIN_TABLES.map((table) => sql`${table}`),
  sql`, `,
);

async function seedSubscription() {
  const tenantId = uuidv7();
  const productId = uuidv7();
  const planId = uuidv7();
  const subscriptionId = uuidv7();
  await db.insert(schema.tenants).values({ id: tenantId, name: 'Acme' });
  await db.insert(schema.products).values({ id: productId, code: 'stark', name: 'Stark' });
  await db.insert(schema.plans).values({ id: planId, productId, code: 'basic' });
  await db.insert(schema.subscriptions).values({
    id: subscriptionId,
    tenantId,
    productId,
    planId,
    status: 'canceled',
  });
  return { tenantId, subscriptionId };
}

beforeAll(async () => {
  expect(new URL(env.DATABASE_URL).pathname).toBe('/axor_test');
  await runMigrations(env.DATABASE_URL);
});

beforeEach(async () => {
  await truncateDomainTables(db);
});

afterAll(async () => {
  await database.close();
});

describe('nullability (ADR-0038)', () => {
  it('only the listed columns may hold NULL', async () => {
    const rows = await selectRows<{ col: string }>(sql`
      SELECT CONCAT(table_name, '.', column_name) AS col
      FROM information_schema.columns
      WHERE table_schema = DATABASE() AND is_nullable = 'YES' AND table_name IN (${tableList})`);
    expect(rows.map((row) => row.col).sort()).toEqual(Object.keys(NULLABLE).sort());
  });

  it('no UNIQUE index contains a nullable column (NULLs would slip past the rule)', async () => {
    // MariaDB lets any number of rows share NULL in a unique index, so a unique rule over a
    // nullable column is not a rule for the rows where it is NULL.
    const rows = await selectRows<{ idx: string }>(sql`
      SELECT CONCAT(table_name, '.', index_name, '.', column_name) AS idx
      FROM information_schema.statistics
      WHERE table_schema = DATABASE() AND non_unique = 0 AND nullable = 'YES'
        AND table_name IN (${tableList})`);
    expect(rows.map((row) => row.idx)).toEqual([]);
  });

  it('subscription_events.to_status refuses NULL (N-6)', async () => {
    const { tenantId, subscriptionId } = await seedSubscription();
    const insert = (toStatus: string | null) =>
      db.execute(sql`
        INSERT INTO subscription_events (id, subscription_id, tenant_id, type, from_status, to_status)
        VALUES (${uuidv7()}, ${subscriptionId}, ${tenantId}, 'subscription.test', NULL, ${toStatus})`);
    // 1048: Column 'to_status' cannot be null.
    expect(await errnoOf(insert(null))).toBe(1048);
    expect(await errnoOf(insert('canceled'))).toBeUndefined();
    // from_status stays optional: the first event of a subscription has nothing before it.
    const [row] = await db.select().from(schema.subscriptionEvents);
    expect(row).toMatchObject({ fromStatus: null, toStatus: 'canceled' });
  });

  it('migration 0012 fills a NULL to_status with the subscription’s status before forbidding NULL', async () => {
    const statements = readFileSync(
      path.join(defaultMigrationsFolder, '0012_subscription_events_to_status_not_null.sql'),
      'utf8',
    )
      .split('--> statement-breakpoint')
      .map((statement) => statement.trim());
    expect(statements).toHaveLength(2);

    const { tenantId, subscriptionId } = await seedSubscription();
    const nullable = async () =>
      (
        await selectRows<{ n: string }>(sql`
          SELECT is_nullable AS n FROM information_schema.columns
          WHERE table_schema = DATABASE() AND table_name = 'subscription_events' AND column_name = 'to_status'`)
      )[0]?.n;
    try {
      // Back to the shape before the migration, with the kind of row it has to repair.
      await db.execute(sql`ALTER TABLE subscription_events MODIFY COLUMN to_status varchar(20) NULL`);
      const brokenId = uuidv7();
      const fineId = uuidv7();
      await db.execute(sql`
        INSERT INTO subscription_events (id, subscription_id, tenant_id, type, from_status, to_status)
        VALUES (${brokenId}, ${subscriptionId}, ${tenantId}, 'subscription.by_hand', 'active', NULL),
               (${fineId}, ${subscriptionId}, ${tenantId}, 'subscription.trial_started', NULL, 'trialing')`);

      for (const statement of statements) await db.execute(sql.raw(statement));

      const rows = await db.select().from(schema.subscriptionEvents);
      expect(rows.find((row) => row.id === brokenId)?.toStatus).toBe('canceled');
      expect(rows.find((row) => row.id === fineId)?.toStatus).toBe('trialing');
      expect(await nullable()).toBe('NO');
    } finally {
      // Whatever happened above, leave the test database in the migrated shape.
      await db.execute(sql`DELETE FROM subscription_events WHERE to_status IS NULL`);
      await db.execute(sql`ALTER TABLE subscription_events MODIFY COLUMN to_status varchar(20) NOT NULL`);
    }
    expect(await nullable()).toBe('NO');
  });
});
