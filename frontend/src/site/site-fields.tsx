import type { ReactNode } from 'react'
import { Field } from '../components/ui.tsx'
import { PAGE_KEYS, PAGE_LABELS } from '../lib/page-content.ts'
import type { PageKey } from '../lib/page-content.ts'

// مكوّنات مشتركة بين محرر الصفحة الرئيسية (ADR-0027) ومحررات صفحات المعلومات (ADR-0028).

export function Text({
  label,
  value,
  max,
  onChange,
  long = false,
  type = 'text',
  ltr = false,
}: {
  label: string
  value: string
  max: number
  onChange: (v: string) => void
  long?: boolean
  type?: 'text' | 'email' | 'date'
  ltr?: boolean
}) {
  return (
    <Field label={label} hint={`${value.length} من ${max} حرف`}>
      {long ? (
        <textarea rows={3} value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input type={type} dir={ltr ? 'ltr' : undefined} value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} />
      )}
    </Field>
  )
}

/** نص متعدد الفقرات: كل سطر فقرة. الحدود (عدد الفقرات وطول الفقرة) بتتفحص قبل الحفظ مش بـ maxLength. */
export function Lines({ label, value, hint, onChange }: { label: string; value: string; hint: string; onChange: (v: string) => void }) {
  return (
    <Field label={label} hint={hint}>
      <textarea rows={6} value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  )
}

/** عنصر متكرر (خطوة، صورة، سؤال): خط شعري فوقه، عنوانه و«حذف» جنبه على طول، وتحته حقوله. */
export function Row({ title, onRemove, children }: { title: string; onRemove: () => void; children: ReactNode }) {
  return (
    <div className="site-row" role="group" aria-label={title}>
      <div className="site-row-head">
        <p className="site-row-title">{title}</p>
        <button type="button" className="btn-link btn-link-danger site-row-remove" onClick={onRemove}>
          حذف<span className="sr-only"> {title}</span>
        </button>
      </div>
      {children}
    </div>
  )
}

/** «إضافة …» تحت قائمة العناصر المتكررة: زرار نصي. */
export function AddRow({ label, onAdd }: { label: string; onAdd: () => void }) {
  return (
    <button type="button" className="btn-link site-add" onClick={onAdd}>
      {label}
    </button>
  )
}

/**
 * مجموعة حقول في المحرر (المرجع 9): خط فوقها، عنوانها وشرحها، وتحتهم الحقول. المجموعات في عمود الحقول على
 * حافة البداية، والمعاينة في العمود التاني.
 */
export function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="site-group" aria-label={title}>
      <h2 className="site-group-title">{title}</h2>
      {hint === undefined ? null : <p className="site-group-hint">{hint}</p>}
      <div className="form site-fields">{children}</div>
    </section>
  )
}

/** تابات صفحات الموقع: سطر روابط بالحجم العادي تحت عنوان الصفحة. */
export function SiteTabs({ page }: { page: PageKey | 'texts' | null }) {
  return (
    <nav className="site-tabs" aria-label="صفحات الموقع">
      <a href="#/site" aria-current={page === null ? 'page' : undefined}>
        الرئيسية
      </a>
      {PAGE_KEYS.map((key) => (
        <a key={key} href={`#/site?page=${key}`} aria-current={page === key ? 'page' : undefined}>
          {PAGE_LABELS[key]}
        </a>
      ))}
      <a href="#/site?page=texts" aria-current={page === 'texts' ? 'page' : undefined}>
        نصوص الصفحات واللوجو
      </a>
    </nav>
  )
}

/**
 * عمودين من 1100px: الحقول على حافة البداية، والمعاينة الحيّة في إطار ثابت مكانه على الناحية التانية. تحت كده
 * عمود واحد والمعاينة تحت الحقول.
 */
export function EditorColumns({ fields, preview }: { fields: ReactNode; preview: ReactNode }) {
  return (
    <div className="site-cols">
      <div className="site-cols-fields">{fields}</div>
      <aside className="site-cols-preview" aria-label="المعاينة">
        <p className="site-preview-label">المعاينة: شكل الصفحة بالتعديلات الحالية، حتى قبل الحفظ.</p>
        <div className="site-preview" tabIndex={0} role="region" aria-label="معاينة الصفحة">
          <div className="site-preview-page">{preview}</div>
        </div>
      </aside>
    </div>
  )
}

/** ملاحظات حالة المحرر (اتحفظ، مشكلة في المحتوى، لسه ما اتنشرتش): مكانها تحت رأس الصفحة. */
export function EditorNotes({ children }: { children: ReactNode }) {
  return <div className="site-notes">{children}</div>
}
