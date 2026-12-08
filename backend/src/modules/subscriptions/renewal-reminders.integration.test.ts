import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { uuidv7 } from '../../common/id.js';
import { loadEnv } from '../../config/env.js';
import { createDatabase } from '../../database/client.js';
import { runMigrations } from '../../database/migrate.js';
import { createRenewalRemindersRepository } from '../../database/repositories/renewal-reminders.repository.js';
import { createSubscriptionsRepository } from '../../database/repositories/subscriptions.repository.js';
import * as schema from '../../database/schema/index.js';
import { requirePlatformScope } from '../../domain/platform-scope.js';
import { truncateDomainTables } from '../../test/db-helpers.js';
import type { MailMessage, Mailer } from '../auth/mailer.js';
import { reminderLeadFor, renderRenewalReminder, sendRenewalReminders } from './renewal-reminders.js';

// Renewal reminder emails (ADR-0051) on a real MariaDB with a fake mailer: who gets one, that each
// (subscription, lead) goes out once however often the job runs or however many instances run it,
// that a failed send is retried, and that a renewed period gets its own reminders. Nothing here
// sends a real email: the only transport is the list below.
const env = loadEnv(process.env);
const database = createDatabase(env.DATABASE_URL);
const { db } = database;

const ZONE = 'Africa/Cairo';
const NOW = Date.parse('2026-10-20T10:00:00.000Z');
const DAY = 86_400_000;
const at = (days: number) => new Date(NOW + days * DAY);
const LEADS = [14, 7, 3, 1];

let sent: MailMessage[] = [];
const mailer: Mailer = {
  send: async (message) => {
    sent.push(message);
  },
};
const repository = createRenewalRemindersRepository(db);
const pass = (days = 0, overrides: Partial<Parameters<typeof sendRenewalReminders>[2]> = {}, transport = mailer) =>
  sendRenewalReminders(repository, transport, {
    now: at(days),
    timeZone: ZONE,
    leadDays: LEADS,
    webOrigin: 'https://app.axor.test/',
    ...overrides,
  });
const markers = () => db.select().from(schema.renewalReminders);

const ids = { product: '', plan: '', alpha: '', beta: '', subAlpha: '', subBeta: '' };

async function addCompany(name: string, endsInDays: number, extra: Partial<typeof schema.tenants.$inferInsert> = {}) {
  const tenantId = uuidv7();
  const subscriptionId = uuidv7();
  await db.insert(schema.tenants).values({ id: tenantId, name, ...extra });
  await db.insert(schema.users).values({ id: uuidv7(), email: `owner@${name}.test`, tenantId, tenantRole: 'owner' });
  await db.insert(schema.subscriptions).values({
    id: subscriptionId,
    tenantId,
    productId: ids.product,
    planId: ids.plan,
    status: 'active',
    currentPeriodEnd: at(endsInDays),
  });
  return { tenantId, subscriptionId };
}

beforeAll(async () => {
  expect(new URL(env.DATABASE_URL).pathname).toBe('/axor_test');
  await runMigrations(env.DATABASE_URL);
});

beforeEach(async () => {
  await truncateDomainTables(db);
  sent = [];
  ids.product = uuidv7();
  ids.plan = uuidv7();
  await db.insert(schema.products).values({ id: ids.product, code: 'stark', name: 'STARK' });
  await db.insert(schema.plans).values({ id: ids.plan, productId: ids.product, code: 'basic' });
  // alpha: no contact email, two active owners and one disabled; ends in 7 days.
  const alpha = await addCompany('alpha', 7);
  ids.alpha = alpha.tenantId;
  ids.subAlpha = alpha.subscriptionId;
  await db.insert(schema.users).values([
    { id: uuidv7(), email: 'second@alpha.test', tenantId: ids.alpha, tenantRole: 'owner' },
    { id: uuidv7(), email: 'gone@alpha.test', tenantId: ids.alpha, tenantRole: 'owner', status: 'disabled' },
    { id: uuidv7(), email: 'admin@alpha.test', tenantId: ids.alpha, tenantRole: 'admin' },
  ]);
  // beta: a contact email; a trial ending in 3 days.
  const beta = await addCompany('beta', 3, { contactEmail: 'billing@beta.test' });
  ids.beta = beta.tenantId;
  ids.subBeta = beta.subscriptionId;
  await db.update(schema.subscriptions).set({ status: 'trialing', trialEndsAt: at(3) }).where(eq(schema.subscriptions.id, ids.subBeta));
});

afterAll(async () => {
  await database.close();
});

describe('which reminder is due (pure)', () => {
  it('picks the smallest lead that is still at or above the days remaining', () => {
    const table: Array<[number, number | null]> = [
      [15, null], [14, 14], [13, 14], [8, 14], [7, 7], [4, 7], [3, 3], [2, 3], [1, 1], [0, 1], [-1, null],
    ];
    for (const [days, lead] of table) expect(reminderLeadFor(days, LEADS), String(days)).toBe(lead);
    expect(reminderLeadFor(1.5, LEADS)).toBeNull();
    expect(reminderLeadFor(Number.NaN, LEADS)).toBeNull();
    expect(reminderLeadFor(3, [])).toBeNull();
  });

  it('writes the Arabic message with the right words for the number of days', () => {
    const base = { companyName: 'ألفا', productName: 'STARK', endsOn: '2026-10-27', link: 'https://app.axor.test/' };
    const paid = renderRenewalReminder({ ...base, trial: false, daysRemaining: 7 });
    expect(paid.subject).toBe('تذكير: اشتراك STARK ينتهي بعد 7 أيام');
    expect(paid.text).toContain('مرحبًا ألفا،');
    expect(paid.text).toContain('2026-10-27');
    expect(paid.text).toContain('https://app.axor.test/');
    expect(renderRenewalReminder({ ...base, trial: true, daysRemaining: 1 }).subject).toBe(
      'تذكير: الفترة التجريبية STARK تنتهي غدًا',
    );
    expect(renderRenewalReminder({ ...base, trial: false, daysRemaining: 0 }).subject).toContain('اليوم');
    expect(renderRenewalReminder({ ...base, trial: false, daysRemaining: 2 }).subject).toContain('بعد يومين');
    expect(renderRenewalReminder({ ...base, trial: false, daysRemaining: 14 }).subject).toContain('بعد 14 يومًا');
    for (const days of [0, 1, 2, 7, 14]) {
      expect(renderRenewalReminder({ ...base, trial: false, daysRemaining: days }).text).not.toMatch(/undefined|null|NaN/);
    }
  });
});

describe('the reminder pass', () => {
  it('sends to the contact email when there is one, otherwise to every active owner', async () => {
    expect(await pass()).toBe(2);
    expect(sent.map((message) => message.to).sort()).toEqual(['billing@beta.test', 'owner@alpha.test', 'second@alpha.test']);
    for (const message of sent) {
      expect(message.template).toBe('renewal_reminder');
      expect(message.link).toBe('https://app.axor.test/');
      expect(message.subject).toMatch(/^تذكير/);
    }
    const beta = sent.find((message) => message.to === 'billing@beta.test');
    expect(beta?.subject).toBe('تذكير: الفترة التجريبية STARK تنتهي بعد 3 أيام');
    expect(beta?.text).toContain('2026-10-23');
    expect((await markers()).map((marker) => [marker.subscriptionId, marker.leadDays]).sort()).toEqual(
      [[ids.subAlpha, 7], [ids.subBeta, 3]].sort(),
    );
  });

  it('sends each (subscription, lead) once, however often the job runs', async () => {
    expect(await pass()).toBe(2);
    expect(await pass()).toBe(0);
    expect(await pass(0.2)).toBe(0);
    expect(sent).toHaveLength(3);
    // The next day alpha has 6 days left: still the 7-day reminder, already sent. Beta has 2: still 3.
    expect(await pass(1)).toBe(0);
    // Two days on: beta has 1 day left -> the 1-day reminder. Alpha: 5 days, nothing new.
    sent = [];
    expect(await pass(2)).toBe(1);
    expect(sent.map((message) => message.to)).toEqual(['billing@beta.test']);
    expect(sent[0]?.subject).toContain('غدًا');
    // Alpha reaches 3 days.
    sent = [];
    expect(await pass(4)).toBe(1);
    expect(sent.map((message) => message.to).sort()).toEqual(['owner@alpha.test', 'second@alpha.test']);
    expect(await markers()).toHaveLength(4);
  });

  it('two instances running the same pass at once send one reminder, not two', async () => {
    const results = await Promise.all([pass(), pass(), pass()]);
    expect(results.reduce((total, n) => total + n, 0)).toBe(2);
    expect(sent).toHaveLength(3);
    expect(await markers()).toHaveLength(2);
  });

  it('catches up after a missed day instead of skipping the reminder', async () => {
    // The server was down on the day alpha had exactly 7 days left; the next day it has 6.
    expect(await pass(1)).toBeGreaterThanOrEqual(1);
    expect(sent.some((message) => message.to === 'owner@alpha.test')).toBe(true);
    expect((await markers()).some((marker) => marker.subscriptionId === ids.subAlpha && marker.leadDays === 7)).toBe(true);
  });

  it('gives the claim back when the send fails, and the next pass tries again', async () => {
    const errors: string[] = [];
    let failing = true;
    const flaky: Mailer = {
      send: async (message) => {
        if (failing && message.to === 'billing@beta.test') throw new Error('smtp down');
        sent.push(message);
      },
    };
    expect(await pass(0, { onSendError: (_error, id) => errors.push(id) }, flaky)).toBe(1);
    expect(errors).toEqual([ids.subBeta]);
    expect((await markers()).map((marker) => marker.subscriptionId)).toEqual([ids.subAlpha]);
    failing = false;
    expect(await pass(0, {}, flaky)).toBe(1);
    expect(sent.filter((message) => message.to === 'billing@beta.test')).toHaveLength(1);
    expect(await markers()).toHaveLength(2);
  });

  it('leaves out ended, canceled, far-away and no-date subscriptions, and companies that are not active', async () => {
    await db.update(schema.subscriptions).set({ status: 'canceled' }).where(eq(schema.subscriptions.id, ids.subAlpha));
    await db.update(schema.tenants).set({ status: 'suspended' }).where(eq(schema.tenants.id, ids.beta));
    await addCompany('far', 15);
    await addCompany('ended', -1);
    const noDate = await addCompany('nodate', 5);
    await db.update(schema.subscriptions).set({ currentPeriodEnd: null }).where(eq(schema.subscriptions.id, noDate.subscriptionId));
    const expired = await addCompany('expired', 5);
    await db.update(schema.subscriptions).set({ status: 'expired' }).where(eq(schema.subscriptions.id, expired.subscriptionId));
    expect(await pass()).toBe(0);
    expect(sent).toEqual([]);
    expect(await markers()).toEqual([]);
  });

  it('skips a company with nobody to write to, without taking the claim', async () => {
    await db.update(schema.users).set({ status: 'disabled' }).where(eq(schema.users.tenantId, ids.alpha));
    expect(await pass()).toBe(1);
    expect((await markers()).map((marker) => marker.subscriptionId)).toEqual([ids.subBeta]);
    // An owner comes back: the reminder is still owed and goes out.
    await db.update(schema.users).set({ status: 'active' }).where(eq(schema.users.email, 'owner@alpha.test'));
    sent = [];
    expect(await pass()).toBe(1);
    expect(sent.map((message) => message.to)).toEqual(['owner@alpha.test']);
  });

  it('a renewed subscription gets the reminders of its new period', async () => {
    expect(await pass()).toBe(2);
    const subscriptions = createSubscriptionsRepository(db, { now: () => at(0), timeZone: ZONE });
    const staff = requirePlatformScope({ kind: 'platform', userId: uuidv7(), role: 'owner' }, 'platform:subscriptions:manage');
    await db.insert(schema.users).values({ id: staff.actorUserId, email: 'owner@axor.test', platformRole: 'owner' });
    await subscriptions.adminRenew(staff, ids.subAlpha, { days: 30 }); // ends in 37 days
    sent = [];
    expect(await pass()).toBe(0);
    // 30 days later the new period has 7 days left: the 7-day reminder goes out again, for this period.
    expect(await pass(30)).toBe(1);
    expect(sent.map((message) => message.to).sort()).toEqual(['owner@alpha.test', 'second@alpha.test']);
    const alpha = (await markers()).filter((marker) => marker.subscriptionId === ids.subAlpha);
    expect(alpha.map((marker) => marker.leadDays)).toEqual([7, 7]);
    expect(new Set(alpha.map((marker) => marker.periodEnd.getTime())).size).toBe(2);
  });

  it('walks every batch: 25 subscriptions in batches of 10 are all reminded once', async () => {
    for (let i = 0; i < 23; i += 1) await addCompany(`bulk${i}`, 5 + (i % 3));
    expect(await pass(0, { batchSize: 10 })).toBe(25);
    expect(await markers()).toHaveLength(25);
    expect(await pass(0, { batchSize: 10 })).toBe(0);
  });

  it('does nothing with no lead days, and counts days by the platform calendar', async () => {
    expect(await pass(0, { leadDays: [] })).toBe(0);
    // 22:30 UTC on 26 Oct is 00:30 on the 27th in Cairo: alpha (ends 27 Oct 13:00) has 0 days left.
    sent = [];
    expect(await pass(0, { now: new Date('2026-10-26T22:30:00.000Z'), leadDays: [0] })).toBe(1);
    expect(sent[0]?.subject).toContain('اليوم');
  });
});
