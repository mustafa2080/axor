import { UNKNOWN_DEVICE, deviceLabel } from './account-security.ts'
import { EMPTY, formatDate } from './format.ts'

// أسماء أحداث سجل التدقيق بالعربي. الأكواد نفسها (auth.login...) هي المرجع في الباك (backend/src).
// أي كود مش في القائمة (حدث جديد لسه ما اتترجمش) بيتعرض بكوده زي ما هو، فمفيش حدث بيختفي من السجل.
export const AUDIT_ACTION_LABELS: Record<string, string> = {
  'auth.login': 'تسجيل دخول',
  'auth.login_failed': 'محاولة دخول فاشلة',
  'auth.logout': 'تسجيل خروج',
  'auth.refresh_reuse_detected': 'اشتباه في سرقة جلسة',
  'auth.password_changed': 'تغيير كلمة السر',
  'auth.password_change_failed': 'محاولة فاشلة لتغيير كلمة السر',
  'auth.profile_updated': 'تعديل الملف الشخصي',
  'auth.password_reset_requested': 'طلب استرجاع كلمة السر',
  'auth.password_reset_completed': 'تعيين كلمة مرور جديدة بالرابط',
  'auth.email_verification_requested': 'طلب رابط تأكيد البريد',
  'auth.email_verified': 'تأكيد البريد',
  'auth.sessions_revoked': 'خروج من الأجهزة التانية',
  'auth.step_up_failed': 'فشل تأكيد كلمة السر قبل إجراء حساس',
  'auth.mfa_setup_started': 'بدء إعداد التحقق بخطوتين',
  'auth.mfa_enabled': 'تفعيل التحقق بخطوتين',
  'auth.mfa_verified': 'دخول بكود التحقق بخطوتين',
  'auth.mfa_failed': 'كود تحقق بخطوتين غلط',
  'auth.mfa_recovery_used': 'دخول بكود استرجاع',
  'auth.mfa_recovery_regenerated': 'إعادة توليد أكواد الاسترجاع',
  'platform_user.mfa_reset': 'إلغاء التحقق بخطوتين لمستخدم منصة',
  'tenant.registered': 'تسجيل شركة جديدة',
  'tenant.suspended': 'تعليق شركة',
  'tenant.reactivated': 'إعادة تفعيل شركة',
  'tenant.contact_updated': 'تعديل بيانات تواصل شركة',
  'tenant.profile_updated': 'تعديل ملف شركة',
  'platform_user.created': 'إضافة مستخدم منصة',
  'platform_user.role_changed': 'تغيير دور مستخدم منصة',
  'platform_user.disabled': 'تعطيل مستخدم منصة',
  'platform_user.enabled': 'إعادة تفعيل مستخدم منصة',
  'export.companies': 'تصدير الشركات CSV',
  'export.renewals': 'تصدير التجديدات CSV',
  'member.invited': 'دعوة عضو',
  'member.invitation_renewed': 'رابط دعوة جديد لعضو',
  'member.invitation_canceled': 'سحب دعوة عضو',
  'member.joined': 'عضو قبل الدعوة وانضم',
  'tenant.created_by_staff': 'إنشاء شركة من المنصة',
  'tenant.owner_invitation_renewed': 'رابط دعوة جديد لصاحب الشركة',
  'support.ticket_opened': 'فتح طلب',
  'support.ticket_replied': 'رد الشركة على طلب',
  'support.ticket_answered': 'رد المنصة على طلب',
  'support.ticket_closed': 'قفل طلب',
  'announcement.published': 'نشر إعلان',
  'announcement.edited': 'تعديل إعلان',
  'announcement.ended': 'إيقاف إعلان',
  'announcement.deleted': 'مسح إعلان',
  'member.role_changed': 'تغيير دور عضو',
  'member.disabled': 'تعطيل عضو',
  'member.enabled': 'إعادة تفعيل عضو',
  'subscription.trial_started': 'بدء تجربة',
  'subscription.activated': 'تفعيل اشتراك',
  'subscription.renewed': 'تجديد اشتراك',
  'subscription.trial_extended': 'تمديد تجربة',
  'subscription.plan_changed': 'تغيير باقة اشتراك',
  'subscription.canceled': 'إلغاء اشتراك',
  'subscription.expired': 'انتهاء اشتراك',
  'catalog.product_created': 'إنشاء نظام',
  'catalog.product_updated': 'تعديل نظام',
  'catalog.activity_created': 'إنشاء نشاط',
  'catalog.activity_updated': 'تعديل نشاط',
  'catalog.plan_created': 'إنشاء باقة',
  'catalog.plan_version_created': 'إصدار جديد للباقة',
  'catalog.plan_updated': 'تعديل باقة',
  'site.home_updated': 'تعديل الصفحة الرئيسية',
  'site.home_reset': 'استرجاع الصفحة الرئيسية للافتراضي',
  'site.page_updated': 'تعديل صفحة معلومات (أسئلة/تواصل/شروط/خصوصية)',
  'site.page_reset': 'إلغاء نشر صفحة معلومات',
  'site.media_uploaded': 'رفع صورة لمكتبة الموقع',
  'site.media_deleted': 'مسح صورة من مكتبة الموقع',
}

export const AUDIT_ACTIONS = Object.keys(AUDIT_ACTION_LABELS)

export function auditActionLabel(action: string): string {
  return AUDIT_ACTION_LABELS[action] ?? action
}

/** أحداث بتدل على خطر أمني أو فشل، فبتتعرض بلون تحذير. */
const WARNING_ACTIONS = new Set([
  'auth.login_failed',
  'auth.refresh_reuse_detected',
  'auth.password_change_failed',
  'auth.step_up_failed',
])

export function isWarningAction(action: string): boolean {
  return WARNING_ACTIONS.has(action)
}

const TARGET_LABELS: Readonly<Record<string, string>> = {
  tenant: 'شركة',
  user: 'مستخدم',
  platform_user: 'مستخدم منصة',
  subscription: 'اشتراك',
  plan: 'باقة',
  product: 'نظام',
  activity: 'نشاط',
  site_setting: 'محتوى الموقع',
  site_media: 'صورة في مكتبة الموقع',
  session: 'جلسة',
  ticket: 'طلب',
  announcement: 'إعلان',
  export: 'تصدير',
}

/** نوع الهدف بالعربي. نوع مش معروف: «هدف آخر» والكود نفسه بيتعرض جنبه كنص ثانوي (`code`). */
export function auditTargetLabel(type: string | null | undefined): { text: string; code: string | null } | null {
  if (typeof type !== 'string' || type.trim() === '') return null
  return Object.hasOwn(TARGET_LABELS, type) ? { text: TARGET_LABELS[type] ?? type, code: null } : { text: 'هدف آخر', code: type }
}

const DETAIL_KEYS: Readonly<Record<string, string>> = {
  reason: 'السبب',
  from: 'من',
  to: 'إلى',
  role: 'الدور',
  field: 'الحقل',
  cleared: 'اتمسح',
  revoked: 'جلسات اتلغت',
  kind: 'النوع',
  level: 'الأهمية',
  everyone: 'لكل الشركات',
  ownerId: 'معرّف صاحب الشركة',
  productCode: 'النظام',
  planCode: 'الباقة',
  days: 'الأيام',
  ip: 'عنوان IP',
  userAgent: 'المتصفح',
  for: 'للعملية',
  familyId: 'مجموعة الجلسات',
  fields: 'الحقول',
  within: 'المدى',
  includeOverdue: 'مع المتأخر',
  status: 'الحالة',
  rows: 'عدد الصفوف',
  truncated: 'اتقصّ عند الحد',
  periodEnd: 'نهاية الفترة',
  previousPeriodEnd: 'النهاية السابقة',
  trialEndsAt: 'نهاية التجربة',
  trialDays: 'أيام التجربة',
  email: 'البريد الإلكتروني',
  mode: 'الطريقة',
  fromPlanCode: 'من باقة',
  toPlanCode: 'إلى باقة',
  title: 'العنوان',
  search: 'البحث',
}

const DETAIL_VALUES: Readonly<Record<string, string>> = {
  trialing: 'تجربة',
  active: 'نشط',
  past_due: 'متأخر السداد',
  canceled: 'ملغي',
  expired: 'منتهي',
  suspended: 'معلّقة',
  closed: 'مغلقة',
  owner: 'مالك',
  admin: 'مدير',
  member: 'عضو',
  read_only: 'قراءة فقط',
  support: 'دعم',
  invited: 'مدعو',
  disabled: 'معطّل',
  invalid_current_password: 'كلمة السر الحالية غير صحيحة',
  full_name: 'الاسم',
  // قيم `for` في «فشل تأكيد كلمة السر»: العملية اللي كانت هتتنفّذ.
  'tenant.suspend': 'تعليق شركة',
  'platform_user.create': 'إضافة مستخدم منصة',
  'platform_user.change_role': 'تغيير دور مستخدم منصة',
  'platform_user.disable': 'تعطيل مستخدم منصة',
  'platform_user.enable': 'إعادة تفعيل مستخدم منصة',
  'platform_user.reset_mfa': 'إلغاء التحقق بخطوتين لمستخدم منصة',
  question: 'سؤال',
  technical: 'مشكلة فنية',
  renewal: 'تجديد اشتراك',
  upgrade: 'ترقية باقة',
  info: 'عادي',
  important: 'مهم',
  all: 'الكل',
  days: 'بعدد أيام',
  until: 'لتاريخ محدد',
  missing_end_date: 'من غير تاريخ انتهاء',
  // أسماء حقول الإعلان وبيانات التواصل في `fields`.
  title: 'العنوان',
  body: 'النص',
  level: 'الأهمية',
  endsAt: 'المدة',
  email: 'البريد الإلكتروني',
  phone: 'التليفون',
  city: 'المدينة',
  address: 'العنوان',
  commercialRegistrationNo: 'رقم السجل التجاري',
  true: 'نعم',
  false: 'لا',
}

const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/

/** قيمة واحدة مقروءة: الحالات والأدوار بالعربي، التاريخ بصيغة الواجهة، والقايمة بفواصل. */
function detailValue(value: unknown): string {
  if (value === null || value === undefined) return 'غير محدد'
  if (Array.isArray(value)) return value.length === 0 ? 'مفيش' : value.map(detailValue).join('، ')
  if (typeof value === 'object') return JSON.stringify(value)
  const text = String(value)
  if (Object.hasOwn(DETAIL_VALUES, text)) return DETAIL_VALUES[text] ?? text
  if (typeof value === 'string' && ISO_DATE_TIME.test(value)) {
    const date = formatDate(value)
    return date === EMPTY ? text : date
  }
  return text
}

export interface AuditDetail {
  /** عنوان عربي، أو المفتاح نفسه لو مالوش عنوان (ساعتها `raw` = true ويتعرض LTR). */
  label: string
  raw: boolean
  value: string
  /** القيمة الكاملة لو المعروض مختصر. */
  full?: string
}

/** تفاصيل الحدث كأزواج «عنوان: قيمة» مقروءة. القيم المعروفة (حالات، أدوار) بالعربي، والباقي زي ما هو. */
export function auditDetails(metadata: Record<string, unknown> | null | undefined): AuditDetail[] {
  if (metadata === null || metadata === undefined || typeof metadata !== 'object') return []
  return Object.entries(metadata).map(([key, value]) => {
    const known = Object.hasOwn(DETAIL_KEYS, key)
    // نص المتصفح الخام سطرين من الأرقام: «Chrome على Windows» هي المعلومة، والنص الكامل في `full`. برنامج مش معروف
    // (أداة، سكربت) بيفضل بنصه: ده بالظبط اللي اللي بيراجع السجل محتاج يشوفه.
    const device = key === 'userAgent' && typeof value === 'string' ? deviceLabel(value) : UNKNOWN_DEVICE
    const agent = device !== UNKNOWN_DEVICE
    return { label: known ? (DETAIL_KEYS[key] ?? key) : key, raw: !known, value: agent ? device : detailValue(value), ...(agent && { full: String(value) }) }
  })
}

const MAX_DETAILS = 160

/** تفاصيل الحدث (metadata) في سطر واحد للعرض فقط. null لو مفيش تفاصيل. */
export function formatAuditDetails(metadata: Record<string, unknown> | null): string | null {
  if (metadata === null || Object.keys(metadata).length === 0) return null
  // «المفتاح: القيمة» مفصولة بفاصلة، بدل JSON خام. القيمة المركّبة بس هي اللي بتتكتب JSON.
  const text = auditDetails(metadata)
    .map((detail) => `${detail.label}: ${detail.value}`)
    .join('، ')
  return text.length > MAX_DETAILS ? `${text.slice(0, MAX_DETAILS - 1)}…` : text
}
