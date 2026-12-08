import { DateTimeText } from '../components/Value.tsx'
import { useEffect, useState } from 'react'
import { listAuditLogs } from '../api/audit.ts'
import type { AuditEntry } from '../api/audit.ts'
import { DataTable, EmptyState, ErrorNote, Loading, PageHeader, Pager, Section, Select, Status } from '../components/ui.tsx'
import type { Column } from '../components/ui.tsx'
import { AUDIT_ACTIONS, auditActionLabel, auditDetails, auditTargetLabel, isWarningAction } from '../lib/audit-labels.ts'
import { isMissing } from '../lib/format.ts'
import { errorMessage } from '../lib/labels.ts'
import '../app-screens.css'

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; items: AuditEntry[]; nextCursor: string | null }

async function fetchPage(filter: string | null, cursor: string | null): Promise<State> {
  try {
    const page = await listAuditLogs(filter, cursor)
    return { status: 'ready', items: Array.isArray(page.items) ? page.items : [], nextCursor: page.nextCursor }
  } catch (error) {
    return { status: 'error', message: errorMessage(error) }
  }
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
      !isMissing(item.actorEmail) ? (
        <span className="ltr">{item.actorEmail}</span>
      ) : (
        <span className="muted">{isMissing(item.actorUserId) ? 'النظام' : 'حساب محذوف'}</span>
      ),
  },
  { key: 'tenant', header: 'الشركة', cell: (item) => (isMissing(item.tenantName) ? <span className="muted">من غير شركة</span> : item.tenantName) },
  {
    key: 'target',
    header: 'الهدف',
    cell: (item) => {
      const target = auditTargetLabel(item.targetType)
      if (target === null) return <span className="muted">من غير هدف</span>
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
        <span className="cell-stack">
          {label === null ? <span>{kind}</span> : <bdi>{label}</bdi>}
          {label !== null ? (
            <span className="cell-sub">{kind}</span>
          ) : isMissing(item.targetId) ? null : (
            <span className="cell-sub">
              رقم <span className="code-text">{String(item.targetId).slice(0, 8)}</span>
            </span>
          )}
        </span>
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
        <span className="audit-text">
          {details.map((detail, index) => (
            <span key={index} className="audit-detail">
              {detail.raw ? <span className="code-text">{detail.label}</span> : detail.label}: <bdi>{detail.value}</bdi>
            </span>
          ))}
        </span>
      )
    },
  },
]

/** جدول سجل التدقيق: الوقت أول عمود (هو اسم الصف)، ثم الحدث والمنفّذ والشركة والهدف والتفاصيل. */
export function AuditTable({ items }: { items: readonly AuditEntry[] }) {
  return <DataTable caption="أحداث السجل" columns={columns} rows={items} rowKey={(item) => item.id} />
}

/**
 * سجل التدقيق لموظفي المنصة (قراءة فقط): مين عمل إيه، على مين، ومتى. التنقل بمؤشر (keyset، ADR-0042):
 * «التالي» بمؤشر الصفحة، و«السابق» بيرجع لمؤشر الصفحة اللي قبلها من القائمة المحفوظة.
 */
export function AuditPage() {
  const [filter, setFilter] = useState<string | null>(null)
  // مؤشرات الصفحات اللي فاتت: آخر عنصر هو مؤشر الصفحة المعروضة (null = الصفحة الأولى).
  const [trail, setTrail] = useState<(string | null)[]>([null])
  const [state, setState] = useState<State>({ status: 'loading' })
  const [version, setVersion] = useState(0)
  const [paging, setPaging] = useState(false)
  const cursor = trail[trail.length - 1] ?? null

  useEffect(() => {
    let active = true
    void fetchPage(filter, cursor).then((next) => {
      if (!active) return
      setState(next)
      setPaging(false)
    })
    return () => {
      active = false
    }
  }, [filter, cursor, version])

  const page = trail.length

  return (
    <>
      <PageHeader title="سجل التدقيق" text="كل عملية حساسة على المنصة: مين عملها، على مين، وإمتى. السجل للقراءة بس." />

      <Section wide>
      <div className="toolbar">
        <div className="toolbar-field">
          <label htmlFor="audit-action">نوع الحدث</label>
          <Select
            id="audit-action"
            value={filter ?? ''}
            onChange={(event) => {
              const value = event.target.value
              setState({ status: 'loading' })
              setTrail([null])
              setFilter(value === '' ? null : value)
            }}
          >
            <option value="">الكل</option>
            {AUDIT_ACTIONS.map((action) => (
              <option key={action} value={action}>
                {auditActionLabel(action)}
              </option>
            ))}
          </Select>
        </div>
      </div>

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
        <EmptyState
          title={filter === null ? 'مفيش أحداث لسه' : 'مفيش أحداث من النوع ده'}
          text={filter === null ? 'أي عملية حساسة على المنصة هتتسجّل هنا بوقتها ومين عملها.' : 'اختار نوع تاني من الفلتر، أو اعرض كل الأحداث.'}
        />
      ) : null}

      {state.status === 'ready' && (state.items.length > 0 || page > 1) ? (
        <div className="page-table">
          <AuditTable items={state.items} />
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
