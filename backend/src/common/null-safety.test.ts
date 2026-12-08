import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { mustExist } from '../database/repositories/catalog-admin.repository.js';
import { AppError } from './errors.js';
import { userAgentOf } from './request.js';
import { intParam, isBlank, nullIfBlank, parseInput } from './validation.js';

// Null-safety review 2026-11-29 (docs/review/2026-11-29-null-safety.md): one meaning for
// "no value" at the edges of the API. Each block is the regression test of one finding.

describe('intParam: a query number is digits or it is absent (N-2)', () => {
  const query = z.strictObject({
    limit: intParam({ min: 1, max: 100, default: 50 }),
    offset: intParam({ min: 0, max: 100_000, default: 0 }),
  });

  it('uses the default only when the parameter is not sent at all', () => {
    expect(parseInput(query, {})).toEqual({ limit: 50, offset: 0 });
    expect(parseInput(query, { limit: '7', offset: '20' })).toEqual({ limit: 7, offset: 20 });
    expect(parseInput(query, { offset: '0' })).toEqual({ limit: 50, offset: 0 });
  });

  it.each([
    ['an empty value', { offset: '' }],
    ['spaces', { offset: ' ' }],
    ['the word null', { offset: 'null' }],
    ['the word undefined', { limit: 'undefined' }],
    ['an exponent', { limit: '1e1' }],
    ['hexadecimal', { offset: '0x10' }],
    ['a sign', { offset: '-1' }],
    ['a decimal', { limit: '1.5' }],
    ['a repeated parameter', { limit: ['5', '6'] }],
    ['a value below the minimum', { limit: '0' }],
    ['a value above the maximum', { limit: '101' }],
    ['a huge number', { offset: '99999999999999999999' }],
  ])('refuses %s instead of reading it as a number', (_label, input) => {
    const error = (() => {
      try {
        parseInput(query, input);
        return undefined;
      } catch (thrown) {
        return thrown;
      }
    })();
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).statusCode).toBe(400);
    expect((error as AppError).code).toBe('VALIDATION_ERROR');
  });
});

describe('isBlank / nullIfBlank: text that shows nothing is no value (N-4)', () => {
  it.each([
    ['empty', ''],
    ['spaces', '   '],
    ['a tab and a line break', '\t\n'],
    ['a no-break space', '\u00a0'],
    ['a zero-width space', '\u200b'],
    ['direction marks', '\u200e\u200f'],
    ['a zero-width joiner and a BOM', '\u200d\ufeff'],
    ['a Hangul filler', '\u3164'],
    ['a mix', ' \u200b\u00a0\u200f '],
  ])('treats %s as blank', (_label, text) => {
    expect(isBlank(text)).toBe(true);
    expect(nullIfBlank(text)).toBeNull();
  });

  it('keeps real text exactly as it is, including Arabic and inner invisible characters', () => {
    expect(isBlank('a')).toBe(false);
    expect(nullIfBlank('منى السيد')).toBe('منى السيد');
    expect(nullIfBlank('0')).toBe('0');
    expect(nullIfBlank('می\u200cخواهم')).toBe('می\u200cخواهم');
  });

  it('maps null and undefined to null', () => {
    expect(nullIfBlank(null)).toBeNull();
    expect(nullIfBlank(undefined)).toBeNull();
  });
});

describe('userAgentOf: an empty header is no user agent (N-3)', () => {
  it('returns null when the header is missing, empty, blank or repeated', () => {
    expect(userAgentOf({})).toBeNull();
    expect(userAgentOf({ 'user-agent': undefined })).toBeNull();
    expect(userAgentOf({ 'user-agent': '' })).toBeNull();
    expect(userAgentOf({ 'user-agent': '   ' })).toBeNull();
    expect(userAgentOf({ 'user-agent': '\u200b' })).toBeNull();
    expect(userAgentOf({ 'user-agent': ['a', 'b'] })).toBeNull();
  });

  it('returns a real user agent trimmed', () => {
    expect(userAgentOf({ 'user-agent': ' Mozilla/5.0 ' })).toBe('Mozilla/5.0');
  });
});

describe('mustExist: a missing row is a 404, never a cast (N-5)', () => {
  it('returns the value when there is one, including falsy values that are not "missing"', () => {
    const row = { id: 'x' };
    expect(mustExist(row, 'Plan')).toBe(row);
    expect(mustExist(0, 'Count')).toBe(0);
    expect(mustExist('', 'Text')).toBe('');
  });

  it.each([null, undefined])('throws NOT_FOUND for %s', (missing) => {
    const error = (() => {
      try {
        mustExist(missing, 'Plan');
        return undefined;
      } catch (thrown) {
        return thrown;
      }
    })();
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).statusCode).toBe(404);
    expect((error as AppError).message).toBe('Plan not found');
  });
});
