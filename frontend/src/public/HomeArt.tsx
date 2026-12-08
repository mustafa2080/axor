import type { ReactNode } from 'react'
import type { PublicPlan, PublicProduct } from '../api/company.ts'
import { IconCalendar, IconCheck, IconClock, IconCompass, IconCreditCard, IconGlobe, IconLayers, IconShieldCheck, IconTruck, IconX } from '../components/icons.tsx'
import { PlanName } from '../components/ui.tsx'
import { daysUnit } from '../lib/day-ruler.ts'
import type { SplitLink } from '../lib/home-content.ts'
import { isSubscribable, visibleProducts } from '../lib/public-catalog.ts'
import { catalogTrial } from '../lib/public-plans.ts'
import type { CatalogState } from './usePublicCatalog.ts'

/**
 * رسوم الرئيسية المبنية من كود الموقع (ADR-0057، الجولة 7): ألواح هولوجرام بخطوط وأيقونات الموقع نفسها، مكان
 * الصور الواقعية اللي كانت بتتخانق مع الروبوت المرسوم. كلها زينة (`aria-hidden`): الكلام الحقيقي في النص اللي
 * جنبها. اللي فيها من الكتالوج العام (أسماء الأنظمة والباقات، مدة التجربة) بيتعرض بس لما الكتالوج يوصل؛ من
 * غيره خطوط مكانها. مفيش رقم ولا اسم مخترع، ومفيش صورة منتج.
 */

/** إطار لوح الرسم: شريط علوي بتلات نقط وخط، وتحته المحتوى. */
function ArtFrame({ kind, children }: { kind: string; children: ReactNode }) {
  return (
    <div className="web-art" data-art={kind} aria-hidden="true">
      <div className="web-art-panel">
        <div className="web-art-bar">
          <span className="web-art-dot" />
          <span className="web-art-dot" />
          <span className="web-art-dot" />
          <span className="web-art-rule" />
        </div>
        {children}
      </div>
    </div>
  )
}

function readyCatalog(catalog: CatalogState | null) {
  return catalog !== null && catalog.status === 'ready' ? catalog : null
}

/** أول نظام متاح وباقاته (لحد 3)، من الكتالوج العام. */
function firstOffer(catalog: CatalogState | null): { product: PublicProduct; plans: readonly PublicPlan[] } | null {
  const ready = readyCatalog(catalog)
  if (ready === null) return null
  const product = visibleProducts(ready.products).find((item) => isSubscribable(item) && (ready.plansByProduct[item.code] ?? []).length > 0)
  return product === undefined ? null : { product, plans: (ready.plansByProduct[product.code] ?? []).slice(0, 3) }
}

const COMPARE_ROWS = ['السعر', 'التجربة المجانية', 'الحدود', 'الميزات'] as const

/** «الباقات»: جدول مقارنة مرسوم. رؤوس الأعمدة أسماء الباقات الحقيقية؛ الخانات خطوط وعلامات، من غير أرقام. */
function CompareArt({ catalog }: { catalog: CatalogState | null }) {
  const plans = firstOffer(catalog)?.plans ?? []
  const columns = plans.length >= 2 ? plans.length : 2
  return (
    <ArtFrame kind="compare">
      <div className="web-art-table" data-columns={columns}>
        <span className="web-art-cell web-art-corner" />
        {Array.from({ length: columns }, (_, index) => {
          const plan = plans[index]
          return (
            <span className="web-art-cell web-art-head" key={index}>
              {plan === undefined ? <span className="web-art-line" /> : <PlanName code={plan.code} />}
            </span>
          )
        })}
        {COMPARE_ROWS.map((row, rowIndex) => (
          <span className="web-art-row" key={row}>
            <span className="web-art-cell web-art-label">{row}</span>
            {Array.from({ length: columns }, (_, index) => (
              <span className="web-art-cell" key={index}>
                {rowIndex < 2 ? <span className={index === 0 ? 'web-art-line web-art-line-short' : 'web-art-line'} /> : <IconCheck size={16} />}
              </span>
            ))}
          </span>
        ))}
      </div>
    </ArtFrame>
  )
}

/** أقصى عدد شرطات في مسطرة الأيام المرسومة. */
const RULER_MAX = 30
const RULER_DEFAULT = 14

/** «التجربة»: مسطرة أيام مرسومة بطول التجربة الحقيقي (لو الكتالوج وصل)، وتحتها القاعدتين المكتوبتين جنبها. */
function TrialArt({ catalog }: { catalog: CatalogState | null }) {
  const trial = catalogTrial(readyCatalog(catalog))
  const days = trial === null ? null : trial.max
  const ticks = Math.min(days ?? RULER_DEFAULT, RULER_MAX)
  return (
    <ArtFrame kind="trial">
      <div className="web-art-ruler">
        <div className="web-art-ruler-ends">
          <span>
            <IconCalendar size={16} />
            {days === null ? null : 'اليوم 1'}
          </span>
          {days === null ? null : (
            <span>
              <span className="numeral">{days}</span> {daysUnit(days)}
            </span>
          )}
        </div>
        <div className="web-art-ticks">
          {Array.from({ length: ticks }, (_, index) => (
            <span className="web-art-tick" key={index} data-on={index === 0 ? 'true' : undefined} />
          ))}
        </div>
      </div>
      <div className="web-art-notes">
        <span className="web-art-note">
          <span className="web-art-note-icon">
            <IconCreditCard size={20} />
            <IconX size={16} />
          </span>
          من غير بيانات دفع
        </span>
        <span className="web-art-note">
          <span className="web-art-note-icon">
            <IconClock size={20} />
          </span>
          الأيام المتبقية في لوحتك
        </span>
      </div>
    </ArtFrame>
  )
}

/** «الأنظمة»: بلاطة لكل نظام معروض باسمه وحالته من الكتالوج؛ من غير كتالوج بلاطتين بأيقونة وخط. */
function SystemsArt({ catalog }: { catalog: CatalogState | null }) {
  const ready = readyCatalog(catalog)
  const products = ready === null ? [] : visibleProducts(ready.products).slice(0, 3)
  const tiles = products.length > 0 ? products.map((product) => ({ key: product.code, name: product.name, open: isSubscribable(product), truck: product.code === 'stark' })) : null
  return (
    <ArtFrame kind="systems">
      <div className="web-art-tiles">
        {(tiles ?? [{ key: 'a', name: null, open: true, truck: true }, { key: 'b', name: null, open: false, truck: false }]).map((tile) => (
          <span className="web-art-tile" key={tile.key} data-open={tile.open ? 'true' : 'false'}>
            {tile.truck ? <IconTruck size={40} /> : <IconLayers size={40} />}
            {tile.name === null ? <span className="web-art-line" /> : <bdi>{tile.name}</bdi>}
            <span className="web-art-state">{tile.name === null ? null : tile.open ? 'متاح' : 'قريباً'}</span>
          </span>
        ))}
      </div>
    </ArtFrame>
  )
}

/** «عالم AXOR» أو من غير رابط: كوكب خطي جوه مدارين، وأيقونة جنبه. */
function OrbitArt({ world }: { world: boolean }) {
  return (
    <ArtFrame kind="orbit">
      <div className="web-art-orbit">
        <span className="web-art-ring" />
        <span className="web-art-ring web-art-ring-2" />
        <span className="web-art-core">{world ? <IconGlobe size={40} /> : <IconShieldCheck size={40} />}</span>
        {world ? (
          <span className="web-art-sat">
            <IconCompass size={20} />
          </span>
        ) : null}
      </div>
    </ArtFrame>
  )
}

/** الرسم المناسب لرابط القسم. */
export function SplitArt({ link, catalog }: { link: SplitLink; catalog: CatalogState | null }) {
  if (link === 'plans') return <CompareArt catalog={catalog} />
  if (link === 'trial') return <TrialArt catalog={catalog} />
  if (link === 'systems') return <SystemsArt catalog={catalog} />
  return <OrbitArt world={link === 'world'} />
}
