import { useState } from 'react'
import type { ReactNode } from 'react'
import { DateText, Money } from '../components/Value.tsx'
import { NOUNS, countPhrase } from '../lib/plural.ts'
import '../dashboard/dashboard.css'
import { getDashboard, listRenewals } from '../api/dashboard.ts'
import type { PlatformDashboard, RenewalItem } from '../api/dashboard.ts'
import type { CursorPage } from '../api/list.ts'
import { IconBuilding, IconReceipt, IconSparkles, IconUsers } from '../components/icons.tsx'
import { EmptyState, Figure, PageHeader, PlanName, Section, Status } from '../components/ui.tsx'
import { DateTimeText } from '../components/Value.tsx'
import { Distribution, LoadGate } from '../dashboard/parts.tsx'
import { RenewalsStrip } from '../dashboard/RenewalsStrip.tsx'
import { RenewModal } from '../dashboard/SubscriptionModals.tsx'
import { useLoad } from '../dashboard/useLoad.ts'
import { DEFAULT_RENEWAL_FILTERS, bandStatus, can, companyHref, distribution, remainingWords, renewalsHref, stripCounts, subscriptionKind, tenantKind, zonePhrase } from '../lib/dashboard.ts'
import { formatDate, formatNumber } from '../lib/format.ts'
import { subscriptionStatusLabel, tenantStatusLabel } from '../lib/labels.ts'
import type { StatusKind } from '../lib/ui-text.ts'
import OwnerStage from '../three/OwnerStage.tsx'

const TENANT_ORDER = ['active', 'suspended', 'closed'] as const
const TENANT_KINDS: Record<(typeof TENANT_ORDER)[number], StatusKind> = { active: tenantKind('active'), suspended: tenantKind('suspended'), closed: tenantKind('closed') }
const SUBSCRIPTION_ORDER = ['active', 'trialing', 'past_due', 'expired', 'canceled'] as const
const SUBSCRIPTION_KINDS: Record<(typeof SUBSCRIPTION_ORDER)[number], StatusKind> = {
  active: subscriptionKind('active'),
  trialing: subscriptionKind('trialing'),
  past_due: subscriptionKind('past_due'),
  expired: 'ended',
  canceled: 'ended',
}

const ATTENTION_ROWS = 8

type RenewalsGate = (children: (list: CursorPage<RenewalItem>) => ReactNode) => ReactNode

/** اللي محتاج تصرّف دلوقتي: المتأخر واللي ينتهي خلال 7 أيام، بروابط مباشرة لملف الشركة وجدول التجديدات. */
function Attention({ dashboard, gate, onRenew }: { dashboard: PlatformDashboard; gate: RenewalsGate; onRenew?: ((item: RenewalItem) => void) | undefined }) {
  const overdue = dashboard.renewals?.overdue
  const within7 = dashboard.renewals?.within7
  const nothing = overdue === 0 && within7 === 0
  return (
    <Section label="محتاج متابعة" note={`متأخر (آخر ${countPhrase(dashboard.renewals?.overdueLookbackDays, NOUNS.day)}) أو ينتهي خلال 7 أيام.`}>
      {nothing ? (
        <p className="attention-none">مفيش اشتراك متأخر ولا ينتهي خلال 7 أيام.</p>
      ) : (
        gate(({ items }) => {
          const urgent = items.filter((item) => item.renewal?.band === 'overdue' || item.renewal?.band === 'within_7')
          return urgent.length === 0 ? null : (
            <ul className="attention-list">
              {urgent.slice(0, ATTENTION_ROWS).map((item) => {
                const band = bandStatus(item.renewal?.band)
                return (
                  <li key={item.subscriptionId} className="attention-row">
                    <a className="row-link" href={companyHref(item.tenantId)}>
                      {item.tenantName}
                    </a>
                    <span className="attention-plan">
                      {item.productName} · <PlanName code={item.planCode} />
                    </span>
                    <Status kind={band.kind}>{remainingWords(item.renewal)}</Status>
                    <span className="attention-date">
                      <DateText value={item.renewal?.endsAt} />
                    </span>
                    <span className="attention-price">
                      {item.price === null || item.price === undefined ? null : <Money minor={item.price.priceMinor} currency={item.price.currency} period={item.price.billingPeriod} />}
                    </span>
                    {onRenew === undefined ? null : (
                      <button type="button" className="btn-link attention-action" onClick={() => onRenew(item)}>
                        تجديد<span className="sr-only"> اشتراك {item.tenantName}</span>
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          )
        })
      )}
      {nothing ? null : (
        <div className="section-actions">
          <a className="text-link" href={renewalsHref({ within: 7 })}>
            كل المتأخر واللي خلال 7 أيام في جدول التجديدات
          </a>
        </div>
      )}
    </Section>
  )
}

function Upcoming({ dashboard, gate }: { dashboard: PlatformDashboard; gate: RenewalsGate }) {
  const within30 = dashboard.renewals?.within30
  const overdue = dashboard.renewals?.overdue
  const summary = `تجديدات الـ 30 يوم الجاية: ${countPhrase(within30, NOUNS.subscription)} ينتهي خلال 30 يوم، و${countPhrase(overdue, NOUNS.subscription)} متأخر.`
  return (
    <Section wide label="تجديدات الـ 30 يوم الجاية">
      {within30 === 0 && overdue === 0 ? (
        <EmptyState title="مفيش اشتراك ينتهي خلال 30 يوم." />
      ) : (
        <>
          {gate(({ items, nextCursor }) => (
            <>
              <RenewalsStrip counts={stripCounts(items, 30)} overdue={overdue} summary={summary} />
              {nextCursor === null ? null : <p className="strip-note">الشريط بيعرض أقرب {countPhrase(items.length, NOUNS.subscription)} بس؛ الباقي في جدول التجديدات.</p>}
            </>
          ))}
          {/* الإجماليات تراكمية، فكل واحد بينتهي تحت يومه على الشريط: 7 و14 و30. */}
          <dl className="strip-totals">
            <div data-until="7">
              <dt>خلال 7 أيام</dt>
              <dd className="numeral">{formatNumber(dashboard.renewals?.within7)}</dd>
            </div>
            <div data-until="14">
              <dt>خلال 14 يوم</dt>
              <dd className="numeral">{formatNumber(dashboard.renewals?.within14)}</dd>
            </div>
            <div data-until="30">
              <dt>خلال 30 يوم، منها {countPhrase(dashboard.trialsEnding?.within30, NOUNS.trial)}</dt>
              <dd className="numeral">{formatNumber(within30)}</dd>
            </div>
          </dl>
          <div className="section-actions">
            <a className="text-link" href="#/renewals">
              جدول التجديدات
            </a>
            <a className="text-link" href="#/calendar">
              التقويم
            </a>
            <a className="text-link" href="#/forecast">
              توقعات 30 يوم
            </a>
          </div>
        </>
      )}
    </Section>
  )
}

/**
 * نظرة عامة (غرفة التحكم): أرقام المنصة لحظة القراءة من GET /admin/dashboard، وأقرب التجديدات من
 * GET /admin/renewals. كل الأرقام من الخادم؛ الصفحة ما بتحسبش أيام ولا بتجمع عملات.
 */
export function OverviewPage({ role }: { role: string }) {
  const dashboard = useLoad('dashboard', getDashboard)
  const renewals = useLoad('renewals', () => listRenewals(DEFAULT_RENEWAL_FILTERS, null))
  const ready = dashboard.state.status === 'ready' ? dashboard.state.data : null
  const [renewing, setRenewing] = useState<RenewalItem | null>(null)
  const manage = can(role, 'subscriptions:manage')

  // فشل قراءة التجديدات بيظهر مكانها برسالة وإعادة محاولة: من غيره القسمين كانوا يقولوا «مفيش» والأرقام جنبهم بتقول فيه.
  const gate: RenewalsGate = (children) => (
    <LoadGate state={renewals.state} retry={renewals.retry}>
      {children}
    </LoadGate>
  )

  function refresh() {
    void dashboard.reload()
    void renewals.reload()
  }

  return (
    <>
      <PageHeader
        title="نظرة عامة"
        text={
          ready === null ? (
            'أرقام المنصة دلوقتي.'
          ) : (
            <>
              أرقام المنصة <DateTimeText value={ready.generatedAt} missing="دلوقتي" />، {zonePhrase(ready.timeZone)}.
            </>
          )
        }
        figure={
          ready === null
            ? undefined
            : [
                { value: ready.renewals?.overdue, label: 'متأخر عن التجديد', tone: 'danger', id: 'overdue' },
                { value: ready.renewals?.within7, label: 'ينتهي خلال 7 أيام', id: 'within7' },
              ]
        }
      />

      <LoadGate state={dashboard.state} retry={dashboard.retry} shape="overview">
        {(data) => {
          const companyRows = distribution(data.companies, TENANT_ORDER, tenantStatusLabel, TENANT_KINDS)
          const subscriptionRows = distribution(data.subscriptions, SUBSCRIPTION_ORDER, subscriptionStatusLabel, SUBSCRIPTION_KINDS)
          return (
            <>
              <Section wide label="غرفة التحكم" note="ارتفاع كل عمود هو العدد الفعلي من الخادم: الشركات على اليمين والاشتراكات على الشمال، والأرقام نفسها في التوزيع تحت.">
                <OwnerStage companies={companyRows} subscriptions={subscriptionRows} />
              </Section>
              <Attention dashboard={data} gate={gate} onRenew={manage ? setRenewing : undefined} />
              <Upcoming dashboard={data} gate={gate} />

              <Section label="الأرقام" note="الشركات والاشتراكات والمقاعد على المنصة كلها.">
                <div className="kpi-grid kpi-grid-4" data-kpis>
                  <a className="kpi-link" href="#/tenants" data-kpi="companies">
                    <span className="kpi-icon" aria-hidden="true">
                      <IconBuilding size={20} />
                    </span>
                    <Figure value={data.companies?.total} label="كل الشركات" note={`${formatNumber(data.companies?.active)} نشطة`} />
                  </a>
                  <div data-kpi="new-companies">
                    <span className="kpi-icon" aria-hidden="true">
                      <IconSparkles size={20} />
                    </span>
                    <Figure value={data.companies?.newLast30Days} label="شركات جديدة في 30 يوم" />
                  </div>
                  {can(role, 'subscriptions:read') ? (
                    <a className="kpi-link" href="#/subscriptions" data-kpi="subscriptions">
                      <span className="kpi-icon" aria-hidden="true">
                      <IconReceipt size={20} />
                    </span>
                    <Figure value={data.subscriptions?.total} label="كل الاشتراكات" note={`${formatNumber(data.subscriptions?.active)} نشط · ${formatNumber(data.subscriptions?.trialing)} تجربة`} />
                    </a>
                  ) : null}
                  <div data-kpi="seats">
                    <span className="kpi-icon" aria-hidden="true">
                      <IconUsers size={20} />
                    </span>
                    <Figure value={data.seatsInUse} label="مقاعد مستخدمة" note="أعضاء نشطين ومدعوين" />
                  </div>
                </div>
              </Section>

              <Section label="التوزيع">
                <div className="dist-pair">
                  <div>
                    <h3 className="dist-title">الشركات حسب الحالة</h3>
                    <Distribution label="الشركات حسب الحالة" rows={companyRows} />
                  </div>
                  <div>
                    <h3 className="dist-title">الاشتراكات حسب الحالة</h3>
                    <Distribution label="الاشتراكات حسب الحالة" rows={subscriptionRows} />
                  </div>
                </div>
                <div className="section-actions">
                  <button type="button" className="btn-link" onClick={refresh} disabled={dashboard.refreshing} aria-busy={dashboard.refreshing}>
                    {dashboard.refreshing ? 'جاري التحديث…' : 'تحديث الأرقام'}
                  </button>
                </div>
              </Section>
            </>
          )
        }}
      </LoadGate>

      {renewing === null ? null : (
        <RenewModal
          subscriptionId={renewing.subscriptionId}
          subject={`${renewing.tenantName} — ${renewing.productName}`}
          endLabel={renewing.renewal?.endsAt === null || renewing.renewal?.endsAt === undefined ? null : `${formatDate(renewing.renewal.endsAt)} (${remainingWords(renewing.renewal)})`}
          expectedPeriodEnd={renewing.renewal?.state === 'trial' ? undefined : (renewing.renewal?.endsAt ?? null)}
          current={{ status: renewing.status, periodEnd: renewing.renewal?.state === 'trial' ? undefined : (renewing.renewal?.endsAt ?? null) }}
          price={renewing.price}
          onDone={refresh}
          onStale={refresh}
          onClose={() => setRenewing(null)}
        />
      )}
    </>
  )
}
