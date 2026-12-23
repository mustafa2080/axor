import { useEffect, useState } from 'react'
import { AuthLayout } from './AuthLayout.tsx'
import type { FormEvent } from 'react'
import { useAuth } from './auth-context.ts'
import type { MfaChallenge } from '../api/client.ts'
import { ErrorNote, Field } from '../components/ui.tsx'
import { hasProblems, loginProblems } from '../lib/account-security.ts'
import type { LoginProblems } from '../lib/account-security.ts'
import { errorMessage } from '../lib/labels.ts'
import { mfaCodeProblem, mfaSignInFailure } from '../lib/mfa.ts'
import type { MfaCodeKind } from '../lib/mfa.ts'
import { useSingleFlight } from '../lib/useSingleFlight.ts'

/**
 * الخطوة التانية لموظف المنصة اللي مفعّل التحقق بخطوتين (ADR-0064): كود التطبيق، أو كود استرجاع لو التليفون
 * مش معاه. التذكرة صلاحيتها 5 دقايق؛ لو خلصت بنرجع لكلمة السر.
 */
function CodeStep({ ticket, onExpired, onBack }: { ticket: MfaChallenge; onExpired: (message: string) => void; onBack: () => void }) {
  const { completeMfa } = useAuth()
  const [kind, setKind] = useState<MfaCodeKind>('app')
  const [code, setCode] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const once = useSingleFlight()
  // التركيز على الحقل مع أول ظهور ومع كل تبديل بين النوعين.
  useEffect(() => {
    document.getElementById('login-code')?.focus()
  }, [kind])

  async function submit(event: FormEvent) {
    event.preventDefault()
    const found = mfaCodeProblem(code, kind)
    setProblem(found)
    setError(null)
    if (found !== null) {
      document.getElementById('login-code')?.focus()
      return
    }
    await once(async () => {
      setBusy(true)
      try {
        await completeMfa(ticket.mfaToken, code.trim())
      } catch (caught) {
        const failure = mfaSignInFailure(caught)
        if (failure.kind === 'expired') {
          onExpired(failure.message)
          return
        }
        if (failure.kind === 'code') {
          setProblem(failure.message)
          setCode('')
          document.getElementById('login-code')?.focus()
        } else {
          setError(failure.message)
        }
        setBusy(false)
      }
    })
  }

  function switchKind() {
    setKind(kind === 'app' ? 'recovery' : 'app')
    setCode('')
    setProblem(null)
    setError(null)
  }

  return (
    <AuthLayout
      scene="login"
      title="التحقق بخطوتين"
      text={kind === 'app' ? 'افتح تطبيق المصادقة على تليفونك واكتب الكود الظاهر لحساب المنصة.' : 'اكتب كود من أكواد الاسترجاع اللي حفظتها. كل كود بيشتغل مرة واحدة.'}
    >
      <form className="form auth-form" noValidate onSubmit={(event) => void submit(event)}>
        <Field label={kind === 'app' ? 'كود التطبيق' : 'كود الاسترجاع'} error={problem}>
          <input
            key={kind}
            id="login-code"
            className="ltr"
            type="text"
            inputMode={kind === 'app' ? 'numeric' : 'text'}
            autoComplete="one-time-code"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={16}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            aria-invalid={problem !== null}
            required
          />
        </Field>
        <ErrorNote message={error} />
        <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy}>
          {busy ? 'جاري التحقق…' : 'تأكيد ودخول'}
        </button>
        <p className="auth-links">
          <button type="button" className="btn-link" onClick={switchKind} disabled={busy}>
            {kind === 'app' ? 'معاييش التليفون، عندي كود استرجاع' : 'هستخدم كود التطبيق'}
          </button>
          <button type="button" className="btn-link" onClick={onBack} disabled={busy}>
            رجوع لكلمة السر
          </button>
        </p>
      </form>
    </AuthLayout>
  )
}

export function LoginPage() {
  const { signIn } = useAuth()
  const [ticket, setTicket] = useState<MfaChallenge | null>(null)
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
        const challenge = await signIn(email.trim(), password)
        if (challenge === null) return
        setTicket(challenge)
        setPassword('')
        setBusy(false)
      } catch (caught) {
        setError(errorMessage(caught, 'login'))
        setBusy(false)
      }
    })
  }

  function leaveCodeStep(message: string | null) {
    setTicket(null)
    setError(message)
  }

  if (ticket !== null) return <CodeStep ticket={ticket} onExpired={leaveCodeStep} onBack={() => leaveCodeStep(null)} />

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
