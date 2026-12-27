import { useState } from 'react'
import type { FormEvent } from 'react'
import type { CreatedCompany } from '@axor/contracts'
import { createTenant } from '../api/tenants.ts'
import { InvitationLinkModal } from '../company/InviteMember.tsx'
import { ErrorNote, Field, Modal } from '../components/ui.tsx'
import { emailProblem } from '../lib/account-security.ts'
import { invitationError } from '../lib/support.ts'
import { useSingleFlight } from '../lib/useSingleFlight.ts'

/** شركة جديدة لعميل: الاسم وبريد صاحبها، وبعدها رابط الدعوة بيظهر مرة واحدة. الموظف ما بيختارش كلمة سر لحد. */
export function NewTenantModal({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [problems, setProblems] = useState<{ name: string | null; email: string | null }>({ name: null, email: null })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [created, setCreated] = useState<CreatedCompany | null>(null)
  const once = useSingleFlight()

  async function submit(event: FormEvent) {
    event.preventDefault()
    const length = name.trim().length
    const found = { name: length >= 2 && length <= 200 ? null : 'اسم الشركة من حرفين لـ 200 حرف.', email: emailProblem(email) }
    setProblems(found)
    setError(null)
    if (found.name !== null || found.email !== null) {
      document.getElementById(found.name !== null ? 'new-tenant-name' : 'new-tenant-email')?.focus()
      return
    }
    await once(async () => {
      setBusy(true)
      try {
        setCreated(await createTenant(name.trim(), email.trim()))
        onDone()
      } catch (caught) {
        setError(invitationError(caught))
      } finally {
        setBusy(false)
      }
    })
  }

  if (created !== null) return <InvitationLinkModal title="الشركة اتعملت" email={email.trim().toLowerCase()} link={created.link} expiresAt={created.expiresAt} onClose={onClose} />
  return (
    <Modal title="شركة جديدة" onClose={onClose}>
      <form className="form" noValidate onSubmit={(event) => void submit(event)}>
        <Field label="اسم الشركة" error={problems.name}>
          <input id="new-tenant-name" type="text" maxLength={200} value={name} onChange={(event) => setName(event.target.value)} required autoFocus />
        </Field>
        <Field label="بريد صاحب الشركة" hint="هيوصلك رابط تبعته له، وهو اللي هيختار كلمة سره." error={problems.email}>
          <input id="new-tenant-email" className="ltr" type="email" inputMode="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </Field>
        <ErrorNote message={error} />
        <div className="modal-actions">
          <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy}>
            {busy ? 'جاري الإنشاء…' : 'اعمل الشركة'}
          </button>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            إلغاء
          </button>
        </div>
      </form>
    </Modal>
  )
}
