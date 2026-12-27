// منطق نقي لقوائم لوحات التحكم: نص البحث في الشركات، وعرض المقاعد المستخدمة.

export const SEARCH_MAX = 100

/** نص البحث اللي بيتبعت للخادم في `q` (من 1 لـ 100 حرف). null يعني من غير بحث، والباراميتر ما بيتبعتش. */
export function searchQuery(raw: string): string | null {
  const text = raw.replace(/[\s\p{Cc}]+/gu, ' ').trim()
  if (text === '') return null
  return text.slice(0, SEARCH_MAX)
}

export interface SeatUsage {
  used: number
  limit: number | null
}

const count = (value: number) => (Number.isFinite(value) && value > 0 ? Math.floor(value) : 0)

/** «المقاعد المستخدمة: 3 من 10»، أو «3 (من غير حد)» لو الباقة من غير حد للمقاعد. */
export function seatUsageText({ used, limit }: SeatUsage): string {
  if (limit === null) return `المقاعد المستخدمة: ${count(used)} (من غير حد)`
  return `المقاعد المستخدمة: ${count(used)} من ${count(limit)}`
}

/** قيم عنصر <progress>. null لو مفيش حد (مفيش شريط يتعرض). القيمة ما بتعدّيش الحد. */
export function seatProgress({ used, limit }: SeatUsage): { value: number; max: number } | null {
  if (limit === null) return null
  const max = count(limit)
  if (max === 0) return null
  return { value: Math.min(count(used), max), max }
}

/** المقاعد خلصت: مفيش مكان لعضو جديد. */
export function seatsFull({ used, limit }: SeatUsage): boolean {
  return limit !== null && count(used) >= count(limit)
}
