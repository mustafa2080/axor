import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { platformRoles, tenantRoles } from '../../database/schema/index.js';
import { renewalOf } from '../../domain/renewal.js';
import { checkPasswordPolicy } from '../../modules/auth/password-policy.js';
import { DemoRefusedError, assertDemoAllowed, demoAccounts, demoEmails, demoPassword } from './demo-seed.js';
import {
  DEMO_COMPANIES,
  DEMO_DEFAULT_PASSWORD,
  DEMO_STAFF,
  choosePlans,
  demoClock,
  demoId,
  isDemoEmail,
  isDemoId,
  memberNumber,
  membersOf,
  subscriptionTimeline,
  type CatalogPlan,
} from './demo-set.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const plan = (code: string, seats: number | null | undefined): CatalogPlan => ({ id: code, code, seats, trialDays: 14 });

describe('the demo set covers what really exists', () => {
  it('has one staff account for every platform role', () => {
    expect(DEMO_STAFF.map((staff) => staff.role).sort()).toEqual([...platformRoles].sort());
  });

  it('has a company account that can sign in for every company role', () => {
    const roles = new Set(demoAccounts().filter((account) => account.scope === 'company' && account.canSignIn).map((account) => account.role));
    expect([...roles].sort()).toEqual([...tenantRoles].sort());
  });

  it('has the company states the dashboards distinguish', () => {
    expect(DEMO_COMPANIES.map((company) => company.key)).toEqual([
      'trial', 'active', 'renewal', 'overdue', 'canceled', 'suspended', 'nosub', 'seats', 'bare',
    ]);
    expect(DEMO_COMPANIES.find((company) => company.key === 'suspended')?.status).toBe('suspended');
    expect(DEMO_COMPANIES.find((company) => company.key === 'nosub')?.subscription).toBeNull();
    const bare = DEMO_COMPANIES.find((company) => company.key === 'bare');
    expect(bare?.filled).toBe(false);
    expect(bare?.members.every((member) => member.fullName === null)).toBe(true);
  });

  it('names every company as a demo one', () => {
    for (const company of DEMO_COMPANIES) expect(company.name.startsWith('شركة تجريبية')).toBe(true);
  });
});

describe('demo markers', () => {
  it('gives every record a distinct, UUID-shaped id in the demo range', () => {
    const ids = [
      ...DEMO_STAFF.map((staff) => demoId('user', staff.n)),
      ...DEMO_COMPANIES.map((company) => demoId('tenant', company.n)),
      ...DEMO_COMPANIES.map((company) => demoId('subscription', company.n)),
      ...DEMO_COMPANIES.flatMap((company) => membersOf(company, 50).map((_, index) => demoId('user', memberNumber(company, index)))),
      demoId('product', 1), demoId('product', 2), demoId('activity', 1), demoId('plan', 1), demoId('plan', 2), demoId('planVersion', 1), demoId('planVersion', 2),
    ];
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(UUID);
      expect(isDemoId(id)).toBe(true);
    }
  });

  it('never calls an id made by the application a demo id', () => {
    // uuidv7 starts with the time in ms: `de30…` is reached in the year 9700.
    expect(isDemoId('0193a1b2-c3d4-7e5f-8a6b-0123456789ab')).toBe(false);
    expect(Date.UTC(9000, 0, 1).toString(16).padStart(12, '0') < 'de3000000000').toBe(true);
  });

  it('puts every account on the reserved demo domain, once', () => {
    const emails = demoEmails(50);
    expect(new Set(emails).size).toBe(emails.length);
    for (const email of emails) expect(isDemoEmail(email)).toBe(true);
    expect(isDemoEmail('someone@example.com')).toBe(false);
  });
});

describe('demo password', () => {
  it('has a default that passes the real password policy for every account', () => {
    for (const email of demoEmails(50)) expect(checkPasswordPolicy(DEMO_DEFAULT_PASSWORD, { email })).toEqual([]);
    expect(demoPassword({})).toBe(DEMO_DEFAULT_PASSWORD);
  });

  it('takes DEMO_SEED_PASSWORD and refuses one the policy rejects', () => {
    expect(demoPassword({ DEMO_SEED_PASSWORD: 'Another-Local-Trial-97' })).toBe('Another-Local-Trial-97');
    expect(() => demoPassword({ DEMO_SEED_PASSWORD: 'short' })).toThrow(DemoRefusedError);
    expect(() => demoPassword({ DEMO_SEED_PASSWORD: 'password1234' })).toThrow(DemoRefusedError);
  });
});

describe('production refusal', () => {
  it('refuses NODE_ENV=production whatever else is set', () => {
    expect(() => assertDemoAllowed({ NODE_ENV: 'production' })).toThrow(DemoRefusedError);
    expect(() => assertDemoAllowed({ NODE_ENV: 'production', WEB_ORIGIN: 'http://localhost:5173' })).toThrow(/production/);
  });

  it('refuses a public https site even when NODE_ENV says development', () => {
    expect(() => assertDemoAllowed({ NODE_ENV: 'development', WEB_ORIGIN: 'https://axor.example.com' })).toThrow(DemoRefusedError);
    expect(() => assertDemoAllowed({ WEB_ORIGIN: 'https://app.axor.eg' })).toThrow(/looks like production/);
  });

  it('allows a local machine', () => {
    for (const env of [
      {},
      { NODE_ENV: 'development', WEB_ORIGIN: 'http://localhost:5173' },
      { NODE_ENV: 'test', WEB_ORIGIN: 'http://127.0.0.1:4173' },
      { NODE_ENV: 'development', WEB_ORIGIN: 'https://localhost:5173' },
      { NODE_ENV: 'development', WEB_ORIGIN: 'https://axor.test' },
      { NODE_ENV: 'development', WEB_ORIGIN: 'http://192.168.1.20:5173' },
    ]) {
      expect(() => assertDemoAllowed(env)).not.toThrow();
    }
  });
});

describe('plan choice', () => {
  it('uses the smallest and largest plan, and 9 of 10 seats for "nearly full"', () => {
    const choice = choosePlans([plan('pro', 10), plan('basic', 3)]);
    expect([choice.small.code, choice.large.code, choice.seats.code]).toEqual(['basic', 'pro', 'pro']);
    expect([choice.seatsUsed, choice.seatsState]).toEqual([9, 'nearly_full']);
  });

  it('works with a catalog staff built by hand', () => {
    const choice = choosePlans([plan('enterprise', null), plan('team', 20), plan('solo', 1), plan('huge', 500)]);
    expect([choice.small.code, choice.large.code, choice.seats.code]).toEqual(['solo', 'enterprise', 'team']);
    expect(choice.seatsUsed).toBe(18);
    expect(choice.seatsUsed! / 20).toBeGreaterThanOrEqual(0.9);
  });

  it('fills a small plan completely and says so', () => {
    const choice = choosePlans([plan('basic', 3)]);
    expect([choice.seatsUsed, choice.seatsState]).toEqual([3, 'full']);
  });

  it('does not invent a seat limit when no plan has one', () => {
    const choice = choosePlans([plan('open', undefined), plan('unlimited', null)]);
    expect([choice.seatsUsed, choice.seatsState]).toEqual([null, 'no_limit']);
    expect(() => choosePlans([])).toThrow();
  });
});

describe('dates relative to today in the platform time zone', () => {
  const instants = ['2026-12-07T14:12:00Z', '2026-12-07T21:59:30Z', '2026-12-07T22:00:30Z', '2027-04-29T21:30:00Z', '2027-10-28T20:59:00Z', '2028-02-29T03:00:00Z'];
  const zones = ['Africa/Cairo', 'UTC', 'Asia/Riyadh', 'America/New_York'];

  it('shows the same countdown whenever and wherever the seed runs', () => {
    for (const instant of instants) {
      for (const zone of zones) {
        const now = new Date(instant);
        const clock = demoClock(now, zone);
        for (const company of DEMO_COMPANIES) {
          if (company.subscription === null) continue;
          const { dates } = subscriptionTimeline(company.subscription, 14, clock);
          const renewal = renewalOf(dates, now, zone);
          expect(renewal.daysRemaining, `${company.key} at ${instant} in ${zone}`).toBe(company.subscription.endInDays);
        }
      }
    }
  });

  it('puts each company in the band its name promises', () => {
    const now = new Date('2026-12-07T14:12:00Z');
    const clock = demoClock(now, 'Africa/Cairo');
    const band = (key: string) => {
      const company = DEMO_COMPANIES.find((candidate) => candidate.key === key)!;
      return renewalOf(subscriptionTimeline(company.subscription!, 14, clock).dates, now, 'Africa/Cairo');
    };
    expect(band('trial')).toMatchObject({ state: 'trial', band: 'within_14' });
    expect(band('active')).toMatchObject({ state: 'active', band: 'later' });
    expect(band('renewal')).toMatchObject({ state: 'active', band: 'within_7' });
    expect(band('overdue')).toMatchObject({ state: 'expired', band: 'overdue' });
    expect(band('canceled')).toMatchObject({ state: 'canceled', band: 'none' });
    expect(band('seats')).toMatchObject({ state: 'active', band: 'within_30' });
    expect(band('bare')).toMatchObject({ state: 'active', band: 'within_30' });
  });

  it('writes a history that adds up to the stored dates', () => {
    const now = new Date('2026-12-07T14:12:00Z');
    const clock = demoClock(now, 'Africa/Cairo');
    for (const company of DEMO_COMPANIES) {
      if (company.subscription === null) continue;
      const { dates, history } = subscriptionTimeline(company.subscription, 14, clock);
      // In order, in the past, and each step starts from the status the previous one ended in.
      for (const [index, step] of history.entries()) {
        expect(step.at.getTime(), company.key).toBeLessThan(now.getTime());
        if (index > 0) {
          expect(step.at.getTime(), company.key).toBeGreaterThan(history[index - 1]!.at.getTime());
          expect(step.from, company.key).toBe(history[index - 1]!.to);
        }
      }
      expect(history[0]).toMatchObject({ type: 'subscription.trial_started', from: null, to: 'trialing' });
      expect(history.at(-1)!.to, company.key).toBe(dates.status);
      // The period ends chain: each renewal starts from the end the step before it set.
      const ends = history.filter((step) => step.extra?.['periodEnd'] !== undefined);
      for (const [index, step] of ends.entries()) {
        if (index > 0) expect(step.extra!['previousPeriodEnd'], company.key).toBe(ends[index - 1]!.extra!['periodEnd']);
      }
      if (ends.length > 0) expect(ends.at(-1)!.extra!['periodEnd'], company.key).toBe(dates.currentPeriodEnd.toISOString());
    }
  });
});

describe('the demo set stays out of the product', () => {
  const srcDir = path.resolve(import.meta.dirname, '../..');
  const files = readdirSync(srcDir, { recursive: true, encoding: 'utf8' }).map((file) => file.split(path.sep).join('/'));

  it('is imported by no production file', () => {
    const production = files.filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts') && !file.startsWith('test/'));
    expect(production.length).toBeGreaterThan(50);
    for (const file of production) {
      const text = readFileSync(path.join(srcDir, file), 'utf8');
      expect(/test\/demo|demo-seed|demo-set|demo\.axor\.test/.test(text), file).toBe(false);
    }
  });

  it('is in no migration', () => {
    const migrations = files.filter((file) => file.startsWith('database/migrations/') && file.endsWith('.sql'));
    expect(migrations.length).toBeGreaterThan(10);
    for (const file of migrations) {
      const text = readFileSync(path.join(srcDir, file), 'utf8');
      expect(/demo\.axor\.test|de300000|INSERT\s+INTO\s+`?(users|tenants)/i.test(text), file).toBe(false);
    }
  });
});
