import { Loading } from '../../../components/ui.tsx'
import { MARKETING_PATHS } from '../../../lib/site-routes.ts'
import ImageScene from '../../../three/ImageScene.tsx'
import { CatalogFailed } from '../../CatalogView.tsx'
import { Latin } from '../../parts.tsx'
import { SystemState, WorldHeading, WorldPicture } from '../parts.tsx'
import { systemName, systemOf, worldPath } from '../world-helpers.ts'
import type { PageProps } from '../page-parts.tsx'

export function OwnerPage({ content, catalog, reloadCatalog }: PageProps) {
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
          {catalog.status === 'error' ? <CatalogFailed message={catalog.message} reload={reloadCatalog} /> : null}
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
