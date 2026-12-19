import { useEffect, useState } from 'react'
import { cancelMySubscription, getCompanyProfile, listMySubscriptions, loadPublicCatalog } from '../api/company.ts'
import type { CompanyProfile, CompanySubscription } from '../api/company.ts'
import { EmptyState, ErrorNote, Loading, Modal, PageHeader, PlanName, Section } from '../components/ui.tsx'
import { DateText } from '../components/Value.tsx'
import { buildOffers } from '../lib/company-offers.ts'
import { cleanDays } from '../lib/day-ruler.ts'
import { formatDate, formatNumber, isMissing } from '../lib/format.ts'
import { errorMessage } from '../lib/labels.ts'
import { seatFigure } from '../lib/renewal-view.ts'
import { availableActions } from '../lib/subscription-actions.ts'
import { useSubmit } from '../lib/useSubmit.ts'
import { usePageContent } from '../public/usePageContent.ts'
import { PlanFactRows, PriceText } from './PlanFacts.tsx'
import { AccessStatus, RenewalCountdown, RenewalStatus } from './Renewal.tsx'
import { SystemsCard } from './SystemsCard.tsx'

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; items: CompanySubscription[] }

async function fetchSubscriptions(): Promise<State> {
  try {
    const items = await listMySubscriptions()
    return { status: 'ready', items: Array.isArray(items) ? items : [] }
  } catch (error) {
    return { status: 'error', message: errorMessage(error) }
  }
}

function CancelModal({ item, onDone, onClose }: { item: CompanySubscription; onDone: () => void; onClose: () => void }) {
  const { busy, error, run } = useSubmit()
  async function confirm() {
    const ok = await run(async () => {
      await cancelMySubscription(item.productCode)
    })
    if (ok) {
      onDone()
      onClose()
    }
  }
  return (
    <Modal title="إلغاء الاشتراك" onClose={onClose}>
      <div className="form">
        <p className="modal-subject">{item.productName}</p>
        <p className="modal-text">
          الوصول للنظام بيتقفل فوراً، والتجربة المجانية للنظام ده مش هتتكرر. لو عايز تفعّله تاني هتحتاج إدارة المنصة.
        </p>
        <ErrorNote message={error} />
        <div className="modal-actions">
          <button type="button" className="btn btn-danger" disabled={busy} aria-busy={busy} onClick={() => void confirm()}>
            {busy ? 'جاري الإلغاء…' : 'تأكيد الإلغاء'}
          </button>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            رجوع
          </button>
        </div>
      </div>
    </Modal>
  )
}

/**
 * اشتراك واحد: الشريط فيه اسم النظام والباقة والحالة، والمحتوى نصّين: عدّاد التجديد (الرقم الكبير والمسطرة)
 * وجنبه شروط الباقة قائمة حقائق. `onCancel` موجود بس لو الدور والحالة يسمحوا بالإلغاء.
 */
export function SubscriptionSection({
  item,
  onCancel,
  contactEmail,
}: {
  item: CompanySubscription
  onCancel?: (() => void) | undefined
  /** بريد التواصل المنشور في صفحة «تواصل معنا». من غيره جملة التجديد من غير عنوان. */
  contactEmail?: string | null
}) {
  const canceledAt = item.status === 'canceled' && !isMissing(item.canceledAt) ? formatDate(item.canceledAt) : null
  return (
    <Section
      label={item.productName}
      rail={
        <div className="sub-rail">
          <p className="sub-plan">
            باقة <PlanName code={item.planCode} />
          </p>
          <RenewalStatus item={item} />
          <AccessStatus entitled={item.entitled} />
        </div>
      }
    >
      <div className="split split-5-4">
        <RenewalCountdown item={item} contactEmail={contactEmail ?? null} />
        <div className="sub-terms">
          <dl className="facts">
            <div>
              <dt>السعر</dt>
              <dd>
                <PriceText terms={item.version} />
              </dd>
            </div>
            {canceledAt === null || canceledAt === '—' ? null : (
              <div>
                <dt>اتلغى في</dt>
                <dd>
                  <DateText value={item.canceledAt} />
                </dd>
              </div>
            )}
            <PlanFactRows terms={item.version} />
          </dl>
          {onCancel === undefined ? null : (
            <p className="sub-terms-foot">
              <button type="button" className="btn-link btn-link-danger" onClick={onCancel}>
                إلغاء الاشتراك
              </button>
            </p>
          )}
        </div>
      </div>
    </Section>
  )
}

/** عرض الجزء المليان من شريط المقاعد (من 100): بنسبة المستخدم، وأقل طول ظاهر 1.5 لو فيه مقعد واحد مستخدم على الأقل. */
function seatBarWidth(share: number): number {
  return share <= 0 ? 0 : Math.max(share * 100, 1.5)
}

/**
 * المقاعد في النص التاني من الصفحة: المستخدم من حد الباقة، وشريط بسيط بنسبتهم (SVG بخصائص هندسية، من غير
 * `style`). الأرقام من ملف الشركة زي ما هي؛ من غير حد أو برقم غير سليم مفيش شريط، ومن غير أرقام مفيش قسم.
 */
export function SeatUsage({ seats, canSeeMembers }: { seats: { used?: unknown; limit?: unknown } | null | undefined; canSeeMembers: boolean }) {
  const used = cleanDays(seats?.used)
  if (used === null || used < 0) return null
  const limit = cleanDays(seats?.limit)
  const bounded = limit !== null && limit > 0
  const share = bounded ? Math.min(1, used / limit) : 0
  const left = bounded ? Math.max(0, limit - used) : null
  return (
    <Section label="المقاعد" note="كل عضو نشط أو مدعو بياخد مقعد من حد الباقة.">
      <div className="seats">
        <p className="seats-line">
          <span className="numeral">{formatNumber(used)}</span> {bounded ? <>من <span className="numeral">{formatNumber(limit)}</span> مستخدمة</> : 'مستخدمة، من غير حد أقصى'}
          {left === null ? null : (
            <span className="seats-left">
              {' · '}
              {left === 0 ? 'مفيش مقاعد فاضية' : <>الباقي <span className="numeral">{formatNumber(left)}</span></>}
            </span>
          )}
        </p>
        {bounded ? (
          <svg className="seats-bar" viewBox="0 0 100 2" preserveAspectRatio="none" role="img" aria-label={`${formatNumber(used)} من ${formatNumber(limit)} مقعد مستخدمة`} focusable="false">
            <rect className="seats-bar-track" x="0" y="0" width="100" height="2" />
            <rect className={share >= 1 ? 'seats-bar-fill seats-bar-full' : 'seats-bar-fill'} x={100 - seatBarWidth(share)} y="0" width={seatBarWidth(share)} height="2" />
          </svg>
        ) : null}
        {canSeeMembers ? (
          <p className="seats-link">
            <a className="text-link" href="#/members">
              الأعضاء
            </a>
          </p>
        ) : null}
      </div>
    </Section>
  )
}

/**
 * الصفحة الرئيسية للشركة. عدّاد التجديد هو بطل الصفحة: لكل اشتراك الأيام الباقية (من الخادم) ومسطرة الأيام.
 * رقم رأس الصفحة هو المقاعد المستخدمة من حد الباقة (من ملف الشركة؛ لو الطلب ده فشل ما بيظهرش والصفحة
 * شغّالة). بيانات الشركة نفسها في صفحة «ملف الشركة» بس، مش متكررة هنا. الإلغاء لمالك الشركة بس (الخادم بيفرض نفس القاعدة).
 */
export function MySubscriptions({ canManage, canSeeMembers = false }: { canManage: boolean; canSeeMembers?: boolean }) {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [profile, setProfile] = useState<CompanyProfile | null>(null)
  const [version, setVersion] = useState(0)
  const [canceling, setCanceling] = useState<CompanySubscription | null>(null)
  // فيه نظام لسه ما اتجرّبش؟ null = لسه مش معروف (الزرار ما بيظهرش غير لما نتأكد إن فيه حاجة تتجرّب).
  const [canTry, setCanTry] = useState<boolean | null>(null)
  const contact = usePageContent('contact')
  const contactEmail = contact.status === 'ready' && contact.content !== null ? contact.content.email : null

  useEffect(() => {
    let active = true
    void fetchSubscriptions().then((next) => {
      if (!active) return
      setState(next)
      if (next.status !== 'ready') return
      const subscribed = new Set(next.items.map((item) => item.productCode))
      loadPublicCatalog().then(
        (catalog) => {
          if (active) setCanTry(buildOffers(catalog.products, catalog.plansByProduct, subscribed).offers.length > 0)
        },
        () => {
          if (active) setCanTry(null)
        },
      )
    })
    getCompanyProfile().then(
      (next) => {
        if (active) setProfile(next ?? null)
      },
      () => {
        if (active) setProfile(null)
      },
    )
    return () => {
      active = false
    }
  }, [version])

  return (
    <>
      <PageHeader title="اشتراكاتي" text="كل نظام شركتك مشتركة فيه، والأيام الباقية على تجديده." figure={seatFigure(profile?.seats)}>
        {/* الصفحة الفاضية فيها الإجراء ده كزرار رئيسي؛ ما يتكررش في الرأس. ولو مفيش نظام فاضل يتجرّب الزرار ما بيظهرش. */}
        {canTry !== true || (state.status === 'ready' && state.items.length === 0) ? null : (
          <a className="btn" href="#/start">
            ابدأ تجربة
          </a>
        )}
      </PageHeader>

      <SystemsCard />

      {state.status === 'loading' ? <Loading /> : null}
      {state.status === 'error' ? (
        <div className="page-error">
          <ErrorNote message={state.message} />
          <button type="button" className="btn" onClick={() => setVersion((v) => v + 1)}>
            إعادة المحاولة
          </button>
        </div>
      ) : null}

      {state.status === 'ready' && state.items.length === 0 ? (
        <EmptyState title="مفيش اشتراكات لسه" text="اختار نظام وابدأ له تجربة مجانية، وهيظهر هنا بعدّاد أيامه.">
          <a className="btn btn-primary" href="#/start">
            ابدأ تجربة مجانية
          </a>
        </EmptyState>
      ) : null}

      {state.status === 'ready'
        ? state.items.map((item) => (
            <SubscriptionSection
              key={item.productCode}
              item={item}
              contactEmail={contactEmail}
              onCancel={canManage && availableActions(item.status).includes('cancel') ? () => setCanceling(item) : undefined}
            />
          ))
        : null}

      {state.status === 'ready' && state.items.length > 0 ? <SeatUsage seats={profile?.seats} canSeeMembers={canSeeMembers} /> : null}

      {canceling === null ? null : (
        <CancelModal item={canceling} onDone={() => setVersion((v) => v + 1)} onClose={() => setCanceling(null)} />
      )}
    </>
  )
}
