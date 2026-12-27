import { IconBack, IconCalendar, IconGauge, IconRepeat, IconShieldCheck } from '../components/icons.tsx'
import { EmptyState, Figure } from '../components/ui.tsx'
import { NOUNS, countPhrase } from '../lib/plural.ts'
import { daysUnit } from '../lib/day-ruler.ts'
import { startingPrice, trialRange } from '../lib/public-plans.ts'
import { findActivity, findVisibleProduct, isSubscribable, plansForActivity, plansHref, queryCode, systemHref } from '../lib/public-catalog.ts'
import { useSiteLocation } from '../lib/site-location.ts'
import { systemContent } from '../lib/system-content.ts'
import type { SystemContent } from '../lib/system-content.ts'
import { matchMarketingPath, pathOf } from '../lib/site-routes.ts'
import { CatalogView } from './CatalogView.tsx'
import { FilterLinks } from './FilterLinks.tsx'
import { Block, Intro, Latin } from './parts.tsx'
import { PlanList } from './plan-parts.tsx'
import { SystemStatus } from './system-parts.tsx'

const BackToSystems = () => (
  <a className="web-back" href="/systems">
    <IconBack size={16} />
    كل الأنظمة
  </a>
)

/**
 * «عن النظام»: وصف المالك ولقطات الشاشة من `lib/system-content.ts`. فاضي = القسم ما بيترسمش خالص (مفيش عنوان
 * فاضي ولا مكان محجوز). اللقطات من نفس الموقع، بمقاسها الحقيقي، ومؤجلة التحميل.
 */
export function SystemAbout({ name, content }: { name: string; content: SystemContent | null }) {
  if (content === null) return null
  return (
    <Block title={<>عن <Latin>{name}</Latin></>} id="system-about" className="web-system-about">
      {content.description.length === 0 ? null : (
        <div className="web-system-prose">
          {content.description.map((paragraph, index) => (
            <p key={index}>{paragraph}</p>
          ))}
        </div>
      )}
      {content.screenshots.length === 0 ? null : (
        <ul className="web-system-shots" data-count={Math.min(content.screenshots.length, 3)}>
          {content.screenshots.map((shot) => (
            <li key={shot.src}>
              <img className="web-system-shot" src={shot.src} alt={shot.alt} width={shot.width} height={shot.height} loading="lazy" decoding="async" />
            </li>
          ))}
        </ul>
      )}
    </Block>
  )
}

/**
 * الاشتراك بيشتغل إزاي: قواعد المنصة نفسها زي ما هي مطبّقة (نفس كلام صفحة شروط التجربة ولوحة الشركة)، مش
 * وصف لوظايف النظام. من غير أي رقم: الأرقام في صفوف الباقات.
 */
function SubscriptionRules() {
  const rules = [
    { icon: IconGauge, title: 'حدود الباقة مكتوبة', text: 'عدد المستخدمين وباقي الحدود والميزات مكتوبين على كل باقة قبل ما تسجّل.' },
    { icon: IconCalendar, title: 'تجربة من غير بيانات دفع', text: 'تجربة واحدة لكل شركة في النظام، ومدتها من الباقة اللي تختارها.' },
    { icon: IconRepeat, title: 'تجديد من غير دفع أونلاين', text: 'تاريخ النهاية والأيام المتبقية ظاهرين في لوحة شركتك، والتجديد بيتم عن طريق إدارة المنصة.' },
    { icon: IconShieldCheck, title: 'بيانات شركتك لوحدها', text: 'بيانات كل شركة مفصولة عن باقي الشركات على مستوى التطبيق.' },
  ] as const
  return (
    <Block title="الاشتراك بيشتغل إزاي" id="system-rules" className="web-system-rules">
      <ul className="web-rules">
        {rules.map((rule) => (
          <li className="panel" key={rule.title}>
            <span className="web-rule-icon" aria-hidden="true">
              <rule.icon size={24} />
            </span>
            <h3>{rule.title}</h3>
            <p>{rule.text}</p>
          </li>
        ))}
      </ul>
      <p className="web-section-more">
        التفاصيل الكاملة في <a href="/trial">شروط التجربة المجانية</a>.
      </p>
    </Block>
  )
}

/**
 * تفاصيل نظام (`/systems/<كود>?activity=<كود>`): الحقايق اللي في الكتالوج العام بس (الاسم، الحالة، «الباقات
 * من»، الأنشطة، أسماء الباقات، مدة التجربة) ورابط لجدول المقارنة. الكتالوج العام مفيهوش وصف للنظام، فمفيش وصف. الكود والنشاط
 * مدخلين من الرابط، فبيتراجعوا على الكتالوج: كود مش معروف (أو نظام معطّل) = «النظام ده مش موجود»، ونشاط
 * مش من أنشطة النظام بيتجاهل. نظام «قريباً» بيعرض الاسم والأنشطة بس، من غير باقات ولا تسجيل.
 */
export function SystemPage() {
  const location = useSiteLocation()
  const code = matchMarketingPath(pathOf(location))?.code ?? null
  const activityParam = queryCode(location, 'activity')
  return (
    <main className="web-page">
      <CatalogView framed>
        {({ products, plansByProduct }) => {
          const product = findVisibleProduct(products, code)
          if (product === null) {
            return (
              <>
                <Intro title="النظام ده مش موجود" rail={<BackToSystems />} />
                <div className="page web-body">
                  <EmptyState title="مفيش نظام بالرابط ده" text="ممكن الرابط يكون ناقص، أو النظام ما بقاش معروض.">
                    <a className="btn btn-primary" href="/systems">
                      شوف كل الأنظمة
                    </a>
                  </EmptyState>
                </div>
              </>
            )
          }
          const activity = findActivity(product, activityParam)
          const subscribable = isSubscribable(product)
          const all = subscribable ? (plansByProduct[product.code] ?? []) : []
          const plans = plansForActivity(all, activity)
          const price = startingPrice(all)
          const trial = trialRange(plans)
          const allTrial = trialRange(all)
          return (
            <>
              <Intro
                title={<Latin>{product.name}</Latin>}
                lead={subscribable ? null : 'النظام ده لسه مش متاح الاشتراك فيه. باقاته هتظهر هنا أول ما يتفتح.'}
                rail={
                  <>
                    <BackToSystems />
                    <span className="web-intro-status">
                      <SystemStatus product={product} />
                    </span>
                  </>
                }
              />

              {/* حقايق النظام من الكتالوج العام بس: أقل سعر، مدة التجربة، عدد الباقات والأنشطة. من غير وصف مخترع. */}
              {subscribable && all.length > 0 ? (
                <dl className="page web-system-facts" aria-label="حقايق النظام">
                  {price === null ? null : (
                    <div className="web-system-fact panel">
                      <dt>الباقات من</dt>
                      <dd>
                        <Figure value={price.amount} unit={price.unit} size="md" />
                      </dd>
                    </div>
                  )}
                  {allTrial === null ? null : (
                    <div className="web-system-fact panel">
                      <dt>تجربة مجانية</dt>
                      <dd>
                        <Figure value={allTrial.min === allTrial.max ? String(allTrial.max) : `${allTrial.min} - ${allTrial.max}`} unit={daysUnit(allTrial.max)} size="md" />
                      </dd>
                    </div>
                  )}
                  <div className="web-system-fact panel">
                    <dt>الباقات</dt>
                    <dd>
                      <Figure value={String(all.length)} size="md" />
                    </dd>
                  </div>
                  {product.activities.length === 0 ? null : (
                    <div className="web-system-fact panel">
                      <dt>الأنشطة</dt>
                      <dd>
                        <Figure value={String(product.activities.length)} unit={product.activities.map((item) => item.name).join('، ')} size="md" />
                      </dd>
                    </div>
                  )}
                </dl>
              ) : null}

              {/* مكان وصف المالك ولقطات الشاشة: بيترسم بس لما `lib/system-content.ts` يتملى. */}
              {systemContent(product.code) === null ? null : (
                <div className="page web-body">
                  <SystemAbout name={product.name} content={systemContent(product.code)} />
                </div>
              )}

              <div className="page web-body web-system">
                {subscribable ? (
                  <Block
                    title="الباقات"
                    note={trial === null ? undefined : `تجربة مجانية ${trial.min === trial.max ? countPhrase(trial.max, NOUNS.day) : `من ${trial.min} لـ ${countPhrase(trial.max, NOUNS.day)}`}، من غير بيانات دفع.`}
                    id="system-plans"
                    className="web-system-main"
                  >
                    {product.activities.length > 1 ? (
                      <FilterLinks
                        label="النشاط"
                        hideLabel
                        items={[
                          {
                            href: systemHref(product.code),
                            label: 'كل الأنشطة',
                            active: activity === null,
                          },
                          ...product.activities.map((item) => ({
                            href: systemHref(product.code, item.code),
                            label: item.name,
                            active: activity === item.code,
                          })),
                        ]}
                      />
                    ) : null}
                    {plans.length === 0 ? (
                      <EmptyState
                        title={activity === null ? 'مفيش باقات متاحة دلوقتي' : 'مفيش باقات للنشاط ده دلوقتي'}
                        text={activity === null ? 'باقات النظام ده لسه ما اتنشرتش.' : 'جرّب نشاط تاني من الاختيارات فوق.'}
                      />
                    ) : (
                      <>
                        <PlanList product={product} plans={plans} />
                        <div className="section-actions">
                          <a className="btn btn-primary" href={plansHref({ product: product.code, activity })}>
                            قارن الباقات والأسعار
                          </a>
                        </div>
                      </>
                    )}
                  </Block>
                ) : null}

                {/* الأنشطة: لوح لنظام «قريباً» بس. النظام المتاح أنشطته مكتوبة في صف الحقايق وفي اختيارات الباقات، فمفيش لوح مكرر جنبها. */}
                {!subscribable && product.activities.length > 0 ? (
                  <aside className="web-system-side panel" aria-labelledby="system-activities-title" id="system-activities">
                    <h2 className="panel-title" id="system-activities-title">
                      الأنشطة
                    </h2>
                    <ul className="web-chips">
                      {product.activities.map((item) => (
                        <li className="chip chip-fill" key={item.code}>
                          {item.name}
                        </li>
                      ))}
                    </ul>
                  </aside>
                ) : null}
              </div>

              {subscribable && all.length > 0 ? (
                <div className="page web-body web-system-after">
                  <SubscriptionRules />
                </div>
              ) : null}
            </>
          )
        }}
      </CatalogView>
    </main>
  )
}
