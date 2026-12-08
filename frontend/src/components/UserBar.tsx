import { useState } from 'react'
import type { FormEvent } from 'react'
import { updateProfile } from '../api/client.ts'
import type { SessionUser } from '../api/client.ts'
import { useAuth } from '../auth/auth-context.ts'
import { checkFullName, FULL_NAME_MAX } from '../lib/profile-name.ts'
import { useSubmit } from '../lib/useSubmit.ts'
import { IconLogOut, IconSettings, IconUser } from './icons.tsx'
import { SecurityPanel } from './SecurityPanel.tsx'
import { ErrorNote, Field, Modal } from './ui.tsx'

function ProfileModal({ user, onClose }: { user: SessionUser; onClose: () => void }) {
  const { replaceUser } = useAuth()
  const [name, setName] = useState(user.fullName ?? '')
  const { busy, error, setError, run } = useSubmit()

  async function submit(event: FormEvent) {
    event.preventDefault()
    const checked = checkFullName(name)
    if (!checked.ok) {
      setError(checked.message)
      return
    }
    const ok = await run(async () => {
      replaceUser(await updateProfile(checked.value))
    })
    if (ok) onClose()
  }

  return (
    <Modal title="حسابي" onClose={onClose} wide>
      <form onSubmit={(event) => void submit(event)} className="form">
        <Field label="البريد الإلكتروني" hint="ده اللي بتدخل بيه، ومش بيتغيّر من هنا.">
          <input className="ltr" value={user.email} readOnly />
        </Field>
        <Field
          label="الاسم"
          hint={
            user.kind === 'tenant'
              ? 'اختياري. بيظهر لباقي أعضاء شركتك. سيبه فاضي لو مش عايز تحط اسم.'
              : 'اختياري. سيبه فاضي لو مش عايز تحط اسم.'
          }
        >
          <input value={name} maxLength={FULL_NAME_MAX} onChange={(event) => setName(event.target.value)} />
        </Field>
        <ErrorNote message={error} />
        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy}>
            {busy ? 'جاري الحفظ…' : 'حفظ'}
          </button>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            إلغاء
          </button>
        </div>
      </form>
      <SecurityPanel user={user} />
    </Modal>
  )
}

/** بيانات المستخدم وأزرار حسابي وخروج في أسفل القائمة الجانبية. مشترك بين لوحة الشركة والمنصة. */
export function UserBar({
  user,
  roleLabel,
  onSignOut,
}: {
  user: SessionUser
  roleLabel: string
  onSignOut: () => void
}) {
  const [editing, setEditing] = useState(false)
  return (
    <div className="side-user">
      <div className="side-user-card nav-label">
        <span className="side-user-avatar" aria-hidden="true">
          <IconUser size={20} />
        </span>
        <div className="side-user-info">
          {user.fullName !== null && user.fullName !== undefined && user.fullName.trim() !== '' ? <strong>{user.fullName}</strong> : null}
          {/* البريد بيتكسر عند @ بس (مش في نص العنوان)؛ القيمة الكاملة في `title`. */}
          <span className="ltr side-user-mail" title={user.email}>
            {user.email.includes('@') ? (
              <>
                {user.email.slice(0, user.email.lastIndexOf('@'))}
                <wbr />
                {user.email.slice(user.email.lastIndexOf('@'))}
              </>
            ) : (
              user.email
            )}
          </span>
          <span className="side-user-role">{roleLabel}</span>
        </div>
      </div>
      <button type="button" className="side-item" onClick={() => setEditing(true)} title="حسابي">
        <span className="side-icon" aria-hidden="true">
          <IconSettings size={20} />
        </span>
        <span className="nav-label">حسابي</span>
      </button>
      <button type="button" className="side-item" onClick={onSignOut} title="خروج">
        <span className="side-icon" aria-hidden="true">
          <IconLogOut size={20} />
        </span>
        <span className="nav-label">خروج</span>
      </button>
      {editing ? <ProfileModal user={user} onClose={() => setEditing(false)} /> : null}
    </div>
  )
}
