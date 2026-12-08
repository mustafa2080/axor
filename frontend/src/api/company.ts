import type { CompanyContactPatch, CompanyProfile, CompanySubscription } from '@axor/contracts'
import { api } from './client.ts'
import type { BillingPeriod, PlanFeatures, PlanLimits } from './catalog.ts'

// شكل اشتراك الشركة متعرّف في packages/contracts ومشترك مع الخادم (ADR-0045).
export type { CompanyContact, CompanyContactPatch, CompanyPlanTerms, CompanyProfile, CompanySubscription, Renewal, RenewalBand, RenewalState } from '@axor/contracts'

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
