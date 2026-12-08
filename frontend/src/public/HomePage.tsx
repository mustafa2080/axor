import type { MouseEvent, ReactNode } from 'react'
import { IconBarChart, IconBox, IconBuilding, IconChevronForward, IconCircleCheck, IconForward, IconLayers, IconRepeat, IconShieldCheck, IconTruck } from '../components/icons.tsx'
import type { IconProps } from '../components/icons.tsx'
import { CircuitTrace, GlowLink, GridBackdrop } from '../components/ui.tsx'
import { DEFAULT_HOME } from '../lib/home-content.ts'
import type { GalleryItem, HomeContent, PointIcon, Split, SplitLink } from '../lib/home-content.ts'
import type { FaqContent } from '../lib/page-content.ts'
import { isSubscribable, plansHref, visibleProducts } from '../lib/public-catalog.ts'
import { LOGIN_HREF, WORLD_LINK } from '../lib/public-nav.ts'
import { NOUNS, countPhrase } from '../lib/plural.ts'
import { catalogTrial } from '../lib/public-plans.ts'
import { MARKETING_PATHS } from '../lib/site-routes.ts'
import RobotStage from '../three/RobotStage.tsx'
import { SplitArt } from './HomeArt.tsx'
import { Picture } from './Picture.tsx'
import { splitHeadline } from './headline.ts'
import { Block, Latin, PlanPrices, SystemStatus, SystemsIndex } from './parts.tsx'
import { useHomeContent } from './useHomeContent.ts'
import { usePageContent } from './usePageContent.ts'
import { usePublicCatalog } from './usePublicCatalog.ts'
import type { CatalogState } from './usePublicCatalog.ts'
import { useReveal } from './useReveal.ts'

/**
 * الصفحة الرئيسية للزائر (ADR-0023 وADR-0057، المرجع قسم 4). العنوان والنصوص والصور والأسئلة من لوحة الإدارة
 * (ADR-0027) وليهم افتراضي؛ الأنظمة والباقات والحقائق من الكتالوج العام. مفيش رقم ولا اسم مخترع: اللي مش
 * موجود (كتالوج فاضي، معرض من غير صور، أسئلة ما اتنشرتش) قسمه ما بيترسمش. الصور رسوم توضيحية مش صور منتج.
 */

/** أقصى عدد باقات وأسئلة في الرئيسية؛ الباقي في صفحته. */
const HOME_PLANS_LIMIT = 3
export const HOME_FAQ_LIMIT = 4
/** أقل من كده قسم الأسئلة ما بيترسمش في الرئيسية (سؤالين لوحدهم قسم فاضي)؛ صفحة الأسئلة نفسها بتعرضهم. */
export const HOME_FAQ_MIN = 4

/** عرض صورة المعرض في الشبكة: عمودين على الموبايل، وأربعة على الشاشات الواسعة. */
const PHOTO_SIZES = '(min-width: 960px) 25vw, 50vw'
/** النص البديل لروبوت الهيرو (نفس وصف المرشد في عالم AXOR). */
const HERO_ROBOT_ALT = 'روبوت أبيض ودود بعيون سماوية مدوّرة بيشاور على لوح فيه أنظمة AXOR'
/** صورة الهيرو بعرض الشاشة؛ وصورة قسم «صورة ونص» نص الصفحة من 960px. */
const HERO_SIZES = '100vw'
const SPLIT_SIZES = '(min-width: 1280px) 608px, (min-width: 960px) 48vw, 100vw'

const POINT_ICON: Record<PointIcon, (props: IconProps) => ReactNode> = {
  building: IconBuilding,
  shield: IconShieldCheck,
  box: IconBox,
  layers: IconLayers,
  repeat: IconRepeat,
}

/** وجهة ونص رابط قسم «صورة ونص». «عالم AXOR» بيظهر بس لو صفحته موجودة. */
function splitTarget(link: SplitLink): { href: string; label: string } | null {
  if (link === 'plans') return { href: MARKETING_PATHS.plans, label: 'شوف الباقات' }
  if (link === 'trial') return { href: MARKETING_PATHS.trial, label: 'شروط التجربة المجانية' }
  if (link === 'systems') return { href: MARKETING_PATHS.systems, label: 'شوف الأنظمة' }
  if (link === 'world' && WORLD_LINK !== null) return { href: WORLD_LINK.href, label: 'اكتشف عالم AXOR' }
  return null
}

/** رابط داخلي. في المعاينة جوه لوحة الإدارة بيتعطّل عشان الضغط عليه ما يخرّجش المدير من الصفحة. */
function Link({ href, className, preview, children }: { href: string; className?: string; preview: boolean; children: ReactNode }) {
  const stop = preview ? (event: MouseEvent) => event.preventDefault() : undefined
  return (
    <a className={className} href={href} onClick={stop} tabIndex={preview ? -1 : undefined}>
      {children}
    </a>
  )
}

/**
 * سطر واحد تحت أزرار الهيرو: قاعدة التجربة من الكتالوج العام («تجربة مجانية 14 يوم، من غير بيانات دفع»). السعر
 * مش هنا: «الباقات من» بيتعرض مرة واحدة في الصفحة، في عرض النظام نفسه تحت الهيرو. من غير تجربة في الكتالوج
 * مفيش سطر.
 */
export function HeroNote({ catalog }: { catalog: CatalogState | null }) {
  const trial = catalogTrial(catalog !== null && catalog.status === 'ready' ? catalog : null)
  if (trial === null) return null
  return (
    <p className="web-hero-note">
      <IconCircleCheck size={20} />
      <span>
        تجربة مجانية {trial.min === trial.max ? '' : 'لحد '}
        {countPhrase(trial.max, NOUNS.day)}، من غير بيانات دفع
      </span>
    </p>
  )
}

/**
 * ألواح الهولوجرام اللي الروبوت بيشاور عليها: اللوح الرئيسي فيه الأنظمة المعروضة بأسمائها وحالتها من الكتالوج
 * العام (والكتالوج لسه ما وصلش: خطوط مكانها بنفس المقاس، فمفيش حاجة بتتزحزح)، وجنبه لوحين صغيرين بأيقونة
 * وخطوط. زينة (`aria-hidden`): نفس المعلومة مكتوبة في قسم الأنظمة تحت الهيرو.
 */
function HeroHolo({ catalog }: { catalog: CatalogState | null }) {
  const products = catalog !== null && catalog.status === 'ready' ? visibleProducts(catalog.products).slice(0, 2) : []
  return (
    <>
      <div className="web-hero-holo web-hero-holo-main float" aria-hidden="true">
        <span className="web-hero-holo-bar">
          <span />
          <span />
          <span />
        </span>
        <ul className="web-hero-holo-rows">
          {products.length === 0
            ? [0, 1].map((index) => (
                <li key={index}>
                  {index === 0 ? <IconTruck size={24} /> : <IconLayers size={24} />}
                  <span className="web-hero-holo-line" />
                </li>
              ))
            : products.map((product) => (
                <li key={product.code} data-open={isSubscribable(product) ? 'true' : 'false'}>
                  {product.code === 'stark' ? <IconTruck size={24} /> : <IconLayers size={24} />}
                  <span className="web-hero-holo-name">
                    <Latin>{product.name}</Latin>
                  </span>
                  <SystemStatus product={product} />
                </li>
              ))}
        </ul>
      </div>
      <span className="web-hero-holo web-hero-holo-b float float-late" aria-hidden="true">
        <IconBarChart size={40} />
        <span className="web-hero-holo-lines" />
      </span>
      <span className="web-hero-holo web-hero-holo-c float" aria-hidden="true">
        <IconShieldCheck size={40} />
      </span>
    </>
  )
}

/** الأنظمة من الكتالوج العام (نفس مصدر صفحة الأنظمة). القسم بيختفي لو الكتالوج لسه بيحمّل أو فشل أو فاضي. */
function LiveSystems({ catalog }: { catalog: CatalogState }) {
  if (catalog.status !== 'ready') return null
  const products = visibleProducts(catalog.products)
  if (products.length === 0) return null
  return (
    <Block title="الأنظمة" note="كل نظام ليه باقاته وتجربته، وكلهم تحت حساب شركتك." id="home-systems">
      {/* «الباقات من» بيتعرض هنا بس في الصفحة (مش في الهيرو). الزرار المليان للهيرو والختام. */}
      <SystemsIndex products={products} plansByProduct={catalog.plansByProduct} primaryAction={false} />
    </Block>
  )
}

/**
 * قسم «رسم ونص»: عنوان وجملة من محتوى الموقع ورابط لصفحة موجودة، وجنبهم لوح مرسوم من كود الموقع حسب الرابط
 * (`SplitArt`). لو المالك حط صورة للقسم بتتعرض مكان الرسم. الأقسام بتتبادل الجهة.
 */
function SplitSection({ split, index, preview, catalog }: { split: Split; index: number; preview: boolean; catalog: CatalogState | null }) {
  const target = splitTarget(split.link)
  const titleId = `home-split-${index + 1}-title`
  return (
    <section className="web-split" data-flip={index % 2 === 1 ? 'true' : undefined} aria-labelledby={titleId} data-reveal="">
      {split.image === undefined ? (
        <SplitArt link={split.link} catalog={catalog} />
      ) : (
        <div className="web-split-media">
          <Picture key={split.image.url} image={split.image} sizes={SPLIT_SIZES} className="web-split-img" />
        </div>
      )}
      <div className="web-split-text">
        <h2 id={titleId}>{split.title}</h2>
        <p>{split.text}</p>
        {target === null ? null : (
          <Link className="btn" href={target.href} preview={preview}>
            {target.label}
            <IconForward size={16} />
          </Link>
        )}
      </div>
    </section>
  )
}

/**
 * آخر قسم في الصفحة: شريط كحلي فيه قاعدة التجربة من الكتالوج («تجربة 14 يوم، من غير بيانات دفع»)، وتحتها
 * باقات أول نظام متاح الاشتراك فيه بأسعار الخادم الفعلية (لحد HOME_PLANS_LIMIT)، والدعوة الأخيرة. من غير
 * كتالوج (المعاينة، تحميل، فشل، فاضي): الجملة والإجراء بس، من غير أرقام.
 */
function Closing({ title, button, catalog, preview }: { title: string; button: string; catalog: CatalogState | null; preview: boolean }) {
  const ready = catalog !== null && catalog.status === 'ready' ? catalog : null
  const product = ready === null ? undefined : visibleProducts(ready.products).find((item) => isSubscribable(item) && (ready.plansByProduct[item.code] ?? []).length > 0)
  const all = ready === null || product === undefined ? [] : (ready.plansByProduct[product.code] ?? [])
  const trial = catalogTrial(ready)
  return (
    <section className="web-closing band-dark has-backdrop" id="home-start" aria-labelledby="home-start-title" data-reveal="">
      <GridBackdrop />
      <div className="web-closing-inner">
        <h2 id="home-start-title">{title}</h2>
        <p className="web-closing-rule">
          {trial === null ? 'التسجيل بياخد دقايق، والتجربة المجانية من غير بيانات دفع.' : `تجربة ${trial.min === trial.max ? '' : 'لحد '}${countPhrase(trial.max, NOUNS.day)}، من غير بيانات دفع.`}
        </p>
        {product === undefined ? null : (
          <div id="home-plans" className="web-closing-plans">
            <PlanPrices product={product} plans={all.slice(0, HOME_PLANS_LIMIT)} />
          </div>
        )}
        <div className="web-closing-actions">
          {/* الدعوة الأخيرة زرار مليان (الزرار المتوهّج بإطار للهيرو بس). */}
          <Link className="btn btn-lg btn-primary" href={MARKETING_PATHS.plans} preview={preview}>
            {button}
            <IconChevronForward size={20} />
          </Link>
          {product === undefined ? null : (
            <a className="text-link" href={plansHref({ product: product.code })}>
              {all.length > HOME_PLANS_LIMIT ? 'كل الباقات في جدول المقارنة' : 'قارن الحدود والميزات في جدول'}
            </a>
          )}
        </div>
      </div>
    </section>
  )
}

/** المعرض: بيترسم بس لما المالك يحط صور من محرر الموقع. شبكة صور بزوايا مدوّرة، والتعليق تحت كل صورة. */
export function HomeGallery({ title, items }: { title: string; items: readonly GalleryItem[] }) {
  if (items.length === 0) return null
  return (
    <Block title={title} id="home-gallery">
      <ul className="web-gallery" data-count={items.length}>
        {items.map((item, index) => (
          <li key={`${index}-${item.url}`}>
            <figure className="web-gallery-item">
              <Picture key={item.url} image={item} sizes={PHOTO_SIZES} className="web-gallery-photo" externalSize={{ width: 640, height: 640 }} />
              <figcaption>{item.caption}</figcaption>
            </figure>
          </li>
        ))}
      </ul>
    </Block>
  )
}

/**
 * أول كام سؤال من صفحة الأسئلة الشائعة المنشورة، `details` أصلي. من غير نص افتراضي: لو ما اتنشرتش، أو فيها أقل
 * من HOME_FAQ_MIN أسئلة، القسم مش بيظهر.
 */
export function HomeFaq({ content }: { content: FaqContent }) {
  if (content.items.length < HOME_FAQ_MIN) return null
  const items = content.items.slice(0, HOME_FAQ_LIMIT)
  return (
    <Block
      title={content.title}
      id="home-faq"
      className="web-section-narrow"
      aside={
        content.items.length > items.length ? (
          <a className="text-link" href="/faq">
            كل الأسئلة
            <IconForward size={16} />
          </a>
        ) : null
      }
    >
      <ul className="web-faq">
        {items.map((item, index) => (
          <li key={`${index}-${item.question}`}>
            <details>
              <summary>{item.question}</summary>
              {item.answer.map((paragraph, line) => (
                <p key={line}>{paragraph}</p>
              ))}
            </details>
          </li>
        ))}
      </ul>
    </Block>
  )
}

function LiveFaq() {
  const state = usePageContent('faq')
  if (state.status !== 'ready' || state.content === null) return null
  return <HomeFaq content={state.content} />
}

/**
 * عرض المحتوى. نفسه بيتستخدم في الصفحة العامة وفي معاينة لوحة الإدارة (`preview`)، فاللي المدير بيشوفه
 * قبل الحفظ هو اللي الزائر هيشوفه بعده. الترتيب (المرجع، قسم 4): هيرو (خلفية، روبوت مجسّم 3D بيشاور على
 * ألواح هولوجرام فيها الأنظمة، العنوان بسطر تاني ملوّن، الدعوتين، وسطر قاعدة التجربة) ← النظامين ← «ليه AXOR» صف أيقونات ← «إزاي تبدأ» خطوات
 * موصولة بخط ← أقسام «رسم ونص» ← المعرض (لو فيه صور) ← الأسئلة (لو 4 أو أكتر) ← الدعوة الأخيرة بأسعار
 * الباقات. مفيش قسم خدمات: AXOR بيعرض نظامين مش قايمة خدمات.
 */
export function HomeView({
  content,
  preview = false,
  catalog = null,
  loading = false,
}: {
  content: HomeContent
  preview?: boolean
  /**
   * المحتوى لسه بيحمّل: الهيرو بس (الخلفية والروبوت ومكان النص)، بنفس العناصر اللي هتفضل بعد ما المحتوى يوصل،
   * فالصورة والمجسّم ما بيتبدّلوش ولا حاجة ظاهرة بتتحرك.
   */
  loading?: boolean
  /** الكتالوج العام للأقسام الحيّة (الحقائق والأنظمة والباقات). المعاينة في لوحة الإدارة ما بتبعتوش. */
  catalog?: CatalogState | null
}) {
  const { hero, steps, points, splits, gallery, final } = content
  const Root = preview ? 'div' : 'main'
  const headline = splitHeadline(hero.title)
  useReveal(`${catalog === null ? 'none' : catalog.status}:${splits.items.length}:${gallery.items.length}`)

  return (
    <Root className={preview ? 'home home-preview' : 'home'}>
      <section className={loading ? 'web-hero web-hero-loading band-dark' : 'web-hero band-dark'} aria-labelledby="home-title">
        <div className="web-hero-media">
          <Picture key={hero.image.url} image={loading ? { url: hero.image.url, alt: '' } : hero.image} sizes={HERO_SIZES} className="web-hero-img" eager externalSize={{ width: 1920, height: 1080 }} />
        </div>
        {loading ? null : <CircuitTrace variant="corner" draw className="web-hero-trace" />}
        <div className="web-hero-inner">
          {/* الروبوت مجسّم 3D حي (ADR-0058): بيحيّي أول ما يظهر وبعدها بيرجع لحركة الوقوف. الكود التقيل بيتحمّل
              بعد أول رسم، والـ HTML الجاهز فيه الصورة الثابتة بس. في معاينة لوحة الإدارة مكانه فاضي (مفيش WebGL
              في اللوحات). */}
          <div className="web-hero-robot">
            {preview ? null : <RobotStage clip="point" pose="pointing" alt={HERO_ROBOT_ALT} floor yaw={0.3} />}
            {preview ? null : <HeroHolo catalog={catalog} />}
          </div>
          {/* العنوان (h1) والنص والأزرار موجودين من أول لحظة، حتى في الـ HTML الجاهز اللي من غير بيانات: وهو بيحمّل
              بيتعرض المحتوى الافتراضي في نفس المكان والمقاس، فمفيش صفحة من غير h1 ومفيش إزاحة لما المحتوى يوصل. */}
          <div className="web-hero-text">
            <h1 id="home-title">
              {headline.first}
              {headline.accent === null ? null : (
                <>
                  {' '}
                  <span className="web-hero-accent accent-line">{headline.accent}</span>
                </>
              )}
            </h1>
            <p className="web-hero-lead">{hero.lead}</p>
            <div className="web-hero-actions">
              <Link className="btn btn-lg btn-primary" href={MARKETING_PATHS.plans} preview={preview}>
                {hero.primaryLabel}
              </Link>
              {WORLD_LINK === null ? null : preview ? (
                <Link className="btn btn-glow btn-lg" href={WORLD_LINK.href} preview>
                  اكتشف عالم AXOR
                  <IconChevronForward size={20} />
                </Link>
              ) : (
                <GlowLink href={WORLD_LINK.href} breathe>
                  اكتشف عالم AXOR
                </GlowLink>
              )}
              <Link className="text-link web-hero-login" href={LOGIN_HREF} preview={preview}>
                {hero.secondaryLabel}
              </Link>
            </div>
            {/* مكان السطر محجوز بنفس ارتفاعه والكتالوج لسه بيحمّل، فمفيش حاجة بتتزحزح لما يوصل. */}
            <div className="web-hero-foot">{loading ? null : <HeroNote catalog={catalog} />}</div>
          </div>
        </div>
      </section>

      {loading ? null : (
        <>
          {catalog === null ? null : <LiveSystems catalog={catalog} />}

          <Block title={points.title} id="home-why" center>
            <ul className="web-why">
              {points.items.map((point, index) => {
                const Icon = POINT_ICON[point.icon]
                return (
                  <li key={`${index}-${point.title}`}>
                    <span className="web-why-icon">
                      <Icon size={40} />
                    </span>
                    <h3>{point.title}</h3>
                    <p>{point.text}</p>
                  </li>
                )
              })}
            </ul>
          </Block>

          <Block title={steps.title} id="home-steps">
            <div className="web-steps">
              <CircuitTrace variant="steps" className="web-steps-trace" />
              <ol className="web-steps-list" data-count={Math.min(steps.items.length, 4)}>
                {steps.items.map((step, index) => (
                  <li key={`${index}-${step.title}`}>
                    <span className="web-step-no" aria-hidden="true">
                      {index + 1}
                    </span>
                    <h3>{step.title}</h3>
                    <p>{step.text}</p>
                  </li>
                ))}
              </ol>
            </div>
          </Block>

          {splits.items.length === 0 ? null : (
            <div className="web-splits">
              {splits.items.map((split, index) => (
                <SplitSection key={`${index}-${split.title}`} split={split} index={index} preview={preview} catalog={catalog} />
              ))}
            </div>
          )}

          <HomeGallery title={gallery.title} items={gallery.items} />

          {preview ? null : <LiveFaq />}

          <Closing title={final.title} button={final.button} catalog={catalog} preview={preview} />
        </>
      )}
    </Root>
  )
}

export function HomePage() {
  const state = useHomeContent()
  const { state: catalog } = usePublicCatalog()
  // وهو بيحمّل: الهيرو بنفس ارتفاعه وعناصره (الصورة الافتراضية موجودة في الـ HTML الجاهز نفسه، فالمتصفح بيبدأ
  // يحمّلها من أول لحظة)، ولما المحتوى يوصل اللي تحته بس هو اللي بيتغيّر.
  if (state.status === 'loading') return <HomeView content={DEFAULT_HOME} catalog={catalog} loading />
  return <HomeView content={state.content} catalog={catalog} />
}
