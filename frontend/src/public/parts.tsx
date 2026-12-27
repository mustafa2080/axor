import { useId } from 'react'
import type { ReactNode } from 'react'
import { CircuitTrace, GridBackdrop } from '../components/ui.tsx'

// هيكل الصفحة العامة (ADR-0057، المرجع قسم 4): شريط رأس الصفحة الكحلي والقسم. بطاقات الأنظمة في `system-parts.tsx`،
// ألواح الباقات في `plan-parts.tsx`، وروابط ختام الصفحات في `site-links.tsx`.

/** اسم لاتيني (STARK، AXOR) وسط كلام عربي: معزول عشان علامات الترقيم ما تنطّش. */
export function Latin({ children }: { children: ReactNode }) {
  return <bdi>{children}</bdi>
}

/**
 * رأس صفحة عامة: شريط كحلي غامق في الوضعين (`band-dark`) بعرض الصفحة كله، وراه شبكة خطوط وخط دايرة كهربية
 * في الركن. فيه رابط الرجوع أو الحالة (`rail`)، العنوان (h1)، جملة واحدة حقيقية، و`aside` على حافة النهاية
 * (رقم الصفحة) لو ليها واحد. لازم يتحط برّه `.page` عشان ياخد العرض كله.
 */
export function Intro({
  title,
  lead,
  rail,
  aside,
  titleId,
}: {
  title: ReactNode
  lead?: string | null
  rail?: ReactNode
  aside?: ReactNode
  titleId?: string
}) {
  const text = typeof lead === 'string' && lead.trim() !== '' ? lead : null
  return (
    <header className="web-intro band-dark has-backdrop">
      <GridBackdrop />
      <CircuitTrace variant="corner" className="web-intro-trace" />
      <div className="web-intro-inner">
        {rail === undefined || rail === null ? null : <div className="web-intro-rail">{rail}</div>}
        <div className="web-intro-body">
          <div className="web-intro-text">
            <h1 id={titleId}>{title}</h1>
            {text === null ? null : <p className="web-intro-lead">{text}</p>}
          </div>
          {aside === undefined || aside === null ? null : <div className="web-intro-aside">{aside}</div>}
        </div>
      </div>
    </header>
  )
}

/**
 * قسم في صفحة عامة: عنوان (h2 افتراضياً) وجملة اختيارية فوق المحتوى، و`aside` على حافة النهاية (رابط أو
 * تصفية). `center` للأقسام المتماثلة (صف الأيقونات). الأقسام بتظهر بحركة خفيفة لما تدخل الشاشة (`data-reveal`)؛
 * المحتوى موجود في الـ HTML من الأول وعمره ما بيستخبى من غير سكربت.
 */
export function Block({
  id,
  title,
  note,
  aside,
  center = false,
  headingLevel = 2,
  className,
  children,
}: {
  id?: string
  title?: ReactNode
  note?: string | null
  aside?: ReactNode
  center?: boolean
  headingLevel?: 2 | 3
  className?: string
  children: ReactNode
}) {
  const generated = useId()
  const titleId = title === undefined ? undefined : `${id ?? generated}-title`
  const Heading = headingLevel === 2 ? 'h2' : 'h3'
  const classes = ['web-section', center ? 'web-section-center' : '', className ?? ''].filter((part) => part !== '').join(' ')
  return (
    <section className={classes} id={id} aria-labelledby={titleId} aria-label={title === undefined ? (note ?? undefined) : undefined} data-reveal="">
      {title === undefined && (aside === undefined || aside === null) && (note === undefined || note === null) ? null : (
        <header className="web-section-head">
          <div className="web-section-heading">
            {title === undefined ? null : (
              <Heading className="web-section-title" id={titleId}>
                {title}
              </Heading>
            )}
            {note === undefined || note === null || note.trim() === '' ? null : <p className="web-section-note">{note}</p>}
          </div>
          {aside === undefined || aside === null ? null : <div className="web-section-aside">{aside}</div>}
        </header>
      )}
      {children}
    </section>
  )
}
