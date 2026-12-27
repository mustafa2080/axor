import { useState } from 'react'
import type { FormEvent } from 'react'
import { inviteMember } from '../api/members.ts'
import type { TenantRole } from '../api/members.ts'
import type { MemberInvitation } from '@axor/contracts'
import { CopyLink } from '../components/CopyLink.tsx'
import { ErrorNote, Field, Modal, Select } from '../components/ui.tsx'
import { emailProblem } from '../lib/account-security.ts'
import { tenantRoleLabel } from '../lib/labels.ts'
import { invitableRoles, invitationError } from '../lib/support.ts'
import { useSingleFlight } from '../lib/useSingleFlight.ts'

const ROLE_HINT: Record<TenantRole, string> = {
  owner: 'كل الصلاحيات، ومنها الاشتراكات وتعيين مالك تاني.',
  admin: 'بيدير الأعضاء وبيانات الشركة. ما بيديرش الاشتراكات.',
  member: 'بيشوف بيانات الشركة وبيبعت طلبات لـ AXOR.',
  read_only: 'بيشوف بس.',
}

/** دعوة عضو: البريد والدور، وبعد النجاح الرابط بيظهر مرة واحدة. الدعوة بتاخد مقعد من الباقة من دلوقتي. */
export function InviteMemberModal({ actorRole, onInvited, onClose }: { actorRole: string; onInvited: () => void; onClose: () => void }) {
  const roles = invitableRoles(actorRole)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<TenantRole>('member')
  const [problem, setProblem] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<MemberInvitation | null>(null)
  const once = useSingleFlight()

  async function submit(event: FormEvent) {
    event.preventDefault()
    const found = emailProblem(email)
    setProblem(found)
    setError(null)
    if (found !== null) {
      document.getElementById('invite-email')?.focus()
      return
    }
    await once(async () => {
      setBusy(true)
      try {
        setDone(await inviteMember(email.trim(), role))
        onInvited()
      } catch (caught) {
        setError(invitationError(caught))
      } finally {
        setBusy(false)
      }
    })
  }

  if (done !== null) return <InvitationLinkModal email={done.member.email} link={done.link} expiresAt={done.expiresAt} onClose={onClose} />
  return (
    <Modal title="دعوة عضو" onClose={onClose}>
      <form className="form" noValidate onSubmit={(event) => void submit(event)}>
        <Field label="البريد الإلكتروني" error={problem}>
          <input id="invite-email" className="ltr" type="email" inputMode="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} required autoFocus />
        </Field>
        <Field label="الدور" hint={ROLE_HINT[role]}>
          <Select value={role} onChange={(event) => setRole(roles.find((item) => item === event.target.value) ?? 'member')}>
            {roles.map((item) => (
              <option key={item} value={item}>
                {tenantRoleLabel[item] ?? item}
              </option>
            ))}
          </Select>
        </Field>
        <ErrorNote message={error} />
        <div className="modal-actions">
          <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy}>
            {busy ? 'جاري التجهيز…' : 'اعمل رابط الدعوة'}
          </button>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            إلغاء
          </button>
        </div>
      </form>
    </Modal>
  )
}

/** رابط جاهز (دعوة جديدة أو رابط متجدّد). مشتركة بين صفحة الأعضاء وصفحات المنصة. */
export function InvitationLinkModal({ email, link, expiresAt, title = 'رابط الدعوة جاهز', onClose }: { email: string; link: string; expiresAt: string; title?: string; onClose: () => void }) {
  return (
    <Modal title={title} onClose={onClose}>
      <div className="form">
        <CopyLink link={link} email={email} expiresAt={expiresAt} />
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>
            تم
          </button>
        </div>
      </div>
    </Modal>
  )
}
