import { useEffect } from 'react'
import type { ReactNode } from 'react'
import { initReveal } from '../../lib/reveal.ts'
import { DEFAULT_WORLD } from '../../lib/world-content.ts'
import type { WorldKey } from '../../lib/world-content.ts'
import { usePublicCatalog } from '../usePublicCatalog.ts'
import { usePageTexts } from '../useSiteTexts.ts'
import { Guide } from './Guide.tsx'
import { useGuide } from './useGuide.ts'
import { Onward, WorldChrome } from './parts.tsx'
import type { WorldPageProps } from './world-registry.ts'
import type { PageProps } from './page-parts.tsx'
import { HubPage } from './pages/HubPage.tsx'
import { FuturePage } from './pages/FuturePage.tsx'
import { AiPage } from './pages/AiPage.tsx'
import { BusinessPage } from './pages/BusinessPage.tsx'
import { LogisticsPage } from './pages/LogisticsPage.tsx'
import { OwnerPage } from './pages/OwnerPage.tsx'
import { InnovationPage } from './pages/InnovationPage.tsx'
import { VisionPage } from './pages/VisionPage.tsx'
import '../../world.css'

// صفحات «عالم AXOR» التمانية. كل عالم تكوين لوحده جوه نفس الهوية الكحلي؛ المشترك: شريط العوالم (ومعاه المخرج
// الدايم «الأنظمة والباقات»)، شريط «كمّل الجولة»، والمرشد. المنطقة كلها band-dark في الوضعين.
// كل عالم في ملف في `pages/`، والمشترك بينهم في `page-parts.tsx`.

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
  const { state: catalog, reload } = usePublicCatalog()
  const guide = useGuide(world, content[world].guide.length)
  const Page = PAGES[world]
  useEffect(() => initReveal(), [world])
  return (
    <main className={`world world-${world} band-dark`}>
      <WorldChrome content={content} current={world} />
      <Page content={content} catalog={catalog} reloadCatalog={reload} guide={guide} />
      {/* المدخل بيخلص ببلوك الأنظمة نفسه (Arrival)، فمفيش شريط «كمّل الجولة» تاني تحته. */}
      {world === 'hub' ? null : <Onward content={content} world={world} catalog={catalog} />}
      {/* في المدخل الروبوت واقف جوه المشهد نفسه والفقاعة طالعة منه (HubPage)؛ في باقي العوالم شريط في آخر
          الصفحة فيه مجسّم صغير والفقاعة جنبه. */}
      {world === 'hub' ? null : <Guide content={content} world={world} control={guide} catalog={catalog} placement="band" />}
    </main>
  )
}
