import { cloneElement, isValidElement, useEffect, useId, useRef, useState } from 'react'
import type { ComponentPropsWithRef, ReactElement, ReactNode } from 'react'
import { planName } from '../lib/plan-labels.ts'
import { fitModal } from '../lib/modal-fit.ts'
import { fieldErrorText } from '../lib/ui-text.ts'
import { detectTier } from '../three/env.ts'
import { CloseIcon, IconChevronForward, IconEye, IconEyeOff } from './icons.tsx'

// المكوّنات المشتركة (ADR-0057). الملف ده كمان نقطة الاستيراد الواحدة: الصفحات بتستورد كله من هنا.
export { Status } from './Status.tsx'
export type { StatusKind } from './Status.tsx'
export { Figure, Numeral } from './Figure.tsx'
export type { FigureSize } from './Figure.tsx'
export { PageHeader, Rail, Section } from './layout.tsx'
export { CompactRows, DataTable, Pager, RowMenu, TableCaption } from './DataTable.tsx'
export type { Column } from './DataTable.tsx'
export { DayRulerCountdown, DayRulerMark, DayRulerStrip } from './DayRuler.tsx'
export { CircuitTrace, GridBackdrop, HairlineDivider } from './motifs.tsx'

/**
 * رسمة علامة AXOR «القمة» (ADR-0039 وADR-0057): حرف A من ضلعين ونقطة محور، على بلاطة كحلي بزوايا مدوّرة وحد
 * أفتح؛ الحرف أبيض والنقطة سماوي. الألوان من classes (`.brand-tile` وأخواتها) وثابتة في الوضعين. نفس الرسمة
 * في `public/favicon.svg`. لتبديل العلامة: docs/brand/README.md.
 */
export function BrandGlyph({ className = 'brand-mark' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect className="brand-tile" x="1" y="1" width="62" height="62" rx="14" strokeWidth="2" />
      <path className="brand-stroke" d="M17 47 32 17l15 30" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
      <circle className="brand-dot" cx="32" cy="43" r="5" />
    </svg>
  )
}

/** علامة AXOR مع الاسم بخط النص وزن 600. الاسم لاتيني دايماً، فالاتجاه ثابت LTR (العلامة على الشمال). */
/** علامة الموقع. `logo`: صورة من مكتبة الموقع اتحددت من اللوحة (ADR-0061) بدل العلامة الأصلية. */
export function BrandMark({ logo = null }: { logo?: string | null }) {
  if (logo !== null) {
    return (
      <span className="brand">
        <img className="brand-logo" src={logo.replace(/-960\.webp$/, '-480.webp')} alt="AXOR" />
      </span>
    )
  }
  return (
    <span className="brand">
      <BrandGlyph />
      <span className="brand-name">AXOR</span>
    </span>
  )
}

/** علامة «شغّال»: نقطة صغيرة بتنبض (شفافية بس). للأفعال القصيرة. */
export function Spinner() {
  return <span className="spinner" aria-hidden="true" />
}

export type LoadingShape = 'cards' | 'grid' | 'table' | 'overview' | 'calendar' | 'profile'

/**
 * حالة تحميل (المرجع 5.7): بلوكات مسطّحة بشكل المحتوى اللي جاي، من غير لمعان، وقارئ الشاشة بياخد الرسالة.
 * `cards` مجموعات تحت بعض، `grid` شبكة (الأنظمة والباقات)، `table` صفوف جدول.
 */
export function Loading({ label = 'جاري التحميل…', shape = 'cards' }: { label?: string; shape?: LoadingShape }) {
  return (
    <div className={shape === 'grid' ? 'loading loading-grid' : 'loading'} role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      {shape === 'overview' ? (
        // على شكل النظرة العامة: قسم «محتاج متابعة» بصفوفه، قسم الشريط، وقسم الأرقام الأربعة؛ كل قسم بعموده الجانبي.
        <div className="skeleton-page" aria-hidden="true">
          {/* مكان مجسّم غرفة التحكم (نفس نسبة OwnerStage): لو المتصفح بدون WebGL مفيش مجسّم فمفيش بلوك. */}
          {typeof window !== 'undefined' && detectTier() !== 'still' ? <span className="skeleton skeleton-stage" /> : null}
          <div className="skeleton-pair">
            <span className="skeleton skeleton-line short" />
            <div>
              {[0, 1, 2, 3].map((key) => (
                <div className="skeleton-row" key={key}>
                  <span className="skeleton" />
                  <span className="skeleton" />
                  <span className="skeleton" />
                </div>
              ))}
            </div>
          </div>
          <div className="skeleton-pair">
            <span className="skeleton skeleton-line short" />
            <span className="skeleton skeleton-strip" />
          </div>
          <div className="skeleton-pair">
            <span className="skeleton skeleton-line short" />
            <div className="skeleton-figures">
              {[0, 1, 2, 3].map((key) => (
                <span className="skeleton skeleton-figure" key={key} />
              ))}
            </div>
          </div>
        </div>
      ) : shape === 'calendar' ? (
        <div className="skeleton-calendar" aria-hidden="true">
          {Array.from({ length: 35 }, (_, key) => (
            <span className="skeleton-cell" key={key}>
              <span className="skeleton skeleton-dot" />
            </span>
          ))}
        </div>
      ) : shape === 'profile' ? (
        <div className="skeleton-page" aria-hidden="true">
          {[0, 1, 2].map((key) => (
            <div className="skeleton-pair" key={key}>
              <span className="skeleton skeleton-line short" />
              <div className="skeleton-lines">
                <span className="skeleton skeleton-title" />
                <span className="skeleton skeleton-line" />
                <span className="skeleton skeleton-line short" />
              </div>
            </div>
          ))}
        </div>
      ) : shape === 'table' ? (
        <div aria-hidden="true">
          {[0, 1, 2, 3, 4].map((key) => (
            <div className="skeleton-row" key={key}>
              <span className="skeleton" />
              <span className="skeleton" />
              <span className="skeleton" />
            </div>
          ))}
        </div>
      ) : (
        (shape === 'grid' ? [0, 1, 2] : [0, 1]).map((key) => (
          <div className="skeleton-card" aria-hidden="true" key={key}>
            <span className="skeleton skeleton-title" />
            <span className="skeleton skeleton-line" />
            <span className="skeleton skeleton-line short" />
            {shape === 'grid' ? <span className="skeleton skeleton-button" /> : null}
          </div>
        ))
      )}
    </div>
  )
}

/**
 * حالة فاضية (المرجع 5.7): خط شعري، جملة واحدة بتقول إيه اللي مش موجود، وإجراء واحد لو في خطوة فعلاً
 * (`children`). على حافة البداية، من غير رسمة ولا أيقونة.
 */
export function EmptyState({ title, text, children }: { title: string; text?: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <p className="empty-title">{title}</p>
      {text === undefined || text.trim() === '' ? null : <p className="empty-text">{text}</p>}
      {children === undefined || children === null ? null : <div className="empty-actions">{children}</div>}
    </div>
  )
}

/** ملاحظة خطأ: خط فوقها وكلمة «خطأ» ثم النص بلون الخطر (من غير شريط جانبي). `null` أو نص فاضي: مفيش حاجة. */
export function ErrorNote({ message }: { message: string | null | undefined }) {
  if (message === null || message === undefined || message.trim() === '') return null
  return (
    <p className="error-note" role="alert">
      {message}
    </p>
  )
}

/** شريط بعرض الصفحة (الخادم مشغول، إعلان قصير): خط فوقه ونص عادي. الحاوية live والنص هو اللي بيظهر ويختفي. */
export function Banner({ message }: { message: string | null | undefined }) {
  const text = message === null || message === undefined || message.trim() === '' ? null : message
  return (
    <div role="status" aria-live="polite">
      {text === null ? null : <p className="banner">{text}</p>}
    </div>
  )
}

/**
 * قائمة اختيار (المرجع 5.2): `<select>` الأصلي نفسه (لوحة المفاتيح وقارئ الشاشة زي ما هم) بشكل الحقل: حد 1px
 * وزوايا قايمة، والسهم مرسوم بخطين شعريين على حافة النهاية بدل سهم المتصفح. كل الخصائص بتروح للـ `<select>`.
 */
export function Select({ className, ...props }: ComponentPropsWithRef<'select'>) {
  return (
    <span className={className === undefined ? 'select' : `select ${className}`}>
      <select {...props} />
    </span>
  )
}

type ControlProps = { id?: string; type?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean | 'true' | 'false' }

/**
 * حقل كلمة السر ومعاه زرار «إظهار». `Field` بيلف بيه أي `<input type="password">`، فكل الشاشات واخداه من غير
 * سطر زيادة. التدقيق الإملائي مقفول: الحقل الظاهر نوعه نص، وبعض المتصفحات بتبعت النص لخدمة تدقيق على الإنترنت.
 */
function PasswordControl({ control }: { control: ReactElement<ControlProps> }) {
  const [shown, setShown] = useState(false)
  const hidden = { type: shown ? 'text' : 'password', spellCheck: false, autoCapitalize: 'none', autoCorrect: 'off' }
  return (
    <span className="password">
      {cloneElement(control, hidden)}
      <button type="button" className="icon-btn" aria-label={shown ? 'إخفاء كلمة السر' : 'إظهار كلمة السر'} aria-controls={control.props.id} onClick={() => setShown(!shown)}>
        {shown ? <IconEyeOff size={20} /> : <IconEye size={20} />}
      </button>
    </span>
  )
}

function isControl(node: ReactNode): node is ReactElement<ControlProps> {
  return isValidElement(node) && (node.type === 'input' || node.type === 'select' || node.type === 'textarea' || node.type === Select)
}

/**
 * حقل بعنوانه (المرجع 5.2): العنوان فوق الحقل، المساعدة تحته، والخطأ تحته بنص بيبدأ بـ«خطأ:».
 * لو الابن `input` أو `select` أو `textarea` مباشر: العنوان `<label for>` والمساعدة والخطأ متوصّلين بـ
 * `aria-describedby`، والحقل بياخد `aria-invalid` لما يكون فيه خطأ. أي ابن تاني (مجموعة عناصر، مكوّن):
 * الكل جوه `<label>` واحد زي الأول.
 */
export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string
  hint?: string
  error?: string | null
  children: ReactNode
}) {
  const base = useId()
  const errorText = error === undefined || error === null || error.trim() === '' ? null : fieldErrorText(error)
  const hintText = hint === undefined || hint.trim() === '' ? null : hint
  if (!isControl(children)) {
    return (
      <label className="field">
        <span className="field-label">{label}</span>
        {children}
        {hintText === null ? null : <span className="field-hint">{hintText}</span>}
        {errorText === null ? null : (
          <span className="field-error" role="alert">
            {errorText}
          </span>
        )}
      </label>
    )
  }
  const id = children.props.id ?? `${base}-control`
  const hintId = hintText === null ? null : `${base}-hint`
  const errorId = errorText === null ? null : `${base}-error`
  const describedBy = [children.props['aria-describedby'], hintId, errorId].filter((part) => typeof part === 'string' && part !== '').join(' ')
  const control = cloneElement(children, {
    id,
    'aria-describedby': describedBy === '' ? undefined : describedBy,
    'aria-invalid': errorText === null ? children.props['aria-invalid'] : true,
  })
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      {control.props.type === 'password' ? <PasswordControl control={control} /> : control}
      {hintId === null ? null : (
        <span className="field-hint" id={hintId}>
          {hintText}
        </span>
      )}
      {errorId === null ? null : (
        <span className="field-error" id={errorId} role="alert">
          {errorText}
        </span>
      )}
    </div>
  )
}

/**
 * نافذة حوار باستخدام <dialog> الأصلي: Esc والتركيز وقفل الخلفية جاهزين من المتصفح. سطح بحد 1px، العنوان
 * على حافة البداية. أزرار النافذة في `.modal-actions`: شريط ثابت في آخر النافذة (بيفضل ظاهر والمحتوى بيتمرّر)، الرئيسي أول
 * واحد في ترتيب القراءة (حافة البداية) والثانوي «إلغاء» بعده.
 */
export function Modal({
  title,
  onClose,
  wide = false,
  children,
}: {
  title: string
  onClose: () => void
  wide?: boolean
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (dialog !== null && !dialog.open) dialog.showModal()
  }, [])

  // نافذة أطول من الشاشة: ارتفاعها بيتظبط بحيث شريط الأزرار ما يقطعش سطر ولا عنوان في النص (المرجع 10.4).
  useEffect(() => {
    const dialog = ref.current
    if (dialog === null) return
    const fit = () => fitModal(dialog)
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])

  return (
    <dialog
      ref={ref}
      className={wide ? 'modal modal-wide' : 'modal'}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        // الضغط على الخلفية المعتمة (مش على المحتوى) بيقفل النافذة.
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="modal-body">
        <header className="modal-header">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="icon-btn" aria-label="إغلاق" onClick={onClose}>
            <CloseIcon />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

/** سؤال تأكيد جوه نافذة (بدل `window.confirm`): النص بيقول إيه اللي هيحصل، ثم زرار التنفيذ أول واحد و«إلغاء» بعده. */
export function ConfirmModal({
  title,
  message,
  confirmLabel,
  danger = false,
  busy = false,
  cancelLabel = 'إلغاء',
  onConfirm,
  onClose,
}: {
  title: string
  message: string
  confirmLabel: string
  /** الزرار الثانوي: «إلغاء» دايماً، إلا لو الإجراء نفسه إلغاء (ساعتها «رجوع» عشان الكلمتين ما يتلخبطوش). */
  cancelLabel?: string
  danger?: boolean
  busy?: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <Modal title={title} onClose={onClose}>
      <div className="form">
        <p className="modal-text">{message}</p>
        <div className="modal-actions">
          <button type="button" className={danger ? 'btn btn-danger' : 'btn btn-primary'} onClick={onConfirm} disabled={busy} aria-busy={busy}>
            {confirmLabel}
          </button>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            {cancelLabel}
          </button>
        </div>
      </div>
    </Modal>
  )
}

/** اسم الباقة: عربي للأكواد المعروفة، و«باقة خاصة» لغير المعروف. عمره ما يعرض كود خام. */
export function PlanName({ code }: { code: string }) {
  return <>{planName(code).text}</>
}

/**
 * رابط الدعوة الرئيسية في الصفحات العامة (`btn-glow`): حد سماوي متوهّج وسهم «للأمام» في آخره. `breathe` بيخلّي
 * الهالة تتنفّس (للدعوة الأولى في الهيرو والدعوة الأخيرة بس). ما يتستخدمش في اللوحات الداخلية.
 */
export function GlowLink({ href, children, breathe = false, className }: { href: string; children: ReactNode; breathe?: boolean; className?: string }) {
  return (
    <a className={glowClass(breathe, className)} href={href}>
      {children}
      <IconChevronForward size={20} />
    </a>
  )
}

/** نفس شكل `GlowLink` لزرار (إجراء مش تنقّل). */
export function GlowButton({ children, breathe = false, className, ...props }: ComponentPropsWithRef<'button'> & { breathe?: boolean }) {
  return (
    <button type="button" {...props} className={glowClass(breathe, className)}>
      {children}
      <IconChevronForward size={20} />
    </button>
  )
}

function glowClass(breathe: boolean, extra: string | undefined): string {
  return ['btn btn-glow btn-lg', breathe ? 'glow-breathe' : '', extra ?? ''].filter((part) => part !== '').join(' ')
}

/**
 * لوح (القسم 3): `holo` بيضيف علامة الركن السماوي وتنوير الحد مع المرور (الصفحات العامة بس). `as` لتغيير
 * العنصر (article، li، section).
 */
export function Panel({
  holo = false,
  as: Tag = 'div',
  className,
  children,
}: {
  holo?: boolean
  as?: 'div' | 'article' | 'section' | 'li' | 'aside'
  className?: string
  children: ReactNode
}) {
  return <Tag className={['panel', holo ? 'panel-holo' : '', className ?? ''].filter((part) => part !== '').join(' ')}>{children}</Tag>
}

/** شريحة (كبسولة بحد 1px). `tone`: accent للإبراز، danger، muted، أو fill لخلفية --surface-2. */
export function Chip({ tone, children }: { tone?: 'accent' | 'danger' | 'muted' | 'fill'; children: ReactNode }) {
  return <span className={tone === undefined ? 'chip' : `chip chip-${tone}`}>{children}</span>
}
