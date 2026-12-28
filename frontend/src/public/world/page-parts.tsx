import type { ReactNode } from 'react'
import { startingPrice } from '../../lib/public-plans.ts'
import type { WorldContent, WorldKey, WorldSystem } from '../../lib/world-content.ts'
import ImageScene from '../../three/ImageScene.tsx'
import type { ImageSceneName } from '../../three/image-scenes.ts'
import type { CatalogState } from '../usePublicCatalog.ts'
import type { GuideControl } from './useGuide.ts'
import { HeroMotifs, WorldHeading, WorldPicture } from './parts.tsx'
import { plansOf, systemOf } from './world-helpers.ts'

// اللي مشترك بين أكتر من صفحة عالم: مدخلات الصفحة، رأسين بصورة، شبكة العناصر، سعر «الباقات من»، وسطر الحقيقة.

export interface PageProps {
  content: WorldContent
  catalog: CatalogState
  reloadCatalog: () => void
  guide: GuideControl
}

/** سعر «الباقات من» للنظام لو متاح ومعروف. */
export function PriceFrom({ catalog, code, label }: { catalog: CatalogState; code: WorldSystem; label: string }) {
  const price = startingPrice(plansOf(catalog, systemOf(catalog, code)))
  if (price === null || price.amount === null) return null
  return (
    <p className="world-system-price">
      {label} <span className="world-system-amount">{price.amount}</span> {price.unit}
    </p>
  )
}

export function ItemGrid({ items, className = '' }: { items: readonly { title: string; text: string }[]; className?: string }) {
  return (
    <ul className={`world-items ${className}`}>
      {items.map((item) => (
        <li className="panel world-item" key={item.title}>
          <h3>{item.title}</h3>
          <p>{item.text}</p>
        </li>
      ))}
    </ul>
  )
}

export function SplitHero({ page, image, alt, base, scene }: { page: WorldContent[WorldKey]; image: string; alt: string; base?: string; scene?: ImageSceneName }) {
  return (
    <section className="world-split has-backdrop" aria-labelledby="world-title">
      <HeroMotifs />
      <WorldHeading page={page} />
      {scene === undefined ? (
        <WorldPicture className="world-split-image" name={image} alt={alt} base={base} sizes="(min-width: 64rem) 36rem, 100vw" eager />
      ) : (
        <ImageScene scene={scene} className="world-split-image">
          <WorldPicture className="scene-3d-still" name={image} alt={alt} base={base} sizes="(min-width: 64rem) 36rem, 100vw" eager />
        </ImageScene>
      )}
    </section>
  )
}

export function BleedHero({ page, image, alt, scene }: { page: WorldContent[WorldKey]; image: string; alt: string; scene?: ImageSceneName }) {
  return (
    <section className="world-bleed" aria-labelledby="world-title">
      {scene === undefined ? (
        <WorldPicture className="world-bleed-image" name={image} alt={alt} sizes="100vw" eager />
      ) : (
        <ImageScene scene={scene} className="world-bleed-image">
          <WorldPicture className="scene-3d-still" name={image} alt={alt} sizes="100vw" eager />
        </ImageScene>
      )}
      <HeroMotifs grid={false} />
      <WorldHeading page={page} />
    </section>
  )
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="world-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}
