import type { AdminSubscription, SubscriptionStatus } from '@axor/contracts'
import { api } from './client.ts'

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

export function listSubscriptions(status: SubscriptionStatus | null, offset: number) {
  const query = new URLSearchParams({ limit: String(SUBSCRIPTIONS_PAGE_SIZE), offset: String(offset) })
  if (status !== null) query.set('status', status)
  return api<AdminSubscription[]>('GET', `/admin/subscriptions?${query.toString()}`)
}

/** تفعيل أو تجديد لحد تاريخ نهاية (ISO) في المستقبل. */
export const activateSubscription = (id: string, currentPeriodEnd: string) =>
  api<AdminSubscription>('POST', `/admin/subscriptions/${id}/activate`, { currentPeriodEnd })

export const cancelSubscription = (id: string) =>
  api<AdminSubscription>('POST', `/admin/subscriptions/${id}/cancel`)

/** كل نداء بيزوّد الأيام، فبيتبعت معاه مفتاح Idempotency-Key عشان إعادة المحاولة ما تمدّدش مرتين. */
export const extendTrial = (id: string, days: number, idempotencyKey?: string) =>
  api<AdminSubscription>('POST', `/admin/subscriptions/${id}/extend-trial`, { days }, { idempotencyKey })
