import { NOUNS, countFigure } from '../lib/plural.ts'
import { DateText, DateTimeText, Money } from '../components/Value.tsx'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { getCompany, listCompanyAudit, listCompanyEvents, listCompanyMembers, updateCompany } from '../api/dashboard.ts'
import type { AdminCompanyEvent, AdminCompanyMember, AdminCompanyProfile, AdminCompanySubscription } from '../api/dashboard.ts'
import type { AdminSubscription } from '../api/subscriptions.ts'
import { ErrorPage } from '../components/ErrorPage.tsx'
import { DataTable, DayRulerCountdown, EmptyState, ErrorNote, Field, Figure, Loading, PageHeader, Pager, PlanName, Section, Status } from '../components/ui.tsx'
import type { Column } from '../components/ui.tsx'
import { LoadGate } from '../dashboard/parts.tsx'
import { ChangePlanModal, RenewModal } from '../dashboard/SubscriptionModals.tsx'
import { useLoad } from '../dashboard/useLoad.ts'
import { auditActionLabel } from '../lib/audit-labels.ts'
import { CONTACT_FIELDS, CONTACT_MAX, contactDraft, contactLabel, contactPatch, serverContactErrors, validateContact } from '../lib/company-profile.ts'
import type { ContactErrors, ContactField } from '../lib/company-profile.ts'
import { MISSING, activityLabel, can, healthReasons, healthStatus, nearestRenewal, remainingWords, subscriptionKind } from '../lib/dashboard.ts'
import { EMPTY, formatDate, formatNumber } from '../lib/format.ts'
import { errorMessage, memberStatusLabel, subscriptionStatusLabel, tenantRoleLabel, tenantStatusLabel } from '../lib/labels.ts'
import { SubscriptionActionModal } from '../subscriptions/SubscriptionActionModal.tsx'
import { TenantActionModal } from './TenantActionModal.tsx'
import type { TenantAction } from './TenantActionModal.tsx'

const NOTE_MAX = 2000

const eventLabel = (type: string | null | undefined): string => activityLabel(type, auditActionLabel)

const dateOr = (value: unknown): string => {
  const text = formatDate(value)
  return text === EMPTY ? MISSING : text
}

function subscriptionSubject(company: AdminCompanyProfile, subscription: AdminCompanySubscription): string {
  return `${company.name} — ${subscription.productName}`
}

type SubscriptionDialog = { kind: 'renew' | 'plan' | 'cancel' | 'extend'; subscription: AdminCompanySubscription }

/** اشتراك واحد: العدّاد ومسطرة الأيام، ثم الباقة والسعر والحالة، ثم الإجراءات نص. */
function SubscriptionBlock({
  subscription,
  manage,
  onAction,
}: {
  subscription: AdminCompanySubscription
  manage: boolean
  onAction: (kind: SubscriptionDialog['kind']) => void
}) {
  const renewal = subscription.renewal
  const state = renewal?.state
  const version = subscription.version
  const running = subscription.status === 'trialing' || subscription.status === 'active' || subscription.status === 'past_due'
  return (
    <article className="sub-block" data-subscription={subscription.id}>
      <header className="sub-block-head">
        <h3>{subscription.productName}</h3>
        <Status kind={subscriptionKind(subscription.status)}>{subscriptionStatusLabel[subscription.status] ?? MISSING}</Status>
      </header>
      <div className="sub-block-body">
        <DayRulerCountdown
          daysRemaining={renewal?.daysRemaining}
          status={state === 'canceled' ? 'cancelled' : null}
          endLabel={formatDate(renewal?.endsAt)}
          size="sm"
        />
        <dl className="facts">
          <div>
            <dt>الباقة</dt>
            <dd>
              <PlanName code={subscription.planCode} />
            </dd>
          </div>
          <div>
            <dt>السعر</dt>
            <dd>{version === null || version === undefined ? MISSING : <Money minor={version.priceMinor} currency={version.currency} period={version.billingPeriod} missing={MISSING} />}</dd>
          </div>
          <div>
            <dt>النوع</dt>
            <dd>{subscription.status === 'trialing' ? 'تجربة' : 'مدفوع'}</dd>
          </div>
          <div>
            <dt>الوصول للنظام</dt>
            <dd>{subscription.entitled === true ? 'مفتوح' : subscription.entitled === false ? 'مقفول' : MISSING}</dd>
          </div>
          <div>
            <dt>بدأ</dt>
            <dd>
              <DateText value={subscription.createdAt} missing={MISSING} />
            </dd>
          </div>
        </dl>
      </div>
      {manage ? (
        <div className="sub-block-actions">
          <button type="button" className="btn btn-small btn-primary" onClick={() => onAction('renew')}>
            تجديد
          </button>
          {running ? (
            <button type="button" className="btn-link" onClick={() => onAction('plan')}>
              تغيير الباقة
            </button>
          ) : null}
          {subscription.status === 'trialing' ? (
            <button type="button" className="btn-link" onClick={() => onAction('extend')}>
              تمديد التجربة
            </button>
          ) : null}
          {running ? (
            <button type="button" className="btn-link btn-link-danger" onClick={() => onAction('cancel')}>
              إلغاء الاشتراك
            </button>
          ) : null}
        </div>
      ) : null}
    </article>
  )
}

/** بيانات التواصل: قائمة حقائق، وبتتحوّل لنموذج للي عنده صلاحية التعديل. الفاضي بيمسح القيمة. */
function ContactSection({ company, manage, onSaved }: { company: AdminCompanyProfile; manage: boolean; onSaved: (next: AdminCompanyProfile) => void }) {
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
function StaffNoteSection({ company, manage, onSaved }: { company: AdminCompanyProfile; manage: boolean; onSaved: (next: AdminCompanyProfile) => void }) {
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

/** صفحات بمؤشر (keyset): بنحتفظ بمؤشرات الصفحات اللي فاتت عشان «السابق» يرجع من غير عدّ. */
function useCursorPages() {
  const [trail, setTrail] = useState<Array<string | null>>([null])
  const cursor = trail.at(-1) ?? null
  return {
    cursor,
    index: trail.length - 1,
    next: (nextCursor: string) => setTrail([...trail, nextCursor]),
    previous: trail.length > 1 ? () => setTrail(trail.slice(0, -1)) : undefined,
  }
}

function MembersSection({ companyId }: { companyId: string }) {
  const pages = useCursorPages()
  const { state, retry, refreshing } = useLoad(`${companyId}|${pages.cursor ?? ''}`, () => listCompanyMembers(companyId, pages.cursor))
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
  ]
  return (
    <Section label="الأعضاء" note="مستخدمو الشركة وأدوارهم. التعديل عليهم من حساب الشركة نفسها.">
      <LoadGate state={state} retry={retry}>
        {(page) =>
          page.items.length === 0 && pages.index === 0 ? (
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
                  }
                }}
              />
              {pages.previous === undefined && page.nextCursor === null ? null : (
                <Pager onPrevious={pages.previous} onNext={page.nextCursor === null ? undefined : () => pages.next(page.nextCursor ?? '')} busy={refreshing} label="التنقل بين صفحات الأعضاء" />
              )}
            </>
          )
        }
      </LoadGate>
    </Section>
  )
}

function TimelineSection({ companyId, version, productNames }: { companyId: string; version: number; productNames: Readonly<Record<string, string>> }) {
  const pages = useCursorPages()
  const { state, retry, refreshing } = useLoad(`${companyId}|${version}|${pages.cursor ?? ''}`, () => listCompanyEvents(companyId, pages.cursor))
  return (
    <Section label="سجل الاشتراكات" note="كل تغيير حصل على اشتراكات الشركة، الأحدث أولاً.">
      <LoadGate state={state} retry={retry}>
        {(page) =>
          page.items.length === 0 && pages.index === 0 ? (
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
                <Pager onPrevious={pages.previous} onNext={page.nextCursor === null ? undefined : () => pages.next(page.nextCursor ?? '')} busy={refreshing} label="التنقل في سجل الاشتراكات" />
              )}
            </>
          )
        }
      </LoadGate>
    </Section>
  )
}

function AuditSection({ companyId, version }: { companyId: string; version: number }) {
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
                <a className="text-link" href="#/audit">
                  سجل التدقيق الكامل
                </a>
              </div>
            </>
          )
        }
      </LoadGate>
    </Section>
  )
}

function Profile({ company, role, onChanged, onReplace }: { company: AdminCompanyProfile; role: string; onChanged: () => void; onReplace: (next: AdminCompanyProfile) => void }) {
  const [dialog, setDialog] = useState<SubscriptionDialog | null>(null)
  const [tenantAction, setTenantAction] = useState<TenantAction | null>(null)
  const [version, setVersion] = useState(0)
  const manageTenant = can(role, 'tenants:manage')
  const manageSubscriptions = can(role, 'subscriptions:manage')

  const subscriptions = company.subscriptions ?? []
  const nearest = nearestRenewal(subscriptions)
  const days = nearest?.renewal.daysRemaining
  const health = healthStatus(company.health?.level)
  const reasons = healthReasons(company.health?.reasons)
  const seats = company.seats
  const members = company.members

  function changed() {
    setVersion((value) => value + 1)
    onChanged()
  }

  const asAdminSubscription = (subscription: AdminCompanySubscription): AdminSubscription => ({
    id: subscription.id,
    tenantId: company.id,
    tenantName: company.name,
    productCode: subscription.productCode,
    planCode: subscription.planCode,
    status: subscription.status,
    entitled: subscription.entitled,
    trialEndsAt: subscription.trialEndsAt,
    currentPeriodEnd: subscription.currentPeriodEnd,
    canceledAt: subscription.canceledAt,
    createdAt: subscription.createdAt,
    renewal: subscription.renewal,
  })

  return (
    <>
      <PageHeader
        title={company.name}
        text={`${tenantStatusLabel[company.status] ?? MISSING} · اتسجّلت ${dateOr(company.createdAt)}${company.status === 'closed' && company.closedAt !== null ? ` · اتقفلت ${dateOr(company.closedAt)}` : ''}`}
        figure={
          typeof days === 'number' && Number.isFinite(days)
            ? days === 0
              ? { value: 'النهارده', words: true, label: 'أقرب تجديد' }
              : { ...countFigure(Math.abs(days), NOUNS.day), label: days < 0 ? 'متأخر عن التجديد' : 'باقي على أقرب تجديد' }
            : { value: null, label: 'أقرب تجديد' }
        }
      >
        <a className="btn" href="#/tenants">
          كل الشركات
        </a>
        {manageTenant && company.status === 'active' ? (
          <button type="button" className="btn btn-danger-outline" onClick={() => setTenantAction('suspend')}>
            تعليق الشركة
          </button>
        ) : null}
        {manageTenant && company.status === 'suspended' ? (
          <button type="button" className="btn" onClick={() => setTenantAction('reactivate')}>
            إعادة تفعيل الشركة
          </button>
        ) : null}
      </PageHeader>

      <Section label="الحالة" note="حالة الشركة وصحة حسابها، بالأسباب.">
        <div className="profile-state">
          <div className="profile-health" data-health={company.health?.level}>
            <p className="profile-health-word">
              <Status kind={health.kind}>{health.word}</Status>
            </p>
            {reasons.length === 0 ? (
              <p className="profile-health-none">{company.health?.level === 'good' ? 'مفيش ملاحظات على الحساب.' : 'مفيش أسباب مسجّلة.'}</p>
            ) : (
              <ul className="reasons">
                {reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            )}
          </div>
          <div className="kpi-grid kpi-grid-3">
            <Figure
              size="sm"
              label="المقاعد المستخدمة"
              value={seats?.used}
              unit={typeof seats?.limit === 'number' ? `من ${formatNumber(seats.limit)}` : undefined}
              note={typeof seats?.limit === 'number' ? undefined : 'من غير حد أقصى'}
            />
            <Figure
              size="sm"
              label="الأعضاء"
              value={members?.total}
              note={members === undefined || members === null ? undefined : `${formatNumber(members.active)} نشط · ${formatNumber(members.invited)} مدعو · ${formatNumber(members.disabled)} معطّل`}
            />
            <div className="figure figure-sm">
              <span className="figure-label">آخر دخول لعضو</span>
              {/* نفس سطر الأرقام اللي جنبه: عنصر بارتفاع الرقم ومن غير عرض بيثبّت خط القاعدة، فالتلات قيم على سطر واحد. */}
              <span className="figure-line">
                <span className="figure-value figure-strut" aria-hidden="true">
                  {'\u200b'}
                </span>
                <span className="profile-last-seen"><DateTimeText value={company.lastMemberActivityAt} missing="مفيش دخول قريب" /></span>
              </span>
            </div>
          </div>
        </div>
      </Section>

      <Section label="الاشتراكات" note="كل نظام الشركة مشتركة فيه، وباقي كام يوم على تجديده.">
        {subscriptions.length === 0 ? (
          <EmptyState title="الشركة ما عندهاش أي اشتراك." text="الاشتراك بيبدأ لما الشركة تبدأ تجربة من حسابها." />
        ) : (
          <div className="sub-blocks">
            {subscriptions.map((subscription) => (
              <SubscriptionBlock key={subscription.id} subscription={subscription} manage={manageSubscriptions} onAction={(kind) => setDialog({ kind, subscription })} />
            ))}
          </div>
        )}
      </Section>

      <ContactSection company={company} manage={manageTenant} onSaved={onReplace} />
      <StaffNoteSection company={company} manage={manageTenant} onSaved={onReplace} />
      {can(role, 'users:read') ? <MembersSection companyId={company.id} /> : null}
      <TimelineSection companyId={company.id} version={version} productNames={Object.fromEntries((company.subscriptions ?? []).map((item) => [item.productCode, item.productName]))} />
      {can(role, 'audit:read') ? <AuditSection companyId={company.id} version={version} /> : null}

      {dialog?.kind === 'renew' ? (
        <RenewModal
          subscriptionId={dialog.subscription.id}
          subject={subscriptionSubject(company, dialog.subscription)}
          endLabel={dialog.subscription.renewal?.endsAt === null || dialog.subscription.renewal?.endsAt === undefined ? null : `${dateOr(dialog.subscription.renewal.endsAt)} (${remainingWords(dialog.subscription.renewal)})`}
          expectedPeriodEnd={dialog.subscription.currentPeriodEnd ?? null}
          current={{ status: dialog.subscription.status, periodEnd: dialog.subscription.currentPeriodEnd }}
          price={dialog.subscription.version}
          onDone={changed}
          onStale={changed}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === 'plan' ? (
        <ChangePlanModal
          subscriptionId={dialog.subscription.id}
          subject={subscriptionSubject(company, dialog.subscription)}
          productCode={dialog.subscription.productCode}
          currentPlanCode={dialog.subscription.planCode}
          onDone={changed}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === 'cancel' || dialog?.kind === 'extend' ? (
        <SubscriptionActionModal action={dialog.kind} subscription={asAdminSubscription(dialog.subscription)} onDone={changed} onClose={() => setDialog(null)} />
      ) : null}
      {tenantAction === null ? null : <TenantActionModal action={tenantAction} tenant={company} onDone={changed} onClose={() => setTenantAction(null)} />}
    </>
  )
}

/**
 * ملف الشركة لموظفي المنصة (`#/company?id=`): الحالة والصحة بأسبابها، الاشتراكات بعدّاد التجديد وإجراءاته،
 * بيانات التواصل، الملاحظة الداخلية، الأعضاء، سجل الاشتراكات وآخر نشاط. كل حقل اختياري ممكن يكون null.
 */
export function CompanyProfilePage({ id, role }: { id: string | null; role: string }) {
  const { state, reload, retry } = useLoad(id ?? '', async () => (id === null ? null : getCompany(id)))
  const [replaced, setReplaced] = useState<AdminCompanyProfile | null>(null)

  if (id === null) {
    return (
      <ErrorPage kind="not-found" message="رابط ملف الشركة ناقص أو غير صحيح.">
        <a className="btn btn-primary" href="#/tenants">
          كل الشركات
        </a>
      </ErrorPage>
    )
  }
  if (state.status === 'loading') return <Loading shape="cards" label="جاري تحميل ملف الشركة…" />
  if (state.status === 'error' || state.data === null) {
    return (
      <>
        <PageHeader title="ملف الشركة" />
        <Section wide>
          <div className="load-error">
            <ErrorNote message={state.status === 'error' ? state.message : 'الشركة مش موجودة.'} />
            <div className="form-actions">
              <button type="button" className="btn btn-small" onClick={retry}>
                إعادة المحاولة
              </button>
              <a className="btn btn-small" href="#/tenants">
                كل الشركات
              </a>
            </div>
          </div>
        </Section>
      </>
    )
  }
  // رد التعديل (PATCH) بيرجّع الملف كله، فبنعرضه فوراً لحد ما القراءة الجاية توصل.
  const company = replaced !== null && replaced.id === state.data.id ? replaced : state.data
  return (
    <Profile
      key={company.id}
      company={company}
      role={role}
      onChanged={() => {
        setReplaced(null)
        void reload()
      }}
      onReplace={setReplaced}
    />
  )
}
