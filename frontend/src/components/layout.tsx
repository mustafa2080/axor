import { useId } from 'react'
import type { ReactNode } from 'react'
import { Figure } from './Figure.tsx'

/**
 * الشريط الجانبي للقسم (ADR-0046): عنوان القسم العادي وسطر توضيح اختياري. مفيش فيه أي زخرفة ولا ترقيم.
 * من 960px بياخد 3 أعمدة على حافة البداية (اليمين في RTL)، وتحتها بيتطوي سطر فوق المحتوى.
 */
export function Rail({ children }: { children?: ReactNode }) {
  return <div className="section-rail">{children}</div>
}

/**
 * قسم: خط كامل العرض فوقه، ثم الشريط (3 أعمدة) والمحتوى (9 أعمدة) بينهم خط شعري. `label` عنوان القسم
 * (h2 افتراضياً) وبيسمّي القسم لقارئ الشاشة. `wide` بيشيل الشريط ويدّي المحتوى العرض كله (جدول عريض).
 */
export function Section({
  label,
  note,
  rail,
  wide = false,
  headingLevel = 2,
  id,
  children,
}: {
  label?: string
  note?: string
  rail?: ReactNode
  wide?: boolean
  headingLevel?: 2 | 3
  id?: string
  children: ReactNode
}) {
  const generated = useId()
  const titleId = label === undefined ? undefined : `${id ?? generated}-title`
  const Heading = headingLevel === 2 ? 'h2' : 'h3'
  return (
    <section className={wide ? 'section section-wide' : 'section'} id={id} aria-labelledby={titleId}>
      {wide && label === undefined ? null : (
        <Rail>
          {label === undefined ? null : (
            <Heading className="section-label" id={titleId}>
              {label}
            </Heading>
          )}
          {note === undefined ? null : <p className="section-note">{note}</p>}
          {rail}
        </Rail>
      )}
      <div className="section-body">{children}</div>
    </section>
  )
}

export interface HeaderFigure {
  value: number | string | null | undefined
  unit?: string | undefined
  label: string
  words?: boolean | undefined
  tone?: 'danger' | undefined
  /** اسم ثابت للرقم (`data-kpi`) عشان الاختبارات تلاقيه. */
  id?: string | undefined
}

/**
 * رأس صفحة اللوحة (المرجع 5.5): خط كامل العرض، العنوان (h1) على حافة البداية، ورقم الصفحة الرئيسي الواحد على
 * حافة النهاية بخط الأرقام لو الصفحة ليها رقم (عدد الشركات، الأيام الباقية). تحته جملة واحدة على الأكتر.
 */
export function PageHeader({
  title,
  text,
  figure,
  how,
  children,
}: {
  title: string
  /** جملة واحدة قصيرة (سطر واحد). شرح «الرقم ده محسوب إزاي» مكانه `how`. */
  text?: ReactNode
  /** شرح طريقة حساب رقم الصفحة: بيتطوى ورا «إزاي الرقم ده محسوب؟». */
  how?: ReactNode
  /** رقم الصفحة، أو رقمين على الأكتر جنب بعض (نظرة عامة: المتأخر · خلال 7 أيام). `tone: 'danger'` بلون الخطر. */
  figure?: HeaderFigure | readonly HeaderFigure[] | undefined
  children?: ReactNode
}) {
  const figures = figure === undefined ? [] : Array.isArray(figure) ? (figure as readonly HeaderFigure[]).slice(0, 2) : [figure as HeaderFigure]
  return (
    <header className="page-header">
      <h1>{title}</h1>
      {/* ترتيب القراءة: العنوان، الجملة، وبعدين الرقم. على الشاشة الواسعة الرقم بيتحط في صف العنوان بالـ CSS. */}
      {text === undefined || text === null || (typeof text === 'string' && text.trim() === '') ? null : <p className="page-header-text">{text}</p>}
      {figures.length === 0 ? null : (
        <div className="page-header-figures">
          {figures.map((item) => (
            <div key={item.label} data-kpi={item.id} className={item.tone === 'danger' && typeof item.value === 'number' && item.value > 0 ? 'page-header-figure figure-danger' : 'page-header-figure'}>
              <Figure value={item.value} unit={item.unit} label={item.label} words={item.words} size="md" />
            </div>
          ))}
        </div>
      )}
      {how === undefined || how === null ? null : (
        <details className="how">
          <summary>إزاي الرقم ده محسوب؟</summary>
          <p>{how}</p>
        </details>
      )}
      {children === undefined || children === null ? null : <div className="page-header-actions">{children}</div>}
    </header>
  )
}
