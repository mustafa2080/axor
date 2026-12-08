export const PASSWORD_MIN_LENGTH = 12;
/** Upper bound so a huge "password" cannot be used to burn CPU/memory in the hasher. */
export const PASSWORD_MAX_LENGTH = 128;

export type PasswordIssue = 'too_short' | 'too_long' | 'too_common' | 'contains_email';

// Small built-in blocklist of the most abused passwords (all >= 12 chars so length alone would pass them).
// A breached-password check (HIBP k-anonymity) can be added later without changing callers.
const COMMON_PASSWORDS = new Set([
  'password1234',
  'password12345',
  '123456789012',
  '1234567890123',
  'qwertyuiop12',
  'qwerty123456',
  'iloveyou1234',
  'administrator',
  'letmein123456',
  'welcome12345',
  '111111111111',
  'aaaaaaaaaaaa',
  'axorplatform',
  'axor12345678',
]);

// Words that passwords are built around. A password that is nothing but one of these plus digits
// and symbols ("Password2026!!", "welcome#12345") is what guessing lists try first.
const BASE_WORDS = new Set([
  'password', 'passw', 'pass', 'qwerty', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', 'letmein', 'welcome',
  'admin', 'administrator', 'iloveyou', 'changeme', 'secret', 'login', 'master', 'dragon', 'monkey',
  'football', 'superman', 'princess', 'sunshine', 'trustno', 'abc', 'axor', 'axorplatform', 'stark',
  'caprina', 'test', 'user', 'guest', 'root', 'default',
]);

// "p@ssw0rd" reads as "password" to a guessing tool.
const LOOKALIKES: Record<string, string> = { '0': 'o', '1': 'l', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i' };

const codePoints = (text: string) => [...text];

/** One character, or a unit of up to four characters, repeated to fill the password: "abcabcabcabc". */
function isRepeatedUnit(chars: string[]): boolean {
  for (let size = 1; size <= 4; size += 1) {
    if (chars.every((char, index) => char === chars[index % size])) return true;
  }
  return false;
}

/** A straight run up or down the alphabet or the digits (digits wrap: "890123"). */
function isSequence(chars: string[]): boolean {
  if (chars.some((char) => char.length !== 1)) return false;
  const codes = chars.map((char) => char.charCodeAt(0));
  const allDigits = chars.every((char) => char >= '0' && char <= '9');
  for (const step of [1, -1]) {
    const runs = codes.every((code, index) => {
      if (index === 0) return true;
      const previous = codes[index - 1] as number;
      if (code - previous === step) return true;
      return allDigits && (code - 48 - (previous - 48) - step) % 10 === 0;
    });
    if (runs) return true;
  }
  return false;
}

/** A well-known word dressed up with digits and symbols, with or without look-alike letters. */
function isDressedUpWord(lower: string): boolean {
  const lettersOnly = lower.replace(/[^\p{L}]/gu, '');
  if (lettersOnly !== '' && BASE_WORDS.has(lettersOnly)) return true;
  const unmasked = codePoints(lower)
    .map((char) => LOOKALIKES[char] ?? char)
    .join('')
    .replace(/[^\p{L}]/gu, '');
  // Trailing look-alikes turn into letters ("password123" -> "passwordle"): compare by prefix.
  for (const word of BASE_WORDS) {
    if (word.length >= 6 && unmasked.startsWith(word) && unmasked.length - word.length <= 6) return true;
  }
  return false;
}

/**
 * True for a password that is long enough but built from a pattern guessing tools try first.
 * Exported for tests.
 */
export function isPredictablePassword(normalized: string): boolean {
  const lower = normalized.toLowerCase();
  const chars = codePoints(lower);
  if (chars.length === 0) return false;
  return isRepeatedUnit(chars) || isSequence(chars) || isDressedUpWord(lower);
}

/**
 * Checks a new password against the policy. Returns every violated rule (empty array = OK).
 * Length counts Unicode code points after NFKC normalization, matching what is actually hashed.
 */
export function checkPasswordPolicy(password: string, context: { email: string }): PasswordIssue[] {
  const normalized = password.normalize('NFKC');
  const length = [...normalized].length;
  const issues: PasswordIssue[] = [];

  if (length < PASSWORD_MIN_LENGTH) issues.push('too_short');
  if (length > PASSWORD_MAX_LENGTH) issues.push('too_long');

  const lower = normalized.toLowerCase();
  if (COMMON_PASSWORDS.has(lower) || isPredictablePassword(normalized)) issues.push('too_common');

  const emailLower = context.email.trim().toLowerCase();
  const localPart = emailLower.split('@', 1)[0] ?? '';
  if (
    emailLower !== '' &&
    (lower.includes(emailLower) || (localPart.length >= 4 && lower.includes(localPart)))
  ) {
    issues.push('contains_email');
  }

  return issues;
}
