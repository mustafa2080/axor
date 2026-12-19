import { useEffect, useMemo, useState } from 'react'
import { ApiError } from '../api/client.ts'
import { getAdminTexts, saveAdminTexts } from '../api/site.ts'
import type { HomeSetting } from '../api/site.ts'
import { BrandMark, ErrorNote, Field, Loading, PageHeader, Select } from '../components/ui.tsx'
import { errorMessage } from '../lib/labels.ts'
import { changedTexts, readTexts } from '../lib/site-texts.ts'
import type { SiteTexts } from '../lib/site-texts.ts'
import { TEXT_GROUPS, groupLeaves, pathLabel } from '../lib/text-groups.ts'
import { useSubmit } from '../lib/useSubmit.ts'
import { MediaLibraryModal } from './MediaLibrary.tsx'
import { EditorNotes, Section, SiteTabs } from './site-fields.tsx'
import '../app-screens.css'
import './site-editor.css'

// «نصوص الصفحات» (ADR-0061): كل نص في الصفحات العامة اللي مالهاش محرر خاص، وعناوين جوجل، واللوجو. بيتحفظ بس
// اللي اتغيّر عن الأصل، فالنص اللي ما اتلمسش بيفضل يتحدّث مع الكود.

const MAX_TEXT = 2000
const ALL_LEAVES = TEXT_GROUPS.flatMap(groupLeaves)

function draftOf(texts: SiteTexts): Record<string, string> {
  return Object.fromEntries(ALL_LEAVES.map(({ path, text }) => [path, texts.values[path] ?? text]))
}

function LogoField({ value, onChange }: { value: string | null; onChange: (url: string | null) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <Field label="اللوجو في الشريط العلوي والـ footer">
      <div className="media-field">
        <span className="texts-logo">
          <BrandMark logo={value} />
        </span>
        <button type="button" className="btn" onClick={() => setOpen(true)}>
          اختار من المكتبة
        </button>
        {value === null ? null : (
          <button type="button" className="btn-link" onClick={() => onChange(null)}>
            رجّع علامة AXOR
          </button>
        )}
      </div>
      {open ? (
        <MediaLibraryModal
          onClose={() => setOpen(false)}
          onPick={(url) => {
            onChange(url)
            setOpen(false)
          }}
        />
      ) : null}
    </Field>
  )
}

function Editor({ version, initial, saved, onSaved, onReload }: {
  version: number
  initial: SiteTexts
  saved: boolean
  onSaved: (setting: HomeSetting) => void
  onReload: () => void
}) {
  const [draft, setDraft] = useState(() => draftOf(initial))
  const [logo, setLogo] = useState(initial.logo)
  const [groupId, setGroupId] = useState(TEXT_GROUPS[0]!.id)
  const [conflict, setConflict] = useState(false)
  const { busy, error, run } = useSubmit()

  const values = useMemo(() => changedTexts(ALL_LEAVES, draft), [draft])
  const baseline = useMemo(() => JSON.stringify({ values: changedTexts(ALL_LEAVES, draftOf(initial)), logo: initial.logo }), [initial])
  const dirty = JSON.stringify({ values, logo }) !== baseline
  const group = TEXT_GROUPS.find((item) => item.id === groupId) ?? TEXT_GROUPS[0]!
  const leaves = useMemo(() => groupLeaves(group), [group])
  const changedCount = (id: string) => Object.keys(values).filter((path) => path.startsWith(`${id}.`)).length

  async function submit() {
    setConflict(false)
    await run(async () => {
      try {
        onSaved(await saveAdminTexts(version, { values, logo }))
      } catch (caught) {
        if (caught instanceof ApiError && caught.code === 'CONTENT_CHANGED') {
          setConflict(true)
          return
        }
        throw caught
      }
    })
  }

  return (
    <>
      <PageHeader title="نصوص الصفحات" text="غيّر أي نص في باقي صفحات الموقع، وعناوين جوجل، واللوجو. اللي ما تغيّروش بيفضل على النص الأصلي.">
        <button type="button" className="btn btn-primary" disabled={busy || !dirty} aria-busy={busy} onClick={() => void submit()}>
          {busy ? 'جاري الحفظ…' : 'حفظ'}
        </button>
      </PageHeader>
      <SiteTabs page="texts" />

      <EditorNotes>
        {saved && !dirty ? (
          <p className="notice" role="status">
            اتحفظ. الزوار هيشوفوا التعديل خلال ثواني. عناوين جوجل بتتحدّث بعد ما الصفحات الجاهزة تتبني تاني (prerender).
          </p>
        ) : null}
        {conflict ? (
          <p className="error-note" role="alert">
            حد تاني حفظ تعديل بعد ما فتحت الصفحة، فتعديلك ما اتحفظش.{' '}
            <button type="button" className="btn-link" onClick={onReload}>
              حمّل النسخة الأحدث
            </button>
          </p>
        ) : null}
        <ErrorNote message={error} />
      </EditorNotes>

      <div className="texts-editor">
        <Section title="اللوجو" hint="صورة من مكتبة الموقع، يفضّل PNG أو WebP بخلفية شفافة وعرضها أكبر من طولها.">
          <LogoField value={logo} onChange={setLogo} />
        </Section>

        <Section title="النصوص" hint="اختار الجزء، وعدّل النص في مكانه. «رجّع الأصلي» بيرجّع النص اللي كان في الموقع.">
          <Field label="الجزء">
            <Select value={group.id} onChange={(event) => setGroupId(event.target.value)}>
              {TEXT_GROUPS.map((item) => {
                const count = changedCount(item.id)
                return (
                  <option key={item.id} value={item.id}>
                    {count === 0 ? item.label : `${item.label} (${count} متغيّر)`}
                  </option>
                )
              })}
            </Select>
          </Field>
          {group.href === null ? null : (
            <p>
              <a className="btn-link" href={group.href} target="_blank" rel="noreferrer">
                افتح الصفحة في تاب جديد
              </a>
            </p>
          )}
          {leaves.map(({ path, text }) => {
            const value = draft[path] ?? text
            const changed = value.trim() !== text
            return (
              <div key={path} className="texts-field">
                <Field label={pathLabel(path)} hint={changed ? `الأصلي: ${text}` : `${value.length} من ${MAX_TEXT} حرف`}>
                  <textarea
                    rows={text.length > 90 ? 3 : 1}
                    value={value}
                    maxLength={MAX_TEXT}
                    onChange={(event) => setDraft((current) => ({ ...current, [path]: event.target.value.replace(/[\r\n]+/g, ' ') }))}
                  />
                </Field>
                {changed ? (
                  <button type="button" className="btn-link" onClick={() => setDraft((current) => ({ ...current, [path]: text }))}>
                    رجّع الأصلي<span className="sr-only"> لـ {pathLabel(path)}</span>
                  </button>
                ) : null}
              </div>
            )
          })}
        </Section>
      </div>
    </>
  )
}

type State = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; version: number; texts: SiteTexts; saved: boolean }

export function TextsEditor() {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    getAdminTexts().then(
      (setting) => {
        if (active) setState({ status: 'ready', version: setting.version, texts: readTexts(setting.content), saved: false })
      },
      (caught: unknown) => {
        if (active) setState({ status: 'error', message: errorMessage(caught) })
      },
    )
    return () => {
      active = false
    }
  }, [attempt])

  const reload = () => {
    setState({ status: 'loading' })
    setAttempt((n) => n + 1)
  }

  if (state.status === 'loading')
    return (
      <>
        <PageHeader title="نصوص الصفحات" />
        <SiteTabs page="texts" />
        <Loading />
      </>
    )
  if (state.status === 'error')
    return (
      <div className="page-error">
        <SiteTabs page="texts" />
        <ErrorNote message={state.message} />
        <button type="button" className="btn" onClick={reload}>
          إعادة المحاولة
        </button>
      </div>
    )
  return (
    <div className="site-editor">
      <Editor
        key={state.version}
        version={state.version}
        initial={state.texts}
        saved={state.saved}
        onSaved={(setting) => setState({ status: 'ready', version: setting.version, texts: readTexts(setting.content), saved: true })}
        onReload={reload}
      />
    </div>
  )
}
