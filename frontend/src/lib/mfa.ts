// منطق التحقق بخطوتين لموظفي المنصة (ADR-0064): شكل الكود، رسائل الأخطاء، وعرض المفتاح. دوال نقية من غير DOM.
import { ApiError } from '../api/client.ts'
import { errorMessage } from './labels.ts'

/** اللي المستخدم بيكتبه: كود التطبيق (6 أرقام) أو كود استرجاع (XXXXX-XXXXX). */
export type MfaCodeKind = 'app' | 'recovery'

/** مشكلة شكل الكود قبل الإرسال، أو null. الخادم هو اللي بيقرر الكود صح ولا لأ. */
export function mfaCodeProblem(value: string, kind: MfaCodeKind): string | null {
  const code = value.replace(/[\s-]/g, '')
  if (code === '') return kind === 'app' ? 'اكتب الكود اللي ظاهر في التطبيق.' : 'اكتب كود الاسترجاع.'
  if (kind === 'app') return /^\d{6}$/.test(code) ? null : 'الكود 6 أرقام.'
  return /^[a-z0-9]{10}$/i.test(code) ? null : 'كود الاسترجاع 10 حروف وأرقام، زي ABCDE-23456.'
}

export type MfaFailure =
  /** الكود نفسه غلط: الرسالة تحت الحقل. */
  | { kind: 'code'; message: string }
  /** تذكرة الخطوة التانية انتهت: لازم كلمة السر من جديد. */
  | { kind: 'expired'; message: string }
  | { kind: 'other'; message: string }

/** خطأ خطوة الكود في الدخول. */
export function mfaSignInFailure(error: unknown): MfaFailure {
  if (error instanceof ApiError) {
    if (error.code === 'INVALID_MFA_CODE') return { kind: 'code', message: 'الكود غلط أو اتستخدم قبل كده. استنى الكود الجديد وجرّب تاني.' }
    if (error.status === 401) return { kind: 'expired', message: 'وقت خطوة الكود خلص. اكتب كلمة السر من جديد.' }
  }
  return { kind: 'other', message: errorMessage(error) }
}

/** خطأ إعداد التطبيق أو تجديد أكواد الاسترجاع من جوه الحساب. */
export function mfaManageFailure(error: unknown): MfaFailure {
  if (error instanceof ApiError) {
    if (error.code === 'INVALID_MFA_CODE') return { kind: 'code', message: 'الكود غلط أو اتستخدم قبل كده. استنى الكود الجديد وجرّب تاني.' }
    if (error.code === 'CONFLICT') return { kind: 'other', message: 'الإعداد اتغيّر من مكان تاني. حدّث الصفحة وجرّب تاني.' }
  }
  return { kind: 'other', message: errorMessage(error) }
}

/** المفتاح مجموعات من 4 حروف، أسهل في النقل باليد. التطبيقات بتتجاهل المسافات. */
export function groupSecret(secret: string): string {
  return secret.replace(/(.{4})(?=.)/g, '$1 ')
}

/** الحساب لازم يعمل إعداد التحقق بخطوتين قبل أي حاجة؟ غياب الحقل معناه إن الميزة مقفولة على الخادم. */
export function mfaSetupRequired(user: { mfaSetupRequired?: boolean } | null | undefined): boolean {
  return user?.mfaSetupRequired === true
}
