import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { confirmEmailVerification, confirmPasswordReset, requestPasswordReset } from '../api/account.ts'
import { ErrorNote, Field } from '../components/ui.tsx'
import { AuthLayout } from './AuthLayout.tsx'
import {
  BAD_LINK_MESSAGE,
  PASSWORD_MAX,
  emailActionErrorOf,
  emailProblem,
  hasProblems,
  hashWithoutQuery,
  passwordPairProblems,
  resetErrorOf,
  tokenFromHash,
} from '../lib/account-security.ts'
import type { PasswordPairProblems } from '../lib/account-security.ts'
import { useSingleFlight } from '../lib/useSingleFlight.ts'

// صفحات روابط البريد (ADR-0031): نسيت كلمة السر، كلمة سر جديدة، وتأكيد البريد. نفس تخطيط الدخول والتسجيل.

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <AuthLayout title={title}>
      <div className="form auth-form">{children}</div>
    </AuthLayout>
  )
}

const BackToLogin = () => (
  <p className="auth-links">
    <a href="#/login">الرجوع لتسجيل الدخول</a>
  </p>
)

/**
 * الرمز بيتقري من الرابط مرة واحدة وقت فتح الصفحة، وبعدها بيتشال من شريط العنوان (`replaceState`) عشان
 * ما يفضلش في سجل التصفح ولا يتنسخ مع الرابط. بيفضل في ذاكرة الصفحة بس لحد ما يتبعت.
 */
function useLinkToken(): string | null {
  const [token] = useState(() => {
    const hash = window.location.hash
    const found = tokenFromHash(hash)
    if (hash.includes('?')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search + hashWithoutQuery(hash))
    }
    return found
  })
  return token
}

/**
 * نسيت كلمة السر. الرد واحد دايماً سواء البريد له حساب أو لأ (الخادم بيرجّع 202 في الحالتين)، فالصفحة
 * عمرها ما تكشف مين مسجّل.
 */
export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const once = useSingleFlight()

  async function submit(event: FormEvent) {
    event.preventDefault()
    const found = emailProblem(email)
    setProblem(found)
    if (found !== null) {
      setError(null)
      document.getElementById('forgot-email')?.focus()
      return
    }
    await once(async () => {
      setBusy(true)
      setError(null)
      try {
        await requestPasswordReset(email.trim())
        setSent(true)
      } catch (caught) {
        setError(emailActionErrorOf(caught))
      } finally {
        setBusy(false)
      }
    })
  }

  if (sent) {
    return (
      <Card title="راجع بريدك">
        <p className="notice" role="status">
          لو البريد ده له حساب عندنا، هيوصله رابط لتعيين كلمة سر جديدة. الرابط صالح لمدة محدودة ولمرة واحدة.
        </p>
        <p className="muted">ما وصلش؟ راجع مجلد الرسائل غير المرغوبة، أو اطلب رابط تاني بعد شوية.</p>
        <BackToLogin />
      </Card>
    )
  }
  return (
    <Card title="نسيت كلمة السر">
      <form className="form" noValidate onSubmit={(event) => void submit(event)}>
        <p className="muted">اكتب بريدك وهنبعت لك رابط تعيّن بيه كلمة سر جديدة.</p>
        <Field label="البريد الإلكتروني" error={problem}>
          <input
            id="forgot-email"
            className="ltr"
            type="email"
            inputMode="email"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={problem !== null}
            required
            autoFocus
          />
        </Field>
        <ErrorNote message={error} />
        <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy}>
          {busy ? 'جاري الإرسال…' : 'ابعت الرابط'}
        </button>
      </form>
      <BackToLogin />
    </Card>
  )
}

/** كلمة سر جديدة من رابط البريد. بعد النجاح مفيش دخول تلقائي: الشخص بيدخل بالكلمة الجديدة. */
export function ResetPasswordPage() {
  const token = useLinkToken()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [problems, setProblems] = useState<PasswordPairProblems>({
    password: null,
    confirm: null,
  })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const once = useSingleFlight()

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (token === null) return
    const found = passwordPairProblems(password, confirm)
    setProblems(found)
    if (hasProblems(found)) {
      setError(null)
      document.getElementById(found.password !== null ? 'reset-password' : 'reset-confirm')?.focus()
      return
    }
    await once(async () => {
      setBusy(true)
      setError(null)
      try {
        await confirmPasswordReset(token, password)
        setDone(true)
      } catch (caught) {
        const failure = resetErrorOf(caught)
        if (failure.field === 'newPassword') {
          setProblems({ password: failure.message, confirm: null })
          document.getElementById('reset-password')?.focus()
        } else {
          setError(failure.message)
        }
      } finally {
        setBusy(false)
      }
    })
  }

  if (done) {
    return (
      <Card title="كلمة السر اتغيّرت">
        <p className="notice notice-good" role="status">
          تم حفظ كلمة السر الجديدة. سجّل الدخول بيها.
        </p>
        <a className="btn btn-primary" href="#/login">
          تسجيل الدخول
        </a>
      </Card>
    )
  }
  if (token === null) {
    return (
      <Card title="الرابط غير صالح">
        <p className="error-note" role="alert">
          {BAD_LINK_MESSAGE}
        </p>
        <a className="btn btn-primary" href="#/forgot-password">
          اطلب رابط جديد
        </a>
        <BackToLogin />
      </Card>
    )
  }
  return (
    <Card title="كلمة سر جديدة">
      <form className="form" noValidate onSubmit={(event) => void submit(event)}>
        <Field label="كلمة السر الجديدة" hint="12 حرف على الأقل، وما تحتويش على بريدك ولا تكون شائعة." error={problems.password}>
          <input
            id="reset-password"
            className="ltr"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            maxLength={PASSWORD_MAX}
            aria-invalid={problems.password !== null}
            required
            autoFocus
          />
        </Field>
        <Field label="اكتبها مرة تانية" error={problems.confirm}>
          <input
            id="reset-confirm"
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
        <ErrorNote message={error} />
        <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy}>
          {busy ? 'جاري الحفظ…' : 'احفظ كلمة السر'}
        </button>
      </form>
      <p className="auth-links">
        <a href="#/forgot-password">اطلب رابط جديد</a>
        <a href="#/login">تسجيل الدخول</a>
      </p>
    </Card>
  )
}

/**
 * تأكيد البريد. فتح الرابط لوحده ما بيغيّرش حاجة: لازم الشخص يضغط الزرار (برامج فحص البريد بتفتح الروابط
 * تلقائياً، ومش المفروض تستهلك الرمز).
 */
export function VerifyEmailPage() {
  const token = useLinkToken()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const once = useSingleFlight()

  async function confirm() {
    if (token === null) return
    await once(async () => {
      setBusy(true)
      setError(null)
      try {
        await confirmEmailVerification(token)
        setDone(true)
      } catch (caught) {
        setError(emailActionErrorOf(caught))
      } finally {
        setBusy(false)
      }
    })
  }

  const home = (
    <p className="auth-links">
      <a href="#/">الرجوع للرئيسية</a>
    </p>
  )
  if (done) {
    return (
      <Card title="بريدك اتأكد">
        <p className="notice notice-good" role="status">
          تم تأكيد بريدك الإلكتروني.
        </p>
        <a className="btn btn-primary" href="#/">
          الرجوع للرئيسية
        </a>
      </Card>
    )
  }
  if (token === null) {
    return (
      <Card title="الرابط غير صالح">
        <p className="error-note" role="alert">
          الرابط ده غير صالح أو مدته انتهت. اطلب رابط تأكيد جديد من «حسابي» بعد ما تسجّل الدخول.
        </p>
        {home}
      </Card>
    )
  }
  return (
    <Card title="تأكيد البريد الإلكتروني">
      <p className="muted">اضغط الزرار عشان تأكد إن البريد ده بتاعك.</p>
      <ErrorNote message={error} />
      <button type="button" className="btn btn-primary" onClick={() => void confirm()} disabled={busy} aria-busy={busy}>
        {busy ? 'جاري التأكيد…' : 'أكّد بريدي'}
      </button>
      {home}
    </Card>
  )
}
