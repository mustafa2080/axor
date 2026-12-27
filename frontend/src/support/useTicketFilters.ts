import type { TicketFilters } from '../api/support.ts'
import { byOption, byText, filtersHref } from '../lib/list-filters.ts'
import { TICKET_KINDS, TICKET_STATUSES } from '../lib/support.ts'
import { useFilters } from '../lib/useFilters.ts'

export type TicketView = 'all' | (typeof TICKET_STATUSES)[number]
export const TICKET_VIEWS: readonly TicketView[] = ['all', ...TICKET_STATUSES]
const FILTERS = { q: byText, kind: byOption(TICKET_KINDS), status: byOption(TICKET_VIEWS) }
const LIST = '#/tickets'

/**
 * فلاتر الطلبات من الرابط. `start` = الحالة اللي القائمة بتفتح عليها، والبحث بيدوّر في كل الحالات إلا لو اتحدد غير كده.
 * رابط الطلب شايل الفلاتر معاه، فالرجوع منه بيرجّع نفس القائمة.
 */
export function useTicketFilters(start: TicketView) {
  const { values, key, active, set, clear } = useFilters(FILTERS)
  const usual: TicketView = values.q === null ? start : 'all'
  const view = values.status ?? usual
  const filters: TicketFilters = { q: values.q, kind: values.kind, status: view === 'all' ? null : view }
  return {
    filters,
    view,
    key,
    active,
    clear,
    set,
    setView: (next: TicketView) => set({ status: next === usual ? null : next }),
    listHref: filtersHref(LIST, values),
    hrefOf: (ticket: { id: string }) => filtersHref(LIST, { ...values, id: ticket.id }),
  }
}
