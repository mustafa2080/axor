// أقسام ملف الشركة (`CompanyProfilePage.tsx`): التواصل، الملاحظة الداخلية، الأعضاء، سجل الاشتراكات، وآخر نشاط.
import { DateTimeText } from '../components/Value.tsx'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { listCompanyAudit, listCompanyEvents, listCompanyMembers, updateCompany } from '../api/dashboard.ts'
import type { AdminCompanyEvent, AdminCompanyMember, AdminCompanyProfile } from '../api/dashboard.ts'
import { DataTable, EmptyState, ErrorNote, Field, Pager, Section, Status } from '../components/ui.tsx'
import type { Column } from '../components/ui.tsx'
import { LoadGate } from '../dashboard/parts.tsx'
import { useLoad } from '../dashboard/useLoad.ts'
import { auditActionLabel } from '../lib/audit-labels.ts'
import { CONTACT_FIELDS, CONTACT_MAX, contactDraft, contactLabel, contactPatch, serverContactErrors, validateContact } from '../lib/company-profile.ts'
import type { ContactErrors, ContactField } from '../lib/company-profile.ts'
import { MISSING, activityLabel } from '../lib/dashboard.ts'
import { errorMessage, memberStatusLabel, subscriptionStatusLabel, tenantRoleLabel } from '../lib/labels.ts'
import { renewOwnerInvitation } from '../api/tenants.ts'
import { InvitationLinkModal } from '../company/InviteMember.tsx'
import { invitationError } from '../lib/support.ts'
import { useSubmit } from '../lib/useSubmit.ts'
import { useCursorTrail } from '../lib/useCursorTrail.ts'

const NOTE_MAX = 2000

const eventLabel = (type: string | null | undefined): string => activityLabel(type, auditActionLabel)

/** بيانات التواصل: قائمة حقائق، وبتتحوّل لنموذج للي عنده صلاحية التعديل. الفاضي بيمسح القيمة. */
export function ContactSection({ company, manage, onSaved }: { company: AdminCompanyProfile; manage: boolean; onSaved: (next: AdminCompanyProfile) => void }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(() => contactDraft(company.contact))
  const [errors, setErrors] = useState<ContactErrors>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function open() {
    setDraft(contactDraft(company.contact))
    setErrors({})
    setError(null)
    setEditing(true)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const found = validateContact(draft)
    setErrors(found)
    setError(null)
    if (Object.keys(found).length > 0) return
    const patch = contactPatch(company.contact, draft)
    if (patch === null) {
      setEditing(false)
      return
    }
    setBusy(true)
    try {
      onSaved(await updateCompany(company.id, patch))
      setEditing(false)
    } catch (caught) {
      const fields = serverContactErrors(caught)
      if (fields === null) setError(errorMessage(caught, 'tenant'))
      else setErrors(fields)
    } finally {
      setBusy(false)
    }
  }

  const input = (field: ContactField) => (
    <Field key={field} label={contactLabel[field]} error={errors[field] ?? null}>
      <input
        id={`contact-${field}`}
        className={field === 'email' || field === 'phone' ? 'ltr' : undefined}
        type={field === 'email' ? 'email' : field === 'phone' ? 'tel' : 'text'}
        value={draft[field]}
        maxLength={CONTACT_MAX[field]}
        onChange={(event) => setDraft({ ...draft, [field]: event.target.value })}
      />
    </Field>
  )

  return (
    <Section label="بيانات التواصل" note="اللي الشركة كتبته في ملفها، أو اللي موظف المنصة سجّله.">
      {editing ? (
        <form noValidate className="form" onSubmit={(event) => void submit(event)}>
          {CONTACT_FIELDS.map(input)}
          <p className="field-hint">سيب الحقل فاضي عشان تمسح قيمته.</p>
          <ErrorNote message={error} />
          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy}>
              {busy ? 'جاري الحفظ…' : 'حفظ بيانات التواصل'}
            </button>
            <button type="button" className="btn" onClick={() => setEditing(false)} disabled={busy}>
              إلغاء
            </button>
          </div>
        </form>
      ) : (
        <>
          <dl className="facts" data-contact>
            {CONTACT_FIELDS.map((field) => {
              const value = company.contact?.[field]
              const missing = typeof value !== 'string' || value.trim() === ''
              return (
                <div key={field}>
                  <dt>{contactLabel[field]}</dt>
                  <dd className={missing ? 'fact-missing' : field === 'email' || field === 'phone' ? 'ltr' : undefined} data-field={field}>
                    {missing ? MISSING : value}
                  </dd>
                </div>
              )
            })}
          </dl>
          {manage ? (
            <div className="section-actions">
              <button type="button" className="btn btn-small" onClick={open}>
                تعديل بيانات التواصل
              </button>
            </div>
          ) : null}
        </>
      )}
    </Section>
  )
}

/** الملاحظة الداخلية: للموظفين بس. بتتعرض بشريط جانبي وكلمة «داخلي» عشان ما تتلخبطش مع بيانات الشركة. */
export function StaffNoteSection({ company, manage, onSaved }: { company: AdminCompanyProfile; manage: boolean; onSaved: (next: AdminCompanyProfile) => void }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const note = typeof company.staffNote === 'string' && company.staffNote.trim() !== '' ? company.staffNote : null

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const next = text.trim()
    if ([...next].length > NOTE_MAX) {
      setError(`الملاحظة أقصاها ${NOTE_MAX} حرف.`)
      return
    }
    if (next === (note ?? '').trim()) {
      setEditing(false)
      return
    }
    setBusy(true)
    setError(null)
    try {
      onSaved(await updateCompany(company.id, { staffNote: next === '' ? null : next }))
      setEditing(false)
    } catch (caught) {
      setError(errorMessage(caught, 'tenant'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section label="ملاحظة داخلية" note="لموظفي المنصة بس. الشركة ما بتشوفهاش.">
      {editing ? (
        <form noValidate className="form" onSubmit={(event) => void submit(event)}>
          <Field label="الملاحظة" hint={`لحد ${NOTE_MAX} حرف. سيبها فاضية عشان تمسحها.`}>
            <textarea id="staff-note" rows={5} value={text} maxLength={NOTE_MAX} onChange={(event) => setText(event.target.value)} />
          </Field>
          <ErrorNote message={error} />
          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy}>
              {busy ? 'جاري الحفظ…' : 'حفظ الملاحظة'}
            </button>
            <button type="button" className="btn" onClick={() => setEditing(false)} disabled={busy}>
              إلغاء
            </button>
          </div>
        </form>
      ) : (
        <>
          {note === null ? <p className="fact-missing">مفيش ملاحظة مسجّلة.</p> : <p className="staff-note">{note}</p>}
          {manage ? (
            <div className="section-actions">
              <button
                type="button"
                className="btn btn-small"
                onClick={() => {
                  setText(note ?? '')
                  setError(null)
                  setEditing(true)
                }}
              >
                {note === null ? 'إضافة ملاحظة' : 'تعديل الملاحظة'}
              </button>
            </div>
          ) : null}
        </>
      )}
    </Section>
  )
}

export function MembersSection({ companyId, manage }: { companyId: string; manage: boolean }) {
  const pages = useCursorTrail()
  const { state, retry, refreshing } = useLoad(`${companyId}|${pages.cursor ?? ''}`, () => listCompanyMembers(companyId, pages.cursor))
  const { busy, error, run } = useSubmit({ explain: invitationError })
  const [link, setLink] = useState<{ email: string; link: string; expiresAt: string } | null>(null)
  // صاحب الشركة اللي لسه ما قبلش الدعوة: مفيش حد جوه الشركة يبعتله رابط، فالمنصة هي اللي بتجدّده (ADR-0066).
  // شركة ليها مالك دخل خلاص بتجدّد دعواتها بنفسها (الخادم بيرفض 409).
  const ownerInside = state.status === 'ready' && state.data.items.some((member) => member.role === 'owner' && member.status === 'active')
  const ownerLink = (member: AdminCompanyMember) =>
    manage && !ownerInside && member.status === 'invited' && member.role === 'owner' ? (
      <button type="button" className="btn-link" disabled={busy} onClick={() => void run(async () => setLink({ email: member.email, ...(await renewOwnerInvitation(companyId)) }))}>
        رابط جديد لصاحب الشركة
      </button>
    ) : null
  const columns: Column<AdminCompanyMember>[] = [
    {
      key: 'member',
      header: 'العضو',
      cell: (member) => (
        <span className="cell-stack">
          <span className="cell-main">{typeof member.fullName === 'string' && member.fullName.trim() !== '' ? member.fullName : <span className="ltr">{member.email}</span>}</span>
          {typeof member.fullName === 'string' && member.fullName.trim() !== '' ? <span className="cell-sub ltr">{member.email}</span> : null}
        </span>
      ),
    },
    { key: 'role', header: 'الدور', cell: (member) => tenantRoleLabel[member.role] ?? MISSING },
    {
      key: 'status',
      header: 'الحالة',
      cell: (member) => (
        <Status kind={member.status === 'active' ? 'active' : member.status === 'invited' ? 'pending' : 'ended'}>{memberStatusLabel[member.status] ?? MISSING}</Status>
      ),
    },
    { key: 'seen', header: 'آخر دخول', cell: (member) => <DateTimeText value={member.lastSeenAt} missing="ما دخلش قريب" /> },
    ...(manage ? [{ key: 'actions', header: 'إجراءات', actions: true, cell: ownerLink }] : []),
  ]
  return (
    <Section label="الأعضاء" note="مستخدمو الشركة وأدوارهم. التعديل عليهم من حساب الشركة نفسها.">
      <LoadGate state={state} retry={retry}>
        {(page) =>
          page.items.length === 0 && pages.isFirst ? (
            <EmptyState title="الشركة ما فيهاش أعضاء." />
          ) : (
            <>
              <DataTable
                caption="الأعضاء"
                columns={columns}
                rows={page.items}
                rowKey={(member) => member.id}
                compact={(member) => {
                  const named = typeof member.fullName === 'string' && member.fullName.trim() !== ''
                  return {
                    title: named ? member.fullName : <span className="ltr">{member.email}</span>,
                    aside: <Status kind={member.status === 'active' ? 'active' : member.status === 'invited' ? 'pending' : 'ended'}>{memberStatusLabel[member.status] ?? MISSING}</Status>,
                    // سطرين بس: الدور وآخر دخول. البريد بيظهر كعنوان لو العضو من غير اسم.
                    meta: [tenantRoleLabel[member.role] ?? MISSING, <DateTimeText key="seen" value={member.lastSeenAt} missing="ما دخلش قريب" />],
                    actions: ownerLink(member),
                  }
                }}
              />
              {pages.previous === undefined && page.nextCursor === null ? null : (
                <Pager onPrevious={pages.previous} onNext={pages.next(page.nextCursor)} busy={refreshing} label="التنقل بين صفحات الأعضاء" />
              )}
            </>
          )
        }
      </LoadGate>
      <ErrorNote message={error} />
      {link === null ? null : <InvitationLinkModal title="رابط جديد" {...link} onClose={() => setLink(null)} />}
    </Section>
  )
}

export function TimelineSection({ companyId, version, productNames }: { companyId: string; version: number; productNames: Readonly<Record<string, string>> }) {
  const pages = useCursorTrail()
  const { state, retry, refreshing } = useLoad(`${companyId}|${version}|${pages.cursor ?? ''}`, () => listCompanyEvents(companyId, pages.cursor))
  return (
    <Section label="سجل الاشتراكات" note="كل تغيير حصل على اشتراكات الشركة، الأحدث أولاً.">
      <LoadGate state={state} retry={retry}>
        {(page) =>
          page.items.length === 0 && pages.isFirst ? (
            <EmptyState title="مفيش أحداث اشتراك مسجّلة للشركة دي." />
          ) : (
            <>
              <ol className="timeline" data-timeline>
                {page.items.map((event: AdminCompanyEvent) => (
                  <li key={event.id} className="timeline-row">
                    <time className="timeline-when" dateTime={event.createdAt}>
                      <DateTimeText value={event.createdAt} missing={MISSING} />
                    </time>
                    <span className="timeline-what">
                      <strong>{eventLabel(event.type)}</strong>
                      <span className="timeline-code">{productNames[event.productCode] ?? event.productCode}</span>
                    </span>
                    <span className="timeline-detail">
                      {event.fromStatus === null || event.fromStatus === undefined || event.fromStatus === event.toStatus
                        ? (subscriptionStatusLabel[event.toStatus] ?? MISSING)
                        : `${subscriptionStatusLabel[event.fromStatus] ?? MISSING} ← ${subscriptionStatusLabel[event.toStatus] ?? MISSING}`}
                    </span>
                    <span className="timeline-who">
                      {typeof event.actorEmail === 'string' && event.actorEmail !== '' ? <span className="ltr">{event.actorEmail}</span> : 'النظام'}
                    </span>
                  </li>
                ))}
              </ol>
              {pages.previous === undefined && page.nextCursor === null ? null : (
                <Pager onPrevious={pages.previous} onNext={pages.next(page.nextCursor)} busy={refreshing} label="التنقل في سجل الاشتراكات" />
              )}
            </>
          )
        }
      </LoadGate>
    </Section>
  )
}

export function AuditSection({ companyId, version }: { companyId: string; version: number }) {
  const { state, retry } = useLoad(`${companyId}|${version}`, () => listCompanyAudit(companyId))
  return (
    <Section label="آخر نشاط" note="آخر 10 أحداث في سجل التدقيق تخص الشركة.">
      <LoadGate state={state} retry={retry}>
        {(entries) =>
          entries.length === 0 ? (
            <EmptyState title="مفيش أحداث في سجل التدقيق للشركة دي." />
          ) : (
            <>
              <ol className="timeline" data-audit>
                {entries.map((entry) => (
                  <li key={entry.id} className="timeline-row" data-action={entry.action}>
                    <time className="timeline-when" dateTime={entry.createdAt}>
                      <DateTimeText value={entry.createdAt} missing={MISSING} />
                    </time>
                    <span className="timeline-what">
                      <strong>{eventLabel(entry.action)}</strong>
                    </span>
                    <span className="timeline-who">
                      {typeof entry.actorEmail === 'string' && entry.actorEmail !== '' ? <span className="ltr">{entry.actorEmail}</span> : 'النظام'}
                    </span>
                  </li>
                ))}
              </ol>
              <div className="section-actions">
                <a className="text-link" href={`#/audit?company=${companyId}`}>
                  كل سجل الشركة في التدقيق
                </a>
              </div>
            </>
          )
        }
      </LoadGate>
    </Section>
  )
}
