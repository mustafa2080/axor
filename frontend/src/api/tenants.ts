import type { AdminTenant, AdminTenantListItem, AdminTenantsMeta, AdminTenantsSort, CreatedCompany, InvitationLink, TenantStatus } from '@axor/contracts'
import { api, apiPage } from './client.ts'

// الأشكال دي متعرّفة مرة واحدة في packages/contracts ومشتركة مع الخادم (ADR-0045).
export type { AdminTenant, TenantStatus } from '@axor/contracts'

export const TENANTS_PAGE_SIZE = 20

/** صف القايمة (ADR-0054). الباقات وأقرب تجديد اختياريين عشان رد ناقص أو خادم أقدم ما يكسرش الجدول. */
export type TenantRow = AdminTenant & Partial<Pick<AdminTenantListItem, 'subscriptionCount' | 'plans' | 'nearestRenewal'>>

export interface TenantsPage {
  items: TenantRow[]
  /** عدد الشركات المطابقة للفلاتر (ثابت في كل الصفحات)، أو null لو الخادم ما بعتوش. */
  total: number | null
  nextCursor: string | null
}

/**
 * صفحة من الشركات: 20 في الصفحة، والتنقل بالـ `cursor` اللي الخادم رجّعه (`meta.nextCursor`).
 * `q`: بحث في اسم الشركة (1 لـ 100 حرف)؛ null يعني من غير بحث، والباراميتر ما بيتبعتش.
 */
export async function listTenants(status: TenantStatus | null, cursor: string | null, q: string | null = null, sort: AdminTenantsSort = 'created'): Promise<TenantsPage> {
  const query = new URLSearchParams({ limit: String(TENANTS_PAGE_SIZE), sort })
  if (cursor !== null) query.set('cursor', cursor)
  if (status !== null) query.set('status', status)
  if (q !== null) query.set('q', q)
  const result = await apiPage<TenantRow[], Partial<AdminTenantsMeta> | undefined>(`/admin/tenants?${query.toString()}`)
  const total = result.meta?.total
  return {
    items: Array.isArray(result.data) ? result.data : [],
    total: typeof total === 'number' && Number.isFinite(total) ? total : null,
    nextCursor: typeof result.meta?.nextCursor === 'string' && result.meta.nextCursor !== '' ? result.meta.nextCursor : null,
  }
}

/** شركة جديدة لعميل ودعوة لصاحبها (ADR-0066). الرابط في الرد ده بس. */
export const createTenant = (companyName: string, ownerEmail: string) => api<CreatedCompany>('POST', '/admin/tenants', { companyName, ownerEmail })
/** رابط جديد لصاحب شركة لسه ما انضمش. القديم بيقف. */
export const renewOwnerInvitation = (id: string) => api<InvitationLink>('POST', `/admin/tenants/${id}/owner-invitation`)

/** التعليق محتاج كلمة مرور المنفّذ تاني (step-up، ADR-0034). */
export function suspendTenant(id: string, reason: string, currentPassword: string) {
  return api<AdminTenant>('POST', `/admin/tenants/${id}/suspend`, { reason, currentPassword })
}

export function reactivateTenant(id: string, reason: string | null) {
  return api<AdminTenant>('POST', `/admin/tenants/${id}/reactivate`, reason === null ? {} : { reason })
}
