import { useEffect, useState } from 'react'
import { listCompanyAuditLogs } from '../api/company.ts'
import type { CompanyAuditEntry } from '../api/company.ts'
import { DateTimeText } from '../components/Value.tsx'
import { DataTable, EmptyState, ErrorNote, Loading, PageHeader, Pager, Section, Status } from '../components/ui.tsx'
import type { Column } from '../components/ui.tsx'
import { auditActionLabel, auditTargetLabel, isWarningAction } from '../lib/audit-labels.ts'
import { errorMessage } from '../lib/labels.ts'
import '../app-screens.css'

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; items: CompanyAuditEntry[]; nextCursor: string | null }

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
        <span className="ltr">{item.actorEmail}</span>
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

/**
 * سجل الشركة لمالكها ومديرها (قراءة فقط): الدخول، تغييرات الأعضاء والاشتراكات وبيانات التواصل، وإجراءات
 * فريق AXOR على الشركة من غير اسم الموظف. التنقل بمؤشر زي سجل المنصة (ADR-0042).
 */
export function ActivityPage() {
  // مؤشرات الصفحات اللي فاتت: آخر عنصر هو مؤشر الصفحة المعروضة (null = الصفحة الأولى).
  const [trail, setTrail] = useState<(string | null)[]>([null])
  const [state, setState] = useState<State>({ status: 'loading' })
  const [version, setVersion] = useState(0)
  const [paging, setPaging] = useState(false)
  const cursor = trail[trail.length - 1] ?? null
  const page = trail.length

  useEffect(() => {
    let active = true
    listCompanyAuditLogs(cursor).then(
      (result): State => ({ status: 'ready', items: Array.isArray(result.items) ? result.items : [], nextCursor: result.nextCursor }),
      (error: unknown): State => ({ status: 'error', message: errorMessage(error) }),
    ).then((next) => {
      if (!active) return
      setState(next)
      setPaging(false)
    })
    return () => {
      active = false
    }
  }, [cursor, version])

  return (
    <>
      <PageHeader title="سجل الشركة" text="كل عملية حساسة على حساب شركتك: مين عملها وإمتى. السجل للقراءة بس." />
      <Section wide>
        {state.status === 'loading' ? <Loading shape="table" /> : null}
        {state.status === 'error' ? (
          <div className="page-error">
            <ErrorNote message={state.message} />
            <button type="button" className="btn" onClick={() => setVersion((v) => v + 1)}>
              إعادة المحاولة
            </button>
          </div>
        ) : null}
        {state.status === 'ready' && state.items.length === 0 && page === 1 ? (
          <EmptyState title="مفيش أحداث لسه" text="أي دخول أو تغيير في الأعضاء أو الاشتراكات هيتسجّل هنا بوقته." />
        ) : null}
        {state.status === 'ready' && (state.items.length > 0 || page > 1) ? (
          <div className="page-table">
            <DataTable caption="أحداث سجل الشركة" columns={columns} rows={state.items} rowKey={(item) => item.id} />
            {page > 1 || state.nextCursor !== null ? (
              <Pager
                label="التنقل بين صفحات السجل"
                busy={paging}
                onPrevious={
                  page > 1
                    ? () => {
                        setPaging(true)
                        setTrail((current) => current.slice(0, -1))
                      }
                    : undefined
                }
                onNext={
                  state.nextCursor !== null
                    ? () => {
                        const next = state.nextCursor
                        setPaging(true)
                        setTrail((current) => [...current, next])
                      }
                    : undefined
                }
              />
            ) : null}
          </div>
        ) : null}
      </Section>
    </>
  )
}
