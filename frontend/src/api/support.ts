import type {
  AdminTicket,
  AdminTicketDetail,
  Announcement,
  AnnouncementLevel,
  CompanyNotification,
  StaffNotification,
  Ticket,
  TicketDetail,
  TicketKind,
  TicketStatus,
} from '@axor/contracts'
import { api, apiPage, apiVoid } from './client.ts'
import { listPage } from './list.ts'

// طلبات الشركات والإعلانات والإشعارات (ADR-0066). الشركة هي اللي في الجلسة، فمفيش معرّف شركة في أي طلب منها.
export type { AdminTicket, AdminTicketDetail, Announcement, AnnouncementLevel, CompanyNotification, StaffNotification, Ticket, TicketDetail, TicketKind, TicketStatus } from '@axor/contracts'

export type { CursorPage } from './list.ts'

const PAGE_SIZE = 20

export interface TicketFilters {
  q: string | null
  status: TicketStatus | null
  kind: TicketKind | null
}

const at = (base: string, id: string, action = '') => `${base}/${encodeURIComponent(id)}${action}`

// ---------- الشركة ----------
export const listTickets = (filters: TicketFilters, cursor: string | null) => listPage<Ticket>('/company/tickets', { limit: PAGE_SIZE, ...filters, cursor })
export const getTicket = (id: string) => api<TicketDetail>('GET', at('/company/tickets', id))
export const openTicket = (body: { kind: TicketKind; subject: string; message: string }, idempotencyKey: string) =>
  api<TicketDetail>('POST', '/company/tickets', body, { idempotencyKey })
export const replyToTicket = (id: string, message: string, idempotencyKey: string) =>
  api<TicketDetail>('POST', at('/company/tickets', id, '/messages'), { message }, { idempotencyKey })
export const closeTicket = (id: string) => api<TicketDetail>('POST', at('/company/tickets', id, '/close'))

/** الجرس: نفس الشكل للشركة ولموظف المنصة، من مسارين مختلفين. */
export interface NotificationsApi<T> {
  read: () => Promise<{ items: T[]; unread: number }>
  seen: (until: string) => Promise<void>
}
const notificationsAt = <T>(base: string): NotificationsApi<T> => ({
  read: async () => {
    const result = await apiPage<T[], { unread?: number } | undefined>(base)
    return { items: Array.isArray(result.data) ? result.data : [], unread: result.meta?.unread ?? 0 }
  },
  seen: (until) => apiVoid('POST', `${base}/seen`, { until }),
})
export const companyNotifications = notificationsAt<CompanyNotification>('/company/notifications')

// ---------- المنصة ----------
export const listAdminTickets = (filters: TicketFilters, cursor: string | null) => listPage<AdminTicket>('/admin/tickets', { limit: PAGE_SIZE, ...filters, cursor })
export const staffNotifications = notificationsAt<StaffNotification>('/admin/notifications')
export const countWaitingTickets = () => api<{ waiting: number }>('GET', '/admin/tickets/waiting').then((data) => data.waiting)
export const getAdminTicket = (id: string) => api<AdminTicketDetail>('GET', at('/admin/tickets', id))
export const answerTicket = (id: string, message: string, idempotencyKey: string) =>
  api<AdminTicketDetail>('POST', at('/admin/tickets', id, '/messages'), { message }, { idempotencyKey })
export const closeAdminTicket = (id: string) => api<AdminTicketDetail>('POST', at('/admin/tickets', id, '/close'))

export const listAnnouncements = (state: 'live' | 'ended' | null, cursor: string | null) => listPage<Announcement>('/admin/announcements', { limit: PAGE_SIZE, state, cursor })
export const publishAnnouncement = (
  body: { tenantId: string | null; level: AnnouncementLevel; title: string; body: string; days: number | null },
  idempotencyKey: string,
) => api<Announcement>('POST', '/admin/announcements', body, { idempotencyKey })
export const endAnnouncement = (id: string) => api<Announcement>('POST', at('/admin/announcements', id, '/end'))
/** تعديل إعلان ظاهر: الحقول اللي اتغيّرت بس. اللي وقف ما بيرجعش (409). */
export const editAnnouncement = (id: string, patch: Partial<{ level: AnnouncementLevel; title: string; body: string; days: number | null }>) =>
  api<Announcement>('PATCH', at('/admin/announcements', id), patch)
export const deleteAnnouncement = (id: string) => apiVoid('DELETE', at('/admin/announcements', id))
