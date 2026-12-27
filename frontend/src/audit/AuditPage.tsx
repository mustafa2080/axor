import type { ReactNode } from 'react'
import { DateTimeText, MailText } from '../components/Value.tsx'
import { listAuditLogs } from '../api/audit.ts'
import type { AuditEntry } from '../api/audit.ts'
import { DayRangeFields, FilterBar, NoMatch, SelectField } from '../components/FilterBar.tsx'
import { DataTable, EmptyState, PageHeader, Pager, Section, Status } from '../components/ui.tsx'
import type { Column } from '../components/ui.tsx'
import { LoadGate } from '../dashboard/parts.tsx'
import { useLoad } from '../dashboard/useLoad.ts'
import { AUDIT_ACTIONS, auditActionLabel, auditDetails, auditTargetLabel, isWarningAction } from '../lib/audit-labels.ts'
import { isMissing } from '../lib/format.ts'
import { byDay, byId, byOption } from '../lib/list-filters.ts'
import { useCursorTrail } from '../lib/useCursorTrail.ts'
import { useFilters } from '../lib/useFilters.ts'
import '../app-screens.css'

/** الهدف، وتحته نوعه، وتحته الشركة لو الحدث على شركة (والهدف نفسه مش هو الشركة). */
function OnCompany({ item, main, children }: { item: AuditEntry; main: ReactNode; children?: ReactNode }) {
  return (
    <span className="cell-wrap cell-stack">
      {main}
      {children === undefined || children === null ? null : <span className="cell-sub">{children}</span>}
      {isMissing(item.tenantName) || item.targetType === 'tenant' ? null : <bdi className="cell-sub">{item.tenantName}</bdi>}
    </span>
  )
}

const columns: readonly Column<AuditEntry>[] = [
  { key: 'time', header: 'الوقت', cell: (item) => <DateTimeText value={item.createdAt} /> },
  {
    key: 'action',
    header: 'الحدث',
    // محاولات الدخول والتأكيد الفاشلة بمربع لون الهوية؛ الباقي كلام عادي من غير علامة.
    cell: (item) => (isWarningAction(item.action) ? <Status kind="attention">{auditActionLabel(item.action)}</Status> : auditActionLabel(item.action)),
  },
  {
    key: 'actor',
    header: 'المنفّذ',
    cell: (item) =>
      typeof item.actorEmail === 'string' && !isMissing(item.actorEmail) ? (
        <span className="ltr"><MailText value={item.actorEmail} /></span>
      ) : (
        <span className="muted">{isMissing(item.actorUserId) ? 'النظام' : 'حساب محذوف'}</span>
      ),
  },
  {
    key: 'target',
    header: 'على',
    cell: (item) => {
      const target = auditTargetLabel(item.targetType)
      if (target === null) return <OnCompany item={item} main={<span className="muted">من غير هدف</span>} />
      // دخول أو تغيير كلمة سر: المنفّذ هو نفسه الهدف، فمش بنكرّر بريده.
      if (item.targetType === 'user' && !isMissing(item.actorUserId) && item.targetId === item.actorUserId) return <OnCompany item={item} main={<span className="muted">حسابه</span>} />
      const kind = (
        <>
          {target.text}
          {target.code === null ? null : <span className="code-text"> {target.code}</span>}
        </>
      )
      // اسم الهدف للناس من الخادم (`targetLabel`: اسم شركة، بريد، نظام، كود باقة) هو السطر الأساسي ونوعه تحته.
      // من غيره: النوع، وتحته أول 8 حروف من رقمه.
      const label = typeof item.targetLabel === 'string' && item.targetLabel.trim() !== '' ? item.targetLabel : null
      return (
        <OnCompany item={item} main={label === null ? <span>{kind}</span> : <bdi><MailText value={label} /></bdi>}>
          {label !== null ? (
            kind
          ) : isMissing(item.targetId) ? null : (
            <>
              رقم <span className="code-text">{String(item.targetId).slice(0, 8)}</span>
            </>
          )}
        </OnCompany>
      )
    },
  },
  {
    key: 'details',
    header: 'تفاصيل',
    cell: (item) => {
      const details = auditDetails(item.metadata)
      if (details.length === 0) return <span className="muted">من غير تفاصيل</span>
      return (
        <span className="cell-wrap audit-text">
          {details.map((detail, index) => (
            <span key={index} className="audit-detail">
              {detail.raw ? <span className="code-text">{detail.label}</span> : detail.label}: <bdi dir={detail.full === undefined ? undefined : 'rtl'} title={detail.full}>{detail.value}</bdi>
            </span>
          ))}
        </span>
      )
    },
  },
]

/** جدول سجل التدقيق: الوقت أول عمود (هو اسم الصف)، ثم الحدث والمنفّذ والهدف بشركته والتفاصيل. */
export function AuditTable({ items }: { items: readonly AuditEntry[] }) {
  return <DataTable caption="أحداث السجل" columns={columns} rows={items} rowKey={(item) => item.id} />
}

const FILTERS = { action: byOption(AUDIT_ACTIONS), company: byId, from: byDay, to: byDay }
const ACTIONS = AUDIT_ACTIONS.map((action) => ({ value: action, label: auditActionLabel(action) }))

/**
 * سجل التدقيق (للمالك والمدير، قراءة فقط)، بفلتر نوع الحدث والأيام، وشركة واحدة لما نيجي من ملفها. التنقل بمؤشر
 * (keyset، ADR-0042) مش بترقيم: «التالي» بمؤشر الصفحة، و«السابق» بيرجع لمؤشر الصفحة اللي قبلها من القائمة المحفوظة.
 */
export function AuditPage() {
  const { values, key, active, set, clear } = useFilters(FILTERS)
  const trail = useCursorTrail(key)
  const list = useLoad(`${key}|${trail.cursor ?? ''}`, () => listAuditLogs({ action: values.action, tenantId: values.company, from: values.from, to: values.to }, trail.cursor))
  const page = list.state.status === 'ready' ? list.state.data : null
  const company = page?.items.find((item) => !isMissing(item.tenantName))?.tenantName

  return (
    <>
      <PageHeader title="سجل التدقيق" text="كل عملية حساسة على المنصة: مين عملها، على مين، وإمتى. السجل للقراءة بس." />

      <Section wide>
        <FilterBar active={active} shown={page?.items.length ?? null} onClear={clear}>
          <SelectField id="audit-action" label="نوع الحدث" all="كل الأحداث" value={values.action} options={ACTIONS} onChange={(action) => set({ action })} />
          <DayRangeFields id="audit" from={values.from} to={values.to} onChange={set} />
          {values.company === null ? null : (
            <button type="button" className="btn btn-small toolbar-tag" onClick={() => set({ company: null })}>
              {company === undefined ? 'شركة واحدة' : <bdi>{company}</bdi>}
              <span className="toolbar-tag-off"> · كل الشركات</span>
            </button>
          )}
        </FilterBar>

        <LoadGate state={list.state} retry={list.retry}>
          {({ items, nextCursor }) =>
            items.length === 0 && trail.isFirst ? (
              active ? (
                <NoMatch onClear={clear} />
              ) : (
                <EmptyState title="مفيش أحداث لسه" text="أي عملية حساسة على المنصة هتتسجّل هنا بوقتها ومين عملها." />
              )
            ) : (
              <div className="page-table">
                <AuditTable items={items} />
                {trail.isFirst && nextCursor === null ? null : (
                  <Pager label="التنقل بين صفحات السجل" busy={list.refreshing} onPrevious={trail.previous} onNext={trail.next(nextCursor)} />
                )}
              </div>
            )
          }
        </LoadGate>
      </Section>
    </>
  )
}
