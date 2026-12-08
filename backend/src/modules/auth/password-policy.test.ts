import { describe, expect, it } from 'vitest';
import { checkPasswordPolicy, isPredictablePassword } from './password-policy.js';

// The blocklist of exact passwords is tiny on purpose; these rules catch the SHAPES guessing tools
// try first, which a list can never enumerate (security review 2026-11, finding F-07).
const check = (password: string) => checkPasswordPolicy(password, { email: 'owner@alpha.test' });

describe('predictable passwords', () => {
  it.each([
    ['one character repeated', 'zzzzzzzzzzzzzz'],
    ['a short unit repeated', 'abcabcabcabc'],
    ['two digits repeated', '121212121212'],
    ['a four-character unit repeated', 'ab12ab12ab12'],
    ['digits in order, wrapping', '345678901234'],
    ['digits in reverse order', '987654321098'],
    ['letters in order', 'abcdefghijklmn'],
    ['letters in reverse order', 'zyxwvutsrqpo'],
    ['a known word plus digits', 'Password2026'],
    ['a known word plus digits and symbols', 'welcome#12345!'],
    ['a known word between digits', '2026administrator'],
    ['a known word in look-alike letters', 'P@ssw0rd123456'],
    ['the product name plus a year', 'Axor20262026'],
    ['a keyboard row plus digits', 'qwertyuiop123'],
  ])('refuses %s', (_name, password) => {
    expect(check(password)).toContain('too_common');
  });

  it.each([
    ['a passphrase', 'correct horse battery staple 42'],
    ['an Arabic passphrase', 'قهوة الصبح بتظبط الدماغ'],
    ['random-looking characters', 'vT9#kq2LmZ!x7R'],
    ['a sentence that contains a known word', 'my dragon eats passwords daily'],
    ['two unrelated words and digits', 'river-lantern-4821'],
  ])('accepts %s', (_name, password) => {
    expect(check(password)).toEqual([]);
  });

  it('judges the normalized form, so full-width digits do not slip through', () => {
    expect(check('１２３４５６７８９０１２')).toContain('too_common');
  });

  it('does not treat an empty string as predictable (length is a separate rule)', () => {
    expect(isPredictablePassword('')).toBe(false);
    expect(check('')).toEqual(['too_short']);
  });
});
