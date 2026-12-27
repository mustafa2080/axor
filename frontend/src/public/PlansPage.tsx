import { EmptyState } from '../components/ui.tsx'
import {
  findActivity,
  findVisibleProduct,
  isSubscribable,
  plansForActivity,
  plansHref,
  plansViewOf,
  queryCode,
  visibleProducts,
} from '../lib/public-catalog.ts'
import { useSiteLocation } from '../lib/site-location.ts'
import { CatalogView } from './CatalogView.tsx'
import type { CatalogData } from './CatalogView.tsx'
import { FilterLinks } from './FilterLinks.tsx'
import { PlanCompare } from './PlanCompare.tsx'
import { Intro, Latin } from './parts.tsx'
import { PlanColumns } from './plan-parts.tsx'
import { SystemStatus, SystemsIndex } from './system-parts.tsx'
import { PLANS_TEXT } from '../lib/page-texts.ts'
import { useReveal } from './useReveal.ts'
import { usePageTexts } from './useSiteTexts.ts'

function PlansBody({ data, hash, t }: { data: CatalogData; hash: string; t: typeof PLANS_TEXT }) {
  const { products, plansByProduct } = data
  const shown = visibleProducts(products)
  const available = shown.filter(isSubscribable)
  const comingSoon = shown.filter((product) => !isSubscribable(product))
  // `?product=` مدخل من الرابط: نظام «متاح» بيتختار، و«قريباً» بيتنبّه عليه، وغير كده الأول المتاح.
  const requested = findVisibleProduct(products, queryCode(hash, 'product'))
  const selected = requested !== null && isSubscribable(requested) ? requested : (available[0] ?? null)
  const view = plansViewOf(hash)
  const activity = selected === null ? null : findActivity(selected, queryCode(hash, 'activity'))
  const plans = selected === null ? [] : plansForActivity(plansByProduct[selected.code] ?? [], activity)

  return (
    <>
      {requested !== null && !isSubscribable(requested) ? (
        <p className="notice web-notice" role="status">
          <bdi>{requested.name}</bdi>: لسه مش متاح الاشتراك فيه.
        </p>
      ) : null}

      {selected === null ? (
        <EmptyState title={t.emptyTitle} text={t.emptyText}>
          <a className="btn" href="/systems">
            شوف الأنظمة
          </a>
        </EmptyState>
      ) : (
        <section className="web-plans-view" id="plans-product" aria-labelledby="plans-product-title">
          {/* شريط الاختيارات: النظام وحالته، ثم النشاط وطريقة العرض. كلها روابط عادية. */}
          <div className="web-toolbar panel panel-tight">
            <div className="web-toolbar-head">
              <h2 className="web-toolbar-title" id="plans-product-title">
                <Latin>{selected.name}</Latin>
              </h2>
              <SystemStatus product={selected} />
            </div>
            <div className="web-toolbar-filters">
              {available.length > 1 ? (
                <FilterLinks
                  label="النظام"
                  items={available.map((product) => ({
                    href: plansHref({ product: product.code, view }),
                    label: product.name,
                    active: product.code === selected.code,
                  }))}
                />
              ) : null}
              {selected.activities.length > 0 ? (
                <FilterLinks
                  label="النشاط"
                  items={[
                    {
                      href: plansHref({ product: selected.code, view }),
                      label: 'كل الأنشطة',
                      active: activity === null,
                    },
                    ...selected.activities.map((item) => ({
                      href: plansHref({
                        product: selected.code,
                        activity: item.code,
                        view,
                      }),
                      label: item.name,
                      active: activity === item.code,
                    })),
                  ]}
                />
              ) : null}
              <FilterLinks
                label="العرض"
                items={[
                  {
                    href: plansHref({
                      product: selected.code,
                      activity,
                      view: 'cards',
                    }),
                    label: 'أعمدة',
                    active: view === 'cards',
                  },
                  {
                    href: plansHref({
                      product: selected.code,
                      activity,
                      view: 'compare',
                    }),
                    label: 'جدول مقارنة',
                    active: view === 'compare',
                  },
                ]}
              />
            </div>
          </div>
          {plans.length === 0 ? (
            <EmptyState
              title={activity === null ? 'مفيش باقات متاحة دلوقتي' : 'مفيش باقات للنشاط ده دلوقتي'}
              text={activity === null ? 'باقات النظام ده لسه ما اتنشرتش.' : 'جرّب نشاط تاني من الاختيارات.'}
            />
          ) : view === 'compare' ? (
            <PlanCompare product={selected} plans={plans} />
          ) : (
            <PlanColumns product={selected} plans={plans} headingLevel={3} />
          )}
          <p className="web-section-more">
            {t.trialNote} <a href="/trial">{t.trialLink}</a>
          </p>
        </section>
      )}

      {/* «قريباً» شريط نحيف تحت الباقات: الاسم والحالة بس، من غير رابط ولا كلام عن النظام. */}
      {comingSoon.length > 0 ? (
        <section className="web-plans-soon" id="plans-soon" aria-label="أنظمة قريباً">
          <SystemsIndex products={comingSoon} plansByProduct={plansByProduct} headingLevel={2} />
        </section>
      ) : null}
    </>
  )
}

/**
 * الباقات للزائر (من غير دخول): نظام ← نشاط ← باقات، بوضعين: أعمدة وجدول مقارنة. الاختيارات كلها في الرابط
 * (`?product=&activity=&view=`)، وبتتراجع على الكتالوج العام. الخادم هو اللي بيحدد المدة والحالة عند بدء التجربة.
 */
export function PlansPage() {
  // `المسار?الاستعلام`: دوال الفلاتر بتقرا اللي بعد `?` بس.
  const hash = useSiteLocation()
  useReveal()
  const t = usePageTexts('plans', PLANS_TEXT)
  return (
    <main className="web-page">
      <Intro title={t.title} lead={t.lead} />
      <div className="page web-body">
        <CatalogView>{(data) => <PlansBody data={data} hash={hash} t={t} />}</CatalogView>
      </div>
    </main>
  )
}
