// مستخدمو المنصة: الصلاحيات، الأخطاء، أول دخول، وأسماء الأحداث.
import type { PlatformRole } from '@axor/contracts'
import { ApiError } from '../../api/client.ts'
import { errorMessage } from '../labels.ts'
import { MISSING } from './missing.ts'

// ---------- مستخدمو المنصة ----------

const PERMISSION_LABELS: Readonly<Record<string, string>> = {
  'platform:tenants:read': 'عرض الشركات وملفاتها',
  'platform:tenants:manage': 'تعديل بيانات الشركات وتعليقها',
  'platform:plans:manage': 'إدارة الأنظمة والباقات والأسعار',
  'platform:subscriptions:read': 'عرض الاشتراكات والتجديدات',
  'platform:subscriptions:manage': 'تجديد وتفعيل وإلغاء الاشتراكات',
  'platform:users:read': 'عرض أعضاء الشركات',
  'platform:audit:read': 'قراءة سجل التدقيق',
  'platform:site:manage': 'تعديل محتوى الموقع',
  'platform:tenant-data:access': 'الدخول على بيانات شركة (إجراء مسجّل)',
  'platform:users:manage': 'إدارة مستخدمي المنصة',
  'platform:settings:read': 'عرض إعدادات المنصة',
  'platform:export': 'تصدير CSV',
  'platform:support:manage': 'الرد على طلبات الشركات',
  'platform:announcements:manage': 'نشر الإعلانات للشركات',
  'support:read': 'قراءة طلبات الشركة وإشعاراتها',
  'support:write': 'إرسال طلبات لـ AXOR',
}

export function permissionLabel(permission: string): { text: string; translated: boolean } {
  return Object.hasOwn(PERMISSION_LABELS, permission) ? { text: PERMISSION_LABELS[permission] ?? permission, translated: true } : { text: permission, translated: false }
}

export const PLATFORM_ROLES: readonly PlatformRole[] = ['owner', 'admin', 'support']

/** صفوف جدول الصلاحيات: كل صلاحية ظهرت عند أي دور، ومين عنده إيه. الترتيب بترتيب المالك ثم الباقي. */
export function permissionRows(platform: Partial<Record<string, readonly string[]>> | null | undefined): Array<{ permission: string; roles: Record<PlatformRole, boolean> }> {
  const seen: string[] = []
  for (const role of PLATFORM_ROLES) for (const permission of platform?.[role] ?? []) if (!seen.includes(permission)) seen.push(permission)
  return seen.map((permission) => ({
    permission,
    roles: {
      owner: (platform?.owner ?? []).includes(permission),
      admin: (platform?.admin ?? []).includes(permission),
      support: (platform?.support ?? []).includes(permission),
    },
  }))
}

const PASSWORD_ISSUES: Readonly<Record<string, string>> = {
  'Password is too short': 'كلمة السر قصيرة (12 حرف على الأقل).',
  'Password is too long': 'كلمة السر طويلة (128 حرف كحد أقصى).',
  'Password is too common': 'كلمة السر شائعة جداً. اختار كلمة أصعب.',
  'Password must not contain the email address': 'كلمة السر ما ينفعش تحتوي على البريد الإلكتروني.',
  'Password must not contain your email address': 'كلمة السر ما ينفعش تحتوي على البريد الإلكتروني.',
}

export type StaffError = { field: 'currentPassword' | 'password' | 'email' | null; message: string }

/** رسالة عربي واضحة لأخطاء إدارة مستخدمي المنصة، ومعاها الحقل اللي الخطأ يخصه لو معروف. */
export function staffError(error: unknown): StaffError {
  if (error instanceof ApiError) {
    if (error.code === 'INVALID_CURRENT_PASSWORD') return { field: 'currentPassword', message: 'كلمة السر غير صحيحة' }
    if (error.code === 'CONFLICT') {
      if (error.message.includes('own role or status')) return { field: null, message: 'ما ينفعش تغيّر دورك أو حالتك بنفسك. اطلب من مالك تاني.' }
      if (error.message.includes('at least one active owner')) return { field: null, message: 'ما ينفعش: لازم يفضل في المنصة مالك نشط واحد على الأقل.' }
      if (error.message.includes('Two-step verification is not on')) return { field: null, message: 'التحقق بخطوتين مش مفعّل للحساب ده (ممكن حد لغاه). حدّث القائمة.' }
      if (error.message.includes('already exists')) return { field: 'email', message: 'البريد ده مسجّل بالفعل لمستخدم تاني.' }
      return { field: null, message: 'العملية دي مش متاحة لحالة الحساب الحالية (ممكن حد غيّرها). حدّث القائمة وجرّب تاني.' }
    }
    if (error.code === 'VALIDATION_ERROR' && Array.isArray(error.details)) {
      for (const issue of error.details as Array<{ path?: unknown; message?: unknown }>) {
        if (issue.path === 'password' && typeof issue.message === 'string') {
          return { field: 'password', message: PASSWORD_ISSUES[issue.message] ?? 'كلمة السر مش مطابقة لسياسة كلمات السر.' }
        }
        if (issue.path === 'email') return { field: 'email', message: 'اكتب بريد إلكتروني صحيح.' }
      }
    }
    if (error.code === 'FORBIDDEN') return { field: null, message: 'إدارة مستخدمي المنصة للمالك بس.' }
  }
  return { field: null, message: errorMessage(error) }
}

// ---------------------------------------------------------------------------------------------
// أول دخول لموظف جديد (ADR-0048)
// ---------------------------------------------------------------------------------------------

export interface FirstPasswordProblems {
  current: string | null
  password: string | null
  confirm: string | null
}

/** مشاكل نموذج «غيّر كلمة السر الأولية»: الحالية مطلوبة، والجديدة لازم تختلف عنها (الخادم بيرفض نفس الكلمة). */
export function firstPasswordProblems(current: string, password: string, pair: { password: string | null; confirm: string | null }): FirstPasswordProblems {
  const same = current !== '' && pair.password === null && password === current
  return {
    current: current === '' ? 'اكتب كلمة السر اللي استلمتها.' : null,
    password: same ? 'اختار كلمة مختلفة عن اللي استلمتها.' : pair.password,
    confirm: pair.confirm,
  }
}

/** الحساب لسه بكلمة سر اختارها غيره؟ غياب الحقل (خادم أقدم) معناه لأ. */
export function mustChangePassword(user: { mustChangePassword?: boolean | null } | null | undefined): boolean {
  return user?.mustChangePassword === true
}

// ---------------------------------------------------------------------------------------------
// أسماء الأحداث في ملف الشركة
// ---------------------------------------------------------------------------------------------

/** الأحداث اللي قاموس سجل التدقيق العام لسه ما فيهوش اسم ليها (أحداث لوحة التحكم الجديدة). */
const ACTIVITY_LABELS: Readonly<Record<string, string>> = {
  'subscription.plan_changed': 'تغيير الباقة',
  'tenant.profile_updated': 'تعديل بيانات الشركة من المنصة',
  'tenant.contact_updated': 'تعديل بيانات التواصل من الشركة',
  'tenant.closed': 'إغلاق الشركة',
  'platform_user.created': 'إنشاء مستخدم منصة',
  'platform_user.role_changed': 'تغيير دور مستخدم منصة',
  'platform_user.disabled': 'تعطيل مستخدم منصة',
  'platform_user.enabled': 'تفعيل مستخدم منصة',
  'export.companies': 'تصدير قائمة الشركات',
  'export.renewals': 'تصدير قائمة التجديدات',
}

/**
 * اسم الحدث بالعربي. `known` هو قاموس سجل التدقيق العام (بيرجّع الكود نفسه لو مش عارفه). حدث مالوش اسم
 * في القاموسين بيتكتب «حدث آخر» ومعاه كوده، فمفيش حدث بيختفي ومفيش كود بيتعرض لوحده كأنه عنوان.
 */
export function activityLabel(code: string | null | undefined, known: (code: string) => string): string {
  if (typeof code !== 'string' || code.trim() === '') return MISSING
  const own = ACTIVITY_LABELS[code]
  if (own !== undefined) return own
  const general = known(code)
  return general === code ? `حدث آخر (${code})` : general
}
