import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { IconBuilding, IconChevronForward, IconForward, IconTruck } from '../../components/icons.tsx'
import { CircuitTrace, ErrorNote, GlowLink, Loading } from '../../components/ui.tsx'
import { NOUNS, countPhrase } from '../../lib/plural.ts'
import { plansHref } from '../../lib/public-catalog.ts'
import { startingPrice, trialRange } from '../../lib/public-plans.ts'
import { initReveal } from '../../lib/reveal.ts'
import { MARKETING_PATHS, systemPath } from '../../lib/site-routes.ts'
import { DEFAULT_WORLD } from '../../lib/world-content.ts'
import type { WorldContent, WorldKey, WorldSystem } from '../../lib/world-content.ts'
import type { SceneStatus } from '../../three/env.ts'
import ImageScene from '../../three/ImageScene.tsx'
import type { ImageSceneName } from '../../three/image-scenes.ts'
import { POSE_CLIP } from '../../three/model-contract.ts'
import '../../world.css'
import { Latin } from '../parts.tsx'
import { usePublicCatalog } from '../usePublicCatalog.ts'
import { usePageTexts } from '../useSiteTexts.ts'
import type { CatalogState } from '../usePublicCatalog.ts'
import { GlobeStage } from './GlobeStage.tsx'
import { Guide } from './Guide.tsx'
import { useGuide } from './useGuide.ts'
import type { GuideControl } from './useGuide.ts'
import { HubStage } from './HubStage.tsx'
import { HeroMotifs, Onward, SystemState, WorldChrome, WorldHeading, WorldPicture } from './parts.tsx'
import { WORLD_ICON, plansOf, showsSystemLink, systemName, systemOf, worldPath } from './world-helpers.ts'
import type { WorldPageProps } from './world-registry.ts'

// صفحات «عالم AXOR» التمانية. كل عالم تكوين لوحده جوه نفس الهوية الكحلي؛ المشترك: شريط العوالم (ومعاه المخرج
// الدايم «الأنظمة والباقات»)، شريط «كمّل الجولة»، والمرشد. المنطقة كلها band-dark في الوضعين.

interface PageProps {
  content: WorldContent
  catalog: CatalogState
  guide: GuideControl
}

const HUB_WORLDS: readonly WorldKey[] = ['future', 'ai', 'business', 'innovation', 'vision']

/** سعر «الباقات من» للنظام لو متاح ومعروف. */
function PriceFrom({ catalog, code, label }: { catalog: CatalogState; code: WorldSystem; label: string }) {
  const price = startingPrice(plansOf(catalog, systemOf(catalog, code)))
  if (price === null || price.amount === null) return null
  return (
    <p className="world-system-price">
      {label} <span className="world-system-amount">{price.amount}</span> {price.unit}
    </p>
  )
}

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

function HubPage({ content, catalog, guide }: PageProps) {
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

function ItemGrid({ items, className = '' }: { items: readonly { title: string; text: string }[]; className?: string }) {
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

function FuturePage({ content }: PageProps) {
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

function SplitHero({ page, image, alt, base, scene }: { page: WorldContent[WorldKey]; image: string; alt: string; base?: string; scene?: ImageSceneName }) {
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

function AiPage({ content }: PageProps) {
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

function BusinessPage({ content, catalog }: PageProps) {
  const page = content.business
  // الباب الأول هو المتاح (STARK) وهو البارز؛ التاني (CAPRINA) لسه «قريباً» فهادي وأصغر. الحالة من الكتالوج لو
  // معروف، وإلا من المعروف عن النظامين (STARK متاح، CAPRINA قريباً).
  const doors = [
    { key: 'logistics' as const, door: page.doors.logistics, image: 'world-logistics', base: undefined, system: 'stark' as const, scene: 'shipment-route' as const },
    { key: 'owner' as const, door: page.doors.owner, image: 'hologram-dashboard', base: '/images/ai', system: 'caprina' as const, scene: 'hologram-dashboard' as const },
  ]
  return (
    <>
      <section className="world-plain-hero has-backdrop" aria-labelledby="world-title">
        <HeroMotifs />
        <WorldHeading page={page} />
      </section>
      <nav className="world-doors" id="world-doors" aria-label={page.doorsLabel}>
        {doors.map(({ key, door, image, base, system, scene }) => {
          const open = showsSystemLink(system, catalog)
          return (
            <a className={`world-door ${open ? 'world-door-open' : 'world-door-soon'}`} id={`world-door-${key}`} href={worldPath(key)} key={key}>
              <ImageScene scene={scene} className="world-door-image">
                <WorldPicture className="scene-3d-still" name={image} alt={door.imageAlt} base={base} sizes="(min-width: 48rem) 50vw, 100vw" eager={system === 'stark'} />
              </ImageScene>
              <span className="world-door-body">
                <span className="world-door-state">
                  <Latin>{systemName(systemOf(catalog, system), system)}</Latin>
                  <span className="world-door-chip">{open ? content.hub.available : content.hub.comingSoon}</span>
                </span>
                <span className="world-door-title">{door.title}</span>
                <span className="world-door-text">{door.text}</span>
                <span className="world-door-action">
                  {door.action}
                  <IconForward size={20} />
                </span>
              </span>
            </a>
          )
        })}
      </nav>
      <section className="world-section" aria-labelledby="world-same-title" data-reveal>
        <div className="world-section-head">
          <h2 id="world-same-title">{page.sameTitle}</h2>
        </div>
        <ItemGrid items={page.same} />
      </section>
    </>
  )
}

function BleedHero({ page, image, alt, scene }: { page: WorldContent[WorldKey]; image: string; alt: string; scene?: ImageSceneName }) {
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

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="world-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

function LogisticsPage({ content, catalog }: PageProps) {
  const page = content.logistics
  const product = systemOf(catalog, 'stark')
  const plans = plansOf(catalog, product)
  const price = startingPrice(plans)
  const trial = trialRange(plans)
  return (
    <>
      <BleedHero page={page} image="world-logistics" alt={page.imageAlt} scene="shipment-route" />
      <section className="world-section" id="world-journey" aria-labelledby="world-journey-title">
        <div className="world-section-head">
          <h2 id="world-journey-title">{page.journeyTitle}</h2>
          <p>{page.journeyLead}</p>
        </div>
        <ol className="world-journey">
          {page.journey.map((stop, index) => (
            <li className="world-stop" key={stop.title}>
              <span className="world-stop-mark">{index + 1}</span>
              <h3>{stop.title}</h3>
              <p>{stop.text}</p>
            </li>
          ))}
        </ol>
      </section>
      <section className="world-section" id="world-arrival" aria-labelledby="world-arrival-title" data-reveal>
        <div className="panel panel-holo world-arrival">
          <CircuitTrace variant="corner" />
          <h2 id="world-arrival-title">
            {page.arrivalTitle} <Latin>{systemName(product, 'stark')}</Latin>
          </h2>
          <p>{page.arrivalLead}</p>
          {catalog.status === 'loading' ? <Loading /> : null}
          {catalog.status === 'error' ? <ErrorNote message={catalog.message} /> : null}
          {catalog.status === 'ready' && product === null ? <p className="world-note">{page.missing}</p> : null}
          {product === null ? null : (
            <dl className="world-facts">
              <Fact label={content.hub.systemsLabel}>
                <Latin>{product.name}</Latin> <SystemState product={product} content={content} />
              </Fact>
              {product.activities.length > 0 ? (
                <Fact label={page.activitiesLabel}>
                  <span className="world-chips">
                    {product.activities.map((activity) => (
                      <span className="chip chip-fill" key={activity.code}>
                        {activity.name}
                      </span>
                    ))}
                  </span>
                </Fact>
              ) : null}
              {price === null || price.amount === null ? null : (
                <Fact label={page.priceLabel}>
                  <span className="world-system-amount">{price.amount}</span> {price.unit}
                </Fact>
              )}
              {trial === null ? null : <Fact label={page.trialLabel}>{trial.min === trial.max ? countPhrase(trial.max, NOUNS.day) : `من ${trial.min} لـ ${countPhrase(trial.max, NOUNS.day)}`}</Fact>}
            </dl>
          )}
          <p className="world-links">
            <GlowLink href={systemPath('stark')}>{page.details}</GlowLink>
            <a className="btn" href={plansHref({ product: 'stark' })}>
              {page.plans}
            </a>
            <a className="btn" href={MARKETING_PATHS.trial}>
              {page.trial}
            </a>
          </p>
        </div>
      </section>
    </>
  )
}

function OwnerPage({ content, catalog }: PageProps) {
  const page = content.owner
  const product = systemOf(catalog, 'caprina')
  // «قريباً» بهدوء: الصورة التوضيحية معتّمة بعرض الشاشة، وقدّامها لوح واحد فيه الاسم والحالة وطريق الرجوع
  // (الأنظمة المتاحة، عالم الشحن، الباقات). مفيش دعوة تشوف نظام لسه ما اتفتحش، ومفيش ولا كلمة عن مزاياه.
  return (
    <section className="world-soon" aria-labelledby="world-title">
      <ImageScene scene="hologram-dashboard" className="world-soon-image">
        <WorldPicture className="scene-3d-still" name="hologram-dashboard" base="/images/ai" alt="" sizes="100vw" eager />
      </ImageScene>
      <div className="world-soon-inner">
        <WorldHeading page={page} />
        <div className="panel world-room" id="world-room">
          <h2 id="world-room-title">
            <Latin>{systemName(product, 'caprina')}</Latin> <SystemState product={product} content={content} />
          </h2>
          <p className="world-room-title">{page.roomTitle}</p>
          <p>{page.roomText}</p>
          <p className="world-note">{page.notYet}</p>
          {catalog.status === 'loading' ? <Loading /> : null}
          {catalog.status === 'error' ? <ErrorNote message={catalog.message} /> : null}
          {catalog.status === 'ready' && product === null ? <p className="world-note">{page.missing}</p> : null}
          <p className="world-links">
            <a className="btn btn-primary" href={MARKETING_PATHS.systems}>
              {page.systems}
            </a>
            <a className="btn" href={worldPath('logistics')}>
              {page.logistics}
            </a>
            <a className="btn" href={MARKETING_PATHS.plans}>
              {content.hub.plansLink}
            </a>
          </p>
        </div>
      </div>
    </section>
  )
}

function InnovationPage({ content }: PageProps) {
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

function VisionPage({ content }: PageProps) {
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

const PAGES: Readonly<Record<WorldKey, (props: PageProps) => ReactNode>> = {
  hub: HubPage,
  future: FuturePage,
  ai: AiPage,
  business: BusinessPage,
  logistics: LogisticsPage,
  owner: OwnerPage,
  innovation: InnovationPage,
  vision: VisionPage,
}

export default function WorldPage({ world }: WorldPageProps) {
  const content = usePageTexts('world', DEFAULT_WORLD)
  const { state: catalog } = usePublicCatalog()
  const guide = useGuide(world, content[world].guide.length)
  const Page = PAGES[world]
  useEffect(() => initReveal(), [world])
  return (
    <main className={`world world-${world} band-dark`}>
      <WorldChrome content={content} current={world} />
      <Page content={content} catalog={catalog} guide={guide} />
      {/* المدخل بيخلص ببلوك الأنظمة نفسه (Arrival)، فمفيش شريط «كمّل الجولة» تاني تحته. */}
      {world === 'hub' ? null : <Onward content={content} world={world} catalog={catalog} />}
      {/* في المدخل الروبوت واقف جوه المشهد نفسه والفقاعة طالعة منه (HubPage)؛ في باقي العوالم شريط في آخر
          الصفحة فيه مجسّم صغير والفقاعة جنبه. */}
      {world === 'hub' ? null : <Guide content={content} world={world} control={guide} catalog={catalog} placement="band" />}
    </main>
  )
}
