import { useState } from 'react'
import { addPlanVersion, createPlan, updatePlan } from '../api/catalog.ts'
import type { Plan, PlanVersion, Product } from '../api/catalog.ts'
import { ConfirmModal, DataTable, EmptyState, ErrorNote, Figure, Numeral, PageHeader, Section, Select, Status } from '../components/ui.tsx'
import type { Column } from '../components/ui.tsx'
import { daysPhrase } from '../lib/day-ruler.ts'
import { DateTimeText, Money } from '../components/Value.tsx'
import { planStatusLabel } from '../lib/labels.ts'
import { moneyUnit, priceParts } from '../lib/money.ts'
import { FEATURE_STATE, featureLabel, formatCount, limitTitle, planName } from '../lib/plan-labels.ts'
import { useSubmit } from '../lib/useSubmit.ts'
import '../app-screens.css'
import { NewPlanModal, NewVersionModal } from './PlanModals.tsx'

/** وحدة السعر: «ج.م. / شهر». */
function priceUnit(version: PlanVersion): string {
  return moneyUnit(priceParts(version.priceMinor, version.currency).currency, version.billingPeriod)
}

/** عنوان حد أو ميزة للإدارة: الاسم العربي لو معروف؛ الكود بيظهر بس لو مالوش اسم (والأكواد كلها في نموذج التعديل). */
function KeyTitle({ label, code }: { label: { text: string; translated: boolean }; code: string }) {
  return label.translated ? <>{label.text}</> : <span className="code-text">{code}</span>
}

/** النسخة الحالية: السعر رقم كبير، وجنبه الحدود والميزات قائمة حقائق. */
function CurrentTerms({ version }: { version: PlanVersion }) {
  const limits = Object.entries(version.limits ?? {})
  const features = Object.entries(version.features ?? {})
  const trial = typeof version.trialDays === 'number' && version.trialDays > 0 ? `تجربة مجانية ${daysPhrase(version.trialDays)}` : 'من غير تجربة مجانية'
  return (
    <div className="figure-facts">
      <Figure
        value={priceParts(version.priceMinor, version.currency).amount}
        unit={priceUnit(version)}
        label={`السعر الحالي، النسخة ${version.version}`}
        note={trial}
        size="lg"
      />
      {limits.length + features.length === 0 ? (
        <p className="section-empty">النسخة دي من غير حدود ولا ميزات.</p>
      ) : (
        <dl className="facts">
          {limits.map(([key, value]) => (
            <div key={`limit:${key}`}>
              <dt>
                <KeyTitle label={limitTitle(key)} code={key} />
              </dt>
              <dd>{value === null || value === undefined ? 'غير محدود' : <Numeral value={formatCount(value)} />}</dd>
            </div>
          ))}
          {features.map(([key, enabled]) => (
            <div key={`feature:${key}`}>
              <dt>
                <KeyTitle label={featureLabel(key)} code={key} />
              </dt>
              <dd className={enabled ? undefined : 'fact-off'}>{enabled ? FEATURE_STATE.on : FEATURE_STATE.off}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}

/** عدد النسخ اللي بتظهر قبل «عرض كل النسخ». */
const HISTORY_PREVIEW = 4

/**
 * باقة واحدة: الشريط فيه الاسم والكود والنشاط والحالة وإجراءاتها (نص)، والمحتوى النسخة الحالية وتحتها جدول
 * سجل النسخ (الأحدث أولاً) ومعاه «رجّع لها» لكل نسخة قديمة.
 */
export function PlanSection({
  plan,
  product,
  busy,
  onNewVersion,
  onToggleStatus,
  onRollback,
}: {
  plan: Plan
  product: Product
  busy: boolean
  onNewVersion: () => void
  onToggleStatus: () => void
  onRollback: (version: PlanVersion) => void
}) {
  const [showAll, setShowAll] = useState(false)
  const versions = Array.isArray(plan.versions) ? plan.versions : []
  const current = versions.find((version) => version.id === plan.currentVersionId)
  const activity = (product.activities ?? []).find((item) => item.id === plan.activityId)
  const history = [...versions].sort((a, b) => b.version - a.version)
  const shown = showAll ? history : history.slice(0, HISTORY_PREVIEW)
  const name = planName(plan.code)

  const columns: readonly Column<PlanVersion>[] = [
    { key: 'version', header: 'النسخة', cell: (version) => <span>النسخة <Numeral value={version.version} /></span> },
    { key: 'price', header: 'السعر', numeric: true, cell: (version) => <Money minor={version.priceMinor} currency={version.currency} period={version.billingPeriod} /> },
    {
      key: 'trial',
      header: 'التجربة',
      cell: (version) => (typeof version.trialDays === 'number' && version.trialDays > 0 ? daysPhrase(version.trialDays) : <span className="muted">من غير</span>),
    },
    { key: 'created', header: 'اتعملت', cell: (version) => <DateTimeText value={version.createdAt} /> },
    {
      key: 'actions',
      header: 'إجراءات',
      actions: true,
      cell: (version) =>
        version.id === plan.currentVersionId ? (
          <Status kind="active">الحالية</Status>
        ) : (
          <button type="button" className="btn-link" onClick={() => onRollback(version)} disabled={busy}>
            رجّع لها<span className="sr-only"> (النسخة {version.version})</span>
          </button>
        ),
    },
  ]

  return (
    <Section
      label={name.text}
      rail={
        <div className="rail-meta">
          <span className="rail-line">
            الكود: <span className="code-text">{plan.code}</span>
          </span>
          <span className="rail-line">{activity === undefined ? 'كل الأنشطة' : `نشاط: ${activity.name}`}</span>
          <Status kind={plan.status === 'active' ? 'active' : 'ended'}>{planStatusLabel[plan.status] ?? 'غير محدد'}</Status>
          <div className="rail-actions">
            <button type="button" className="btn-link" onClick={onNewVersion} disabled={busy}>
              تعديل السعر والحدود
            </button>
            <button type="button" className="btn-link" onClick={onToggleStatus} disabled={busy}>
              {plan.status === 'active' ? 'أرشفة' : 'إعادة تفعيل'}
            </button>
          </div>
        </div>
      }
    >
      {current === undefined ? <p className="section-empty">مفيش نسخة حالية.</p> : <CurrentTerms version={current} />}
      {history.length === 0 ? null : (
        <div className="plan-history">
          <DataTable caption="سجل النسخ" count={history.length} measure="medium" columns={columns} rows={shown} rowKey={(version) => version.id} />
          {history.length > HISTORY_PREVIEW ? (
            <button type="button" className="btn-link" aria-expanded={showAll} onClick={() => setShowAll((value) => !value)}>
              {showAll ? 'عرض أحدث النسخ بس' : `عرض كل النسخ (${history.length})`}
            </button>
          ) : null}
        </div>
      )}
    </Section>
  )
}

/** باقات نظام واحد: إضافة، وتعديل السعر والحدود كنسخة جديدة، وأرشفة، والرجوع لنسخة قديمة. */
export function PlansPage({
  products,
  reload,
}: {
  products: Product[]
  reload: () => Promise<void>
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<Plan | null>(null)
  // سؤال التأكيد جوه نافذة من الواجهة نفسها (مش `window.confirm`).
  const [pending, setPending] = useState<{ title: string; message: string; label: string; action: () => Promise<unknown> } | null>(null)
  const { busy, error, run } = useSubmit()

  const product = products.find((item) => item.id === selectedId) ?? products[0]
  if (product === undefined) {
    return (
      <>
        <PageHeader title="الباقات" />
        <EmptyState title="مفيش أنظمة لسه" text="الباقة بتتبع نظام. أضف نظام الأول، وبعدها تقدر تعمل له باقات.">
          <a className="btn btn-primary" href="#/products">
            روح للأنظمة والأنشطة
          </a>
        </EmptyState>
      </>
    )
  }

  const change = (action: () => Promise<unknown>) =>
    void run(async () => {
      await action()
      await reload()
    })

  const toggleStatus = (plan: Plan) => {
    const archiving = plan.status === 'active'
    setPending({
      title: archiving ? 'أرشفة الباقة' : 'إعادة تفعيل الباقة',
      message: archiving
        ? `الباقة ${plan.code} مش هتظهر في الكتالوج العام للعملاء الجدد.`
        : `الباقة ${plan.code} هترجع تظهر في الكتالوج العام.`,
      label: archiving ? 'أرشفة' : 'إعادة تفعيل',
      action: () => updatePlan(plan.id, { status: archiving ? 'archived' : 'active' }),
    })
  }

  const rollback = (plan: Plan, version: PlanVersion) => {
    setPending({
      title: 'الرجوع لنسخة قديمة',
      message: `النسخة ${version.version} من الباقة ${plan.code} هتبقى هي الحالية فوراً.`,
      label: 'ارجع للنسخة دي',
      action: () => updatePlan(plan.id, { currentVersionId: version.id }),
    })
  }

  const plans = Array.isArray(product.plans) ? product.plans : []
  const active = plans.filter((plan) => plan.status === 'active').length

  return (
    <>
      <PageHeader
        title="الباقات"
        text={`باقات ${product.name}: كل تعديل في السعر أو الحدود بيتحفظ نسخة جديدة، والقديمة بتفضل زي ما هي.`}
        figure={plans.length === 0 ? undefined : { value: active, unit: `من ${plans.length}`, label: 'باقات نشطة' }}
      >
        <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
          باقة جديدة
        </button>
      </PageHeader>

      {products.length > 1 ? (
        <div className="toolbar">
          <div className="toolbar-field">
            <label htmlFor="plans-product">النظام</label>
            <Select id="plans-product" value={product.id} onChange={(event) => setSelectedId(event.target.value)}>
              {products.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          </div>
        </div>
      ) : null}

      <ErrorNote message={error} />
      {plans.length === 0 ? (
        <EmptyState title="مفيش باقات للنظام ده لسه" text="أول باقة بتحدد السعر والحدود اللي العميل هيشوفها.">
          <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
            أضف أول باقة
          </button>
        </EmptyState>
      ) : null}

      {plans.map((plan) => (
        <PlanSection
          key={plan.id}
          plan={plan}
          product={product}
          busy={busy}
          onNewVersion={() => setEditing(plan)}
          onToggleStatus={() => toggleStatus(plan)}
          onRollback={(version) => rollback(plan, version)}
        />
      ))}

      {creating ? (
        <NewPlanModal
          product={product}
          onClose={() => setCreating(false)}
          onSubmit={async (input) => {
            await createPlan(product.id, input)
            await reload()
          }}
        />
      ) : null}

      {editing !== null ? (
        <NewVersionModal
          planCode={editing.code}
          current={editing.versions.find((version) => version.id === editing.currentVersionId)}
          onClose={() => setEditing(null)}
          onSubmit={async (spec, idempotencyKey) => {
            await addPlanVersion(editing.id, spec, idempotencyKey)
            await reload()
          }}
        />
      ) : null}

      {pending !== null ? (
        <ConfirmModal
          title={pending.title}
          message={pending.message}
          confirmLabel={pending.label}
          onClose={() => setPending(null)}
          onConfirm={() => {
            const { action } = pending
            setPending(null)
            change(action)
          }}
        />
      ) : null}
    </>
  )
}
