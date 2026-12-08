import { z } from 'zod';
import { isBlank } from '../../common/validation.js';

// Request fields for a company's contact details (ADR-0049), shared by the company's own profile
// route and the staff route. One meaning for "nothing": null. A field that is sent as null, as an
// empty string or as text that shows nothing is stored as NULL; a field that is not sent at all
// is left as it is.

// Arabic-Indic (U+0660..) and Eastern Arabic-Indic (U+06F0..) digits: what an Arabic keyboard
// types. Phone and registration numbers are stored with ASCII digits so they compare and search.
const toAsciiDigits = (text: string): string =>
  text.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (digit) => String(digit.charCodeAt(0) & 0xf));

// Control characters (tabs, line breaks, NUL...) have no place in a one-line field.
const CONTROL = /\p{Cc}/u;
// The same, but a multi-line note may contain line breaks.
const CONTROL_EXCEPT_NEWLINE = /[^\P{Cc}\n\r]/u;

function optionalText(
  max: number,
  options: { normalize?: (text: string) => string; pattern?: RegExp; message?: string; multiline?: boolean } = {},
) {
  return z
    .union([z.null(), z.string().max(max * 4)])
    .transform((value, ctx): string | null => {
      if (value === null || isBlank(value)) return null;
      const text = (options.normalize ?? ((raw: string) => raw))(value.trim());
      if ([...text].length > max || text.length > max) {
        ctx.addIssue({ code: 'custom', message: `Must be at most ${max} characters` });
        return z.NEVER;
      }
      if ((options.multiline === true ? CONTROL_EXCEPT_NEWLINE : CONTROL).test(text)) {
        ctx.addIssue({ code: 'custom', message: 'Must not contain control characters' });
        return z.NEVER;
      }
      if (options.pattern !== undefined && !options.pattern.test(text)) {
        ctx.addIssue({ code: 'custom', message: options.message ?? 'Invalid format' });
        return z.NEVER;
      }
      return text;
    })
    .optional();
}

export const contactFields = {
  /**
   * Stored lowercase. ONE plain address (R6-S04): renewal reminders are sent to it (ADR-0051), so
   * nothing a mail program reads as a list or a display name may pass: no comma, semicolon, colon,
   * angle bracket, quote, bracket or backslash. Letters of any script are allowed on both sides.
   */
  email: optionalText(320, {
    normalize: (text) => text.toLowerCase(),
    pattern: /^[\p{L}\p{N}!#$%&'*+/=?^_`{|}~-]+(?:\.[\p{L}\p{N}!#$%&'*+/=?^_`{|}~-]+)*@[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?(?:\.[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?)+$/u,
    message: 'Invalid email address',
  }),
  /** Stored as digits with an optional leading +: spaces, dashes, dots and brackets are dropped. */
  phone: optionalText(32, {
    normalize: (text) => toAsciiDigits(text).replace(/[\s\-.()]/g, ''),
    pattern: /^\+?\d{7,15}$/,
    message: 'Invalid phone number: 7 to 15 digits, with an optional leading +',
  }),
  city: optionalText(100),
  address: optionalText(300),
  /** Letters, digits, dash, slash and single spaces; Arabic-Indic digits become ASCII. */
  commercialRegistrationNo: optionalText(50, {
    normalize: (text) => toAsciiDigits(text).replace(/\s+/g, ' '),
    pattern: /^[\p{L}\p{N}][\p{L}\p{N}\-/ ]*$/u,
    message: 'Invalid commercial registration number',
  }),
} as const;

export const staffNoteField = optionalText(2000, { multiline: true });

/** Drops the fields that were not sent, so the repository sees only what should change. */
export function sentFields<T extends Record<string, unknown>>(input: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
}
