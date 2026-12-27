import type { ReactNode } from 'react'
import { IconFileText, IconForward, IconHome, IconKey, IconLayers, IconLifeBuoy, IconMail, IconReceipt } from '../components/icons.tsx'
import type { IconProps } from '../components/icons.tsx'
import { GridBackdrop } from '../components/ui.tsx'
import { LOGIN_HREF } from '../lib/public-nav.ts'
import { MARKETING_PATHS } from '../lib/site-routes.ts'
import { LAYOUT_TEXT } from '../lib/page-texts.ts'
import { usePageTexts } from './useSiteTexts.ts'

/**
 * شريط ختام مشترك للصفحات القصيرة (الأسئلة، تواصل، الأنظمة، صفحة النظام، الشروط، الخصوصية، 404): دعوة للتجربة
 * ورابط للباقات، فالصفحة ما بتخلصش على فراغ. من غير أي رقم: الأسعار ومدة التجربة في صفحاتهم.
 */
export function SiteClosing() {
  const t = usePageTexts('layout', LAYOUT_TEXT)
  return (
    <aside className="web-endband band-dark has-backdrop" aria-label="ابدأ مع AXOR">
      <GridBackdrop />
      <div className="web-endband-inner">
        <div className="web-endband-text">
          {/* فقرة مش عنوان: الشريط بيظهر كمان في هيكل التحميل قبل ما h1 الصفحة يوصل. */}
          <p className="web-endband-title">{t.closingTitle}</p>
          <p>{t.closingText}</p>
        </div>
        <div className="web-endband-actions">
          <a className="btn btn-lg btn-primary" href={MARKETING_PATHS.plans}>
            {t.closingPlans}
          </a>
          <a className="btn btn-lg" href={MARKETING_PATHS.trial}>
            {t.closingTrial}
          </a>
        </div>
      </div>
    </aside>
  )
}

/** طريق لصفحة موجودة فعلاً: أيقونة، عنوان، جملة واحدة حقيقية. */
export interface SiteRoute {
  key: string
  href: string
  title: string
  text: string
  icon: (props: IconProps) => ReactNode
}

/** كل الطرق اللي الصفحات القصيرة بتعرضها. كل رابط صفحته موجودة (نفس مسارات `site-routes.ts`). */
const SITE_ROUTES = {
  home: { href: MARKETING_PATHS.home, title: 'الرئيسية', text: 'ارجع لأول الموقع.', icon: IconHome },
  faq: { href: MARKETING_PATHS.faq, title: 'الأسئلة الشائعة', text: 'إجابات الأسئلة اللي بتتكرر.', icon: IconLifeBuoy },
  contact: { href: MARKETING_PATHS.contact, title: 'تواصل معنا', text: 'كل طرق التواصل المتاحة.', icon: IconMail },
  plans: { href: MARKETING_PATHS.plans, title: 'الباقات والأسعار', text: 'السعر والحدود والميزات، وزرار بدء التجربة على كل باقة.', icon: IconReceipt },
  trial: { href: MARKETING_PATHS.trial, title: 'شروط التجربة المجانية', text: 'إزاي التجربة بتشتغل ومدتها لكل باقة.', icon: IconFileText },
  systems: { href: MARKETING_PATHS.systems, title: 'الأنظمة', text: 'النظام المتاح دلوقتي واللي جاي بعده.', icon: IconLayers },
  login: { href: LOGIN_HREF, title: 'عندك حساب؟ ادخل', text: 'اشتراكاتك وأعضاء شركتك وبياناتها في لوحة الشركة.', icon: IconKey },
} as const satisfies Record<string, Omit<SiteRoute, 'key'>>
export type SiteRouteKey = keyof typeof SITE_ROUTES

function siteRoutes(keys: readonly SiteRouteKey[]): SiteRoute[] {
  return keys.map((key) => ({ key, ...SITE_ROUTES[key] }))
}

/**
 * بطاقات طرق: كل بطاقة رابط كامل لصفحة موجودة. `compact` صفوف جوه لوح (جنب الأسئلة)؛ من غيرها شبكة بطاقات
 * هولوجرام بعرض الصفحة. من غير أي رقم أو بيانات تواصل.
 */
export function RouteCards({ routes: keys, compact = false }: { routes: readonly SiteRouteKey[]; compact?: boolean }) {
  const routes = siteRoutes(keys)
  return (
    <ul className={compact ? 'web-routes web-routes-compact' : 'web-routes'} data-count={Math.min(routes.length, 4)}>
      {routes.map((route) => {
        const Icon = route.icon
        return (
          <li key={route.key}>
            <a className={compact ? 'web-route' : 'web-route panel panel-holo'} href={route.href}>
              <span className="web-route-icon" aria-hidden="true">
                <Icon size={24} />
              </span>
              <span className="web-route-text">
                <span className="web-route-title">{route.title}</span>
                <span className="web-route-note">{route.text}</span>
              </span>
              <span className="web-route-go" aria-hidden="true">
                <IconForward size={16} />
              </span>
            </a>
          </li>
        )
      })}
    </ul>
  )
}
