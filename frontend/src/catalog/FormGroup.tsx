import { useId } from 'react'
import type { ReactNode } from 'react'

/**
 * مجموعة حقول في نموذج طويل (ADR-0046، المرجع 5.2): عنوان المجموعة في شريط على حافة البداية والحقول جنبه، وبين
 * كل مجموعة والتانية خط شعري. تحت 720px العنوان بيبقى سطر فوق الحقول. المجموعة `role="group"` باسم عنوانها.
 */
export function FormGroup({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  const id = useId()
  return (
    <div className="form-rail" role="group" aria-labelledby={id}>
      <div className="form-rail-head">
        <p className="form-rail-title" id={id}>
          {title}
        </p>
        {note === undefined ? null : <p className="form-rail-note">{note}</p>}
      </div>
      <div className="form-rail-body">{children}</div>
    </div>
  )
}
