import { listCompanyAuditLogs } from '../api/company.ts'
import type { CompanyAuditEntry } from '../api/company.ts'
import { DateTimeText, MailText } from '../components/Value.tsx'
import { DayRangeFields, FilterBar, NoMatch, SelectField } from '../components/FilterBar.tsx'
import { DataTable, EmptyState, PageHeader, Pager, Section, Status } from '../components/ui.tsx'
import type { Column } from '../components/ui.tsx'
import { LoadGate } from '../dashboard/parts.tsx'
import { useLoad } from '../dashboard/useLoad.ts'
import { AUDIT_ACTIONS, auditActionLabel, auditTargetLabel, isWarningAction } from '../lib/audit-labels.ts'
import { byDay, byOption } from '../lib/list-filters.ts'
import { useCursorTrail } from '../lib/useCursorTrail.ts'
import { useFilters } from '../lib/useFilters.ts'
import '../app-screens.css'

const ACTOR_TEXT: Record<Exclude<CompanyAuditEntry['actorKind'], 'member'>, string> = {
  platform: 'فريق AXOR',
  system: 'النظام',
  unknown: 'حساب محذوف',
}

const columns: readonly Column<CompanyAuditEntry>[] = [
  { key: 'time', header: 'الوقت', cell: (item) => <DateTimeText value={item.createdAt} /> },
  {
    key: 'action',
    header: 'الحدث',
    cell: (item) => (isWarningAction(item.action) ? <Status kind="attention">{auditActionLabel(item.action)}</Status> : auditActionLabel(item.action)),
  },
  {
    key: 'actor',
    header: 'المنفّذ',
    cell: (item) =>
      item.actorKind === 'member' && typeof item.actorEmail === 'string' ? (
        <span className="ltr"><MailText value={item.actorEmail} /></span>
      ) : (
        <span className="muted">{item.actorKind === 'member' ? ACTOR_TEXT.unknown : (ACTOR_TEXT[item.actorKind] ?? ACTOR_TEXT.unknown)}</span>
      ),
  },
  {
    key: 'target',
    header: 'على',
    cell: (item) => {
      const label = typeof item.targetLabel === 'string' && item.targetLabel.trim() !== '' ? item.targetLabel : null
      const kind = auditTargetLabel(item.targetType)
      if (label === null && kind === null) return <span className="muted">—</span>
      return (
        <span className="cell-stack">
          {label === null ? <span>{kind?.text}</span> : <bdi>{label}</bdi>}
          {label !== null && kind !== null ? <span className="cell-sub">{kind.text}</span> : null}
        </span>
      )
    },
  },
]

// من غير أحداث المنصة نفسها (الكتالوج، محتوى الموقع، موظفيها، التصدير، والتحقق بخطوتين): عمرها ما بتتسجّل على شركة.
const ACTIONS = AUDIT_ACTIONS.filter((action) => !/^(catalog|site|platform_user|export|auth\.mfa)[._]/.test(action))
const FILTERS = { action: byOption(ACTIONS), from: byDay, to: byDay }

/**
 * سجل الشركة لمالكها ومديرها (قراءة فقط): الدخول، تغييرات الأعضاء والاشتراكات وبيانات التواصل، وإجراءات
 * فريق AXOR على الشركة من غير اسم الموظف. بفلتر نوع الحدث والأيام، والتنقل بمؤشر زي سجل المنصة (ADR-0042).
 */
export function ActivityPage() {
  const { values, key, active, set, clear } = useFilters(FILTERS)
  const trail = useCursorTrail(key)
  const list = useLoad(`${key}|${trail.cursor ?? ''}`, () => listCompanyAuditLogs(values, trail.cursor))

  return (
    <>
      <PageHeader title="سجل الشركة" text="كل عملية حساسة على حساب شركتك: مين عملها وإمتى. السجل للقراءة بس." />
      <Section wide>
        <FilterBar active={active} shown={list.state.status === 'ready' ? list.state.data.items.length : null} onClear={clear}>
          <SelectField
            id="activity-action"
            label="نوع الحدث"
            all="كل الأحداث"
            value={values.action}
            options={ACTIONS.map((action) => ({ value: action, label: auditActionLabel(action) }))}
            onChange={(action) => set({ action })}
          />
          <DayRangeFields id="activity" from={values.from} to={values.to} onChange={set} />
        </FilterBar>
        <LoadGate state={list.state} retry={list.retry}>
          {({ items, nextCursor }) =>
            items.length === 0 && trail.isFirst ? (
              active ? (
                <NoMatch onClear={clear} />
              ) : (
                <EmptyState title="مفيش أحداث لسه" text="أي دخول أو تغيير في الأعضاء أو الاشتراكات هيتسجّل هنا بوقته." />
              )
            ) : (
              <div className="page-table">
                <DataTable caption="أحداث سجل الشركة" columns={columns} rows={items} rowKey={(item) => item.id} />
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
