// الفلوس في الـ API عدد صحيح بأصغر وحدة (قرش مثلاً). هنا كل التحويلات بنصوص وأعداد صحيحة
// من غير أي float، عشان ما يبقاش فيه 19.99 * 100 = 1998.9999.

// منسّقات Intl غالية في الإنشاء (حوالي ربع مللي ثانية للواحد) ورخيصة في الاستخدام، والجداول بتنادي على
// تنسيق السعر مرة لكل خانة مع كل رسم. فكل منسّق بيتعمل مرة واحدة لكل (عملة، عدد خانات كسر) ويتحفظ.
// عدد العملات في النظام صغير، فالخريطة ما بتكبرش.
const EXPONENTS = new Map<string, number>()
const PRICE_FORMATS = new Map<string, Intl.NumberFormat>()

/** عدد خانات الكسر للعملة (EGP=2، JPY=0، KWD=3). لو العملة مش معروفة بنفترض 2. */
export function currencyExponent(currency: string): number {
  const known = EXPONENTS.get(currency)
  if (known !== undefined) return known
  let exponent = 2
  try {
    exponent = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
  } catch {
    exponent = 2
  }
  if (EXPONENTS.size < 500) EXPONENTS.set(currency, exponent)
  return exponent
}

/** بيرمي لو العملة مش كود صالح، زي `Intl.NumberFormat` نفسه. */
function priceFormat(currency: string, fractionDigits: number): Intl.NumberFormat {
  const key = `${currency}|${String(fractionDigits)}`
  let format = PRICE_FORMATS.get(key)
  if (format === undefined) {
    format = new Intl.NumberFormat('ar-EG-u-nu-latn', { style: 'currency', currency, minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits })
    if (PRICE_FORMATS.size < 500) PRICE_FORMATS.set(key, format)
  }
  return format
}

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩'
export const MAX_PRICE_MINOR = 1_000_000_000_000

/** "199.5" أو "١٩٩٫٥" ← 19950 (لـ EGP). بيرجع null لو المدخل مش رقم صالح أو كسوره أكتر من المسموح. */
export function parseMajorToMinor(input: string, exponent: number): number | null {
  const text = input
    .trim()
    .replace(/[٠-٩]/g, (digit) => String(ARABIC_DIGITS.indexOf(digit)))
    .replace('٫', '.')
  const match = /^(\d{1,13})(?:\.(\d+))?$/.exec(text)
  if (match === null) return null
  const whole = match[1] ?? ''
  const fraction = match[2] ?? ''
  if (fraction.length > exponent) return null
  const minor = Number(whole + fraction.padEnd(exponent, '0'))
  return Number.isSafeInteger(minor) && minor <= MAX_PRICE_MINOR ? minor : null
}

/** 19950 ← "199.50" (نص بدقة كاملة، للحقول القابلة للتعديل). */
export function minorToMajorString(minor: number, exponent: number): string {
  if (exponent === 0) return String(minor)
  const padded = String(minor).padStart(exponent + 1, '0')
  return `${padded.slice(0, -exponent)}.${padded.slice(-exponent)}`
}

const BIDI_MARKS = /[\u200e\u200f\u061c]/g

/**
 * السعر مقسوم للعرض: الرقم لوحده والعملة لوحدها. الكسور بتتشال لو كلها أصفار («499» بدل «499.00») وبتفضل
 * لو فيها قيمة. رمز العملة من غير علامات الاتجاه المخفية اللي Intl بيحطها (العزل بيعمله `components/Value.tsx`).
 * مبلغ غير سليم: «—» من غير عملة. العملة هي اللي جاية من الباقة؛ مفيش عملة افتراضية.
 */
export function priceParts(minor: number, currency: string): { amount: string; currency: string } {
  if (!Number.isSafeInteger(minor)) return { amount: '—', currency: '' }
  if (typeof currency !== 'string' || currency === '') return { amount: minorToMajorString(minor, 2), currency: '' }
  const exponent = currencyExponent(currency)
  const whole = exponent === 0 || minor % 10 ** exponent === 0
  try {
    const parts = priceFormat(currency, whole ? 0 : exponent).formatToParts(Number(minorToMajorString(minor, exponent)))
    const amount = parts
      .filter((part) => part.type !== 'currency' && part.type !== 'literal')
      .map((part) => part.value)
      .join('')
    const symbol = (parts.find((part) => part.type === 'currency')?.value ?? currency).replace(BIDI_MARKS, '').trim()
    return { amount, currency: symbol }
  } catch {
    return { amount: minorToMajorString(minor, exponent), currency }
  }
}

const PERIOD_UNIT: Readonly<Record<string, string>> = { monthly: 'شهر', yearly: 'سنة' }

/** «شهر» / «سنة» للمدة، أو نص فاضي لمدة مش معروفة (السعر بيتكتب من غير مدة بدل مدة غلط). */
export function periodUnit(period: unknown): string {
  return typeof period === 'string' && Object.hasOwn(PERIOD_UNIT, period) ? (PERIOD_UNIT[period] ?? '') : ''
}

/** «ج.م. / شهر»: وحدة السعر جنب رقم مكتوب لوحده. */
export function moneyUnit(currencySymbol: string, period?: unknown): string {
  const per = periodUnit(period)
  return [currencySymbol, per].filter((part) => part !== '').join(' / ')
}

/**
 * وحدة واحدة لعمود أسعار: لو كل الأسعار الموجودة بنفس العملة والمدة بترجع «ج.م. / شهر» عشان تتكتب مرة في عنوان
 * العمود والصفوف تبقى أرقام بس. لو مختلفين (أو مفيش ولا سعر سليم) بترجع null وكل صف بيكتب وحدته.
 */
export function sharedMoneyUnit(prices: readonly ({ priceMinor: number; currency: string; billingPeriod?: unknown } | null | undefined)[]): string | null {
  let unit: string | null = null
  for (const price of prices) {
    if (price === null || price === undefined) continue
    const parts = priceParts(price.priceMinor, price.currency)
    if (parts.amount === '—' || parts.currency === '') return null
    const next = moneyUnit(parts.currency, price.billingPeriod)
    if (unit !== null && unit !== next) return null
    unit = next
  }
  return unit
}

/**
 * صيغة الفلوس الوحيدة في الواجهة: «1,299 ج.م.» ومع المدة «1,299 ج.م. / شهر». الكسور بس لو مش أصفار
 * («199.50 ج.م.»). مبلغ غير سليم: «—».
 */
export function formatMoney(minor: number, currency: string, period?: unknown): string {
  const parts = priceParts(minor, currency)
  if (parts.amount === '—') return '—'
  const unit = moneyUnit(parts.currency, period)
  return unit === '' ? parts.amount : `${parts.amount} ${unit}`
}

/** الاسم القديم لـ `formatMoney` من غير مدة. */
export const formatPrice = (minor: number, currency: string): string => formatMoney(minor, currency)
