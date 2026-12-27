import { useState } from 'react'
import { GlobeStage } from '../GlobeStage.tsx'
import { HeroMotifs, WorldHeading } from '../parts.tsx'
import type { PageProps } from '../page-parts.tsx'
import { ItemGrid } from '../page-parts.tsx'

export function FuturePage({ content }: PageProps) {
  const page = content.future
  const [selected, setSelected] = useState<string>(page.points[0]?.id ?? '')
  const current = page.points.find((point) => point.id === selected) ?? page.points[0]
  return (
    <>
      <section className="world-future-stage has-backdrop" aria-labelledby="world-title">
        <HeroMotifs />
        <WorldHeading page={page} />
        <div className="world-future-globe">
          <GlobeStage id="world-globe" points={page.points} selected={selected} onSelect={setSelected} label={page.globeLabel} />
          <p className="world-note">{page.globeHelp}</p>
        </div>
        <div className="world-points" id="world-points">
          <h2 className="world-points-title">{page.pointsLabel}</h2>
          <ul className="world-points-list">
            {page.points.map((point) => (
              <li key={point.id}>
                <button type="button" className="world-point" aria-pressed={point.id === selected} onClick={() => setSelected(point.id)}>
                  {point.title}
                </button>
              </li>
            ))}
          </ul>
          {current === undefined ? null : (
            <div className="panel world-point-card" aria-live="polite">
              <h3>{current.title}</h3>
              <p>{current.text}</p>
            </div>
          )}
          <p className="world-note">{page.pointsNote}</p>
        </div>
      </section>
      <section className="world-section" id="world-shifts" aria-labelledby="world-shifts-title" data-reveal>
        <div className="world-section-head">
          <h2 id="world-shifts-title">{page.shiftsTitle}</h2>
        </div>
        <ItemGrid items={page.shifts} className="world-items-numbered" />
      </section>
    </>
  )
}
