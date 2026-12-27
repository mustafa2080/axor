import { z } from 'zod';
import { AppError } from '../common/errors.js';
import { parseCalendarDate, dayNumberOfDate, startOfDay } from '../domain/calendar.js';

// The filters every list route shares, so a search box or a date range means the same thing (and is
// refused for the same reasons) on every screen.

/** Text typed in a search box: 1 to 100 visible characters on one line. */
export const searchText = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine((value) => !/\p{Cc}/u.test(value), 'Must not contain control characters')
  .optional();

const day = z
  .string()
  .refine((value) => parseCalendarDate(value) !== null, 'Must be a real day, YYYY-MM-DD')
  .optional();

/** `from` and `to`: whole calendar days in the platform time zone, both included. */
export const dayRange = { from: day, to: day };

/** The instants a day range covers: at or after `since`, before `until`. */
export function instantsOf(range: { from?: string | undefined; to?: string | undefined }, timeZone: string): { since?: Date; until?: Date } {
  const numberOf = (text: string | undefined) => {
    const date = text === undefined ? null : parseCalendarDate(text);
    return date === null ? undefined : dayNumberOfDate(date);
  };
  const from = numberOf(range.from);
  const to = numberOf(range.to);
  if (from !== undefined && to !== undefined && from > to) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Request validation failed', [{ path: 'to', message: 'Must not be before `from`' }]);
  }
  return {
    ...(from !== undefined && { since: startOfDay(from, timeZone) }),
    ...(to !== undefined && { until: startOfDay(to + 1, timeZone) }),
  };
}

/** Drops the filters that were not sent: the repositories take only the ones that apply. */
export function sent<T extends Record<string, unknown>>(filters: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
}
