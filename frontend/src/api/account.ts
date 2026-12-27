// أمان الحساب: استرجاع كلمة السر، تأكيد البريد، والجلسات النشطة (ADR-0031). تغيير كلمة السر في client.ts
// لأنه بيبدّل الـ access token.
// الأربع نقاط بتاعة البريد بترجع 404 لما الخدمة مقفولة على الخادم؛ الشاشات بتتعامل مع ده (`isFeatureOff`).
import type { InvitationPreview } from '@axor/contracts'
import { api, apiVoid, publicData, publicVoid } from './client.ts'

export interface ActiveSession {
  id: string
  createdAt: string
  lastUsedAt: string
  userAgent: string | null
  current: boolean
}

/** دايماً 202 سواء البريد له حساب أو لأ، عشان الشاشة ما تكشفش مين مسجّل. */
export function requestPasswordReset(email: string): Promise<void> {
  return publicVoid('POST', '/auth/password-reset/request', { email })
}

export function confirmPasswordReset(token: string, newPassword: string): Promise<void> {
  return publicVoid('POST', '/auth/password-reset/confirm', { token, newPassword })
}

/** مين بيدعوني وبأي دور. ما بيستهلكش الرابط (ADR-0066). */
export const previewInvitation = (token: string) => publicData<InvitationPreview>('POST', '/auth/invitation/preview', { token })

export function confirmEmailVerification(token: string): Promise<void> {
  return publicVoid('POST', '/auth/email-verification/confirm', { token })
}

/** بيبعت رابط تأكيد لبريد المستخدم الحالي. */
export function requestEmailVerification(): Promise<void> {
  return apiVoid('POST', '/auth/email-verification/request')
}

export function listSessions(): Promise<ActiveSession[]> {
  return api<ActiveSession[]>('GET', '/auth/sessions')
}

/** بيقفل كل الجلسات غير الحالية، وبيرجّع عددها. */
export function revokeOtherSessions(): Promise<{ revoked: number }> {
  return api<{ revoked: number }>('POST', '/auth/sessions/revoke-others')
}
