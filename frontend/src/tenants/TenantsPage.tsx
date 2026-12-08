import { DateText } from '../components/Value.tsx'
import { NOUNS, countPhrase } from '../lib/plural.ts'
import { useEffect, useState } from 'react'
import { exportCompaniesCsv, getDashboard } from '../api/dashboard.ts'
import { TENANTS_PAGE_SIZE, listTenants } from '../api/tenants.ts'
import type { AdminTenantsSort } from '@axor/contracts'
import type { AdminTenant, TenantRow, TenantStatus } from '../api/tenants.ts'
import { DataTable, EmptyState, Numeral, PageHeader, Pager, PlanName, Section, Select, Status } from '../components/ui.tsx'
import type { Column } from '../components/ui.tsx'
import { ExportButton, LoadGate } from '../dashboard/parts.tsx'
import { useLoad } from '../dashboard/useLoad.ts'
import { bandStatus, can, companyHref, remainingWords, tenantKind } from '../lib/dashboard.ts'
import { tenantStatusLabel } from '../lib/labels.ts'
import { SEARCH_MAX, searchQuery } from '../lib/list-tools.ts'
import { TenantActionModal } from './TenantActionModal.tsx'
import type { TenantAction } from './TenantActionModal.tsx'

const SEARCH_DELAY_MS = 350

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

/**
 * الشركات لموظفي المنصة: بحث بالاسم، فلتر الحالة، وكل صف بيفتح ملف الشركة. التعليق وإعادة التفعيل والتصدير
 * للمالك والمدير؛ الدعم بيشوف القائمة قراءة فقط. القائمة 20 في الصفحة وبتتقلّب بالـ `cursor`
 * بتاع الخادم (ADR-0054)، والترتيب بتاريخ التسجيل أو بأقرب تجديد. العدد الكلي من `meta.total`.
 */
export function TenantsPage({ role }: { role: string }) {
  const [filter, setFilter] = useState<TenantStatus | null>(null)
  // `search` هو اللي في الحقل؛ `query` هو اللي اتبعت للخادم (بعد مهلة قصيرة أو Enter). الفاضي = من غير q.
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState<string | null>(null)
  const [sort, setSort] = useState<AdminTenantsSort>('renewal')
  // كومة الـ cursors: آخر عنصر هو الصفحة المعروضة (null = أول صفحة). «السابق» بيشيل آخر عنصر.
  const [cursors, setCursors] = useState<(string | null)[]>([null])
  const cursor = cursors.at(-1) ?? null
  const offset = (cursors.length - 1) * TENANTS_PAGE_SIZE
  const first = () => setCursors([null])
  const [dialog, setDialog] = useState<{ action: TenantAction; tenant: AdminTenant } | null>(null)
  const manage = can(role, 'tenants:manage')

  const list = useLoad(`${filter ?? ''}|${query ?? ''}|${sort}|${cursor ?? ''}`, () => listTenants(filter, cursor, query, sort))
  const totals = useLoad('totals', getDashboard)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = searchQuery(search)
      setQuery((current) => {
        if (current !== next) setCursors([null])
        return next
      })
    }, SEARCH_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [search])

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
  // الرقم في الرأس: كل الشركات. عدد الجدول والمدى: المطابق للفلاتر من الخادم.
  const total = filtered ? undefined : (matching ?? all)

  return (
    <>
      <PageHeader
        title="الشركات"
        text="التجديد والتعليق من ملف الشركة."
        figure={(all ?? total) === undefined ? undefined : { value: all ?? total, label: 'شركة مسجّلة' }}
      >
        {can(role, 'export') ? <ExportButton filename="companies.csv" run={() => exportCompaniesCsv(filter)} /> : null}
      </PageHeader>

      <Section wide>
        <div className="toolbar">
          <div className="toolbar-field toolbar-grow">
            <label htmlFor="tenant-search">بحث باسم الشركة</label>
            <input
              id="tenant-search"
              type="search"
              value={search}
              maxLength={SEARCH_MAX}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  first()
                  setQuery(searchQuery(search))
                }
              }}
            />
          </div>
          <div className="toolbar-field">
            <label htmlFor="tenant-status">الحالة</label>
            <Select
              id="tenant-status"
              value={filter ?? ''}
              onChange={(event) => {
                first()
                setFilter(STATUSES.find((status) => status === event.target.value) ?? null)
              }}
            >
              <option value="">كل الحالات</option>
              {STATUSES.map((status) => (
                <option key={status} value={status}>
                  {tenantStatusLabel[status]}
                </option>
              ))}
            </Select>
          </div>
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
                  onClick={() => {
                    first()
                    setSort(option.value)
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <LoadGate state={list.state} retry={list.retry}>
          {({ items, nextCursor }) =>
            items.length === 0 && offset === 0 ? (
              <EmptyState title={query !== null || filter !== null ? 'مفيش شركة مطابقة للبحث أو الفلتر ده.' : 'مفيش شركات مسجّلة لسه.'} />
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
                  onPrevious={cursors.length > 1 ? () => setCursors((stack) => stack.slice(0, -1)) : undefined}
                  onNext={nextCursor !== null ? () => setCursors((stack) => [...stack, nextCursor]) : undefined}
                  busy={list.refreshing}
                />
              </>
            )
          }
        </LoadGate>
      </Section>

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
