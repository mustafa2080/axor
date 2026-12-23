import type {
  ActivityStatus,
  AdminActivity as Activity,
  AdminPlan as Plan,
  AdminPlanVersion as PlanVersion,
  AdminProduct as Product,
  BillingPeriod,
  PlanFeatures,
  PlanLimits,
  PlanStatus,
  ProductStatus,
  VersionSpec,
} from '@axor/contracts'
import { api } from './client.ts'

// أشكال الكتالوج مكتوبة مرة واحدة في packages/contracts (ADR-0045).
export type { Activity, ActivityStatus, BillingPeriod, Plan, PlanFeatures, PlanLimits, PlanStatus, PlanVersion, Product, ProductStatus, VersionSpec }

// قيم الحالات للقوايم المنسدلة.
export const PRODUCT_STATUSES = ['available', 'coming_soon', 'disabled'] as const satisfies readonly ProductStatus[]
export const ACTIVITY_STATUSES = ['active', 'disabled'] as const satisfies readonly ActivityStatus[]
export const PLAN_STATUSES = ['active', 'archived'] as const satisfies readonly PlanStatus[]
export const BILLING_PERIODS = ['monthly', 'yearly'] as const satisfies readonly BillingPeriod[]

type Assert<T extends true> = T
/** الـ typecheck بيفشل لو قيمة اتضافت في الـ contracts ومش موجودة في القوايم اللي فوق. */
export type ListsCoverContract = Assert<
  [
    | Exclude<ProductStatus, (typeof PRODUCT_STATUSES)[number]>
    | Exclude<ActivityStatus, (typeof ACTIVITY_STATUSES)[number]>
    | Exclude<PlanStatus, (typeof PLAN_STATUSES)[number]>
    | Exclude<BillingPeriod, (typeof BILLING_PERIODS)[number]>,
  ] extends [never]
    ? true
    : false
>

/** حجم الصفحة الأقصى اللي الخادم بيقبله، وحد الإزاحة الأقصى (backend: catalog-admin.routes.ts). */
const CATALOG_PAGE_SIZE = 100
const CATALOG_MAX_OFFSET = 100_000

/**
 * الخادم بيرجّع الكتالوج صفحات (الحد الأقصى 100). اللوحة بتعرضه كله، فبنقرا الصفحات ورا بعض
 * لحد ما صفحة ترجع أقل من الحجم الكامل، بدل ما نتقص عند أول صفحة من غير ما حد يلاحظ.
 */
export async function listCatalog(): Promise<Product[]> {
  const products: Product[] = []
  for (let offset = 0; offset <= CATALOG_MAX_OFFSET; offset += CATALOG_PAGE_SIZE) {
    const page = await api<Product[]>(
      'GET',
      `/admin/catalog?limit=${CATALOG_PAGE_SIZE}&offset=${offset}`,
    )
    products.push(...page)
    if (page.length < CATALOG_PAGE_SIZE) break
  }
  return products
}

export const createProduct = (input: { code: string; name: string; status: ProductStatus }) =>
  api<Product>('POST', '/admin/catalog/products', input)

export const updateProduct = (id: string, changes: { name?: string; status?: ProductStatus }) =>
  api<Product>('PATCH', `/admin/catalog/products/${id}`, changes)

export const createActivity = (
  productId: string,
  input: { code: string; name: string; status: ActivityStatus },
) => api<Activity>('POST', `/admin/catalog/products/${productId}/activities`, input)

export const updateActivity = (id: string, changes: { name?: string; status?: ActivityStatus }) =>
  api<Activity>('PATCH', `/admin/catalog/activities/${id}`, changes)

export const createPlan = (
  productId: string,
  input: { code: string; activityCode: string | null; status: PlanStatus; version: VersionSpec },
) => api<Plan>('POST', `/admin/catalog/products/${productId}/plans`, input)

/** تغيير السعر أو الحدود أو الميزات = نسخة جديدة بتبقى الحالية (النسخ القديمة ما بتتغيرش). */
export const addPlanVersion = (planId: string, spec: VersionSpec, idempotencyKey?: string) =>
  api<Plan>('POST', `/admin/catalog/plans/${planId}/versions`, spec, { idempotencyKey })

export const updatePlan = (id: string, changes: { status?: PlanStatus; currentVersionId?: string }) =>
  api<Plan>('PATCH', `/admin/catalog/plans/${id}`, changes)
