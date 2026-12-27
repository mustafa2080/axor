import { answerTicket, closeAdminTicket, getAdminTicket, listAdminTickets } from '../api/support.ts'
import type { AdminTicket } from '../api/support.ts'
import { PageHeader } from '../components/ui.tsx'
import { LoadGate } from '../dashboard/parts.tsx'
import { useLoad } from '../dashboard/useLoad.ts'
import { CompanyLink } from './CompanyLink.tsx'
import { TicketList } from './TicketList.tsx'
import { TicketThread } from './TicketThread.tsx'
import { useTicketFilters } from './useTicketFilters.ts'

function OneTicket({ id, backHref, onChanged }: { id: string; backHref: string; onChanged: () => void }) {
  const { state, retry, reload } = useLoad(id, () => getAdminTicket(id))
  const after = async () => {
    onChanged()
    await reload()
  }
  return (
    <LoadGate state={state} retry={retry}>
      {(ticket) => (
        <TicketThread
          reader="platform"
          ticket={ticket}
          backHref={backHref}
          about={<CompanyLink company={ticket} />}
          canWrite
          messages={ticket.messages.map((item) => ({ ...item, author: item.authorName ?? item.authorEmail }))}
          onReply={async (message, key) => {
            await answerTicket(id, message, key)
            await after()
          }}
          onClose={async () => {
            await closeAdminTicket(id)
            await after()
          }}
        />
      )}
    </LoadGate>
  )
}

/** طلبات كل الشركات لموظفي المنصة. بتفتح على المستني رد، الأقدم انتظاراً أولاً. */
export function AdminTicketsPage({ id, waiting, onChanged }: { id: string | null; waiting: number | null; onChanged: () => void }) {
  const view = useTicketFilters('open')
  if (id !== null) return <OneTicket key={id} id={id} backHref={view.listHref} onChanged={onChanged} />
  return (
    <>
      <PageHeader title="الطلبات" text="أسئلة الشركات ومشاكلها. الأقدم انتظاراً أول واحد." figure={waiting === null ? undefined : { value: waiting, label: 'طلب مستني رد' }} />
      <TicketList<AdminTicket>
        reader="platform"
        search="بحث في العنوان أو اسم الشركة"
        view={view}
        load={listAdminTickets}
        company={(ticket) => ticket}
        empty="مفيش طلبات مستنية رد."
      />
    </>
  )
}
