import { Suspense, createElement, lazy } from 'react'
import { Loading } from '../../components/ui.tsx'
import { loadPart } from '../../lib/load-part.ts'
import { registeredWorldPage } from './world-registry.ts'
import type { WorldPageProps } from './world-registry.ts'

// مدخل صفحات «عالم AXOR» من الموقع العام. كود العوالم كله (الصفحات، المرشد، الكرة، world.css) في chunk لوحده
// بيتحمّل لما الزائر يفتح مسار `/world` بس، فباقي الصفحات العامة ما بتشيلش منه حاجة.
//
// وقت بناء الـ HTML الجاهز (prerender) الصفحة بتتسجّل هنا مباشرة (`registerWorldPage`) فبتترسم كاملة جوه حد
// Suspense. في المتصفح لو الزائر فتح عالم مباشرة، `site-main.tsx` بيحمّل الـ chunk ويسجّله قبل الـ hydration
// (من غير وميض ولا خطأ تطابق)، وفي التنقل من صفحة تانية الصفحة lazy وبيظهر هيكل التحميل للحظة.

const LazyWorldPage = lazy(() => loadPart(() => import('./WorldPage.tsx')))

export function WorldRoute({ world }: WorldPageProps) {
  return (
    <Suspense
      fallback={
        <main className="page">
          <Loading />
        </main>
      }
    >
      {createElement(registeredWorldPage() ?? LazyWorldPage, { world })}
    </Suspense>
  )
}
