import { DateText } from '../components/Value.tsx'
import { NOUNS, countPhrase } from '../lib/plural.ts'
import { useState } from 'react'
import { exportCompaniesCsv, getDashboard } from '../api/dashboard.ts'
import { TENANTS_PAGE_SIZE, listTenants } from '../api/tenants.ts'
import type { AdminTenantsSort } from '@axor/contracts'
import type { AdminTenant, TenantRow, TenantStatus } from '../api/tenants.ts'
import { FilterBar, NoMatch, SearchField, SelectField } from '../components/FilterBar.tsx'
import { DataTable, EmptyState, Numeral, PageHeader, Pager, PlanName, Section, Status } from '../components/ui.tsx'
import type { Column } from '../components/ui.tsx'
import { ExportButton, LoadGate } from '../dashboard/parts.tsx'
import { useLoad } from '../dashboard/useLoad.ts'
import { bandStatus, can, companyHref, remainingWords, tenantKind } from '../lib/dashboard.ts'
import { tenantStatusLabel } from '../lib/labels.ts'
import { byOption, byText } from '../lib/list-filters.ts'
import { useCursorTrail } from '../lib/useCursorTrail.ts'
import { useFilters } from '../lib/useFilters.ts'
import { NewTenantModal } from './NewTenantModal.tsx'
import { TenantActionModal } from './TenantActionModal.tsx'
import type { TenantAction } from './TenantActionModal.tsx'

function Absent({ text }: { text?: string }) {
  if (text !== undefined) return <span className="fact-missing">{text}</span>
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">غير محدد</span>
    </>
  )
}

export function PlansCell({ tenant }: { tenant: TenantRow }) {
  const plans = tenant.plans
  if (!Array.isArray(plans)) return <Absent />
  if (plans.length === 0) return <Absent text="من غير اشتراك" />
  return (
    <span className="cell-stack">
      {plans.map((plan) => (
        <span key={`${plan.productCode}|${plan.planCode}`}>
          {plan.productName} · <PlanName code={plan.planCode} />
        </span>
      ))}
    </span>
  )
}

function PlansLine({ plans }: { plans: NonNullable<TenantRow['plans']> }) {
  return (
    <>
      {plans.map((plan, index) => (
        <span key={`${plan.productCode}|${plan.planCode}`}>
          {index > 0 ? '، ' : null}
          {plan.productName} <PlanName code={plan.planCode} />
        </span>
      ))}
    </>
  )
}

export function NearestCell({ tenant }: { tenant: TenantRow }) {
  const nearest = tenant.nearestRenewal
  if (nearest === undefined) return <Absent />
  if (nearest === null) return <Absent text="مفيش تجديد منتظر" />
  return (
    <span className="cell-stack">
      {/* شركة مقفولة: التجديد مش مطلوب، فالعلامة رمادي والكلام بيقول كده. */}
      {tenant.status === 'closed' ? <Status kind="ended">الشركة مقفولة</Status> : <Status kind={bandStatus(nearest.band).kind}>{remainingWords(nearest)}</Status>}
      <span className="cell-sub">
        <DateText value={nearest.endsAt} />
      </span>
    </span>
  )
}
const STATUSES: TenantStatus[] = ['active', 'suspended', 'closed']
const SORTS: { value: AdminTenantsSort; label: string }[] = [
  { value: 'renewal', label: 'الأقرب تجديداً' },
  { value: 'created', label: 'الأحدث تسجيلاً' },
]
const FILTERS = { q: byText, status: byOption(STATUSES), sort: byOption<AdminTenantsSort>(['renewal', 'created']) }

/**
 * الشركات لموظفي المنصة: بحث بالاسم، فلتر الحالة، وكل صف بيفتح ملف الشركة. التعليق وإعادة التفعيل والتصدير
 * للمالك والمدير؛ الدعم بيشوف القائمة قراءة فقط. القائمة 20 في الصفحة وبتتقلّب بالـ `cursor`
 * بتاع الخادم (ADR-0054)، والترتيب بتاريخ التسجيل أو بأقرب تجديد. العدد الكلي من `meta.total`.
 */
export function TenantsPage({ role }: { role: string }) {
  const { values, key, set } = useFilters(FILTERS)
  const { q: query, status: filter } = values
  const sort: AdminTenantsSort = values.sort ?? 'renewal'
  const trail = useCursorTrail(key)
  const offset = trail.before * TENANTS_PAGE_SIZE
  const [dialog, setDialog] = useState<{ action: TenantAction; tenant: AdminTenant } | null>(null)
  const [creating, setCreating] = useState(false)
  const manage = can(role, 'tenants:manage')

  const list = useLoad(`${key}|${trail.cursor ?? ''}`, () => listTenants(filter, trail.cursor, query, sort))
  const totals = useLoad('totals', getDashboard)

  const columns: Column<TenantRow>[] = [
    {
      key: 'name',
      header: 'الشركة',
      cell: (tenant) => (
        <a className="row-link" href={companyHref(tenant.id)}>
          {tenant.name}
        </a>
      ),
    },
    { key: 'status', header: 'الحالة', cell: (tenant) => <Status kind={tenantKind(tenant.status)}>{tenantStatusLabel[tenant.status] ?? 'غير محدد'}</Status> },
    { key: 'plans', header: 'النظام / الباقة', cell: (tenant) => <PlansCell tenant={tenant} /> },
    { key: 'nearest', header: 'أقرب تجديد', cell: (tenant) => <NearestCell tenant={tenant} /> },
    { key: 'members', header: 'الأعضاء', numeric: true, cell: (tenant) => <Numeral value={tenant.userCount} /> },
    { key: 'created', header: 'اتسجّلت', cell: (tenant) => <DateText value={tenant.createdAt} /> },
    {
      key: 'actions',
      header: 'إجراءات',
      actions: true,
      cell: (tenant) => (
        <>
          <a className="btn-link" href={companyHref(tenant.id)}>
            الملف
          </a>
          {manage && tenant.status === 'suspended' ? (
            <button type="button" className="btn-link" onClick={() => setDialog({ action: 'reactivate', tenant })}>
              إعادة تفعيل
            </button>
          ) : null}
        </>
      ),
    },
  ]

  const all = totals.state.status === 'ready' ? totals.state.data.companies?.total : undefined
  const matching = list.state.status === 'ready' ? list.state.data.total : null
  const filtered = query !== null || filter !== null
  const clear = () => set({ q: null, status: null })
  // الرقم في الرأس: كل الشركات. عدد الجدول والمدى: المطابق للفلاتر من الخادم.
  const total = filtered ? undefined : (matching ?? all)

  return (
    <>
      <PageHeader
        title="الشركات"
        text="التجديد والتعليق من ملف الشركة."
        figure={(all ?? total) === undefined ? undefined : { value: all ?? total, label: 'شركة مسجّلة' }}
      >
        {manage ? (
          <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
            شركة جديدة
          </button>
        ) : null}
        {can(role, 'export') ? <ExportButton filename="companies.csv" run={() => exportCompaniesCsv(filter)} /> : null}
      </PageHeader>

      <Section wide>
        <FilterBar active={filtered} shown={matching} onClear={clear}>
          <SearchField id="tenant-search" label="بحث باسم الشركة" value={query} onSearch={(q) => set({ q })} />
          <SelectField
            id="tenant-status"
            label="الحالة"
            all="كل الحالات"
            value={filter}
            options={STATUSES.map((status) => ({ value: status, label: tenantStatusLabel[status] }))}
            onChange={(status) => set({ status })}
          />
          <div className="toolbar-field">
            <span className="toolbar-label" id="tenant-sort-label">
              الترتيب
            </span>
            <div className="seg" role="group" aria-labelledby="tenant-sort-label">
              {SORTS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className="seg-item"
                  aria-pressed={sort === option.value}
                  onClick={() => set({ sort: option.value === 'renewal' ? null : option.value })}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        </FilterBar>

        <LoadGate state={list.state} retry={list.retry}>
          {({ items, nextCursor }) =>
            items.length === 0 && offset === 0 ? (
              filtered ? <NoMatch onClear={clear} /> : <EmptyState title="مفيش شركات مسجّلة لسه." />
            ) : (
              <>
                <DataTable caption={filtered ? 'الشركات المطابقة' : 'الشركات'} count={filtered ? (matching ?? undefined) : undefined} columns={columns} rows={items} rowKey={(tenant) => tenant.id}
                  // صف الموبايل زي صف التجديدات: الاسم، وعلى حافة النهاية مربع الاستعجال بلونه والمدة (أحمر متأخر،
                  // أزرق خلال 7 أيام)، وتحته الحالة والباقة وتاريخ التجديد، وسطر إجراءات ظاهر.
                  compact={(tenant) => {
                    const nearest = tenant.nearestRenewal
                    const due = nearest === undefined || nearest === null
                    return {
                      href: companyHref(tenant.id),
                      title: tenant.name,
                      aside:
                        tenant.status === 'closed' ? (
                          <Status kind="ended">الشركة مقفولة</Status>
                        ) : due ? undefined : (
                          <Status kind={bandStatus(nearest.band).kind}>{remainingWords(nearest)}</Status>
                        ),
                      meta: [
                        tenant.status === 'active' ? null : (tenantStatusLabel[tenant.status] ?? 'غير محدد'),
                        Array.isArray(tenant.plans) && tenant.plans.length > 0 ? <PlansLine key="plans" plans={tenant.plans} /> : null,
                        due || tenant.status === 'closed' || nearest.endsAt === null || nearest.endsAt === undefined ? null : (
                          <span key="renewal">
                            التجديد <DateText value={nearest.endsAt} />
                          </span>
                        ),
                        countPhrase(tenant.userCount, NOUNS.member),
                      ],
                      actions: (
                        <>
                          <a className="btn-link" href={companyHref(tenant.id)}>
                            الملف<span className="sr-only"> ({tenant.name})</span>
                          </a>
                          {manage && tenant.status === 'suspended' ? (
                            <button type="button" className="btn-link" onClick={() => setDialog({ action: 'reactivate', tenant })}>
                              إعادة تفعيل<span className="sr-only"> ({tenant.name})</span>
                            </button>
                          ) : null}
                        </>
                      ),
                    }
                  }}
                />
                <Pager
                  from={items.length === 0 ? null : offset + 1}
                  to={items.length === 0 ? null : offset + items.length}
                  total={matching ?? total}
                  onPrevious={trail.previous}
                  onNext={trail.next(nextCursor)}
                  busy={list.refreshing}
                />
              </>
            )
          }
        </LoadGate>
      </Section>

      {creating ? (
        <NewTenantModal
          onDone={() => {
            void list.reload()
            void totals.reload()
          }}
          onClose={() => setCreating(false)}
        />
      ) : null}
      {dialog === null ? null : (
        <TenantActionModal
          action={dialog.action}
          tenant={dialog.tenant}
          onDone={() => {
            void list.reload()
            void totals.reload()
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  )
}
