import { getSettings } from '../api/dashboard.ts'
import { PageHeader, Section, TableCaption } from '../components/ui.tsx'
import { MISSING, settingRows } from '../lib/dashboard.ts'
import { LoadGate } from './parts.tsx'
import { useLoad } from './useLoad.ts'

/**
 * الإعدادات الفعلية غير السرية اللي الخادم شغّال بيها (GET /admin/settings): قراءة فقط، كل إعداد بسطر شرح.
 * مفيش هنا أي سر (مفاتيح، كلمات سر، عناوين قواعد بيانات): الخادم ما بيبعتهاش أصلاً.
 */
export function SettingsPage() {
  const { state, retry } = useLoad('settings', getSettings)
  return (
    <>
      <PageHeader title="الإعدادات" text="قراءة فقط: التغيير من إعدادات تشغيل الخادم، مش من اللوحة." />
      <Section label="إعدادات المنصة" note="من غير أي أسرار: المفاتيح وكلمات السر مش بتتبعت للمتصفح.">
        <LoadGate state={state} retry={retry}>
          {(settings) => (
            <div className="table-wrap">
              <table className="table table-stack" data-settings>
                <TableCaption label="الإعدادات الفعلية" />
                <thead>
                  <tr>
                    <th scope="col">الإعداد</th>
                    <th scope="col">القيمة</th>
                    <th scope="col">معناه</th>
                  </tr>
                </thead>
                <tbody>
                  {settingRows(settings).map((row) => (
                    <tr key={row.key} data-setting={row.key}>
                      <td data-label="الإعداد">{row.label}</td>
                      <td data-label="القيمة">
                        {row.value === MISSING ? <span className="fact-missing">{MISSING}</span> : (
                          <>
                            <strong className={row.latin ? 'ltr setting-value' : 'setting-value'}>{row.value}</strong>
                            {row.raw === undefined ? null : <span className="code-text setting-raw">{row.raw}</span>}
                          </>
                        )}
                      </td>
                      <td data-label="معناه" className="setting-note">
                        {row.note}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </LoadGate>
      </Section>
    </>
  )
}
