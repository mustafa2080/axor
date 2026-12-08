// CSV for spreadsheet programs (ADR-0049).
//  - UTF-8 with a byte-order mark, so Excel opens Arabic text correctly instead of guessing a
//    legacy code page.
//  - CRLF line ends and RFC 4180 quoting.
//  - Formula injection: a cell that starts with = + - @ (or a tab / carriage return, which Excel
//    strips before looking) would be run as a formula when the file is opened. Such a cell gets a
//    leading apostrophe, which spreadsheet programs show as text. Company names and contact
//    details are typed by the companies themselves, so this is input from outside.
//  - The same signs in their full-width form (U+FF1D and friends) and after leading spaces are
//    treated alike: some spreadsheet programs fold them to the ASCII sign or trim the cell first.
//  - A program that reads `;` or a tab as the column separator (Excel does, depending on the
//    regional settings of the machine) starts a NEW cell after one, in the middle of ours. A
//    formula sign right after a `;` or a tab therefore gets the apostrophe too (R6-S01).
//  - A file is streamed as BYTES in large pieces, never as one string per line (R6-S12, see
//    `csvStream`).

import { Readable } from 'node:stream';

export const CSV_BOM = '\uFEFF';
export const CSV_CONTENT_TYPE = 'text/csv; charset=utf-8';

export type CsvValue = string | number | boolean | Date | null | undefined;

const SIGNS = '=+\\-@\\uFF1D\\uFF0B\\uFF0D\\uFF20';
const FORMULA_START = new RegExp(`^[\\t\\r\\n]|^\\s*[${SIGNS}]`);
const AFTER_SEPARATOR = new RegExp(`([;\\t][ \\u00A0]*)(?=[${SIGNS}])`, 'g');

export function csvCell(value: CsvValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString();
  const inner = value.replace(AFTER_SEPARATOR, "$1'");
  const safe = FORMULA_START.test(inner) ? `'${inner}` : inner;
  return /[",\r\n]/.test(safe) || safe !== safe.trim() ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function csvLine(values: readonly CsvValue[]): string {
  return `${values.map(csvCell).join(',')}\r\n`;
}

/**
 * Characters gathered before a piece of the file is handed to the response. One write per piece
 * instead of one per line: about 50 writes a megabyte instead of 2,500.
 */
export const CSV_CHUNK_CHARS = 32_768;

/**
 * The whole file as a stream of UTF-8 `Buffer`s: byte-order mark, header line, then one line per
 * row, read from `rows` only as fast as the client takes them (memory stays flat).
 *
 * Buffers on purpose, never strings (R6-S12). Node's HTTP response counts what it holds in BYTES
 * and its socket counts a string in CHARACTERS (measured on Node 24.22: `_http_outgoing` against
 * `net`). Arabic text is two bytes a character, so the response could decide "full, wait for
 * 'drain'" while the socket decided "not full, no 'drain' needed"; when the client was reading
 * slowly at that moment the 'drain' never came and the download hung forever with status 200
 * already sent. A Buffer has one length, so both sides agree.
 *
 * Ending early: when the consumer destroys the stream (the client went away) the generator is
 * closed, which closes `rows` in turn, so a source that reads in batches stops after the batch it
 * is in. When `rows` throws, the stream is destroyed with that error and whoever pipes it must end
 * the response (Fastify destroys the socket and logs).
 */
export function csvStream(header: readonly CsvValue[], rows: AsyncIterable<readonly CsvValue[]>): Readable {
  async function* pieces(): AsyncGenerator<Buffer> {
    let pending = CSV_BOM + csvLine(header);
    for await (const row of rows) {
      pending += csvLine(row);
      if (pending.length >= CSV_CHUNK_CHARS) {
        yield Buffer.from(pending, 'utf8');
        pending = '';
      }
    }
    if (pending !== '') yield Buffer.from(pending, 'utf8');
  }
  return Readable.from(pieces());
}
