import { describe, expect, it } from 'vitest'
import { ApiError } from '../api/client.ts'
import { canEditCompanyProfile, contactDraft, contactPatch, serverContactErrors, validateContact } from './company-profile.ts'

const EMPTY = { email: '', phone: '', city: '', address: '', commercialRegistrationNo: '' }
const FULL = { email: 'info@nile.example', phone: '+201001234567', city: 'القاهرة', address: '12 شارع النيل', commercialRegistrationNo: '12345/أ' }

describe('canEditCompanyProfile', () => {
  it('مالك ومدير بس، زي الخادم', () => {
    expect(canEditCompanyProfile('owner')).toBe(true)
    expect(canEditCompanyProfile('admin')).toBe(true)
    for (const role of ['member', 'read_only', '', null, undefined, 'platform_owner']) expect(canEditCompanyProfile(role)).toBe(false)
  })
})

describe('contactDraft', () => {
  it('كل الحقول null أو غايبة أو مش نص = نص فاضي', () => {
    expect(contactDraft(null)).toEqual(EMPTY)
    expect(contactDraft(undefined)).toEqual(EMPTY)
    expect(contactDraft({ email: null, phone: null, city: null, address: null, commercialRegistrationNo: null })).toEqual(EMPTY)
    expect(contactDraft({ email: 5 as unknown as string })).toEqual(EMPTY)
  })
  it('القيم بترجع زي ما هي', () => {
    expect(contactDraft(FULL)).toEqual(FULL)
  })
})

describe('validateContact', () => {
  it('الفاضي سليم (امسح القيمة) والقيم السليمة سليمة', () => {
    expect(validateContact(EMPTY)).toEqual({})
    expect(validateContact(FULL)).toEqual({})
    expect(validateContact({ ...EMPTY, phone: '٠١٠ ٠١٢٣-٤٥٦٧', commercialRegistrationNo: 'CR 2024/15' })).toEqual({})
  })
  it('بريد وتليفون وسجل بشكل غلط', () => {
    const errors = validateContact({ ...EMPTY, email: 'مش بريد', phone: '12', commercialRegistrationNo: '-12' })
    expect(Object.keys(errors).sort()).toEqual(['commercialRegistrationNo', 'email', 'phone'])
  })
  it('الطول الأقصى', () => {
    expect(validateContact({ ...EMPTY, city: 'ق'.repeat(101) }).city).toContain('100')
    expect(validateContact({ ...EMPTY, address: 'ع'.repeat(301) }).address).toContain('300')
    expect(validateContact({ ...EMPTY, city: 'ق'.repeat(100), address: 'ع'.repeat(300) })).toEqual({})
  })
})

describe('contactPatch', () => {
  it('مفيش تغيير = null (الخادم بيرفض طلب فاضي)', () => {
    expect(contactPatch(FULL, FULL)).toBeNull()
    expect(contactPatch(null, EMPTY)).toBeNull()
    expect(contactPatch(FULL, { ...FULL, city: '  القاهرة  ' })).toBeNull()
  })
  it('الحقول اللي اتغيّرت بس، والفاضي بيتبعت null', () => {
    expect(contactPatch(FULL, { ...FULL, phone: ' +201112223334 ', address: '   ' })).toEqual({ phone: '+201112223334', address: null })
    expect(contactPatch({ email: null, phone: null, city: null, address: null, commercialRegistrationNo: null }, { ...EMPTY, city: 'طنطا' })).toEqual({ city: 'طنطا' })
  })
})

describe('serverContactErrors', () => {
  it('بيوزّع أخطاء التحقق على الحقول المعروفة بجملة عربي', () => {
    const error = new ApiError(400, 'VALIDATION_ERROR', 'Invalid input', [
      { path: 'phone', message: 'Invalid' },
      { path: 'name', message: 'Unrecognized key' },
    ])
    const errors = serverContactErrors(error)
    expect(Object.keys(errors ?? {})).toEqual(['phone'])
    expect(errors?.phone).toContain('التليفون')
    expect(errors?.phone).not.toContain('Invalid')
  })
  it('null لأي خطأ تاني', () => {
    expect(serverContactErrors(new Error('x'))).toBeNull()
    expect(serverContactErrors(new ApiError(403, 'FORBIDDEN', 'no'))).toBeNull()
    expect(serverContactErrors(new ApiError(400, 'VALIDATION_ERROR', 'no', [{ path: 'other' }]))).toBeNull()
    expect(serverContactErrors(new ApiError(400, 'VALIDATION_ERROR', 'no', 'text'))).toBeNull()
  })
})
