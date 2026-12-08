import { describe, expect, it } from 'vitest';
import {
  calendarDateOf,
  calendarDaysBetween,
  dateOfDayNumber,
  dayNumberOf,
  dayNumberOfDate,
  formatYearMonth,
  isValidTimeZone,
  localDateString,
  monthRange,
  parseYearMonth,
  startOfDay,
  yearMonthOf,
} from './calendar.js';

// Calendar days in the platform time zone (ADR-0047). Egypt has DST: in 2026 the clocks go
// forward at midnight starting Friday 24 April (00:00 becomes 01:00, so that day has 23 hours and
// NO local midnight) and back at midnight ending Thursday 29 October (that day has 25 hours).
const CAIRO = 'Africa/Cairo';
const utc = (text: string) => new Date(`${text}Z`);

describe('calendar days in a time zone', () => {
  it('knows a real zone from a made-up one', () => {
    expect(isValidTimeZone(CAIRO)).toBe(true);
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
  });

  it('this runtime knows that Egypt observes DST (the tests below depend on it)', () => {
    // 12:00 UTC is 14:00 in winter (UTC+2) and 15:00 in summer (UTC+3).
    const hour = (instant: Date) =>
      new Intl.DateTimeFormat('en-GB', { timeZone: CAIRO, hour: '2-digit', hourCycle: 'h23' }).format(instant);
    expect(hour(utc('2026-01-15T12:00:00'))).toBe('14');
    expect(hour(utc('2026-07-15T12:00:00'))).toBe('15');
  });

  it('gives the local calendar date, not the UTC one', () => {
    // 22:30 UTC on 31 Dec is already 00:30 on 1 Jan in Cairo.
    expect(calendarDateOf(utc('2026-12-31T22:30:00'), CAIRO)).toEqual({ year: 2027, month: 1, day: 1 });
    expect(localDateString(utc('2026-12-31T21:59:59'), CAIRO)).toBe('2026-12-31');
    expect(localDateString(utc('2026-12-31T22:30:00'), 'UTC')).toBe('2026-12-31');
  });

  it('counts whole calendar days, whatever the time of day', () => {
    const lateEvening = utc('2026-03-10T21:30:00'); // 23:30 in Cairo, 10 March
    const justAfterMidnight = utc('2026-03-10T22:05:00'); // 00:05 in Cairo, 11 March
    expect(calendarDaysBetween(lateEvening, justAfterMidnight, CAIRO)).toBe(1);
    expect(calendarDaysBetween(justAfterMidnight, lateEvening, CAIRO)).toBe(-1);
    expect(calendarDaysBetween(lateEvening, lateEvening, CAIRO)).toBe(0);
    // Same two instants are the same day in UTC.
    expect(calendarDaysBetween(lateEvening, justAfterMidnight, 'UTC')).toBe(0);
  });

  it('is not off by one across the spring-forward day (23 hours long)', () => {
    const before = utc('2026-04-23T10:00:00'); // Thursday noon
    const after = utc('2026-04-25T10:00:00'); // Saturday, 47 real hours later
    expect(calendarDaysBetween(before, after, CAIRO)).toBe(2);
    // 23:30 local on the 23rd to 01:10 local on the 24th (00:00-01:00 does not exist): 40 minutes.
    expect(calendarDaysBetween(utc('2026-04-23T21:30:00'), utc('2026-04-23T22:10:00'), CAIRO)).toBe(1);
  });

  it('is not off by one across the fall-back day (25 hours long)', () => {
    // 29 October 2026 lasts 25 hours in Cairo: 24.5 hours after its start is still the 29th.
    const start = startOfDay(dayNumberOfDate({ year: 2026, month: 10, day: 29 }), CAIRO);
    const late = new Date(start.getTime() + 24.5 * 3_600_000);
    expect(calendarDaysBetween(start, late, CAIRO)).toBe(0);
    expect(calendarDaysBetween(start, new Date(start.getTime() + 25 * 3_600_000), CAIRO)).toBe(1);
  });

  it('finds the first instant of a day, also when local midnight does not exist', () => {
    const day = (year: number, month: number, d: number) => dayNumberOfDate({ year, month, day: d });
    // Winter: UTC+2, so the day starts at 22:00 UTC the evening before.
    expect(startOfDay(day(2026, 1, 15), CAIRO).toISOString()).toBe('2026-01-14T22:00:00.000Z');
    // Summer: UTC+3.
    expect(startOfDay(day(2026, 7, 15), CAIRO).toISOString()).toBe('2026-07-14T21:00:00.000Z');
    // Spring forward: 24 April starts when the clocks jump from 00:00 to 01:00, which is 22:00 UTC.
    const spring = startOfDay(day(2026, 4, 24), CAIRO);
    expect(spring.toISOString()).toBe('2026-04-23T22:00:00.000Z');
    expect(localDateString(spring, CAIRO)).toBe('2026-04-24');
    expect(localDateString(new Date(spring.getTime() - 1), CAIRO)).toBe('2026-04-23');
    // The day after is 23 hours later.
    expect(startOfDay(day(2026, 4, 25), CAIRO).getTime() - spring.getTime()).toBe(23 * 3_600_000);
    // Fall back: 29 October is 25 hours long.
    const fall = startOfDay(day(2026, 10, 29), CAIRO);
    expect(startOfDay(day(2026, 10, 30), CAIRO).getTime() - fall.getTime()).toBe(25 * 3_600_000);
    // UTC has no surprises.
    expect(startOfDay(day(2026, 4, 24), 'UTC').toISOString()).toBe('2026-04-24T00:00:00.000Z');
  });

  it('every instant of a day maps back to that day, for every day of a DST year', () => {
    const first = dayNumberOfDate({ year: 2026, month: 1, day: 1 });
    for (let offset = 0; offset < 365; offset += 1) {
      const start = startOfDay(first + offset, CAIRO);
      const next = startOfDay(first + offset + 1, CAIRO);
      expect(dayNumberOf(start, CAIRO)).toBe(first + offset);
      expect(dayNumberOf(new Date(start.getTime() - 1), CAIRO)).toBe(first + offset - 1);
      expect(dayNumberOf(new Date(next.getTime() - 1), CAIRO)).toBe(first + offset);
      const hours = (next.getTime() - start.getTime()) / 3_600_000;
      expect([23, 24, 25]).toContain(hours);
    }
  });

  it('round-trips day numbers and dates', () => {
    const date = { year: 2028, month: 2, day: 29 };
    expect(dateOfDayNumber(dayNumberOfDate(date))).toEqual(date);
    expect(dayNumberOfDate({ year: 1970, month: 1, day: 1 })).toBe(0);
  });

  it('parses YYYY-MM strictly', () => {
    expect(parseYearMonth('2026-04')).toEqual({ year: 2026, month: 4 });
    expect(formatYearMonth({ year: 2026, month: 4 })).toBe('2026-04');
    for (const bad of ['', '2026-4', '2026-13', '2026-00', '26-04', '2026-04-01', '1999-12', '2200-01', ' 2026-04', 'null']) {
      expect(parseYearMonth(bad), bad).toBeNull();
    }
    expect(yearMonthOf(utc('2026-04-30T21:30:00'), CAIRO)).toEqual({ year: 2026, month: 5 });
  });

  it('gives month boundaries in the zone, including the months with a clock change', () => {
    const april = monthRange({ year: 2026, month: 4 }, CAIRO);
    expect(april.days).toBe(30);
    expect(april.start.toISOString()).toBe('2026-03-31T22:00:00.000Z');
    // May starts in summer time (UTC+3).
    expect(april.end.toISOString()).toBe('2026-04-30T21:00:00.000Z');
    const december = monthRange({ year: 2026, month: 12 }, CAIRO);
    expect(december.days).toBe(31);
    expect(december.end.toISOString()).toBe('2026-12-31T22:00:00.000Z');
    expect(monthRange({ year: 2028, month: 2 }, CAIRO).days).toBe(29);
  });
});

describe('calendarDaysBetween remembers the day of `from` (round 6)', () => {
  it('gives the same answers as the day counters, whatever order the calls come in', () => {
    const zones = ['Africa/Cairo', 'UTC', 'Pacific/Kiritimati'];
    const instants = [
      new Date('2026-04-23T21:59:59.999Z'),
      new Date('2026-04-23T22:00:00.000Z'),
      new Date('2026-10-29T20:59:59.999Z'),
      new Date('2026-12-31T23:30:00.000Z'),
    ];
    // Same `from` repeated (the list case), then a different `from`, then a different zone, and back.
    for (let round = 0; round < 2; round += 1) {
      for (const timeZone of zones) {
        for (const from of instants) {
          for (const to of instants) {
            expect(calendarDaysBetween(from, to, timeZone)).toBe(dayNumberOf(to, timeZone) - dayNumberOf(from, timeZone));
          }
        }
      }
    }
  });

  it('does not confuse two Date objects of the same instant, or one Date that was changed', () => {
    const from = new Date('2026-06-01T12:00:00.000Z');
    const to = new Date('2026-06-11T12:00:00.000Z');
    expect(calendarDaysBetween(from, to, 'Africa/Cairo')).toBe(10);
    expect(calendarDaysBetween(new Date(from.getTime()), to, 'Africa/Cairo')).toBe(10);
    from.setUTCDate(3);
    expect(calendarDaysBetween(from, to, 'Africa/Cairo')).toBe(8);
  });
});
