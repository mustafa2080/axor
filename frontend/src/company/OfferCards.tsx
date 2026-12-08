import type { ReactNode } from 'react'
import type { PublicPlan, PublicProduct } from '../api/company.ts'
import { Figure, PlanName, Section, Status } from '../components/ui.tsx'
import type { Offers } from '../lib/company-offers.ts'
import { daysPhrase } from '../lib/day-ruler.ts'
import { moneyUnit, priceParts } from '../lib/money.ts'
import { NOUNS, countPhrase } from '../lib/plural.ts'
import { FEATURE_STATE, featureLabel, limitPhrase } from '../lib/plan-labels.ts'

function activityName(product: PublicProduct, plan: PublicPlan): string {
  if (plan.activity === null || plan.activity === undefined) return 'كل الأنشطة'
  return product.activities?.find((activity) => activity.code === plan.activity)?.name ?? plan.activity
}

/** الحدود والميزات كسطور كلام: اللي الباقة فيها، وبعدها اللي مش فيها. من غير علامات صح ولا أيقونات. */
function PlanIncludes({ plan }: { plan: PublicPlan }) {
  const limits = Object.entries(plan.limits ?? {}).map(([key, value]) => limitPhrase(key, value).text)
  const features = Object.entries(plan.features ?? {})
  const on = features.filter(([, enabled]) => enabled === true).map(([key]) => featureLabel(key).text)
  const off = features.filter(([, enabled]) => enabled !== true).map(([key]) => featureLabel(key).text)
  if (limits.length + on.length + off.length === 0) return null
  return (
    <ul className="offer-includes" aria-label="الحدود والميزات">
      {[...limits, ...on].map((text) => (
        <li key={text} dir="auto">
          {text}
        </li>
      ))}
      {off.map((text) => (
        <li key={`off:${text}`} className="offer-off" dir="auto">
          {text} <span>({FEATURE_STATE.off})</span>
        </li>
      ))}
    </ul>
  )
}

function PlanPriceFigure({ plan }: { plan: PublicPlan }) {
  const parts = priceParts(plan.price?.amountMinor, plan.price?.currency)
  const unit = moneyUnit(parts.currency, plan.price?.billingPeriod)
  return <Figure value={parts.amount} unit={unit} label="السعر بعد التجربة" size="sm" />
}

/**
 * عروض التجربة: كل نظام قسم (اسمه في الشريط)، وباقاته صفوف بخطوط شعرية: الاسم والنشاط، السعر رقم، الحدود
 * والميزات كلام، والزرار على حافة النهاية. الزرار بييجي من برّه (`renderAction`). وتحتها قسم «قريباً».
 */
export function OfferCards({
  data,
  renderAction,
}: {
  data: Offers
  renderAction: (product: PublicProduct, plan: PublicPlan) => ReactNode
}) {
  return (
    <>
      {data.offers.map(({ product, plans }) => (
        <Section key={product.code} label={product.name} note={`${countPhrase(plans.length, NOUNS.plan)} بتجربة مجانية`}>
          <ul className="offer-list">
            {plans.map((plan) => (
              <li className="offer" key={`${plan.code}:${plan.activity ?? ''}`}>
                <div className="offer-name">
                  <h3>
                    <PlanName code={plan.code} />
                  </h3>
                  <p className="muted">{activityName(product, plan)}</p>
                  <p className="offer-trial">تجربة مجانية {daysPhrase(plan.trialDays)}</p>
                </div>
                <PlanPriceFigure plan={plan} />
                <PlanIncludes plan={plan} />
                <div className="offer-action">{renderAction(product, plan)}</div>
              </li>
            ))}
          </ul>
        </Section>
      ))}

      {data.comingSoon.length > 0 ? (
        <Section label="قريباً" note="الأنظمة دي مش متاح الاشتراك فيها لسه.">
          <ul className="soon-list">
            {data.comingSoon.map((product) => (
              <li key={product.code}>
                <span className="soon-name">{product.name}</span>
                <Status kind="pending">قريباً</Status>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </>
  )
}
