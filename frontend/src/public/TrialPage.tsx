import type { PublicPlan, PublicProduct } from '../api/company.ts'
import { IconCircleCheck } from '../components/icons.tsx'
import { DataTable, EmptyState, PlanName } from '../components/ui.tsx'
import { NOUNS, countPhrase } from '../lib/plural.ts'
import type { Column } from '../components/ui.tsx'
import { isSubscribable, planActivityName, visibleProducts } from '../lib/public-catalog.ts'
import { CatalogView } from './CatalogView.tsx'
import { Block, Intro } from './parts.tsx'
import { TRIAL_TEXT } from '../lib/page-texts.ts'
import { useReveal } from './useReveal.ts'
import { usePageTexts } from './useSiteTexts.ts'

interface TrialRow {
  product: PublicProduct
  plan: PublicPlan
}

const COLUMNS: Column<TrialRow>[] = [
  {
    key: 'plan',
    header: 'الباقة',
    cell: ({ plan }) => <PlanName code={plan.code} />,
  },
  {
    key: 'activity',
    header: 'النشاط',
    cell: ({ product, plan }) => planActivityName(product, plan),
  },
  {
    key: 'trial',
    header: 'مدة التجربة',
    cell: ({ plan }) => (plan.trialDays > 0 ? countPhrase(plan.trialDays, NOUNS.day) : 'من غير تجربة'),
  },
]

/**
 * شروط التجربة المجانية قبل التسجيل. المدة الفعلية لكل باقة بتتقرا من الكتالوج العام (اللي الخادم بيطبّق منه
 * المدة عند بدء التجربة) وبتترسم على مسطرة الأيام، والباقي نص ثابت من السلوك المؤكد. مفيش وعود عن حاجة لسه
 * مش متنفذة.
 */
export function TrialPage() {
  useReveal()
  const t = usePageTexts('trial', TRIAL_TEXT)
  return (
    <main className="web-page">
      <Intro title={t.title} lead={t.lead} />
      <div className="page web-body">
        <div className="web-trial">
          <section className="web-trial-steps" id="trial-steps" aria-labelledby="trial-steps-title">
            <h2 className="web-section-title" id="trial-steps-title">
              {t.stepsTitle}
            </h2>
            <ol className="web-timeline">
              {t.steps.map((step, index) => (
                <li key={index}>
                  <span className="web-step-no" aria-hidden="true">
                    {index + 1}
                  </span>
                  <div>
                    <h3>{step.title}</h3>
                    <p>{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <aside className="web-trial-rules panel" id="trial-rules" aria-labelledby="trial-rules-title">
            <h2 className="panel-title" id="trial-rules-title">
              {t.rulesTitle}
            </h2>
            <ul className="web-checks">
              {t.rules.map((rule, index) => (
                <li key={index}>
                  <IconCircleCheck size={20} />
                  <span>{rule}</span>
                </li>
              ))}
            </ul>
          </aside>
        </div>

        <Block title={t.durationsTitle} note={t.durationsNote} id="trial-durations">
        <CatalogView>
          {({ products, plansByProduct }) => {
            const groups = visibleProducts(products)
              .filter(isSubscribable)
              .map((product) => ({
                product,
                rows: (plansByProduct[product.code] ?? []).filter((plan) => plan.trialDays > 0).map((plan) => ({ product, plan })),
              }))
              .filter((group) => group.rows.length > 0)
            if (groups.length === 0) {
              return (
                <EmptyState title="مفيش باقات بتجربة مجانية دلوقتي" text="تقدر تشوف كل الباقات المتاحة.">
                  <a className="btn" href="/plans">
                    شوف الباقات
                  </a>
                </EmptyState>
              )
            }
            return (
              <div className="web-stack">
                {groups.map(({ product, rows }) => (
                  <DataTable
                    key={product.code}
                    caption={`باقات ${product.name} بتجربة مجانية`}
                    columns={COLUMNS}
                    measure="medium"
                    rows={rows}
                    rowKey={({ plan }) => `${plan.code}:${plan.activity ?? ''}`}
                  />
                ))}
                <p>
                  <a className="btn btn-primary" href="/plans">
                    {t.cta}
                  </a>
                </p>
              </div>
            )
          }}
        </CatalogView>
        </Block>
      </div>
    </main>
  )
}
