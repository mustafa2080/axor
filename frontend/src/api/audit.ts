import type { AuditEntry } from '@axor/contracts'
import { apiPage } from './client.ts'

// شكل صف سجل التدقيق متعرّف في packages/contracts ومشترك مع الخادم (ADR-0045).
export type { AuditEntry } from '@axor/contracts'

export const AUDIT_PAGE_SIZE = 50

export interface AuditPageResult {
  items: AuditEntry[]
  /** مؤشر الصفحة اللي بعدها، أو null لو دي آخر صفحة. */
  nextCursor: string | null
}

/**
 * صفحة من سجل التدقيق. الصفحة الأولى من غير مؤشر، واللي بعدها بـ `nextCursor` بتاع اللي قبلها
 * (keyset، ADR-0042): الوقت ثابت مهما بعدنا في السجل، وحدث جديد اتسجّل في النص ما بيكرّرش صف
 * ولا بيفوّت صف زي ما كان بيحصل مع offset.
 */
export async function listAuditLogs(action: string | null, cursor: string | null): Promise<AuditPageResult> {
  const query = new URLSearchParams({ limit: String(AUDIT_PAGE_SIZE) })
  if (action !== null) query.set('action', action)
  if (cursor !== null) query.set('before', cursor)
  const page = await apiPage<AuditEntry[], { nextCursor?: string | null } | undefined>(
    `/admin/audit-logs?${query.toString()}`,
  )
  // خادم أقدم ما بيبعتش meta: بنعتبرها آخر صفحة بدل ما نكرر نفس الصفحة.
  return { items: page.data, nextCursor: page.meta?.nextCursor ?? null }
}
