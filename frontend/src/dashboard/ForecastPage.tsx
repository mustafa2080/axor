import type { ForecastGroup } from '../api/dashboard.ts'
import { getRenewalForecast } from '../api/dashboard.ts'
import { IconClock, IconCreditCard } from '../components/icons.tsx'
import { EmptyState, Figure, PageHeader, Section, TableCaption } from '../components/ui.tsx'
import { calendarDayShort, forecastAmounts, groupCount, unpricedNote, zonePhrase } from '../lib/dashboard.ts'
import { formatNumber } from '../lib/format.ts'
import { NOUNS, countUnit } from '../lib/plural.ts'
import { LoadGate } from './parts.tsx'
import { useLoad } from './useLoad.ts'

/** مبالغ المجموعة: سطر لكل عملة زي ما الخادم رجّعها. من غير مبلغ: «—» أو ملاحظة «من غير سعر». */
function Amounts({ group }: { group: ForecastGroup | null | undefined }) {
  const amounts = forecastAmounts(group)
  const note = unpricedNote(group)
  if (amounts.length === 0 && note === null) {
    return (
      <>
        <span aria-hidden="true">—</span>
        <span className="sr-only">مفيش</span>
      </>
    )
  }
  return (
    <span className="cell-stack cell-stack-end">
      {amounts.map((amount) => (
        // bdi rtl: عمود الأرقام اتجاهه LTR، ومن غير العزل العملة بتتقلب قبل الرقم.
        <bdi key={amount} dir="rtl" className="value value-money">
          {amount}
        </bdi>
      ))}
      {note === null ? null : <span className="cell-sub">{note}</span>}
    </span>
  )
}

/**
 * توقعات 30 يوم: الاشتراكات الشغّالة اللي بتنتهي في كل أسبوع، التجارب لوحدها والمدفوع لوحده، ومجموع أسعار
 * باقاتها الحالية لكل عملة زي ما الخادم حسبه. ده «اللي بينتهي»، مش إيراد: التجديد بيحصل لما العميل يدفع.
 */
export function ForecastPage() {
  const { state, retry } = useLoad('forecast', getRenewalForecast)
  const ready = state.status === 'ready' ? state.data : null
  const total = ready === null ? null : groupCount(ready.totals?.trial) + groupCount(ready.totals?.paid)

  return (
    <>
      <PageHeader
        title="توقعات 30 يوم"
        text="ده اللي بينتهي، مش إيراد مضمون: التجديد يدوي لما العميل يدفع."
        how="الاشتراكات الشغّالة (تجربة أو مدفوع) اللي بتنتهي من دلوقتي لآخر اليوم رقم 30، بسعر باقاتها الحالي: نفس رقم «خلال 30 يوم» في النظرة العامة. المتأخر مش محسوب."
        figure={total === null ? undefined : { value: total, label: 'ينتهي خلال 30 يوم' }}
      />
      <LoadGate state={state} retry={retry} shape="cards">
        {(forecast) =>
          total === 0 ? (
            <Section wide>
              <EmptyState title="مفيش اشتراك شغّال ينتهي خلال 30 يوم." />
            </Section>
          ) : (
            <>
              <Section label="الإجمالي" note={`من ${calendarDayShort(forecast.from)} لـ ${calendarDayShort(forecast.to)}، ${zonePhrase(forecast.timeZone)}.`}>
                <div className="kpi-grid kpi-grid-2" data-forecast-totals>
                  <div data-kind="paid">
                    <span className="kpi-icon" aria-hidden="true">
                      <IconCreditCard size={20} />
                    </span>
                    <Figure value={groupCount(forecast.totals?.paid)} unit={countUnit(groupCount(forecast.totals?.paid), NOUNS.subscription)} label="مدفوع ينتهي" />
                    <p className="forecast-amounts">
                      <span className="forecast-amounts-label">سعر باقاتها</span>
                      <Amounts group={forecast.totals?.paid} />
                    </p>
                  </div>
                  <div data-kind="trial">
                    <span className="kpi-icon" aria-hidden="true">
                      <IconClock size={20} />
                    </span>
                    <Figure value={groupCount(forecast.totals?.trial)} unit={countUnit(groupCount(forecast.totals?.trial), NOUNS.trial)} label="تجارب تنتهي" />
                    <p className="forecast-amounts">
                      <span className="forecast-amounts-label">سعر باقاتها لو اتحوّلت لمدفوع</span>
                      <Amounts group={forecast.totals?.trial} />
                    </p>
                  </div>
                </div>
              </Section>
              <Section label="أسبوع بأسبوع" note="من النهارده. المبالغ لكل عملة لوحدها.">
                <div className="table-wrap">
                  <table className="table table-stack table-medium" data-forecast-weeks>
                    <TableCaption label="اللي بينتهي كل أسبوع" />
                    <thead>
                      <tr>
                        <th scope="col">الأسبوع</th>
                        <th scope="col" className="num">
                          مدفوع ينتهي
                        </th>
                        <th scope="col" className="num">
                          سعر باقاته
                        </th>
                        <th scope="col" className="num">
                          تجارب تنتهي
                        </th>
                        <th scope="col" className="num">
                          سعر باقاتها
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(forecast.weeks ?? []).map((week) => (
                        <tr key={week.index} data-week={week.index}>
                          <td data-label="الأسبوع">
                            <span className="cell-stack">
                              <span className="cell-main">الأسبوع {formatNumber(week.index)}</span>
                              <span className="cell-sub">
                                {calendarDayShort(week.from)} – {calendarDayShort(week.to)}
                              </span>
                            </span>
                          </td>
                          <td data-label="مدفوع ينتهي" className="num">
                            {formatNumber(groupCount(week.paid))}
                          </td>
                          <td data-label="سعر باقاته" className="num">
                            <Amounts group={week.paid} />
                          </td>
                          <td data-label="تجارب تنتهي" className="num">
                            {formatNumber(groupCount(week.trial))}
                          </td>
                          <td data-label="سعر باقاتها" className="num">
                            <Amounts group={week.trial} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Section>
            </>
          )
        }
      </LoadGate>
    </>
  )
}
