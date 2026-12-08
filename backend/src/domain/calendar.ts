// Calendar-day arithmetic in the platform's business time zone (ADR-0047). Pure: no database, no
// clock of its own. Everything stored stays UTC; these functions only answer "which calendar day
// is this instant, for the people who run the platform?" and "when does that day start?".
//
// DST-safe by construction: a day is identified by its calendar date in the zone, never by adding
// 24 hours to an instant. Egypt moves its clocks at midnight, so on the spring-forward day local
// midnight does not exist; `startOfDay` returns the first instant that belongs to the day instead.

export const DEFAULT_PLATFORM_TIME_ZONE = 'Africa/Cairo';

const DAY_MS = 86_400_000;
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterOf(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (formatter === undefined) {
    // Throws RangeError for an unknown zone: the configuration check refuses it at startup.
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      calendar: 'gregory',
      numberingSystem: 'latn',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    formatterOf(timeZone);
    return true;
  } catch {
    return false;
  }
}

export interface CalendarDate {
  year: number;
  /** 1 to 12. */
  month: number;
  day: number;
}

/** The calendar date of an instant in the zone. */
export function calendarDateOf(instant: Date, timeZone: string): CalendarDate {
  let year = 0;
  let month = 0;
  let day = 0;
  for (const part of formatterOf(timeZone).formatToParts(instant)) {
    if (part.type === 'year') year = Number(part.value);
    else if (part.type === 'month') month = Number(part.value);
    else if (part.type === 'day') day = Number(part.value);
  }
  return { year, month, day };
}

/** Days since 1970-01-01 of a calendar date: a plain counter, so subtracting two is exact. */
export function dayNumberOfDate(date: CalendarDate): number {
  return Math.round(Date.UTC(date.year, date.month - 1, date.day) / DAY_MS);
}

/** The day counter of the calendar day an instant falls on, in the zone. */
export function dayNumberOf(instant: Date, timeZone: string): number {
  return dayNumberOfDate(calendarDateOf(instant, timeZone));
}

export function dateOfDayNumber(dayNumber: number): CalendarDate {
  const utc = new Date(dayNumber * DAY_MS);
  return { year: utc.getUTCFullYear(), month: utc.getUTCMonth() + 1, day: utc.getUTCDate() };
}

const pad = (value: number, width: number): string => String(value).padStart(width, '0');

/** `YYYY-MM-DD`. */
export function formatCalendarDate(date: CalendarDate): string {
  return `${pad(date.year, 4)}-${pad(date.month, 2)}-${pad(date.day, 2)}`;
}

/** `YYYY-MM-DD` of the day an instant falls on, in the zone. */
export function localDateString(instant: Date, timeZone: string): string {
  return formatCalendarDate(calendarDateOf(instant, timeZone));
}

/**
 * Whole calendar days from `from` to `to` in the zone: 0 when both fall on the same day, 1 for
 * "tomorrow", negative when `to` is on an earlier day. Never a fraction and never off by one
 * around a DST change, because it subtracts calendar dates, not milliseconds.
 */
export function calendarDaysBetween(from: Date, to: Date, timeZone: string): number {
  return dayNumberOf(to, timeZone) - dayNumberOfFrom(from, timeZone);
}

// `from` is "now" for every row of a list or an export, and asking Intl for its calendar day again
// per row was half of the time spent here (measured in round 6: 449 ms for 50,000 rows, 230 ms
// with this). One remembered answer, keyed by the instant and the zone: nothing to evict, and a
// different instant simply replaces it.
let lastFrom = { time: Number.NaN, timeZone: '', dayNumber: 0 };

function dayNumberOfFrom(from: Date, timeZone: string): number {
  const time = from.getTime();
  if (lastFrom.time !== time || lastFrom.timeZone !== timeZone) {
    lastFrom = { time, timeZone, dayNumber: dayNumberOf(from, timeZone) };
  }
  return lastFrom.dayNumber;
}

/**
 * The first instant that belongs to the given calendar day in the zone. Usually local 00:00; on a
 * day whose midnight is skipped by a clock change it is the instant the clocks jump (01:00 local).
 * Found by bisection over the day counter, so it needs no offset table and no assumption about
 * when a zone changes its clocks.
 */
export function startOfDay(dayNumber: number, timeZone: string): Date {
  // No zone is further than 14 hours from UTC, and one more for a clock change.
  let low = dayNumber * DAY_MS - 15 * 3_600_000; // certainly before the day starts
  let high = dayNumber * DAY_MS + 15 * 3_600_000; // certainly inside (or after the start of) the day
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (dayNumberOf(new Date(middle), timeZone) >= dayNumber) high = middle;
    else low = middle;
  }
  return new Date(high);
}

export interface YearMonth {
  year: number;
  month: number;
}

/** Parses `YYYY-MM-DD` of a real calendar day (years 2000 to 2199); null for anything else. */
export function parseCalendarDate(text: string): CalendarDate | null {
  const match = /^(2[01]\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.exec(text);
  if (match === null) return null;
  const date = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  // 31 April and 30 February do not exist: the round trip through the day counter changes them.
  return formatCalendarDate(dateOfDayNumber(dayNumberOfDate(date))) === text ? date : null;
}

/** Parses `YYYY-MM` (years 2000 to 2199); null for anything else. */
export function parseYearMonth(text: string): YearMonth | null {
  const match = /^(2[01]\d{2})-(0[1-9]|1[0-2])$/.exec(text);
  if (match === null) return null;
  return { year: Number(match[1]), month: Number(match[2]) };
}

export function yearMonthOf(instant: Date, timeZone: string): YearMonth {
  const { year, month } = calendarDateOf(instant, timeZone);
  return { year, month };
}

export function formatYearMonth(value: YearMonth): string {
  return `${pad(value.year, 4)}-${pad(value.month, 2)}`;
}

export interface MonthRange {
  /** Day counter of the first day of the month. */
  firstDay: number;
  /** How many days the month has. */
  days: number;
  /** First instant of the month in the zone (inclusive). */
  start: Date;
  /** First instant of the next month (exclusive). */
  end: Date;
}

/** The boundaries of a calendar month in the zone. */
export function monthRange(value: YearMonth, timeZone: string): MonthRange {
  const firstDay = dayNumberOfDate({ year: value.year, month: value.month, day: 1 });
  const next =
    value.month === 12
      ? { year: value.year + 1, month: 1, day: 1 }
      : { year: value.year, month: value.month + 1, day: 1 };
  const nextFirstDay = dayNumberOfDate(next);
  return {
    firstDay,
    days: nextFirstDay - firstDay,
    start: startOfDay(firstDay, timeZone),
    end: startOfDay(nextFirstDay, timeZone),
  };
}
