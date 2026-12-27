import { useState } from 'react'
import type { PageProps } from '../page-parts.tsx'
import { SplitHero } from '../page-parts.tsx'

export function InnovationPage({ content }: PageProps) {
  const page = content.innovation
  const [open, setOpen] = useState(0)
  return (
    <>
      <SplitHero page={page} image="world-innovation" alt={page.imageAlt} scene="crystal-lattice" />
      <section className="world-section" id="world-layers" aria-labelledby="world-layers-title">
        <div className="world-section-head">
          <h2 id="world-layers-title">{page.layersTitle}</h2>
          <p>{page.layersLead}</p>
        </div>
        <ol className="world-layers">
          {page.layers.map((layer, index) => (
            <li className="world-layer" key={layer.title} data-open={index === open}>
              <h3>
                <button type="button" className="world-layer-toggle" aria-expanded={index === open} aria-controls={`world-layer-${index}`} onClick={() => setOpen(index)}>
                  <span className="world-layer-number">{index + 1}</span>
                  {layer.title}
                </button>
              </h3>
              <p className="world-layer-text" id={`world-layer-${index}`} hidden={index !== open}>
                {layer.text}
              </p>
            </li>
          ))}
        </ol>
      </section>
      <section className="world-section" aria-labelledby="world-closing-title" data-reveal>
        <div className="panel world-honest">
          <h2 id="world-closing-title">{page.closingTitle}</h2>
          <p>{page.closingText}</p>
        </div>
      </section>
    </>
  )
}
