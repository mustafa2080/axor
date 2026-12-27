import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { deleteAnnouncement, editAnnouncement, endAnnouncement, listAnnouncements, publishAnnouncement } from '../api/support.ts'
import type { Announcement, AnnouncementLevel } from '../api/support.ts'
import { DateText } from '../components/Value.tsx'
import { FilterBar, NoMatch } from '../components/FilterBar.tsx'
import { ConfirmModal, DataTable, EmptyState, ErrorNote, Field, Modal, PageHeader, Pager, Section, Select, Status } from '../components/ui.tsx'
import type { Column } from '../components/ui.tsx'
import { LoadGate } from '../dashboard/parts.tsx'
import { useLoad } from '../dashboard/useLoad.ts'
import { createKeyHolder } from '../lib/idempotency.ts'
import { byOption } from '../lib/list-filters.ts'
import { LEVELS, NOTICE_BODY_MAX, NOTICE_TITLE_MAX, isLive, levelLabel } from '../lib/support.ts'
import { useSubmit } from '../lib/useSubmit.ts'
import { useCursorTrail } from '../lib/useCursorTrail.ts'
import { useFilters } from '../lib/useFilters.ts'
import './support.css'

const DAYS = [
  { value: '3', label: '3 أيام' },
  { value: '7', label: 'أسبوع' },
  { value: '30', label: '30 يوم' },
  { value: '', label: 'لحد ما أوقفه' },
] as const
const KEEP = 'keep'
const STATES = ['live', 'ended'] as const
const FILTERS = { state: byOption(STATES) }

/**
 * إعلان جديد، أو تعديل إعلان ظاهر (`existing`: بيتبعت اللي اتغيّر بس، والجمهور ما بيتغيّرش).
 * `company` = الشركة الواحدة اللي هيوصلها (من ملفها)، ومن غيرها لكل الشركات.
 */
export function AnnouncementModal({ company, existing, onDone, onClose }: { company?: { id: string; name: string }; existing?: Announcement; onDone: () => void; onClose: () => void }) {
  const [level, setLevel] = useState<AnnouncementLevel>(existing?.level ?? 'info')
  const [title, setTitle] = useState(existing?.title ?? '')
  const [body, setBody] = useState(existing?.body ?? '')
  const [days, setDays] = useState(existing === undefined ? '7' : KEEP)
  const [problems, setProblems] = useState<{ title: string | null; body: string | null }>({ title: null, body: null })
  const { busy, error, run } = useSubmit({ retrySafe: true })
  const keys = useMemo(() => createKeyHolder(), [])

  async function submit(event: FormEvent) {
    event.preventDefault()
    const found = {
      title: title.trim().length < 3 ? 'اكتب عنوان من 3 حروف على الأقل.' : null,
      body: body.trim().length < 3 ? 'اكتب نص الإعلان.' : null,
    }
    setProblems(found)
    if (found.title !== null || found.body !== null) {
      document.getElementById(found.title !== null ? 'notice-title' : 'notice-body')?.focus()
      return
    }
    const text = { level, title: title.trim(), body: body.trim() }
    const length = days === '' ? null : Number(days)
    const done = await run(async () => {
      if (existing === undefined) {
        const input = { tenantId: company?.id ?? null, ...text, days: length }
        await publishAnnouncement(input, keys.keyFor(JSON.stringify(input)))
        return
      }
      const patch = {
        ...(text.level !== existing.level && { level: text.level }),
        ...(text.title !== existing.title && { title: text.title }),
        ...(text.body !== existing.body && { body: text.body }),
        ...(days !== KEEP && { days: length }),
      }
      if (Object.keys(patch).length > 0) await editAnnouncement(existing.id, patch)
    })
    if (done) {
      onDone()
      onClose()
    }
  }

  return (
    <Modal title={existing === undefined ? 'إعلان جديد' : 'تعديل الإعلان'} onClose={onClose}>
      <form className="form" noValidate onSubmit={(event) => void submit(event)}>
        <p className="notice">
          {existing !== undefined ? (
            'التعديل بيظهر للشركات على طول. اللي قرا الإعلان قبل كده ما بيجيلوش تنبيه جديد.'
          ) : company === undefined ? (
            'هيظهر لكل مستخدمي كل الشركات.'
          ) : (
            <>
              هيظهر لمستخدمي <bdi>{company.name}</bdi> بس.
            </>
          )}
        </p>
        <Field label="العنوان" error={problems.title}>
          <input id="notice-title" type="text" maxLength={NOTICE_TITLE_MAX} value={title} onChange={(event) => setTitle(event.target.value)} required autoFocus />
        </Field>
        <Field label="النص" error={problems.body}>
          <textarea id="notice-body" rows={4} maxLength={NOTICE_BODY_MAX} value={body} onChange={(event) => setBody(event.target.value)} required />
        </Field>
        <Field label="الأهمية" hint={level === 'important' ? 'بيظهر كمان فوق كل صفحة لحد ما المستخدم يفتح الإشعارات.' : 'بيظهر في الجرس بس.'}>
          <Select value={level} onChange={(event) => setLevel(LEVELS.find((item) => item === event.target.value) ?? 'info')}>
            {LEVELS.map((item) => (
              <option key={item} value={item}>
                {levelLabel[item]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={existing === undefined ? 'المدة' : 'المدة من النهارده'}>
          <Select value={days} onChange={(event) => setDays(event.target.value)}>
            {existing === undefined ? null : <option value={KEEP}>زي ما هي</option>}
            {DAYS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </Select>
        </Field>
        <ErrorNote message={error} />
        <div className="modal-actions">
          <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy}>
            {existing === undefined ? (busy ? 'جاري النشر…' : 'انشر الإعلان') : busy ? 'جاري الحفظ…' : 'حفظ التعديل'}
          </button>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            إلغاء
          </button>
        </div>
      </form>
    </Modal>
  )
}

/** إعلانات المنصة للشركات: اللي ظاهر دلوقتي واللي وقف. للمالك والمدير. */
export function AnnouncementsPage() {
  const { values, key, active, set, clear } = useFilters(FILTERS)
  const trail = useCursorTrail(key)
  const { state, retry, reload, refreshing } = useLoad(`${key}|${trail.cursor ?? ''}`, () => listAnnouncements(values.state, trail.cursor))
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<Announcement | null>(null)
  const [asking, setAsking] = useState<{ kind: 'end' | 'delete'; item: Announcement } | null>(null)
  const { busy, error, run } = useSubmit()

  const target = (item: Announcement) => (item.tenantId === null ? 'كل الشركات' : <bdi>{item.tenantName ?? 'شركة محذوفة'}</bdi>)
  const status = (item: Announcement) => (isLive(item.endsAt) ? <Status kind="active">ظاهر</Status> : <Status kind="ended">وقف</Status>)
  const actions = (item: Announcement) => (
    <>
      {isLive(item.endsAt) ? (
        <>
          <button type="button" className="btn-link" onClick={() => setEditing(item)}>
            تعديل<span className="sr-only"> ({item.title})</span>
          </button>
          <button type="button" className="btn-link" onClick={() => setAsking({ kind: 'end', item })}>
            إيقاف<span className="sr-only"> ({item.title})</span>
          </button>
        </>
      ) : null}
      <button type="button" className="btn-link btn-link-danger" onClick={() => setAsking({ kind: 'delete', item })}>
        مسح<span className="sr-only"> ({item.title})</span>
      </button>
    </>
  )
  const columns: Column<Announcement>[] = [
    {
      key: 'title',
      header: 'الإعلان',
      cell: (item) => (
        <span className="cell-stack">
          <bdi className="cell-main">{item.title}</bdi>
          <bdi className="cell-sub notice-excerpt">{item.body}</bdi>
        </span>
      ),
    },
    { key: 'target', header: 'لمين', cell: target },
    { key: 'level', header: 'الأهمية', cell: (item) => levelLabel[item.level] },
    { key: 'status', header: 'الحالة', cell: status },
    { key: 'ends', header: 'بيخلص', cell: (item) => <DateText value={item.endsAt} missing="لحد ما يتوقف" /> },
    { key: 'actions', header: 'إجراءات', actions: true, cell: actions },
  ]
  return (
    <>
      <PageHeader title="الإعلانات" text="رسالة قصيرة بتظهر لمستخدمي الشركات جوه لوحتهم.">
        <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
          إعلان جديد
        </button>
      </PageHeader>
      <Section wide>
        <FilterBar active={active} shown={state.status === 'ready' ? state.data.items.length : null} onClear={clear}>
          <div className="toolbar-field">
            <span className="toolbar-label" id="notice-state-label">
              الحالة
            </span>
            <div className="seg" role="group" aria-labelledby="notice-state-label">
              {([null, ...STATES] as const).map((option) => (
                <button key={option ?? 'all'} type="button" className="seg-item" aria-pressed={values.state === option} onClick={() => set({ state: option })}>
                  {option === null ? 'الكل' : option === 'live' ? 'ظاهر' : 'وقف'}
                </button>
              ))}
            </div>
          </div>
        </FilterBar>
        <LoadGate state={state} retry={retry}>
          {(page) =>
            page.items.length === 0 && trail.isFirst ? (
              active ? <NoMatch onClear={clear} /> : <EmptyState title="مفيش إعلانات لسه." />
            ) : (
              <>
                <DataTable
                  caption="الإعلانات"
                  columns={columns}
                  rows={page.items}
                  rowKey={(item) => item.id}
                  compact={(item) => ({ title: <bdi>{item.title}</bdi>, aside: status(item), meta: [<bdi key="body">{item.body}</bdi>, target(item), levelLabel[item.level]], actions: actions(item) })}
                />
                {trail.previous === undefined && page.nextCursor === null ? null : (
                  <Pager label="التنقل بين صفحات الإعلانات" busy={refreshing} onPrevious={trail.previous} onNext={trail.next(page.nextCursor)} />
                )}
              </>
            )
          }
        </LoadGate>
        <ErrorNote message={asking === null ? error : null} />
      </Section>
      {creating ? (
        <AnnouncementModal
          onDone={() => {
            trail.reset()
            void reload()
          }}
          onClose={() => setCreating(false)}
        />
      ) : null}
      {editing === null ? null : <AnnouncementModal existing={editing} onDone={() => void reload()} onClose={() => setEditing(null)} />}
      {asking === null ? null : (
        <ConfirmModal
          title={asking.kind === 'end' ? 'إيقاف الإعلان' : 'مسح الإعلان'}
          message={asking.kind === 'end' ? `«${asking.item.title}» مش هيظهر للشركات من دلوقتي.` : `«${asking.item.title}» هيتشال من عند الشركات ومن القائمة دي، ومش هيرجع. عنوانه بيفضل في سجل التدقيق.`}
          confirmLabel={asking.kind === 'end' ? 'إيقاف' : 'مسح نهائي'}
          danger
          busy={busy}
          onConfirm={() =>
            void run(async () => {
              await (asking.kind === 'end' ? endAnnouncement(asking.item.id) : deleteAnnouncement(asking.item.id))
              await reload()
            }).then(() => setAsking(null))
          }
          onClose={() => setAsking(null)}
        />
      )}
    </>
  )
}
