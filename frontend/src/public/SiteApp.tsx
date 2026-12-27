import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { ErrorBoundary } from '../components/ErrorBoundary.tsx'
import { NotFoundPage } from '../components/ErrorPage.tsx'
import { OfflineBanner } from '../components/OfflineBanner.tsx'
import { PublicLayout } from '../components/PublicLayout.tsx'
import { CircuitTrace, GridBackdrop } from '../components/ui.tsx'
import { currentSiteAddress } from '../lib/public-nav.ts'
import { applyHead, headFor, notFoundHead } from '../lib/seo.ts'
import { SITE_CONFIG } from '../lib/site-config.ts'
import { useSiteLocation } from '../lib/site-location.ts'
import { MARKETING_PATHS, matchMarketingPath, pathOf } from '../lib/site-routes.ts'
import type { MarketingMatch } from '../lib/site-routes.ts'
import { WORLD_KEY_OF_ROUTE } from '../lib/world-meta.ts'
import { HomePage } from './HomePage.tsx'
import { InfoPage } from './InfoPages.tsx'
import { PlansPage } from './PlansPage.tsx'
import { SystemPage } from './SystemPage.tsx'
import { SystemsPage } from './SystemsPage.tsx'
import { TrialPage } from './TrialPage.tsx'
import { SiteClosing } from './site-links.tsx'
import { getPreload, subscribePreload } from './preload.ts'
import { WorldRoute } from './world/WorldRoute.tsx'

/** الصفحة العامة لكل مسار. `switch` شامل: لو اتضاف مسار جديد من غير صفحة، الـ typecheck بيفشل. */
function MarketingPage({ match }: { match: MarketingMatch }) {
  switch (match.route) {
    case 'home':
      return <HomePage />
    case 'systems':
      return <SystemsPage />
    case 'system':
      return <SystemPage />
    case 'plans':
      return <PlansPage />
    case 'trial':
      return <TrialPage />
    case 'faq':
    case 'contact':
    case 'terms':
    case 'privacy':
      return <InfoPage pageKey={match.route} />
    case 'world':
    case 'worldFuture':
    case 'worldAi':
    case 'worldBusiness':
    case 'worldLogistics':
    case 'worldOwner':
    case 'worldInnovation':
    case 'worldVision':
      return <WorldRoute world={WORLD_KEY_OF_ROUTE[match.route]} />
  }
}

/** الصفحات القصيرة اللي بتاخد شريط الختام المشترك (الرئيسية والباقات والتجربة وعالم AXOR ليهم ختامهم). */
const CLOSING_ROUTES: ReadonlySet<MarketingMatch['route']> = new Set(['systems', 'system', 'faq', 'contact', 'terms', 'privacy'])

/** صفحة 404 العامة جوه نفس الـ navbar والـ footer (ADR-0023). الخادم بيرجّعها بحالة 404 حقيقية (ADR-0055). */
export function SiteNotFound() {
  return (
    <main className="web-missing band-dark has-backdrop">
      <GridBackdrop />
      <CircuitTrace variant="corner" className="web-intro-trace" />
      <NotFoundPage homeHref={MARKETING_PATHS.home}>
        <a className="btn" href={MARKETING_PATHS.systems}>
          شوف الأنظمة
        </a>
      </NotFoundPage>
    </main>
  )
}

/**
 * بيحدّث الـ <head> مع التنقل ومع وصول بيانات أحدث. في أول رسم الـ HTML الجاهز فيه نفس الوسوم بالفعل (ومعاها
 * JSON-LD)، فالتحديث ما بيغيّرش حاجة؛ ولو مفيش HTML جاهز (التطوير) العنوان بيتظبط من هنا. بلوكات JSON-LD
 * بتتشال أول ما الزائر يسيب الصفحة اللي فتح عليها.
 */
function useHead(path: string, match: MarketingMatch | null): void {
  const data = useSyncExternalStore(subscribePreload, getPreload, getPreload)
  const opened = useRef(path)
  useEffect(() => {
    const head = match === null ? notFoundHead(SITE_CONFIG) : headFor(match, data, SITE_CONFIG)
    applyHead(document, head, path !== opened.current)
  }, [path, match, data])
}

/**
 * الموقع العام (ADR-0055): الصفحات التسويقية بمسارات حقيقية، من غير جلسة ولا كود اللوحات. نفس الشجرة بتترسم
 * وقت الـ build لـ HTML جاهز (`prerender.ts`) وبتتعمل لها hydration في المتصفح (`site-main.tsx`).
 */
export function SiteApp() {
  const location = useSiteLocation()
  const path = pathOf(location)
  const match = useMemo(() => matchMarketingPath(path), [path])
  useHead(path, match)
  return (
    <ErrorBoundary>
      <OfflineBanner />
      <PublicLayout address={currentSiteAddress(path, '')} scene={match?.route === 'system' ? 'system' : undefined}>
        {/* key: صفحة جديدة = حالة جديدة (صفحة معلومات لصفحة معلومات تانية ما تورّثش حالة اللي قبلها). */}
        {match === null || CLOSING_ROUTES.has(match.route) ? (
          <>
            {/* المحتوى على قده وشريط الختام بيكمّل ارتفاع الشاشة تحته: مفيش فراغ كحلي بين المحتوى والختام. */}
            <div className="web-page-fill">{match === null ? <SiteNotFound /> : <MarketingPage key={match.route} match={match} />}</div>
            <SiteClosing />
          </>
        ) : (
          <MarketingPage key={match.route} match={match} />
        )}
      </PublicLayout>
    </ErrorBoundary>
  )
}
