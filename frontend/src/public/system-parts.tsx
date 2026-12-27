import type { PublicPlan, PublicProduct } from '../api/company.ts'
import { IconForward, IconLayers, IconTruck } from '../components/icons.tsx'
import { PlanName, Status } from '../components/ui.tsx'
import { daysUnit } from '../lib/day-ruler.ts'
import { startingPrice, trialRange } from '../lib/public-plans.ts'
import { isSubscribable, plansHref, systemHref } from '../lib/public-catalog.ts'
import { Latin } from './parts.tsx'

// كل رقم هنا من الكتالوج العام، والأيقونات زينة بس (`aria-hidden`).

/** حالة النظام بالكلمة والمربع: «متاح» مليان، «قريباً» رمادي. */
export function SystemStatus({ product }: { product: PublicProduct }) {
  return isSubscribable(product) ? <Status kind="active">متاح</Status> : <Status kind="ended">قريباً</Status>
}

/** أيقونة النظام: زينة بس. STARK نظام شحن (شاحنة)؛ أي نظام تاني بياخد أيقونة محايدة، من غير تخمين لوظيفته. */
function SystemIcon({ code }: { code: string }) {
  return code === 'stark' ? <IconTruck size={40} /> : <IconLayers size={40} />
}

/**
 * الأنظمة: النظام المتاح عرض رئيسي بعرض الصفحة (`web-offer`): الأيقونة، الاسم، الحالة، الأنشطة شرايح، وحقايق
 * الكتالوج (أقل سعر شهري، مدة التجربة، عدد الباقات) والإجراءين. نظام «قريباً» شريط نحيف تحته (`web-soon`):
 * الاسم والحالة بس، من غير رابط ولا أي طريق للتسجيل ولا كلمة عن وظيفته. الكتالوج العام فيه الاسم والأنشطة
 * بس، فمفيش وصف مخترع. `headingLevel` مستوى عنوان اسم النظام.
 */
export function SystemsIndex({
  products,
  plansByProduct,
  headingLevel = 3,
  showPrice = true,
  primaryAction = true,
}: {
  products: readonly PublicProduct[]
  plansByProduct: Readonly<Record<string, readonly PublicPlan[]>>
  headingLevel?: 2 | 3
  /** «الباقات من» بيتعرض هنا؟ صفحة بتعرض السعر في مكان تاني بتقفله. */
  showPrice?: boolean
  /** زرار باقات أول نظام متاح مليان؟ الرئيسية بتقفله: الزرار المليان فيها للهيرو والختام بس. */
  primaryAction?: boolean
}) {
  const Name = headingLevel === 2 ? 'h2' : 'h3'
  const open = products.filter(isSubscribable)
  const soon = products.filter((product) => !isSubscribable(product))
  // زرار واحد مليان في القسم: باقات أول نظام متاح. الباقي أزرار بإطار.
  const firstOpen = primaryAction ? open[0]?.code : undefined
  return (
    <div className="web-index">
      {open.length === 0 ? null : (
        <ul className="web-offers">
          {open.map((product) => {
            const plans = plansByProduct[product.code] ?? []
            const price = showPrice ? startingPrice(plans) : null
            const trial = trialRange(plans)
            return (
              <li className="web-offer panel panel-holo" key={product.code} data-status={product.status}>
                <div className="web-offer-main">
                  <div className="web-index-head">
                    <span className="web-index-icon">
                      <SystemIcon code={product.code} />
                    </span>
                    <Name className="web-index-name">
                      <Latin>{product.name}</Latin>
                    </Name>
                    <p className="web-index-status">
                      <SystemStatus product={product} />
                    </p>
                  </div>
                  {product.activities.length > 0 ? (
                    <ul className="web-index-activities" aria-label="الأنشطة">
                      {product.activities.map((activity) => (
                        <li className="chip chip-fill" key={activity.code}>
                          {activity.name}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <p className="web-index-links">
                    <a className={product.code === firstOpen ? 'btn btn-primary' : 'btn'} href={plansHref({ product: product.code })}>
                      باقات {product.name}
                    </a>
                    <a className="btn" href={systemHref(product.code)}>
                      التفاصيل<span className="sr-only"> عن {product.name}</span>
                      <IconForward size={16} />
                    </a>
                  </p>
                </div>
                {price === null && trial === null && plans.length === 0 ? null : (
                  <dl className="web-offer-facts">
                    {price === null ? null : (
                      <div className="web-offer-fact web-offer-price">
                        <dt>الباقات من</dt>
                        <dd>
                          <span className="numeral">{price.amount}</span> <span className="web-offer-unit">{price.unit}</span>
                        </dd>
                      </div>
                    )}
                    {trial === null ? null : (
                      <div className="web-offer-fact">
                        <dt>{trial.min === trial.max ? 'تجربة مجانية' : 'تجربة مجانية لحد'}</dt>
                        <dd>
                          <span className="numeral">{trial.max}</span> <span className="web-offer-unit">{daysUnit(trial.max)}، من غير بيانات دفع</span>
                        </dd>
                      </div>
                    )}
                    {plans.length === 0 ? null : (
                      <div className="web-offer-fact">
                        <dt>الباقات</dt>
                        <dd>
                          <span className="numeral">{plans.length}</span>{' '}
                          <span className="web-offer-unit">
                            {plans.map((plan, index) => (
                              <span key={`${plan.code}:${plan.activity ?? ''}:${plan.version}`}>
                                {index === 0 ? '' : '، '}
                                <PlanName code={plan.code} />
                              </span>
                            ))}
                          </span>
                        </dd>
                      </div>
                    )}
                  </dl>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {soon.length === 0 ? null : (
        <ul className="web-soon-list" aria-label="أنظمة قريباً">
          {soon.map((product) => (
            <li className="web-soon" key={product.code} data-status={product.status}>
              <span className="web-soon-icon" aria-hidden="true">
                <IconLayers size={20} />
              </span>
              <Name className="web-soon-name">
                <Latin>{product.name}</Latin>
              </Name>
              <p className="web-soon-status">
                <SystemStatus product={product} />
              </p>
              <p className="web-soon-text">لسه مش متاح الاشتراك فيه.</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
