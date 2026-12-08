import { useEffect, useRef, useState } from 'react'
import { getDashboard, getRenewalCalendar, getRenewalCalendarDay } from '../api/dashboard.ts'
import type { RenewalCalendar, RenewalCalendarDay, RenewalItem } from '../api/dashboard.ts'
import { EmptyState, PageHeader, PlanName, Section, Status } from '../components/ui.tsx'
import { WEEKDAYS, bandStatus, calendarDayTitle, calendarGrid, companyHref, monthOf, monthTitle, remainingWords, renewalStateLabel, renewalsHref, shiftMonth, zonePhrase } from '../lib/dashboard.ts'
import { formatNumber } from '../lib/format.ts'
import { NOUNS, countPhrase, countUnit } from '../lib/plural.ts'
import { useHash } from '../lib/useRoute.ts'
import { LoadGate } from './parts.tsx'
import { useLoad } from './useLoad.ts'

function monthHref(month: string | null): string {
  return month === null ? '#/calendar' : `#/calendar?month=${month}`
}

/**
 * قائمة اليوم منطقة تمرير: ارتفاعها عدد صحيح من الصفوف (CSS)، بتتوصل بلوحة المفاتيح، ولما الصفوف أكتر من
 * اللي ظاهر بيتكتب تحتها سطر عادي بيقول العدد وإن الباقي تحت. السطر ده بيظهر بس لو القائمة فعلاً بتتمرّر.
 */
function DayRows({ items, total }: { items: readonly RenewalItem[]; total: number }) {
  const list = useRef<HTMLUListElement>(null)
  const [overflows, setOverflows] = useState(false)
  useEffect(() => {
    const element = list.current
    if (element === null) return
    const measure = () => setOverflows(element.scrollHeight > element.clientHeight + 1)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [items.length])
  return (
    <div className="cal-day-scroll">
      <ul ref={list} className="attention-list cal-day-list" tabIndex={0} aria-label="اشتراكات اليوم">
        {items.map((item) => (
          <li key={item.subscriptionId} className="cal-day-row">
            <a className="row-link" href={companyHref(item.tenantId)}>
              {item.tenantName}
            </a>
            <Status kind={bandStatus(item.renewal?.band).kind}>{remainingWords(item.renewal)}</Status>
            <span className="attention-plan">
              {item.productName} · <PlanName code={item.planCode} /> · {renewalStateLabel(item.renewal?.state)}
            </span>
          </li>
        ))}
      </ul>
      {overflows ? (
        <p className="cal-day-more" data-scroll-cue>
          {countPhrase(total, NOUNS.subscription)}، انزل لباقيهم
        </p>
      ) : null}
    </div>
  )
}

/**
 * لوحة اليوم: كل اشتراكات اليوم المختار في قائمة بتتمرّر جوه نفسها. رد الشهر فيه أول كام اشتراك لكل يوم؛ لو
 * اليوم فيه أكتر، اللوحة بتجيب اليوم كله من GET /admin/renewals/calendar/day.
 */
function DayItems({ day }: { day: RenewalCalendarDay }) {
  const items = day.items ?? []
  const partial = day.count > items.length
  const full = useLoad(`day|${day.date}|${partial ? 'all' : 'given'}`, async () => (partial ? (await getRenewalCalendarDay(day.date)).items : null))
  const all = full.state.status === 'ready' && Array.isArray(full.state.data) ? full.state.data : null
  const shown = all ?? items
  return (
    <div className="cal-day" data-selected-day={day.date}>
      <h3 className="cal-day-title">{calendarDayTitle(day.date)}</h3>
      {day.count === 0 ? (
        <p className="fact-missing">مفيش اشتراك ينتهي في اليوم ده.</p>
      ) : (
        <>
          <p className="cal-day-count">
            {countPhrase(day.count, NOUNS.subscription)} ينتهي{day.trials > 0 ? `، منها ${countPhrase(day.trials, NOUNS.trial)}` : ''}.
          </p>
          <DayRows items={shown} total={Math.max(day.count, shown.length)} />
          {partial && full.state.status === 'loading' ? (
            <p className="strip-note" role="status">
              جاري تحميل باقي اشتراكات اليوم…
            </p>
          ) : null}
          {partial && full.state.status === 'error' ? (
            <p className="strip-note">
              ما قدرناش نحمّل باقي اشتراكات اليوم.{' '}
              <button type="button" className="btn-link" onClick={full.retry}>
                إعادة المحاولة
              </button>
            </p>
          ) : null}
          {all !== null && day.count > all.length ? (
            <p className="strip-note">
              معروض أول {formatNumber(all.length)} من {formatNumber(day.count)}.{' '}
              <a className="text-link" href={renewalsHref({ within: 'all' })}>
                الباقي في جدول التجديدات
              </a>
            </p>
          ) : null}
        </>
      )}
    </div>
  )
}

export function CalendarMonth({ calendar, today }: { calendar: RenewalCalendar; today: string | null }) {
  const days = calendar.days ?? []
  const weeks = calendarGrid(days, today)
  const [picked, setPicked] = useState<string | null>(null)
  // الافتراضي: النهارده لو في الشهر المعروض، وإلا أول يوم فيه اشتراكات.
  const fallback = days.find((day) => day.date === today)?.date ?? days.find((day) => day.count > 0)?.date ?? null
  const selected = days.find((day) => day.date === (picked ?? fallback)) ?? null

  return (
    <div className="cal-layout">
      <div className="cal-frame">
      <table className="cal" aria-label={`تقويم ${monthTitle(calendar.month)}`}>
        <thead>
          <tr>
            {WEEKDAYS.map((name) => (
              <th key={name} scope="col">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, index) => (
            <tr key={index}>
              {week.map((cell, column) =>
                cell === null ? (
                  <td key={column} className="cal-out" />
                ) : (
                  <td key={column} className="cal-cell" data-date={cell.date} data-today={cell.today ? 'true' : undefined}>
                    <button
                      type="button"
                      className="cal-btn"
                      aria-pressed={selected?.date === cell.date}
                      aria-label={`${calendarDayTitle(cell.date)}${cell.today ? '، النهارده' : ''}: ${cell.count === 0 ? 'مفيش اشتراكات' : `${countPhrase(cell.count, NOUNS.subscription)} ينتهي`}`}
                      onClick={() => setPicked(cell.date)}
                    >
                      <span className="cal-num numeral">{cell.day}</span>
                      {cell.today ? <span className="cal-today">النهارده</span> : null}
                      {/* كل يوم فيه اشتراكات بنفس الشكل: رقم كبير ووحدته (الجملة الكاملة في aria-label). */}
                      {cell.count > 0 ? (
                        <span className="cal-count">
                          <span className="numeral">{formatNumber(cell.count)}</span>
                          <span className="cal-unit">{countUnit(cell.count, NOUNS.subscription)}</span>
                        </span>
                      ) : null}
                      {cell.trials > 0 ? <span className="cal-trials">منها {countPhrase(cell.trials, NOUNS.trial)}</span> : null}
                    </button>
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      {selected === null ? <EmptyState title="مفيش اشتراك ينتهي في الشهر ده." /> : <DayItems key={selected.date} day={selected} />}
    </div>
  )
}

/**
 * تقويم التجديدات: شبكة شهر بخطوط شعرية، في كل يوم عدد الاشتراكات اللي بتنتهي فيه، واختيار اليوم بيعرض
 * اشتراكاته. أيام الشهر وحدوده من الخادم بتوقيت المنصة؛ «النهارده» من GET /admin/dashboard.
 */
export function CalendarPage() {
  const hash = useHash()
  const month = monthOf(hash)
  const calendar = useLoad(`calendar|${month ?? ''}`, () => getRenewalCalendar(month))
  const today = useLoad('today', getDashboard)
  const todayDate = today.state.status === 'ready' && typeof today.state.data.today === 'string' ? today.state.data.today : null
  const shown = calendar.state.status === 'ready' ? calendar.state.data.month : month
  const previous = shown === null ? null : shiftMonth(shown, -1)
  const next = shown === null ? null : shiftMonth(shown, 1)

  return (
    <>
      <PageHeader
        title="تقويم التجديدات"
        text={calendar.state.status === 'ready' ? `كل أيام الشهر ${zonePhrase(calendar.state.data.timeZone)}، من غير الاشتراكات الملغية.` : 'عدد الاشتراكات اللي بتنتهي في كل يوم.'}
        figure={calendar.state.status === 'ready' ? { value: calendar.state.data.total, label: `ينتهي في ${monthTitle(calendar.state.data.month)}` } : undefined}
      />
      <Section wide>
        <nav className="cal-nav" aria-label="التنقل بين الشهور">
          <h2 className="cal-month" aria-live="polite">
            {shown === null ? 'الشهر الحالي' : monthTitle(shown)}
          </h2>
          {previous === null ? null : (
            <a className="btn-link" href={monthHref(previous)}>
              الشهر السابق
            </a>
          )}
          {next === null ? null : (
            <a className="btn-link" href={monthHref(next)}>
              الشهر التالي
            </a>
          )}
          {month === null ? null : (
            <a className="btn-link" href="#/calendar">
              الشهر الحالي
            </a>
          )}
        </nav>
        <LoadGate state={calendar.state} retry={calendar.retry}>
          {(data) => <CalendarMonth key={data.month} calendar={data} today={todayDate} />}
        </LoadGate>
      </Section>
    </>
  )
}
