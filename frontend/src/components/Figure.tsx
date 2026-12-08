import type { ReactNode } from 'react'
import { figureText } from '../lib/ui-text.ts'

export type FigureSize = 'xl' | 'lg' | 'md' | 'sm' | 'xs'

/**
 * رقم هو بيانات (ADR-0046): العنوان، ثم الرقم بخط الأرقام المضغوط ومعاه وحدته، وسطر توضيح اختياري.
 * القيمة الغايبة بتتعرض «غير محدد» بخط النص العادي (مش رقم كبير فاضي). المقاسات: xl (9xl على الديسكتوب)،
 * lg (7xl)، md (5xl، الافتراضي)، sm (3xl)، xs (xl).
 */
export function Figure({
  value,
  unit,
  label,
  note,
  size = 'md',
  words = false,
}: {
  value: number | string | null | undefined
  unit?: string | undefined
  /** القيمة كلمة مش رقم («يوم واحد»، «يومين»): بخط النص وبمقاس أصغر درجة، من غير وحدة جنبها. */
  words?: boolean | undefined
  label?: string
  note?: ReactNode
  size?: FigureSize
}) {
  const text = figureText(value)
  return (
    <div className={size === 'md' ? 'figure' : `figure figure-${size}`}>
      {label === undefined ? null : <span className="figure-label">{label}</span>}
      {text === null ? (
        <span className="figure-missing">غير محدد</span>
      ) : (
        <span className="figure-line">
          <span className={words ? 'figure-value figure-value-words' : 'figure-value'}>{text}</span>
          {unit === undefined || unit === '' ? null : <span className="figure-unit">{unit}</span>}
        </span>
      )}
      {note === undefined || note === null ? null : <span className="figure-note">{note}</span>}
    </div>
  )
}

/** رقم وسط النص أو في خلية: بخط الأرقام، LTR. الغايب «—» ومعاه «غير محدد» لقارئ الشاشة. */
export function Numeral({ value }: { value: number | string | null | undefined }) {
  const text = figureText(value)
  if (text === null) {
    return (
      <>
        <span aria-hidden="true">—</span>
        <span className="sr-only">غير محدد</span>
      </>
    )
  }
  return <span className="numeral">{text}</span>
}
