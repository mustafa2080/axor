import { formatDate, formatDateTime, EMPTY } from '../lib/format.ts'
import { moneyUnit, priceParts } from '../lib/money.ts'

/**
 * قيم مخلوطة الاتجاه (تاريخ، تاريخ ووقت، فلوس) معزولة عن النص اللي حواليها: `<bdi>` باتجاه صريح، والعزل
 * نفسه (`unicode-bidi: isolate`) من الـ class، من غير style. من غير العزل، القيمة جوه خلية أرقام LTR أو جنب
 * بريد لاتيني بتتلخبط: نقطة «ج.م.» بتروح الناحية التانية و«م» بتبعد عن الوقت.
 * الغايب: «—» ومعاه «غير محدد» لقارئ الشاشة.
 */
function Missing({ text }: { text?: string | undefined }) {
  if (text !== undefined) return <span className="fact-missing">{text}</span>
  return (
    <>
      <span aria-hidden="true">{EMPTY}</span>
      <span className="sr-only">غير محدد</span>
    </>
  )
}

/** «2026/11/30». */
export function DateText({ value, missing }: { value: unknown; missing?: string }) {
  const text = formatDate(value)
  if (text === EMPTY) return <Missing text={missing} />
  return (
    <bdi dir="ltr" className="value value-date">
      {text}
    </bdi>
  )
}

/** «2026/11/30 4:00 م»: التاريخ ثم الوقت ثم «ص/م» لازقة في الوقت. */
export function DateTimeText({ value, missing }: { value: unknown; missing?: string }) {
  const text = formatDateTime(value)
  if (text === EMPTY) return <Missing text={missing} />
  return (
    <bdi dir="rtl" className="value value-date">
      {text}
    </bdi>
  )
}

/** بريد في مكان ضيق بيتكسر عند @ بس، مش في نص العنوان. الاتجاه (`.ltr`) من العنصر اللي حواليه. */
export function MailText({ value }: { value: string }) {
  const at = value.lastIndexOf('@')
  if (at < 1) return value
  return (
    <>
      {value.slice(0, at)}
      <wbr />
      {value.slice(at)}
    </>
  )
}

/** «1,299 ج.م.» أو مع المدة «1,299 ج.م. / شهر». الرقم بخط الأرقام، والعملة هي اللي جاية من الباقة. */
export function Money({
  minor,
  currency,
  period,
  missing,
  bare = false,
}: {
  minor: number | null | undefined
  currency: string | null | undefined
  period?: unknown
  missing?: string
  /** الرقم لوحده: الوحدة مكتوبة مرة واحدة في عنوان العمود (`sharedMoneyUnit`). */
  bare?: boolean
}) {
  const parts = priceParts(minor as number, currency as string)
  if (parts.amount === EMPTY) return <Missing text={missing} />
  const unit = bare ? '' : moneyUnit(parts.currency, period)
  return (
    <bdi dir="rtl" className="value value-money">
      <span className="numeral" dir="ltr">
        {parts.amount}
      </span>
      {unit === '' ? null : ` ${unit}`}
    </bdi>
  )
}
