import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { getMfaStatus, regenerateRecoveryCodes } from '../api/mfa.ts'
import type { MfaStatus } from '../api/mfa.ts'
import { isFeatureOff } from '../lib/account-security.ts'
import { errorMessage } from '../lib/labels.ts'
import { mfaCodeProblem, mfaManageFailure } from '../lib/mfa.ts'
import { useSingleFlight } from '../lib/useSingleFlight.ts'
import { ErrorNote, Field, Status } from './ui.tsx'

// التحقق بخطوتين لموظفي المنصة (ADR-0064): أكواد الاسترجاع، وقسم الحالة جوه «حسابي».

/** زرار نسخ. لو المتصفح رفض (صلاحية أو صفحة مش https) بيقول انسخ بإيدك، والنص ظاهر جنبه أصلاً. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle')
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setState('done')
    } catch {
      setState('failed')
    }
  }
  return (
    <span className="copy">
      <button type="button" className="btn btn-small" onClick={() => void copy()}>
        {label}
      </button>
      <span role="status" className="muted">
        {state === 'done' ? 'اتنسخ.' : state === 'failed' ? 'النسخ اترفض، انسخ بإيدك.' : ''}
      </span>
    </span>
  )
}

/** أكواد الاسترجاع بتتعرض مرة واحدة بس: الخادم بيحفظها hash وما يقدرش يعرضها تاني. */
export function RecoveryCodes({ codes }: { codes: readonly string[] }) {
  return (
    <>
      <p className="notice notice-warn">
        احفظ الأكواد دي دلوقتي في مدير كلمات السر أو على ورق، مش هتظهر تاني. كل كود بيدخّلك مرة واحدة لو التليفون مش معاك.
      </p>
      <ul className="recovery-codes" dir="ltr">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <CopyButton text={codes.join('\n')} label="انسخ الأكواد" />
    </>
  )
}

type State = { status: 'loading' } | { status: 'off' } | { status: 'error'; message: string } | { status: 'ready'; mfa: MfaStatus }

/** قسم «التحقق بخطوتين» في «حسابي». بيختفي لو الميزة مقفولة على الخادم. */
export function TwoStepSection() {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [code, setCode] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [fresh, setFresh] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const once = useSingleFlight()

  const load = useCallback(() => {
    let active = true
    getMfaStatus()
      .then((mfa) => {
        if (active) setState({ status: 'ready', mfa })
      })
      .catch((caught: unknown) => {
        if (active) setState(isFeatureOff(caught) ? { status: 'off' } : { status: 'error', message: errorMessage(caught) })
      })
    return () => {
      active = false
    }
  }, [])
  useEffect(load, [load])

  async function submit(event: FormEvent) {
    event.preventDefault()
    const found = mfaCodeProblem(code, 'app')
    setProblem(found)
    setError(null)
    if (found !== null) {
      document.getElementById('two-step-code')?.focus()
      return
    }
    await once(async () => {
      setBusy(true)
      try {
        const { recoveryCodes } = await regenerateRecoveryCodes(code.trim())
        setFresh(recoveryCodes)
        setCode('')
        load()
      } catch (caught) {
        const failure = mfaManageFailure(caught)
        if (failure.kind === 'code') setProblem(failure.message)
        else setError(failure.message)
      } finally {
        setBusy(false)
      }
    })
  }

  if (state.status === 'off') return null
  return (
    <>
      <h4>التحقق بخطوتين</h4>
      {state.status === 'loading' ? (
        <div role="status" aria-live="polite">
          <span className="sr-only">جاري تحميل حالة التحقق بخطوتين…</span>
          <div className="skeleton-row" aria-hidden="true">
            <span className="skeleton" />
            <span className="skeleton" />
          </div>
        </div>
      ) : state.status === 'error' ? (
        <>
          <ErrorNote message={state.message} />
          <div className="form-actions">
            <button type="button" className="btn btn-small" onClick={() => void load()}>
              إعادة المحاولة
            </button>
          </div>
        </>
      ) : !state.mfa.enabled ? (
        <p className="muted">لسه مش مفعّل على حسابك. هيتطلب منك في الدخول الجاي.</p>
      ) : (
        <>
          <p>
            <Status kind="active">مفعّل</Status> <span className="muted">أكواد استرجاع باقية: {state.mfa.recoveryCodesLeft}</span>
          </p>
          {fresh === null ? (
            <form className="form" noValidate onSubmit={(event) => void submit(event)}>
              <Field label="كود التطبيق" hint="بيطلّع 10 أكواد استرجاع جديدة، والأكواد القديمة كلها بتقف." error={problem}>
                <input
                  id="two-step-code"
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
                <button type="submit" className="btn" disabled={busy} aria-busy={busy}>
                  {busy ? 'جاري التوليد…' : 'أكواد استرجاع جديدة'}
                </button>
              </div>
            </form>
          ) : (
            <RecoveryCodes codes={fresh} />
          )}
        </>
      )}
    </>
  )
}
