import { NOUNS, countFigure } from '../lib/plural.ts'
import { DateText, DateTimeText, Money } from '../components/Value.tsx'
import { useState } from 'react'
import { getCompany } from '../api/dashboard.ts'
import type { AdminCompanyProfile, AdminCompanySubscription } from '../api/dashboard.ts'
import type { AdminSubscription } from '../api/subscriptions.ts'
import { ErrorPage } from '../components/ErrorPage.tsx'
import { DayRulerCountdown, EmptyState, ErrorNote, Figure, Loading, PageHeader, PlanName, Section, Status } from '../components/ui.tsx'
import { AddSystemModal, ChangePlanModal, RenewModal } from '../dashboard/SubscriptionModals.tsx'
import { useLoad } from '../dashboard/useLoad.ts'
import { MISSING, can, healthReasons, healthStatus, nearestRenewal, remainingWords, subscriptionKind } from '../lib/dashboard.ts'
import { EMPTY, formatDate, formatNumber } from '../lib/format.ts'
import { subscriptionStatusLabel, tenantStatusLabel } from '../lib/labels.ts'
import { SubscriptionActionModal } from '../subscriptions/SubscriptionActionModal.tsx'
import { TenantActionModal } from './TenantActionModal.tsx'
import type { TenantAction } from './TenantActionModal.tsx'
import { AnnouncementModal } from '../support/AnnouncementsPage.tsx'
import { AuditSection, ContactSection, MembersSection, StaffNoteSection, TimelineSection } from './CompanySections.tsx'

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

function Profile({ company, role, onChanged, onReplace }: { company: AdminCompanyProfile; role: string; onChanged: () => void; onReplace: (next: AdminCompanyProfile) => void }) {
  const [dialog, setDialog] = useState<SubscriptionDialog | null>(null)
  const [tenantAction, setTenantAction] = useState<TenantAction | null>(null)
  const [announcing, setAnnouncing] = useState(false)
  const [adding, setAdding] = useState(false)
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
        {can(role, 'announcements:manage') && company.status === 'active' ? (
          <button type="button" className="btn" onClick={() => setAnnouncing(true)}>
            إعلان للشركة
          </button>
        ) : null}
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
      {announcing ? <AnnouncementModal company={company} onDone={changed} onClose={() => setAnnouncing(false)} /> : null}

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
          <EmptyState title="الشركة ما عندهاش أي اشتراك." text="الشركة تقدر تبدأ تجربة من حسابها، أو ضيف لها نظام من هنا." />
        ) : (
          <div className="sub-blocks">
            {subscriptions.map((subscription) => (
              <SubscriptionBlock key={subscription.id} subscription={subscription} manage={manageSubscriptions} onAction={(kind) => setDialog({ kind, subscription })} />
            ))}
          </div>
        )}
        {manageSubscriptions && company.status === 'active' ? (
          <div className="section-actions">
            <button type="button" className="btn btn-small" onClick={() => setAdding(true)}>
              إضافة نظام
            </button>
          </div>
        ) : null}
      </Section>

      {adding ? <AddSystemModal company={company} taken={subscriptions.map((item) => item.productCode)} onDone={changed} onClose={() => setAdding(false)} /> : null}
      <ContactSection company={company} manage={manageTenant} onSaved={onReplace} />
      <StaffNoteSection company={company} manage={manageTenant} onSaved={onReplace} />
      {can(role, 'users:read') ? <MembersSection companyId={company.id} manage={manageTenant} /> : null}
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
