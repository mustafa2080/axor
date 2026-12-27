import { z } from 'zod';
import { AppError } from './errors.js';

export interface ValidationIssue {
  path: string;
  message: string;
}

/**
 * Validates untrusted input (body, query, params) against a Zod schema and returns the typed,
 * parsed value. Throws a 400 VALIDATION_ERROR listing only field paths and messages (never the
 * submitted values). Server-side validation is mandatory even if the frontend validates too.
 */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const issues: ValidationIssue[] = result.error.issues.map((issue) => ({
      path: issue.path.map(String).join('.'),
      message: issue.message,
    }));
    throw new AppError(400, 'VALIDATION_ERROR', 'Request validation failed', issues);
  }
  return result.data;
}

/**
 * A whole number sent in a query string (`limit`, `offset`). Query values are text, and
 * `z.coerce.number()` turns an EMPTY value into 0 (`Number('') === 0`), so `?offset=` used to pass
 * as "offset 0" while `?limit=` failed: an empty value was silently read as a number. Here only
 * plain digits are a number; an empty value, spaces, `1e2`, `0x10` or a repeated parameter are a
 * 400, and a parameter that is not sent at all gets the default.
 */
export function intParam(options: { min: number; max: number; default: number }) {
  return z
    .string()
    .regex(/^\d{1,9}$/, 'Must be a whole number')
    .transform(Number)
    .pipe(z.number().int().min(options.min).max(options.max))
    .default(options.default);
}

// Spaces, separators, control and invisible "format" characters (zero-width space, direction
// marks, BOM...). `String.trim()` removes only some of them.
const INVISIBLE = /[\p{White_Space}\p{Cc}\p{Cf}\p{Zs}\p{Zl}\p{Zp}\u115F\u1160\u3164\uFFA0]/gu;

/**
 * True when the text shows nothing on screen: empty, or only spaces and invisible characters.
 * Such a value is "no value" wearing a disguise: stored as it is, a name would render as a blank
 * where the interface expects either text or null.
 */
export function isBlank(text: string): boolean {
  return text.replace(INVISIBLE, '') === '';
}

/** One meaning for "nothing": text that shows nothing becomes null instead of an empty string. */
export function nullIfBlank(text: string | null | undefined): string | null {
  return text === null || text === undefined || isBlank(text) ? null : text;
}

// Control characters have no place in one line of text; a message may contain line breaks.
const CONTROL = /\p{Cc}/u;
const CONTROL_EXCEPT_NEWLINE = /[^\P{Cc}\n\r]/u;

/** Required text a person wrote: trimmed, `min` to `max` characters, visible, no control characters. */
export function requiredText(options: { min: number; max: number; multiline?: boolean }) {
  return z
    .string()
    .trim()
    .min(options.min)
    .max(options.max)
    .refine((value) => !(options.multiline === true ? CONTROL_EXCEPT_NEWLINE : CONTROL).test(value), 'Must not contain control characters')
    // Zero-width characters pass `min` and would store something that shows nothing.
    .refine((value) => !isBlank(value), 'Required');
}
