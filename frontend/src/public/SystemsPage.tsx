import { EmptyState } from '../components/ui.tsx'
import { visibleProducts } from '../lib/public-catalog.ts'
import { CatalogView } from './CatalogView.tsx'
import { Block, Intro, SystemsIndex } from './parts.tsx'
import { useReveal } from './useReveal.ts'

/**
 * الأنظمة للزائر: لوح لكل نظام فيه الحالة والأنشطة وأقل سعر. «متاح» ليه رابط للباقات، و«قريباً» من غير أي
 * طريق للتسجيل. الأنظمة المعطّلة مش بتظهر. الكتالوج العام فيه الاسم والأنشطة بس، فمفيش وصف مخترع.
 */
export function SystemsPage() {
  useReveal()
  return (
    <main className="web-page">
      <Intro title="الأنظمة" lead="كل نظام ليه باقاته وتجربته المجانية، وكلهم تحت حساب شركتك." />
      <div className="page web-body">
        <CatalogView>
          {({ products, plansByProduct }) => {
            const visible = visibleProducts(products)
            if (visible.length === 0) {
              return (
                <EmptyState title="مفيش أنظمة معروضة دلوقتي" text="أول ما نظام يتنشر هيظهر هنا.">
                  <a className="btn" href="/">
                    الرجوع للرئيسية
                  </a>
                </EmptyState>
              )
            }
            // المتاح عرض رئيسي بعرض الصفحة، و«قريباً» شريط نحيف تحته من غير أي طريق للتسجيل.
            return (
              <Block id="systems-list" note="تقدر تبدأ تجربة مجانية على أي باقة فيها تجربة في نظام متاح.">
                <SystemsIndex products={visible} plansByProduct={plansByProduct} headingLevel={2} />
              </Block>
            )
          }}
        </CatalogView>
      </div>
    </main>
  )
}
