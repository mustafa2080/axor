/**
 * Writes and removes the demo set defined in `demo-set.ts` (docs/demo-accounts.md).
 *
 *   pnpm demo:seed      fill DATABASE_URL with the demo accounts (again = back to the pristine set)
 *   pnpm demo:remove    delete exactly the demo records
 *   pnpm demo:list      print the accounts
 *
 * Safety, in this order:
 *   1. `assertDemoAllowed` refuses production (NODE_ENV=production, or a public https WEB_ORIGIN).
 *   2. Seeding first removes the previous demo set and writes the new one in ONE transaction, so
 *      running it twice gives the same set and a failure half-way leaves the database as it was.
 *   3. Removal selects by the demo id range only (see demo-set.ts): a row that is not a demo
 *      company, a demo user, or something that belongs to one of them is never touched. The one
 *      exception is spelled out in `removeDemoSet`: history rows of REAL companies that name a demo
 *      staff member as the actor lose that name (the user row is going away); the rows stay.
 *   4. Nothing here runs from a migration or at server start: a normal install has no demo account.
 */
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, inArray, isNull, like, notLike, or, sql } from 'drizzle-orm';
import { normalizeEmailKey } from '../../common/email.js';
import { uuidv7 } from '../../common/id.js';
import type { Database } from '../../database/client.js';
import {
  auditLogs,
  authTokens,
  businessActivities,
  idempotencyKeys,
  planVersions,
  plans,
  products,
  refreshSessions,
  renewalReminders,
  subscriptionEvents,
  subscriptions,
  tenants,
  trialClaims,
  users,
} from '../../database/schema/index.js';
import { USERS_LIMIT_KEY } from '../../domain/entitlements.js';
import { checkPasswordPolicy } from '../../modules/auth/password-policy.js';
import { hashPassword } from '../../modules/auth/password.js';
import {
  DEMO_CATALOG,
  DEMO_COMPANIES,
  DEMO_DEFAULT_PASSWORD,
  DEMO_ID_PREFIX,
  DEMO_PASSWORD_ENV,
  DEMO_STAFF,
  canSignIn,
  choosePlans,
  demoClock,
  demoEmail,
  demoId,
  memberNumber,
  membersOf,
  subscriptionTimeline,
  type CatalogPlan,
  type DemoCompany,
  type PlanChoice,
} from './demo-set.js';

type Db = Database['db'];
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export class DemoRefusedError extends Error {}

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\]|.*\.localhost|.*\.test)$/;

/**
 * The demo set never goes into production. Production is what the server itself calls production
 * (`NODE_ENV=production`, config/env.ts); and because a shell can lie about NODE_ENV, an https
 * WEB_ORIGIN on a public host name (which the server demands in production, ADR-0016) refuses too.
 */
export function assertDemoAllowed(env: { NODE_ENV?: string | undefined; WEB_ORIGIN?: string | undefined }): void {
  if (env.NODE_ENV === 'production') {
    throw new DemoRefusedError('Refused: NODE_ENV is production. The demo accounts are for a local trial only.');
  }
  const origin = env.WEB_ORIGIN;
  if (origin !== undefined && origin !== '') {
    let url: URL | undefined;
    try {
      url = new URL(origin);
    } catch {
      url = undefined;
    }
    if (url !== undefined && url.protocol === 'https:' && !LOCAL_HOST.test(url.hostname)) {
      throw new DemoRefusedError(
        `Refused: WEB_ORIGIN (${url.origin}) is a public https site, which looks like production. The demo accounts are for a local trial only.`,
      );
    }
  }
}

/** Every address the seed creates, for the policy check and the account list. */
export function demoEmails(seatsUsed: number | null = 9): string[] {
  return [
    ...DEMO_STAFF.map((staff) => demoEmail(staff.local)),
    ...DEMO_COMPANIES.flatMap((company) => membersOf(company, seatsUsed).map((member) => demoEmail(member.local))),
  ];
}

/** The demo password: DEMO_SEED_PASSWORD when set, the documented default otherwise. It must pass the real policy. */
export function demoPassword(env: Record<string, string | undefined>): string {
  const fromEnv = env[DEMO_PASSWORD_ENV];
  const password = fromEnv === undefined || fromEnv === '' ? DEMO_DEFAULT_PASSWORD : fromEnv;
  for (const email of demoEmails()) {
    const issues = checkPasswordPolicy(password, { email });
    if (issues.length > 0) {
      throw new DemoRefusedError(`${DEMO_PASSWORD_ENV} is rejected by the password policy (${issues.join(', ')}): use 12+ characters, not a common word.`);
    }
  }
  return password;
}

// ---- Removal ---------------------------------------------------------------------------------

export interface RemovalReport {
  companies: number;
  users: number;
  subscriptions: number;
  subscriptionEvents: number;
  auditRows: number;
  sessions: number;
  /** Demo catalog rows deleted (products, activities, plans, plan versions). */
  catalogRows: number;
  /** Demo catalog rows kept because something that is not demo data uses them. */
  catalogKept: string[];
  /** History rows of real companies whose actor was a demo staff member: kept, actor cleared. */
  actorsCleared: number;
}

const demoRange = `${DEMO_ID_PREFIX}%`;
const affected = (result: unknown): number => ((result as [{ affectedRows?: number }])[0]?.affectedRows ?? 0);

/** Deletes exactly the demo records. Safe when there are none. Runs inside the caller's transaction. */
export async function removeDemoSetIn(tx: Tx): Promise<RemovalReport> {
  const report: RemovalReport = {
    companies: 0,
    users: 0,
    subscriptions: 0,
    subscriptionEvents: 0,
    auditRows: 0,
    sessions: 0,
    catalogRows: 0,
    catalogKept: [],
    actorsCleared: 0,
  };
  const tenantIds = (await tx.select({ id: tenants.id }).from(tenants).where(like(tenants.id, demoRange))).map((row) => row.id);
  // Demo users, and anybody who belongs to a demo company (a company's people go with it).
  const userIds = (
    await tx
      .select({ id: users.id })
      .from(users)
      .where(tenantIds.length > 0 ? or(like(users.id, demoRange), inArray(users.tenantId, tenantIds)) : like(users.id, demoRange))
  ).map((row) => row.id);

  if (tenantIds.length > 0) {
    const subscriptionIds = (
      await tx.select({ id: subscriptions.id }).from(subscriptions).where(inArray(subscriptions.tenantId, tenantIds))
    ).map((row) => row.id);
    if (subscriptionIds.length > 0) {
      await tx.delete(renewalReminders).where(inArray(renewalReminders.subscriptionId, subscriptionIds));
    }
    report.subscriptionEvents = affected(await tx.delete(subscriptionEvents).where(inArray(subscriptionEvents.tenantId, tenantIds)));
    await tx.delete(trialClaims).where(inArray(trialClaims.tenantId, tenantIds));
    report.subscriptions = affected(await tx.delete(subscriptions).where(inArray(subscriptions.tenantId, tenantIds)));
    report.auditRows += affected(await tx.delete(auditLogs).where(inArray(auditLogs.tenantId, tenantIds)));
  }
  if (userIds.length > 0) {
    // What is left with a demo actor belongs to a REAL company (a demo staff member renewed or
    // cancelled its subscription during the trial). That history is the company's: it stays, and
    // only the reference to the user that is about to be deleted is cleared (the column is
    // nullable, null = the system).
    report.actorsCleared = affected(
      await tx.update(subscriptionEvents).set({ actorUserId: null }).where(inArray(subscriptionEvents.actorUserId, userIds)),
    );
    await tx.delete(authTokens).where(inArray(authTokens.userId, userIds));
    report.sessions = affected(await tx.delete(refreshSessions).where(inArray(refreshSessions.userId, userIds)));
    await tx.delete(idempotencyKeys).where(inArray(idempotencyKeys.actorUserId, userIds));
    // Platform-level audit rows (no company) written by a demo account. Rows about a real company
    // stay with that company, whoever the actor was (audit_logs has no foreign keys).
    report.auditRows += affected(
      await tx.delete(auditLogs).where(and(isNull(auditLogs.tenantId), inArray(auditLogs.actorUserId, userIds))),
    );
    report.users = affected(await tx.delete(users).where(inArray(users.id, userIds)));
  }
  if (tenantIds.length > 0) {
    report.companies = affected(await tx.delete(tenants).where(inArray(tenants.id, tenantIds)));
  }

  // The demo catalog, only where nothing else leans on it.
  const demoProducts = await tx.select({ id: products.id, code: products.code }).from(products).where(like(products.id, demoRange));
  for (const product of demoProducts) {
    const [used] = await tx.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(subscriptions).where(eq(subscriptions.productId, product.id));
    const [foreignPlans] = await tx
      .select({ n: sql<number>`count(*)`.mapWith(Number) })
      .from(plans)
      .where(and(eq(plans.productId, product.id), notLike(plans.id, demoRange)));
    const [foreignActivities] = await tx
      .select({ n: sql<number>`count(*)`.mapWith(Number) })
      .from(businessActivities)
      .where(and(eq(businessActivities.productId, product.id), notLike(businessActivities.id, demoRange)));
    if ((used?.n ?? 0) > 0 || (foreignPlans?.n ?? 0) > 0 || (foreignActivities?.n ?? 0) > 0) {
      report.catalogKept.push(product.code);
      continue;
    }
    const planIds = (await tx.select({ id: plans.id }).from(plans).where(eq(plans.productId, product.id))).map((row) => row.id);
    if (planIds.length > 0) {
      const foreignVersions = await tx
        .select({ id: planVersions.id })
        .from(planVersions)
        .where(and(inArray(planVersions.planId, planIds), notLike(planVersions.id, demoRange)))
        .limit(1);
      if (foreignVersions.length > 0) {
        report.catalogKept.push(product.code);
        continue;
      }
      report.catalogRows += affected(await tx.delete(planVersions).where(inArray(planVersions.planId, planIds)));
      report.catalogRows += affected(await tx.delete(plans).where(inArray(plans.id, planIds)));
    }
    report.catalogRows += affected(await tx.delete(businessActivities).where(eq(businessActivities.productId, product.id)));
    report.catalogRows += affected(await tx.delete(products).where(eq(products.id, product.id)));
  }
  return report;
}

export function removeDemoSet(db: Db): Promise<RemovalReport> {
  return db.transaction((tx) => removeDemoSetIn(tx));
}

// ---- Catalog ---------------------------------------------------------------------------------

interface ResolvedCatalog {
  productId: string;
  productCode: string;
  choice: PlanChoice;
  /** What the seed had to create: nothing when staff already built the catalog. */
  created: string[];
}

async function resolveCatalog(tx: Tx, createdAt: Date): Promise<ResolvedCatalog> {
  const created: string[] = [];
  const existing = await tx
    .select({ id: products.id, code: products.code, status: products.status })
    .from(products)
    .where(inArray(products.code, [DEMO_CATALOG.stark.code, DEMO_CATALOG.caprina.code]));
  let stark = existing.find((row) => row.code === DEMO_CATALOG.stark.code);
  if (stark === undefined) {
    const productId = demoId('product', 1);
    const activityId = demoId('activity', 1);
    await tx.insert(products).values({ id: productId, ...DEMO_CATALOG.stark, createdAt, updatedAt: createdAt });
    await tx
      .insert(businessActivities)
      .values({ id: activityId, productId, ...DEMO_CATALOG.activity, status: 'active', createdAt, updatedAt: createdAt });
    for (const [index, plan] of DEMO_CATALOG.plans.entries()) {
      const planId = demoId('plan', index + 1);
      const versionId = demoId('planVersion', index + 1);
      await tx
        .insert(plans)
        .values({ id: planId, productId, activityId, code: plan.code, status: 'active', currentVersionId: versionId, createdAt, updatedAt: createdAt });
      await tx.insert(planVersions).values({
        id: versionId,
        planId,
        version: 1,
        priceMinor: plan.priceMinor,
        currency: DEMO_CATALOG.currency,
        billingPeriod: 'monthly',
        trialDays: DEMO_CATALOG.trialDays,
        limits: { [USERS_LIMIT_KEY]: plan.users },
        features: {},
        createdAt,
      });
    }
    created.push('STARK (available) with the plans basic and pro');
    stark = { id: productId, code: DEMO_CATALOG.stark.code, status: 'available' };
  } else if (stark.status !== 'available') {
    throw new DemoRefusedError(
      `The product "${stark.code}" exists but its status is "${stark.status}". The demo set never changes real catalog rows: make it available from the dashboard first.`,
    );
  }
  if (!existing.some((row) => row.code === DEMO_CATALOG.caprina.code)) {
    // As it stands in the product today: listed, "coming soon", no plans. Nothing else is known about it.
    await tx.insert(products).values({ id: demoId('product', 2), ...DEMO_CATALOG.caprina, createdAt, updatedAt: createdAt });
    created.push('CAPRINA (coming soon, no plans)');
  }

  const rows = await tx
    .select({ id: plans.id, code: plans.code, limits: planVersions.limits, trialDays: planVersions.trialDays })
    .from(plans)
    .innerJoin(planVersions, and(eq(planVersions.id, plans.currentVersionId), eq(planVersions.planId, plans.id)))
    .where(and(eq(plans.productId, stark.id), eq(plans.status, 'active')));
  if (rows.length === 0) {
    throw new DemoRefusedError(`The product "${stark.code}" has no active plan with a current version: add one from the dashboard first.`);
  }
  const catalogPlans: CatalogPlan[] = rows.map((row) => ({
    id: row.id,
    code: row.code,
    seats: row.limits[USERS_LIMIT_KEY],
    trialDays: row.trialDays,
  }));
  return { productId: stark.id, productCode: stark.code, choice: choosePlans(catalogPlans), created };
}

// ---- Seeding ---------------------------------------------------------------------------------

export interface DemoAccount {
  email: string;
  /** `platform` or the company's name. */
  scope: 'platform' | 'company';
  role: string;
  company: string | null;
  companyKey: string | null;
  companyState: string | null;
  status: string;
  canSignIn: boolean;
}

export interface SeedReport {
  removed: RemovalReport;
  accounts: DemoAccount[];
  companies: number;
  subscriptions: number;
  catalogCreated: string[];
  plans: { small: string; large: string; seats: string; seatsState: PlanChoice['seatsState']; seatsUsed: number | null };
  today: string;
}

const STATE_LABEL: Record<string, string> = {
  trial: 'on trial, ends in 10 days',
  active: 'active, ends in 45 days',
  renewal: 'active, renews in 4 days',
  overdue: 'overdue: ended 5 days ago',
  canceled: 'subscription canceled 12 days ago',
  suspended: 'company suspended (active subscription)',
  nosub: 'no subscription',
  seats: 'active, seats nearly full',
  bare: 'active, every optional field empty',
};

/** The accounts of the set, without touching a database (for `demo:list`, the guide and the tests). */
export function demoAccounts(seatsUsed: number | null = 9): DemoAccount[] {
  const accounts: DemoAccount[] = DEMO_STAFF.map((staff) => ({
    email: demoEmail(staff.local),
    scope: 'platform',
    role: staff.role,
    company: null,
    companyKey: null,
    companyState: null,
    status: 'active',
    canSignIn: true,
  }));
  for (const company of DEMO_COMPANIES) {
    for (const member of membersOf(company, seatsUsed)) {
      accounts.push({
        email: demoEmail(member.local),
        scope: 'company',
        role: member.role,
        company: company.name,
        companyKey: company.key,
        companyState: STATE_LABEL[company.key] ?? company.key,
        status: member.status,
        canSignIn: canSignIn(company, member.status),
      });
    }
  }
  return accounts;
}

export interface SeedOptions {
  now: Date;
  timeZone: string;
  password: string;
}

type AuditRow = typeof auditLogs.$inferInsert;
type SessionRow = typeof refreshSessions.$inferInsert;

const DEMO_AGENT = 'AXOR demo seed';
const DEMO_IP = '127.0.0.1';

/** A session nobody can use: the hash of random bytes that are thrown away, already signed out. */
function pastSession(userId: string, at: Date): SessionRow {
  return {
    id: uuidv7(at.getTime()),
    userId,
    familyId: uuidv7(at.getTime()),
    tokenHash: createHash('sha256').update(randomBytes(32)).digest('hex'),
    expiresAt: new Date(at.getTime() + 30 * 86_400_000),
    revokedAt: new Date(at.getTime() + 3_600_000),
    userAgent: DEMO_AGENT,
    createdAt: at,
  };
}

export async function seedDemoSet(db: Db, options: SeedOptions): Promise<SeedReport> {
  const clock = demoClock(options.now, options.timeZone);
  // Hashed before the transaction: Argon2 is slow on purpose and must not hold row locks.
  // One hash per named account; the generated members of the "seats" company share a spare one
  // (the same password, so the same hash is honest).
  const hashes = new Map<string, string>();
  for (const email of demoEmails(null)) hashes.set(email, await hashPassword(options.password));
  const spare = await hashPassword(options.password);
  const hashFor = (email: string): string => hashes.get(email) ?? spare;

  return db.transaction(async (tx) => {
    const removed = await removeDemoSetIn(tx);
    const catalog = await resolveCatalog(tx, clock.day(-210, 9));
    const { choice } = catalog;
    const staffOwnerId = demoId('user', 1);
    const staffAdminId = demoId('user', 2);
    const audit: AuditRow[] = [];
    const sessions: SessionRow[] = [];
    /** "N days ago" for a sign-in; today means two hours ago, never the future. */
    const signInAt = (daysAgo: number): Date => (daysAgo === 0 ? new Date(options.now.getTime() - 2 * 3_600_000) : clock.day(-daysAgo, 9));
    const login = (userId: string, tenantId: string | null, at: Date): void => {
      sessions.push(pastSession(userId, at));
      audit.push({
        id: uuidv7(at.getTime()),
        tenantId,
        actorUserId: userId,
        action: 'auth.login',
        targetType: 'user',
        targetId: userId,
        metadata: { ip: DEMO_IP, userAgent: DEMO_AGENT },
        requestId: null,
        createdAt: at,
      });
    };

    // ---- Platform staff ----
    const staffCreatedAt = clock.day(-210, 9);
    for (const staff of DEMO_STAFF) {
      const id = demoId('user', staff.n);
      const email = demoEmail(staff.local);
      await tx.insert(users).values({
        id,
        email,
        passwordHash: hashFor(email),
        fullName: staff.fullName,
        status: 'active',
        platformRole: staff.role,
        emailVerifiedAt: staffCreatedAt,
        // The password is the documented demo one, so the "choose your own first" step is skipped.
        mustChangePassword: false,
        createdAt: staffCreatedAt,
        updatedAt: staffCreatedAt,
      });
      if (staff.role !== 'owner') {
        audit.push({
          id: uuidv7(staffCreatedAt.getTime()),
          tenantId: null,
          actorUserId: staffOwnerId,
          action: 'platform_user.created',
          targetType: 'user',
          targetId: id,
          metadata: { email, role: staff.role },
          requestId: null,
          createdAt: staffCreatedAt,
        });
      }
      login(id, null, signInAt(staff.n));
    }

    // ---- Companies ----
    let subscriptionCount = 0;
    for (const company of DEMO_COMPANIES) {
      const tenantId = demoId('tenant', company.n);
      const createdAt = clock.day(-company.createdDaysAgo, 9);
      await tx.insert(tenants).values({
        id: tenantId,
        name: company.name,
        status: company.status,
        contactEmail: company.filled ? demoEmail(`info.${company.key}`) : null,
        contactPhone: company.filled ? `+2000000000${company.n}` : null,
        city: company.filled ? (company.city ?? null) : null,
        address: company.filled ? `عنوان تجريبي رقم ${company.n}` : null,
        commercialRegistrationNo: company.filled ? `DEMO-000${company.n}` : null,
        staffNote: company.staffNote ?? null,
        createdAt,
        updatedAt: createdAt,
      });

      const members = membersOf(company, choice.seatsUsed);
      const memberIds: string[] = [];
      for (const [index, member] of members.entries()) {
        const id = demoId('user', memberNumber(company, index));
        const email = demoEmail(member.local);
        const joinedAt = new Date(createdAt.getTime() + index * 600_000);
        memberIds.push(id);
        await tx.insert(users).values({
          id,
          email,
          // An invited person has not set a password yet.
          passwordHash: member.status === 'invited' ? null : hashFor(email),
          fullName: member.fullName,
          status: member.status,
          tenantId,
          tenantRole: member.role,
          emailVerifiedAt: company.filled && member.status !== 'invited' ? new Date(joinedAt.getTime() + 3_600_000) : null,
          mustChangePassword: false,
          createdAt: joinedAt,
          updatedAt: joinedAt,
        });
      }
      const ownerId = memberIds[0] as string;
      audit.push({
        id: uuidv7(createdAt.getTime()),
        tenantId,
        actorUserId: ownerId,
        action: 'tenant.registered',
        targetType: 'tenant',
        targetId: tenantId,
        metadata: null,
        requestId: null,
        createdAt,
      });
      if (company.lastSignInDaysAgo !== null) login(ownerId, tenantId, signInAt(company.lastSignInDaysAgo));

      if (company.subscription !== null) {
        const plan = choice[company.subscription.plan];
        const subscriptionId = demoId('subscription', company.n);
        const { dates, history } = subscriptionTimeline(company.subscription, plan.trialDays, clock);
        await tx.insert(trialClaims).values({
          id: uuidv7(dates.createdAt.getTime()),
          productId: catalog.productId,
          tenantId,
          emailKey: normalizeEmailKey(demoEmail((members[0] as { local: string }).local)),
          createdAt: dates.createdAt,
        });
        await tx.insert(subscriptions).values({
          id: subscriptionId,
          tenantId,
          productId: catalog.productId,
          planId: plan.id,
          status: dates.status,
          trialEndsAt: dates.trialEndsAt,
          currentPeriodEnd: dates.currentPeriodEnd,
          canceledAt: dates.canceledAt,
          createdAt: dates.createdAt,
          updatedAt: history[history.length - 1]?.at ?? dates.createdAt,
        });
        subscriptionCount += 1;
        for (const step of history) {
          const actorUserId = step.actor === 'owner' ? ownerId : step.actor === 'staff' ? staffAdminId : null;
          await tx.insert(subscriptionEvents).values({
            id: uuidv7(step.at.getTime()),
            subscriptionId,
            tenantId,
            type: step.type,
            fromStatus: step.from,
            toStatus: step.to,
            actorUserId,
            createdAt: step.at,
          });
          audit.push({
            id: uuidv7(step.at.getTime()),
            tenantId,
            actorUserId,
            action: step.type,
            targetType: 'subscription',
            targetId: subscriptionId,
            metadata: { productCode: catalog.productCode, planCode: plan.code, from: step.from, to: step.to, ...step.extra },
            requestId: null,
            createdAt: step.at,
          });
        }
      }
      audit.push(...companyExtras(company, tenantId, memberIds, staffAdminId, clock));
    }

    for (let start = 0; start < audit.length; start += 200) await tx.insert(auditLogs).values(audit.slice(start, start + 200));
    if (sessions.length > 0) await tx.insert(refreshSessions).values(sessions);

    return {
      removed,
      accounts: demoAccounts(choice.seatsUsed),
      companies: DEMO_COMPANIES.length,
      subscriptions: subscriptionCount,
      catalogCreated: catalog.created,
      plans: {
        small: choice.small.code,
        large: choice.large.code,
        seats: choice.seats.code,
        seatsState: choice.seatsState,
        seatsUsed: choice.seatsUsed,
      },
      today: clock.day(0).toISOString(),
    };
  });
}

/** The few audit rows that explain a company's state: who suspended it, who disabled a member, a failed sign-in. */
function companyExtras(
  company: DemoCompany,
  tenantId: string,
  memberIds: string[],
  staffAdminId: string,
  clock: ReturnType<typeof demoClock>,
): AuditRow[] {
  const rows: AuditRow[] = [];
  if (company.status === 'suspended') {
    const at = clock.day(-3, 14);
    rows.push({
      id: uuidv7(at.getTime()),
      tenantId,
      actorUserId: staffAdminId,
      action: 'tenant.suspended',
      targetType: 'tenant',
      targetId: tenantId,
      metadata: { reason: 'تعليق تجريبي: عشان تشوف شكل الشركة المعلّقة.' },
      requestId: null,
      createdAt: at,
    });
  }
  company.members.forEach((member, index) => {
    const userId = memberIds[index] as string;
    if (member.status === 'disabled') {
      const at = clock.day(-20, 13);
      rows.push({
        id: uuidv7(at.getTime()),
        tenantId,
        actorUserId: memberIds[0] as string,
        action: 'member.disabled',
        targetType: 'user',
        targetId: userId,
        metadata: { role: member.role },
        requestId: null,
        createdAt: at,
      });
    }
    if (company.key === 'active' && member.role === 'admin') {
      const at = clock.day(-1, 8);
      rows.push({
        id: uuidv7(at.getTime()),
        tenantId,
        actorUserId: userId,
        action: 'auth.login_failed',
        targetType: 'user',
        targetId: userId,
        metadata: { ip: DEMO_IP, userAgent: DEMO_AGENT, reason: 'invalid_password' },
        requestId: null,
        createdAt: at,
      });
    }
  });
  return rows;
}
