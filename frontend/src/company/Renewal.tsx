import type { CompanySubscription } from '../api/company.ts'
import { DayRulerCountdown, Status } from '../components/ui.tsx'
import type { FigureSize } from '../components/ui.tsx'
import { daysPhrase } from '../lib/day-ruler.ts'
import { renewalView } from '../lib/renewal-view.ts'
import type { RenewalSource, RenewalView } from '../lib/renewal-view.ts'
import { CONTACT_EMAIL, contactHref } from '../lib/site-info.ts'

/** مربع الحالة وكلمته لاشتراك (تجربة، نشط، متأخر السداد، ملغي، منتهي، من غير تاريخ انتهاء). */
export function RenewalStatus({ item }: { item: RenewalSource }) {
  const view = renewalView(item)
  return <Status kind={view.statusKind}>{view.statusLabel}</Status>
}

/** مربع «الوصول مفتوح / مقفول». القيمة غير المعروفة ما بتتعرضش. */
export function AccessStatus({ entitled }: { entitled: boolean | null | undefined }) {
  if (typeof entitled !== 'boolean') return null
  return <Status kind={entitled ? 'active' : 'ended'}>{entitled ? 'الوصول مفتوح' : 'الوصول مقفول'}</Status>
}

/**
 * جملة التجديد الصريحة: مفيش دفع أونلاين، فالتجديد بيتم عن طريق إدارة المنصة. لو الموقع معلن بريد تواصل
 * (`CONTACT_EMAIL`) بيتعرض كرابط؛ غير كده الجملة لوحدها (مفيش عنوان مخترع).
 */
export function RenewalNote({ view, contactEmail = CONTACT_EMAIL }: { view: RenewalView; contactEmail?: string | null }) {
  const href = contactHref(contactEmail)
  const tone = view.statusKind === 'danger' ? 'danger' : view.attention ? 'attention' : undefined
  return (
    <p className="notice renewal-note" data-tone={tone}>
      {view.note}
      {href === null ? null : (
        <>
          {' '}
          <a className="ltr" href={href}>
            {contactEmail}
          </a>
        </>
      )}
    </p>
  )
}

/** كام يوم عدّى على النهاية، لاشتراك منتهي أو متأخر السداد والخادم بعت رقم سالب. null لو مفيش. */
function lateWords(view: RenewalView): string | null {
  if (view.daysRemaining === null || view.daysRemaining >= 0) return null
  return `من ${daysPhrase(-view.daysRemaining)}`
}

/**
 * عدّاد التجديد لاشتراك واحد: الأيام الباقية رقم كبير (من الخادم)، مسطرة الأيام، تاريخ النهاية، وجملة التجديد.
 * الحالات: تجربة، نشط، ينتهي اليوم، متأخر، منتهي، ملغي، من غير تاريخ انتهاء. مفيش هنا أي حساب أيام.
 */
export function RenewalCountdown({
  item,
  size = 'xl',
  contactEmail,
}: {
  item: Pick<CompanySubscription, 'status'> & RenewalSource
  size?: FigureSize
  contactEmail?: string | null
}) {
  const view = renewalView(item)
  const late = view.rulerStatus === 'expired' ? lateWords(view) : null
  return (
    <div className="renewal" data-renewal-state={view.state}>
      <DayRulerCountdown
        daysRemaining={view.daysRemaining}
        status={view.rulerStatus}
        endLabel={view.endLabel}
        size={size === 'xs' ? 'sm' : size}
        label={view.periodLabel === 'التجربة المجانية' ? 'باقي على نهاية التجربة' : 'باقي على التجديد'}
      />
      {late === null ? null : <p className="renewal-late">انتهى {late}</p>}
      <RenewalNote view={view} contactEmail={contactEmail} />
    </div>
  )
}
