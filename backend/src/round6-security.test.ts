import { describe, expect, it } from 'vitest';
import { csvCell, csvLine } from './common/csv.js';
import { decodeSortCursor, decodeTimeCursor } from './common/cursor.js';
import { createShortCache } from './common/short-cache.js';
import { contactFields } from './modules/company/contact-schema.js';
import { renderRenewalReminder } from './modules/subscriptions/renewal-reminders.js';

// Round 6 security review: the parts that need no database. The probes against the running API
// are in modules/round6-security.integration.test.ts.

describe('R6-S01: CSV cells for programs that split on `;` or a tab, fold full-width signs, or trim', () => {
  it.each([
    ['النور;=HYPERLINK("http://evil.test","x")', `"النور;'=HYPERLINK(""http://evil.test"",""x"")"`],
    ['Nile; -2+3', "Nile; '-2+3"],
    ['a\t=1+1', "a\t'=1+1"],
    ['a;\u00A0@SUM(1)', "a;\u00A0'@SUM(1)"],
    ['x;=1;+2;-3;@4', "x;'=1;'+2;'-3;'@4"],
    ['\uFF1DSUM(1)', "'\uFF1DSUM(1)"],
    ['\uFF0B1', "'\uFF0B1"],
    ['\uFF0D1', "'\uFF0D1"],
    ['\uFF20SUM(1)', "'\uFF20SUM(1)"],
    ['a;\uFF1D1', "a;'\uFF1D1"],
    [' =1+1', "' =1+1"],
    ['\u00A0\u00A0-1', "'\u00A0\u00A0-1"],
    ['\n=1+1', `"'\n=1+1"`],
  ])('%j is written as text', (value, cell) => {
    expect(csvCell(value)).toBe(cell);
  });

  it('leaves ordinary text alone, also around a semicolon', () => {
    for (const text of ['a=b', 'user@example.com', '010-555', 'القاهرة; مصر', 'a; b', 'شارع 9؛ الدور 3', 'x;y@z.test']) {
      expect(csvCell(text)).toBe(text);
    }
  });

  it('a hostile value never changes the number of cells in the row', () => {
    const line = csvLine(['id', 'a","b\r\n=1+1,"', 'active']);
    expect(line).toBe(`id,"a"",""b\r\n=1+1,""",active\r\n`);
  });
});

describe('R6-S04: the company contact email is one plain address', () => {
  const parse = (email: unknown) => contactFields.email.safeParse(email);

  it.each([
    'a,victim@evil.test',
    'a;b@evil.test',
    '<victim@evil.test>',
    '"Name"<a@evil.test>',
    'a@evil.test>',
    'a(comment)@evil.test',
    'a:b@evil.test',
    'a\\b@evil.test',
    'a@[127.0.0.1].x',
    'a@-evil.test',
    'a@evil-.test',
    'a..b@evil.test',
    '.a@evil.test',
    'a@evil',
    'a@evil..test',
    'a b@evil.test',
    'a@b@evil.test',
    'a@evil.test\r\nBcc: x@evil.test',
  ])('refuses %j', (email) => {
    expect(parse(email).success).toBe(false);
  });

  it.each([
    ['Sales@Alpha.Test', 'sales@alpha.test'],
    ['sales+eg@alpha-co.test', 'sales+eg@alpha-co.test'],
    ["o'brien.x_y@sub.alpha.test", "o'brien.x_y@sub.alpha.test"],
    ['مبيعات@شركة.مصر', 'مبيعات@شركة.مصر'],
    ['  info@alpha.test ', 'info@alpha.test'],
  ])('accepts %j', (email, stored) => {
    expect(parse(email)).toMatchObject({ success: true, data: stored });
  });

  it('still means "no address" for null, empty and invisible text', () => {
    for (const email of [null, '', '   ', '\u200B']) expect(parse(email)).toMatchObject({ success: true, data: null });
  });
});

describe('R6-S05: a renewal reminder is plain text whose names stay on one line', () => {
  const base = { trial: false, daysRemaining: 3, endsOn: '2026-10-23', link: 'https://axor.test/' };

  it('a line break in a name cannot start a mail header or a paragraph of its own', () => {
    const mail = renderRenewalReminder({
      ...base,
      productName: 'Stark\r\nBcc: victim@evil.test\r\n\r\nPay at http://evil.test',
      companyName: 'النور\n\nعزيزي العميل\u2028حوّل الآن\u2029\u0000',
    });
    expect(mail.subject).not.toMatch(/[\r\n\u2028\u2029]/);
    expect(mail.subject + mail.text).not.toContain('\u0000');
    expect(mail.subject).toContain('Stark Bcc: victim@evil.test Pay at http://evil.test');
    const lines = mail.text.split('\n');
    expect(lines).toHaveLength(8);
    expect(lines[0]).toBe('مرحبًا النور عزيزي العميل حوّل الآن،');
    expect(mail.text).not.toMatch(/[\r\u2028\u2029]/);
  });

  it('markup in a name is carried as the characters it is: there is no HTML part to run it', () => {
    const mail = renderRenewalReminder({ ...base, productName: '<b>Stark</b>', companyName: '<img src=x onerror=alert(1)>' });
    expect(Object.keys(mail).sort()).toEqual(['subject', 'text']);
    expect(mail.text).toContain('مرحبًا <img src=x onerror=alert(1)>،');
    // The only link is the configured front door.
    expect(mail.text.match(/https?:\/\/\S+/g)).toEqual(['https://axor.test/']);
  });
});

describe('cursors are data: a tampered one is refused before it reaches a query', () => {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
  const ID = '01a232c9-8a07-7127-a41d-576bc6730738';
  const T = '2026-10-20T10:00:00.000Z';

  it.each([
    encode({ t: T, i: "' OR 1=1 --" }),
    encode({ t: "2026-10-20' OR '1'='1", i: ID }),
    encode({ t: T, i: [ID] }),
    encode({ t: { $gt: '' }, i: ID }),
    encode({ t: '9999-99-99T99:99:99.999Z', i: ID }),
    encode([T, ID]),
    encode(null),
    encode('x'),
    encode({ t: T, i: `${ID}\n` }),
    `${encode({ t: T, i: ID })}=`,
    `${encode({ t: T, i: ID })}'`,
    'A'.repeat(201),
    '',
  ])('time cursor %j', (cursor) => {
    expect(() => decodeTimeCursor(cursor)).toThrowError(expect.objectContaining({ statusCode: 400 }));
  });

  it.each([
    encode({ s: 'created', t: T, i: ID }), // taken under another sort
    encode({ s: 'renewal; drop table tenants', t: T, i: ID }),
    encode({ s: 'renewal', t: 0, i: ID }),
    encode({ s: 'renewal', t: T, i: "x' or 1=1" }),
    encode({ s: ['renewal'], t: T, i: ID }),
  ])('sort cursor %j', (cursor) => {
    expect(() => decodeSortCursor(cursor, 'renewal')).toThrowError(expect.objectContaining({ statusCode: 400 }));
  });

  it('a well-formed one decodes to exactly a date and a lowercase id, nothing else', () => {
    const decoded = decodeTimeCursor(encode({ t: T, i: ID.toUpperCase(), extra: 'ignored', __proto__: { x: 1 } }));
    expect(decoded).toEqual({ at: new Date(T), id: ID });
    expect(Object.keys(decoded).sort()).toEqual(['at', 'id']);
  });
});

describe('the short dashboard cache hands an entry only to an identical key', () => {
  it('keeps roles apart, does not treat a key as a pattern, and stays bounded under made-up keys', async () => {
    let now = 0;
    const cache = createShortCache(5000, () => now);
    const owner = await cache.get('owner|dashboard', async () => 'for owner');
    const support = await cache.get('support|dashboard', async () => 'for support');
    expect([owner, support]).toEqual(['for owner', 'for support']);
    // Keys that only LOOK alike are different entries.
    expect(await cache.get('owner|dashboard ', async () => 'other')).toBe('other');
    expect(await cache.get('OWNER|dashboard', async () => 'other 2')).toBe('other 2');
    expect(await cache.get('__proto__', async () => 'proto')).toBe('proto');
    expect(await cache.get('owner|dashboard', async () => 'never loaded')).toBe('for owner');
    for (let i = 0; i < 500; i += 1) await cache.get(`support|calendar-day|2026-01-${i}`, async () => i);
    expect(cache.size()).toBeLessThanOrEqual(64);
    now = 5001;
    expect(await cache.get('owner|dashboard', async () => 'fresh')).toBe('fresh');
  });

  it('a failed read is not kept, and is not handed to the next caller', async () => {
    const cache = createShortCache(5000);
    await expect(cache.get('k', async () => Promise.reject(new Error('db down')))).rejects.toThrow('db down');
    expect(await cache.get('k', async () => 'ok')).toBe('ok');
  });
});
