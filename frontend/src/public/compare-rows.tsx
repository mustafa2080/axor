import type { ReactNode } from 'react'
import type { PublicPlan, PublicProduct } from '../api/company.ts'
import { IconCheck, IconMinus } from '../components/icons.tsx'
import { Numeral } from '../components/ui.tsx'
import { buildCompareRows, featureCell, limitCell } from '../lib/compare-plans.ts'
import { daysUnit } from '../lib/day-ruler.ts'
import { FEATURE_STATE, featureLabel, formatCount, limitTitle } from '../lib/plan-labels.ts'
import type { CodeLabel } from '../lib/plan-labels.ts'
import { planActivityName } from '../lib/public-catalog.ts'
import { priceView } from '../lib/public-plans.ts'
import { PlanAction } from './plan-parts.tsx'

export interface CompareRow {
  key: string
  label: ReactNode
  cells: Record<string, ReactNode>
}

const missing = (words: string) => (
  <>
    <span aria-hidden="true">—</span>
    <span className="sr-only">{words}</span>
  </>
)

const codeText = (label: CodeLabel) => (label.translated ? <>{label.text}</> : <span className="ltr">{label.text}</span>)

/**
 * صفوف جدول المقارنة: النشاط، السعر، مدة التجربة، كل حد وكل ميزة (اتحاد المفاتيح)، ثم صف البدء. القيم بالكلام
 * والأرقام: «متاحة» / «غير متاحة»، «من غير حد أقصى»، والغايب «—» ومعاه نص لقارئ الشاشة.
 */
export function compareRows(product: PublicProduct, plans: readonly PublicPlan[]): CompareRow[] {
  const { limitKeys, featureKeys } = buildCompareRows(plans)
  const row = (key: string, label: ReactNode, cell: (plan: PublicPlan) => ReactNode): CompareRow => ({
    key,
    label,
    cells: Object.fromEntries(plans.map((plan) => [comparePlanKey(plan), cell(plan)])),
  })
  return [
    row('activity', 'النشاط', (plan) => planActivityName(product, plan)),
    row('price', 'السعر', (plan) => {
      const price = priceView(plan.price)
      return price.amount === null ? (
        'غير محدد'
      ) : (
        <span>
          <Numeral value={price.amount} /> {price.unit}
        </span>
      )
    }),
    row('trial', 'التجربة المجانية', (plan) =>
      plan.trialDays > 0 ? (
        <span>
          <Numeral value={plan.trialDays} /> {daysUnit(plan.trialDays)}
        </span>
      ) : (
        'من غير تجربة'
      ),
    ),
    ...limitKeys.map((key) =>
      row(`limit:${key}`, codeText(limitTitle(key)), (plan) => {
        const cell = limitCell(plan, key)
        if (cell.kind === 'missing') return missing('غير مذكور')
        if (cell.kind === 'unlimited') return 'من غير حد أقصى'
        const count = formatCount(cell.value)
        return count === null ? 'غير محدد' : <Numeral value={count} />
      }),
    ),
    ...featureKeys.map((key) =>
      row(`feature:${key}`, codeText(featureLabel(key)), (plan) => {
        const cell = featureCell(plan, key)
        if (cell === 'missing') return missing('غير مذكورة')
        // أيقونة زينة جنب الكلمة: الكلمة نفسها فاضلة لقارئ الشاشة ولمن ما بيفرّقش بالألوان.
        return cell === 'on' ? (
          <span className="web-state web-on">
            <IconCheck size={16} />
            {FEATURE_STATE.on}
          </span>
        ) : (
          <span className="web-state web-off">
            <IconMinus size={16} />
            {FEATURE_STATE.off}
          </span>
        )
      }),
    ),
    row('action', <span className="sr-only">ابدأ</span>, (plan) => <PlanAction product={product} plan={plan} />),
  ]
}

export const comparePlanKey = (plan: PublicPlan) => `${plan.code}:${plan.activity ?? ''}`
