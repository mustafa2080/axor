import type { ReactNode } from 'react'
import type { StatusKind } from '../lib/ui-text.ts'

/**
 * الحالة (ADR-0046، المرجع 5.4): مربع 8px + الكلمة. الكلمة موجودة دايماً، فاللون عمره ما يكون الحامل الوحيد.
 * - `active` مربع مليان بلون النص: نشط / عادي.
 * - `pending` مربع مفرّغ: تجربة / مستني.
 * - `attention` مليان بلون الهوية: محتاج انتباه قريب.
 * - `danger` مليان بلون الخطر: متأخر / فشل / موقوف.
 * - `ended` مليان بالرمادي: انتهى / اتقفل / اتلغى.
 */
export type { StatusKind } from '../lib/ui-text.ts'

export function Status({ kind, children }: { kind: StatusKind; children: ReactNode }) {
  return <span className={`status status-${kind}`}>{children}</span>
}
