import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { DateTimeText } from '../components/Value.tsx'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { EMPTY, formatDate, formatDateTime, formatTime, formatNumber, isMissing, parseDate, textOrEmpty } from './format.ts'

const BAD = ['null', 'undefined', 'NaN', 'Invalid Date']
const clean = (text: string) => BAD.every((word) => !text.includes(word))

describe('optional values never render as null/undefined/NaN/Invalid Date', () => {
  const missing: unknown[] = [null, undefined, '', '   ', 'not a date', 42, {}, [], Number.NaN, true]

  it('formats a real date and shows a dash for anything else, without throwing', () => {
    expect(formatDate('2026-12-08T10:00:00.000Z')).toMatch(/2026/)
    expect(formatDateTime('2026-12-08T10:00:00.000Z')).toMatch(/2026/)
    for (const value of missing) {
      expect(formatDate(value)).toBe(EMPTY)
      expect(formatDateTime(value)).toBe(EMPTY)
    }
  })

  it('does not turn null into 1970', () => {
    expect(parseDate(null)).toBeNull()
    expect(formatDate(null)).not.toMatch(/1970/)
  })

  it('formats numbers and shows a dash for a missing or broken number', () => {
    expect(formatNumber(12000)).toBe('12,000')
    expect(formatNumber(0)).toBe('0')
    for (const value of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY, '5', {}]) {
      expect(formatNumber(value)).toBe(EMPTY)
    }
  })

  it('shows text or a dash', () => {
    expect(textOrEmpty('النيل للشحن')).toBe('النيل للشحن')
    for (const value of [null, undefined, '', '  ', 5]) expect(textOrEmpty(value)).toBe(EMPTY)
  })

  it('knows what is missing', () => {
    expect(isMissing(null)).toBe(true)
    expect(isMissing(undefined)).toBe(true)
    expect(isMissing(' ')).toBe(true)
    expect(isMissing(0)).toBe(false)
    expect(isMissing('x')).toBe(false)
  })

  it('never produces a forbidden word', () => {
    for (const value of missing) {
      expect(clean(formatDate(value) + formatDateTime(value) + formatNumber(value) + textOrEmpty(value))).toBe(true)
    }
  })
})

describe('one date format', () => {
  // Midday UTC: the same calendar day in every time zone the tests may run in from UTC-11 to UTC+11.
  it('writes the date year first with slashes', () => {
    expect(formatDate('2026-11-30T12:00:00.000Z')).toBe('2026/11/30')
    expect(formatDate('2026-01-05T12:00:00.000Z')).toBe('2026/01/05')
  })
  it('writes date then time then the day-period letter, with no comma and no hidden marks', () => {
    const text = formatDateTime('2026-11-30T12:00:00.000Z')
    expect(text).toMatch(/^2026\/11\/30 \d{1,2}:\d{2}\u00a0[صم]$/)
    expect(text).not.toMatch(/[\u200e\u200f\u061c،,]/)
    expect(formatTime('2026-11-30T12:00:00.000Z')).toMatch(/^\d{1,2}:\d{2}\u00a0[صم]$/)
  })
  it('uses a 12-hour clock: local midnight is 12 ص and local noon is 12 م', () => {
    const local = (hour: number) => new Date(2026, 10, 30, hour, 5).toISOString()
    expect(formatTime(local(0))).toBe('12:05\u00a0ص')
    expect(formatTime(local(12))).toBe('12:05\u00a0م')
    expect(formatTime(local(16))).toBe('4:05\u00a0م')
    expect(formatDateTime(local(16))).toBe('2026/11/30 4:05\u00a0م')
  })
})

describe('digits are always Latin (ADR-0046: numerals are data, in the numeral face)', () => {
  const ARABIC_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/

  it('formats dates, times and numbers with Latin digits', () => {
    const texts = [formatDate('2026-12-08T10:00:00.000Z'), formatDateTime('2026-12-08T10:35:00.000Z'), formatNumber(1234567), formatNumber(0)]
    for (const text of texts) {
      expect(text).not.toMatch(ARABIC_DIGITS)
      expect(text).toMatch(/[0-9]/)
    }
    expect(formatDate('2026-12-08T10:00:00.000Z')).toContain('2026')
    expect(formatNumber(1234567)).toBe('1,234,567')
  })

  it('every Intl formatter and toLocale*String call in the app forces Latin digits', () => {
    const srcDir = path.resolve(import.meta.dirname, '..')
    const files = readdirSync(srcDir, { recursive: true, encoding: 'utf8' }).filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    const offenders: string[] = []
    for (const file of files) {
      const lines = readFileSync(path.join(srcDir, file), 'utf8').split('\n')
      lines.forEach((line, index) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) return
        const formats = /new Intl\.(DateTimeFormat|NumberFormat|RelativeTimeFormat|ListFormat|PluralRules)\(|\.toLocale(Date|Time)?String\(/.test(line)
        // The one exception reads currency metadata (fraction digits) and formats nothing.
        if (formats && !line.includes('-u-nu-latn') && !line.includes('.resolvedOptions()')) offenders.push(`${file}:${index + 1}`)
      })
    }
    expect(offenders).toEqual([])
  })
})

// One order for every date-time on screen («2026/12/01 10:00 ص»: date, then time, then ص/م): the text is
// only ever placed by `DateTimeText`, which isolates it (`<bdi dir="rtl">`). A bare `formatDateTime()`
// string dropped into an Arabic sentence is reordered by the bidi algorithm and the time jumps to the
// other side of the date, so no other source file may call it.
describe('date-time goes through one component', () => {
  const srcDir = path.resolve(import.meta.dirname, '..')
  const files = readdirSync(srcDir, { recursive: true, encoding: 'utf8' })
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => /\.tsx?$/.test(file) && !file.includes('.test.'))

  it('only Value.tsx (DateTimeText) calls formatDateTime, and nothing formats a time on its own', () => {
    const callers = files.filter((file) => /\bformatDateTime\s*\(/.test(readFileSync(path.join(srcDir, file), 'utf8')) && file !== 'lib/format.ts')
    expect(callers).toEqual(['components/Value.tsx'])
    const own = files.filter((file) => /toLocaleTimeString|toLocaleString\(|timeStyle|hour:\s*['"]/.test(readFileSync(path.join(srcDir, file), 'utf8')) && file !== 'lib/format.ts')
    expect(own).toEqual([])
  })

  it('DateTimeText isolates the value and keeps the date before the time', () => {
    const markup = renderToStaticMarkup(createElement(DateTimeText, { value: '2026-12-01T08:00:00.000Z' }))
    expect(markup).toMatch(/^<bdi dir="rtl" class="value value-date">\d{4}\/\d{2}\/\d{2} \d{1,2}:\d{2}\u00a0[صم]<\/bdi>$/)
    expect(renderToStaticMarkup(createElement(DateTimeText, { value: 'not a date' }))).not.toMatch(/Invalid|NaN|undefined|null/)
  })
})
