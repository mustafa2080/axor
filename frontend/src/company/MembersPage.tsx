import { DateText } from '../components/Value.tsx'
import { useEffect, useRef, useState } from 'react'
import { MEMBERS_PAGE_SIZE, changeMemberRole, disableMember, enableMember, getMembersUsage, listMembers } from '../api/members.ts'
import type { Member, MemberStatus, TenantRole } from '../api/members.ts'
import type { SessionUser } from '../api/client.ts'
import { DataTable, EmptyState, ErrorNote, Loading, Modal, PageHeader, Pager, Select, Status } from '../components/ui.tsx'
import type { Column, StatusKind } from '../components/ui.tsx'
import { isMissing } from '../lib/format.ts'
import { errorMessage, memberStatusLabel, tenantRoleLabel } from '../lib/labels.ts'
import { seatsFull } from '../lib/list-tools.ts'
import type { SeatUsage } from '../lib/list-tools.ts'
import { assignableRoles, memberActions } from '../lib/member-rules.ts'
import { seatFigure } from '../lib/renewal-view.ts'

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; items: Member[]; offset: number; hasMore: boolean }

const statusKind: Record<MemberStatus, StatusKind> = { active: 'active', invited: 'pending', disabled: 'ended' }

async function fetchPage(offset: number): Promise<State> {
  try {
    const items = await listMembers(offset)
    const rows = Array.isArray(items) ? items : []
    return { status: 'ready', items: rows, offset, hasMore: rows.length === MEMBERS_PAGE_SIZE }
  } catch (error) {
    return { status: 'error', message: errorMessage(error) }
  }
}

/**
 * جدول الأعضاء: الاسم (والبريد تحته)، الدور (قائمة لو المنفّذ يقدر يغيّره، وكلمة لو لأ)، الحالة مربع وكلمة،
 * تاريخ الانضمام، وإجراءات نصية. تحت 720px كل عضو بيبقى بلوك «عنوان: قيمة». العمليات بتتخفى حسب الدور
 * للراحة بس (`memberActions`)؛ الخادم هو اللي بيفرض القواعد.
 */
export function MembersTable({
  items,
  count,
  actor,
  busy,
  onRole,
  onDisable,
  onEnable,
}: {
  items: readonly Member[]
  /** العدد الكلي لو معروف (القائمة كلها في صفحة واحدة). */
  count?: number | null
  actor: { id: string; role: string }
  busy: boolean
  onRole: (member: Member, role: TenantRole) => void
  onDisable: (member: Member) => void
  onEnable: (member: Member) => void
}) {
  const columns: readonly Column<Member>[] = [
    {
      key: 'member',
      header: 'العضو',
      cell: (item) => {
        const named = !isMissing(item.fullName)
        return (
          <span className="cell-stack">
            <span className={named ? 'cell-main' : 'cell-main ltr'}>
              {named ? item.fullName : item.email}
              {item.id === actor.id ? <span className="cell-you"> (أنت)</span> : null}
            </span>
            {named ? <span className="cell-sub ltr">{item.email}</span> : null}
          </span>
        )
      },
    },
    {
      key: 'role',
      header: 'الدور',
      cell: (item) => {
        const roles = assignableRoles(actor.role, item.tenantRole)
        if (!memberActions(actor, item).canChangeRole) return tenantRoleLabel[item.tenantRole] ?? 'غير محدد'
        return (
          <Select
            aria-label={`دور ${item.email}`}
            value={item.tenantRole}
            disabled={busy}
            onChange={(event) => {
              const role = event.target.value as TenantRole
              if (role !== item.tenantRole) onRole(item, role)
            }}
          >
            {roles.map((role) => (
              <option key={role} value={role}>
                {tenantRoleLabel[role] ?? role}
              </option>
            ))}
          </Select>
        )
      },
    },
    {
      key: 'status',
      header: 'الحالة',
      cell: (item) => <Status kind={statusKind[item.status] ?? 'ended'}>{memberStatusLabel[item.status] ?? 'غير محدد'}</Status>,
    },
    {
      key: 'joined',
      header: 'انضم في',
      cell: (item) => {
        return <DateText value={item.createdAt} missing="غير محدد" />
      },
    },
    {
      key: 'actions',
      header: 'إجراءات',
      actions: true,
      cell: (item) => {
        const actions = memberActions(actor, item)
        return (
          <>
            {actions.canDisable ? (
              <button type="button" className="btn-link btn-link-danger" disabled={busy} onClick={() => onDisable(item)}>
                تعطيل
              </button>
            ) : null}
            {actions.canEnable ? (
              <button type="button" className="btn-link" disabled={busy} onClick={() => onEnable(item)}>
                إعادة تفعيل
              </button>
            ) : null}
          </>
        )
      },
    },
  ]
  return <DataTable caption="أعضاء الشركة" count={count} columns={columns} rows={items} rowKey={(item) => item.id} />
}

/**
 * أعضاء الشركة: تغيير الدور وتعطيل وإعادة تفعيل (ADR-0011). رقم رأس الصفحة هو المقاعد المستخدمة من حد الباقة
 * (طلب مستقل: لو فشل الرقم ما بيظهرش والقائمة شغّالة). الخادم بيفرض القواعد (مين يعدّل مين، وآخر مالك نشط)
 * ويرد 403 أو 409.
 */
export function MembersPage({ user }: { user: SessionUser }) {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [offset, setOffset] = useState(0)
  const [version, setVersion] = useState(0)
  const [usageTick, setUsageTick] = useState(0)
  const [paging, setPaging] = useState(false)
  const [confirmDisable, setConfirmDisable] = useState<Member | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)
  const [usage, setUsage] = useState<SeatUsage | null>(null)

  useEffect(() => {
    let active = true
    void fetchPage(offset).then((next) => {
      if (!active) return
      setState(next)
      setPaging(false)
    })
    return () => {
      active = false
    }
  }, [version, offset])

  // المقاعد: طلب مستقل بيتعاد مع تحديث القائمة وبعد أي تعطيل أو تفعيل. فشله ما بيأثرش على القائمة.
  useEffect(() => {
    let active = true
    getMembersUsage().then(
      (next) => {
        if (active) setUsage(next?.seats ?? null)
      },
      () => {
        if (active) setUsage(null)
      },
    )
    return () => {
      active = false
    }
  }, [version, usageTick])

  function replace(updated: Member) {
    setState((current) =>
      current.status === 'ready'
        ? { ...current, items: current.items.map((item) => (item.id === updated.id ? updated : item)) }
        : current,
    )
  }

  async function perform(action: () => Promise<Member>): Promise<boolean> {
    if (inFlight.current) return false // نقر مزدوج أثناء عملية شغّالة
    inFlight.current = true
    setBusy(true)
    setError(null)
    try {
      replace(await action())
      setUsageTick((tick) => tick + 1)
      return true
    } catch (caught) {
      setError(errorMessage(caught, 'member'))
      return false
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  function go(next: number) {
    setError(null)
    setPaging(true)
    setOffset(Math.max(0, next))
  }

  const full = usage !== null && seatsFull(usage)

  return (
    <>
      <PageHeader title="الأعضاء" text="أعضاء شركتك وأدوارهم." figure={seatFigure(usage)} />

      {full ? (
        <p className="notice notice-warn page-note">
          المقاعد كلها مستخدمة. عشان تفعّل عضو جديد عطّل عضو تاني أو كلّم إدارة المنصة لترقية الباقة.
        </p>
      ) : null}

      {state.status === 'loading' ? <Loading shape="table" /> : null}
      {state.status === 'error' ? (
        <div className="page-error">
          <ErrorNote message={state.message} />
          <button type="button" className="btn" onClick={() => setVersion((v) => v + 1)}>
            إعادة المحاولة
          </button>
        </div>
      ) : null}

      {state.status === 'ready' && state.items.length === 0 && state.offset === 0 ? (
        <EmptyState title="مفيش أعضاء" text="أعضاء شركتك هيظهروا هنا بأدوارهم وحالتهم." />
      ) : null}

      {state.status === 'ready' && (state.items.length > 0 || state.offset > 0) ? (
        <div className="page-table">
          <ErrorNote message={confirmDisable === null ? error : null} />
          <MembersTable
            items={state.items}
            actor={{ id: user.id, role: user.role }}
            busy={busy}
            onRole={(member, role) => void perform(() => changeMemberRole(member.id, role))}
            onDisable={(member) => {
              setError(null)
              setConfirmDisable(member)
            }}
            onEnable={(member) => void perform(() => enableMember(member.id))}
          />
          {state.offset > 0 || state.hasMore ? (
            <Pager
              label="التنقل بين صفحات الأعضاء"
              from={state.items.length === 0 ? null : state.offset + 1}
              to={state.items.length === 0 ? null : state.offset + state.items.length}
              busy={paging}
              onPrevious={state.offset > 0 ? () => go(state.offset - MEMBERS_PAGE_SIZE) : undefined}
              onNext={state.hasMore ? () => go(state.offset + MEMBERS_PAGE_SIZE) : undefined}
            />
          ) : null}
          {/* التحديث إجراء ثانوي: رابط هادي تحت الجدول، مش زرار في رأس الصفحة (إضافة عضو مش مدعومة من الخادم). */}
          <div className="section-actions">
            <button
              type="button"
              className="btn-link"
              onClick={() => {
                setError(null)
                setState({ status: 'loading' })
                setVersion((v) => v + 1)
              }}
            >
              تحديث القائمة
            </button>
            {/* مفيش في الـ API إضافة أو دعوة عضو: الصفحة بتقول كده بدل ما تسكت. */}
            <p className="section-aside">إضافة عضو جديد مش متاحة من اللوحة دلوقتي.</p>
          </div>
        </div>
      ) : null}

      {confirmDisable !== null ? (
        <Modal title="تعطيل عضو" onClose={() => setConfirmDisable(null)}>
          <div className="form">
            <p className="modal-subject ltr">{confirmDisable.email}</p>
            <p className="modal-text">التعطيل بيقفل دخوله فوراً وبينهي كل جلساته. تقدر تعيد تفعيله بعد كده.</p>
            <ErrorNote message={error} />
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-danger"
                disabled={busy}
                aria-busy={busy}
                onClick={() => {
                  const target = confirmDisable
                  void perform(() => disableMember(target.id)).then((done) => {
                    if (done) setConfirmDisable(null)
                  })
                }}
              >
                {busy ? 'جاري التنفيذ…' : 'تأكيد التعطيل'}
              </button>
              <button type="button" className="btn" onClick={() => setConfirmDisable(null)} disabled={busy}>
                إلغاء
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
    </>
  )
}
