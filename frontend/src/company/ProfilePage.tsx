import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { getCompanyProfile, updateCompanyProfile } from '../api/company.ts'
import type { CompanyProfile, CompanySubscription } from '../api/company.ts'
import type { SessionUser } from '../api/client.ts'
import { DataTable, ErrorNote, Field, Loading, Numeral, PageHeader, PlanName, Section, Status } from '../components/ui.tsx'
import { DateText } from '../components/Value.tsx'
import type { Column, StatusKind } from '../components/ui.tsx'
import {
  CONTACT_FIELDS,
  CONTACT_MAX,
  canEditCompanyProfile,
  contactDraft,
  contactLabel,
  contactPatch,
  serverContactErrors,
  validateContact,
} from '../lib/company-profile.ts'
import type { ContactDraft, ContactErrors, ContactField } from '../lib/company-profile.ts'
import { daysPhrase } from '../lib/day-ruler.ts'
import { formatDate, isMissing } from '../lib/format.ts'
import { errorMessage, tenantStatusLabel } from '../lib/labels.ts'
import { profileFigure, renewalView, seatFigure } from '../lib/renewal-view.ts'
import { useSingleFlight } from '../lib/useSingleFlight.ts'
import { RenewalStatus } from './Renewal.tsx'

const MISSING = 'غير محدد'

const tenantStatusKind: Record<string, StatusKind> = { active: 'active', suspended: 'danger', closed: 'ended' }

/** نص للعرض أو «غير محدد». */
function shown(value: unknown): string {
  return typeof value === 'string' && value.trim() !== '' ? value : MISSING
}

const contactHint: Partial<Record<ContactField, string>> = {
  email: 'البريد اللي إدارة المنصة تراسل الشركة عليه. مش بريد الدخول.',
  phone: 'من 7 لـ 15 رقم، وممكن يبدأ بـ +.',
  commercialRegistrationNo: 'زي ما هو مكتوب في السجل التجاري.',
}

/** نوع الحقل ولوحة المفاتيح على الموبايل. البريد والتليفون والسجل لاتيني (LTR). */
function inputProps(field: ContactField) {
  switch (field) {
    case 'email':
      return { type: 'email', inputMode: 'email' as const, autoComplete: 'email', dir: 'ltr' as const }
    case 'phone':
      return { type: 'tel', inputMode: 'tel' as const, autoComplete: 'tel', dir: 'ltr' as const }
    case 'city':
      return { type: 'text', autoComplete: 'address-level2' }
    case 'address':
      return { type: 'text', autoComplete: 'street-address' }
    case 'commercialRegistrationNo':
      return { type: 'text', autoComplete: 'off', dir: 'ltr' as const }
  }
}

/** نموذج بيانات التواصل (لمالك الشركة ومديرها). الحقل الفاضي معناه «امسح القيمة». */
export function ContactForm({
  draft,
  errors,
  busy,
  dirty,
  error,
  saved,
  onChange,
  onSubmit,
  onReset,
}: {
  draft: ContactDraft
  errors: ContactErrors
  busy: boolean
  dirty: boolean
  error: string | null
  saved: boolean
  onChange: (field: ContactField, value: string) => void
  onSubmit: () => void
  onReset: () => void
}) {
  function submit(event: FormEvent) {
    event.preventDefault()
    onSubmit()
  }
  return (
    <form className="form" onSubmit={submit} noValidate aria-label="بيانات التواصل">
      {CONTACT_FIELDS.map((field) => (
        <Field key={field} label={contactLabel[field]} hint={contactHint[field]} error={errors[field] ?? null}>
          <input
            {...inputProps(field)}
            name={field}
            value={draft[field]}
            maxLength={CONTACT_MAX[field]}
            disabled={busy}
            onChange={(event) => onChange(field, event.target.value)}
          />
        </Field>
      ))}
      <ErrorNote message={error} />
      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={busy || !dirty} aria-busy={busy}>
          {busy ? 'جاري الحفظ…' : 'حفظ بيانات التواصل'}
        </button>
        {dirty && !busy ? (
          <button type="button" className="btn" onClick={onReset}>
            تراجع
          </button>
        ) : null}
      </div>
      <p className="form-status" role="status">
        {saved && !dirty ? 'تم حفظ بيانات التواصل.' : ''}
      </p>
    </form>
  )
}

/** بيانات التواصل للقراءة بس (عضو، أو قراءة فقط): كل حقل غايب «غير محدد». */
export function ContactFacts({ contact }: { contact: CompanyProfile['contact'] | null | undefined }) {
  const draft = contactDraft(contact)
  return (
    <dl className="facts facts-text">
      {CONTACT_FIELDS.map((field) => (
        <div key={field}>
          <dt>{contactLabel[field]}</dt>
          <dd className={draft[field].trim() === '' ? 'fact-off' : field === 'city' || field === 'address' ? undefined : 'ltr'}>
            {shown(draft[field])}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** الأيام الباقية بالكلام لصف الجدول: «3 أيام»، «ينتهي اليوم»، «متأخر 3 أيام»، أو «غير محدد». */
function RemainingCell({ item }: { item: CompanySubscription }) {
  const view = renewalView(item)
  if (view.rulerStatus !== null) return <span className="muted">{view.statusLabel}</span>
  if (view.daysRemaining === null) return <span className="muted">{view.state === 'no_end_date' ? 'من غير تاريخ انتهاء' : MISSING}</span>
  if (view.daysRemaining < 0) return <span className="text-danger">متأخر {daysPhrase(-view.daysRemaining)}</span>
  if (view.daysRemaining === 0) return <>ينتهي اليوم</>
  return <Numeral value={view.daysRemaining} />
}

const subscriptionColumns: readonly Column<CompanySubscription>[] = [
  { key: 'product', header: 'النظام', cell: (item) => shown(item.productName) },
  { key: 'plan', header: 'الباقة', cell: (item) => (isMissing(item.planCode) ? MISSING : <PlanName code={item.planCode} />) },
  { key: 'state', header: 'الحالة', cell: (item) => <RenewalStatus item={item} /> },
  { key: 'end', header: 'تاريخ النهاية', cell: (item) => renewalView(item).endLabel ?? <span className="muted">{MISSING}</span> },
  { key: 'days', header: 'الأيام الباقية', numeric: true, cell: (item) => <RemainingCell item={item} /> },
]

/** هوية الشركة: الاسم، الحالة، تاريخ التسجيل، المقاعد. الاسم بيتغيّر عن طريق إدارة المنصة بس. */
export function IdentityFacts({ profile }: { profile: CompanyProfile }) {
  const created = formatDate(profile.createdAt)
  const seats = seatFigure(profile.seats)
  const status = typeof profile.status === 'string' ? profile.status : ''
  return (
    <>
      <p className="company-name">{shown(profile.name)}</p>
      <dl className="facts facts-text">
        <div>
          <dt>الحالة</dt>
          <dd>
            {tenantStatusLabel[status as keyof typeof tenantStatusLabel] === undefined ? (
              <span className="fact-off">{MISSING}</span>
            ) : (
              <Status kind={tenantStatusKind[status] ?? 'ended'}>{tenantStatusLabel[status as keyof typeof tenantStatusLabel]}</Status>
            )}
          </dd>
        </div>
        <div>
          <dt>تاريخ التسجيل</dt>
          <dd className={created === '—' ? 'fact-off' : undefined}>
            <DateText value={profile.createdAt} missing={MISSING} />
          </dd>
        </div>
        <div>
          <dt>المقاعد المستخدمة</dt>
          <dd className={seats === undefined ? 'fact-off' : undefined}>
            {seats === undefined ? (
              MISSING
            ) : (
              <>
                <Numeral value={seats.value} /> {seats.unit}
              </>
            )}
          </dd>
        </div>
      </dl>
    </>
  )
}

/** اشتراكات الشركة بتجديدها: جدول، أو جملة واحدة لو مفيش. */
export function ProfileSubscriptions({ items }: { items: readonly CompanySubscription[] | null | undefined }) {
  const rows = Array.isArray(items) ? items : []
  if (rows.length === 0) {
    return (
      <p className="section-empty">
        مفيش اشتراكات لسه. <a href="#/start">ابدأ تجربة مجانية</a>
      </p>
    )
  }
  return <DataTable caption="الاشتراكات" columns={subscriptionColumns} rows={rows} rowKey={(item) => item.productCode} />
}

type State = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; profile: CompanyProfile }

async function fetchProfile(): Promise<State> {
  try {
    return { status: 'ready', profile: await getCompanyProfile() }
  } catch (error) {
    return { status: 'error', message: errorMessage(error, 'tenant') }
  }
}

/**
 * ملف الشركة: الهوية (الاسم، الحالة، تاريخ التسجيل، المقاعد)، بيانات التواصل (نموذج لمالك الشركة ومديرها،
 * وقراءة بس لباقي الأدوار؛ الخادم هو اللي بيفرض ده)، والاشتراكات بتجديدها. كل حقل اختياري ممكن يكون null.
 */
export function ProfilePage({ user }: { user: SessionUser }) {
  const canEdit = user.kind === 'tenant' && canEditCompanyProfile(user.role)
  const [state, setState] = useState<State>({ status: 'loading' })
  const [version, setVersion] = useState(0)
  const [draft, setDraft] = useState<ContactDraft>(contactDraft(null))
  const [errors, setErrors] = useState<ContactErrors>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const once = useSingleFlight()

  useEffect(() => {
    let active = true
    void fetchProfile().then((next) => {
      if (!active) return
      setState(next)
      if (next.status === 'ready') setDraft(contactDraft(next.profile.contact))
    })
    return () => {
      active = false
    }
  }, [version])

  const profile = state.status === 'ready' ? state.profile : null
  const patch = profile === null ? null : contactPatch(profile.contact, draft)

  function save() {
    if (profile === null || patch === null) return
    const found = validateContact(draft)
    setErrors(found)
    setSaved(false)
    if (Object.keys(found).length > 0) {
      setError(null)
      return
    }
    void once(async () => {
      setBusy(true)
      setError(null)
      try {
        const next = await updateCompanyProfile(patch)
        setState({ status: 'ready', profile: next })
        setDraft(contactDraft(next.contact))
        setSaved(true)
      } catch (caught) {
        const fields = serverContactErrors(caught)
        if (fields === null) setError(errorMessage(caught, 'tenant'))
        else setErrors(fields)
      } finally {
        setBusy(false)
      }
    })
  }

  return (
    <>
      <PageHeader title="ملف الشركة" text="بيانات شركتك زي ما هي مسجّلة عند المنصة." figure={profileFigure(profile)} />

      {state.status === 'loading' ? <Loading /> : null}
      {state.status === 'error' ? (
        <div className="page-error">
          <ErrorNote message={state.message} />
          <button type="button" className="btn" onClick={() => setVersion((v) => v + 1)}>
            إعادة المحاولة
          </button>
        </div>
      ) : null}

      {profile === null ? null : (
        <>
          <Section label="الهوية" note="اسم الشركة وحالتها بيتغيّروا عن طريق إدارة المنصة.">
            <IdentityFacts profile={profile} />
          </Section>
          <Section
            label="بيانات التواصل"
            note={canEdit ? 'الحقل الفاضي بيتحفظ «غير محدد».' : 'التعديل لمالك الشركة ومديرها.'}
          >
            {canEdit ? (
              <ContactForm
                draft={draft}
                errors={errors}
                busy={busy}
                dirty={patch !== null}
                error={error}
                saved={saved}
                onChange={(field, value) => {
                  setDraft((current) => ({ ...current, [field]: value }))
                  setErrors((current) => ({ ...current, [field]: undefined }))
                  setSaved(false)
                }}
                onSubmit={save}
                onReset={() => {
                  setDraft(contactDraft(profile.contact))
                  setErrors({})
                  setError(null)
                }}
              />
            ) : (
              <ContactFacts contact={profile.contact} />
            )}
          </Section>
          <Section label="الاشتراكات والتجديد" note="الأيام محسوبة عند المنصة بتوقيتها.">
            <ProfileSubscriptions items={profile.subscriptions} />
          </Section>
        </>
      )}
    </>
  )
}
