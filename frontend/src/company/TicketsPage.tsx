import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { closeTicket, getTicket, listTickets, openTicket, replyToTicket } from '../api/support.ts'
import type { TicketKind } from '../api/support.ts'
import { ErrorNote, Field, Modal, PageHeader, Select } from '../components/ui.tsx'
import { LoadGate } from '../dashboard/parts.tsx'
import { useLoad } from '../dashboard/useLoad.ts'
import { createKeyHolder } from '../lib/idempotency.ts'
import { MESSAGE_MAX, SUBJECT_MAX, TICKET_KINDS, messageProblem, subjectProblem, ticketError, ticketKindLabel } from '../lib/support.ts'
import { useSingleFlight } from '../lib/useSingleFlight.ts'
import { TicketList } from '../support/TicketList.tsx'
import { TicketThread } from '../support/TicketThread.tsx'
import { useTicketFilters } from '../support/useTicketFilters.ts'

function NewTicketModal({ hrefOf, onClose }: { hrefOf: (ticket: { id: string }) => string; onClose: () => void }) {
  const [kind, setKind] = useState<TicketKind>('question')
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [problems, setProblems] = useState<{ subject: string | null; message: string | null }>({ subject: null, message: null })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const once = useSingleFlight()
  const keys = useMemo(() => createKeyHolder(), [])

  async function submit(event: FormEvent) {
    event.preventDefault()
    const found = { subject: subjectProblem(subject), message: messageProblem(message) }
    setProblems(found)
    setError(null)
    if (found.subject !== null || found.message !== null) {
      document.getElementById(found.subject !== null ? 'new-ticket-subject' : 'new-ticket-message')?.focus()
      return
    }
    await once(async () => {
      setBusy(true)
      const body = { kind, subject: subject.trim(), message: message.trim() }
      try {
        const ticket = await openTicket(body, keys.keyFor(JSON.stringify(body)))
        window.location.hash = hrefOf(ticket)
        onClose()
      } catch (caught) {
        setError(ticketError(caught, { retrySafe: true }))
        setBusy(false)
      }
    })
  }

  return (
    <Modal title="طلب جديد" onClose={onClose}>
      <form className="form" noValidate onSubmit={(event) => void submit(event)}>
        <Field label="نوع الطلب">
          <Select value={kind} onChange={(event) => setKind(TICKET_KINDS.find((item) => item === event.target.value) ?? 'question')}>
            {TICKET_KINDS.map((item) => (
              <option key={item} value={item}>
                {ticketKindLabel[item]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="العنوان" error={problems.subject}>
          <input id="new-ticket-subject" type="text" maxLength={SUBJECT_MAX} value={subject} onChange={(event) => setSubject(event.target.value)} required />
        </Field>
        <Field label="الرسالة" hint="ما تكتبش كلمة سر ولا بيانات كارت هنا." error={problems.message}>
          <textarea id="new-ticket-message" rows={5} maxLength={MESSAGE_MAX} value={message} onChange={(event) => setMessage(event.target.value)} required />
        </Field>
        <ErrorNote message={error} />
        <div className="modal-actions">
          <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy}>
            {busy ? 'جاري الإرسال…' : 'ابعت الطلب'}
          </button>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            إلغاء
          </button>
        </div>
      </form>
    </Modal>
  )
}

function OneTicket({ id, answeredAt, backHref, canWrite }: { id: string; answeredAt: string | undefined; backHref: string; canWrite: boolean }) {
  const { state, retry, reload } = useLoad(id, () => getTicket(id))
  // الجرس عرف برد جديد والطلب مفتوح قدامه: المحادثة بتتحدّث، واللي بيكتبه بيفضل مكانه.
  const shown = useRef(answeredAt)
  useEffect(() => {
    if (shown.current === answeredAt) return
    shown.current = answeredAt
    void reload(true)
  }, [answeredAt, reload])
  return (
    <LoadGate state={state} retry={retry}>
      {(ticket) => (
        <TicketThread
          reader="company"
          ticket={ticket}
          backHref={backHref}
          canWrite={canWrite}
          messages={ticket.messages.map((item) => ({ ...item, author: item.side === 'platform' ? 'فريق AXOR' : (item.authorName ?? 'عضو') }))}
          onReply={async (message, key) => {
            await replyToTicket(id, message, key)
            await reload()
          }}
          onClose={async () => {
            await closeTicket(id)
            await reload()
          }}
        />
      )}
    </LoadGate>
  )
}

/** طلبات الشركة لفريق AXOR: سؤال، مشكلة، تجديد، أو ترقية. دور القراءة بيشوف من غير ما يكتب. */
export function TicketsPage({ id, canWrite, answeredAt }: { id: string | null; canWrite: boolean; answeredAt?: string | undefined }) {
  const view = useTicketFilters('all')
  const [creating, setCreating] = useState(false)
  if (id !== null) return <OneTicket key={id} id={id} answeredAt={answeredAt} backHref={view.listHref} canWrite={canWrite} />
  const button = canWrite ? (
    <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
      طلب جديد
    </button>
  ) : null
  return (
    <>
      <PageHeader title="الطلبات" text="سؤال أو مشكلة أو تجديد: اكتبه هنا وتابع الرد في نفس المكان.">
        {button}
      </PageHeader>
      <TicketList
        reader="company"
        search="بحث في عنوان الطلب"
        view={view}
        load={listTickets}
        empty="مفيش طلبات لسه."
      />
      {creating ? <NewTicketModal hrefOf={view.hrefOf} onClose={() => setCreating(false)} /> : null}
    </>
  )
}
