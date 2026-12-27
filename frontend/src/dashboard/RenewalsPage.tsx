import { useState } from 'react'
import { exportRenewalsCsv, getDashboard, listRenewals } from '../api/dashboard.ts'
import type { RenewalItem } from '../api/dashboard.ts'
import { sharedMoneyUnit } from '../lib/money.ts'
import { FilterBar, NoMatch, SearchField, SelectField } from '../components/FilterBar.tsx'
import { DayRulerMark, DayRulerStrip, EmptyState, PageHeader, Pager, PlanName, Section, Status, TableCaption } from '../components/ui.tsx'
import {
  DEFAULT_RENEWAL_FILTERS,
  MISSING,
  RENEWAL_STATUS_FILTERS,
  RENEWAL_WINDOWS,
  bandStatus,
  can,
  companyHref,
  parseRenewalFilters,
  remainingWords,
  renewalStateLabel,
  renewalsHref,
  windowLabel,
} from '../lib/dashboard.ts'
import type { RenewalFilters } from '../lib/dashboard.ts'
import { formatDate } from '../lib/format.ts'
import { subscriptionStatusLabel } from '../lib/labels.ts'
import { DateText, Money } from '../components/Value.tsx'
import { useCursorTrail } from '../lib/useCursorTrail.ts'
import { useProductOptions } from '../lib/useProductOptions.ts'
import { useHash } from '../lib/useRoute.ts'
import { ExportButton, LoadGate } from './parts.tsx'
import { RenewModal } from './SubscriptionModals.tsx'
import { useLoad } from './useLoad.ts'

// بيستبدل الرابط الحالي: زر الرجوع بيخرج من الصفحة، مش بيعدّي على كل فلتر اتجرّب.
function go(filters: Partial<RenewalFilters>): void {
  window.location.replace(renewalsHref(filters))
}
const clear = () => go({})

/** فلاتر الجدول. الاختيار بيتكتب في رابط الصفحة، فالرابط نفسه بيرجّع نفس القائمة. */
function Filters({ filters, active, shown, products }: { filters: RenewalFilters; active: boolean; shown: number | null; products: ReadonlyArray<{ value: string; label: string }> }) {
  return (
    <FilterBar active={active} shown={shown} onClear={clear}>
      <SearchField id="renewals-search" label="بحث باسم الشركة" value={filters.search} onSearch={(search) => go({ ...filters, search })} />
      <div className="toolbar-field">
        <span className="toolbar-label" id="renewals-window-label">
          ينتهي خلال
        </span>
        <div className="seg" role="group" aria-labelledby="renewals-window-label">
          {RENEWAL_WINDOWS.map((window) => (
            <button key={window} type="button" className="seg-item" aria-pressed={filters.within === window} onClick={() => go({ ...filters, within: window })}>
              {windowLabel(window)}
            </button>
          ))}
        </div>
      </div>
      <label className="check">
        <input type="checkbox" checked={filters.includeOverdue} onChange={(event) => go({ ...filters, includeOverdue: event.target.checked })} />
        مع المتأخر
      </label>
      {products.length === 0 ? null : (
        <SelectField id="renewals-product" label="النظام" all="كل الأنظمة" value={filters.productCode} options={products} onChange={(productCode) => go({ ...filters, productCode })} />
      )}
      <SelectField
        id="renewals-status"
        label="حالة الاشتراك"
        all="كل الحالات"
        value={filters.status}
        options={RENEWAL_STATUS_FILTERS.map((status) => ({ value: status, label: subscriptionStatusLabel[status] }))}
        onChange={(status) => go({ ...filters, status })}
      />
    </FilterBar>
  )
}

/**
 * الجدول الزمني: كل صف اشتراك، وعمود المسطرة بيحط علامته عند يوم تجديده على مقياس 30 يوم في رأس العمود،
 * فالعمود بيتقري زي جدول مواعيد. الكلام (باقي كام يوم، التاريخ) مكتوب دايماً جنب العلامة.
 */
export function Timetable({ items, manage, onRenew, days = 30 }: { items: readonly RenewalItem[]; manage: boolean; onRenew: (item: RenewalItem) => void; days?: 7 | 14 | 30 }) {
  // كل الصفوف بنفس العملة والمدة؟ الوحدة مرة واحدة في عنوان العمود. غير كده كل صف بوحدته.
  const unit = sharedMoneyUnit(items.map((item) => item.price))
  return (
    <div className="table-wrap table-swap" role="region" aria-label="اشتراكات مرتّبة بموعد النهاية" tabIndex={0}>
      <table className="table table-full timetable">
        <TableCaption label="اشتراكات مرتّبة بموعد النهاية" />
        <thead>
          <tr>
            <th scope="col">الشركة</th>
            <th scope="col">النوع</th>
            <th scope="col">الموعد</th>
            <th scope="col" className="num">
              سعر الباقة{unit === null ? null : <span className="th-unit"> ({unit})</span>}
            </th>
            <th scope="col" className="timetable-scale">
              <DayRulerStrip days={days} />
            </th>
            {manage ? (
              <th scope="col" className="cell-actions">
                <span className="sr-only">إجراءات</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const band = bandStatus(item.renewal?.band)
            return (
              <tr key={item.subscriptionId} data-band={item.renewal?.band} data-days={item.renewal?.daysRemaining ?? ''}>
                <td data-label="الشركة">
                  <span className="cell-stack">
                    <a className="row-link" href={companyHref(item.tenantId)}>
                      {item.tenantName}
                    </a>
                    <span className="cell-sub">
                      {item.productName} · <PlanName code={item.planCode} />
                    </span>
                  </span>
                </td>
                <td data-label="النوع">{renewalStateLabel(item.renewal?.state)}</td>
                <td data-label="الموعد">
                  <span className="cell-stack">
                    <Status kind={band.kind}>{remainingWords(item.renewal)}</Status>
                    <span className="cell-sub cell-date">
                      <DateText value={item.renewal?.endsAt} missing={MISSING} />
                    </span>
                  </span>
                </td>
                <td data-label="سعر الباقة" className="num">
                  {item.price === null || item.price === undefined ? (
                    <span className="fact-missing">{MISSING}</span>
                  ) : (
                    <Money minor={item.price.priceMinor} currency={item.price.currency} period={item.price.billingPeriod} missing={MISSING} bare={unit !== null} />
                  )}
                </td>
                <td className="timetable-mark">
                  <DayRulerMark day={item.renewal?.daysRemaining} days={days} />
                </td>
                {manage ? (
                  <td className="cell-actions">
                    <button type="button" className="btn-link" onClick={() => onRenew(item)}>
                      تجديد
                    </button>
                  </td>
                ) : null}
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="rows-caption">اشتراكات مرتّبة بموعد النهاية</p>
      {/* المقياس مرة واحدة فوق القايمة؛ كل صف تحته بيحط علامته على نفس العرض. */}
      <div className="rows-scale" aria-hidden="true">
        <DayRulerStrip days={days} />
      </div>
      <ul className="rows rows-timetable" aria-label="اشتراكات مرتّبة بموعد النهاية">
        {items.map((item) => {
          const band = bandStatus(item.renewal?.band)
          return (
            <li key={item.subscriptionId} className="row-item" data-band={item.renewal?.band}>
              <a className="row-body" href={companyHref(item.tenantId)}>
                <span className="row-line">
                  <span className="row-title">{item.tenantName}</span>
                  <span className="row-aside">
                    <Status kind={band.kind}>{remainingWords(item.renewal)}</Status>
                  </span>
                </span>
                <span className="row-meta">
                  <span>
                    {item.productName} · <PlanName code={item.planCode} />
                  </span>
                  <span>
                    <DateText value={item.renewal?.endsAt} missing={MISSING} />
                  </span>
                  {item.price === null || item.price === undefined ? null : (
                    <span>
                      <Money minor={item.price.priceMinor} currency={item.price.currency} period={item.price.billingPeriod} missing={MISSING} />
                    </span>
                  )}
                </span>
                <span className="row-ruler">
                  <DayRulerMark day={item.renewal?.daysRemaining} days={days} />
                </span>
              </a>
              {manage ? (
                <div className="row-actions">
                  <button type="button" className="btn-link" onClick={() => onRenew(item)}>
                    تجديد<span className="sr-only"> اشتراك {item.tenantName}</span>
                  </button>
                </div>
              ) : null}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** التجديدات: مين ينتهي إمتى، بفلاتر المدة والنظام والحالة، وتجديد مباشر من الصف، وتصدير CSV بنفس الفلاتر. */
export function RenewalsPage({ role }: { role: string }) {
  const hash = useHash()
  const filters = parseRenewalFilters(hash)
  const filterKey = renewalsHref(filters)
  const trail = useCursorTrail(filterKey)
  const [renewing, setRenewing] = useState<RenewalItem | null>(null)
  const products = useProductOptions()
  const manage = can(role, 'subscriptions:manage')

  const list = useLoad(`${filterKey}|${trail.cursor ?? ''}`, () => listRenewals(filters, trail.cursor))
  const totals = useLoad('totals', getDashboard)

  const dashboard = totals.state.status === 'ready' ? totals.state.data : null
  const filtered = filterKey !== renewalsHref(DEFAULT_RENEWAL_FILTERS)

  return (
    <>
      <PageHeader
        title="التجديدات"
        text="التجديد يدوي: لما العميل يدفع، جدّد من هنا أو من ملف الشركة."
        how="الرقم بيعدّ التجارب والاشتراكات المدفوعة الشغّالة اللي بتنتهي خلال المدة المختارة، من غير المتأخر. الجدول فيه كمان متأخر السداد والمنتهي، فعدد سطوره ممكن يزيد عن الرقم."
        figure={
          dashboard === null
            ? undefined
            : filters.within === 7
              ? { value: dashboard.renewals?.within7, label: 'ينتهي خلال 7 أيام' }
              : filters.within === 14
                ? { value: dashboard.renewals?.within14, label: 'ينتهي خلال 14 يوم' }
                : { value: dashboard.renewals?.within30, label: 'ينتهي خلال 30 يوم' }
        }
      >
        {can(role, 'export') ? <ExportButton filename="renewals.csv" run={() => exportRenewalsCsv(filters)} /> : null}
      </PageHeader>

      <Section wide>
        <Filters filters={filters} active={filtered} shown={list.state.status === 'ready' ? list.state.data.items.length : null} products={products} />
        <LoadGate state={list.state} retry={list.retry}>
          {(page) =>
            page.items.length === 0 && trail.isFirst ? (
              filtered ? (
                <NoMatch onClear={clear} />
              ) : (
                <EmptyState title="مفيش اشتراك ينتهي خلال 30 يوم ولا متأخر.">
                  <a className="btn" href={renewalsHref({ within: 'all' })}>
                    اعرض كل الاشتراكات
                  </a>
                </EmptyState>
              )
            ) : (
              <>
                <Timetable items={page.items} manage={manage} onRenew={setRenewing} days={filters.within === 7 || filters.within === 14 ? filters.within : 30} />
                {trail.isFirst && page.nextCursor === null ? null : (
                  <Pager
                    onPrevious={trail.previous}
                    onNext={trail.next(page.nextCursor)}
                    busy={list.refreshing}
                  />
                )}
              </>
            )
          }
        </LoadGate>
      </Section>

      {renewing === null ? null : (
        <RenewModal
          subscriptionId={renewing.subscriptionId}
          subject={`${renewing.tenantName} — ${renewing.productName}`}
          endLabel={renewing.renewal?.endsAt === null || renewing.renewal?.endsAt === undefined ? null : `${formatDate(renewing.renewal.endsAt)} (${remainingWords(renewing.renewal)})`}
          // للتجربة `endsAt` هو نهاية التجربة مش نهاية الفترة المخزّنة، فالشرط بيتبعت للمدفوع بس.
          expectedPeriodEnd={renewing.renewal?.state === 'trial' ? undefined : (renewing.renewal?.endsAt ?? null)}
          // نفس السبب: للتجربة نهاية الفترة المخزّنة مش معروفة هنا، فالمعاينة بالأيام ما بتظهرش (مفيش تخمين).
          current={{ status: renewing.status, periodEnd: renewing.renewal?.state === 'trial' ? undefined : (renewing.renewal?.endsAt ?? null) }}
          price={renewing.price}
          onDone={() => {
            void list.reload()
            void totals.reload()
          }}
          onStale={() => void list.reload()}
          onClose={() => setRenewing(null)}
        />
      )}
    </>
  )
}
