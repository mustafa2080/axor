import { describe, expect, it } from 'vitest'
import { userInitial } from './initials.ts'

describe('userInitial', () => {
  it('uses the name first, then the email', () => {
    expect(userInitial('منى عادل', 'mona@example.com')).toBe('م')
    expect(userInitial(null, 'mona@example.com')).toBe('M')
    expect(userInitial('   ', 'owner@example.com')).toBe('O')
  })
  it('skips punctuation and never returns an empty or undefined string', () => {
    expect(userInitial('  "أحمد"', null)).toBe('أ')
    expect(userInitial(null, null)).toBe('؟')
    expect(userInitial(undefined, undefined)).toBe('؟')
    expect(userInitial('', '')).toBe('؟')
    expect(userInitial('---', '@')).toBe('؟')
  })
})
