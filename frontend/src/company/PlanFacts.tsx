import type { CompanyPlanTerms } from '../api/company.ts'
import { Numeral } from '../components/ui.tsx'
import { Money } from '../components/Value.tsx'
import { FEATURE_STATE } from '../lib/plan-labels.ts'
import { featureLabel, formatCount, limitTitle } from '../lib/plan-labels.ts'

type Terms = Partial<CompanyPlanTerms> | null | undefined

/** السعر رقم بخط الأرقام، وجنبه العملة والمدة («1,299 ج.م. / شهر»). السعر الغايب أو غير السليم: «غير محدد». */
export function PriceText({ terms }: { terms: Terms }) {
  const minor = terms?.priceMinor
  if (typeof minor !== 'number' || !Number.isSafeInteger(minor)) return <span className="muted">غير محدد</span>
  return <Money minor={minor} currency={typeof terms?.currency === 'string' ? terms.currency : ''} period={terms?.billingPeriod} />
}

/** قيمة حد: رقم، أو «من غير حد أقصى» لـ null (نفس معنى الخادم)، أو «غير محدد» لرقم غير سليم. */
function LimitValue({ value }: { value: number | null | undefined }) {
  if (value === null || value === undefined) return <>من غير حد أقصى</>
  const count = formatCount(value)
  return count === null ? <span className="muted">غير محدد</span> : <Numeral value={count} />
}

/**
 * صفوف حدود وميزات نسخة الباقة جوه قائمة حقائق (`dl.facts`): كل حد صف «العنوان ← الرقم»، وكل ميزة صف
 * «الاسم ← متاحة / غير متاحة». كلام بس، من غير علامات صح ولا أيقونات. بترجع null لو مفيش حدود ولا ميزات.
 */
export function PlanFactRows({ terms }: { terms: Terms }) {
  const limits = Object.entries(terms?.limits ?? {})
  const features = Object.entries(terms?.features ?? {})
  if (limits.length + features.length === 0) return null
  return (
    <>
      {limits.map(([key, value]) => {
        const title = limitTitle(key)
        return (
          <div key={`limit:${key}`}>
            <dt dir={title.translated ? undefined : 'auto'}>{title.text}</dt>
            <dd>
              <LimitValue value={value} />
            </dd>
          </div>
        )
      })}
      {features.map(([key, enabled]) => {
        const label = featureLabel(key)
        return (
          <div key={`feature:${key}`}>
            <dt dir={label.translated ? undefined : 'auto'}>{label.text}</dt>
            <dd className={enabled === true ? undefined : 'fact-off'}>{enabled === true ? FEATURE_STATE.on : FEATURE_STATE.off}</dd>
          </div>
        )
      })}
    </>
  )
}
