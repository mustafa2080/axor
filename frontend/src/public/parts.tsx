import { useId } from 'react'
import type { ReactNode } from 'react'
import type { PublicPlan, PublicProduct } from '../api/company.ts'
import { IconFileText, IconForward, IconHome, IconKey, IconLayers, IconLifeBuoy, IconMail, IconReceipt, IconTruck } from '../components/icons.tsx'
import type { IconProps } from '../components/icons.tsx'
import { CircuitTrace, Figure, GridBackdrop, PlanName, Status } from '../components/ui.tsx'
import { NOUNS, countPhrase } from '../lib/plural.ts'
import { daysUnit } from '../lib/day-ruler.ts'
import { planRows, priceView, startingPrice, trialActionLabel, trialRange } from '../lib/public-plans.ts'
import { isSubscribable, planActivityName, plansHref, systemHref, trialLink } from '../lib/public-catalog.ts'
import { LOGIN_HREF } from '../lib/public-nav.ts'
import { MARKETING_PATHS } from '../lib/site-routes.ts'
import { LAYOUT_TEXT } from '../lib/page-texts.ts'
import { usePageTexts } from './useSiteTexts.ts'

// أجزاء مشتركة بين الصفحات العامة (ADR-0057، المرجع قسم 4): شريط رأس الصفحة الكحلي، القسم، بطاقات الأنظمة،
// وألواح الباقات. كل رقم فيها من الكتالوج العام، والأيقونات زينة بس (`aria-hidden`).

/** اسم لاتيني (STARK، AXOR) وسط كلام عربي: معزول عشان علامات الترقيم ما تنطّش. */
export function Latin({ children }: { children: ReactNode }) {
  return <bdi>{children}</bdi>
}

/**
 * رأس صفحة عامة: شريط كحلي غامق في الوضعين (`band-dark`) بعرض الصفحة كله، وراه شبكة خطوط وخط دايرة كهربية
 * في الركن. فيه رابط الرجوع أو الحالة (`rail`)، العنوان (h1)، جملة واحدة حقيقية، و`aside` على حافة النهاية
 * (رقم الصفحة) لو ليها واحد. لازم يتحط برّه `.page` عشان ياخد العرض كله.
 */
export function Intro({
  title,
  lead,
  rail,
  aside,
  titleId,
}: {
  title: ReactNode
  lead?: string | null
  rail?: ReactNode
  aside?: ReactNode
  titleId?: string
}) {
  const text = typeof lead === 'string' && lead.trim() !== '' ? lead : null
  return (
    <header className="web-intro band-dark has-backdrop">
      <GridBackdrop />
      <CircuitTrace variant="corner" className="web-intro-trace" />
      <div className="web-intro-inner">
        {rail === undefined || rail === null ? null : <div className="web-intro-rail">{rail}</div>}
        <div className="web-intro-body">
          <div className="web-intro-text">
            <h1 id={titleId}>{title}</h1>
            {text === null ? null : <p className="web-intro-lead">{text}</p>}
          </div>
          {aside === undefined || aside === null ? null : <div className="web-intro-aside">{aside}</div>}
        </div>
      </div>
    </header>
  )
}

/**
 * قسم في صفحة عامة: عنوان (h2 افتراضياً) وجملة اختيارية فوق المحتوى، و`aside` على حافة النهاية (رابط أو
 * تصفية). `center` للأقسام المتماثلة (صف الأيقونات). الأقسام بتظهر بحركة خفيفة لما تدخل الشاشة (`data-reveal`)؛
 * المحتوى موجود في الـ HTML من الأول وعمره ما بيستخبى من غير سكربت.
 */
export function Block({
  id,
  title,
  note,
  aside,
  center = false,
  headingLevel = 2,
  className,
  children,
}: {
  id?: string
  title?: ReactNode
  note?: string | null
  aside?: ReactNode
  center?: boolean
  headingLevel?: 2 | 3
  className?: string
  children: ReactNode
}) {
  const generated = useId()
  const titleId = title === undefined ? undefined : `${id ?? generated}-title`
  const Heading = headingLevel === 2 ? 'h2' : 'h3'
  const classes = ['web-section', center ? 'web-section-center' : '', className ?? ''].filter((part) => part !== '').join(' ')
  return (
    <section className={classes} id={id} aria-labelledby={titleId} aria-label={title === undefined ? (note ?? undefined) : undefined} data-reveal="">
      {title === undefined && (aside === undefined || aside === null) && (note === undefined || note === null) ? null : (
        <header className="web-section-head">
          <div className="web-section-heading">
            {title === undefined ? null : (
              <Heading className="web-section-title" id={titleId}>
                {title}
              </Heading>
            )}
            {note === undefined || note === null || note.trim() === '' ? null : <p className="web-section-note">{note}</p>}
          </div>
          {aside === undefined || aside === null ? null : <div className="web-section-aside">{aside}</div>}
        </header>
      )}
      {children}
    </section>
  )
}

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

/**
 * شريط ختام مشترك للصفحات القصيرة (الأسئلة، تواصل، الأنظمة، صفحة النظام، الشروط، الخصوصية، 404): دعوة للتجربة
 * ورابط للباقات، فالصفحة ما بتخلصش على فراغ. من غير أي رقم: الأسعار ومدة التجربة في صفحاتهم.
 */
export function SiteClosing() {
  const t = usePageTexts('layout', LAYOUT_TEXT)
  return (
    <aside className="web-endband band-dark has-backdrop" aria-label="ابدأ مع AXOR">
      <GridBackdrop />
      <div className="web-endband-inner">
        <div className="web-endband-text">
          {/* فقرة مش عنوان: الشريط بيظهر كمان في هيكل التحميل قبل ما h1 الصفحة يوصل. */}
          <p className="web-endband-title">{t.closingTitle}</p>
          <p>{t.closingText}</p>
        </div>
        <div className="web-endband-actions">
          <a className="btn btn-lg btn-primary" href={MARKETING_PATHS.plans}>
            {t.closingPlans}
          </a>
          <a className="btn btn-lg" href={MARKETING_PATHS.trial}>
            {t.closingTrial}
          </a>
        </div>
      </div>
    </aside>
  )
}

/** طريق لصفحة موجودة فعلاً: أيقونة، عنوان، جملة واحدة حقيقية. */
export interface SiteRoute {
  key: string
  href: string
  title: string
  text: string
  icon: (props: IconProps) => ReactNode
}

/** كل الطرق اللي الصفحات القصيرة بتعرضها. كل رابط صفحته موجودة (نفس مسارات `site-routes.ts`). */
const SITE_ROUTES = {
  home: { href: MARKETING_PATHS.home, title: 'الرئيسية', text: 'ارجع لأول الموقع.', icon: IconHome },
  faq: { href: MARKETING_PATHS.faq, title: 'الأسئلة الشائعة', text: 'إجابات الأسئلة اللي بتتكرر.', icon: IconLifeBuoy },
  contact: { href: MARKETING_PATHS.contact, title: 'تواصل معنا', text: 'كل طرق التواصل المتاحة.', icon: IconMail },
  plans: { href: MARKETING_PATHS.plans, title: 'الباقات والأسعار', text: 'السعر والحدود والميزات، وزرار بدء التجربة على كل باقة.', icon: IconReceipt },
  trial: { href: MARKETING_PATHS.trial, title: 'شروط التجربة المجانية', text: 'إزاي التجربة بتشتغل ومدتها لكل باقة.', icon: IconFileText },
  systems: { href: MARKETING_PATHS.systems, title: 'الأنظمة', text: 'النظام المتاح دلوقتي واللي جاي بعده.', icon: IconLayers },
  login: { href: LOGIN_HREF, title: 'عندك حساب؟ ادخل', text: 'اشتراكاتك وأعضاء شركتك وبياناتها في لوحة الشركة.', icon: IconKey },
} as const satisfies Record<string, Omit<SiteRoute, 'key'>>
export type SiteRouteKey = keyof typeof SITE_ROUTES

function siteRoutes(keys: readonly SiteRouteKey[]): SiteRoute[] {
  return keys.map((key) => ({ key, ...SITE_ROUTES[key] }))
}

/**
 * بطاقات طرق: كل بطاقة رابط كامل لصفحة موجودة. `compact` صفوف جوه لوح (جنب الأسئلة)؛ من غيرها شبكة بطاقات
 * هولوجرام بعرض الصفحة. من غير أي رقم أو بيانات تواصل.
 */
export function RouteCards({ routes: keys, compact = false }: { routes: readonly SiteRouteKey[]; compact?: boolean }) {
  const routes = siteRoutes(keys)
  return (
    <ul className={compact ? 'web-routes web-routes-compact' : 'web-routes'} data-count={Math.min(routes.length, 4)}>
      {routes.map((route) => {
        const Icon = route.icon
        return (
          <li key={route.key}>
            <a className={compact ? 'web-route' : 'web-route panel panel-holo'} href={route.href}>
              <span className="web-route-icon" aria-hidden="true">
                <Icon size={24} />
              </span>
              <span className="web-route-text">
                <span className="web-route-title">{route.title}</span>
                <span className="web-route-note">{route.text}</span>
              </span>
              <span className="web-route-go" aria-hidden="true">
                <IconForward size={16} />
              </span>
            </a>
          </li>
        )
      })}
    </ul>
  )
}
