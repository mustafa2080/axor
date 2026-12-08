import { renewalsHref } from '../lib/dashboard.ts'
import { formatNumber } from '../lib/format.ts'
import { NOUNS, countPhrase } from '../lib/plural.ts'

const STACK_MAX = 4

/** أصغر مدة في فلتر التجديدات بتغطي اليوم ده (الجدول مالوش فلتر بيوم واحد). */
function dayHref(day: number): string {
  return renewalsHref({ within: day <= 7 ? 7 : day <= 14 ? 14 : 30, includeOverdue: false })
}

function Stack({ count, tone }: { count: number; tone: 'danger' | 'attention' | 'normal' }) {
  const shown = Math.min(count, STACK_MAX)
  return (
    <span className="daystrip-stack" aria-hidden="true">
      {count > STACK_MAX ? <span className="daystrip-count numeral">{formatNumber(count)}</span> : null}
      {Array.from({ length: shown }, (_, index) => (
        <span key={index} className={`daystrip-mark daystrip-mark-${tone}`} />
      ))}
    </span>
  )
}

/**
 * شريط تجديدات الـ 30 يوم (نظرة عامة): عمود لكل يوم بعرض المحتوى كله، ومنطقة «متأخر» قبل «اليوم». في كل
 * عمود مربع 12px لكل اشتراك ينتهي فيه (أكتر من 4: 4 مربعات وفوقهم العدد). المتأخر بلون الخطر، وأول 7 أيام
 * بلون الهوية. العمود اللي فيه اشتراكات رابط لجدول التجديدات على أصغر مدة بتغطيه. `counts[day]` و`overdue`
 * أرقام من الخادم؛ مفيش هنا حساب تواريخ. تحت 720px الأعمدة بتتلف 8 في السطر.
 */
export function RenewalsStrip({ counts, overdue, summary }: { counts: readonly number[]; overdue: number | null | undefined; summary: string }) {
  if (counts.length < 2) return null
  const late = typeof overdue === 'number' && Number.isFinite(overdue) && overdue > 0 ? Math.floor(overdue) : 0
  // ارتفاع الشريط على قد أعلى عمود فعلاً (1 إلى 5)، مش على قد أسوأ حالة.
  const tallest = Math.max(late, ...counts.map((raw) => (Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0)))
  return (
    <ol className="daystrip" aria-label={summary} data-tall={Math.min(Math.max(tallest, 1), STACK_MAX + 1)}>
      <li className="daystrip-cell daystrip-overdue" data-day="overdue" data-count={late}>
        {late > 0 ? (
          <a className="daystrip-link" href={renewalsHref({ within: 7, includeOverdue: true })}>
            <Stack count={late} tone="danger" />
            <span className="daystrip-day">متأخر</span>
            <span className="sr-only">: {countPhrase(late, NOUNS.subscription)}</span>
          </a>
        ) : (
          <span className="daystrip-link">
            <span className="daystrip-stack" aria-hidden="true" />
            <span className="daystrip-day">متأخر</span>
            <span className="sr-only">: مفيش</span>
          </span>
        )}
      </li>
      {counts.map((raw, day) => {
        const count = Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0
        const label = day === 0 ? 'اليوم' : String(day)
        const name = day === 0 ? 'ينتهي اليوم' : `بعد ${countPhrase(day, NOUNS.day)}`
        return (
          <li key={day} className="daystrip-cell" data-day={day} data-count={count} data-today={day === 0 ? 'true' : undefined} data-week={day > 0 && day % 7 === 0 ? 'true' : undefined}>
            {count > 0 ? (
              <a className="daystrip-link" href={dayHref(day)}>
                <Stack count={count} tone={day <= 7 ? 'attention' : 'normal'} />
                <span className={day === 0 ? 'daystrip-day' : 'daystrip-day numeral'}>{label}</span>
                <span className="sr-only">
                  {' '}
                  {name}: {countPhrase(count, NOUNS.subscription)}
                </span>
              </a>
            ) : (
              <span className="daystrip-link" aria-hidden="true">
                <span className="daystrip-stack" />
                <span className={day === 0 ? 'daystrip-day' : 'daystrip-day numeral'}>{label}</span>
              </span>
            )}
          </li>
        )
      })}
    </ol>
  )
}
