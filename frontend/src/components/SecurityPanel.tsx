import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { listSessions, requestEmailVerification, revokeOtherSessions } from '../api/account.ts'
import type { ActiveSession } from '../api/account.ts'
import { changePassword } from '../api/client.ts'
import type { SessionUser } from '../api/client.ts'
import { useAuth } from '../auth/auth-context.ts'
import {
  FEATURE_OFF_MESSAGE,
  PASSWORD_MAX,
  changePasswordErrorOf,
  deviceLabel,
  emailActionErrorOf,
  hasProblems,
  isFeatureOff,
  passwordPairProblems,
  revokeErrorOf,
  revokedMessage,
} from '../lib/account-security.ts'
import { errorMessage } from '../lib/labels.ts'
import { useSingleFlight } from '../lib/useSingleFlight.ts'
import { TwoStepSection } from './TwoStep.tsx'
import { ErrorNote, Field, Status } from './ui.tsx'
import { DateTimeText } from './Value.tsx'

// لوحة «الأمان» جوه نافذة «حسابي» (ADR-0031): تأكيد البريد، الجلسات النشطة، وتغيير كلمة السر.

type Sessions =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; items: ActiveSession[] }

/** تأكيد البريد. لو الخادم قال إن الخدمة مقفولة (404) الزرار بيختفي وبتظهر جملة بتقول كده. */
function EmailVerification({ user }: { user: SessionUser }) {
  const [state, setState] = useState<'idle' | 'busy' | 'sent' | 'off'>('idle')
  const [error, setError] = useState<string | null>(null)
  const once = useSingleFlight()

  async function send() {
    await once(async () => {
      setState('busy')
      setError(null)
      try {
        await requestEmailVerification()
        setState('sent')
      } catch (caught) {
        if (isFeatureOff(caught)) {
          setState('off')
        } else {
          setError(emailActionErrorOf(caught))
          setState('idle')
        }
      }
    })
  }

  if (user.emailVerified === true) {
    return (
      <p>
        <Status kind="active">البريد متأكد</Status>
      </p>
    )
  }
  if (state === 'off') return <p className="muted">{FEATURE_OFF_MESSAGE}</p>
  if (state === 'sent') {
    return (
      <p className="notice" role="status">
        بعتنا رابط التأكيد على <span className="ltr">{user.email}</span>. افتحه واضغط «أكّد بريدي».
      </p>
    )
  }
  return (
    <>
      <p className="muted">تأكيد البريد بيثبت إن العنوان ده بتاعك، وبيخلّي استرجاع كلمة السر يوصل لك.</p>
      <ErrorNote message={error} />
      <div className="form-actions">
        <button type="button" className="btn" onClick={() => void send()} disabled={state === 'busy'} aria-busy={state === 'busy'}>
          {state === 'busy' ? 'جاري الإرسال…' : 'أكّد بريدي'}
        </button>
      </div>
    </>
  )
}

function SessionList({ sessions, onRetry }: { sessions: Sessions; onRetry: () => void }) {
  if (sessions.status === 'loading') {
    return (
      <div role="status" aria-live="polite">
        <span className="sr-only">جاري تحميل الجلسات…</span>
        {[0, 1].map((key) => (
          <div className="skeleton-row" aria-hidden="true" key={key}>
            <span className="skeleton" />
            <span className="skeleton" />
            <span className="skeleton" />
          </div>
        ))}
      </div>
    )
  }
  if (sessions.status === 'error') {
    return (
      <>
        <ErrorNote message={sessions.message} />
        <div className="form-actions">
          <button type="button" className="btn btn-small" onClick={onRetry}>
            إعادة المحاولة
          </button>
        </div>
      </>
    )
  }
  if (sessions.items.length === 0) return <p className="muted">مفيش جلسات نشطة ظاهرة للحساب ده.</p>
  return (
    <ul className="session-list">
      {sessions.items.map((session) => (
        <li key={session.id}>
          <span className="session-info">
            <span className="session-device">{deviceLabel(session.userAgent)}</span>
            <span className="session-time">آخر استخدام: <DateTimeText value={session.lastUsedAt} /></span>
          </span>
          {session.current ? <Status kind="active">الجهاز ده</Status> : null}
        </li>
      ))}
    </ul>
  )
}

function ChangePassword({ onChanged }: { onChanged: () => void }) {
  const { replaceUser } = useAuth()
  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [problems, setProblems] = useState<{ current: string | null; password: string | null; confirm: string | null }>({
    current: null,
    password: null,
    confirm: null,
  })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const once = useSingleFlight()

  async function submit(event: FormEvent) {
    event.preventDefault()
    const found = { current: current === '' ? 'اكتب كلمة السر الحالية.' : null, ...passwordPairProblems(password, confirm) }
    setProblems(found)
    setDone(false)
    if (hasProblems(found)) {
      setError(null)
      const first = found.current !== null ? 'security-current' : found.password !== null ? 'security-new' : 'security-confirm'
      document.getElementById(first)?.focus()
      return
    }
    await once(async () => {
      setBusy(true)
      setError(null)
      try {
        const session = await changePassword(current, password)
        replaceUser(session.user)
        setCurrent('')
        setPassword('')
        setConfirm('')
        setDone(true)
        onChanged()
      } catch (caught) {
        const failure = changePasswordErrorOf(caught)
        if (failure.field === 'currentPassword') {
          setProblems({ current: failure.message, password: null, confirm: null })
          document.getElementById('security-current')?.focus()
        } else if (failure.field === 'newPassword') {
          setProblems({ current: null, password: failure.message, confirm: null })
          document.getElementById('security-new')?.focus()
        } else {
          setError(failure.message)
        }
      } finally {
        setBusy(false)
      }
    })
  }

  return (
    <form className="form" noValidate onSubmit={(event) => void submit(event)}>
      <Field label="كلمة السر الحالية" error={problems.current}>
        <input
          id="security-current"
          className="ltr"
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(event) => setCurrent(event.target.value)}
          aria-invalid={problems.current !== null}
          required
        />
      </Field>
      <div className="grid-2">
        <Field label="كلمة السر الجديدة" hint="12 حرف على الأقل." error={problems.password}>
          <input
            id="security-new"
            className="ltr"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            maxLength={PASSWORD_MAX}
            aria-invalid={problems.password !== null}
            required
          />
        </Field>
        <Field label="اكتبها مرة تانية" error={problems.confirm}>
          <input
            id="security-confirm"
            className="ltr"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            maxLength={PASSWORD_MAX}
            aria-invalid={problems.confirm !== null}
            required
          />
        </Field>
      </div>
      <ErrorNote message={error} />
      {done ? (
        <p className="notice notice-good" role="status">
          تم تغيير كلمة السر، واتسجّل الخروج من الأجهزة التانية.
        </p>
      ) : null}
      <div className="form-actions">
        <button type="submit" className="btn" disabled={busy} aria-busy={busy}>
          {busy ? 'جاري الحفظ…' : 'غيّر كلمة السر'}
        </button>
      </div>
    </form>
  )
}

export function SecurityPanel({ user }: { user: SessionUser }) {
  const [sessions, setSessions] = useState<Sessions>({ status: 'loading' })
  const [revoking, setRevoking] = useState(false)
  const [revokeNote, setRevokeNote] = useState<string | null>(null)
  const [revokeError, setRevokeError] = useState<string | null>(null)
  const once = useSingleFlight()

  const load = useCallback(() => {
    let active = true
    listSessions()
      .then((items) => {
        if (active) setSessions({ status: 'ready', items })
      })
      .catch((caught: unknown) => {
        if (active) setSessions({ status: 'error', message: errorMessage(caught) })
      })
    return () => {
      active = false
    }
  }, [])
  useEffect(load, [load])

  function retry() {
    setSessions({ status: 'loading' })
    load()
  }

  async function revoke() {
    await once(async () => {
      setRevoking(true)
      setRevokeNote(null)
      setRevokeError(null)
      try {
        const { revoked } = await revokeOtherSessions()
        setRevokeNote(revokedMessage(revoked))
        load()
      } catch (caught) {
        setRevokeError(revokeErrorOf(caught))
      } finally {
        setRevoking(false)
      }
    })
  }

  const others = sessions.status === 'ready' ? sessions.items.filter((session) => !session.current).length : 0

  return (
    <section className="modal-section" aria-labelledby="security-title">
      <h3 id="security-title">الأمان</h3>

      <h4>البريد الإلكتروني</h4>
      <EmailVerification user={user} />

      <h4>الأجهزة المسجّلة الدخول</h4>
      <SessionList sessions={sessions} onRetry={retry} />
      <ErrorNote message={revokeError} />
      {revokeNote === null ? null : (
        <p className="notice" role="status">
          {revokeNote}
        </p>
      )}
      {sessions.status === 'ready' && others > 0 ? (
        <div className="form-actions">
          <button type="button" className="btn-link btn-link-danger" onClick={() => void revoke()} disabled={revoking} aria-busy={revoking}>
            {revoking ? 'جاري تسجيل الخروج…' : 'خروج من الأجهزة التانية'}
          </button>
        </div>
      ) : null}

      {user.kind === 'platform' ? <TwoStepSection /> : null}

      <h4>تغيير كلمة السر</h4>
      <ChangePassword onChanged={retry} />
    </section>
  )
}
