import { useEffect, useState } from 'react'
import { ApiError } from '../api/client.ts'
import { getAdminHome, saveAdminHome } from '../api/site.ts'
import type { HomeSetting } from '../api/site.ts'
import { ConfirmModal, ErrorNote, Field, Loading, PageHeader } from '../components/ui.tsx'
import { MAX, SPLIT_LINKS, homeContentProblem, readHomeContent, splitLinkLabel, trimHomeContent } from '../lib/home-content.ts'
import type { HomeContent, SplitLink } from '../lib/home-content.ts'
import { errorMessage } from '../lib/labels.ts'
import { sitePageOf } from '../lib/page-content.ts'
import { useHash } from '../lib/useRoute.ts'
import { useSubmit } from '../lib/useSubmit.ts'
import { HomeView } from '../public/HomePage.tsx'
import { PageEditor } from './PageEditors.tsx'
import { removeAt, replaceAt } from './list-edit.ts'
import { AddRow, EditorColumns, EditorNotes, Row, Section, SiteTabs, Text } from './site-fields.tsx'
import '../app-screens.css'
import './site-editor.css'

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; version: number; content: HomeContent; saved: boolean }

const IMAGE_HINT = 'رابط صورة https من images.unsplash.com أو images.pexels.com، أو مسار صورة مدمجة زي /images/ai/control-room-960.jpg أو /images/gallery/port-960.jpg.'

function Editor({
  version,
  initial,
  saved,
  onSaved,
  onReload,
}: {
  version: number
  initial: HomeContent
  saved: boolean
  onSaved: (setting: HomeSetting) => void
  onReload: () => void
}) {
  const [draft, setDraft] = useState<HomeContent>(initial)
  const [conflict, setConflict] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const { busy, error, run } = useSubmit()
  const change = (fn: (d: HomeContent) => HomeContent) => setDraft(fn)

  const problem = homeContentProblem(draft)
  const trimmed = trimHomeContent(draft)
  const dirty = JSON.stringify(trimmed) !== JSON.stringify(initial)

  async function submit(content: HomeContent | null) {
    setConflict(false)
    await run(async () => {
      try {
        onSaved(await saveAdminHome(version, content))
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
      <PageHeader title="الصفحة الرئيسية" text="نصوص وصور أول صفحة بيشوفها الزائر.">
        <button type="button" className="btn btn-primary" disabled={busy || !dirty || problem !== null} aria-busy={busy} onClick={() => void submit(trimmed)}>
          {busy ? 'جاري الحفظ…' : 'حفظ'}
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => setConfirmReset(true)}>
          رجّع الافتراضي
        </button>
      </PageHeader>
      <SiteTabs page={null} />

      <EditorNotes>
        {saved && !dirty ? (
          <p className="notice" role="status">
            اتحفظ. الزوار هيشوفوا التعديل خلال ثواني.
          </p>
        ) : null}
        {problem !== null && dirty ? <p className="notice notice-warn">{problem}</p> : null}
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

      <EditorColumns
        fields={
          <>
            <Section title="الواجهة (أول الصفحة)">
              <Text label="العنوان" value={draft.hero.title} max={MAX.heroTitle} onChange={(v) => change((d) => ({ ...d, hero: { ...d.hero, title: v } }))} />
              <Text label="الوصف" long value={draft.hero.lead} max={MAX.heroLead} onChange={(v) => change((d) => ({ ...d, hero: { ...d.hero, lead: v } }))} />
              <Text label="نص زر الباقات" value={draft.hero.primaryLabel} max={MAX.button} onChange={(v) => change((d) => ({ ...d, hero: { ...d.hero, primaryLabel: v } }))} />
              <Text label="نص زر الدخول" value={draft.hero.secondaryLabel} max={MAX.button} onChange={(v) => change((d) => ({ ...d, hero: { ...d.hero, secondaryLabel: v } }))} />
              <Field label="رابط صورة الواجهة" hint={IMAGE_HINT}>
                <input type="url" dir="ltr" value={draft.hero.image.url} maxLength={MAX.url} onChange={(e) => change((d) => ({ ...d, hero: { ...d.hero, image: { ...d.hero.image, url: e.target.value } } }))} />
              </Field>
              <Text label="وصف صورة الواجهة" value={draft.hero.image.alt} max={MAX.alt} onChange={(v) => change((d) => ({ ...d, hero: { ...d.hero, image: { ...d.hero.image, alt: v } } }))} />
            </Section>

            <Section title="أقسام رسم ونص" hint="كل قسم عنوان وجملة وجنبهم رسم من تصميم الموقع بيتحدد حسب الرابط. لو عايز صورة مكان الرسم حط رابطها. لو مسحتهم كلهم الأقسام دي بتختفي من الصفحة.">
              {draft.splits.items.map((split, i) => (
                <Row key={i} title={`قسم ${i + 1}`} onRemove={() => change((d) => ({ ...d, splits: { items: removeAt(d.splits.items, i) } }))}>
                  <Field label="رابط صورة (اختياري)" hint={`سيبه فاضي عشان يظهر رسم الموقع. ${IMAGE_HINT}`}>
                    <input type="url" dir="ltr" value={split.image?.url ?? ''} maxLength={MAX.url} onChange={(e) => change((d) => ({ ...d, splits: { items: replaceAt(d.splits.items, i, { ...split, image: { alt: split.image?.alt ?? '', url: e.target.value } }) } }))} />
                  </Field>
                  {split.image === undefined || split.image.url.trim() === '' ? null : (
                    <Text label="وصف الصورة" value={split.image.alt} max={MAX.alt} onChange={(v) => change((d) => ({ ...d, splits: { items: replaceAt(d.splits.items, i, { ...split, image: { url: split.image?.url ?? '', alt: v } }) } }))} />
                  )}
                  <Text label="العنوان" value={split.title} max={MAX.itemTitle} onChange={(v) => change((d) => ({ ...d, splits: { items: replaceAt(d.splits.items, i, { ...split, title: v }) } }))} />
                  <Text label="النص" long value={split.text} max={MAX.itemText} onChange={(v) => change((d) => ({ ...d, splits: { items: replaceAt(d.splits.items, i, { ...split, text: v }) } }))} />
                  <Field label="الرابط تحت النص">
                    <select value={split.link} onChange={(e) => change((d) => ({ ...d, splits: { items: replaceAt(d.splits.items, i, { ...split, link: e.target.value as SplitLink }) } }))}>
                      {SPLIT_LINKS.map((link) => (
                        <option key={link} value={link}>
                          {splitLinkLabel[link]}
                        </option>
                      ))}
                    </select>
                  </Field>
                </Row>
              ))}
              {draft.splits.items.length < MAX.splits ? (
                <AddRow label="إضافة قسم" onAdd={() => change((d) => ({ ...d, splits: { items: [...d.splits.items, { title: '', text: '', link: 'none' }] } }))} />
              ) : null}
            </Section>

            <Section title="الخطوات">
              <Text label="عنوان القسم" value={draft.steps.title} max={MAX.heading} onChange={(v) => change((d) => ({ ...d, steps: { ...d.steps, title: v } }))} />
              {draft.steps.items.map((step, i) => (
                <Row key={i} title={`خطوة ${i + 1}`} onRemove={() => change((d) => ({ ...d, steps: { ...d.steps, items: removeAt(d.steps.items, i) } }))}>
                  <Text label="العنوان" value={step.title} max={MAX.itemTitle} onChange={(v) => change((d) => ({ ...d, steps: { ...d.steps, items: replaceAt(d.steps.items, i, { ...step, title: v }) } }))} />
                  <Text label="الشرح" value={step.text} max={MAX.itemText} onChange={(v) => change((d) => ({ ...d, steps: { ...d.steps, items: replaceAt(d.steps.items, i, { ...step, text: v }) } }))} />
                </Row>
              ))}
              {draft.steps.items.length < MAX.steps ? (
                <AddRow label="إضافة خطوة" onAdd={() => change((d) => ({ ...d, steps: { ...d.steps, items: [...d.steps.items, { title: '', text: '' }] } }))} />
              ) : null}
            </Section>

            <Section title="معرض الصور" hint="لو فضّيته القسم كله بيختفي من الصفحة.">
              <Text label="عنوان القسم" value={draft.gallery.title} max={MAX.heading} onChange={(v) => change((d) => ({ ...d, gallery: { ...d.gallery, title: v } }))} />
              {draft.gallery.items.map((item, i) => (
                <Row key={i} title={`صورة ${i + 1}`} onRemove={() => change((d) => ({ ...d, gallery: { ...d.gallery, items: removeAt(d.gallery.items, i) } }))}>
                  <Field label="الرابط" hint={IMAGE_HINT}>
                    <input type="url" dir="ltr" value={item.url} maxLength={MAX.url} onChange={(e) => change((d) => ({ ...d, gallery: { ...d.gallery, items: replaceAt(d.gallery.items, i, { ...item, url: e.target.value }) } }))} />
                  </Field>
                  <Text label="وصف الصورة" value={item.alt} max={MAX.alt} onChange={(v) => change((d) => ({ ...d, gallery: { ...d.gallery, items: replaceAt(d.gallery.items, i, { ...item, alt: v }) } }))} />
                  <Text label="التعليق" value={item.caption} max={MAX.caption} onChange={(v) => change((d) => ({ ...d, gallery: { ...d.gallery, items: replaceAt(d.gallery.items, i, { ...item, caption: v }) } }))} />
                </Row>
              ))}
              {draft.gallery.items.length < MAX.galleryItems ? (
                <AddRow label="إضافة صورة" onAdd={() => change((d) => ({ ...d, gallery: { ...d.gallery, items: [...d.gallery.items, { url: '', alt: '', caption: '' }] } }))} />
              ) : null}
            </Section>

            <Section title="المميزات">
              <Text label="عنوان القسم" value={draft.points.title} max={MAX.heading} onChange={(v) => change((d) => ({ ...d, points: { ...d.points, title: v } }))} />
              {draft.points.items.map((point, i) => (
                <Row key={i} title={`ميزة ${i + 1}`} onRemove={() => change((d) => ({ ...d, points: { ...d.points, items: removeAt(d.points.items, i) } }))}>
                  <Text label="العنوان" value={point.title} max={MAX.itemTitle} onChange={(v) => change((d) => ({ ...d, points: { ...d.points, items: replaceAt(d.points.items, i, { ...point, title: v }) } }))} />
                  <Text label="الشرح" value={point.text} max={MAX.itemText} onChange={(v) => change((d) => ({ ...d, points: { ...d.points, items: replaceAt(d.points.items, i, { ...point, text: v }) } }))} />
                </Row>
              ))}
              {draft.points.items.length < MAX.points ? (
                <AddRow label="إضافة ميزة" onAdd={() => change((d) => ({ ...d, points: { ...d.points, items: [...d.points.items, { icon: 'box', title: '', text: '' }] } }))} />
              ) : null}
            </Section>

            <Section title="الدعوة الأخيرة">
              <Text label="العنوان" value={draft.final.title} max={MAX.heading} onChange={(v) => change((d) => ({ ...d, final: { ...d.final, title: v } }))} />
              <Text label="نص الزر" value={draft.final.button} max={MAX.button} onChange={(v) => change((d) => ({ ...d, final: { ...d.final, button: v } }))} />
            </Section>
          </>
        }
        preview={<HomeView content={draft} preview />}
      />

      {confirmReset ? (
        <ConfirmModal
          title="رجّع المحتوى الافتراضي"
          message="كل التعديلات المحفوظة هتتمسح والصفحة هترجع للمحتوى الافتراضي. التغيير ده بيتسجّل في سجل التدقيق."
          confirmLabel="رجّع الافتراضي"
          danger
          busy={busy}
          onClose={() => setConfirmReset(false)}
          onConfirm={() => {
            setConfirmReset(false)
            void submit(null)
          }}
        />
      ) : null}
    </>
  )
}

/** تحرير الصفحة الرئيسية لموظفي المنصة: نصوص وصور، مع معاينة حيّة (ADR-0027). حقلا «معاينة المنتج» و«أيقونة الميزة» اتشالوا من المحرر لأن الصفحة العامة (ADR-0046) ما بتعرضهمش؛ قيمهم المحفوظة بتفضل زي ما هي. */
function HomeSite() {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    getAdminHome().then(
      (setting) => {
        if (active) setState({ status: 'ready', version: setting.version, content: readHomeContent(setting.content), saved: false })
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
        <PageHeader title="الصفحة الرئيسية" />
        <SiteTabs page={null} />
        <Loading />
      </>
    )
  if (state.status === 'error') {
    return (
      <div className="page-error">
        <SiteTabs page={null} />
        <ErrorNote message={state.message} />
        <button type="button" className="btn" onClick={reload}>
          إعادة المحاولة
        </button>
      </div>
    )
  }
  return (
    <div className="site-editor">
      <Editor
        key={state.version}
        version={state.version}
        initial={state.content}
        saved={state.saved}
        onSaved={(setting) =>
          setState({ status: 'ready', version: setting.version, content: readHomeContent(setting.content), saved: true })
        }
        onReload={reload}
      />
    </div>
  )
}

/**
 * محتوى الموقع العام لموظفي المنصة: الصفحة الرئيسية (ADR-0027) وصفحات المعلومات الأربع (ADR-0028) في تابات.
 * التاب في الـ hash (`#/site?page=faq`) فالرابط بيتشارك وزر الرجوع بيشتغل. تغيير التاب بيفتح محرر جديد،
 * فأي تعديل ما اتحفظش في التاب القديم بيضيع.
 */
export function SitePage() {
  const hash = useHash()
  const page = sitePageOf(hash)
  return (
    <>
      {page === null ? <HomeSite /> : <PageEditor key={page} pageKey={page} />}
    </>
  )
}
