import { useState } from 'react'
import type { FormEvent } from 'react'
import { beginMfaSetup, confirmMfaSetup } from '../api/mfa.ts'
import type { MfaSetup } from '../api/mfa.ts'
import type { SessionUser } from '../api/client.ts'
import { AuthLayout } from '../auth/AuthLayout.tsx'
import { useAuth } from '../auth/auth-context.ts'
import { CopyButton, RecoveryCodes } from '../components/TwoStep.tsx'
import { BrandMark, ErrorNote, Field } from '../components/ui.tsx'
import { groupSecret, mfaCodeProblem, mfaManageFailure } from '../lib/mfa.ts'
import { useSingleFlight } from '../lib/useSingleFlight.ts'

type Step = { kind: 'intro' } | { kind: 'key'; setup: MfaSetup } | { kind: 'codes'; codes: string[] }

/**
 * موظف منصة من غير تطبيق مصادقة والميزة مفعّلة (ADR-0064): الخادم بيرفض كل حاجة بـ MFA_SETUP_REQUIRED لحد
 * ما الإعداد يخلص، فالشاشة دي هي الوحيدة اللي بتتفتح له. المفتاح بيتطلب بزرار مش تلقائي: كل طلب بيبدّل
 * المفتاح، وطلبين ورا بعض كانوا هيعرضوا مفتاح قديم.
 */
export function MfaSetupPage({ user, onSignOut }: { user: SessionUser; onSignOut: () => void }) {
  const { replaceUser } = useAuth()
  const [step, setStep] = useState<Step>({ kind: 'intro' })
  const [code, setCode] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const once = useSingleFlight()

  async function attempt(action: () => Promise<void>) {
    await once(async () => {
      setBusy(true)
      setError(null)
      try {
        await action()
      } catch (caught) {
        const failure = mfaManageFailure(caught)
        if (failure.kind === 'code') {
          setProblem(failure.message)
          document.getElementById('mfa-code')?.focus()
        } else {
          setError(failure.message)
        }
      } finally {
        setBusy(false)
      }
    })
  }

  const start = () => attempt(async () => setStep({ kind: 'key', setup: await beginMfaSetup() }))

  async function confirm(event: FormEvent) {
    event.preventDefault()
    const found = mfaCodeProblem(code, 'app')
    setProblem(found)
    if (found !== null) {
      document.getElementById('mfa-code')?.focus()
      return
    }
    await attempt(async () => setStep({ kind: 'codes', codes: (await confirmMfaSetup(code.trim())).recoveryCodes }))
  }

  const signOut = (
    <button type="button" className="btn-link" title="خروج" onClick={onSignOut}>
      خروج
    </button>
  )

  return (
    <div className="first-step">
      <BrandMark />
      <AuthLayout
        scene={null}
        title="فعّل التحقق بخطوتين"
        text={
          <>
            حساب <span className="ltr">{user.email}</span> بيتحكم في بيانات الشركات، فالدخول محتاج كود من تليفونك مع كلمة السر.
          </>
        }
      >
          {step.kind === 'intro' ? (
            <div className="form auth-form">
              <p>هتحتاج تطبيق مصادقة على تليفونك، زي Google Authenticator أو Microsoft Authenticator. الإعداد بياخد حوالي دقيقة.</p>
              <ErrorNote message={error} />
              <div className="form-actions">
                <button type="button" className="btn btn-primary" onClick={() => void start()} disabled={busy} aria-busy={busy}>
                  {busy ? 'جاري التجهيز…' : 'ابدأ الإعداد'}
                </button>
                {signOut}
              </div>
            </div>
          ) : step.kind === 'key' ? (
            <form className="form auth-form" noValidate onSubmit={(event) => void confirm(event)}>
              <p>في التطبيق اختار «إضافة حساب» وبعدها «إدخال مفتاح الإعداد»، واكتب المفتاح ده. النوع: حسب الوقت (Time based).</p>
              <p className="setup-key" dir="ltr">
                {groupSecret(step.setup.secret)}
              </p>
              <CopyButton text={step.setup.secret} label="انسخ المفتاح" />
              <p className="muted">
                فاتح الصفحة من نفس التليفون؟ <a href={step.setup.otpauthUri}>افتح في تطبيق المصادقة</a>
              </p>
              <Field label="الكود الظاهر في التطبيق" error={problem}>
                <input
                  id="mfa-code"
                  className="ltr"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={7}
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  aria-invalid={problem !== null}
                  required
                />
              </Field>
              <ErrorNote message={error} />
              <div className="form-actions">
                <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy}>
                  {busy ? 'جاري التفعيل…' : 'فعّل'}
                </button>
                {signOut}
              </div>
            </form>
          ) : (
            <div className="form auth-form">
              <h2>التحقق بخطوتين اتفعّل</h2>
              <RecoveryCodes codes={step.codes} />
              <div className="form-actions">
                <button type="button" className="btn btn-primary" onClick={() => replaceUser({ ...user, mfaSetupRequired: false })}>
                  حفظت الأكواد، افتح اللوحة
                </button>
              </div>
            </div>
          )}
      </AuthLayout>
    </div>
  )
}
