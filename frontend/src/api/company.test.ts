import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CompanyContactPatch, CompanyProfile } from '@axor/contracts'

const apiMock = vi.fn()
vi.mock('./client.ts', () => ({ api: (...args: unknown[]) => apiMock(...args) as unknown }))

const { getCompanyProfile, updateCompanyProfile } = await import('./company.ts')

const profile: CompanyProfile = {
  name: 'النيل للشحن',
  status: 'active',
  createdAt: '2026-09-01T08:00:00.000Z',
  contact: { email: null, phone: null, city: null, address: null, commercialRegistrationNo: null },
  seats: { used: 1, limit: null },
  subscriptions: [],
}

// ملف الشركة (docs/api/dashboard.md): الشركة هي شركة الجلسة، فالمسار من غير معرّف.
describe('company profile client', () => {
  beforeEach(() => apiMock.mockReset())

  it('GET /company/profile من غير باراميتر', async () => {
    apiMock.mockResolvedValueOnce(profile)
    await expect(getCompanyProfile()).resolves.toEqual(profile)
    expect(apiMock).toHaveBeenCalledWith('GET', '/company/profile')
  })

  it('PATCH بيبعت الحقول المتغيّرة بس زي ما هي، و null للمسح', async () => {
    const patch: CompanyContactPatch = { phone: '+201001234567', address: null }
    apiMock.mockResolvedValueOnce({ ...profile, contact: { ...profile.contact, phone: '+201001234567' } })
    const next = await updateCompanyProfile(patch)
    expect(next.contact.phone).toBe('+201001234567')
    expect(apiMock).toHaveBeenCalledWith('PATCH', '/company/profile', patch)
  })
})
