import type { CursorPage, Ticket, TicketFilters } from '../api/support.ts'
import { LoadGate } from '../dashboard/parts.tsx'
import { useLoad } from '../dashboard/useLoad.ts'
import { DateTimeText } from '../components/Value.tsx'
import { FilterBar, NoMatch, SearchField, SelectField } from '../components/FilterBar.tsx'
import { DataTable, EmptyState, Pager, Section, Status } from '../components/ui.tsx'
import type { Column } from '../components/ui.tsx'
import { TICKET_KINDS, ticketKindLabel, ticketStatus } from '../lib/support.ts'
import { CompanyLink } from './CompanyLink.tsx'
import type { CompanyRef } from './CompanyLink.tsx'
import { useCursorTrail } from '../lib/useCursorTrail.ts'
import { TICKET_VIEWS } from './useTicketFilters.ts'
import type { useTicketFilters } from './useTicketFilters.ts'
import './support.css'

/** قائمة الطلبات ببحث وفلاتر والتنقل بالمؤشر، مشتركة بين الشركة والمنصة. `company` = عمود الشركة للمنصة (رابط في الجدول، واسم بس على
 * الموبايل: الصف كله رابط للطلب، ورابط جوه رابط بيفتح الصفحة الغلط). `empty` = الكلام لما القائمة فاضية من غير فلاتر. */
export function TicketList<T extends Ticket>({
  reader,
  search,
  view: { filters, view, key, active, set, setView, clear, hrefOf },
  load,
  company,
  empty,
}: {
  reader: 'company' | 'platform'
  search: string
  view: ReturnType<typeof useTicketFilters>
  load: (filters: TicketFilters, cursor: string | null) => Promise<CursorPage<T>>
  company?: (ticket: T) => CompanyRef
  empty: string
}) {
  const trail = useCursorTrail(key)
  const { state, retry, refreshing } = useLoad(`${key}|${trail.cursor ?? ''}`, () => load(filters, trail.cursor))
  const badge = (ticket: T) => {
    const view = ticketStatus(ticket.status, reader)
    return <Status kind={view.kind}>{view.label}</Status>
  }
  const columns: Column<T>[] = [
    {
      key: 'subject',
      header: 'الطلب',
      cell: (ticket) => (
        <span className="cell-stack">
          <a className="row-link" href={hrefOf(ticket)}>
            <bdi>{ticket.subject}</bdi>
          </a>
          <span className="cell-sub">{ticketKindLabel[ticket.kind] ?? 'طلب'}</span>
        </span>
      ),
    },
    ...(company === undefined ? [] : [{ key: 'company', header: 'الشركة', cell: (ticket: T) => <CompanyLink company={company(ticket)} /> }]),
    { key: 'status', header: 'الحالة', cell: badge },
    { key: 'last', header: 'آخر رسالة', cell: (ticket) => <DateTimeText value={ticket.lastMessageAt} /> },
  ]
  return (
    <Section wide>
      <FilterBar active={active} shown={state.status === 'ready' ? state.data.items.length : null} onClear={clear}>
        <SearchField id="tickets-search" label={search} value={filters.q} onSearch={(q) => set({ q })} />
        <SelectField id="tickets-kind" label="النوع" all="كل الأنواع" value={filters.kind} options={TICKET_KINDS.map((kind) => ({ value: kind, label: ticketKindLabel[kind] }))} onChange={(kind) => set({ kind })} />
        <div className="toolbar-field">
          <span className="toolbar-label" id="ticket-status-label">
            الحالة
          </span>
          <div className="seg" role="group" aria-labelledby="ticket-status-label">
            {TICKET_VIEWS.map((option) => (
              <button key={option} type="button" className="seg-item" aria-pressed={view === option} onClick={() => setView(option)}>
                {option === 'all' ? 'الكل' : ticketStatus(option, reader).label}
              </button>
            ))}
          </div>
        </div>
      </FilterBar>
      <LoadGate state={state} retry={retry}>
        {(page) =>
          page.items.length === 0 && trail.isFirst ? (
            active ? <NoMatch onClear={clear} /> : <EmptyState title={empty} />
          ) : (
            <>
              <DataTable
                caption="الطلبات"
                columns={columns}
                rows={page.items}
                rowKey={(ticket) => ticket.id}
                compact={(ticket) => ({
                  href: hrefOf(ticket),
                  title: <bdi>{ticket.subject}</bdi>,
                  aside: badge(ticket),
                  meta: [company === undefined ? null : <bdi key="company">{company(ticket).tenantName}</bdi>, ticketKindLabel[ticket.kind] ?? 'طلب', <DateTimeText key="last" value={ticket.lastMessageAt} />],
                })}
              />
              {trail.previous === undefined && page.nextCursor === null ? null : (
                <Pager label="التنقل بين صفحات الطلبات" busy={refreshing} onPrevious={trail.previous} onNext={trail.next(page.nextCursor)} />
              )}
            </>
          )
        }
      </LoadGate>
    </Section>
  )
}
