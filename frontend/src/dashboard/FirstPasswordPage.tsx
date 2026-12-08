import { useState } from 'react'
import type { FormEvent } from 'react'
import { changePassword } from '../api/client.ts'
import type { SessionUser } from '../api/client.ts'
import { useAuth } from '../auth/auth-context.ts'
import { BrandMark, ErrorNote, Field } from '../components/ui.tsx'
import { PASSWORD_MAX, changePasswordErrorOf, hasProblems, passwordPairProblems } from '../lib/account-security.ts'
import { firstPasswordProblems } from '../lib/dashboard.ts'
import type { FirstPasswordProblems } from '../lib/dashboard.ts'

const NONE: FirstPasswordProblems = { current: null, password: null, confirm: null }

/**
 * حساب موظف جديد كلمة سره اختارها مالك المنصة (ADR-0048): الخادم بيرفض كل حاجة بـ
 * PASSWORD_CHANGE_REQUIRED لحد ما صاحب الحساب يغيّرها. الشاشة دي هي الحاجة الوحيدة اللي بتتفتح له،
 * وبعد التغيير الخادم بيرجّع جلسة جديدة واللوحة بتتفتح عادي.
 */
export function FirstPasswordPage({ user, onSignOut }: { user: SessionUser; onSignOut: () => void }) {
  const { replaceUser } = useAuth()
  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [problems, setProblems] = useState<FirstPasswordProblems>(NONE)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const found = firstPasswordProblems(current, password, passwordPairProblems(password, confirm))
    setProblems(found)
    setError(null)
    if (hasProblems(found)) {
      document.getElementById(found.current !== null ? 'first-current' : found.password !== null ? 'first-new' : 'first-confirm')?.focus()
      return
    }
    setBusy(true)
    try {
      const session = await changePassword(current, password)
      replaceUser(session.user)
    } catch (caught) {
      const failure = changePasswordErrorOf(caught)
      if (failure.field === 'currentPassword') {
        setProblems({ ...NONE, current: failure.message })
        document.getElementById('first-current')?.focus()
      } else if (failure.field === 'newPassword') {
        setProblems({ ...NONE, password: failure.message })
        document.getElementById('first-new')?.focus()
      } else {
        setError(failure.message)
      }
      setBusy(false)
    }
  }

  return (
    <main className="page first-password" id="main">
      <BrandMark />
      <div className="auth">
        <div className="auth-rail">
          <h1>اختار كلمة سر خاصة بيك</h1>
          <p className="auth-text">
        كلمة السر الحالية لحساب <span className="ltr">{user.email}</span> حطّها مالك المنصة. قبل ما اللوحة تتفتح لازم تغيّرها لكلمة ما يعرفهاش غيرك.
          </p>
        </div>
        <div className="auth-body">
      <form className="form auth-form" noValidate onSubmit={(event) => void submit(event)}>
        <Field label="كلمة السر اللي استلمتها" error={problems.current}>
          <input id="first-current" className="ltr" type="password" autoComplete="current-password" value={current} onChange={(event) => setCurrent(event.target.value)} aria-invalid={problems.current !== null} required />
        </Field>
        <Field label="كلمة السر الجديدة" hint="12 حرف على الأقل، ومختلفة عن اللي استلمتها." error={problems.password}>
          <input id="first-new" className="ltr" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} maxLength={PASSWORD_MAX} aria-invalid={problems.password !== null} required />
        </Field>
        <Field label="اكتبها مرة تانية" error={problems.confirm}>
          <input id="first-confirm" className="ltr" type="password" autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} maxLength={PASSWORD_MAX} aria-invalid={problems.confirm !== null} required />
        </Field>
        <ErrorNote message={error} />
        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy}>
            {busy ? 'جاري الحفظ…' : 'غيّر كلمة السر وافتح اللوحة'}
          </button>
          <button type="button" className="btn-link" title="خروج" onClick={onSignOut}>
            خروج
          </button>
        </div>
      </form>
        </div>
      </div>
    </main>
  )
}
