import { IconForward } from '../../../components/icons.tsx'
import ImageScene from '../../../three/ImageScene.tsx'
import { Latin } from '../../parts.tsx'
import { HeroMotifs, WorldHeading, WorldPicture } from '../parts.tsx'
import { showsSystemLink, systemName, systemOf, worldPath } from '../world-helpers.ts'
import type { PageProps } from '../page-parts.tsx'
import { ItemGrid } from '../page-parts.tsx'

export function BusinessPage({ content, catalog }: PageProps) {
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
