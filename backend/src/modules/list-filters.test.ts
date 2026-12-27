import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AppError } from '../common/errors.js';
import { parseInput } from '../common/validation.js';
import { dayRange, instantsOf, searchText, sent } from './list-filters.js';

const schema = z.strictObject({ q: searchText, ...dayRange });
const refused = (input: unknown) => {
  try {
    instantsOf(parseInput(schema, input), 'Africa/Cairo');
  } catch (error) {
    return error instanceof AppError && error.statusCode === 400;
  }
  return false;
};

describe('the filters shared by every list', () => {
  it('takes plain text and trims it', () => {
    expect(parseInput(schema, { q: '  النيل  ' })).toEqual({ q: 'النيل' });
  });

  it.each([
    ['blank text', { q: '   ' }],
    ['101 characters', { q: 'a'.repeat(101) }],
    ['a control character', { q: 'a\u0000b' }],
    ['the same parameter twice', { q: ['a', 'b'] }],
    ['a day that does not exist', { from: '2026-02-30' }],
    ['a time in a day', { from: '2026-02-03T00:00:00Z' }],
    ['a range that ends before it starts', { from: '2026-03-02', to: '2026-03-01' }],
    ['an unknown filter', { tenant: 'x' }],
  ])('refuses %s', (_name, input) => {
    expect(refused(input)).toBe(true);
  });

  it('reads days in the platform time zone, both ends included', () => {
    // Cairo is UTC+2 in January and UTC+3 in July.
    expect(instantsOf({ from: '2026-01-10', to: '2026-01-10' }, 'Africa/Cairo')).toEqual({
      since: new Date('2026-01-09T22:00:00.000Z'),
      until: new Date('2026-01-10T22:00:00.000Z'),
    });
    expect(instantsOf({ to: '2026-07-10' }, 'Africa/Cairo')).toEqual({ until: new Date('2026-07-10T21:00:00.000Z') });
    expect(instantsOf({}, 'Africa/Cairo')).toEqual({});
  });

  it('passes on only the filters that were sent', () => {
    expect(sent({ status: 'open', kind: undefined, search: undefined })).toEqual({ status: 'open' });
  });
});
