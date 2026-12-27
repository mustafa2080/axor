import { DateText, DateTimeText, MailText } from '../components/Value.tsx'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { changePlatformUserRole, createPlatformUser, getPermissions, listPlatformUsers, resetPlatformUserMfa, setPlatformUserEnabled } from '../api/dashboard.ts'
import type { PlatformRole, PlatformUser } from '../api/dashboard.ts'
import { DataTable, EmptyState, ErrorNote, Field, Modal, PageHeader, Section, Select, Status, TableCaption } from '../components/ui.tsx'
import type { Column } from '../components/ui.tsx'
import { MISSING, PLATFORM_ROLES, can, permissionLabel, permissionRows, staffError } from '../lib/dashboard.ts'
import { memberStatusLabel, platformRoleLabel } from '../lib/labels.ts'
import { LoadGate } from './parts.tsx'
import { useLoad } from './useLoad.ts'

type Dialog = { kind: 'create' } | { kind: 'role' | 'disable' | 'enable' | 'mfa'; user: PlatformUser }

const TITLES: Record<Dialog['kind'], string> = {
  create: 'مستخدم منصة جديد',
  role: 'تغيير الدور',
  disable: 'تعطيل مستخدم',
  enable: 'إعادة تفعيل مستخدم',
  mfa: 'إلغاء التحقق بخطوتين',
}
const CONFIRM: Record<Dialog['kind'], string> = {
  create: 'إنشاء المستخدم',
  role: 'تأكيد تغيير الدور',
  disable: 'تأكيد التعطيل',
  enable: 'تأكيد التفعيل',
  mfa: 'تأكيد الإلغاء',
}

const displayName = (user: PlatformUser): string => (typeof user.fullName === 'string' && user.fullName.trim() !== '' ? user.fullName : user.email)

/**
 * نافذة واحدة لعمليات مستخدمي المنصة. كلها للمالك بس وكلها بتطلب كلمة سره تاني (step-up، ADR-0048)؛ كلمة
 * السر بتتمسح من الحالة أول ما النافذة تتقفل. حماية «آخر مالك» و«ما تغيّرش نفسك» بيفرضها الخادم، وهنا بتتعرض
 * رسالة عربي واضحة.
 */
function StaffModal({ dialog, onDone, onClose }: { dialog: Dialog; onDone: () => void; onClose: () => void }) {
  const [email, setEmail] = useState('')
  const [fullName, setFullName] = useState('')
  const [role, setRole] = useState<PlatformRole>(dialog.kind === 'role' ? dialog.user.role : 'support')
  const [password, setPassword] = useState('')
  const [current, setCurrent] = useState('')
  const [fieldError, setFieldError] = useState<{ field: 'currentPassword' | 'password' | 'email'; message: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function close() {
    setPassword('')
    setCurrent('')
    onClose()
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setError(null)
    setFieldError(null)
    if (dialog.kind === 'create') {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        setFieldError({ field: 'email', message: 'اكتب بريد إلكتروني صحيح.' })
        return
      }
      if (password.length < 12) {
        setFieldError({ field: 'password', message: 'كلمة السر قصيرة (12 حرف على الأقل).' })
        return
      }
    }
    if (dialog.kind === 'role' && role === dialog.user.role) {
      setError('اختار دور مختلف عن الدور الحالي.')
      return
    }
    if (current === '') {
      setFieldError({ field: 'currentPassword', message: 'اكتب كلمة السر بتاعتك.' })
      document.getElementById('staff-current-password')?.focus()
      return
    }
    setBusy(true)
    try {
      if (dialog.kind === 'create') {
        await createPlatformUser({ email: email.trim(), fullName: fullName.trim() === '' ? null : fullName.trim(), role, password, currentPassword: current })
      } else if (dialog.kind === 'role') {
        await changePlatformUserRole(dialog.user.id, role, current)
      } else if (dialog.kind === 'mfa') {
        await resetPlatformUserMfa(dialog.user.id, current)
      } else {
        await setPlatformUserEnabled(dialog.user.id, dialog.kind === 'enable', current)
      }
      onDone()
      close()
    } catch (caught) {
      const failure = staffError(caught)
      if (failure.field === null) setError(failure.message)
      else setFieldError({ field: failure.field, message: failure.message })
      if (failure.field === 'currentPassword') {
        setCurrent('')
        document.getElementById('staff-current-password')?.focus()
      }
    } finally {
      setBusy(false)
    }
  }

  const errorFor = (field: 'currentPassword' | 'password' | 'email') => (fieldError?.field === field ? fieldError.message : null)
  const roleSelect = (
    <Field label="الدور" hint="المالك: كل شيء. المدير: كل شيء ما عدا مستخدمي المنصة. الدعم: قراءة فقط.">
      <Select id="staff-role" value={role} onChange={(event) => setRole(PLATFORM_ROLES.find((item) => item === event.target.value) ?? 'support')}>
        {PLATFORM_ROLES.map((item) => (
          <option key={item} value={item}>
            {platformRoleLabel[item]}
          </option>
        ))}
      </Select>
    </Field>
  )

  return (
    <Modal title={TITLES[dialog.kind]} onClose={close}>
      <form noValidate onSubmit={(event) => void submit(event)} className="form">
        {dialog.kind === 'create' ? (
          <>
            <Field label="البريد الإلكتروني" error={errorFor('email')}>
              <input id="staff-email" className="ltr" type="email" autoComplete="off" value={email} maxLength={320} onChange={(event) => setEmail(event.target.value)} />
            </Field>
            <Field label="الاسم (اختياري)">
              <input id="staff-name" type="text" autoComplete="off" value={fullName} maxLength={120} onChange={(event) => setFullName(event.target.value)} />
            </Field>
            {roleSelect}
            <Field label="كلمة السر الأولى" hint="12 حرف على الأقل. بلّغها للمستخدم، ويغيّرها من «حسابي» بعد أول دخول." error={errorFor('password')}>
              <input id="staff-password" type="password" autoComplete="new-password" value={password} maxLength={128} onChange={(event) => setPassword(event.target.value)} />
            </Field>
          </>
        ) : (
          <p className="modal-subject">
            {displayName(dialog.user)}
            {displayName(dialog.user) === dialog.user.email ? null : <span className="cell-sub ltr"> {dialog.user.email}</span>}
          </p>
        )}
        {dialog.kind === 'role' ? roleSelect : null}
        {dialog.kind === 'disable' ? <p className="notice notice-warn">التعطيل بيخرّج المستخدم من كل أجهزته فوراً وبيمنعه من الدخول لحد ما يتفعّل تاني.</p> : null}
        {dialog.kind === 'enable' ? <p className="notice">المستخدم هيقدر يدخل تاني بنفس دوره.</p> : null}
        {dialog.kind === 'mfa' ? (
          <p className="notice notice-warn">لحد ضيّع تليفونه وأكواد الاسترجاع. اتأكد الأول إنه هو فعلاً اللي بيطلب. هيخرج من كل أجهزته، وهيربط تطبيق جديد أول ما يدخل بكلمة سره.</p>
        ) : null}
        <Field label="كلمة السر بتاعتك للتأكيد" error={errorFor('currentPassword')}>
          <input id="staff-current-password" type="password" autoComplete="current-password" value={current} onChange={(event) => setCurrent(event.target.value)} />
        </Field>
        <ErrorNote message={error} />
        <div className="modal-actions">
          <button type="submit" className={dialog.kind === 'disable' || dialog.kind === 'mfa' ? 'btn btn-danger' : 'btn btn-primary'} disabled={busy} aria-busy={busy}>
            {busy ? 'جاري التنفيذ…' : CONFIRM[dialog.kind]}
          </button>
          <button type="button" className="btn" onClick={close} disabled={busy}>
            إلغاء
          </button>
        </div>
      </form>
    </Modal>
  )
}

function StaffList({ selfId }: { selfId: string }) {
  const { state, retry, reload } = useLoad('staff', listPlatformUsers)
  const [dialog, setDialog] = useState<Dialog | null>(null)

  const columns: Column<PlatformUser>[] = [
    {
      key: 'user',
      header: 'المستخدم',
      cell: (user) => (
        <span className="cell-stack">
          <span className="cell-main">
            {displayName(user) === user.email ? <span className="ltr"><MailText value={user.email} /></span> : displayName(user)}
            {user.id === selfId ? <span className="cell-sub"> (أنت)</span> : null}
          </span>
          {displayName(user) === user.email ? null : <span className="cell-sub ltr"><MailText value={user.email} /></span>}
        </span>
      ),
    },
    { key: 'role', header: 'الدور', cell: (user) => platformRoleLabel[user.role] ?? MISSING },
    {
      key: 'status',
      header: 'الحالة',
      cell: (user) => <Status kind={user.status === 'active' ? 'active' : user.status === 'invited' ? 'pending' : 'ended'}>{memberStatusLabel[user.status] ?? MISSING}</Status>,
    },
    {
      key: 'seen',
      header: 'آخر دخول',
      cell: (user) => {
        return <DateTimeText value={user.lastSeenAt} missing="ما دخلش قريب" />
      },
    },
    { key: 'created', header: 'اتضاف', cell: (user) => <DateText value={user.createdAt} /> },
    {
      key: 'actions',
      header: 'إجراءات',
      actions: true,
      cell: (user) =>
        user.id === selfId ? null : (
          <>
            <button type="button" className="btn-link" onClick={() => setDialog({ kind: 'role', user })}>
              تغيير الدور
            </button>
            {user.mfaEnabled ? (
              <button type="button" className="btn-link" onClick={() => setDialog({ kind: 'mfa', user })}>
                إلغاء التحقق بخطوتين
              </button>
            ) : null}
            {user.status === 'disabled' ? (
              <button type="button" className="btn-link" onClick={() => setDialog({ kind: 'enable', user })}>
                تفعيل
              </button>
            ) : (
              <button type="button" className="btn-link btn-link-danger" onClick={() => setDialog({ kind: 'disable', user })}>
                تعطيل
              </button>
            )}
          </>
        ),
    },
  ]

  return (
    <Section label="المستخدمون" note="موظفو المنصة وأدوارهم. كل تغيير بيطلب كلمة سرك وبيتسجّل في سجل التدقيق.">
      <div className="section-actions section-actions-top">
        <button type="button" className="btn btn-primary" onClick={() => setDialog({ kind: 'create' })}>
          مستخدم جديد
        </button>
      </div>
      <LoadGate state={state} retry={retry}>
        {(users) =>
          users.length === 0 ? <EmptyState title="مفيش مستخدمين للمنصة." /> : <DataTable caption="مستخدمو المنصة" count={users.length} columns={columns} rows={users} rowKey={(user) => user.id} />
        }
      </LoadGate>
      {dialog === null ? null : <StaffModal dialog={dialog} onDone={() => void reload()} onClose={() => setDialog(null)} />}
    </Section>
  )
}

/** جدول الصلاحيات الحقيقي من الخادم (GET /admin/permissions): قراءة فقط. الأدوار ثابتة في الكود. */
export function PermissionMatrixSection() {
  const { state, retry } = useLoad('permissions', getPermissions)
  return (
    <Section label="الصلاحيات" note="الأدوار ثابتة: مش بتتعدّل من هنا.">
      <LoadGate state={state} retry={retry}>
        {(matrix) => {
          const rows = permissionRows(matrix?.platform)
          return rows.length === 0 ? (
            <EmptyState title="مفيش صلاحيات معروضة." />
          ) : (
            <div className="table-wrap">
              <p className="key" aria-hidden="true">
                <span className="status status-active status-mark" /> مسموح
                <span className="fact-missing">—</span> مش مسموح
              </p>
              <table className="table table-medium matrix" data-permission-matrix>
                <TableCaption label="صلاحيات أدوار المنصة" count={rows.length} />
                <thead>
                  <tr>
                    <th scope="col">الصلاحية</th>
                    {PLATFORM_ROLES.map((role) => (
                      <th key={role} scope="col">
                        {platformRoleLabel[role]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const label = permissionLabel(row.permission)
                    return (
                      <tr key={row.permission} data-permission={row.permission}>
                        <th scope="row">{label.translated ? label.text : <span className="ltr">{label.text}</span>}</th>
                        {PLATFORM_ROLES.map((role) => (
                          <td key={role} data-role={role} data-allowed={row.roles[role] ? 'true' : 'false'}>
                            {row.roles[role] ? (
                              <span className="status status-active status-mark">
                                <span className="sr-only">مسموح</span>
                              </span>
                            ) : (
                              <>
                                <span aria-hidden="true" className="fact-missing">
                                  —
                                </span>
                                <span className="sr-only">غير مسموح</span>
                              </>
                            )}
                          </td>
                        ))}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )
        }}
      </LoadGate>
    </Section>
  )
}

/** مستخدمو المنصة والصلاحيات. القائمة والإدارة للمالك بس (الخادم بيرفض غيره)؛ جدول الصلاحيات لكل الموظفين. */
export function StaffPage({ role, selfId }: { role: string; selfId: string }) {
  const owner = can(role, 'staff:manage')
  return (
    <>
      <PageHeader title="مستخدمو المنصة" text="مين من فريق المنصة يقدر يدخل اللوحة، وبأي دور." />
      {owner ? (
        <StaffList selfId={selfId} />
      ) : (
        <Section label="المستخدمون">
          <p className="notice">قائمة مستخدمي المنصة وإدارتهم لمالك المنصة بس. دورك: {platformRoleLabel[role] ?? MISSING}.</p>
        </Section>
      )}
      <PermissionMatrixSection />
    </>
  )
}
