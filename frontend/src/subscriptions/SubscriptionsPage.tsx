import { DateText } from '../components/Value.tsx'
import { useState } from 'react'
import {
  SUBSCRIPTIONS_PAGE_SIZE,
  SUBSCRIPTION_STATUSES,
  listSubscriptions,
} from '../api/subscriptions.ts'
import type { AdminSubscription, SubscriptionStatus } from '../api/subscriptions.ts'
import { FilterBar, NoMatch, SearchField, SelectField } from '../components/FilterBar.tsx'
import { DataTable, EmptyState, PageHeader, Pager, PlanName, RowMenu, Section, Status } from '../components/ui.tsx'
import type { Column, StatusKind } from '../components/ui.tsx'
import { LoadGate } from '../dashboard/parts.tsx'
import { RenewModal } from '../dashboard/SubscriptionModals.tsx'
import { useLoad } from '../dashboard/useLoad.ts'
import { bandStatus, companyHref, remainingWords } from '../lib/dashboard.ts'
import { formatDate, isMissing } from '../lib/format.ts'
import { subscriptionStatusLabel } from '../lib/labels.ts'
import { byCode, byOption, byText } from '../lib/list-filters.ts'
import { NOUNS, countFigure } from '../lib/plural.ts'
import { actionLabel, availableActions } from '../lib/subscription-actions.ts'
import type { SubscriptionAction } from '../lib/subscription-actions.ts'
import { useCursorTrail } from '../lib/useCursorTrail.ts'
import { useFilters } from '../lib/useFilters.ts'
import { useProductOptions } from '../lib/useProductOptions.ts'
import '../app-screens.css'
import { SubscriptionActionModal } from './SubscriptionActionModal.tsx'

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
    { key: 'tenant', header: 'الشركة', cell: (item) => <span className="cell-wrap">{isMissing(item.tenantName) ? 'غير محدد' : item.tenantName}</span> },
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

const FILTERS = { q: byText, productCode: byCode, status: byOption(SUBSCRIPTION_STATUSES) }

/** اشتراكات كل الشركات: بحث وفلاتر، وتفعيل/تجديد وتمديد تجربة وإلغاء. */
export function SubscriptionsPage() {
  const { values, key, active, set, clear } = useFilters(FILTERS)
  const trail = useCursorTrail(key)
  const list = useLoad(`${key}|${trail.cursor ?? ''}`, () => listSubscriptions(values, trail.cursor))
  const products = useProductOptions()
  const [dialog, setDialog] = useState<{ action: SubscriptionAction; subscription: AdminSubscription } | null>(null)
  const [renewing, setRenewing] = useState<AdminSubscription | null>(null)

  const page = list.state.status === 'ready' ? list.state.data : null
  const from = trail.before * SUBSCRIPTIONS_PAGE_SIZE + 1
  const changed = () => void list.reload()

  // العدد الكلي معروف بس لما القائمة كلها في صفحة واحدة (الخادم ما بيبعتش إجمالي).
  const whole = page !== null && trail.isFirst && page.nextCursor === null ? page.items.length : null

  return (
    <>
      <PageHeader
        title="الاشتراكات والتجارب"
        text="التجديد هنا يدوي: مفيش دفع أونلاين."
        figure={
          whole === null || whole === 0
            ? undefined
            : { ...countFigure(whole, NOUNS.subscription), label: active ? 'بالفلاتر دي' : 'كل الحالات' }
        }
      />

      <Section wide>
        <FilterBar active={active} shown={page?.items.length ?? null} onClear={clear}>
          <SearchField id="subscriptions-search" label="بحث باسم الشركة" value={values.q} onSearch={(q) => set({ q })} />
          {products.length === 0 ? null : (
            <SelectField id="subscriptions-product" label="النظام" all="كل الأنظمة" value={values.productCode} options={products} onChange={(productCode) => set({ productCode })} />
          )}
          <SelectField
            id="subscriptions-status"
            label="الحالة"
            all="كل الحالات"
            value={values.status}
            options={SUBSCRIPTION_STATUSES.map((status) => ({ value: status, label: subscriptionStatusLabel[status] }))}
            onChange={(status) => set({ status })}
          />
        </FilterBar>

        <LoadGate state={list.state} retry={list.retry}>
          {({ items, nextCursor }) =>
            items.length === 0 && trail.isFirst ? (
              active ? (
                <NoMatch onClear={clear} />
              ) : (
                <EmptyState title="مفيش اشتراكات لسه" text="أول ما شركة تبدأ تجربة أو اشتراك هيظهر هنا." />
              )
            ) : (
              <div className="page-table">
                <SubscriptionsTable items={items} onAction={(action, subscription) => setDialog({ action, subscription })} onRenew={setRenewing} />
                {trail.isFirst && nextCursor === null ? null : (
                  <Pager
                    label="التنقل بين صفحات الاشتراكات"
                    from={items.length === 0 ? null : from}
                    to={items.length === 0 ? null : from + items.length - 1}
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

      {dialog === null ? null : (
        <SubscriptionActionModal
          action={dialog.action}
          subscription={dialog.subscription}
          onDone={changed}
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
          onDone={changed}
          onStale={changed}
          onClose={() => setRenewing(null)}
        />
      )}
    </>
  )
}
