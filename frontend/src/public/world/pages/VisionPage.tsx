import type { PageProps } from '../page-parts.tsx'
import { ItemGrid, BleedHero } from '../page-parts.tsx'

export function VisionPage({ content }: PageProps) {
  const page = content.vision
  return (
    <>
      <BleedHero page={page} image="world-vision" alt={page.imageAlt} scene="vision-rings" />
      <section className="world-section world-statement" id="world-statement" aria-label={page.nav}>
        <p className="world-statement-text accent-line">{page.statement}</p>
      </section>
      <section className="world-section" id="world-principles" aria-labelledby="world-principles-title" data-reveal>
        <div className="world-section-head">
          <h2 id="world-principles-title">{page.principlesTitle}</h2>
        </div>
        <ItemGrid items={page.principles} className="world-items-numbered" />
        <p className="world-closing">{page.closing}</p>
      </section>
    </>
  )
}
