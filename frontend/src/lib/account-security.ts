import { NOUNS, countPhrase } from './plural.ts'
// منطق صفحات أمان الحساب (ADR-0031): قراءة رمز الرابط، التحقق من الحقول قبل الإرسال، ورسائل الأخطاء.
// دوال نقية من غير DOM عشان تتختبر.
import { ApiError } from '../api/client.ts'
import { errorMessage } from './labels.ts'
import { hashPath } from './routes.ts'

export const PASSWORD_MIN = 12
export const PASSWORD_MAX = 128
const TOKEN_MAX = 512

/**
 * الرمز من رابط زي `#/reset-password?token=abc`. بيرجّع null لو مش موجود أو شكله غريب (مسافات، رموز تحكم،
 * طول زايد): الرمز بيتبعت للخادم زي ما هو، فأي حاجة مش شبه رمز ما تتبعتش أصلاً.
 */
export function tokenFromHash(hash: string): string | null {
  const query = hash.split('?')[1]
  if (query === undefined) return null
  const token = new URLSearchParams(query).get('token')
  if (token === null || token === '' || token.length > TOKEN_MAX) return null
  return /^[\w.~-]+$/.test(token) ? token : null
}

/** نفس الرابط من غير الـ query، عشان الرمز يتشال من شريط العنوان ومن سجل التصفح. */
export function hashWithoutQuery(hash: string): string {
  return hashPath(hash)
}

/** شكل البريد بس (حاجة@حاجة.حاجة من غير مسافات). الخادم هو اللي بيقرر في الآخر. */
export function isEmailFormat(value: string): boolean {
  const email = value.trim()
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

export function emailProblem(value: string): string | null {
  if (value.trim() === '') return 'اكتب بريدك الإلكتروني.'
  return isEmailFormat(value) ? null : 'البريد ناقص. اكتبه بالشكل ده: name@example.com'
}

export interface LoginProblems {
  email: string | null
  password: string | null
}

export function loginProblems(input: { email: string; password: string }): LoginProblems {
  return {
    email: emailProblem(input.email),
    password: input.password === '' ? 'اكتب كلمة السر.' : null,
  }
}

export function newPasswordProblem(value: string): string | null {
  if (value === '') return 'اكتب كلمة السر.'
  if (value.length < PASSWORD_MIN) return `كلمة السر قصيرة. لازم ${PASSWORD_MIN} حرف على الأقل.`
  if (value.length > PASSWORD_MAX) return `كلمة السر طويلة. الحد الأقصى ${PASSWORD_MAX} حرف.`
  return null
}

export interface RegisterProblems {
  companyName: string | null
  email: string | null
  password: string | null
}

export function registerProblems(input: { companyName: string; email: string; password: string }): RegisterProblems {
  const name = input.companyName.trim()
  return {
    companyName:
      name === '' ? 'اكتب اسم الشركة.' : name.length < 2 || name.length > 200 ? 'اسم الشركة من حرفين لـ 200 حرف.' : null,
    email: emailProblem(input.email),
    password: newPasswordProblem(input.password),
  }
}

export interface PasswordPairProblems {
  password: string | null
  confirm: string | null
}

/** كلمة سر جديدة وتأكيدها (صفحة التعيين وتغيير كلمة السر). */
export function passwordPairProblems(password: string, confirm: string): PasswordPairProblems {
  return {
    password: newPasswordProblem(password),
    confirm: confirm === '' ? 'اكتب كلمة السر مرة تانية.' : confirm === password ? null : 'الكلمتين مش زي بعض.',
  }
}

export function hasProblems(problems: object): boolean {
  return Object.values(problems).some((problem) => problem !== null)
}

/** الخدمة مقفولة على الخادم: نقاط البريد الأربعة بترجع 404 زي أي مسار مش موجود. */
export function isFeatureOff(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404
}

export const FEATURE_OFF_MESSAGE = 'الخدمة غير مفعّلة حالياً.'
export const BAD_LINK_MESSAGE = 'الرابط ده غير صالح أو مدته انتهت. اطلب رابط جديد.'

// نفس نصوص سياسة كلمة السر اللي الخادم بيرجّعها (backend/src/modules/auth/auth.service.ts).
const PASSWORD_ISSUE: Readonly<Record<string, string>> = {
  'Password is too short': `كلمة السر قصيرة. لازم ${PASSWORD_MIN} حرف على الأقل.`,
  'Password is too long': `كلمة السر طويلة. الحد الأقصى ${PASSWORD_MAX} حرف.`,
  'Password is too common': 'كلمة السر شائعة جداً. اختار كلمة أصعب.',
  'Password must not contain your email address': 'كلمة السر ما ينفعش تحتوي على بريدك الإلكتروني.',
}

function passwordIssue(error: ApiError): string | null {
  if (error.code !== 'VALIDATION_ERROR' || !Array.isArray(error.details)) return null
  for (const item of error.details as unknown[]) {
    if (typeof item !== 'object' || item === null) continue
    const { path, message } = item as { path?: unknown; message?: unknown }
    if (path !== 'newPassword') continue
    const known = typeof message === 'string' && Object.hasOwn(PASSWORD_ISSUE, message) ? PASSWORD_ISSUE[message] : undefined
    return known ?? 'كلمة السر الجديدة غير صالحة. اختار كلمة تانية.'
  }
  return null
}

export interface FormError {
  /** الحقل اللي الرسالة تخصه، أو null لو الرسالة عامة للنموذج. */
  field: 'newPassword' | 'currentPassword' | null
  message: string
}

/** خطأ تعيين كلمة سر جديدة من رابط البريد. */
export function resetErrorOf(error: unknown): FormError {
  if (error instanceof ApiError) {
    if (error.code === 'INVALID_OR_EXPIRED_TOKEN') return { field: null, message: BAD_LINK_MESSAGE }
    const issue = passwordIssue(error)
    if (issue !== null) return { field: 'newPassword', message: issue }
    if (isFeatureOff(error)) return { field: null, message: FEATURE_OFF_MESSAGE }
  }
  return { field: null, message: errorMessage(error) }
}

/** خطأ تغيير كلمة السر من جوه الحساب. */
export function changePasswordErrorOf(error: unknown): FormError {
  if (error instanceof ApiError) {
    if (error.code === 'INVALID_CURRENT_PASSWORD') return { field: 'currentPassword', message: 'كلمة السر الحالية غير صحيحة.' }
    const issue = passwordIssue(error)
    if (issue !== null) return { field: 'newPassword', message: issue }
  }
  return { field: null, message: errorMessage(error) }
}

/** خطأ تأكيد البريد أو طلب رابط (تأكيد أو استرجاع). */
export function emailActionErrorOf(error: unknown): string {
  if (error instanceof ApiError && error.code === 'INVALID_OR_EXPIRED_TOKEN') return BAD_LINK_MESSAGE
  if (isFeatureOff(error)) return FEATURE_OFF_MESSAGE
  return errorMessage(error)
}

/** خطأ «خروج من الأجهزة التانية». */
export function revokeErrorOf(error: unknown): string {
  if (error instanceof ApiError && error.code === 'NO_CURRENT_SESSION') {
    return 'الجهاز ده مالوش جلسة محفوظة. سجّل الدخول من جديد وجرّب تاني.'
  }
  return errorMessage(error)
}

export function revokedMessage(count: number): string {
  if (count <= 0) return 'مفيش أجهزة تانية مسجّلة الدخول.'
  return `تم تسجيل الخروج من ${countPhrase(count, NOUNS.device)}.`
}

const BROWSERS: ReadonlyArray<[RegExp, string]> = [
  [/Edg(e|A|iOS)?\//, 'Edge'],
  [/OPR\/|Opera/, 'Opera'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\//, 'Safari'],
]
const SYSTEMS: ReadonlyArray<[RegExp, string]> = [
  [/iPhone|iPad|iPod/, 'iOS'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/Mac OS X|Macintosh/, 'macOS'],
  [/CrOS/, 'ChromeOS'],
  [/Linux/, 'Linux'],
]

export const UNKNOWN_DEVICE = 'جهاز غير معروف'

/** اسم مقروء للجهاز من الـ User-Agent: «Chrome على Windows». لو مش معروف بنقول كده بدل ما نعرض النص الخام. */
export function deviceLabel(userAgent: string | null): string {
  if (userAgent === null || userAgent.trim() === '') return UNKNOWN_DEVICE
  const browser = BROWSERS.find(([pattern]) => pattern.test(userAgent))?.[1]
  const system = SYSTEMS.find(([pattern]) => pattern.test(userAgent))?.[1]
  if (browser !== undefined && system !== undefined) return `${browser} على ${system}`
  return browser ?? system ?? UNKNOWN_DEVICE
}

