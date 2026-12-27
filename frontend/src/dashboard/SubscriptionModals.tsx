import { NOUNS, countPhrase } from '../lib/plural.ts'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { listCatalog } from '../api/catalog.ts'
import { changeSubscriptionPlan, renewSubscription } from '../api/dashboard.ts'
import { ErrorNote, Field, Loading, Modal, PlanName, Select } from '../components/ui.tsx'
import { addSubscription } from '../api/subscriptions.ts'
import { addSystemError, parseRenewDays, renewError } from '../lib/dashboard.ts'
import { createKeyHolder } from '../lib/idempotency.ts'
import { errorMessage } from '../lib/labels.ts'
import { formatMoney } from '../lib/money.ts'
import { planName } from '../lib/plan-labels.ts'
import { DateTimeText, Money } from '../components/Value.tsx'
import { useSingleFlight } from '../lib/useSingleFlight.ts'
import { dateInputValue, periodEndIso, renewedEnd } from '../lib/subscription-actions.ts'
import type { RenewCurrent } from '../lib/subscription-actions.ts'

const PRESETS = [30, 90, 365] as const

/**
 * تجديد يدوي (مفيش دفع أونلاين): يا إما عدد أيام بيتضاف على نهاية الفترة الشغّالة (أو من النهارده لو
 * الاشتراك منتهي)، يا إما تاريخ نهاية محدد. الخادم هو اللي بيحسب التاريخ الجديد. `expectedPeriodEnd` هو
 * التاريخ اللي الشاشة كانت عارضاه: لو موظف تاني جدّد في نفس اللحظة الخادم بيرفض (409) بدل ما الأيام تتضاف مرتين.
 */
export function RenewModal({
  subscriptionId,
  subject,
  endLabel,
  expectedPeriodEnd,
  current,
  price,
  onDone,
  onStale,
  onClose,
}: {
  subscriptionId: string
  subject: string
  /** نهاية الفترة الحالية جاهزة للعرض، أو null. */
  endLabel: string | null
  /** undefined = ما نبعتش الشرط (الشاشة مش عارفة نهاية الفترة المخزّنة). */
  expectedPeriodEnd?: string | null
  /** حالة الاشتراك ونهاية فترته المخزّنة: منهم بتتحسب «النهاية الجديدة» قبل التأكيد. من غيرها المعاينة بالأيام ما بتظهرش. */
  current?: RenewCurrent
  /** سعر الباقة لو معروف. */
  price?: { priceMinor: number; currency: string; billingPeriod?: unknown } | null
  onDone: () => void
  /** الخادم قال إن الاشتراك اتغيّر: الشاشة تعيد القراءة. */
  onStale?: () => void
  onClose: () => void
}) {
  const [mode, setMode] = useState<'days' | 'until'>('days')
  const [days, setDays] = useState('30')
  const [date, setDate] = useState(() => dateInputValue(new Date(), 30))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [keys] = useState(() => createKeyHolder())
  // «دلوقتي» بتتثبت عند فتح النافذة: المعاينة ما بتتغيرش مع كل رسمة، والخادم هو اللي بيحسب النهائي.
  const [now] = useState(() => new Date())
  const preview = renewedEnd(mode === 'days' ? { days: parseRenewDays(days) } : { until: date }, current, now)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setError(null)
    let body: { days: number } | { until: string }
    if (mode === 'days') {
      const count = parseRenewDays(days)
      if (count === null) {
        setError('عدد الأيام لازم يكون رقم صحيح من 1 لـ 1830.')
        return
      }
      body = { days: count }
    } else {
      const until = periodEndIso(date, new Date())
      if (until === null) {
        setError('اختار تاريخ نهاية في المستقبل وخلال 5 سنين.')
        return
      }
      body = { until }
    }
    setBusy(true)
    try {
      // نفس المفتاح لنفس الطلب بالظبط: إعادة الضغط بعد انقطاع ما تجددش مرتين (ADR-0026).
      const key = keys.keyFor(`${subscriptionId}:${JSON.stringify(body)}`)
      await renewSubscription(subscriptionId, expectedPeriodEnd === undefined ? body : { ...body, expectedPeriodEnd }, key)
      keys.clear()
      onDone()
      onClose()
    } catch (caught) {
      setError(renewError(caught))
      if (caught instanceof Error && caught.message.includes('changed meanwhile')) onStale?.()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="تجديد الاشتراك" onClose={onClose}>
      <form noValidate onSubmit={(event) => void submit(event)} className="form">
        <p className="modal-subject">{subject}</p>
        <p className="modal-text">{endLabel === null ? 'الاشتراك من غير تاريخ نهاية مسجّل.' : `نهاية الفترة الحالية: ${endLabel}.`} التجديد بيخلّي الاشتراك نشط.</p>
        {/* يا ده يا ده: جزئين متساويين، وتحتهم راديو حقيقي (الأسهم والمسافة بيشتغلوا، وقارئ الشاشة بيقول «1 من 2»). */}
        <fieldset className="choice">
          <legend>التجديد بـ</legend>
          <div className="choice-options">
            <label className="choice-option">
              <input type="radio" name="renew-mode" checked={mode === 'days'} onChange={() => setMode('days')} />
              <span>عدد أيام</span>
            </label>
            <label className="choice-option">
              <input type="radio" name="renew-mode" checked={mode === 'until'} onChange={() => setMode('until')} />
              <span>تاريخ نهاية محدد</span>
            </label>
          </div>
        </fieldset>
        {mode === 'days' ? (
          <div className="field">
            <label className="field-label" htmlFor="renew-days">
              عدد الأيام
            </label>
            <div className="renew-days">
              <input
                id="renew-days"
                type="number"
                inputMode="numeric"
                min={1}
                max={1830}
                value={days}
                aria-describedby="renew-days-hint"
                onChange={(event) => setDays(event.target.value)}
              />
              {/* المدد الجاهزة بتملى الحقل وبس: القيمة الوحيدة هي اللي في الحقل، فمفيش زرار «متعلّم». */}
              <div className="presets" role="group" aria-label="مدد جاهزة">
                {PRESETS.map((preset) => (
                  <button key={preset} type="button" className="preset" onClick={() => setDays(String(preset))}>
                    {countPhrase(preset, NOUNS.day)}
                  </button>
                ))}
              </div>
            </div>
            <span className="field-hint" id="renew-days-hint">
              بتتضاف على نهاية الفترة لو الاشتراك لسه شغّال، ومن النهارده لو منتهي.
            </span>
          </div>
        ) : (
          <Field label="نهاية الفترة" hint="الوصول بيفضل لحد آخر اليوم ده.">
            <input id="renew-until" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </Field>
        )}
        {/* النتيجة قبل التأكيد. لو مش ممكن تتحسب (مدخل غلط، أو نهاية الفترة المخزّنة مش معروفة) السطر ما بيظهرش. */}
        {preview === null && (price === null || price === undefined) ? null : (
          <dl className="facts renew-result" data-renew-preview aria-live="polite">
            {preview === null ? null : (
              <div>
                <dt>النهاية الجديدة</dt>
                <dd>
                  <DateTimeText value={preview.toISOString()} />
                </dd>
              </div>
            )}
            {price === null || price === undefined ? null : (
              <div>
                <dt>سعر الباقة</dt>
                <dd>
                  <Money minor={price.priceMinor} currency={price.currency} period={price.billingPeriod} />
                </dd>
              </div>
            )}
          </dl>
        )}
        <ErrorNote message={error} />
        <div className="modal-actions">
          <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy}>
            {busy ? 'جاري التجديد…' : 'تأكيد التجديد'}
          </button>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            إلغاء
          </button>
        </div>
      </form>
    </Modal>
  )
}

interface PlanOption {
  code: string
  price: string | null
}

type Options = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; plans: PlanOption[] }

/**
 * نقل اشتراك شغّال لباقة تانية من نفس النظام. تاريخ النهاية والحالة ما بيتغيّروش، ومفيش تحصيل ولا استرجاع
 * (مفيش دفع). الباقات من كتالوج الإدارة: النشطة اللي ليها إصدار ساري بس.
 */
export function ChangePlanModal({
  subscriptionId,
  subject,
  productCode,
  currentPlanCode,
  onDone,
  onClose,
}: {
  subscriptionId: string
  subject: string
  productCode: string
  currentPlanCode: string
  onDone: () => void
  onClose: () => void
}) {
  const [options, setOptions] = useState<Options>({ status: 'loading' })
  const [planCode, setPlanCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    listCatalog().then(
      (products) => {
        if (!active) return
        const product = products.find((item) => item.code === productCode)
        const plans = (product?.plans ?? [])
          .filter((plan) => plan.status === 'active' && plan.currentVersionId !== null && plan.code !== currentPlanCode)
          .map((plan) => {
            const version = plan.versions.find((item) => item.id === plan.currentVersionId)
            return {
              code: plan.code,
              price: version === undefined ? null : formatMoney(version.priceMinor, version.currency, version.billingPeriod),
            }
          })
        setOptions({ status: 'ready', plans })
        setPlanCode(plans[0]?.code ?? '')
      },
      (caught: unknown) => {
        if (active) setOptions({ status: 'error', message: errorMessage(caught) })
      },
    )
    return () => {
      active = false
    }
  }, [productCode, currentPlanCode])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || planCode === '') return
    setBusy(true)
    setError(null)
    try {
      await changeSubscriptionPlan(subscriptionId, { planCode })
      onDone()
      onClose()
    } catch (caught) {
      setError(renewError(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="تغيير الباقة" onClose={onClose}>
      <form noValidate onSubmit={(event) => void submit(event)} className="form">
        <p className="modal-subject">{subject}</p>
        <p className="modal-text">
          الباقة الحالية: <PlanName code={currentPlanCode} />. تاريخ النهاية والحالة ما بيتغيّروش، والاشتراك بيمشي على الإصدار الساري للباقة الجديدة.
        </p>
        {options.status === 'loading' ? <Loading shape="table" label="جاري تحميل الباقات…" /> : null}
        {options.status === 'error' ? <ErrorNote message={options.message} /> : null}
        {options.status === 'ready' && options.plans.length === 0 ? <p className="notice">النظام ده ما فيهوش باقة نشطة تانية تتنقل لها.</p> : null}
        {options.status === 'ready' && options.plans.length > 0 ? (
          <Field label="الباقة الجديدة">
            <Select id="change-plan-code" value={planCode} onChange={(event) => setPlanCode(event.target.value)}>
              {options.plans.map((plan) => (
                <option key={plan.code} value={plan.code}>
                  {planName(plan.code).text}
                  {plan.price === null ? '' : ` — ${plan.price}`}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <ErrorNote message={error} />
        <div className="modal-actions">
          <button type="submit" className="btn btn-primary" disabled={busy || planCode === ''} aria-busy={busy}>
            {busy ? 'جاري التغيير…' : 'تأكيد تغيير الباقة'}
          </button>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            إلغاء
          </button>
        </div>
      </form>
    </Modal>
  )
}

type Catalog = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; systems: Array<{ code: string; name: string; plans: PlanOption[] }> }

/**
 * نظام جديد لشركة من ملفها (ADR-0068): تجربة، أو فترة مدفوعة بعد ما العميل يدفع. الشركة ليها اشتراك واحد في كل
 * نظام، فاللي عندها أصلاً (`taken`، حتى لو ملغي) ما بيظهرش هنا: بيتفعّل من صفه.
 */
export function AddSystemModal({ company, taken, onDone, onClose }: { company: { id: string; name: string }; taken: readonly string[]; onDone: () => void; onClose: () => void }) {
  const [catalog, setCatalog] = useState<Catalog>({ status: 'loading' })
  const [productCode, setProductCode] = useState<string | null>(null)
  const [planCode, setPlanCode] = useState<string | null>(null)
  const [kind, setKind] = useState<'trial' | 'paid'>('trial')
  const [days, setDays] = useState('14')
  const [problem, setProblem] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const once = useSingleFlight()

  useEffect(() => {
    let active = true
    listCatalog().then(
      (products) => {
        if (!active) return
        const systems = products
          .filter((product) => product.status === 'available')
          .map((product) => ({
            code: product.code,
            name: product.name,
            plans: product.plans
              .filter((plan) => plan.status === 'active' && plan.currentVersionId !== null)
              .map((plan) => {
                const version = plan.versions.find((item) => item.id === plan.currentVersionId)
                return { code: plan.code, price: version === undefined ? null : formatMoney(version.priceMinor, version.currency, version.billingPeriod) }
              }),
          }))
          .filter((system) => system.plans.length > 0)
        setCatalog({ status: 'ready', systems })
      },
      (caught: unknown) => {
        if (active) setCatalog({ status: 'error', message: errorMessage(caught) })
      },
    )
    return () => {
      active = false
    }
  }, [])

  const systems = catalog.status === 'ready' ? catalog.systems.filter((system) => !taken.includes(system.code)) : []
  const system = systems.find((item) => item.code === productCode) ?? systems[0]
  const plan = system?.plans.find((item) => item.code === planCode) ?? system?.plans[0]

  async function submit(event: FormEvent) {
    event.preventDefault()
    const count = parseRenewDays(days)
    setProblem(count === null ? 'اكتب عدد أيام من 1 لـ 1830.' : null)
    setError(null)
    if (count === null) {
      document.getElementById('add-system-days')?.focus()
      return
    }
    if (system === undefined || plan === undefined) return
    await once(async () => {
      setBusy(true)
      try {
        await addSubscription(company.id, { productCode: system.code, planCode: plan.code, kind, days: count })
        onDone()
        onClose()
      } catch (caught) {
        setError(addSystemError(caught))
        setBusy(false)
      }
    })
  }

  return (
    <Modal title="إضافة نظام" onClose={onClose}>
      <form noValidate onSubmit={(event) => void submit(event)} className="form">
        <p className="modal-subject">
          <bdi>{company.name}</bdi>
        </p>
        {catalog.status === 'loading' ? <Loading shape="table" label="جاري تحميل الأنظمة…" /> : null}
        {catalog.status === 'error' ? <ErrorNote message={catalog.message} /> : null}
        {catalog.status === 'ready' && system === undefined ? <p className="notice">الشركة عندها كل الأنظمة المتاحة. لو اشتراك منهم وقف، فعّله من صفه في ملف الشركة.</p> : null}
        {system === undefined || plan === undefined ? null : (
          <>
            <Field label="النظام">
              <Select id="add-system-product" value={system.code} onChange={(event) => setProductCode(event.target.value)}>
                {systems.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="الباقة">
              <Select id="add-system-plan" value={plan.code} onChange={(event) => setPlanCode(event.target.value)}>
                {system.plans.map((item) => (
                  <option key={item.code} value={item.code}>
                    {planName(item.code).text}
                    {item.price === null ? '' : ` — ${item.price}`}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="النوع" hint={kind === 'paid' ? 'مفيش دفع أونلاين: اختاره بعد ما العميل يدفع.' : undefined}>
              <Select id="add-system-kind" value={kind} onChange={(event) => setKind(event.target.value === 'paid' ? 'paid' : 'trial')}>
                <option value="trial">تجربة</option>
                <option value="paid">فترة مدفوعة</option>
              </Select>
            </Field>
            <Field label="عدد الأيام من النهارده" error={problem}>
              <input id="add-system-days" type="text" inputMode="numeric" className="ltr" maxLength={4} value={days} onChange={(event) => setDays(event.target.value)} required />
            </Field>
          </>
        )}
        <ErrorNote message={error} />
        <div className="modal-actions">
          <button type="submit" className="btn btn-primary" disabled={busy || system === undefined} aria-busy={busy}>
            {busy ? 'جاري الإضافة…' : 'أضف النظام'}
          </button>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            إلغاء
          </button>
        </div>
      </form>
    </Modal>
  )
}
