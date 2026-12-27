import { beforeEach, describe, expect, it, vi } from 'vitest'

const apiPageMock = vi.fn()
vi.mock('./client.ts', () => ({ apiPage: (path: string) => apiPageMock(path) as unknown }))

const { listAuditLogs, AUDIT_PAGE_SIZE } = await import('./audit.ts')

// سجل التدقيق بيتقلّب بمؤشر (keyset) مش offset (ADR-0042): الصفحة الأولى من غير مؤشر، واللي بعدها بـ nextCursor.
describe('listAuditLogs', () => {
  beforeEach(() => apiPageMock.mockReset())

  it('الصفحة الأولى من غير مؤشر ومن غير offset', async () => {
    apiPageMock.mockResolvedValueOnce({ data: [], meta: { nextCursor: null } })
    await expect(listAuditLogs({ action: null }, null)).resolves.toEqual({ items: [], nextCursor: null })
    expect(apiPageMock).toHaveBeenCalledWith(`/admin/audit-logs?limit=${AUDIT_PAGE_SIZE}`)
  })

  it('الصفحة التالية بتبعت المؤشر مشفّر مع الفلتر', async () => {
    const cursor = '2026-11-29T10:00:00.000Z_019f0000-0000-7000-8000-000000000001'
    apiPageMock.mockResolvedValueOnce({ data: [{ id: 'a' }], meta: { nextCursor: cursor } })
    const first = await listAuditLogs({ action: 'tenant.suspended', from: '2026-12-01' }, null)
    expect(first.nextCursor).toBe(cursor)
    apiPageMock.mockResolvedValueOnce({ data: [], meta: { nextCursor: null } })
    await listAuditLogs({ action: 'tenant.suspended', from: '2026-12-01' }, first.nextCursor)
    expect(apiPageMock).toHaveBeenLastCalledWith(
      `/admin/audit-logs?limit=${AUDIT_PAGE_SIZE}&action=tenant.suspended&from=2026-12-01&before=${encodeURIComponent(cursor)}`,
    )
  })

  it('رد من غير meta (خادم أقدم) = آخر صفحة، مش تكرار', async () => {
    apiPageMock.mockResolvedValueOnce({ data: [{ id: 'a' }], meta: undefined })
    await expect(listAuditLogs({}, null)).resolves.toEqual({ items: [{ id: 'a' }], nextCursor: null })
  })
})
