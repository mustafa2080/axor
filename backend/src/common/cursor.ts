import { AppError } from './errors.js';

// Keyset cursors (ADR-0042): the position of the last row of a page, handed back by the client to
// get the next one. Opaque to the client (base64url of a small JSON), validated on the way in: a
// cursor is request input like any other and never trusted.

export interface TimeCursor {
  /** The sort timestamp of the last row. */
  at: Date;
  /** Its id, the tie-break that keeps the order total. */
  id: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export function encodeTimeCursor(cursor: TimeCursor): string {
  return Buffer.from(JSON.stringify({ t: cursor.at.toISOString(), i: cursor.id }), 'utf8').toString('base64url');
}

const invalid = () =>
  new AppError(400, 'VALIDATION_ERROR', 'Request validation failed', [
    { path: 'cursor', message: 'Invalid cursor' },
  ]);

/** Throws the usual 400 for anything that is not a cursor this server produced. */
export function decodeTimeCursor(text: string): TimeCursor {
  if (text.length > 200 || !/^[A-Za-z0-9_-]+$/.test(text)) throw invalid();
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
  } catch {
    throw invalid();
  }
  if (parsed === null || typeof parsed !== 'object') throw invalid();
  const { t, i } = parsed as { t?: unknown; i?: unknown };
  if (typeof t !== 'string' || typeof i !== 'string' || !ISO.test(t) || !UUID.test(i)) throw invalid();
  const at = new Date(t);
  if (Number.isNaN(at.getTime())) throw invalid();
  return { at, id: i.toLowerCase() };
}

/**
 * The position in a list that can be sorted more than one way, where the sort value may be
 * missing (rows without one come last). The cursor names the sort it belongs to: a cursor taken
 * under one sort is refused under another instead of silently skipping rows.
 */
export interface SortCursor {
  /** The sort value of the last row; null when that row has none. */
  at: Date | null;
  id: string;
}

const SORT_NAME = /^[a-z]{1,20}$/;

export function encodeSortCursor(sort: string, cursor: SortCursor): string {
  return Buffer.from(
    JSON.stringify({ s: sort, t: cursor.at === null ? null : cursor.at.toISOString(), i: cursor.id }),
    'utf8',
  ).toString('base64url');
}

/** Throws the usual 400 for anything that is not a cursor this server produced for `sort`. */
export function decodeSortCursor(text: string, sort: string): SortCursor {
  if (text.length > 240 || !/^[A-Za-z0-9_-]+$/.test(text)) throw invalid();
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
  } catch {
    throw invalid();
  }
  if (parsed === null || typeof parsed !== 'object') throw invalid();
  const { s, t, i } = parsed as { s?: unknown; t?: unknown; i?: unknown };
  if (typeof s !== 'string' || !SORT_NAME.test(s) || s !== sort) throw invalid();
  if (typeof i !== 'string' || !UUID.test(i)) throw invalid();
  if (t === null) return { at: null, id: i.toLowerCase() };
  if (typeof t !== 'string' || !ISO.test(t)) throw invalid();
  const at = new Date(t);
  if (Number.isNaN(at.getTime())) throw invalid();
  return { at, id: i.toLowerCase() };
}
