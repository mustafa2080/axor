import { DateText } from '../components/Value.tsx'
import { useEffect, useState } from 'react'
import {
  SUBSCRIPTIONS_PAGE_SIZE,
  SUBSCRIPTION_STATUSES,
  listSubscriptions,
} from '../api/subscriptions.ts'
import type { AdminSubscription, SubscriptionStatus } from '../api/subscriptions.ts'
import { DataTable, EmptyState, ErrorNote, Loading, PageHeader, Pager, PlanName, RowMenu, Section, Select, Status } from '../components/ui.tsx'
import type { Column, StatusKind } from '../components/ui.tsx'
import { RenewModal } from '../dashboard/SubscriptionModals.tsx'
import { bandStatus, companyHref, remainingWords } from '../lib/dashboard.ts'
import { formatDate, isMissing } from '../lib/format.ts'
import { errorMessage, subscriptionStatusLabel } from '../lib/labels.ts'
import { NOUNS, countFigure } from '../lib/plural.ts'
import { actionLabel, availableActions } from '../lib/subscription-actions.ts'
import type { SubscriptionAction } from '../lib/subscription-actions.ts'
import '../app-screens.css'
import { SubscriptionActionModal } from './SubscriptionActionModal.tsx'

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; items: AdminSubscription[]; offset: number; hasMore: boolean }

const statusKind: Record<SubscriptionStatus, StatusKind> = {
  trialing: 'pending',
  active: 'active',
  past_due: 'danger',
  canceled: 'ended',
  expired: 'ended',
}

type OnAction = (action: SubscriptionAction, subscription: AdminSubscription) => void
type OnRenew = ((subscription: AdminSubscription) => void) | undefined

function RowActions({ item, onAction, onRenew }: { item: AdminSubscription; onAction: OnAction; onRenew?: OnRenew }) {
  const actions = availableActions(item.status)
  const name = `اشتراك ${isMissing(item.tenantName) ? '' : item.tenantName}`
  return (
    <>
      {actions
        .filter((action) => action !== 'cancel')
        .map((action) => (
          <button key={action} type="button" className="btn-link" onClick={() => onAction(action, item)}>
            {actionLabel(action)}
            <span className="sr-only"> {name}</span>
          </button>
        ))}
      {/* شغّال أو تجربة: «تجديد» (‎/renew) بيضيف على النهاية الحالية. «تفعيل» للمتأخر والمنتهي والملغي بس. */}
      {(item.status === 'active' || item.status === 'trialing') && onRenew !== undefined ? (
        <button type="button" className="btn-link" onClick={() => onRenew(item)}>
          تجديد
          <span className="sr-only"> {name}</span>
        </button>
      ) : null}
      {actions.includes('cancel') ? (
        <RowMenu label={name}>
          <button type="button" className="btn-link btn-link-danger" onClick={() => onAction('cancel', item)}>
            {actionLabel('cancel')}
          </button>
        </RowMenu>
      ) : null}
    </>
  )
}

async function fetchPage(filter: SubscriptionStatus | null, offset: number): Promise<State> {
  try {
    const items = await listSubscriptions(filter, offset)
    const rows = Array.isArray(items) ? items : []
    return { status: 'ready', items: rows, offset, hasMore: rows.length === SUBSCRIPTIONS_PAGE_SIZE }
  } catch (error) {
    return { status: 'error', message: errorMessage(error) }
  }
}

const isRenewal = (value: unknown): value is AdminSubscription['renewal'] => typeof value === 'object' && value !== null

/** الباقي على النهاية من `renewal` بتاع الخادم: مربع بلون المدى (أحمر للمتأخر) وجملة الأيام. من غيره: «—». */
function Remaining({ item }: { item: AdminSubscription }) {
  if (!isRenewal(item.renewal)) {
    return (
      <>
        <span aria-hidden="true">—</span>
        <span className="sr-only">غير محدد</span>
      </>
    )
  }
  const band = bandStatus(item.renewal.band)
  // الملغي والمنتهي من زمان مالهمش مدى: رمادي.
  return <Status kind={item.renewal.band === 'none' ? 'ended' : band.kind}>{remainingWords(item.renewal)}</Status>
}

/** نهاية التجربة للتجارب، ونهاية الفترة للباقي. */
function endOf(item: AdminSubscription): string | null {
  return item.status === 'trialing' ? (item.trialEndsAt ?? item.currentPeriodEnd) : (item.currentPeriodEnd ?? item.trialEndsAt)
}

/**
 * جدول الاشتراكات: الشركة، النظام، الباقة، الحالة، الوصول، تاريخ النهاية، وإجراءات نصية حسب الحالة
 * (`availableActions`؛ الخادم بيفرض نفس الجدول). تحت 720px كل اشتراك بلوك «عنوان: قيمة».
 */
export function SubscriptionsTable({
  items,
  count,
  onAction,
  onRenew,
}: {
  items: readonly AdminSubscription[]
  count?: number | null
  onAction: OnAction
  onRenew?: OnRenew
}) {
  const columns: readonly Column<AdminSubscription>[] = [
    { key: 'tenant', header: 'الشركة', cell: (item) => (isMissing(item.tenantName) ? 'غير محدد' : item.tenantName) },
    { key: 'product', header: 'النظام', cell: (item) => <span key="product" className="ltr">{String(item.productCode ?? '').toUpperCase()}</span> },
    { key: 'plan', header: 'الباقة', cell: (item) => (isMissing(item.planCode) ? 'غير محدد' : <PlanName code={item.planCode} />) },
    {
      key: 'status',
      header: 'الحالة',
      cell: (item) => <Status kind={statusKind[item.status] ?? 'ended'}>{subscriptionStatusLabel[item.status] ?? 'غير محدد'}</Status>,
    },
    {
      key: 'access',
      header: 'الوصول',
      cell: (item) => <Status kind={item.entitled === true ? 'active' : 'ended'}>{item.entitled === true ? 'مفتوح' : 'مقفول'}</Status>,
    },
    {
      key: 'end',
      header: 'تنتهي في',
      cell: (item) => {
        return <DateText value={endOf(item)} missing="من غير تاريخ" />
      },
    },
    {
      key: 'left',
      header: 'الباقي',
      cell: (item) => <Remaining item={item} />,
    },
    {
      key: 'actions',
      header: 'إجراءات',
      actions: true,
      cell: (item) => <RowActions item={item} onAction={onAction} onRenew={onRenew} />,
    },
  ]
  return (
    <DataTable
      caption="الاشتراكات"
      count={count}
      columns={columns}
      rows={items}
      rowKey={(item) => item.id}
      compact={(item) => ({
        href: isMissing(item.tenantId) ? undefined : companyHref(item.tenantId),
        title: isMissing(item.tenantName) ? 'غير محدد' : item.tenantName,
        status: <Status kind={statusKind[item.status] ?? 'ended'}>{subscriptionStatusLabel[item.status] ?? 'غير محدد'}</Status>,
        aside: isRenewal(item.renewal) ? remainingWords(item.renewal) : item.entitled === true ? 'الوصول مفتوح' : 'الوصول مقفول',
        meta: [
          <span key="product" className="ltr">{String(item.productCode ?? '').toUpperCase()}</span>,
          isMissing(item.planCode) ? null : <PlanName key="plan" code={item.planCode} />,
          <DateText key="end" value={endOf(item)} missing="من غير تاريخ" />,
        ],
        actions: <RowActions item={item} onAction={onAction} onRenew={onRenew} />,
      })}
    />
  )
}

/** اشتراكات كل الشركات: عرض بفلتر الحالة، وتفعيل/تجديد وتمديد تجربة وإلغاء. */
export function SubscriptionsPage() {
  const [filter, setFilter] = useState<SubscriptionStatus | null>(null)
  const [offset, setOffset] = useState(0)
  const [state, setState] = useState<State>({ status: 'loading' })
  const [version, setVersion] = useState(0)
  const [paging, setPaging] = useState(false)
  const [dialog, setDialog] = useState<{ action: SubscriptionAction; subscription: AdminSubscription } | null>(null)
  const [renewing, setRenewing] = useState<AdminSubscription | null>(null)

  useEffect(() => {
    let active = true
    void fetchPage(filter, offset).then((next) => {
      if (!active) return
      setState(next)
      setPaging(false)
    })
    return () => {
      active = false
    }
  }, [filter, offset, version])

  function go(next: number) {
    setPaging(true)
    setOffset(Math.max(0, next))
  }

  // العدد الكلي معروف بس لما القائمة كلها في صفحة واحدة (الخادم ما بيبعتش إجمالي).
  const whole = state.status === 'ready' && state.offset === 0 && !state.hasMore ? state.items.length : null

  return (
    <>
      <PageHeader
        title="الاشتراكات والتجارب"
        text="التجديد هنا يدوي: مفيش دفع أونلاين."
        figure={
          whole === null || whole === 0
            ? undefined
            : { ...countFigure(whole, NOUNS.subscription), label: filter === null ? 'كل الحالات' : subscriptionStatusLabel[filter] }
        }
      />

      <Section wide>
      <div className="toolbar">
        <div className="toolbar-field">
          <label htmlFor="subscriptions-status">الحالة</label>
          <Select
            id="subscriptions-status"
            value={filter ?? ''}
            onChange={(event) => {
              const value = event.target.value
              setState({ status: 'loading' })
              setOffset(0)
              setFilter(value === '' ? null : (value as SubscriptionStatus))
            }}
          >
            <option value="">الكل</option>
            {SUBSCRIPTION_STATUSES.map((status) => (
              <option key={status} value={status}>
                {subscriptionStatusLabel[status]}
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

      {state.status === 'ready' && state.items.length === 0 && state.offset === 0 ? (
        <EmptyState
          title={filter === null ? 'مفيش اشتراكات لسه' : 'مفيش اشتراكات بالحالة دي'}
          text={filter === null ? 'أول ما شركة تبدأ تجربة أو اشتراك هيظهر هنا.' : 'اختار حالة تانية من الفلتر، أو اعرض الكل.'}
        />
      ) : null}

      {state.status === 'ready' && (state.items.length > 0 || state.offset > 0) ? (
        <div className="page-table">
          <SubscriptionsTable items={state.items} onAction={(action, subscription) => setDialog({ action, subscription })} onRenew={setRenewing} />
          {state.offset > 0 || state.hasMore ? (
            <Pager
              label="التنقل بين صفحات الاشتراكات"
              from={state.items.length === 0 ? null : state.offset + 1}
              to={state.items.length === 0 ? null : state.offset + state.items.length}
              busy={paging}
              onPrevious={state.offset > 0 ? () => go(state.offset - SUBSCRIPTIONS_PAGE_SIZE) : undefined}
              onNext={state.hasMore ? () => go(state.offset + SUBSCRIPTIONS_PAGE_SIZE) : undefined}
            />
          ) : null}
        </div>
      ) : null}

      </Section>

      {dialog === null ? null : (
        <SubscriptionActionModal
          action={dialog.action}
          subscription={dialog.subscription}
          onDone={() => setVersion((v) => v + 1)}
          onClose={() => setDialog(null)}
        />
      )}
      {renewing === null ? null : (
        <RenewModal
          subscriptionId={renewing.id}
          subject={`${isMissing(renewing.tenantName) ? 'اشتراك' : renewing.tenantName} — ${String(renewing.productCode ?? '').toUpperCase()}`}
          endLabel={isRenewal(renewing.renewal) && !isMissing(renewing.renewal.endsAt) ? `${formatDate(renewing.renewal.endsAt)} (${remainingWords(renewing.renewal)})` : null}
          // للتجربة النهاية المعروضة هي نهاية التجربة مش نهاية الفترة المخزّنة، فالشرط بيتبعت للمدفوع بس.
          expectedPeriodEnd={renewing.status === 'trialing' ? undefined : renewing.currentPeriodEnd}
          current={{ status: renewing.status, periodEnd: renewing.currentPeriodEnd }}
          onDone={() => setVersion((v) => v + 1)}
          onStale={() => setVersion((v) => v + 1)}
          onClose={() => setRenewing(null)}
        />
      )}
    </>
  )
}
