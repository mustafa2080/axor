import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { byDay, dayRange } from '../lib/list-filters.ts'
import { SEARCH_MAX, searchQuery } from '../lib/list-tools.ts'
import { NOUNS, countPhrase } from '../lib/plural.ts'
import { EmptyState, Select } from './ui.tsx'
import '../app-screens.css'

const SEND_DELAY_MS = 350

/**
 * نص الحقل قبل ما يتبعت: المكتوب بيظهر فوراً، والقيمة بتتبعت بعد وقفة قصيرة أو مع Enter. `parse` بيرجّع undefined لقيمة
 * لسه بتتكتب. لو القيمة اتغيّرت من برّه (زر المسح، زر الرجوع) الحقل بيمشي معاها.
 */
function useDraft(value: string | null, parse: (raw: string) => string | null | undefined, onChange: (value: string | null) => void) {
  const [draft, setDraft] = useState(value ?? '')
  const [known, setKnown] = useState(value)
  if (value !== known) {
    setKnown(value)
    if (parse(draft) !== value) setDraft(value ?? '')
  }
  const send = useRef(onChange)
  useEffect(() => {
    send.current = onChange
  })
  const next = parse(draft)
  const pending = next !== undefined && next !== value
  useEffect(() => {
    if (!pending) return
    const timer = window.setTimeout(() => send.current(next), SEND_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [next, pending])
  return { draft, setDraft, flush: () => (pending ? onChange(next) : undefined) }
}

export function SearchField({ id, label, value, onSearch }: { id: string; label: string; value: string | null; onSearch: (text: string | null) => void }) {
  const { draft, setDraft, flush } = useDraft(value, searchQuery, onSearch)
  return (
    <div className="toolbar-field toolbar-grow">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="search"
        dir="auto"
        autoComplete="off"
        enterKeyHint="search"
        maxLength={SEARCH_MAX}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') flush()
        }}
      />
    </div>
  )
}

export function SelectField<T extends string>({
  id,
  label,
  all = 'الكل',
  value,
  options,
  onChange,
}: {
  id: string
  label: string
  all?: string
  value: T | null
  options: ReadonlyArray<{ value: T; label: string }>
  onChange: (value: T | null) => void
}) {
  return (
    <div className="toolbar-field">
      <label htmlFor={id}>{label}</label>
      <Select id={id} value={value ?? ''} onChange={(event) => onChange(options.find((option) => option.value === event.target.value)?.value ?? null)}>
        <option value="">{all}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
    </div>
  )
}

const typedDay = (raw: string) => (raw === '' ? null : (byDay(raw) ?? undefined))

function DayField({ id, label, value, onChange }: { id: string; label: string; value: string | null; onChange: (day: string | null) => void }) {
  const { draft, setDraft, flush } = useDraft(value, typedDay, onChange)
  return (
    <div className="toolbar-field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="date"
        min="2000-01-01"
        max="2199-12-31"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') flush()
        }}
      />
    </div>
  )
}

/** من يوم لحد يوم، والطرفين داخلين (بتوقيت المنصة). */
export function DayRangeFields({ id, from, to, onChange }: { id: string; from: string | null; to: string | null; onChange: (range: { from: string | null; to: string | null }) => void }) {
  return (
    <>
      <DayField id={`${id}-from`} label="من يوم" value={from} onChange={(day) => onChange(dayRange({ from, to }, { from: day }))} />
      <DayField id={`${id}-to`} label="لحد يوم" value={to} onChange={(day) => onChange(dayRange({ from, to }, { to: day }))} />
    </>
  )
}

/** شريط الفلاتر فوق أي قائمة: الحقول، و«امسح الفلاتر» لما فيه فلتر شغّال. `shown` = كام صف ظاهر، بيتقال لقارئ الشاشة. */
export function FilterBar({ active, shown, onClear, children }: { active: boolean; shown: number | null; onClear: () => void; children: ReactNode }) {
  return (
    <div className="toolbar" role="search">
      {children}
      {active ? (
        <button type="button" className="btn-link toolbar-clear" onClick={onClear}>
          امسح الفلاتر
        </button>
      ) : null}
      <p className="sr-only" role="status">
        {!active || shown === null ? '' : shown === 0 ? 'مفيش نتايج' : `${countPhrase(shown, NOUNS.result)} في الصفحة دي`}
      </p>
    </div>
  )
}

/** مفيش صفوف بالفلاتر دي: السبب، وخطوة واحدة ترجّع القائمة. */
export function NoMatch({ onClear }: { onClear: () => void }) {
  return (
    <EmptyState title="مفيش نتايج بالفلاتر دي" text="جرّب كلمة أقصر، أو شيل فلتر.">
      <button type="button" className="btn" onClick={onClear}>
        امسح الفلاتر
      </button>
    </EmptyState>
  )
}
