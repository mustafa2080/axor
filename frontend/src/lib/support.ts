// الطلبات والإعلانات والدعوات (ADR-0066): أسماء الحالات، التحقق قبل الإرسال، ورسائل الأخطاء. دوال نقية للاختبار.
import type { AnnouncementLevel, TenantRole, TicketKind, TicketStatus } from '@axor/contracts'
import { ApiError } from '../api/client.ts'
import { errorMessage } from './labels.ts'
import type { ErrorMessageOptions } from './labels.ts'
import { daysPhrase } from './day-ruler.ts'
import type { StatusKind } from './ui-text.ts'

export const TICKET_KINDS: readonly TicketKind[] = ['question', 'technical', 'renewal', 'upgrade']
export const ticketKindLabel: Record<TicketKind, string> = {
  question: 'سؤال',
  technical: 'مشكلة فنية',
  renewal: 'تجديد اشتراك',
  upgrade: 'ترقية باقة',
}

export const TICKET_STATUSES: readonly TicketStatus[] = ['open', 'answered', 'closed']

/** الحالة بتقول مين اللي عليه الدور، من ناحية اللي بيقرا. */
export function ticketStatus(status: TicketStatus, reader: 'company' | 'platform'): { kind: StatusKind; label: string } {
  if (status === 'closed') return { kind: 'ended', label: 'مقفول' }
  if (status === 'open') return reader === 'platform' ? { kind: 'attention', label: 'مستني ردّك' } : { kind: 'pending', label: 'مستني رد AXOR' }
  return reader === 'company' ? { kind: 'attention', label: 'اترد عليه' } : { kind: 'active', label: 'اترد عليه' }
}

/** «ينتهي بعد 3 أيام». الرقم من الخادم بتوقيت المنصة: المتصفح ما بيحسبش أيام. */
export function endsInWords(days: number | null): string {
  if (days === null) return 'قرّب ينتهي'
  if (days <= 0) return 'ينتهي اليوم'
  return days === 1 ? 'ينتهي بكرة' : `ينتهي بعد ${daysPhrase(days)}`
}

export const LEVELS: readonly AnnouncementLevel[] = ['info', 'important']
export const levelLabel: Record<AnnouncementLevel, string> = { info: 'عادي', important: 'مهم' }

/** الإعلان لسه ظاهر للشركات؟ */
export function isLive(endsAt: string | null, now: number = Date.now()): boolean {
  return endsAt === null || Date.parse(endsAt) > now
}

export const SUBJECT_MAX = 150
export const MESSAGE_MAX = 4000
export const NOTICE_TITLE_MAX = 120
export const NOTICE_BODY_MAX = 1000

export const subjectProblem = (value: string): string | null =>
  value.trim().length >= 3 && value.trim().length <= SUBJECT_MAX ? null : `اكتب عنوان من 3 لـ ${SUBJECT_MAX} حرف.`

export const messageProblem = (value: string): string | null =>
  value.trim() === '' ? 'اكتب الرسالة.' : value.trim().length > MESSAGE_MAX ? `الرسالة طويلة. الحد ${MESSAGE_MAX} حرف.` : null

/** رسالة فشل عملية على طلب. الـ 409 له أسباب معروفة من الخادم. */
export function ticketError(error: unknown, options: ErrorMessageOptions = {}): string {
  if (error instanceof ApiError && error.code === 'CONFLICT') {
    if (error.message.includes('full')) return 'الطلب ده وصل لأقصى عدد رسايل. كمّل في طلب جديد.'
    if (error.message.includes('Too many')) return 'عندك 20 طلب مستني رد. كمّل في واحد منهم بدل ما تفتح جديد.'
    if (error.message.includes('closed')) return 'الطلب اتقفل. حدّث الصفحة.'
  }
  return errorMessage(error, 'general', options)
}

/** رسالة فشل دعوة عضو أو إنشاء شركة. */
export function invitationError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'PLAN_LIMIT_REACHED') return 'باقتك وصلت لأقصى عدد مستخدمين. عطّل عضو أو اسحب دعوة، أو رقّي الباقة.'
    if (error.code === 'CONFLICT') {
      if (error.message.includes('unanswered')) return 'عندك دعوات كتير لسه ما اتقبلتش. اسحب منها الأول.'
      if (error.message.includes('already joined')) return 'الشخص ده انضم خلاص. حدّث الصفحة.'
      if (error.message.includes('no owner waiting')) return 'الشركة ليها مالك دخل خلاص، وهو اللي بيجدّد الدعوات. حدّث الصفحة.'
      if (error.message.includes('not active')) return 'الشركة مش نشطة.'
      return 'البريد ده ما ينفعش يتدعى. اكتب بريد تاني.'
    }
  }
  return errorMessage(error, 'member')
}

/** الأدوار اللي المنفّذ يقدر يدعو بيها: المالك بأي دور، والمدير بعضو أو قراءة فقط (نفس قاعدة الخادم). */
export function invitableRoles(actorRole: string): TenantRole[] {
  if (actorRole === 'owner') return ['member', 'admin', 'read_only', 'owner']
  if (actorRole === 'admin') return ['member', 'read_only']
  return []
}
