import { describe, expect, it } from 'vitest'
import { ApiError } from '../api/client.ts'
import { groupSecret, mfaCodeProblem, mfaManageFailure, mfaSetupRequired, mfaSignInFailure } from './mfa.ts'

describe('mfaCodeProblem', () => {
  it('takes six digits from the app, with or without spaces', () => {
    expect(mfaCodeProblem('123456', 'app')).toBeNull()
    expect(mfaCodeProblem(' 123 456 ', 'app')).toBeNull()
    for (const bad of ['', '12345', '1234567', '12345a', 'ABCDE-23456']) expect(mfaCodeProblem(bad, 'app'), bad).not.toBeNull()
  })

  it('takes a recovery code whatever its case or dashes', () => {
    expect(mfaCodeProblem('ABCDE-23456', 'recovery')).toBeNull()
    expect(mfaCodeProblem('abcde23456', 'recovery')).toBeNull()
    for (const bad of ['', '123456', 'ABCDE-2345', 'ABCDE-23456-7']) expect(mfaCodeProblem(bad, 'recovery'), bad).not.toBeNull()
  })
})

describe('second step failures', () => {
  it('separates a wrong code from an expired ticket', () => {
    expect(mfaSignInFailure(new ApiError(401, 'INVALID_MFA_CODE', 'x')).kind).toBe('code')
    expect(mfaSignInFailure(new ApiError(401, 'UNAUTHORIZED', 'x')).kind).toBe('expired')
    expect(mfaSignInFailure(new ApiError(0, 'NETWORK_ERROR', 'x')).kind).toBe('other')
  })

  it('says how long to wait after too many wrong codes', () => {
    const blocked = mfaSignInFailure(new ApiError(429, 'TOO_MANY_REQUESTS', 'x', undefined, 90))
    expect(blocked.kind).toBe('other')
    expect(blocked.message).toContain('90')
  })

  it('never shows the server text to the person', () => {
    for (const failure of [mfaManageFailure(new ApiError(400, 'INVALID_MFA_CODE', 'That code is not valid')), mfaManageFailure(new ApiError(409, 'CONFLICT', 'There is no set-up'))]) {
      expect(failure.message).not.toMatch(/[A-Za-z]{4}/)
    }
  })
})

describe('groupSecret', () => {
  it('groups by four and loses nothing', () => {
    expect(groupSecret('ABCDEFGHIJ')).toBe('ABCD EFGH IJ')
    expect(groupSecret('ABCD')).toBe('ABCD')
    expect(groupSecret('ABCDEFGHIJKLMNOP').replaceAll(' ', '')).toBe('ABCDEFGHIJKLMNOP')
  })
})

it('mfaSetupRequired is true only when the server says so', () => {
  expect(mfaSetupRequired({ mfaSetupRequired: true })).toBe(true)
  for (const user of [{ mfaSetupRequired: false }, {}, null, undefined]) expect(mfaSetupRequired(user)).toBe(false)
})
