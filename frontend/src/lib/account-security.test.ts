import { describe, expect, it } from 'vitest'
import { ApiError } from '../api/client.ts'
import {
  BAD_LINK_MESSAGE,
  FEATURE_OFF_MESSAGE,
  changePasswordErrorOf,
  deviceLabel,
  emailActionErrorOf,
  emailProblem,
  hasProblems,
  hashWithoutQuery,
  isEmailFormat,
  isFeatureOff,
  loginProblems,
  passwordPairProblems,
  registerProblems,
  resetErrorOf,
  revokeErrorOf,
  revokedMessage,
  tokenFromHash,
} from './account-security.ts'

describe('tokenFromHash', () => {
  it('reads the token from the hash query', () => {
    expect(tokenFromHash('#/reset-password?token=abc_DEF-123.x~')).toBe('abc_DEF-123.x~')
    expect(tokenFromHash('#/verify-email?x=1&token=t0ken')).toBe('t0ken')
  })

  it('returns null when the token is missing, empty or not token shaped', () => {
    expect(tokenFromHash('#/reset-password')).toBeNull()
    expect(tokenFromHash('#/reset-password?token=')).toBeNull()
    expect(tokenFromHash('#/reset-password?other=1')).toBeNull()
    expect(tokenFromHash('#/reset-password?token=a%20b')).toBeNull()
    expect(tokenFromHash('#/reset-password?token=<script>')).toBeNull()
    expect(tokenFromHash(`#/reset-password?token=${'a'.repeat(513)}`)).toBeNull()
  })

  it('strips the query for the address bar', () => {
    expect(hashWithoutQuery('#/reset-password?token=abc')).toBe('#/reset-password')
    expect(hashWithoutQuery('#/verify-email')).toBe('#/verify-email')
  })
})

describe('field checks', () => {
  it('checks the email format', () => {
    expect(isEmailFormat(' owner@example.com ')).toBe(true)
    expect(isEmailFormat('owner@example')).toBe(false)
    expect(isEmailFormat('owner example@x.com')).toBe(false)
    expect(isEmailFormat('@x.com')).toBe(false)
    expect(emailProblem('')).toBe('اكتب بريدك الإلكتروني.')
    expect(emailProblem('owner@')).toContain('name@example.com')
    expect(emailProblem('owner@example.com')).toBeNull()
  })

  it('requires both login fields', () => {
    expect(loginProblems({ email: '', password: '' })).toEqual({ email: 'اكتب بريدك الإلكتروني.', password: 'اكتب كلمة السر.' })
    const ok = loginProblems({ email: 'a@b.co', password: 'x' })
    expect(hasProblems(ok)).toBe(false)
  })

  it('checks the register fields with the same limits as the server', () => {
    const empty = registerProblems({ companyName: ' ', email: '', password: '' })
    expect(empty.companyName).toBe('اكتب اسم الشركة.')
    expect(empty.password).toBe('اكتب كلمة السر.')
    expect(registerProblems({ companyName: 'A', email: 'a@b.co', password: 'x'.repeat(12) }).companyName).not.toBeNull()
    expect(registerProblems({ companyName: 'AB', email: 'a@b.co', password: 'x'.repeat(11) }).password).toContain('12')
    expect(registerProblems({ companyName: 'AB', email: 'a@b.co', password: 'x'.repeat(129) }).password).toContain('128')
    expect(hasProblems(registerProblems({ companyName: 'AB', email: 'a@b.co', password: 'x'.repeat(12) }))).toBe(false)
  })

  it('requires the two new passwords to match', () => {
    expect(passwordPairProblems('x'.repeat(12), '')).toEqual({ password: null, confirm: 'اكتب كلمة السر مرة تانية.' })
    expect(passwordPairProblems('x'.repeat(12), 'y'.repeat(12)).confirm).toBe('الكلمتين مش زي بعض.')
    expect(hasProblems(passwordPairProblems('x'.repeat(12), 'x'.repeat(12)))).toBe(false)
  })
})

describe('error mapping', () => {
  const invalidLink = new ApiError(400, 'INVALID_OR_EXPIRED_TOKEN', 'This link is invalid or has expired')
  const weak = new ApiError(400, 'VALIDATION_ERROR', 'Invalid input', [{ path: 'newPassword', message: 'Password is too common' }])
  const notFound = new ApiError(404, 'NOT_FOUND', 'Route not found')

  it('treats a 404 as the feature being off', () => {
    expect(isFeatureOff(notFound)).toBe(true)
    expect(isFeatureOff(invalidLink)).toBe(false)
    expect(isFeatureOff(new Error('x'))).toBe(false)
    expect(emailActionErrorOf(notFound)).toBe(FEATURE_OFF_MESSAGE)
    expect(resetErrorOf(notFound)).toEqual({ field: null, message: FEATURE_OFF_MESSAGE })
  })

  it('maps reset errors to the form or to the new password field', () => {
    expect(resetErrorOf(invalidLink)).toEqual({ field: null, message: BAD_LINK_MESSAGE })
    expect(resetErrorOf(weak)).toEqual({ field: 'newPassword', message: 'كلمة السر شائعة جداً. اختار كلمة أصعب.' })
    const unknownIssue = new ApiError(400, 'VALIDATION_ERROR', 'Invalid input', [{ path: 'newPassword', message: 'Something new' }])
    expect(resetErrorOf(unknownIssue).field).toBe('newPassword')
    const limited = resetErrorOf(new ApiError(429, 'TOO_MANY_REQUESTS', 'Too many', undefined, 30))
    expect(limited.field).toBeNull()
    expect(limited.message).toContain('30')
  })

  it('maps change-password errors', () => {
    const wrong = new ApiError(400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect')
    expect(changePasswordErrorOf(wrong)).toEqual({ field: 'currentPassword', message: 'كلمة السر الحالية غير صحيحة.' })
    expect(changePasswordErrorOf(weak).field).toBe('newPassword')
    expect(changePasswordErrorOf(new Error('x')).field).toBeNull()
  })

  it('maps the other account actions', () => {
    expect(emailActionErrorOf(invalidLink)).toBe(BAD_LINK_MESSAGE)
    expect(revokeErrorOf(new ApiError(400, 'NO_CURRENT_SESSION', 'x'))).toContain('سجّل الدخول من جديد')
  })

  it('never ends a message with an exclamation mark', () => {
    const messages = [
      BAD_LINK_MESSAGE,
      FEATURE_OFF_MESSAGE,
      resetErrorOf(weak).message,
      revokeErrorOf(new Error('x')),
      ...[0, 1, 2, 3, 11].map(revokedMessage),
    ]
    expect(messages.filter((message) => message.includes('!'))).toEqual([])
  })
})

describe('sessions', () => {
  it('counts revoked devices in Arabic', () => {
    expect(revokedMessage(0)).toBe('مفيش أجهزة تانية مسجّلة الدخول.')
    expect(revokedMessage(1)).toBe('تم تسجيل الخروج من جهاز واحد.')
    expect(revokedMessage(2)).toBe('تم تسجيل الخروج من جهازين.')
    expect(revokedMessage(3)).toBe('تم تسجيل الخروج من 3 أجهزة.')
    expect(revokedMessage(11)).toBe('تم تسجيل الخروج من 11 جهاز.')
  })

  it('names the device from the user agent', () => {
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36')).toBe('Chrome على Windows')
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0')).toBe('Edge على Windows')
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1')).toBe('Safari على iOS')
    expect(deviceLabel('Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0')).toBe('Firefox على Linux')
    expect(deviceLabel('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36')).toBe('Chrome على Android')
    expect(deviceLabel('curl/8.5.0')).toBe('جهاز غير معروف')
    expect(deviceLabel(null)).toBe('جهاز غير معروف')
    expect(deviceLabel('  ')).toBe('جهاز غير معروف')
  })

})
