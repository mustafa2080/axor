import { DateText, MailText } from '../components/Value.tsx'
import { useRef, useState } from 'react'
import { MEMBERS_PAGE_SIZE, cancelInvitation, changeMemberRole, disableMember, enableMember, getMembersUsage, listMembers, renewInvitation } from '../api/members.ts'
import type { Member, MemberStatus, TenantRole } from '../api/members.ts'
import type { SessionUser } from '../api/client.ts'
import type { MemberInvitation } from '@axor/contracts'
import { FilterBar, NoMatch, SearchField, SelectField } from '../components/FilterBar.tsx'
import { DataTable, EmptyState, ErrorNote, Modal, PageHeader, Pager, Section, Select, Status } from '../components/ui.tsx'
import type { Column, StatusKind } from '../components/ui.tsx'
import { LoadGate } from '../dashboard/parts.tsx'
import { useLoad } from '../dashboard/useLoad.ts'
import { isMissing } from '../lib/format.ts'
import { errorMessage, memberStatusLabel, tenantRoleLabel } from '../lib/labels.ts'
import { byOption, byText } from '../lib/list-filters.ts'
import { seatsFull } from '../lib/list-tools.ts'
import type { SeatUsage } from '../lib/list-tools.ts'
import { assignableRoles, memberActions } from '../lib/member-rules.ts'
import { seatFigure } from '../lib/renewal-view.ts'
import { invitableRoles, invitationError } from '../lib/support.ts'
import { useCursorTrail } from '../lib/useCursorTrail.ts'
import { useFilters } from '../lib/useFilters.ts'
import { InvitationLinkModal, InviteMemberModal } from './InviteMember.tsx'

const ROLES: readonly TenantRole[] = ['owner', 'admin', 'member', 'read_only']
const STATUSES: readonly MemberStatus[] = ['active', 'invited', 'disabled']
const FILTERS = { q: byText, role: byOption(ROLES), status: byOption(STATUSES) }

const statusKind: Record<MemberStatus, StatusKind> = { active: 'active', invited: 'pending', disabled: 'ended' }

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
  onRenew,
  onCancel,
}: {
  items: readonly Member[]
  /** العدد الكلي لو معروف (القائمة كلها في صفحة واحدة). */
  count?: number | null
  actor: { id: string; role: string }
  busy: boolean
  onRole: (member: Member, role: TenantRole) => void
  onDisable: (member: Member) => void
  onEnable: (member: Member) => void
  onRenew: (member: Member) => void
  onCancel: (member: Member) => void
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
              {named ? item.fullName : <MailText value={item.email} />}
              {item.id === actor.id ? <span className="cell-you"> (أنت)</span> : null}
            </span>
            {named ? <span className="cell-sub ltr"><MailText value={item.email} /></span> : null}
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
            {actions.canRenewInvitation ? (
              <>
                <button type="button" className="btn-link" disabled={busy} onClick={() => onRenew(item)}>
                  رابط جديد
                </button>
                <button type="button" className="btn-link btn-link-danger" disabled={busy} onClick={() => onCancel(item)}>
                  سحب الدعوة
                </button>
              </>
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
  const { values, key, active, set, clear } = useFilters(FILTERS)
  const trail = useCursorTrail(key)
  const list = useLoad(`${key}|${trail.cursor ?? ''}`, () => listMembers(values, trail.cursor))
  // المقاعد: طلب مستقل. فشله ما بيأثرش على القائمة.
  const seats = useLoad('seats', getMembersUsage)
  const usage: SeatUsage | null = seats.state.status === 'ready' ? (seats.state.data?.seats ?? null) : null
  const [confirmDisable, setConfirmDisable] = useState<Member | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)
  const [inviting, setInviting] = useState(false)
  const [renewed, setRenewed] = useState<MemberInvitation | null>(null)

  /** بيقرا القائمة والمقاعد من جديد من غير ما الجدول يختفي. */
  const refresh = () => Promise.all([list.reload(), seats.reload()])

  async function perform(action: () => Promise<unknown>, explain = (caught: unknown) => errorMessage(caught, 'member')): Promise<boolean> {
    if (inFlight.current) return false // نقر مزدوج أثناء عملية شغّالة
    inFlight.current = true
    setBusy(true)
    setError(null)
    try {
      await action()
      await refresh()
      return true
    } catch (caught) {
      setError(explain(caught))
      return false
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  const full = usage !== null && seatsFull(usage)

  return (
    <>
      <PageHeader title="الأعضاء" text="أعضاء شركتك وأدوارهم." figure={seatFigure(usage)}>
        {invitableRoles(user.role).length > 0 ? (
          <button type="button" className="btn btn-primary" onClick={() => setInviting(true)} disabled={full}>
            دعوة عضو
          </button>
        ) : null}
      </PageHeader>

      {full ? (
        <p className="notice notice-warn page-note">
          المقاعد كلها مستخدمة. عشان تضيف أو تفعّل عضو: عطّل عضو تاني، اسحب دعوة، أو ابعت طلب ترقية من «الطلبات».
        </p>
      ) : null}

      <Section wide>
        <FilterBar active={active} shown={list.state.status === 'ready' ? list.state.data.items.length : null} onClear={clear}>
          <SearchField id="members-search" label="بحث بالاسم أو البريد" value={values.q} onSearch={(q) => set({ q })} />
          <SelectField id="members-role" label="الدور" all="كل الأدوار" value={values.role} options={ROLES.map((role) => ({ value: role, label: tenantRoleLabel[role] ?? role }))} onChange={(role) => set({ role })} />
          <SelectField id="members-status" label="الحالة" all="كل الحالات" value={values.status} options={STATUSES.map((status) => ({ value: status, label: memberStatusLabel[status] ?? status }))} onChange={(status) => set({ status })} />
        </FilterBar>
        <ErrorNote message={confirmDisable === null ? error : null} />
        <LoadGate state={list.state} retry={list.retry}>
          {({ items, nextCursor }) =>
            items.length === 0 && trail.isFirst ? (
              active ? (
                <NoMatch onClear={clear} />
              ) : (
                <EmptyState title="مفيش أعضاء" text="أعضاء شركتك هيظهروا هنا بأدوارهم وحالتهم." />
              )
            ) : (
              <div className="page-table">
                <MembersTable
                  items={items}
                  actor={{ id: user.id, role: user.role }}
                  busy={busy}
                  onRole={(member, role) => void perform(() => changeMemberRole(member.id, role))}
                  onDisable={(member) => {
                    setError(null)
                    setConfirmDisable(member)
                  }}
                  onEnable={(member) => void perform(() => enableMember(member.id))}
                  onRenew={(member) => void perform(async () => setRenewed(await renewInvitation(member.id)), invitationError)}
                  onCancel={(member) => void perform(() => cancelInvitation(member.id), invitationError)}
                />
                {trail.isFirst && nextCursor === null ? null : (
                  <Pager
                    label="التنقل بين صفحات الأعضاء"
                    from={items.length === 0 ? null : trail.before * MEMBERS_PAGE_SIZE + 1}
                    to={items.length === 0 ? null : trail.before * MEMBERS_PAGE_SIZE + items.length}
                    busy={list.refreshing}
                    onPrevious={trail.previous}
                    onNext={trail.next(nextCursor)}
                  />
                )}
              </div>
            )
          }
        </LoadGate>
      </Section>

      {inviting ? <InviteMemberModal actorRole={user.role} onInvited={() => void refresh()} onClose={() => setInviting(false)} /> : null}
      {renewed !== null ? <InvitationLinkModal title="رابط جديد" email={renewed.member.email} link={renewed.link} expiresAt={renewed.expiresAt} onClose={() => setRenewed(null)} /> : null}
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
