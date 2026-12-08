import type { ReactNode } from 'react'
import { formatNumber } from '../lib/format.ts'
import { pagerRange } from '../lib/ui-text.ts'

/**
 * الجداول (ADR-0046، المرجع 5.3). CSS أولاً: أي جدول موجود بياخد الشكل بالـ classes دي من غير المكوّن:
 *   `.table-wrap` > `table.table` (و`.table-stack` عشان يبقى قايمة تحت 720px، ومعاها `data-label` على كل `td`)
 *   `th.num` / `td.num` عمود أرقام (خط الأرقام، LTR، محاذاة للحافة اليمين الفعلية)
 *   `td.cell-actions` إجراءات الصف (أزرار `.btn-link`)، `.table-caption` سطر العنوان والعدد، `.pager` التنقل.
 */
export interface Column<Row> {
  key: string
  header: string
  /** عمود أرقام: خط الأرقام ومحاذاة لليمين الفعلي. */
  numeric?: boolean
  /** عمود إجراءات الصف: أزرار نصية على حافة النهاية. */
  actions?: boolean
  cell: (row: Row) => ReactNode
}

/** سطر فوق الجدول: إيه اللي معروض والعدد («الشركات: 20,014»). العدد الغايب أو غير السليم ما بيتكتبش. */
export function TableCaption({ label, count }: { label: string; count?: number | null }) {
  const text = typeof count === 'number' && Number.isFinite(count) ? formatNumber(count) : null
  return (
    <caption className="table-caption">
      {text === null ? (
        label
      ) : (
        <>
          {label}: <span className="numeral">{text}</span>
        </>
      )}
    </caption>
  )
}

function headerClass<Row>(column: Column<Row>): string | undefined {
  return column.numeric === true ? 'num' : column.actions === true ? 'cell-actions' : undefined
}

/**
 * صف الموبايل (المرجع 5.3): سطرين. السطر الأول اسم الصف + الحالة + الرقم المهم (الأيام الباقية مثلاً)،
 * والتاني باقي الحقائق مفصولة بنقطة. `href` بيخلّي الصف كله رابط للتفصيل. `actions` (لو موجودة) سطر تالت هادي.
 */
export interface CompactRow {
  href?: string
  title: ReactNode
  status?: ReactNode
  aside?: ReactNode
  meta?: readonly ReactNode[]
  actions?: ReactNode
}

function CompactItem({ row }: { row: CompactRow }) {
  const meta = (row.meta ?? []).filter((part) => part !== null && part !== undefined && part !== false && part !== '')
  const lines = (
    <>
      <span className="row-line">
        <span className="row-title">{row.title}</span>
        {row.status === undefined ? null : <span className="row-status">{row.status}</span>}
        {row.aside === undefined || row.aside === null ? null : <span className="row-aside">{row.aside}</span>}
      </span>
      {meta.length === 0 ? null : (
        <span className="row-meta">
          {meta.map((part, index) => (
            <span key={index}>{part}</span>
          ))}
        </span>
      )}
    </>
  )
  return (
    <li className="row-item">
      {row.href === undefined ? (
        <div className="row-body">{lines}</div>
      ) : (
        <a className="row-body" href={row.href}>
          {lines}
        </a>
      )}
      {row.actions === undefined || row.actions === null ? null : <div className="row-actions">{row.actions}</div>}
    </li>
  )
}

/** قايمة الصفوف المضغوطة لوحدها (للجداول اللي مش `DataTable`). */
export function CompactRows<Row>({ label, rows, rowKey, compact }: { label: string; rows: readonly Row[]; rowKey: (row: Row) => string; compact: (row: Row) => CompactRow }) {
  return (
    <ul className="rows" aria-label={label}>
      {rows.map((row) => (
        <CompactItem key={rowKey(row)} row={compact(row)} />
      ))}
    </ul>
  )
}

/**
 * قائمة هادية لإجراءات الصف اللي مش بتتعمل كل يوم (إلغاء مثلاً): `<details>` أصلي، فلوحة المفاتيح وقارئ
 * الشاشة شغّالين من غير JS. العنوان «المزيد» + اسم الصف لقارئ الشاشة.
 */
export function RowMenu({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="row-menu">
      <summary className="btn-link">
        المزيد<span className="sr-only"> {label}</span>
      </summary>
      <div className="row-menu-list">{children}</div>
    </details>
  )
}

export function DataTable<Row>({
  caption,
  count,
  columns,
  rows,
  rowKey,
  stack = true,
  compact,
  measure,
}: {
  caption: string
  count?: number | null
  columns: readonly Column<Row>[]
  rows: readonly Row[]
  rowKey: (row: Row) => string
  /** تحت 720px الجدول بيبقى قايمة بخطوط (الافتراضي). */
  stack?: boolean
  /** لو موجودة: تحت 720px الجدول بيتبدّل بصفوف مضغوطة من سطرين بدل قايمة «عنوان: قيمة». */
  compact?: (row: Row) => CompactRow
  /** سقف عرض الجدول (المرجع 10.1): جدول بأعمدة قليلة وقصيرة ما يتفردش على عرض المحتوى كله. الافتراضي سقف `--table-max`. */
  measure?: 'medium' | 'narrow'
}) {
  const size = measure === undefined ? '' : ` table-${measure}`
  if (compact !== undefined) {
    return (
      <div className="table-wrap table-swap" role="region" aria-label={caption} tabIndex={0}>
        <table className={`table${size}`}>
          <TableCaption label={caption} count={count} />
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column.key} scope="col" className={headerClass(column)}>
                  {column.actions === true ? <span className="sr-only">{column.header}</span> : column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={rowKey(row)}>
                {columns.map((column) => (
                  <td key={column.key} className={headerClass(column)}>
                    {column.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="rows-caption">
          {caption}
          {typeof count === 'number' && Number.isFinite(count) ? (
            <>
              : <span className="numeral">{formatNumber(count)}</span>
            </>
          ) : null}
        </p>
        <CompactRows label={caption} rows={rows} rowKey={rowKey} compact={compact} />
      </div>
    )
  }
  return (
    <div className="table-wrap" role="region" aria-label={caption} tabIndex={0}>
      <table className={`${stack ? 'table table-stack' : 'table'}${size}`}>
        <TableCaption label={caption} count={count} />
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col" className={headerClass(column)}>
                {column.actions === true ? <span className="sr-only">{column.header}</span> : column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)}>
              {columns.map((column) => (
                <td key={column.key} className={headerClass(column)} data-label={column.header}>
                  {column.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** التنقل بين الصفحات: «السابق / التالي» أزرار نصية والمدى. من غير أرقام صفحات. */
export function Pager({
  from,
  to,
  total,
  onPrevious,
  onNext,
  busy = false,
  label = 'التنقل بين الصفحات',
}: {
  from?: number | null
  to?: number | null
  total?: number | null
  /** undefined = مفيش صفحة سابقة / تالية (الزرار بيتعطّل). */
  onPrevious?: () => void
  onNext?: () => void
  busy?: boolean
  label?: string
}) {
  const range = pagerRange(from, to, total)
  return (
    <nav className="pager" aria-label={label}>
      {range === null ? null : (
        <p className="pager-range">
          <span className="numeral">{range.range}</span>
          {range.total === null ? null : (
            <>
              {' من '}
              <span className="numeral">{range.total}</span>
            </>
          )}
        </p>
      )}
      <button type="button" className="btn-link" onClick={onPrevious} disabled={busy || onPrevious === undefined}>
        السابق
      </button>
      <button type="button" className="btn-link" onClick={onNext} disabled={busy || onNext === undefined}>
        التالي
      </button>
    </nav>
  )
}
