// عرض الباقات والحقائق في الصفحات العامة (ADR-0046). دوال نقية من غير DOM عشان تتختبر.
// كل رقم هنا من الكتالوج العام اللي الخادم بيرجّعه: مفيش رقم بيتألف، واللي مش موجود ما بيتعرضش.
import type { PublicPlan, PublicProduct } from '../api/company.ts'
import { daysPhrase } from './day-ruler.ts'
import { moneyUnit, priceParts } from './money.ts'
import { FEATURE_STATE, featureLabel, formatCount, limitTitle } from './plan-labels.ts'
import type { CodeLabel } from './plan-labels.ts'
import { isSubscribable, visibleProducts } from './public-catalog.ts'

export interface CatalogSnapshot {
  products: readonly PublicProduct[]
  plansByProduct: Readonly<Record<string, readonly PublicPlan[]>>
}

export interface PriceView {
  /** الرقم لوحده («499»)، أو null لو المبلغ مش عدد سليم (الشاشة بتكتب «غير محدد»). */
  amount: string | null
  /** «ج.م. / شهر». */
  unit: string
}

/** السعر مقسوم: الرقم (بخط الأرقام) والوحدة (العملة والمدة). عمره ما يرجّع «NaN» ولا «null». */
export function priceView(price: PublicPlan['price'] | null | undefined): PriceView {
  if (price === null || price === undefined || !Number.isSafeInteger(price.amountMinor)) return { amount: null, unit: '' }
  const parts = priceParts(price.amountMinor, price.currency)
  return { amount: parts.amount, unit: moneyUnit(parts.currency, price.billingPeriod) }
}

export interface PlanRow {
  key: string
  label: CodeLabel
  /** `count` رقم (بخط الأرقام)، `words` كلام. */
  value: { kind: 'count'; text: string } | { kind: 'words'; text: string }
  /** ميزة مش متاحة في الباقة: السطر بيتكتب بلون خافت، والكلمة «غير متاحة» موجودة دايماً. */
  off: boolean
}

const UNLIMITED = 'من غير حد أقصى'
const UNKNOWN = 'غير محدد'

/**
 * حدود وميزات الباقة صفوف «عنوان ← قيمة» بالكلام: الحد رقم أو «من غير حد أقصى»، والميزة «متاحة» أو
 * «غير متاحة». من غير علامات صح وغلط. الترتيب: الحدود ثم الميزات، بترتيب الخادم.
 */
export function planRows(plan: Pick<PublicPlan, 'limits' | 'features'>): PlanRow[] {
  const rows: PlanRow[] = []
  for (const [key, value] of Object.entries(plan.limits ?? {})) {
    const count = typeof value === 'number' ? formatCount(value) : null
    rows.push({
      key: `limit:${key}`,
      label: limitTitle(key),
      value:
        value === null || value === undefined
          ? { kind: 'words', text: UNLIMITED }
          : count === null
            ? { kind: 'words', text: UNKNOWN }
            : { kind: 'count', text: count },
      off: false,
    })
  }
  for (const [key, enabled] of Object.entries(plan.features ?? {})) {
    rows.push({
      key: `feature:${key}`,
      label: featureLabel(key),
      value: { kind: 'words', text: enabled === true ? FEATURE_STATE.on : FEATURE_STATE.off },
      off: enabled !== true,
    })
  }
  return rows
}

/** باقات الأنظمة المتاح الاشتراك فيها (المعروضة للزائر). */
function openPlans(catalog: CatalogSnapshot): {
  systems: PublicProduct[]
  plans: PublicPlan[]
} {
  const systems = visibleProducts(catalog.products).filter(isSubscribable)
  return {
    systems,
    plans: systems.flatMap((product) => [...(catalog.plansByProduct[product.code] ?? [])]),
  }
}

/**
 * أقل سعر شهري في مجموعة باقات، بعملته الحقيقية. null لو مفيش باقة شهرية بسعر سليم، أو لو الباقات
 * الشهرية بأكتر من عملة (ما ينفعش نقارن عملتين، فما بنعرضش رقم).
 */
export function lowestMonthlyPrice(plans: readonly PublicPlan[]): PublicPlan['price'] | null {
  const monthly = plans
    .map((plan) => plan.price)
    .filter(
      (price) =>
        price !== null && price !== undefined && price.billingPeriod === 'monthly' && Number.isSafeInteger(price.amountMinor) && price.amountMinor >= 0,
    )
  if (monthly.length === 0 || new Set(monthly.map((price) => price.currency)).size !== 1) return null
  return monthly.reduce((low, price) => (price.amountMinor < low.amountMinor ? price : low))
}

/** مدة التجربة في مجموعة باقات: «14 يوم»، أو «من 7 لـ 14 يوم» لو بتختلف. null لو مفيش باقة بتجربة. */
export function trialRange(plans: readonly PublicPlan[]): { min: number; max: number } | null {
  const days = plans.map((plan) => plan.trialDays).filter((value) => Number.isSafeInteger(value) && value > 0)
  if (days.length === 0) return null
  return { min: Math.min(...days), max: Math.max(...days) }
}

/** مدة التجربة للباقات المتاحة للزائر في الكتالوج العام، أو null (الكتالوج غايب، أو مفيش باقة بتجربة). */
export function catalogTrial(catalog: CatalogSnapshot | null | undefined): { min: number; max: number } | null {
  if (catalog === null || catalog === undefined || !Array.isArray(catalog.products)) return null
  return trialRange(openPlans(catalog).plans)
}

/** «من 499 ج.م. / شهر» لصف نظام في فهرس الأنظمة، أو null لو مفيش سعر شهري يتعرض. */
export function startingPrice(plans: readonly PublicPlan[]): PriceView | null {
  const low = lowestMonthlyPrice(plans)
  if (low === null) return null
  const view = priceView(low)
  return view.amount === null ? null : view
}

/** جملة زرار بدء التجربة: «ابدأ تجربة 14 يوم». */
export function trialActionLabel(trialDays: number): string {
  return `ابدأ تجربة ${daysPhrase(trialDays)}`
}
