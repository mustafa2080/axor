import { OVERDUE_DAYS, OVERDUE_SLOTS, RULER, SCALE_DAYS, countdownModel, dayX, daysPhrase, markModel, rulerGeometry } from '../lib/day-ruler.ts'
import type { CountdownModel, MarkTone, RulerDirection, RulerGeometry } from '../lib/day-ruler.ts'
import type { ReactNode } from 'react'
import { NOUNS, countFigure } from '../lib/plural.ts'
import { Figure } from './Figure.tsx'

/**
 * مسطرة الأيام (ADR-0046، المرجع قسم 4): العلامة المميزة لـ AXOR. خط قاعدة شعري، علامة لكل يوم، وكل سابع
 * علامة أطول وفوقها رقم اليوم. SVG بخصائص هندسية بس (من غير `style`، فالـ CSP زي ما هي)، والألوان من
 * classes في components.css. الوقت بيمشي من حافة البداية للنهاية (من اليمين للشمال في RTL).
 * المسطرة عمرها ما تكون الحامل الوحيد للمعلومة: `role="img"` باسم عربي بيقول نفس الكلام، والأرقام مكتوبة
 * نص جنبها. الأيام أرقام من الخادم؛ المكوّن ما بيحسبش أيام من تواريخ.
 */

/** عرض عمود المسطرة في الجدول بوحدات الرسمة (من غير الهامشين). */
const STRIP_WIDTH = 264

function Ticks({ geometry, soft = false }: { geometry: RulerGeometry; soft?: boolean }) {
  return (
    <>
      {geometry.ticks.map((tick) => (
        <line
          key={tick.day}
          className={soft ? 'day-ruler-tick-soft' : 'day-ruler-tick'}
          x1={tick.x}
          x2={tick.x}
          y1={tick.major ? RULER.majorY : RULER.minorY}
          y2={RULER.baseY}
        />
      ))}
      {geometry.ticks.map((tick) =>
        tick.label === null ? null : (
          <text key={tick.day} className="day-ruler-num" x={tick.x} y={RULER.labelY} textAnchor="middle" direction="ltr">
            {tick.label}
          </text>
        ),
      )}
    </>
  )
}

function Frame({
  geometry,
  label,
  height = RULER.height,
  variant,
  children,
}: {
  geometry: RulerGeometry
  label: string
  height?: number
  /** `wide` / `compact`: نسختين من نفس الرسمة، والـ CSS بيعرض واحدة حسب عرض الحاوية. من غيرها: بالحجم الطبيعي. */
  variant?: 'wide' | 'compact' | 'fluid'
  children: ReactNode
}) {
  return (
    <svg
      className={variant === undefined ? 'day-ruler' : variant === 'fluid' ? 'day-ruler day-ruler-fluid' : `day-ruler day-ruler-fluid day-ruler-${variant}`}
      role="img"
      aria-label={label}
      viewBox={`0 0 ${geometry.width} ${height}`}
      width={geometry.width}
      height={height}
      focusable="false"
    >
      {children}
    </svg>
  )
}

/** منطقة المتأخر: خط قاعدة خفيف على الناحية التانية من «النهارده»، وفوقه كلمة «متأخر» لو `label`. */
function OverdueZone({ geometry, y, label, quiet = false }: { geometry: RulerGeometry; y: number; label: boolean; quiet?: boolean }) {
  if (geometry.leadDays <= 0) return null
  return (
    <>
      <line className={quiet ? 'day-ruler-zone day-ruler-zone-quiet' : 'day-ruler-zone'} x1={geometry.startX} x2={geometry.leadX} y1={y} y2={y} />
      {label ? (
        <text className="day-ruler-num day-ruler-word" x={(geometry.startX + geometry.leadX) / 2} y={RULER.labelY} textAnchor="middle">
          متأخر
        </text>
      ) : null}
      {label
        ? Array.from({ length: geometry.leadDays }, (_, index) => {
            // نفس تدريج المقياس جوه منطقة المتأخر: علامة قصيرة لكل يوم تأخير.
            const x = dayX(-(index + 1), geometry)
            return <line key={index} className="day-ruler-zone-tick" x1={x} x2={x} y1={RULER.minorY} y2={RULER.baseY} />
          })
        : null}
    </>
  )
}

function CountdownRuler({ model, pitch, variant, label }: { model: CountdownModel; pitch: number; variant: 'wide' | 'compact'; label: string }) {
  const geometry = rulerGeometry(SCALE_DAYS, { pitch, leadDays: OVERDUE_DAYS })
  if (geometry === null) return null
  const todayX = geometry.startX
  const endX = dayX(model.endDay, geometry)
  return (
    <Frame geometry={geometry} label={label} variant={variant}>
      <Ticks geometry={geometry} />
      <line className="day-ruler-elapsed" x1={geometry.startX} x2={geometry.endX} y1={RULER.baseY} y2={RULER.baseY} />
      <OverdueZone geometry={geometry} y={RULER.baseY} label={model.state === 'overdue'} />
      {model.state === 'active' ? <line className="day-ruler-span" x1={todayX} x2={endX} y1={RULER.baseY} y2={RULER.baseY} /> : null}
      {model.state === 'overdue' ? <line className="day-ruler-over" x1={todayX} x2={endX} y1={RULER.baseY} y2={RULER.baseY} /> : null}
      <line className="day-ruler-today" x1={todayX} x2={todayX} y1={RULER.todayY} y2={RULER.height} />
      {model.state === 'today' ? null : (
        <rect
          className={model.state === 'overdue' ? 'day-ruler-mark day-ruler-mark-danger' : 'day-ruler-mark day-ruler-mark-attention'}
          x={endX - RULER.mark / 2}
          y={RULER.baseY - RULER.mark / 2}
          width={RULER.mark}
          height={RULER.mark}
          rx={RULER.mark / 2}
        />
      )}
    </Frame>
  )
}

/**
 * 1. عدّ تنازلي: مقياس 30 يوم من «النهارده» (نفس المقياس في كل مكان، فمسطرتين جنب بعض بيتقارنوا)، والجزء من
 * النهارده ليوم النهاية متعلّم بلون الهوية، وجنبها الأيام الباقية رقم كبير وتاريخ النهاية (`endLabel` نص جاهز
 * من lib/format.ts). المتأخر علامته بلون الخطر على الناحية التانية من «النهارده». من غير تاريخ انتهاء، أو
 * الباقي أكتر من 30 يوم، أو ملغي/منتهي: كلام بس من غير مسطرة. الرسمة نسختين (واسعة ومضغوطة) والـ CSS
 * بيختار حسب عرض الحاوية.
 */
export function DayRulerCountdown({
  daysRemaining,
  status = null,
  endLabel,
  size = 'lg',
  label = 'باقي على التجديد',
}: {
  /** عنوان الرقم لما الفترة لسه شغّالة (الافتراضي «باقي على التجديد»؛ للتجربة «باقي على نهاية التجربة»). */
  label?: string
  daysRemaining: number | null | undefined
  status?: 'cancelled' | 'expired' | null
  endLabel?: string | null
  size?: 'xl' | 'lg' | 'md' | 'sm'
}) {
  const model = countdownModel({ daysRemaining, status })
  const end = typeof endLabel === 'string' && endLabel.trim() !== '' && endLabel !== '—' ? endLabel : null
  const closed = model.state === 'cancelled' || model.state === 'expired'
  const name = end === null ? model.ariaLabel : `${model.ariaLabel}، تاريخ النهاية ${end}`
  return (
    <div className="countdown" data-ruler-state={model.state}>
      {model.figure === null ? (
        <p className="countdown-words">{model.words}</p>
      ) : model.state === 'today' ? (
        <Figure value="النهارده" words label="ينتهي" size={size} />
      ) : (
        <Figure {...countFigure(model.figure, NOUNS.day)} label={model.state === 'overdue' ? 'متأخر' : label} size={size} />
      )}
      {model.ruler ? (
        <div className="countdown-ruler">
          <CountdownRuler model={model} pitch={18} variant="wide" label={name} />
          <CountdownRuler model={model} pitch={8} variant="compact" label={name} />
        </div>
      ) : null}
      {end === null ? null : (
        <p className="countdown-end">
          {closed || model.state === 'overdue' ? 'تاريخ النهاية' : 'ينتهي'} <bdi className="value">{end}</bdi>
        </p>
      )}
    </div>
  )
}

function stripGeometry(days: number, direction: RulerDirection): RulerGeometry | null {
  const total = days === 7 || days === 14 ? days : SCALE_DAYS
  return rulerGeometry(total, { direction, pitch: STRIP_WIDTH / (total + OVERDUE_SLOTS), leadDays: OVERDUE_SLOTS })
}

/**
 * 2. شريط: مسطرة `days` يوم (7 أو 14 أو 30، حسب المدة المختارة) كمقياس في رأس عمود الجدول، ومعاها منطقة
 * «متأخر» على الناحية التانية من «النهارده». العرض ثابت، فالمقياس بيتمدّد لما المدة تقصر. صفوف العمود بتاخد
 * `DayRulerMark` بنفس `days`.
 */
export function DayRulerStrip({ days = SCALE_DAYS, direction = 'rtl' }: { days?: number; direction?: RulerDirection }) {
  const geometry = stripGeometry(days, direction)
  if (geometry === null) return null
  return (
    <Frame geometry={geometry} label={`مقياس ${daysPhrase(geometry.totalDays)} من النهارده، ومنطقة للمتأخر`} variant="fluid">
      <Ticks geometry={geometry} />
      <line className="day-ruler-base" x1={geometry.startX} x2={geometry.endX} y1={RULER.baseY} y2={RULER.baseY} />
      <OverdueZone geometry={geometry} y={RULER.baseY} label />
      <line className="day-ruler-today" x1={geometry.startX} x2={geometry.startX} y1={RULER.todayY} y2={RULER.height} />
    </Frame>
  )
}

const MARK_CLASS: Record<MarkTone, string> = {
  normal: 'day-ruler-mark',
  attention: 'day-ruler-mark day-ruler-mark-attention',
  danger: 'day-ruler-mark day-ruler-mark-danger',
  ended: 'day-ruler-mark day-ruler-mark-ended',
}

/**
 * علامة صف على نفس مقياس `DayRulerStrip`: دايرة عند يوم التجديد (`day` = بعد كام يوم من النهارده، من الخادم).
 * المتأخر علامته في منطقة المتأخر. بترجع الجملة نص ظاهر جنب الرسمة (`showWords`) أو لقارئ الشاشة بس.
 */
export function DayRulerMark({
  day,
  days = SCALE_DAYS,
  attentionWithin = 7,
  showWords = false,
  direction = 'rtl',
}: {
  day: number | null | undefined
  days?: number
  attentionWithin?: number
  showWords?: boolean
  direction?: RulerDirection
}) {
  const geometry = stripGeometry(days, direction)
  if (geometry === null) return null
  const mark = markModel(day, geometry, attentionWithin)
  const mid = RULER.stripHeight / 2
  return (
    <>
      <Frame geometry={geometry} label={mark.words} height={RULER.stripHeight} variant="fluid">
        <line className="day-ruler-elapsed" x1={geometry.startX} x2={geometry.endX} y1={mid} y2={mid} />
        {/* منطقة المتأخر بلون الخطر في الصف المتأخر بس؛ في باقي الصفوف خط هادي عشان العمود ما يبقاش أحمر كله. */}
        <OverdueZone geometry={geometry} y={mid} label={false} quiet={mark.tone !== 'danger'} />
        <line className="day-ruler-today-soft" x1={geometry.startX} x2={geometry.startX} y1={mid - 6} y2={mid + 6} />
        {mark.x === null ? null : <rect className={MARK_CLASS[mark.tone]} x={mark.x - RULER.mark / 2} y={mid - RULER.mark / 2} width={RULER.mark} height={RULER.mark} rx={RULER.mark / 2} />}
        {mark.x !== null && mark.capped ? (
          // التأخير أكبر من المنطقة: «+» بعد العلامة (ناحية الأبعد عن «النهارده»).
          <text className="day-ruler-num day-ruler-word" x={mark.x + (geometry.leadX > geometry.startX ? 1 : -1) * (RULER.mark / 2 + 5)} y={mid + 4} textAnchor="middle">
            +
          </text>
        ) : null}
      </Frame>
      {showWords ? <span className="ruler-caption">{mark.words}</span> : null}
    </>
  )
}
