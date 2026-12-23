import { NOUNS, countPhrase } from '../lib/plural.ts'
import { useEffect, useState } from 'react'
import { AuthLayout } from './AuthLayout.tsx'
import type { FormEvent } from 'react'
import { loadPublicCatalog, startTrial } from '../api/company.ts'
import type { PublicPlan, PublicProduct } from '../api/company.ts'
import { useAuth } from './auth-context.ts'
import { ErrorNote, Field, PlanName } from '../components/ui.tsx'
import { PASSWORD_MAX, PASSWORD_MIN, hasProblems, registerProblems } from '../lib/account-security.ts'
import type { RegisterProblems } from '../lib/account-security.ts'
import { buildOffers } from '../lib/company-offers.ts'
import { registerErrorMessage } from '../lib/labels.ts'
import { findOffer } from '../lib/plan-choice.ts'
import type { PlanChoice } from '../lib/plan-choice.ts'
import { TRIAL_FAILED_HASH, usePlanChoice } from '../lib/useRoute.ts'
import { useSingleFlight } from '../lib/useSingleFlight.ts'

type Selected = { status: 'none' } | { status: 'loading' } | { status: 'invalid' } | { status: 'valid'; product: PublicProduct; plan: PublicPlan }

/**
 * الباقة المختارة من الرابط، متراجعة على الكتالوج العام. الرابط مجرد اقتراح من برّه: لو النظام أو
 * الباقة مش متاحين (أو الكود متلاعب فيه) بنتجاهلها ونسجّل عادي. الخادم بيراجع تاني عند بدء التجربة.
 */
function useSelectedPlan(choice: PlanChoice | null): Selected {
  const key = choice === null ? null : `${choice.productCode}/${choice.planCode}`
  const [resolved, setResolved] = useState<{
    key: string
    found: { product: PublicProduct; plan: PublicPlan } | null
  } | null>(null)

  useEffect(() => {
    if (choice === null || key === null) return
    let active = true
    loadPublicCatalog()
      .then((catalog) => findOffer(buildOffers(catalog.products, catalog.plansByProduct, new Set()), choice))
      .catch(() => null)
      .then((found) => {
        if (active) setResolved({ key, found })
      })
    return () => {
      active = false
    }
  }, [choice, key])

  if (choice === null) return { status: 'none' }
  if (resolved?.key !== key) return { status: 'loading' }
  return resolved.found === null ? { status: 'invalid' } : { status: 'valid', ...resolved.found }
}

/**
 * تسجيل شركة جديدة: الخادم بيعمل الشركة والمالك في transaction واحدة وبيفتح جلسة جاهزة.
 * لو الزائر جاي من صفحة الباقات (#/register?product=&plan=)، بنبدأ له التجربة بعد التسجيل على طول.
 */
export function RegisterPage() {
  const { signUp } = useAuth()
  const selected = useSelectedPlan(usePlanChoice())
  const [companyName, setCompanyName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [problems, setProblems] = useState<RegisterProblems>({
    companyName: null,
    email: null,
    password: null,
  })
  const once = useSingleFlight()

  // الواجهة بتبعت الكود بس (الخادم بيقرر المدة والحالة). لو فشل بدء التجربة، الزائر بيوصل لصفحة
  // «ابدأ تجربة» برسالة بتقوله إن التسجيل تم والتجربة هي اللي لسه، والتسجيل نفسه ثابت.
  async function afterRegister() {
    if (selected.status !== 'valid') {
      window.location.hash = '#/start'
      return
    }
    try {
      await startTrial(selected.product.code, selected.plan.code)
      window.location.hash = '#/'
    } catch {
      window.location.hash = TRIAL_FAILED_HASH
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    // التحقق قبل الإرسال بنفس حدود الخادم: الخطأ تحت حقله، والتركيز لأول حقل فيه مشكلة.
    const found = registerProblems({ companyName, email, password })
    setProblems(found)
    if (hasProblems(found)) {
      setError(null)
      const first = found.companyName !== null ? 'register-company' : found.email !== null ? 'register-email' : 'register-password'
      document.getElementById(first)?.focus()
      return
    }
    // نقرتين بسرعة كانوا هيبعتوا تسجيلين: التاني بيرجع «البريد مسجّل» بعد ما الأول نجح. القفل بيمنعه.
    await once(async () => {
      setBusy(true)
      setError(null)
      try {
        await signUp({ companyName: companyName.trim(), email: email.trim(), password }, afterRegister)
      } catch (caught) {
        setError(registerErrorMessage(caught))
        setBusy(false)
      }
    })
  }

  return (
    <AuthLayout scene="register" title="تسجيل شركة جديدة" text="سجّل شركتك مرة واحدة، وتحت حسابها كل الأنظمة اللي تشترك فيها.">
      <form className="form auth-form" noValidate onSubmit={(event) => void submit(event)}>
        {selected.status === 'valid' ? (
          <p className="notice">
            بعد التسجيل هنبدأ لك تجربة <strong>{countPhrase(selected.plan.trialDays, NOUNS.day)}</strong> لنظام <strong>{selected.product.name}</strong> (باقة{' '}
            <PlanName code={selected.plan.code} />
            ). <a href="/plans">غيّر الباقة</a>
          </p>
        ) : null}
        {selected.status === 'invalid' ? (
          <p className="notice">
            الباقة المختارة مش متاحة دلوقتي. تقدر تسجّل وتختار من جوه حسابك، أو <a href="/plans">اختار باقة</a>.
          </p>
        ) : null}
        <Field label="اسم الشركة" error={problems.companyName}>
          <input
            id="register-company"
            aria-invalid={problems.companyName !== null}
            value={companyName}
            onChange={(event) => setCompanyName(event.target.value)}
            minLength={2}
            maxLength={200}
            required
            autoFocus
          />
        </Field>
        <Field label="البريد الإلكتروني" error={problems.email}>
          <input
            id="register-email"
            className="ltr"
            inputMode="email"
            aria-invalid={problems.email !== null}
            type="email"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
        </Field>
        <Field label="كلمة السر" hint={`${PASSWORD_MIN} حرف على الأقل، وما تحتويش على بريدك ولا تكون شائعة.`} error={problems.password}>
          <input
            id="register-password"
            className="ltr"
            aria-invalid={problems.password !== null}
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            minLength={PASSWORD_MIN}
            maxLength={PASSWORD_MAX}
            required
          />
        </Field>
        <ErrorNote message={error} />
        <button type="submit" className="btn btn-primary" disabled={busy || selected.status === 'loading'} aria-busy={busy}>
          {busy ? 'جاري التسجيل…' : 'إنشاء الحساب'}
        </button>
        <p className="auth-other">
          عندك حساب؟ <a href="#/login">دخول</a>، أو شوف <a href="/plans">الباقات</a>
        </p>
      </form>
    </AuthLayout>
  )
}
