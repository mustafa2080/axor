import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { InvitationPreview } from '@axor/contracts'
import { previewInvitation } from '../api/account.ts'
import { ApiError } from '../api/client.ts'
import { ErrorNote, Field, Loading } from '../components/ui.tsx'
import { PASSWORD_MAX, hasProblems, passwordPairProblems } from '../lib/account-security.ts'
import type { PasswordPairProblems } from '../lib/account-security.ts'
import { errorMessage, registerErrorMessage, tenantRoleLabel } from '../lib/labels.ts'
import { useSingleFlight } from '../lib/useSingleFlight.ts'
import { useAuth } from './auth-context.ts'
import { AuthLayout } from './AuthLayout.tsx'
import { useLinkToken } from './useLinkToken.ts'

type State = { status: 'loading' } | { status: 'bad'; message: string } | { status: 'ready'; invitation: InvitationPreview }

const DEAD_LINK = 'الرابط ده مش شغال: يا اتستخدم قبل كده، يا مدته خلصت، يا اتعمل بداله رابط جديد. اطلب رابط جديد من اللي دعاك.'
const isDead = (error: unknown): boolean => error instanceof ApiError && error.code === 'INVALID_OR_EXPIRED_TOKEN'

/**
 * الانضمام لشركة برابط دعوة (ADR-0066). الصفحة بتقول مين بيدعوك وبأي دور قبل ما تكتب حاجة، والرابط بيتستهلك
 * بعد ما تأكد بس. الشركة والدور والبريد جايين من الدعوة نفسها، ومفيش طريقة تتغيّر من هنا.
 */
export function InvitationPage() {
  const token = useLinkToken()
  const { join } = useAuth()
  const [state, setState] = useState<State>(token === null ? { status: 'bad', message: DEAD_LINK } : { status: 'loading' })
  const [fullName, setFullName] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [problems, setProblems] = useState<PasswordPairProblems>({ password: null, confirm: null })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const once = useSingleFlight()

  useEffect(() => {
    if (token === null) return
    let active = true
    previewInvitation(token).then(
      (invitation) => active && setState({ status: 'ready', invitation }),
      (caught: unknown) => active && setState({ status: 'bad', message: isDead(caught) ? DEAD_LINK : errorMessage(caught) }),
    )
    return () => {
      active = false
    }
  }, [token])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (token === null) return
    const found = passwordPairProblems(password, confirm)
    setProblems(found)
    setError(null)
    if (hasProblems(found)) {
      document.getElementById(found.password !== null ? 'join-password' : 'join-confirm')?.focus()
      return
    }
    await once(async () => {
      setBusy(true)
      try {
        await join({ token, password, fullName: fullName.trim() === '' ? null : fullName.trim() })
        window.location.hash = '#/'
      } catch (caught) {
        if (isDead(caught)) setState({ status: 'bad', message: DEAD_LINK })
        else setError(registerErrorMessage(caught))
        setBusy(false)
      }
    })
  }

  if (state.status !== 'ready') {
    return (
      <AuthLayout title={state.status === 'loading' ? 'بنفتح الدعوة' : 'الدعوة مش شغالة'}>
        <div className="form auth-form">
          {state.status === 'loading' ? <Loading /> : <ErrorNote message={state.message} />}
          <p className="auth-links">
            <a href="#/login">تسجيل الدخول</a>
          </p>
        </div>
      </AuthLayout>
    )
  }
  const { companyName, email, role } = state.invitation
  return (
    <AuthLayout
      title="انضم لشركتك"
      text={
        <>
          <bdi>{companyName}</bdi> دعتك بدور «{tenantRoleLabel[role] ?? role}».
        </>
      }
    >
      <form className="form auth-form" noValidate onSubmit={(event) => void submit(event)}>
        <Field label="البريد الإلكتروني" hint="ده البريد اللي هتدخل بيه.">
          <input className="ltr" type="email" autoComplete="username" value={email} readOnly />
        </Field>
        <Field label="اسمك (اختياري)">
          <input type="text" autoComplete="name" maxLength={100} value={fullName} onChange={(event) => setFullName(event.target.value)} />
        </Field>
        <Field label="كلمة السر" hint="12 حرف على الأقل، وما تحتويش على بريدك ولا تكون شائعة." error={problems.password}>
          <input id="join-password" className="ltr" type="password" autoComplete="new-password" maxLength={PASSWORD_MAX} value={password} onChange={(event) => setPassword(event.target.value)} required />
        </Field>
        <Field label="اكتبها مرة تانية" error={problems.confirm}>
          <input id="join-confirm" className="ltr" type="password" autoComplete="new-password" maxLength={PASSWORD_MAX} value={confirm} onChange={(event) => setConfirm(event.target.value)} required />
        </Field>
        <ErrorNote message={error} />
        <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy}>
          {busy ? 'جاري الانضمام…' : 'انضم وادخل'}
        </button>
      </form>
    </AuthLayout>
  )
}
