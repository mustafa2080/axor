// صفحة الإعدادات والمنطقة الزمنية.
import type { PlatformSettings } from '@axor/contracts'
import { NOUNS, countList, countPhrase } from '../plural.ts'
import type { Noun } from '../plural.ts'
import { MISSING } from './missing.ts'

// ---------- المنطقة الزمنية ----------

const ZONE_CITIES: Readonly<Record<string, string>> = {
  'Africa/Cairo': 'القاهرة',
  'Asia/Riyadh': 'الرياض',
  'Asia/Dubai': 'دبي',
  'Asia/Kuwait': 'الكويت',
  'Asia/Qatar': 'الدوحة',
  'Asia/Bahrain': 'المنامة',
  'Asia/Amman': 'عمّان',
  'Asia/Beirut': 'بيروت',
  'Asia/Baghdad': 'بغداد',
  'Africa/Tripoli': 'طرابلس',
  'Africa/Tunis': 'تونس',
  'Africa/Algiers': 'الجزائر',
  'Africa/Casablanca': 'الدار البيضاء',
  'Africa/Khartoum': 'الخرطوم',
  'Europe/Istanbul': 'إسطنبول',
  'Europe/London': 'لندن',
  UTC: 'التوقيت العالمي UTC',
}

/** اسم المنطقة الزمنية للقراءة: «القاهرة» لـ `Africa/Cairo`؛ منطقة مش في القائمة بترجع بمعرّفها، والغايب null. */
export function zoneName(timeZone: unknown): string | null {
  if (typeof timeZone !== 'string' || timeZone.trim() === '') return null
  return Object.hasOwn(ZONE_CITIES, timeZone) ? (ZONE_CITIES[timeZone] ?? timeZone) : timeZone
}

/** «بتوقيت القاهرة»؛ الغايب «بتوقيت المنصة». */
export function zonePhrase(timeZone: unknown): string {
  return `بتوقيت ${zoneName(timeZone) ?? 'المنصة'}`
}

// ---------- الإعدادات ----------

export interface SettingRow {
  key: string
  label: string
  value: string
  /** القيمة لاتينية (كود أو منطقة زمنية) فتتعرض LTR. */
  latin: boolean
  /** القيمة الخام من الخادم لما `value` اسم عربي ليها: بتتعرض ثانوية جنبه. */
  raw?: string
  note: string
}

const ENVIRONMENTS: Readonly<Record<string, string>> = { production: 'تشغيل فعلي', development: 'تطوير', test: 'اختبار' }
const MAIL_TRANSPORTS: Readonly<Record<string, string>> = { console: 'سجل الخادم، من غير إرسال فعلي', log: 'سجل الخادم، من غير إرسال فعلي', smtp: 'خادم بريد SMTP' }

/** قيمة كود من الخادم: الاسم العربي لو معروف والكود ثانوي، وإلا الكود نفسه. */
function coded(table: Readonly<Record<string, string>>, value: unknown): Pick<SettingRow, 'value' | 'latin' | 'raw'> {
  if (typeof value !== 'string' || value.trim() === '') return { value: MISSING, latin: false }
  return Object.hasOwn(table, value) ? { value: table[value] ?? value, latin: false, raw: value } : { value, latin: true }
}

const yesNo = (value: unknown): string => (value === true ? 'مفعّل' : value === false ? 'متوقف' : MISSING)
const numberOr = (value: unknown, noun: Noun): string => (typeof value === 'number' && Number.isFinite(value) ? countPhrase(value, noun) : MISSING)

/** صفوف صفحة الإعدادات من رد الخادم. أي حقل غايب (خادم أقدم) بيتعرض «غير محدد» بدل ما الصفحة تقع. */
export function settingRows(settings: Partial<PlatformSettings> | null | undefined): SettingRow[] {
  const lead = settings?.renewalReminders?.leadDays
  const minutes = settings?.sessions?.accessTokenTtlSeconds
  return [
    { key: 'environment', label: 'البيئة', ...coded(ENVIRONMENTS, settings?.environment), note: 'وضع تشغيل الخادم.' },
    { key: 'timeZone', label: 'المنطقة الزمنية', ...coded(ZONE_CITIES, settings?.timeZone), note: 'كل «اليوم» و«باقي كام يوم» في اللوحة محسوب على المنطقة دي.' },
    { key: 'instances', label: 'عدد نسخ الخادم', value: numberOr(settings?.instances, NOUNS.instance), latin: false, note: 'عدد النسخ اللي حدود المعدل بتتقسم عليها.' },
    {
      key: 'sharedState',
      label: 'الحالة المشتركة',
      value: settings?.sharedState === 'database' ? 'قاعدة البيانات' : settings?.sharedState === 'memory' ? 'ذاكرة كل نسخة' : MISSING,
      latin: false,
      note: 'مكان عدّادات محاولات الدخول والمهام: لازم «قاعدة البيانات» لو في أكتر من نسخة.',
    },
    { key: 'accountEmail', label: 'بريد الحسابات', value: yesNo(settings?.accountEmail?.enabled), latin: false, note: 'رسائل استرجاع كلمة السر وتأكيد البريد.' },
    { key: 'emailTransport', label: 'طريقة إرسال البريد', ...coded(MAIL_TRANSPORTS, settings?.accountEmail?.transport), note: 'القناة اللي الخادم بيبعت بيها الرسائل.' },
    { key: 'reminders', label: 'تذكير التجديد', value: yesNo(settings?.renewalReminders?.enabled), latin: false, note: 'رسالة للشركة قبل نهاية اشتراكها.' },
    {
      key: 'leadDays',
      label: 'مواعيد التذكير',
      value: Array.isArray(lead) && lead.length > 0 ? `قبل النهاية بـ ${countList(lead, NOUNS.day)}` : MISSING,
      latin: false,
      note: 'كام يوم قبل تاريخ النهاية بيتبعت التذكير.',
    },
    {
      key: 'accessToken',
      label: 'مدة جلسة الدخول القصيرة',
      value: typeof minutes === 'number' && Number.isFinite(minutes) ? countPhrase(Math.round(minutes / 60), NOUNS.minute) : MISSING,
      latin: false,
      note: 'بعدها المتصفح بيجدد الجلسة تلقائي من غير ما المستخدم يحس.',
    },
    { key: 'refreshToken', label: 'مدة البقاء مسجّل', value: numberOr(settings?.sessions?.refreshTokenTtlDays, NOUNS.day), latin: false, note: 'بعدها لازم تسجيل دخول من جديد.' },
    {
      key: 'trials',
      label: 'مدة التجربة',
      value: settings?.trials?.source === 'plan_version' ? 'من إصدار الباقة' : MISSING,
      latin: false,
      note: 'عدد أيام التجربة بيتحدد في كل باقة، مش إعداد عام.',
    },
  ]
}
