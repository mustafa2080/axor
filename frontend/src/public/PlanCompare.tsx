import type { PublicPlan, PublicProduct } from '../api/company.ts'
import { DataTable } from '../components/ui.tsx'
import type { Column } from '../components/ui.tsx'
import { COMPARE_COMFORTABLE_COLUMNS } from '../lib/compare-plans.ts'
import { planName } from '../lib/plan-labels.ts'
import { comparePlanKey as planKey, compareRows } from './compare-rows.tsx'
import type { CompareRow } from './compare-rows.tsx'

/** لحد باقتين الجدول بيفضل جدول على الموبايل (بند + عمودين)؛ أكتر من كده كل بند بيبقى مجموعة. */
const COMPACT_MAX = 2

/**
 * جدول مقارنة باقات نظام واحد على `DataTable`: الأعمدة باقات والصفوف البنود. تحت 720px كل بند بيبقى مجموعة
 * «الباقة: القيمة». لو الباقات أكتر من اللي الشاشة بتشيله، الجدول بيتمرر جوه حاويته والصفحة نفسها ثابتة.
 */
export function PlanCompare({ product, plans }: { product: PublicProduct; plans: readonly PublicPlan[] }) {
  const columns: Column<CompareRow>[] = [
    { key: 'item', header: 'البند', cell: (row) => row.label },
    ...plans.map((plan) => ({
      key: planKey(plan),
      header: planName(plan.code).text,
      cell: (row: CompareRow) => row.cells[planKey(plan)],
    })),
  ]
  return (
    <div className={plans.length <= COMPACT_MAX ? 'web-compare web-compare-fit' : 'web-compare'}>
      {plans.length > COMPARE_COMFORTABLE_COLUMNS ? <p className="muted">فيه باقات أكتر من اللي بتظهر على الشاشة، مرّر الجدول أفقياً.</p> : null}
      <DataTable caption={`مقارنة باقات ${product.name}`} columns={columns} rows={compareRows(product, plans)} rowKey={(row) => row.key} stack={plans.length > COMPACT_MAX} />
    </div>
  )
}
