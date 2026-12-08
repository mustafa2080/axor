import { calendarDaysBetween, dayNumberOf, localDateString, startOfDay } from '../../domain/calendar.js';
import type {
  ReminderCandidate,
  RenewalRemindersRepository,
} from '../../database/repositories/renewal-reminders.repository.js';
import type { Mailer } from '../auth/mailer.js';

// Renewal reminder emails (ADR-0051). OFF unless RENEWAL_REMINDERS_ENABLED is set; the only mail
// transport that exists prints to the terminal, so no real email is sent by this code today.

/**
 * Which configured lead a subscription with `daysRemaining` days left is due for: the SMALLEST
 * lead that is still >= the days remaining. With leads 14, 7, 3, 1: 14..8 days left -> the 14-day
 * reminder, 7..4 -> the 7-day one, 3..2 -> 3, 1..0 -> 1. A pass that was missed (server down on
 * day 14) therefore catches up the next day instead of skipping the reminder. Null when the end is
 * further away than the largest lead, or already past.
 */
export function reminderLeadFor(daysRemaining: number, leadDays: readonly number[]): number | null {
  if (!Number.isInteger(daysRemaining) || daysRemaining < 0) return null;
  let chosen: number | null = null;
  for (const lead of leadDays) {
    if (lead >= daysRemaining && (chosen === null || lead < chosen)) chosen = lead;
  }
  return chosen;
}

const arabicDays = (days: number): string => {
  if (days === 0) return 'اليوم';
  if (days === 1) return 'غدًا';
  if (days === 2) return 'بعد يومين';
  if (days >= 3 && days <= 10) return `بعد ${days} أيام`;
  return `بعد ${days} يومًا`;
};

export interface ReminderContent {
  subject: string;
  text: string;
}

/**
 * Names come from a company and from the catalog. Whatever is stored, a name is ONE line in the
 * mail: control characters and Unicode line breaks become a space, so a name can never start a
 * new header after the subject or a new paragraph in the body (R6-S05).
 */
const oneLine = (text: string): string => text.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ').trim();

/** The Arabic reminder. Plain text only; names are data and are never interpreted. */
export function renderRenewalReminder(input: {
  companyName: string;
  productName: string;
  trial: boolean;
  daysRemaining: number;
  /** `YYYY-MM-DD` in the platform time zone. */
  endsOn: string;
  link: string;
}): ReminderContent {
  const what = input.trial ? 'الفترة التجريبية' : 'اشتراك';
  const productName = oneLine(input.productName);
  const companyName = oneLine(input.companyName);
  const when = arabicDays(input.daysRemaining);
  return {
    subject: `تذكير: ${what} ${productName} ${input.trial ? 'تنتهي' : 'ينتهي'} ${when}`,
    text: [
      `مرحبًا ${companyName}،`,
      '',
      `${input.trial ? 'تنتهي' : 'ينتهي'} ${what} نظام ${productName} ${when} (بتاريخ ${input.endsOn}).`,
      'للاستمرار في استخدام النظام دون انقطاع، برجاء التواصل معنا لتجديد الاشتراك قبل هذا التاريخ.',
      '',
      `للدخول إلى حسابكم: ${input.link}`,
      '',
      'فريق AXOR',
    ].join('\n'),
  };
}

export interface ReminderPassOptions {
  now: Date;
  timeZone: string;
  /** Days before the end at which a reminder goes out. */
  leadDays: readonly number[];
  /** The web app's origin, from configuration. */
  webOrigin: string;
  batchSize?: number;
  maxBatches?: number;
  /** A failed send is reported and retried on the next pass; it never stops the pass. */
  onSendError?: (error: unknown, subscriptionId: string) => void;
}

/**
 * One pass: every running subscription of an active company that ends within the largest lead
 * gets the reminder it is due for, once. Order of work per subscription: claim the marker row
 * (unique, so two instances cannot both send), send, and give the claim back if the send failed.
 * Recipients: the company's contact email when it has one, otherwise its active owners.
 * Resolves with the number of reminders sent (subscriptions, not messages).
 */
export async function sendRenewalReminders(
  repository: RenewalRemindersRepository,
  mailer: Mailer,
  options: ReminderPassOptions,
): Promise<number> {
  const leads = [...new Set(options.leadDays)].filter((lead) => Number.isInteger(lead) && lead >= 0);
  if (leads.length === 0) return 0;
  const { now, timeZone } = options;
  const batchSize = options.batchSize ?? 200;
  const maxBatches = options.maxBatches ?? 50;
  const before = startOfDay(dayNumberOf(now, timeZone) + Math.max(...leads) + 1, timeZone);
  // The web app's front door: no deep link is invented here.
  const link = `${options.webOrigin.replace(/\/+$/, '')}/`;

  let sent = 0;
  let after: { at: Date; id: string } | undefined;
  for (let batch = 0; batch < maxBatches; batch += 1) {
    const page = await repository.candidates({
      from: now,
      before,
      limit: batchSize,
      ...(after !== undefined && { after }),
    });
    const candidates: ReminderCandidate[] = page.items;
    const withoutContact = candidates.filter((item) => item.contactEmail === null).map((item) => item.tenantId);
    const owners = await repository.ownerEmails([...new Set(withoutContact)]);

    for (const item of candidates) {
      const daysRemaining = calendarDaysBetween(now, item.periodEnd, timeZone);
      const lead = reminderLeadFor(daysRemaining, leads);
      if (lead === null) continue;
      const recipients = item.contactEmail !== null ? [item.contactEmail] : (owners.get(item.tenantId) ?? []);
      if (recipients.length === 0) continue;
      if (!(await repository.claim(item.subscriptionId, lead, item.periodEnd, now))) continue;
      const content = renderRenewalReminder({
        companyName: item.tenantName,
        productName: item.productName,
        trial: item.status === 'trialing',
        daysRemaining,
        endsOn: localDateString(item.periodEnd, timeZone),
        link,
      });
      try {
        for (const to of recipients) {
          await mailer.send({ to, template: 'renewal_reminder', link, ...content });
        }
        sent += 1;
      } catch (error) {
        await repository.release(item.subscriptionId, lead, item.periodEnd).catch(() => undefined);
        options.onSendError?.(error, item.subscriptionId);
      }
    }
    if (page.next === null) break;
    after = page.next;
  }
  return sent;
}
