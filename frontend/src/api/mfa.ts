// التحقق بخطوتين لموظفي المنصة (ADR-0064). خطوة الكود في الدخول نفسه في client.ts لأنها بتفتح الجلسة.
// المسارات دي مش موجودة (404) لما الميزة مقفولة على الخادم.
import type { MfaSetup, MfaStatus } from '@axor/contracts'
import { api } from './client.ts'

export type { MfaSetup, MfaStatus }

export const getMfaStatus = () => api<MfaStatus>('GET', '/auth/mfa')
/** بيرجّع المفتاح مرة واحدة. نداء تاني قبل التأكيد بيبدّل المفتاح الأول. */
export const beginMfaSetup = () => api<MfaSetup>('POST', '/auth/mfa/setup')
/** أول كود صح بيفعّل الميزة ويرجّع أكواد الاسترجاع مرة واحدة. */
export const confirmMfaSetup = (code: string) => api<{ recoveryCodes: string[] }>('POST', '/auth/mfa/setup/confirm', { code })
export const regenerateRecoveryCodes = (code: string) => api<{ recoveryCodes: string[] }>('POST', '/auth/mfa/recovery-codes', { code })
