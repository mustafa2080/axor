import { NOUNS, countFigure } from '../lib/plural.ts'
import { useEffect, useState } from 'react'
import { listMySubscriptions, loadPublicCatalog, startTrial } from '../api/company.ts'
import type { PublicPlan, PublicProduct } from '../api/company.ts'
import { EmptyState, ErrorNote, Loading, Modal, PageHeader, PlanName } from '../components/ui.tsx'
import { daysPhrase } from '../lib/day-ruler.ts'
import { buildOffers } from '../lib/company-offers.ts'
import type { Offers } from '../lib/company-offers.ts'
import { errorMessage } from '../lib/labels.ts'
import { useSubmit } from '../lib/useSubmit.ts'
import { useTrialFailed } from '../lib/useRoute.ts'
import { OfferCards } from './OfferCards.tsx'

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: Offers; subscribedCount: number }

async function fetchOffers(): Promise<State> {
  try {
    const [catalog, mine] = await Promise.all([loadPublicCatalog(), listMySubscriptions()])
    const subscribed = new Set(mine.map((item) => item.productCode))
    return {
      status: 'ready',
      data: buildOffers(catalog.products, catalog.plansByProduct, subscribed),
      subscribedCount: subscribed.size,
    }
  } catch (error) {
    return { status: 'error', message: errorMessage(error) }
  }
}

function ConfirmModal({
  product,
  plan,
  onClose,
}: {
  product: PublicProduct
  plan: PublicPlan
  onClose: () => void
}) {
  const { busy, error, run } = useSubmit()
  async function confirm() {
    const ok = await run(async () => {
      await startTrial(product.code, plan.code)
    })
    if (ok) window.location.hash = '#/'
  }
  return (
    <Modal title="بدء التجربة المجانية" onClose={onClose}>
      <div className="form">
        <p className="modal-subject">
          {product.name}، باقة <PlanName code={plan.code} />
        </p>
        <p className="modal-text">
          هتبدأ تجربة مجانية {daysPhrase(plan.trialDays)}. التجربة مرة واحدة بس لكل نظام، حتى لو اتلغت، والمدة حسب الباقة.
        </p>
        <ErrorNote message={error} />
        <div className="modal-actions">
          <button type="button" className="btn btn-primary" disabled={busy} aria-busy={busy} onClick={() => void confirm()}>
            {busy ? 'جاري البدء…' : 'ابدأ التجربة'}
          </button>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            إلغاء
          </button>
        </div>
      </div>
    </Modal>
  )
}

/** الأنظمة والباقات اللي الشركة تقدر تبدأ تجربتها. بدء التجربة لمالك الشركة بس (الخادم بيفرضها). */
export function StartTrial({ canManage }: { canManage: boolean }) {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [version, setVersion] = useState(0)
  const [choice, setChoice] = useState<{ product: PublicProduct; plan: PublicPlan } | null>(null)
  const trialFailed = useTrialFailed()

  useEffect(() => {
    let active = true
    void fetchOffers().then((next) => {
      if (active) setState(next)
    })
    return () => {
      active = false
    }
  }, [version])

  const offerCount = state.status === 'ready' ? state.data.offers.reduce((sum, offer) => sum + offer.plans.length, 0) : null

  return (
    <>
      <PageHeader
        title="ابدأ تجربة مجانية"
        text="التجربة مرة واحدة لكل نظام، ومن غير بيانات دفع."
        figure={offerCount === null || offerCount === 0 ? undefined : { ...countFigure(offerCount, NOUNS.plan), label: 'متاحة للتجربة' }}
      />

      {canManage ? null : <p className="notice page-note">بدء التجربة لمالك الشركة بس.</p>}

      {trialFailed ? (
        <p className="notice notice-warn page-note" role="alert">
          تم إنشاء حسابك بنجاح، لكن معرفناش نبدأ التجربة اللي اخترتها. تقدر تبدأها من هنا بنفسك.
        </p>
      ) : null}

      {state.status === 'loading' ? <Loading shape="grid" /> : null}
      {state.status === 'error' ? (
        <div className="page-error">
          <ErrorNote message={state.message} />
          <button type="button" className="btn" onClick={() => setVersion((v) => v + 1)}>
            إعادة المحاولة
          </button>
        </div>
      ) : null}

      {state.status === 'ready' && state.data.offers.length === 0 ? (
        <EmptyState
          title={state.subscribedCount > 0 ? 'مفيش أنظمة تانية تجرّبها' : 'مفيش أنظمة بتجربة مجانية دلوقتي'}
          text={
            state.subscribedCount > 0
              ? 'بدأت تجربة (أو اشتراك) في كل الأنظمة المتاحة حالياً.'
              : 'أول ما نظام يتاح بتجربة مجانية هيظهر هنا.'
          }
        >
          <a className="btn" href="#/">
            اشتراكاتي
          </a>
        </EmptyState>
      ) : null}

      {state.status === 'ready' ? (
        <OfferCards
          data={state.data}
          renderAction={(product, plan) => (
            // زرار عادي في كل صف: الإجراء الرئيسي الوحيد هو تأكيد التجربة جوه النافذة (قاعدة «رئيسي واحد في الشاشة»).
            <button
              type="button"
              className="btn"
              disabled={!canManage}
              onClick={() => setChoice({ product, plan })}
            >
              ابدأ تجربة {daysPhrase(plan.trialDays)}
            </button>
          )}
        />
      ) : null}

      {choice === null ? null : (
        <ConfirmModal product={choice.product} plan={choice.plan} onClose={() => setChoice(null)} />
      )}
    </>
  )
}
