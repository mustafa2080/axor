import { StrictMode } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import './fonts.css'
import './index.css'
import './components.css'
import './motifs.css'
import './shell.css'
import './public.css'
import './depth.css'
import { interceptLinks } from './lib/site-location.ts'
import { isWorldRoute, legacyRedirect, matchMarketingPath, pathOf } from './lib/site-routes.ts'
import { SiteApp } from './public/SiteApp.tsx'
import { readPreloadElement, setPreload } from './public/preload.ts'
import { registerWorldPage } from './public/world/world-registry.ts'

// مدخل الموقع العام (ADR-0055): الصفحات التسويقية بس، من غير جلسة ولا كود الدخول واللوحات.
const legacy = legacyRedirect(window.location.pathname, window.location.hash)
if (legacy !== null) {
  // رابط قديم لصفحة تسويقية (`/#/faq`): بيتحوّل لمسارها. روابط التطبيق القديمة حوّلها `legacy-links.js` قبل كده.
  window.location.replace(legacy)
} else {
  const root = document.getElementById('root')!
  const app = (
    <StrictMode>
      <SiteApp />
    </StrictMode>
  )
  interceptLinks()
  // رابط قديم اتفتح والصفحة الرئيسية مفتوحة أصلاً (تغيير hash من غير تحميل): نفس التحويل.
  window.addEventListener('hashchange', () => {
    const target = legacyRedirect(window.location.pathname, window.location.hash)
    if (target !== null) window.location.replace(target)
  })
  if (root.hasChildNodes()) {
    // HTML جاهز من الـ build: نفس البيانات اللي اترسم بيها بتتقرا الأول، فأول رسم يطابقه بالظبط.
    setPreload(readPreloadElement(document) ?? {})
    const hydrate = () => hydrateRoot(root, app)
    // صفحة عالم: كودها (chunk لوحده، والـ HTML طالبه بـ modulepreload) بيوصل الأول، وبعدين الـ hydration. من غير
    // كده أي تحديث يسبقه (رد نصوص الموقع من الـ API) كان بيخلّي React يرمي الـ HTML الجاهز ويعرض هيكل
    // التحميل، فالصفحة بتختفي وترجع. لو التحميل فشل، `WorldRoute` بيحاول تاني وبيعرض الخطأ.
    const match = matchMarketingPath(pathOf(window.location.pathname))
    if (match !== null && isWorldRoute(match.route)) {
      void import('./public/world/WorldPage.tsx').then((page) => registerWorldPage(page.default)).catch(() => undefined).then(hydrate)
    } else {
      hydrate()
    }
  } else {
    createRoot(root).render(app)
  }
}
