import type { CompanyAuditEntry, CompanyContactPatch, CompanyProfile, CompanySubscription } from '@axor/contracts'
import { api, apiPage } from './client.ts'
import type { BillingPeriod, PlanFeatures, PlanLimits } from './catalog.ts'

// شكل اشتراك الشركة متعرّف في packages/contracts ومشترك مع الخادم (ADR-0045).
export type { CompanyAuditEntry, CompanyContact, CompanyContactPatch, CompanyPlanTerms, CompanyProfile, CompanySubscription, Renewal, RenewalBand, RenewalState } from '@axor/contracts'

// شكل ردود الخادم لمسارات الشركة (/subscriptions) والكتالوج العام (/catalog)، من غير أي معرّفات داخلية.

export interface PublicActivity {
  code: string
  name: string
}

export interface PublicProduct {
  code: string
  name: string
  status: 'available' | 'coming_soon' | 'disabled'
  activities: PublicActivity[]
}

export interface PublicPlan {
  code: string
  /** null = الباقة لكل أنشطة النظام. */
  activity: string | null
  version: number
  price: { amountMinor: number; currency: string; billingPeriod: BillingPeriod }
  trialDays: number
  limits: PlanLimits
  features: PlanFeatures
}

export const listMySubscriptions = () => api<CompanySubscription[]>('GET', '/subscriptions')

/** الشركة بتحدد النظام والباقة بس. المدة والحالة والتواريخ بيقررها الخادم. */
export const startTrial = (productCode: string, planCode: string) =>
  api<unknown>('POST', '/subscriptions/trial', { productCode, planCode })

export const cancelMySubscription = (productCode: string) =>
  api<unknown>('POST', `/subscriptions/${encodeURIComponent(productCode)}/cancel`)

// ملف الشركة (ADR-0049): الشركة هي اللي في الجلسة، فمفيش معرّف في الطلب. القراءة لكل أدوار الشركة،
// والتعديل (بيانات التواصل بس) لمالك الشركة ومديرها؛ الخادم هو اللي بيفرض ده.
export const getCompanyProfile = () => api<CompanyProfile>('GET', '/company/profile')

/** بيبعت الحقول اللي اتغيّرت بس. `null` بيمسح الحقل. الرد هو الملف كله بعد التعديل. */
export const updateCompanyProfile = (patch: CompanyContactPatch) => api<CompanyProfile>('PATCH', '/company/profile', patch)

/**
 * صفحة من سجل شركتي (مالك الشركة ومديرها بس). الأحدث أولاً، والصفحة اللي بعدها بـ `nextCursor`
 * بتاع اللي قبلها (keyset، ADR-0042). من غير تفاصيل ولا بريد موظفي المنصة.
 */
export async function listCompanyAuditLogs(cursor: string | null): Promise<{ items: CompanyAuditEntry[]; nextCursor: string | null }> {
  const query = new URLSearchParams({ limit: '50' })
  if (cursor !== null) query.set('cursor', cursor)
  const page = await apiPage<CompanyAuditEntry[], { nextCursor?: string | null } | undefined>(`/company/audit-logs?${query.toString()}`)
  return { items: page.data, nextCursor: page.meta?.nextCursor ?? null }
}

// الأنظمة المربوطة (ADR-0063). الشركة هي اللي في الجلسة.
export interface LinkedSystem {
  code: string
  name: string
  /** الشركة نشطة والاشتراك ساري. */
  access: boolean
  /** المستخدم ده يقدر يفتحه (مالك الشركة أو مديرها، والوصول مفتوح). */
  canOpen: boolean
}

export const listMySystems = () => api<LinkedSystem[]>('GET', '/company/systems')

/** كود دخول لمرة واحدة والعنوان اللي يتبعت له. الكود ما يتخزنش. */
export const openSystem = (code: string) =>
  api<{ action: string; code: string; expiresInSeconds: number }>('POST', `/company/systems/${encodeURIComponent(code)}/sign-in`)

export const listPublicProducts = () => api<PublicProduct[]>('GET', '/catalog/products')

export const listPublicPlans = (productCode: string) =>
  api<PublicPlan[]>('GET', `/catalog/products/${encodeURIComponent(productCode)}/plans`)

/** الكتالوج العام (من غير دخول): كل الأنظمة، وباقات الأنظمة المتاحة بس. */
export async function loadPublicCatalog(): Promise<{
  products: PublicProduct[]
  plansByProduct: Record<string, PublicPlan[]>
}> {
  const products = await listPublicProducts()
  const available = products.filter((product) => product.status === 'available')
  const lists = await Promise.all(available.map((product) => listPublicPlans(product.code)))
  const plansByProduct: Record<string, PublicPlan[]> = {}
  available.forEach((product, index) => {
    plansByProduct[product.code] = lists[index] ?? []
  })
  return { products, plansByProduct }
}
