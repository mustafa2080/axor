import { describe, expect, it } from 'vitest';
import { CSV_BOM, csvCell, csvLine } from './csv.js';

describe('CSV cells (ADR-0049)', () => {
  it('starts files with a UTF-8 byte-order mark', () => {
    expect(Buffer.from(CSV_BOM, 'utf8')).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
  });

  it('writes nothing for a missing value, never the words null, undefined or NaN', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(Number.NaN)).toBe('');
    expect(csvCell(Number.POSITIVE_INFINITY)).toBe('');
    expect(csvCell(new Date('nope'))).toBe('');
    expect(csvLine([null, undefined, 'x'])).toBe(',,x\r\n');
  });

  it('writes numbers, booleans and dates plainly', () => {
    expect(csvCell(0)).toBe('0');
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell(true)).toBe('true');
    expect(csvCell(new Date('2026-12-01T08:00:00.000Z'))).toBe('2026-12-01T08:00:00.000Z');
  });

  it('quotes commas, quotes, line breaks and outer spaces', () => {
    expect(csvCell('شركة النور')).toBe('شركة النور');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line1\nline2')).toBe('"line1\nline2"');
    expect(csvCell(' padded ')).toBe('" padded "');
  });

  it.each(['=1+1', '+1', '-1', '@SUM(A1)', '\t=1', '\r=1', '=HYPERLINK("http://x","y")'])(
    'neutralises a cell that would run as a formula: %j',
    (text) => {
      const cell = csvCell(text);
      const unquoted = cell.startsWith('"') ? cell.slice(1) : cell;
      expect(unquoted.startsWith("'")).toBe(true);
    },
  );

  it('leaves ordinary text that merely contains those characters alone', () => {
    expect(csvCell('a=b')).toBe('a=b');
    expect(csvCell('user@example.com')).toBe('user@example.com');
    expect(csvCell('010-555')).toBe('010-555');
  });

  it('a negative NUMBER stays a number: only text is treated as a possible formula', () => {
    expect(csvLine([-3, '-3'])).toBe("-3,'-3\r\n");
  });
});
