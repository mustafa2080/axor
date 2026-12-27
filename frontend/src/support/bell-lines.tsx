import type { CompanyNotification, StaffNotification } from '../api/support.ts'
import { companyHref } from '../lib/dashboard.ts'
import { endsInWords } from '../lib/support.ts'
import type { BellLine } from './NotificationBell.tsx'

const ticketHref = (id: string) => `#/tickets?id=${encodeURIComponent(id)}`

/** سطر في جرس الشركة: إعلان، أو رد على طلب، أو اشتراك قرّب يخلص. */
export function companyLine(item: CompanyNotification): BellLine {
  switch (item.kind) {
    case 'ticket_reply':
      return { href: ticketHref(item.id), text: <>رد جديد على «<bdi>{item.title}</bdi>»</> }
    case 'renewal':
      return { href: '#/', text: <>اشتراك <bdi>{item.title}</bdi> {endsInWords(item.daysRemaining)}</> }
    default:
      return { text: <bdi>{item.title}</bdi>, body: item.body }
  }
}

/** سطر في جرس موظف المنصة: طلب مستني رد، أو اشتراك شركة قرّب يخلص. */
export function staffLine(item: StaffNotification): BellLine {
  return item.kind === 'renewal'
    ? { href: companyHref(item.tenantId), text: <>اشتراك «<bdi>{item.tenantName}</bdi>» في <bdi>{item.title}</bdi> {endsInWords(item.daysRemaining)}</> }
    : { href: ticketHref(item.id), text: <>طلب من «<bdi>{item.tenantName}</bdi>»: <bdi>{item.title}</bdi></> }
}
