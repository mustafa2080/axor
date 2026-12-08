// نموذج بيانات التواصل في ملف الشركة (نقي عشان يتختبر من غير متصفح). القواعد هنا نسخة من قواعد الخادم
// (backend/src/modules/company/company-profile.routes.ts) عشان الخطأ يظهر تحت الحقل قبل الإرسال؛ الخادم هو
// اللي بيفرضها فعلاً.
import type { CompanyContact, CompanyContactPatch } from '@axor/contracts'
import { ApiError } from '../api/client.ts'

export const CONTACT_FIELDS = ['email', 'phone', 'city', 'address', 'commercialRegistrationNo'] as const
export type ContactField = (typeof CONTACT_FIELDS)[number]

export type ContactDraft = Record<ContactField, string>
export type ContactErrors = Partial<Record<ContactField, string>>

export const contactLabel: Record<ContactField, string> = {
  email: 'البريد الإلكتروني للشركة',
  phone: 'التليفون',
  city: 'المدينة',
  address: 'العنوان',
  commercialRegistrationNo: 'رقم السجل التجاري',
}

export const CONTACT_MAX: Record<ContactField, number> = {
  email: 320,
  phone: 32,
  city: 100,
  address: 300,
  commercialRegistrationNo: 50,
}

/** الأدوار اللي الخادم بيسمح لها تعدّل بيانات التواصل (`tenant:update`): مالك الشركة ومديرها. */
export function canEditCompanyProfile(role: string | null | undefined): boolean {
  return role === 'owner' || role === 'admin'
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

/** قيم الحقول من الملف. أي حقل غايب أو مش نص بيبقى نص فاضي (الحقل ما يعرضش «null»). */
export function contactDraft(contact: Partial<CompanyContact> | null | undefined): ContactDraft {
  return {
    email: text(contact?.email),
    phone: text(contact?.phone),
    city: text(contact?.city),
    address: text(contact?.address),
    commercialRegistrationNo: text(contact?.commercialRegistrationNo),
  }
}

// الأرقام العربي والفارسي بتتحوّل لاتيني في الخادم قبل الفحص؛ نفس التحويل هنا عشان الفحص يطابق.
const asciiDigits = (value: string) => value.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (digit) => String(digit.charCodeAt(0) & 0xf))

/** القيمة زي ما هتتبعت: مقلّمة بس. التطبيع (حروف صغيرة للبريد، أرقام التليفون) بيعمله الخادم وبيرجّع الناتج. */
function normalized(_field: ContactField, value: string): string {
  return value.trim()
}

function fieldError(field: ContactField, value: string): string | null {
  if (value === '') return null
  switch (field) {
    case 'email':
      if (value.length > CONTACT_MAX.email) return `أقصى طول ${CONTACT_MAX.email} حرف.`
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? null : 'اكتب بريد إلكتروني صحيح، زي name@company.com.'
    case 'phone':
      return /^\+?\d{7,15}$/.test(asciiDigits(value).replace(/[\s\-.()]/g, '')) ? null : 'اكتب رقم من 7 لـ 15 رقم، وممكن يبدأ بـ +.'
    case 'commercialRegistrationNo': {
      const text = asciiDigits(value).replace(/\s+/g, ' ')
      if (text.length > CONTACT_MAX.commercialRegistrationNo) return `أقصى طول ${CONTACT_MAX.commercialRegistrationNo} حرف.`
      return /^[\p{L}\p{N}][\p{L}\p{N}\-/ ]*$/u.test(text) ? null : 'حروف وأرقام وشرطة وشرطة مايلة بس، ويبدأ بحرف أو رقم.'
    }
    default:
      return [...value].length > CONTACT_MAX[field] ? `أقصى طول ${CONTACT_MAX[field]} حرف.` : null
  }
}

/** أخطاء الحقول قبل الإرسال. الحقل الفاضي سليم (معناه «امسح القيمة»). */
export function validateContact(draft: ContactDraft): ContactErrors {
  const errors: ContactErrors = {}
  for (const field of CONTACT_FIELDS) {
    const error = fieldError(field, normalized(field, draft[field]))
    if (error !== null) errors[field] = error
  }
  return errors
}

/**
 * الحقول اللي اتغيّرت بس (الخادم بيرفض طلب من غير أي تغيير). الفاضي بيتبعت `null` (امسح). لو مفيش تغيير: `null`.
 */
export function contactPatch(original: Partial<CompanyContact> | null | undefined, draft: ContactDraft): CompanyContactPatch | null {
  const before = contactDraft(original)
  const patch: CompanyContactPatch = {}
  let changed = false
  for (const field of CONTACT_FIELDS) {
    const next = normalized(field, draft[field])
    if (next === before[field].trim()) continue
    patch[field] = next === '' ? null : next
    changed = true
  }
  return changed ? patch : null
}

const isField = (path: string): path is ContactField => (CONTACT_FIELDS as readonly string[]).includes(path)

/**
 * أخطاء التحقق اللي رجّعها الخادم موزّعة على الحقول (المسار هو اسم الحقل). الرسالة الإنجليزي ما بتتعرضش؛ كل
 * حقل بياخد جملة عربي ثابتة. null لو الخطأ مش خطأ تحقق على حقل معروف (الصفحة تعرض الرسالة العامة).
 */
export function serverContactErrors(error: unknown): ContactErrors | null {
  if (!(error instanceof ApiError) || error.code !== 'VALIDATION_ERROR' || !Array.isArray(error.details)) return null
  const errors: ContactErrors = {}
  for (const issue of error.details as { path?: unknown }[]) {
    const path = typeof issue?.path === 'string' ? issue.path : ''
    if (isField(path)) errors[path] = `القيمة دي مش مقبولة. راجع ${contactLabel[path]}.`
  }
  return Object.keys(errors).length === 0 ? null : errors
}
