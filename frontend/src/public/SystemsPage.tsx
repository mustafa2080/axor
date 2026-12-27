import { EmptyState } from '../components/ui.tsx'
import { visibleProducts } from '../lib/public-catalog.ts'
import { CatalogView } from './CatalogView.tsx'
import { Block, Intro } from './parts.tsx'
import { SystemsIndex } from './system-parts.tsx'
import { SYSTEMS_TEXT } from '../lib/page-texts.ts'
import { useReveal } from './useReveal.ts'
import { usePageTexts } from './useSiteTexts.ts'

/**
 * الأنظمة للزائر: لوح لكل نظام فيه الحالة والأنشطة وأقل سعر. «متاح» ليه رابط للباقات، و«قريباً» من غير أي
 * طريق للتسجيل. الأنظمة المعطّلة مش بتظهر. الكتالوج العام فيه الاسم والأنشطة بس، فمفيش وصف مخترع.
 */
export function SystemsPage() {
  useReveal()
  const t = usePageTexts('systems', SYSTEMS_TEXT)
  return (
    <main className="web-page">
      <Intro title={t.title} lead={t.lead} />
      <div className="page web-body">
        <CatalogView>
          {({ products, plansByProduct }) => {
            const visible = visibleProducts(products)
            if (visible.length === 0) {
              return (
                <EmptyState title={t.emptyTitle} text={t.emptyText}>
                  <a className="btn" href="/">
                    الرجوع للرئيسية
                  </a>
                </EmptyState>
              )
            }
            // المتاح عرض رئيسي بعرض الصفحة، و«قريباً» شريط نحيف تحته من غير أي طريق للتسجيل.
            return (
              <Block id="systems-list" note={t.note}>
                <SystemsIndex products={visible} plansByProduct={plansByProduct} headingLevel={2} />
              </Block>
            )
          }}
        </CatalogView>
      </div>
    </main>
  )
}
