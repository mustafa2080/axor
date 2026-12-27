import type { PublicPlan, PublicProduct } from '../api/company.ts'
import { Figure, PlanName } from '../components/ui.tsx'
import { NOUNS, countPhrase } from '../lib/plural.ts'
import { planRows, priceView, trialActionLabel } from '../lib/public-plans.ts'
import { planActivityName, plansHref, trialLink } from '../lib/public-catalog.ts'

// كل رقم هنا من الكتالوج العام، والأيقونات زينة بس (`aria-hidden`).

/** زرار بدء التجربة لباقة، أو سبب مكتوب لو مفيش طريق (باقة من غير تجربة). الرابط بييجي من `trialLink` بس. */
export function PlanAction({ product, plan }: { product: PublicProduct; plan: PublicPlan }) {
  const href = trialLink(product, plan)
  if (href === null) return <span className="web-plan-none">من غير تجربة مجانية</span>
  return (
    <a className="btn" href={href}>
      {trialActionLabel(plan.trialDays)}
      <span className="sr-only">
        {' '}
        على باقة <PlanName code={plan.code} />
      </span>
    </a>
  )
}

/**
 * لوح باقة واحدة: الاسم والنشاط، السعر رقم كبير بعملته ومدته، مدة التجربة من أيام الباقة الحقيقية، الحدود
 * والميزات صفوف بخطوط وبالكلام، ثم الإجراء. هادي وواضح: من غير توهّج ولا حركة.
 */
export function PlanColumn({ product, plan, headingLevel = 3 }: { product: PublicProduct; plan: PublicPlan; headingLevel?: 2 | 3 }) {
  const Name = headingLevel === 2 ? 'h2' : 'h3'
  const price = priceView(plan.price)
  const rows = planRows(plan)
  return (
    <li className="web-plan panel">
      <div className="web-plan-head">
        <Name className="web-plan-title">
          <PlanName code={plan.code} />
        </Name>
        <p className="web-plan-activity">{planActivityName(product, plan)}</p>
      </div>
      <div className="web-plan-price">
        <Figure value={price.amount} unit={price.unit} size="lg" />
      </div>
      <div className="web-plan-trial">
        {plan.trialDays > 0 ? <p className="web-plan-trial-days">{countPhrase(plan.trialDays, NOUNS.day)} تجربة مجانية</p> : <p className="web-plan-none">من غير تجربة مجانية</p>}
      </div>
      {rows.length === 0 ? null : (
        <dl className="web-plan-rows">
          {rows.map((row) => (
            <div key={row.key} className={row.off ? 'web-plan-row web-plan-row-off' : 'web-plan-row'}>
              <dt dir={row.label.translated ? undefined : 'ltr'}>{row.label.text}</dt>
              <dd>{row.value.kind === 'count' ? <span className="numeral">{row.value.text}</span> : row.value.text}</dd>
            </div>
          ))}
        </dl>
      )}
      {trialLink(product, plan) === null ? null : (
        <div className="web-plan-action">
          <PlanAction product={product} plan={plan} />
        </div>
      )}
    </li>
  )
}

/**
 * الباقات صف لكل باقة جوه لوح واحد (صفحة النظام): الاسم والنشاط، مدة التجربة بالكلام، السعر، ورابط. السعر
 * بيتعرض بالتفصيل في صفحة الباقات؛ هنا سطر مختصر.
 */
export function PlanList({ product, plans }: { product: PublicProduct; plans: readonly PublicPlan[] }) {
  return (
    <ul className="web-planlist panel panel-flush">
      {plans.map((plan) => {
        const price = priceView(plan.price)
        const href = trialLink(product, plan)
        const rows = planRows(plan).filter((row) => !row.off)
        return (
          <li className="web-planlist-row" key={`${plan.code}:${plan.activity ?? ''}:${plan.version}`}>
            <h3 className="web-planlist-name">
              <PlanName code={plan.code} />
            </h3>
            <p className="web-planlist-text">
              {planActivityName(product, plan)}
              {plan.trialDays > 0 ? ` · ${countPhrase(plan.trialDays, NOUNS.day)} تجربة مجانية` : ' · من غير تجربة مجانية'}
            </p>
            {/* حدود وميزات الباقة زي ما هي في الكتالوج (نفس صفوف جدول المقارنة)، شرايح. */}
            {rows.length === 0 ? null : (
              <ul className="web-planlist-facts">
                {rows.map((row) => (
                  <li className="chip" key={row.key}>
                    <span dir={row.label.translated ? undefined : 'ltr'}>{row.label.text}</span>
                    {row.value.kind === 'count' ? <span className="numeral">{row.value.text}</span> : <span>{row.value.text}</span>}
                  </li>
                ))}
              </ul>
            )}
            <p className="web-planlist-price">
              {price.amount === null ? null : (
                <>
                  <span className="numeral">{price.amount}</span> {price.unit}
                </>
              )}
            </p>
            <p className="web-planlist-link">
              {href === null ? (
                <a className="btn btn-small" href={plansHref({ product: product.code })}>
                  التفاصيل
                  <span className="sr-only">
                    {' '}
                    عن باقة <PlanName code={plan.code} />
                  </span>
                </a>
              ) : (
                <a className="btn btn-small" href={href}>
                  {trialActionLabel(plan.trialDays)}
                  <span className="sr-only">
                    {' '}
                    على باقة <PlanName code={plan.code} />
                  </span>
                </a>
              )}
            </p>
          </li>
        )
      })}
    </ul>
  )
}

/** ألواح الباقات: لوح لكل باقة، لحد تلاتة في الصف. */
export function PlanColumns({ product, plans, headingLevel = 3 }: { product: PublicProduct; plans: readonly PublicPlan[]; headingLevel?: 2 | 3 }) {
  return (
    <ul className="web-plans" data-count={Math.min(plans.length, 3)}>
      {plans.map((plan) => (
        <PlanColumn key={`${plan.code}:${plan.activity ?? ''}:${plan.version}`} product={product} plan={plan} headingLevel={headingLevel} />
      ))}
    </ul>
  )
}

/**
 * أسعار الباقات بطاقات مختصرة (آخر الرئيسية): الاسم، النشاط، السعر الشهري من الخادم، مدة التجربة، ورابط.
 * باقة من غير طريق للتجربة رابطها بيودّي لصفحة الباقات.
 */
export function PlanPrices({ product, plans }: { product: PublicProduct; plans: readonly PublicPlan[] }) {
  return (
    <ul className="web-prices" data-count={Math.min(plans.length, 3)}>
      {plans.map((plan) => {
        const price = priceView(plan.price)
        const href = trialLink(product, plan)
        return (
          <li className="web-price panel panel-holo" key={`${plan.code}:${plan.activity ?? ''}:${plan.version}`}>
            <h3 className="web-price-name">
              <PlanName code={plan.code} />
            </h3>
            <p className="web-price-text">{planActivityName(product, plan)}</p>
            <p className="web-price-figure">
              {price.amount === null ? null : (
                <>
                  <span className="numeral">{price.amount}</span> {price.unit}
                </>
              )}
            </p>
            <p className="web-price-text">{plan.trialDays > 0 ? `${countPhrase(plan.trialDays, NOUNS.day)} تجربة مجانية` : 'من غير تجربة مجانية'}</p>
            <p className="web-price-link">
              <a className="btn btn-small" href={href ?? plansHref({ product: product.code })}>
                {href === null ? 'التفاصيل' : trialActionLabel(plan.trialDays)}
                <span className="sr-only">
                  {' '}
                  {href === null ? 'عن' : 'على'} باقة <PlanName code={plan.code} />
                </span>
              </a>
            </p>
          </li>
        )
      })}
    </ul>
  )
}
