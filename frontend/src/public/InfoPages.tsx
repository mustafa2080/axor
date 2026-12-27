import type { MouseEvent, ReactNode } from 'react'
import { IconInfo, IconMail } from '../components/icons.tsx'
import { ErrorNote, Loading } from '../components/ui.tsx'
import { PAGE_LABELS, formatDay } from '../lib/page-content.ts'
import type { ContactContent, FaqContent, LegalContent, PageContents, PageKey } from '../lib/page-content.ts'
import { contactHref, isPlaceholderEmail } from '../lib/site-info.ts'
import { Intro } from './parts.tsx'
import { RouteCards } from './site-links.tsx'
import { usePageContent } from './usePageContent.ts'
import './info-pages.css'

/**
 * صفحات المعلومات: الأسئلة الشائعة، تواصل معنا، الشروط، الخصوصية (ADR-0028 وADR-0057). النصوص بتتكتب من
 * لوحة الإدارة، ومفيش نص افتراضي. كل نص بيتعرض كنص عادي (مش HTML). كل صفحة بتفتح بشريط العنوان الكحلي،
 * وتحته تخطيط على قد نوعها: الأسئلة ألواح بتتفتح، التواصل بطاقات، والشروط والخصوصية نص للقراءة جنبه فهرس.
 */

/** لحد العدد ده الأسئلة قليلة: أول سؤال بيتفتح لوحده، فالصفحة ما تبانش عناوين من غير كلام. */
const FAQ_FEW = 3

/**
 * الأسئلة في عمود، وجنبها لوح «ما لقيتش إجابتك؟» بطرق موجودة فعلاً (تواصل، شروط التجربة، الباقات). كده صفحة
 * فيها سؤالين بتبان مقصودة مش ناقصة، ومن غير ما نخترع أسئلة.
 */
function FaqView({ content }: { content: FaqContent }) {
  const few = content.items.length <= FAQ_FEW
  return (
    <>
      <Intro title={content.title} />
      <div className="page web-body info-faq-layout">
        <section className="info-faq-main" aria-label={content.title}>
          <ul className="web-faq info-faq">
            {content.items.map((item, index) => (
              <li key={`${index}-${item.question}`}>
                <details open={few && index === 0 ? true : undefined}>
                  <summary>{item.question}</summary>
                  {item.answer.map((paragraph, i) => (
                    <p key={i}>{paragraph}</p>
                  ))}
                </details>
              </li>
            ))}
          </ul>
        </section>
        <aside className="info-faq-side panel panel-holo" aria-labelledby="faq-more-title">
          <h2 className="panel-title" id="faq-more-title">
            ما لقيتش إجابتك؟
          </h2>
          <p className="panel-text">الطرق دي بتوصّلك للي محتاجه.</p>
          <RouteCards routes={['contact', 'trial', 'plans']} compact />
        </aside>
      </div>
    </>
  )
}

/**
 * تواصل معنا. البريد والتفاصيل بيظهروا لما يتحددوا من لوحة الإدارة؛ ولو ما اتحددوش مفيش جملة «لسه» ولا لوح
 * فاضي: الصفحة بتعرض الطرق الموجودة فعلاً (الأسئلة لو منشورة، بدء التجربة، شروطها، الدخول للوحة الشركة).
 * `content: null` (الصفحة ما اتنشرتش) بيتعامل زي «مفيش بيانات».
 */
function ContactView({ content, faqPublished }: { content: ContactContent | null; faqPublished: boolean }) {
  // عنوان على نطاق محجوز للأمثلة (example / test / invalid) مش بريد حقيقي: بيتعامل كأنه لسه ما اتحددش.
  const email = content === null || isPlaceholderEmail(content.email) ? null : content.email
  const href = contactHref(email)
  const details = content === null ? [] : content.details.filter((row) => row.label.trim() !== '' && row.value.trim() !== '')
  const configured = (href !== null && email !== null) || details.length > 0
  // المقدمة المكتوبة («ابعت لنا…») بتظهر بس لو فيه وسيلة فعلاً: بريد حقيقي، أو تفاصيل من غير بريد محجوز للأمثلة.
  const reachable = (href !== null && email !== null) || (details.length > 0 && content !== null && !isPlaceholderEmail(content.email))
  const routes = faqPublished ? (['faq', 'plans', 'trial', 'login'] as const) : (['plans', 'trial', 'login'] as const)
  return (
    <>
      <Intro title={content?.title ?? PAGE_LABELS.contact} lead={reachable ? content?.intro : 'اختار الطريق اللي يناسبك.'} />
      <div className="page web-body info-contact">
        {configured ? (
          <div className="info-cards">
            {href !== null && email !== null ? (
              <section className="info-card info-card-main panel panel-holo">
                <span className="info-card-icon">
                  <IconMail size={24} />
                </span>
                <h2 className="panel-title">البريد الإلكتروني</h2>
                <p>
                  <a className="info-mail" href={href} dir="ltr">
                    {email}
                  </a>
                </p>
              </section>
            ) : null}
            {details.map((row, index) => (
              <section className="info-card panel" key={`${index}-${row.label}`}>
                <span className="info-card-icon">
                  <IconInfo size={24} />
                </span>
                <h2 className="panel-title">{row.label}</h2>
                <p>{row.value}</p>
              </section>
            ))}
          </div>
        ) : null}
        <section className="info-routes" aria-label="طرق تانية">
          <RouteCards routes={routes} />
        </section>
      </div>
    </>
  )
}

/** أقل عدد بنود يستاهل فهرس جنب النص. */
const LEGAL_INDEX_MIN = 3

function LegalView({ content, preview }: { content: LegalContent; preview: boolean }) {
  const indexed = !preview && content.sections.length >= LEGAL_INDEX_MIN
  return (
    <>
      <Intro title={content.title} lead={`آخر تحديث: ${formatDay(content.updatedOn)}`} />
      <div className={indexed ? 'page web-body info-legal info-legal-indexed' : 'page web-body info-legal'}>
        {indexed ? (
          <nav className="info-index panel panel-tight" aria-label="بنود الصفحة">
            <ol>
              {content.sections.map((section, index) => (
                <li key={`${index}-${section.heading}`}>
                  <a href={`#clause-${index + 1}`}>{section.heading}</a>
                </li>
              ))}
            </ol>
          </nav>
        ) : null}
        <div className="info-clauses">
          {content.sections.map((section, index) => (
            <section className="info-clause" key={`${index}-${section.heading}`} id={preview ? undefined : `clause-${index + 1}`}>
              <h2>
                <span className="info-clause-no" aria-hidden="true">
                  {index + 1}
                </span>
                {section.heading}
              </h2>
              <div className="info-prose">
                {section.paragraphs.map((paragraph, i) => (
                  <p key={i}>{paragraph}</p>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </>
  )
}

/** الصفحة لما ما تتنشرتش: بتقول الحقيقة في سطر، وتحته طرق موجودة فعلاً. مفيش نص مخترع. */
function Unpublished({ pageKey }: { pageKey: PageKey }) {
  return (
    <>
      <Intro title={PAGE_LABELS[pageKey]} lead="الصفحة دي لسه ما اتنشرتش." />
      <div className="page web-body info-contact">
        <section className="info-routes" aria-label="حالة الصفحة">
          <RouteCards routes={['home', 'plans', 'trial']} />
        </section>
      </div>
    </>
  )
}

/**
 * عرض المحتوى. نفسه بيتستخدم في الصفحة العامة وفي معاينة لوحة الإدارة (`preview`)، فاللي المدير بيشوفه
 * قبل الحفظ هو اللي الزائر هيشوفه بعده. `content: null` = ما اتنشرتش.
 */
export function PageView({
  pageKey,
  content,
  preview = false,
  faqPublished = false,
}: {
  pageKey: PageKey
  content: PageContents[PageKey] | null
  preview?: boolean
  /** صفحة الأسئلة منشورة وفيها أسئلة؟ صفحة التواصل بتعرض رابطها بس لو آه. */
  faqPublished?: boolean
}) {
  const Root = preview ? 'div' : 'main'
  const stop = preview
    ? (event: MouseEvent) => {
        if ((event.target as HTMLElement).closest('a') !== null) event.preventDefault()
      }
    : undefined
  let body: ReactNode
  if (pageKey === 'contact') body = <ContactView content={content as ContactContent | null} faqPublished={faqPublished} />
  else if (content === null) body = <Unpublished pageKey={pageKey} />
  else if (pageKey === 'faq') body = <FaqView content={content as FaqContent} />
  else body = <LegalView content={content as LegalContent} preview={preview} />
  return (
    <Root className={preview ? 'web-page info info-preview' : 'web-page info'} onClick={stop}>
      {body}
    </Root>
  )
}

/** الصفحة العامة لمفتاح واحد: بتحمّل المحتوى وتعرضه. */
export function InfoPage({ pageKey }: { pageKey: PageKey }) {
  const state = usePageContent(pageKey)
  if (state.status === 'loading') {
    return (
      <main className="web-page info">
        <Intro title={PAGE_LABELS[pageKey]} />
        <div className="page web-body">
          <Loading />
        </div>
      </main>
    )
  }
  if (state.status === 'error') {
    return (
      <main className="web-page info">
        <Intro title={PAGE_LABELS[pageKey]} />
        <div className="page web-body">
          <div className="web-failed">
            <ErrorNote message="تعذّر تحميل الصفحة." />
            <button type="button" className="btn" onClick={state.retry}>
              إعادة المحاولة
            </button>
          </div>
        </div>
      </main>
    )
  }
  return pageKey === 'contact' ? <ContactPage content={state.content as ContactContent | null} /> : <PageView pageKey={pageKey} content={state.content} />
}

/** صفحة التواصل العامة: بتسأل عن صفحة الأسئلة عشان تعرض رابطها بس لو منشورة وفيها أسئلة. */
function ContactPage({ content }: { content: ContactContent | null }) {
  const faq = usePageContent('faq')
  const faqPublished = faq.status === 'ready' && faq.content !== null && faq.content.items.length > 0
  return <PageView pageKey="contact" content={content} faqPublished={faqPublished} />
}
