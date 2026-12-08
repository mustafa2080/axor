import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '../common/id.js';
import { loadEnv } from '../config/env.js';
import { requireTenantScope } from '../modules/authz/tenant-scope.js';
import type { TenantPrincipal } from '../modules/authz/principal.js';
import { truncateDomainTables } from '../test/db-helpers.js';
import { createDatabase } from './client.js';
import { runMigrations } from './migrate.js';
import { createMembersRepository } from './repositories/members.repository.js';
import { createSubscriptionsRepository } from './repositories/subscriptions.repository.js';
import { TenantAuditLogsRepository } from './repositories/tenant-audit-logs.repository.js';
import { TenantSubscriptionsRepository } from './repositories/tenant-subscriptions.repository.js';
import { TenantUsersRepository } from './repositories/tenant-users.repository.js';
import { createCompanyProfileRepository } from './repositories/company-profile.repository.js';
import * as schema from './schema/index.js';

// Horizontal-access (IDOR/BOLA) tests: company A must never read or change company B's data,
// even when it knows B's ids. Written before any endpoint reads company data (ADR-0003 §1).
const env = loadEnv(process.env);
const database = createDatabase(env.DATABASE_URL);
const { db } = database;

interface Company {
  tenantId: string;
  ownerId: string;
  memberId: string;
  subscriptionId: string;
  principal: TenantPrincipal;
}

let productId: string;
let a: Company;
let b: Company;

async function seedCompany(name: string, planId: string): Promise<Company> {
  const tenantId = uuidv7();
  const ownerId = uuidv7();
  const memberId = uuidv7();
  const subscriptionId = uuidv7();
  await db.insert(schema.tenants).values({ id: tenantId, name });
  await db.insert(schema.users).values([
    {
      id: ownerId,
      email: `owner@${name}.test`,
      passwordHash: 'argon2id$not-a-real-hash',
      tenantId,
      tenantRole: 'owner',
    },
    { id: memberId, email: `member@${name}.test`, tenantId, tenantRole: 'member' },
  ]);
  await db
    .insert(schema.subscriptions)
    .values({ id: subscriptionId, tenantId, productId, planId });
  return {
    tenantId,
    ownerId,
    memberId,
    subscriptionId,
    principal: { kind: 'tenant', userId: ownerId, tenantId, role: 'owner' },
  };
}

const usersOf = (c: Company) => new TenantUsersRepository(db, requireTenantScope(c.principal));
const subsOf = (c: Company) =>
  new TenantSubscriptionsRepository(db, requireTenantScope(c.principal));
const auditOf = (c: Company) => new TenantAuditLogsRepository(db, requireTenantScope(c.principal));

beforeAll(async () => {
  expect(new URL(env.DATABASE_URL).pathname).toBe('/axor_test');
  await runMigrations(env.DATABASE_URL);
});

beforeEach(async () => {
  await truncateDomainTables(db);
  productId = uuidv7();
  await db.insert(schema.products).values({ id: productId, code: 'stark', name: 'STARK' });
  const planId = uuidv7();
  await db.insert(schema.plans).values({ id: planId, productId, code: 'basic' });
  a = await seedCompany('alpha', planId);
  b = await seedCompany('beta', planId);
});

afterAll(async () => {
  await database.close();
});

describe('tenant isolation: the seed is not vacuous', () => {
  it('the database really holds both companies, so isolation is the repository’s doing', async () => {
    expect(await db.select().from(schema.users)).toHaveLength(4);
    expect(await db.select().from(schema.subscriptions)).toHaveLength(2);
  });
});

describe('tenant isolation: users', () => {
  it('lists only the caller’s own company', async () => {
    const rows = await usersOf(a).list();
    expect(rows.map((r) => r.id).sort()).toEqual([a.ownerId, a.memberId].sort());
  });

  it('never exposes the password hash', async () => {
    const rows = await usersOf(a).list();
    for (const row of rows) {
      expect(Object.keys(row)).not.toContain('passwordHash');
    }
    const found = await usersOf(a).findById(a.ownerId);
    expect(found && Object.keys(found)).not.toContain('passwordHash');
  });

  it('cannot read another company’s user even with the exact id', async () => {
    expect(await usersOf(a).findById(b.ownerId)).toBeUndefined();
    expect(await usersOf(a).findById(b.memberId)).toBeUndefined();
    expect(await usersOf(a).findById(a.memberId)).toBeDefined();
  });

  it('cannot change another company’s user role, and the row stays untouched', async () => {
    expect(await usersOf(a).updateRole(b.memberId, 'admin')).toBe(false);
    const [row] = await db
      .select({ role: schema.users.tenantRole })
      .from(schema.users)
      .where(eq(schema.users.id, b.memberId));
    expect(row?.role).toBe('member');
  });

  it('cannot disable another company’s user, and the row stays untouched', async () => {
    expect(await usersOf(a).setStatus(b.ownerId, 'disabled')).toBe(false);
    const [row] = await db
      .select({ status: schema.users.status })
      .from(schema.users)
      .where(eq(schema.users.id, b.ownerId));
    expect(row?.status).toBe('active');
  });

  it('can change its own company’s users', async () => {
    expect(await usersOf(a).updateRole(a.memberId, 'admin')).toBe(true);
    expect((await usersOf(a).findById(a.memberId))?.tenantRole).toBe('admin');
    expect(await usersOf(a).setStatus(a.memberId, 'disabled')).toBe(true);
    expect((await usersOf(a).findById(a.memberId))?.status).toBe('disabled');
  });

  it('is symmetric: company B is equally blind to company A', async () => {
    expect(await usersOf(b).findById(a.ownerId)).toBeUndefined();
    expect(await usersOf(b).updateRole(a.memberId, 'read_only')).toBe(false);
  });
});

describe('tenant isolation: subscriptions', () => {
  it('lists only the caller’s own subscriptions', async () => {
    const rows = await subsOf(a).list();
    expect(rows.map((r) => r.id)).toEqual([a.subscriptionId]);
  });

  it('finds the caller’s own subscription for a product, never the other company’s', async () => {
    const found = await subsOf(a).findByProduct(productId);
    expect(found?.id).toBe(a.subscriptionId);
    expect(found?.tenantId).toBe(a.tenantId);
  });

  it('returns nothing for a product the caller has no subscription to', async () => {
    expect(await subsOf(a).findByProduct(uuidv7())).toBeUndefined();
  });
});

describe('tenant isolation: audit logs', () => {
  it('writes events with the tenant and actor taken from the scope', async () => {
    await auditOf(a).record({ action: 'user.role_changed', targetType: 'user', targetId: b.memberId });
    const [row] = await auditOf(a).list();
    expect(row?.tenantId).toBe(a.tenantId);
    expect(row?.actorUserId).toBe(a.ownerId);
  });

  it('reads only the caller’s own trail', async () => {
    await auditOf(a).record({ action: 'a.one' });
    await auditOf(a).record({ action: 'a.two' });
    await auditOf(b).record({ action: 'b.one' });

    expect((await auditOf(a).list()).map((r) => r.action).sort()).toEqual(['a.one', 'a.two']);
    expect((await auditOf(b).list()).map((r) => r.action)).toEqual(['b.one']);
  });

  it('refuses credentials in metadata, at any depth', async () => {
    await expect(
      auditOf(a).record({ action: 'x', metadata: { password: 'hunter2' } }),
    ).rejects.toThrow(/sensitive key/);
    await expect(
      auditOf(a).record({ action: 'x', metadata: { nested: { refreshToken: 'abc' } } }),
    ).rejects.toThrow(/sensitive key/);
    await expect(
      auditOf(a).record({ action: 'x', metadata: { from: 'member', to: 'admin' } }),
    ).resolves.toBeTypeOf('string');
  });

  it('caps the page size', async () => {
    for (let i = 0; i < 3; i += 1) {
      await auditOf(a).record({ action: `event.${i}` });
    }
    expect(await auditOf(a).list(2)).toHaveLength(2);
    expect(await auditOf(a).list(0)).toHaveLength(1);
    expect(await auditOf(a).list(10_000)).toHaveLength(3);
  });
});


// The classes above are the original scoped repositories (ADR-0003); today only the audit one is
// used by a production path. The routes go through createMembersRepository and
// createSubscriptionsRepository, so the same attacks are repeated here against those (ADR-0045).
describe('tenant isolation: the repositories the routes use', () => {
  const members = createMembersRepository(db);
  const subscriptions = createSubscriptionsRepository(db);
  const scopeOf = (c: Company) => requireTenantScope(c.principal);
  const userRow = async (id: string) =>
    (await db.select().from(schema.users).where(eq(schema.users.id, id)))[0]!;
  const subscriptionRow = async (id: string) =>
    (await db.select().from(schema.subscriptions).where(eq(schema.subscriptions.id, id)))[0]!;

  it('members.list returns only the caller’s company, in both directions', async () => {
    const page = { limit: 100, offset: 0 };
    const ofA = await members.list(scopeOf(a), page);
    const ofB = await members.list(scopeOf(b), page);
    expect(ofA.map((m) => m.id).sort()).toEqual([a.ownerId, a.memberId].sort());
    expect(ofB.map((m) => m.id).sort()).toEqual([b.ownerId, b.memberId].sort());
    for (const member of [...ofA, ...ofB]) expect(member).not.toHaveProperty('passwordHash');
  });

  it('members.seatUsage counts only the caller’s company', async () => {
    await db.insert(schema.users).values({
      id: uuidv7(),
      email: 'extra@beta.test',
      tenantId: b.tenantId,
      tenantRole: 'member',
    });
    expect((await members.seatUsage(scopeOf(a))).used).toBe(2);
    expect((await members.seatUsage(scopeOf(b))).used).toBe(3);
  });

  it('cannot change, disable or enable another company’s user: 404 and the row is untouched', async () => {
    await db.update(schema.users).set({ status: 'active' }).where(eq(schema.users.tenantId, b.tenantId));
    await db.update(schema.users).set({ status: 'active' }).where(eq(schema.users.tenantId, a.tenantId));
    const before = await userRow(b.memberId);
    await expect(members.changeRole(scopeOf(a), 'owner', b.memberId, 'admin')).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(members.disable(scopeOf(a), 'owner', b.memberId)).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(members.enable(scopeOf(a), 'owner', b.memberId)).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(await userRow(b.memberId)).toEqual(before);
    // No audit row was written for the refused attempts, in either company.
    expect(await db.select().from(schema.auditLogs)).toHaveLength(0);
  });

  it('a scope whose actor belongs to another company is refused before anything is read', async () => {
    // A scope cannot be forged through the types; this builds the worst case anyway: company A's
    // id with company B's user as the actor.
    const forged = requireTenantScope({ ...b.principal, tenantId: a.tenantId });
    await db.update(schema.users).set({ status: 'active' }).where(eq(schema.users.tenantId, a.tenantId));
    await expect(members.disable(forged, 'owner', a.memberId)).rejects.toMatchObject({ statusCode: 401 });
    expect((await userRow(a.memberId)).status).toBe('active');
  });

  it('subscriptions.listForTenant returns only the caller’s subscriptions', async () => {
    // The view carries no ids, so the two rows are made different: B's is canceled.
    await db
      .update(schema.subscriptions)
      .set({ status: 'canceled', canceledAt: new Date() })
      .where(eq(schema.subscriptions.id, b.subscriptionId));
    const ofA = await subscriptions.listForTenant(scopeOf(a));
    const ofB = await subscriptions.listForTenant(scopeOf(b));
    expect(ofA).toHaveLength(1);
    expect(ofB).toHaveLength(1);
    expect(ofA[0]!.status).not.toBe('canceled');
    expect(ofB[0]!.status).toBe('canceled');
  });

  it('canceling acts on the caller’s own subscription, never on the other company’s', async () => {
    await db
      .update(schema.subscriptions)
      .set({ status: 'active', currentPeriodEnd: new Date(Date.now() + 86_400_000) });
    const before = await subscriptionRow(b.subscriptionId);
    const canceled = await subscriptions.cancelForTenant(scopeOf(a), 'stark');
    expect(canceled).toMatchObject({ productCode: 'stark', status: 'canceled' });
    expect((await subscriptionRow(a.subscriptionId)).status).toBe('canceled');
    expect(await subscriptionRow(b.subscriptionId)).toEqual(before);
    const events = await db.select().from(schema.subscriptionEvents);
    expect(events.map((e) => e.tenantId)).toEqual([a.tenantId]);
    const audit = await db.select().from(schema.auditLogs);
    expect(audit.map((row) => row.tenantId)).toEqual([a.tenantId]);
  });

  it('a company without a subscription to the product gets 404, whatever others hold', async () => {
    await db.delete(schema.subscriptions).where(eq(schema.subscriptions.id, a.subscriptionId));
    await db
      .update(schema.subscriptions)
      .set({ status: 'active', currentPeriodEnd: new Date(Date.now() + 86_400_000) });
    const before = await subscriptionRow(b.subscriptionId);
    await expect(subscriptions.cancelForTenant(scopeOf(a), 'stark')).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(await subscriptionRow(b.subscriptionId)).toEqual(before);
  });
});

// Round 5 (ADR-0049): the company's own profile and renewal countdown.
describe('tenant isolation: company profile and renewal', () => {
  const profile = createCompanyProfileRepository(db);
  const scopeOf = (c: Company) => requireTenantScope(c.principal);
  const tenantRow = async (id: string) =>
    (await db.select().from(schema.tenants).where(eq(schema.tenants.id, id)))[0]!;

  beforeEach(async () => {
    await db
      .update(schema.tenants)
      .set({ contactEmail: 'secret@beta.test', contactPhone: '+201111111111', staffNote: 'beta internal note' })
      .where(eq(schema.tenants.id, b.tenantId));
    await db
      .update(schema.subscriptions)
      .set({ status: 'active', currentPeriodEnd: new Date(Date.now() + 5 * 86_400_000) })
      .where(eq(schema.subscriptions.id, b.subscriptionId));
  });

  it('getOwn returns the caller’s company only: nothing of the other company is in it', async () => {
    const mine = await profile.getOwn(scopeOf(a));
    expect(mine.name).toBe('alpha');
    expect(mine.contact.email).toBeNull();
    expect(mine.subscriptions).toHaveLength(1);
    expect(mine.subscriptions[0]?.renewal.endsAt).toBeNull();
    expect(JSON.stringify(mine)).not.toMatch(/beta|201111111111/);
    const theirs = await profile.getOwn(scopeOf(b));
    expect(theirs.name).toBe('beta');
    expect(theirs.subscriptions[0]?.renewal.band).toBe('within_7');
    expect(JSON.stringify(theirs)).not.toMatch(/alpha/);
  });

  it('never carries the staff note or the company id', async () => {
    const theirs = await profile.getOwn(scopeOf(b));
    expect(JSON.stringify(theirs)).not.toMatch(/internal note|staffNote/);
    expect(theirs).not.toHaveProperty('id');
    expect(theirs).not.toHaveProperty('staffNote');
  });

  it('updateOwnContact changes the caller’s company and leaves the other untouched', async () => {
    const before = await tenantRow(b.tenantId);
    await profile.updateOwnContact(scopeOf(a), 'owner', { city: 'Cairo', email: 'a@alpha.test' });
    expect(await tenantRow(a.tenantId)).toMatchObject({ city: 'Cairo', contactEmail: 'a@alpha.test', staffNote: null });
    expect(await tenantRow(b.tenantId)).toEqual(before);
    const audits = await db.select().from(schema.auditLogs);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ tenantId: a.tenantId, actorUserId: a.ownerId, action: 'tenant.contact_updated' });
  });

  it('a scope whose actor belongs to another company is refused, and nothing is written', async () => {
    // A forged scope: company A's id with company B's user. The actor is re-read under the scope.
    const forged = requireTenantScope({ ...a.principal, userId: b.ownerId });
    await expect(profile.updateOwnContact(forged, 'owner', { city: 'Hacked' })).rejects.toMatchObject({
      statusCode: 401,
    });
    expect((await tenantRow(a.tenantId)).city).toBeNull();
    expect(await db.select().from(schema.auditLogs)).toHaveLength(0);
  });

  it('a member demoted a moment ago cannot commit a change with the role in an old token', async () => {
    await db.update(schema.users).set({ tenantRole: 'member' }).where(eq(schema.users.id, a.ownerId));
    await expect(profile.updateOwnContact(scopeOf(a), 'owner', { city: 'Late' })).rejects.toMatchObject({
      statusCode: 403,
    });
    expect((await tenantRow(a.tenantId)).city).toBeNull();
  });

  it('a company that does not exist is 404, like any other missing thing', async () => {
    const ghost = requireTenantScope({ kind: 'tenant', userId: uuidv7(), tenantId: uuidv7(), role: 'owner' });
    await expect(profile.getOwn(ghost)).rejects.toMatchObject({ statusCode: 404 });
  });
});
