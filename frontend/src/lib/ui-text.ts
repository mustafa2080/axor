// دوال نقية للمكوّنات المشتركة (ADR-0046): نص الرقم، نص خطأ الحقل، مدى الصفحات، وربط ألوان Badge القديمة
// بأنواع Status. هنا عشان تتختبر من غير متصفح، والمكوّنات نفسها في components/.
import { formatNumber } from './format.ts'

const BAD_TEXT = new Set(['', 'null', 'undefined', 'nan', 'invalid date', '—'])

/**
 * نص الرقم للعرض، أو null لو القيمة غايبة أو غير سليمة. الرقم بيعدّي من `formatNumber` (أرقام لاتيني
 * بفواصل)، والنص الجاهز (سعر متنسّق مثلاً) بيتعرض زي ما هو. عمره ما يرجّع «NaN» ولا «null» ولا «undefined».
 */
export function figureText(value: unknown): string | null {
  if (typeof value === 'number') return Number.isFinite(value) ? formatNumber(value) : null
  if (typeof value === 'string') return BAD_TEXT.has(value.trim().toLowerCase()) ? null : value.trim()
  return null
}

const ERROR_PREFIX = 'خطأ:'

/** نص خطأ الحقل: بيبدأ دايماً بـ«خطأ:» (مش اللون لوحده اللي بيقول إنه خطأ). */
export function fieldErrorText(error: string): string {
  const text = error.trim()
  return text.startsWith(ERROR_PREFIX) ? text : `${ERROR_PREFIX} ${text}`
}

/** المدى: «1–20» و«20,014» (من ...). أي رقم غايب أو غير سليم في المدى: null (السطر ما بيتكتبش). */
export function pagerRange(from: unknown, to: unknown, total?: unknown): { range: string; total: string | null } | null {
  const ok = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0
  if (!ok(from) || !ok(to) || to < from) return null
  return { range: `${formatNumber(from)}–${formatNumber(to)}`, total: ok(total) ? formatNumber(total) : null }
}

export type StatusKind = 'active' | 'pending' | 'attention' | 'danger' | 'ended'

