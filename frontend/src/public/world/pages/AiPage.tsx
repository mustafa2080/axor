import { useState } from 'react'
import type { PageProps } from '../page-parts.tsx'
import { ItemGrid, SplitHero } from '../page-parts.tsx'

export function AiPage({ content }: PageProps) {
  const page = content.ai
  const [audience, setAudience] = useState<'shipping' | 'owner'>('shipping')
  const [stage, setStage] = useState(0)
  const current = page.stages[stage] ?? page.stages[0]
  return (
    <>
      <SplitHero page={page} image="neural-network" alt={page.imageAlt} base="/images/ai" scene="neural-network" />
      <section className="world-section world-ai-strip" id="world-ai-strip" aria-labelledby="world-ai-title">
        <div className="world-section-head">
          <h2 id="world-ai-title">{page.stripTitle}</h2>
          <p>{page.stripLead}</p>
        </div>
        <div className="world-ai-audience" role="group" aria-label={page.audienceLabel}>
          <span className="world-ai-audience-label">{page.audienceLabel}</span>
          {(['shipping', 'owner'] as const).map((key) => (
            <button type="button" key={key} className="world-toggle" aria-pressed={audience === key} onClick={() => setAudience(key)}>
              {page.audiences[key]}
            </button>
          ))}
        </div>
        <ol className="world-ai-steps">
          {page.stages.map((item, index) => (
            <li key={item.id}>
              <button type="button" className="world-ai-step" aria-pressed={index === stage} onClick={() => setStage(index)}>
                <span className="world-ai-step-number">{index + 1}</span>
                {item.label}
              </button>
            </li>
          ))}
        </ol>
        {current === undefined ? null : (
          <div className="panel panel-holo world-ai-card" aria-live="polite">
            <h3>{current.title}</h3>
            <p>{current[audience]}</p>
          </div>
        )}
      </section>
      <section className="world-section" id="world-ai-honest" aria-labelledby="world-ai-honest-title" data-reveal>
        <div className="panel world-honest">
          <h2 id="world-ai-honest-title">{page.honestTitle}</h2>
          <p>{page.honestText}</p>
        </div>
        <h2 className="world-subtitle">{page.helpsTitle}</h2>
        <ItemGrid items={page.helps} />
      </section>
    </>
  )
}
