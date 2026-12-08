import type { PublicProduct } from '../../api/company.ts'
import { IconForward, IconLayers } from '../../components/icons.tsx'
import { CircuitTrace, GridBackdrop } from '../../components/motifs.tsx'
import { Status } from '../../components/ui.tsx'
import { isSubscribable } from '../../lib/public-catalog.ts'
import { MARKETING_PATHS, systemPath } from '../../lib/site-routes.ts'
import type { WorldContent, WorldKey, WorldPageContent } from '../../lib/world-content.ts'
import { Latin } from '../parts.tsx'
import type { CatalogState } from '../usePublicCatalog.ts'
import { WORLD_ICON, showsSystemLink, systemName, systemOf, worldPath } from './world-helpers.ts'

// أجزاء مشتركة بين صفحات العوالم: الصور، شريط العوالم، رأس الصفحة، وشريط «كمّل الجولة».

const WORLD_IMAGE_BASE = '/images/world'

/**
 * صورة توضيحية بنسخ WebP وJPG وكل عروضها، وأبعاد مكتوبة. `eager` لصورة واحدة في الصفحة (الـ LCP)، والباقي lazy.
 * `base` لمجموعة تانية (`/images/ai`).
 */
export function WorldPicture({
  name,
  alt,
  sizes,
  widths = [480, 960, 1440],
  ratio = [3, 2],
  base = WORLD_IMAGE_BASE,
  eager = false,
  className,
}: {
  name: string
  alt: string
  sizes: string
  widths?: readonly number[]
  ratio?: readonly [number, number]
  base?: string
  eager?: boolean
  className?: string
}) {
  const set = (ext: string) => widths.map((width) => `${base}/${name}-${width}.${ext} ${width}w`).join(', ')
  const middle = widths[Math.floor(widths.length / 2)] ?? 960
  return (
    <picture className={className}>
      <source type="image/webp" srcSet={set('webp')} sizes={sizes} />
      <img
        src={`${base}/${name}-${middle}.jpg`}
        srcSet={set('jpg')}
        sizes={sizes}
        width={middle}
        height={Math.round((middle * ratio[1]) / ratio[0])}
        alt={alt}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        fetchPriority={eager ? 'high' : undefined}
      />
    </picture>
  )
}

/** العوالم اللي في الشريط: المدخل والخمس عوالم. عالمين «حلول الأعمال» (الشحن، وأصحاب الأعمال) تحته في صف تاني. */
const CHROME_WORLDS: readonly WorldKey[] = ['hub', 'future', 'ai', 'business', 'innovation', 'vision']
const BUSINESS_WORLDS: readonly WorldKey[] = ['logistics', 'owner']
const inBusiness = (key: WorldKey) => key === 'business' || BUSINESS_WORLDS.includes(key)

/**
 * شريط العوالم: المدخل والخمس عوالم (نفس العدد اللي المدخل بيقوله)، والمخرج الدايم «الأنظمة والباقات». جوه
 * «حلول الأعمال» بيظهر صف تاني بعالميه. العالم الحالي `aria-current="page"`، و«حلول الأعمال» فوق عالم من
 * عالميه `aria-current="true"`.
 */
export function WorldChrome({ content, current }: { content: WorldContent; current: WorldKey }) {
  return (
    <nav className="world-chrome" aria-label={content.chrome.navLabel}>
      <div className="world-chrome-row">
        <ul className="world-chrome-links">
          {CHROME_WORLDS.map((key) => (
            <li key={key}>
              <a href={worldPath(key)} aria-current={key === current ? 'page' : key === 'business' && inBusiness(current) ? 'true' : undefined}>
                {content[key].nav}
              </a>
            </li>
          ))}
        </ul>
        <a className="btn btn-small world-chrome-exit" href={MARKETING_PATHS.systems}>
          <IconLayers />
          {content.chrome.exit}
        </a>
      </div>
      {inBusiness(current) ? (
        <ul className="world-chrome-links world-chrome-sub" aria-label={content.business.nav}>
          {BUSINESS_WORLDS.map((key) => (
            <li key={key}>
              <a href={worldPath(key)} aria-current={key === current ? 'page' : undefined}>
                {content[key].nav}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </nav>
  )
}

/**
 * زخارف رأس العالم، نفس لغة هيرو الرئيسية: شبكة خافتة وخط دايرة بيترسم مرة واحدة. CSS وSVG بس، من غير أي طلب
 * شبكة. `grid={false}` للرؤوس اللي وراها صورة. القسم الأب لازم يبقى عليه `has-backdrop` لو فيه شبكة.
 */
export function HeroMotifs({ grid = true }: { grid?: boolean }) {
  return (
    <>
      {grid ? <GridBackdrop /> : null}
      <CircuitTrace variant="corner" draw className="world-hero-trace" />
    </>
  )
}

/** عنوان الصفحة (h1 واحد) وسطر الإبراز والجملة التمهيدية. */
export function WorldHeading({ page }: { page: WorldPageContent }) {
  return (
    <div className="world-heading">
      <h1 id="world-title">
        {page.title}
        {page.accent === null ? null : <span className="accent-line world-heading-accent">{page.accent}</span>}
      </h1>
      <p className="world-lead">{page.lead}</p>
    </div>
  )
}

/** حالة النظام زي ما هي في الكتالوج. من غير كتالوج مفيش حالة (ما بنخمّنش). */
export function SystemState({ product, content }: { product: PublicProduct | null; content: WorldContent }) {
  if (product === null) return null
  return isSubscribable(product) ? <Status kind="active">{content.hub.available}</Status> : <Status kind="ended">{content.hub.comingSoon}</Status>
}

/**
 * آخر كل عالم: العالم اللي بعده، النظام اللي الإرشاد بيخلص عنده، والمخرج الدايم. المعلومات الحقيقية عن الأنظمة
 * دايماً على بعد ضغطة واحدة.
 */
export function Onward({ content, world, catalog }: { content: WorldContent; world: WorldKey; catalog: CatalogState }) {
  const { next, system } = content[world].onward
  const Icon = WORLD_ICON[next]
  const product = systemOf(catalog, system)
  return (
    <nav className="world-onward" aria-label="كمّل الجولة">
      <a className="world-onward-next" href={worldPath(next)}>
        <span className="world-onward-icon">
          <Icon size={24} />
        </span>
        <span className="world-onward-label">{content.guide.onwardNext}</span>
        <span className="world-onward-name">{content[next].nav}</span>
        <IconForward size={20} />
      </a>
      <div className="world-onward-links">
        {/* نظام حالته «قريباً» مفيش دعوة تشوفه. */}
        {showsSystemLink(system, catalog) ? (
          <a className="btn" href={systemPath(system)}>
            {content.guide.onwardSystem} <Latin>{systemName(product, system)}</Latin>
          </a>
        ) : null}
        <a className="btn" href={MARKETING_PATHS.plans}>
          {content.hub.plansLink}
        </a>
      </div>
    </nav>
  )
}
