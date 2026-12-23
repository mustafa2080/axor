import { describe, expect, it } from 'vitest'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { DataTable, Pager, TableCaption } from './DataTable.tsx'
import type { Column } from './DataTable.tsx'
import { DayRulerCountdown, DayRulerMark, DayRulerStrip } from './DayRuler.tsx'
import { Figure, Numeral } from './Figure.tsx'
import { PageHeader, Section } from './layout.tsx'
import { Status } from './Status.tsx'
import { ConfirmModal, Field, Modal } from './ui.tsx'

// Rendered to static markup (vitest runs in node; no DOM library). Modal/ConfirmModal are checked here for
// their markup contract (labelling, button order, words); opening, focus and Escape need a real <dialog> and
// are covered by the browser run (scripts/visual-check.mjs and the e2e journeys).
const html = (element: ReactElement) => renderToStaticMarkup(element)
const count = (text: string, part: string) => text.split(part).length - 1
const BAD = /NaN|null|undefined|Infinity|Invalid Date/
/** Nothing in the markup may carry an inline style (CSP: style-src without 'unsafe-inline', ADR-0014). */
const noInlineStyle = (text: string) => !/\sstyle=/.test(text)

describe('Status', () => {
  it('renders a marker class and always the word', () => {
    expect(html(<Status kind="attention">يتجدد قريب</Status>)).toBe('<span class="status status-attention">يتجدد قريب</span>')
    for (const kind of ['active', 'pending', 'attention', 'danger', 'ended'] as const) {
      expect(html(<Status kind={kind}>كلمة</Status>)).toContain(`status-${kind}`)
    }
  })
})

describe('Figure and Numeral', () => {
  it('sets the number with its unit, label and note', () => {
    const out = html(<Figure value={20014} unit="شركة" label="الشركات" note="من الخادم" size="xl" />)
    expect(out).toBe(
      '<div class="figure figure-xl"><span class="figure-label">الشركات</span><span class="figure-line"><span class="figure-value">20,014</span><span class="figure-unit">شركة</span></span><span class="figure-note">من الخادم</span></div>',
    )
    expect(html(<Figure value={9} />)).toBe('<div class="figure"><span class="figure-line"><span class="figure-value">9</span></span></div>')
    expect(html(<Figure value="1,500" unit="" />)).not.toContain('figure-unit')
  })

  it('never prints NaN/null/undefined: a missing value reads «غير محدد» without the unit', () => {
    for (const value of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY, '', 'null', 'NaN']) {
      const out = html(<Figure value={value} unit="يوم" label="باقي" />)
      expect(out).toContain('<span class="figure-missing">غير محدد</span>')
      expect(out).not.toContain('figure-value')
      expect(out).not.toContain('figure-unit')
      expect(out).not.toMatch(BAD)
      expect(html(<Numeral value={value} />)).toBe('<span aria-hidden="true">—</span><span class="sr-only">غير محدد</span>')
    }
  })

  it('Numeral sets an inline number in the numeral face', () => {
    expect(html(<Numeral value={1040} />)).toBe('<span class="numeral">1,040</span>')
    expect(html(<Numeral value="48,000" />)).toBe('<span class="numeral">48,000</span>')
  })
})

describe('Field', () => {
  it('gives a password input a labelled show button that can never submit the form, and no other input one', () => {
    const out = html(
      <Field label="كلمة السر" error="غلط">
        <input id="pw" type="password" autoComplete="current-password" />
      </Field>,
    )
    expect(out).toContain('<label class="field-label" for="pw">')
    expect(out).toMatch(/<input[^>]*id="pw"[^>]*type="password"[^>]*aria-invalid="true"/)
    expect(out).toMatch(/<button type="button" class="icon-btn" aria-label="إظهار كلمة السر" aria-controls="pw">/)
    expect(noInlineStyle(out)).toBe(true)
    expect(html(<Field label="البريد"><input id="mail" type="email" /></Field>)).not.toContain('<button')
  })
})

describe('Section and PageHeader', () => {
  it('Section: rail with the heading, body, and the section named by its heading', () => {
    const out = html(
      <Section label="الباقات" note="جملة واحدة." id="plans">
        <p>محتوى</p>
      </Section>,
    )
    expect(out).toBe(
      '<section class="section" id="plans" aria-labelledby="plans-title"><div class="section-rail"><h2 class="section-label" id="plans-title">الباقات</h2><p class="section-note">جملة واحدة.</p></div><div class="section-body"><p>محتوى</p></div></section>',
    )
  })

  it('Section: heading level 3, wide without a rail, and a generated id', () => {
    expect(html(<Section label="فرعي" headingLevel={3}>x</Section>)).toMatch(/<h3 class="section-label" id="[^"]+-title">فرعي<\/h3>/)
    expect(html(<Section wide>x</Section>)).toBe('<section class="section section-wide"><div class="section-body">x</div></section>')
    expect(html(<Section wide label="جدول">x</Section>)).toContain('section-rail')
    expect(html(<Section>x</Section>)).toBe('<section class="section"><div class="section-rail"></div><div class="section-body">x</div></section>')
  })

  it('PageHeader: one h1, the key figure, one sentence, actions', () => {
    const out = html(
      <PageHeader title="الشركات" text="كل الشركات المسجّلة." figure={{ value: 20014, label: 'شركة مسجّلة' }}>
        <button type="button">إضافة</button>
      </PageHeader>,
    )
    expect(count(out, '<h1>')).toBe(1)
    expect(out).toContain('<h1>الشركات</h1>')
    expect(out).toContain('<span class="figure-value">20,014</span>')
    expect(out).toContain('<p class="page-header-text">كل الشركات المسجّلة.</p>')
    expect(out).toContain('<div class="page-header-actions"><button type="button">إضافة</button></div>')
  })

  it('PageHeader: no figure, blank text and no actions leave only the title', () => {
    expect(html(<PageHeader title="حسابي" text="  " />)).toBe('<header class="page-header"><h1>حسابي</h1></header>')
    const missing = html(<PageHeader title="الشركات" figure={{ value: null, label: 'شركة' }} />)
    expect(missing).toContain('غير محدد')
    expect(missing).not.toMatch(BAD)
  })
})

interface Row {
  id: string
  name: string
  seats: number | null
}
const columns: Column<Row>[] = [
  { key: 'name', header: 'الشركة', cell: (row) => row.name },
  { key: 'seats', header: 'المقاعد', numeric: true, cell: (row) => <Numeral value={row.seats} /> },
  { key: 'actions', header: 'إجراءات', actions: true, cell: () => <button type="button" className="btn-link">فتح</button> },
]
const rows: Row[] = [
  { id: 'a', name: 'شركة عيّنة 1', seats: 12 },
  { id: 'b', name: 'شركة عيّنة 2', seats: null },
]

describe('DataTable and Pager', () => {
  it('renders a caption with the count, column scopes, numeric and action cells, and labels for the stacked list', () => {
    const out = html(<DataTable caption="الشركات" count={20014} columns={columns} rows={rows} rowKey={(row) => row.id} />)
    expect(out).toContain('<table class="table table-stack">')
    expect(out).toContain('<caption class="table-caption">الشركات: <span class="numeral">20,014</span></caption>')
    expect(out).toContain('<th scope="col">الشركة</th><th scope="col" class="num">المقاعد</th><th scope="col" class="cell-actions"><span class="sr-only">إجراءات</span></th>')
    expect(out).toContain('<td data-label="الشركة">شركة عيّنة 1</td><td class="num" data-label="المقاعد"><span class="numeral">12</span></td>')
    expect(out).toContain('<td class="cell-actions" data-label="إجراءات">')
    expect(count(out, '<tr>')).toBe(3)
    expect(out).not.toMatch(BAD)
  })

  it('leaves the count out when it is missing, and can opt out of stacking', () => {
    expect(html(<table><TableCaption label="الأعضاء" count={null} /></table>)).toBe('<table><caption class="table-caption">الأعضاء</caption></table>')
    expect(html(<table><TableCaption label="الأعضاء" count={Number.NaN} /></table>)).not.toMatch(BAD)
    expect(html(<table><TableCaption label="الأعضاء" count={0} /></table>)).toContain('<span class="numeral">0</span>')
    expect(html(<DataTable caption="x" columns={columns} rows={[]} rowKey={(row) => row.id} stack={false} />)).toContain('<table class="table">')
  })

  it('Pager: «السابق / التالي» text buttons with the range, disabled at the ends and while busy', () => {
    const out = html(<Pager from={1} to={20} total={20014} onNext={() => undefined} />)
    expect(out).toBe(
      '<nav class="pager" aria-label="التنقل بين الصفحات"><p class="pager-range"><span class="numeral">1–20</span> من <span class="numeral">20,014</span></p><button type="button" class="btn-link" disabled="">السابق</button><button type="button" class="btn-link">التالي</button></nav>',
    )
    const busy = html(<Pager from={21} to={40} onPrevious={() => undefined} onNext={() => undefined} busy />)
    expect(count(busy, 'disabled=""')).toBe(2)
    expect(busy).not.toContain(' من ')
    expect(html(<Pager from={null} to={undefined} total={Number.NaN} />)).not.toContain('pager-range')
  })
})

describe('DayRuler', () => {
  const svgTag = (text: string) => /<svg[^>]*>/.exec(text)?.[0] ?? ''

  it('countdown: the number, the end date, and one 30-day scale drawn wide and compact', () => {
    const out = html(<DayRulerCountdown daysRemaining={9} endLabel="2026/12/10" />)
    expect(out).toContain('<div class="countdown" data-ruler-state="active">')
    expect(out).toContain('<span class="figure-label">باقي على التجديد</span>')
    expect(out).toContain('<span class="figure-value">9</span><span class="figure-unit">أيام</span>')
    expect(svgTag(out)).toBe('<svg class="day-ruler day-ruler-fluid day-ruler-wide" role="img" aria-label="باقي 9 أيام على مقياس 30 يوم، تاريخ النهاية 2026/12/10" viewBox="0 0 690 40" width="690" height="40" focusable="false">')
    expect(out).toContain('day-ruler-compact')
    expect(count(out, 'class="day-ruler-today"')).toBe(2)
    expect(count(out, 'class="day-ruler-span"')).toBe(2)
    expect(out).toContain('<p class="countdown-end">ينتهي <bdi class="value">2026/12/10</bdi></p>')
    expect(noInlineStyle(out)).toBe(true)
    expect(out).not.toMatch(/fill=|stroke=/)
  })

  it('countdown: two days left draws the full scale, not a stub; one and two are words', () => {
    const two = html(<DayRulerCountdown daysRemaining={2} />)
    expect(svgTag(two)).toContain('viewBox="0 0 690 40"')
    expect(two).toContain('<span class="figure-value figure-value-words">يومين</span>')
    expect(html(<DayRulerCountdown daysRemaining={1} />)).toContain('يوم واحد')
  })

  it('countdown states: ends today, overdue, far away, no end date, cancelled, expired', () => {
    const today = html(<DayRulerCountdown daysRemaining={0} />)
    expect(today).toContain('data-ruler-state="today"')
    expect(today).toContain('النهارده')
    expect(today).not.toContain('day-ruler-span')

    const late = html(<DayRulerCountdown daysRemaining={-3} endLabel="2026/11/28" />)
    expect(late).toContain('data-ruler-state="overdue"')
    expect(late).toContain('<span class="figure-label">متأخر</span>')
    expect(late).toContain('class="day-ruler-over"')
    expect(late).toContain('day-ruler-mark-danger')
    expect(late).toContain('تاريخ النهاية <bdi class="value">2026/11/28</bdi>')

    const far = html(<DayRulerCountdown daysRemaining={212} />)
    expect(far).toContain('<span class="figure-value">212</span>')
    expect(far).not.toContain('<svg')

    const open = html(<DayRulerCountdown daysRemaining={null} endLabel="—" />)
    expect(open).toBe('<div class="countdown" data-ruler-state="no-end"><p class="countdown-words">من غير تاريخ انتهاء</p></div>')

    const cancelled = html(<DayRulerCountdown daysRemaining={12} status="cancelled" />)
    expect(cancelled).toContain('<p class="countdown-words">ملغي</p>')
    expect(cancelled).not.toContain('<svg')
    expect(cancelled).not.toContain('figure-value')

    expect(html(<DayRulerCountdown daysRemaining={null} status="expired" />)).toBe(
      '<div class="countdown" data-ruler-state="expired"><p class="countdown-words">منتهي</p></div>',
    )
  })

  it('countdown: broken numbers never reach the markup', () => {
    for (const remaining of [Number.NaN, undefined, 0, 45, -900, Number.POSITIVE_INFINITY]) {
      const out = html(<DayRulerCountdown daysRemaining={remaining as number} endLabel={null} />)
      expect(out).not.toMatch(BAD)
      expect(noInlineStyle(out)).toBe(true)
    }
  })

  it('strip and row mark share one scale that follows the chosen window; overdue has its own side', () => {
    const strip = html(<DayRulerStrip />)
    expect(svgTag(strip)).toBe('<svg class="day-ruler day-ruler-fluid" role="img" aria-label="مقياس 30 يوم من النهارده، ومنطقة للمتأخر" viewBox="0 0 288 40" width="288" height="40" focusable="false">')
    expect(strip).toContain('متأخر')
    const mark = html(<DayRulerMark day={5} showWords />)
    expect(svgTag(mark)).toContain('aria-label="بعد 5 أيام" viewBox="0 0 288 24"')
    expect(mark).toContain('class="day-ruler-mark day-ruler-mark-attention"')
    expect(mark).toContain('<span class="ruler-caption">بعد 5 أيام</span>')
    const week = html(<DayRulerStrip days={7} />)
    expect(svgTag(week)).toContain('aria-label="مقياس 7 أيام من النهارده، ومنطقة للمتأخر" viewBox="0 0 288 40"')
    const x = (text: string) => Number(/<rect[^>]* x="([\d.]+)"/.exec(text)?.[1])
    expect(x(html(<DayRulerMark day={5} days={7} />))).toBeLessThan(x(html(<DayRulerMark day={5} days={30} />)))
    expect(x(html(<DayRulerMark day={-3} />))).toBeGreaterThan(x(html(<DayRulerMark day={0} />)))
    expect(html(<DayRulerMark day={-3} />)).toContain('day-ruler-mark-danger')
    expect(html(<DayRulerMark day={23} />)).toContain('<rect class="day-ruler-mark" ')
    const none = html(<DayRulerMark day={null} showWords />)
    expect(none).not.toContain('<rect')
    expect(none).toContain('aria-label="من غير تاريخ"')
    expect(html(<DayRulerMark day={90} />)).toContain('aria-label="بعد أكتر من 30 يوم"')
    expect(noInlineStyle(strip + mark + none)).toBe(true)
  })
})

describe('Modal and ConfirmModal', () => {
  const noop = () => undefined

  it('Modal is a native dialog labelled by its title, with a named close button', () => {
    const out = html(
      <Modal title="تجديد الاشتراك" onClose={noop}>
        <p>المحتوى</p>
      </Modal>,
    )
    const id = /<h2 id="([^"]+)">تجديد الاشتراك<\/h2>/.exec(out)?.[1]
    expect(id).toBeTruthy()
    expect(out.startsWith(`<dialog class="modal" aria-labelledby="${id}">`)).toBe(true)
    expect(count(out, '<h2')).toBe(1)
    expect(out).toContain('<button type="button" class="icon-btn" aria-label="إغلاق">')
    expect(out).toContain('<p>المحتوى</p>')
    expect(out).not.toContain(' open')
    expect(noInlineStyle(out)).toBe(true)
    expect(html(<Modal title="واسعة" wide onClose={noop}>x</Modal>)).toContain('class="modal modal-wide"')
  })

  it('ConfirmModal puts the action first in reading order and «إلغاء» second', () => {
    const out = html(<ConfirmModal title="حذف الصورة" message="الصورة هتتشال من المعرض." confirmLabel="حذف" onConfirm={noop} onClose={noop} />)
    const actions = out.slice(out.indexOf('class="modal-actions"'))
    expect(actions.indexOf('>حذف<')).toBeGreaterThan(0)
    expect(actions.indexOf('>حذف<')).toBeLessThan(actions.indexOf('>إلغاء<'))
    expect(count(actions, '<button')).toBe(2)
    expect(actions).toContain('class="btn btn-primary"')
    expect(out).toContain('الصورة هتتشال من المعرض.')
    expect(out).not.toContain('رجوع')
  })

  it('ConfirmModal: a destructive action is the danger button; busy disables both; the secondary word can change', () => {
    const out = html(<ConfirmModal title="إلغاء الاشتراك" message="x" confirmLabel="تأكيد الإلغاء" cancelLabel="رجوع" danger busy onConfirm={noop} onClose={noop} />)
    const actions = out.slice(out.indexOf('class="modal-actions"'))
    expect(actions).toContain('class="btn btn-danger"')
    expect(actions).not.toContain('btn-primary')
    expect(count(actions, 'disabled=""')).toBe(2)
    expect(actions).toContain('aria-busy="true"')
    expect(actions).toContain('>رجوع<')
    expect(out).not.toMatch(BAD)
  })
})
