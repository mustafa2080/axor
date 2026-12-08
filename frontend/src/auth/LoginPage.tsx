import { useState } from 'react'
import { AuthLayout } from './AuthLayout.tsx'
import type { FormEvent } from 'react'
import { useAuth } from './auth-context.ts'
import { ErrorNote, Field } from '../components/ui.tsx'
import { hasProblems, loginProblems } from '../lib/account-security.ts'
import type { LoginProblems } from '../lib/account-security.ts'
import { errorMessage } from '../lib/labels.ts'
import { useSingleFlight } from '../lib/useSingleFlight.ts'

export function LoginPage() {
  const { signIn } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [problems, setProblems] = useState<LoginProblems>({
    email: null,
    password: null,
  })
  const once = useSingleFlight()

  async function submit(event: FormEvent) {
    event.preventDefault()
    // التحقق قبل الإرسال (شكل البريد والحقول المطلوبة): الخطأ بيظهر تحت حقله، والتركيز بيروح لأول حقل ناقص.
    const found = loginProblems({ email, password })
    setProblems(found)
    if (hasProblems(found)) {
      setError(null)
      document.getElementById(found.email !== null ? 'login-email' : 'login-password')?.focus()
      return
    }
    // Enter مرتين بسرعة بيسبق إعادة الرسم؛ القفل بيمنع طلب دخول تاني.
    await once(async () => {
      setBusy(true)
      setError(null)
      try {
        await signIn(email.trim(), password)
      } catch (caught) {
        setError(errorMessage(caught, 'login'))
        setBusy(false)
      }
    })
  }

  return (
    <AuthLayout scene="login" title="تسجيل الدخول" text="ادخل ببريدك وكلمة السر.">
      <form className="form auth-form" noValidate onSubmit={(event) => void submit(event)}>
        <Field label="البريد الإلكتروني" error={problems.email}>
          <input
            id="login-email"
            className="ltr"
            inputMode="email"
            aria-invalid={problems.email !== null}
            type="email"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
            autoFocus
          />
        </Field>
        <Field label="كلمة السر" error={problems.password}>
          <input
            id="login-password"
            className="ltr"
            aria-invalid={problems.password !== null}
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </Field>
        <ErrorNote message={error} />
        <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy}>
          {busy ? 'جاري الدخول…' : 'دخول'}
        </button>
        <p className="auth-links">
          <a href="#/forgot-password">نسيت كلمة السر؟</a>
        </p>
        <p className="auth-other">
          معندكش حساب؟ <a href="/plans">شوف الباقات</a> أو <a href="#/register">سجّل شركتك</a>
        </p>
      </form>
    </AuthLayout>
  )
}
