// القيمة الغايبة في لوحة التحكم.

export const MISSING = 'غير محدد'

/** نص اختياري للعرض: القيمة نفسها، أو «غير محدد». عمره ما يرجّع null أو undefined أو نص فاضي. */
export function orMissing(value: unknown): string {
  return typeof value === 'string' && value.trim() !== '' ? value : MISSING
}
