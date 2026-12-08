import { describe, expect, it } from 'vitest';
import { decodeSortCursor, decodeTimeCursor, encodeSortCursor, encodeTimeCursor } from './cursor.js';
import { AppError } from './errors.js';

describe('keyset cursors', () => {
  it('round-trips a position', () => {
    const cursor = { at: new Date('2026-12-01T08:00:00.123Z'), id: '0190a0b0-0000-7000-8000-00000000abcd' };
    expect(decodeTimeCursor(encodeTimeCursor(cursor))).toEqual(cursor);
  });

  it.each([
    '',
    'null',
    'undefined',
    '%%%',
    Buffer.from('not json').toString('base64url'),
    Buffer.from('null').toString('base64url'),
    Buffer.from('{}').toString('base64url'),
    Buffer.from(JSON.stringify({ t: 'yesterday', i: '0190a0b0-0000-7000-8000-00000000abcd' })).toString('base64url'),
    Buffer.from(JSON.stringify({ t: '2026-12-01T08:00:00.123Z', i: "' OR 1=1 --" })).toString('base64url'),
    Buffer.from(JSON.stringify({ t: '2026-13-41T08:00:00.123Z', i: '0190a0b0-0000-7000-8000-00000000abcd' })).toString('base64url'),
    'a'.repeat(201),
  ])('refuses %j with the usual validation error', (text) => {
    let error: unknown;
    try {
      decodeTimeCursor(text);
    } catch (thrown) {
      error = thrown;
    }
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).statusCode).toBe(400);
    expect((error as AppError).code).toBe('VALIDATION_ERROR');
  });
});

describe('cursors of a list with more than one sort', () => {
  const id = '0190a0b0-0000-7000-8000-00000000abcd';
  const refused = (text: string, sort: string): boolean => {
    try {
      decodeSortCursor(text, sort);
      return false;
    } catch (error) {
      return error instanceof AppError && error.statusCode === 400 && error.code === 'VALIDATION_ERROR';
    }
  };

  it('round-trips a position with a sort value and one without', () => {
    const dated = { at: new Date('2026-12-01T08:00:00.123Z'), id };
    expect(decodeSortCursor(encodeSortCursor('renewal', dated), 'renewal')).toEqual(dated);
    expect(decodeSortCursor(encodeSortCursor('renewal', { at: null, id }), 'renewal')).toEqual({ at: null, id });
  });

  it('refuses a cursor taken under another sort', () => {
    expect(refused(encodeSortCursor('created', { at: new Date(0), id }), 'renewal')).toBe(true);
    expect(refused(encodeSortCursor('renewal', { at: null, id }), 'created')).toBe(true);
  });

  it('refuses a time cursor, junk and injected text', () => {
    const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    for (const text of [
      '',
      '%%%',
      encodeTimeCursor({ at: new Date(0), id }),
      b64(null),
      b64({ s: 'created', t: 'yesterday', i: id }),
      b64({ s: 'created', t: undefined, i: id }),
      b64({ s: 'created', t: 5, i: id }),
      b64({ s: 'created', t: null, i: "' OR 1=1 --" }),
      b64({ s: 'created; drop', t: null, i: id }),
      'a'.repeat(241),
    ]) {
      expect(refused(text, 'created'), text).toBe(true);
    }
  });
});
