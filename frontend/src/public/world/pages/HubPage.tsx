import { useState } from 'react'
import { IconBuilding, IconChevronForward, IconForward, IconTruck } from '../../../components/icons.tsx'
import { MARKETING_PATHS, systemPath } from '../../../lib/site-routes.ts'
import type { WorldContent, WorldKey } from '../../../lib/world-content.ts'
import type { SceneStatus } from '../../../three/env.ts'
import { POSE_CLIP } from '../../../three/model-contract.ts'
import { Latin } from '../../parts.tsx'
import type { CatalogState } from '../../usePublicCatalog.ts'
import { Guide } from '../Guide.tsx'
import { HubStage } from '../HubStage.tsx'
import { SystemState, WorldHeading, WorldPicture } from '../parts.tsx'
import { WORLD_ICON, systemName, systemOf, worldPath } from '../world-helpers.ts'
import type { PageProps } from '../page-parts.tsx'
import { PriceFrom } from '../page-parts.tsx'

const HUB_WORLDS: readonly WorldKey[] = ['future', 'ai', 'business', 'innovation', 'vision']

/**
 * آخر المدخل: بلوك واحد بيوصّل لـ STARK (النظام المتاح: حالته وسعره من الكتالوج وزرار واحد أساسي)، وتحته سطر
 * هادي للنظام اللي لسه «قريباً» من غير أي وصف له.
 */
function Arrival({ content, catalog }: { content: WorldContent; catalog: CatalogState }) {
  const page = content.hub
  const stark = systemOf(catalog, 'stark')
  const caprina = systemOf(catalog, 'caprina')
  return (
    <div className="world-arrive">
      <div className="panel panel-holo world-arrive-main">
        <span className="world-card-icon world-arrive-icon">
          <IconTruck size={24} />
        </span>
        <div className="world-arrive-body">
          <p className="world-arrive-name">
            <Latin>{systemName(stark, 'stark')}</Latin>
            <SystemState product={stark} content={content} />
          </p>
          <p className="world-arrive-text">{page.starkLine}</p>
          <PriceFrom catalog={catalog} code="stark" label={page.priceFrom} />
        </div>
        <p className="world-arrive-actions">
          <a className="btn btn-primary" href={systemPath('stark')}>
            {content.guide.onwardSystem} <Latin>{systemName(stark, 'stark')}</Latin>
            <IconForward size={20} />
          </a>
          <a className="btn" href={MARKETING_PATHS.plans}>
            {page.plansLink}
          </a>
        </p>
      </div>
      <a className="world-arrive-soon" href={systemPath('caprina')}>
        <IconBuilding size={20} />
        <span className="world-arrive-soon-name">
          <Latin>{systemName(caprina, 'caprina')}</Latin>
        </span>
        <span className="world-arrive-soon-text">{page.soonLine}</span>
        <span className="world-arrive-soon-state">{page.comingSoon}</span>
      </a>
      <p className="world-links world-arrive-more">
        <a href={MARKETING_PATHS.systems}>{page.systemsLink}</a>
        <a href={worldPath('future')}>{page.tourLink}</a>
      </p>
    </div>
  )
}

export function HubPage({ content, catalog, guide }: PageProps) {
  const page = content.hub
  const [focus, setFocus] = useState<number | null>(null)
  const [scene, setScene] = useState<SceneStatus>('off')
  const touring = guide.state !== null && guide.state.open
  const step = guide.state !== null && touring ? page.guide[guide.state.step] : undefined
  return (
    <>
      <section className="world-stage" aria-labelledby="world-title" data-scene={scene} data-touring={touring ? 'true' : 'false'}>
        <WorldPicture className="world-stage-backdrop" name="world-city" alt="" sizes="100vw" widths={[960, 1440, 1920]} ratio={[2, 1]} eager />
        <WorldHeading page={page} />
        <HubStage points={content.future.points} modelUrl={content.guide.modelUrl} focus={focus} clip={step === undefined ? 'wave' : POSE_CLIP[step.pose]} globeLabel={content.future.globeLabel} mascotAlt={content.guide.alt} onStatus={setScene} />
        {/* صوت واحد: فقاعة واحدة طالعة من الروبوت. قبل الجولة فيها الترحيب وزرار البداية، وفي الجولة خطوات المرشد
            مكانها بالظبط (مش لوحين في نفس الوقت). */}
        <div className="world-voice">
          {touring ? (
            <Guide content={content} world="hub" control={guide} catalog={catalog} placement="dock" />
          ) : (
            <div className="world-welcome world-bubble">
              <p className="world-welcome-name">{content.guide.name}</p>
              <p className="world-welcome-text">{page.welcome}</p>
              {/* مع JavaScript الزرار بيبدأ الجولة هنا؛ من غيره رابط عادي لأول عالم. */}
              <a
                className="btn btn-glow world-welcome-start"
                href={worldPath('future')}
                onClick={(event) => {
                  if (guide.state === null) return
                  event.preventDefault()
                  guide.dispatch({ type: 'start' })
                }}
              >
                {content.guide.start}
                <IconChevronForward size={20} />
              </a>
            </div>
          )}
        </div>
        <nav className="world-cards" id="world-cards" aria-label={page.cardsLabel}>
          <ul>
            {HUB_WORLDS.map((key, index) => {
              const Icon = WORLD_ICON[key]
              return (
                <li key={key}>
                  <a className="panel panel-holo world-card" href={worldPath(key)} onPointerEnter={() => setFocus(index)} onPointerLeave={() => setFocus(null)} onFocus={() => setFocus(index)} onBlur={() => setFocus(null)}>
                    <span className="world-card-icon">
                      <Icon size={24} />
                    </span>
                    <span className="world-card-name">{content[key].nav}</span>
                    <span className="world-card-text">{content[key].card}</span>
                  </a>
                </li>
              )
            })}
          </ul>
        </nav>
      </section>
      <section className="world-section world-systems" id="world-systems" aria-labelledby="world-systems-title">
        <div className="world-section-head">
          <h2 id="world-systems-title">{page.systemsTitle}</h2>
          <p>{page.systemsText}</p>
        </div>
        <Arrival content={content} catalog={catalog} />
      </section>
    </>
  )
}
