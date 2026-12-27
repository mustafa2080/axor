import type { AdminSubscription, SubscriptionStatus } from '@axor/contracts'
import { api } from './client.ts'
import { listPage } from './list.ts'

// قيم الحالات زي ما هي في الباك (backend/src/database/schema/enums.ts).
// `satisfies` بيفشّل فحص الأنواع لو قيمة هنا مش في النوع المشترك (packages/contracts، ADR-0045).
export const SUBSCRIPTION_STATUSES = [
  'trialing',
  'active',
  'past_due',
  'canceled',
  'expired',
] as const satisfies readonly SubscriptionStatus[]
export type { AdminSubscription, SubscriptionStatus } from '@axor/contracts'

export const SUBSCRIPTIONS_PAGE_SIZE = 20

/** صفحة بالمؤشر (keyset، ADR-0042): الصفحة العميقة بنفس تكلفة الأولى. */
export const listSubscriptions = (filters: { q: string | null; status: SubscriptionStatus | null; productCode: string | null }, cursor: string | null) =>
  listPage<AdminSubscription>('/admin/subscriptions', { limit: SUBSCRIPTIONS_PAGE_SIZE, ...filters, cursor })

/** نظام لشركة من ملفها: تجربة أو فترة مدفوعة من النهارده. الشركة ليها اشتراك واحد في كل نظام، فالتكرار بيترفض (409). */
export const addSubscription = (tenantId: string, body: { productCode: string; planCode: string; kind: 'trial' | 'paid'; days: number }) =>
  api<AdminSubscription>('POST', `/admin/tenants/${encodeURIComponent(tenantId)}/subscriptions`, body)

/** تفعيل أو تجديد لحد تاريخ نهاية (ISO) في المستقبل. */
export const activateSubscription = (id: string, currentPeriodEnd: string) =>
  api<AdminSubscription>('POST', `/admin/subscriptions/${id}/activate`, { currentPeriodEnd })

export const cancelSubscription = (id: string) =>
  api<AdminSubscription>('POST', `/admin/subscriptions/${id}/cancel`)

/** كل نداء بيزوّد الأيام، فبيتبعت معاه مفتاح Idempotency-Key عشان إعادة المحاولة ما تمدّدش مرتين. */
export const extendTrial = (id: string, days: number, idempotencyKey?: string) =>
  api<AdminSubscription>('POST', `/admin/subscriptions/${id}/extend-trial`, { days }, { idempotencyKey })
