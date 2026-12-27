import type { AuditEntry } from '@axor/contracts'
import { listPage } from './list.ts'

// شكل صف سجل التدقيق متعرّف في packages/contracts ومشترك مع الخادم (ADR-0045).
export type { AuditEntry } from '@axor/contracts'

export const AUDIT_PAGE_SIZE = 50

export interface AuditFilters {
  action: string | null
  /** شركة واحدة (من ملفها). */
  tenantId: string | null
  from: string | null
  to: string | null
}

/**
 * صفحة من سجل التدقيق. الصفحة الأولى من غير مؤشر، واللي بعدها بـ `nextCursor` بتاع اللي قبلها
 * (keyset، ADR-0042): الوقت ثابت مهما بعدنا في السجل، وحدث جديد اتسجّل في النص ما بيكرّرش صف
 * ولا بيفوّت صف زي ما كان بيحصل مع offset.
 */
export const listAuditLogs = (filters: Partial<AuditFilters>, cursor: string | null) =>
  listPage<AuditEntry>('/admin/audit-logs', { limit: AUDIT_PAGE_SIZE, ...filters, before: cursor })
