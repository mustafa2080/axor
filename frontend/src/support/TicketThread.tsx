import { useMemo, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import type { TicketKind, TicketStatus } from '../api/support.ts'
import { DateTimeText } from '../components/Value.tsx'
import { ErrorNote, Field, PageHeader, Section, Status } from '../components/ui.tsx'
import { createKeyHolder } from '../lib/idempotency.ts'
import { MESSAGE_MAX, messageProblem, ticketError, ticketKindLabel, ticketStatus } from '../lib/support.ts'
import { useSingleFlight } from '../lib/useSingleFlight.ts'
import './support.css'

export interface ThreadMessage {
  id: string
  side: 'company' | 'platform'
  author: string
  body: string
  createdAt: string
}

/**
 * طلب واحد بمحادثته، للشركة وللمنصة. رسايل اللي بيقرا على حافة البداية بسطح أفتح، والطرف التاني على حافة
 * النهاية. النص بيتعرض نص عادي بأسطره (React بيهرّبه)، ومفيش HTML ولا روابط بتتفتح لوحدها.
 */
export function TicketThread({
  reader,
  ticket,
  messages,
  backHref,
  about,
  canWrite,
  onReply,
  onClose,
}: {
  reader: 'company' | 'platform'
  ticket: { id: string; subject: string; kind: TicketKind; status: TicketStatus }
  messages: readonly ThreadMessage[]
  backHref: string
  about?: ReactNode
  canWrite: boolean
  onReply: (message: string, idempotencyKey: string) => Promise<void>
  onClose: () => Promise<void>
}) {
  const [message, setMessage] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'reply' | 'close' | null>(null)
  const once = useSingleFlight()
  const keys = useMemo(() => createKeyHolder(), [])
  const status = ticketStatus(ticket.status, reader)
  const closed = ticket.status === 'closed'
  // الشركة تقدر ترد على طلب مقفول (بيتفتح تاني)؛ المنصة لأ.
  const mayReply = canWrite && !(closed && reader === 'platform')

  async function perform(kind: 'reply' | 'close', action: () => Promise<void>) {
    await once(async () => {
      setBusy(kind)
      setError(null)
      try {
        await action()
      } catch (caught) {
        setError(ticketError(caught, { retrySafe: true }))
      } finally {
        setBusy(null)
      }
    })
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const found = messageProblem(message)
    setProblem(found)
    if (found !== null) {
      document.getElementById('ticket-message')?.focus()
      return
    }
    const text = message.trim()
    void perform('reply', async () => {
      await onReply(text, keys.keyFor(`${ticket.id}|${messages.length}|${text}`))
      keys.clear()
      setMessage('')
    })
  }

  return (
    <>
      <PageHeader title={ticket.subject} text={about}>
        <a className="btn" href={backHref}>
          كل الطلبات
        </a>
      </PageHeader>
      <Section
        label={ticketKindLabel[ticket.kind] ?? 'طلب'}
        rail={
          <div className="rail-actions">
            <Status kind={status.kind}>{status.label}</Status>
            {canWrite && !closed ? (
              <button type="button" className="btn-link" disabled={busy !== null} onClick={() => void perform('close', onClose)}>
                {busy === 'close' ? 'جاري القفل…' : 'قفل الطلب'}
              </button>
            ) : null}
          </div>
        }
      >
        <ol className="thread" aria-label="الرسايل">
          {messages.map((item) => (
            <li key={item.id} className={item.side === reader ? 'thread-item thread-mine' : 'thread-item'}>
              <p className="thread-meta">
                <bdi className="thread-author">{item.author}</bdi>
                <DateTimeText value={item.createdAt} />
              </p>
              <p className="thread-body" dir="auto">
                {item.body}
              </p>
            </li>
          ))}
        </ol>
        {mayReply ? (
          <form className="form thread-form" noValidate onSubmit={submit}>
            <Field label={closed ? 'اكتب رد (الطلب هيتفتح تاني)' : 'اكتب رد'} error={problem}>
              <textarea id="ticket-message" rows={4} maxLength={MESSAGE_MAX} value={message} onChange={(event) => setMessage(event.target.value)} required />
            </Field>
            <ErrorNote message={error} />
            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={busy !== null} aria-busy={busy === 'reply'}>
                {busy === 'reply' ? 'جاري الإرسال…' : 'ابعت الرد'}
              </button>
            </div>
          </form>
        ) : (
          <ErrorNote message={error} />
        )}
      </Section>
    </>
  )
}
