import type { PublicPlan, PublicProduct } from '../api/company.ts'
import { IconCircleCheck } from '../components/icons.tsx'
import { DataTable, EmptyState, PlanName } from '../components/ui.tsx'
import { NOUNS, countPhrase } from '../lib/plural.ts'
import type { Column } from '../components/ui.tsx'
import { isSubscribable, planActivityName, visibleProducts } from '../lib/public-catalog.ts'
import { CatalogView } from './CatalogView.tsx'
import { Block, Intro } from './parts.tsx'
import { useReveal } from './useReveal.ts'

// كل سطر هنا متأكد منه من سلوك الخادم (ADR-0003 و ADR-0007). مفيش كلام عن الدفع لأنه لسه مش مبني.
const STEPS = [
  {
    title: 'سجّل شركتك',
    text: 'اسم الشركة وبريدك وكلمة سر. الحساب بيتفتح على طول.',
  },
  {
    title: 'اختار الباقة',
    text: 'لو اخترت باقة من صفحة الباقات قبل التسجيل، التجربة بتبدأ مباشرة بعد التسجيل. ولو لأ، تبدأها من «ابدأ تجربة» في لوحتك.',
  },
  {
    title: 'جرّب لحد ما المدة تخلص',
    text: 'تاريخ نهاية التجربة والأيام المتبقية ظاهرين في «اشتراكاتي».',
  },
  {
    title: 'عند نهاية المدة',
    text: 'حالة الاشتراك بتتحوّل لمنتهي تلقائياً. وتقدر تلغي التجربة قبل كده من «اشتراكاتي» (مالك الشركة بس).',
  },
] as const

const RULES = [
  'تجربة واحدة بس لكل شركة في كل نظام، وكمان لكل بريد إلكتروني في كل نظام.',
  'إلغاء التجربة ما بيرجّعش حقك فيها: مش هتقدر تبدأ تجربة تانية لنفس النظام.',
  'مدة التجربة بتتحدد من الباقة نفسها، مش من اختيارك.',
  'بدء التجربة وإلغاؤها من مالك الشركة بس.',
] as const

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
  return (
    <main className="web-page">
      <Intro title="شروط التجربة المجانية" lead="التجربة بتبدأ من غير بيانات دفع، ومدتها من الباقة اللي تختارها." />
      <div className="page web-body">
        <div className="web-trial">
          <section className="web-trial-steps" id="trial-steps" aria-labelledby="trial-steps-title">
            <h2 className="web-section-title" id="trial-steps-title">
              إزاي بتشتغل
            </h2>
            <ol className="web-timeline">
              {STEPS.map((step, index) => (
                <li key={step.title}>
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
              قواعد لازم تعرفها
            </h2>
            <ul className="web-checks">
              {RULES.map((rule) => (
                <li key={rule}>
                  <IconCircleCheck size={20} />
                  <span>{rule}</span>
                </li>
              ))}
            </ul>
          </aside>
        </div>

        <Block title="مدة التجربة لكل باقة" note="الأرقام من الباقات المنشورة دلوقتي." id="trial-durations">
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
                    شوف الباقات وابدأ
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
