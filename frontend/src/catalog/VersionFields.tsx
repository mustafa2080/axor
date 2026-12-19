import { BILLING_PERIODS } from '../api/catalog.ts'
import type { BillingPeriod } from '../api/catalog.ts'
import { Field, Select } from '../components/ui.tsx'
import { periodLabel } from '../lib/labels.ts'
import { FEATURE_STATE, KNOWN_FEATURE_CODES, featureLabel, limitTitle } from '../lib/plan-labels.ts'
import { FormGroup } from './FormGroup.tsx'
import { newRowId } from './version-draft.ts'
import type { FeatureRow, LimitRow, VersionDraft } from './version-draft.ts'

/**
 * الاسم اللي العميل بيشوفه للكود المكتوب: العربي لو الكود معروف، وإلا تنبيه إن الكود هيظهر زي ما هو.
 * بيظهر تحت حقول الصف، عشان عناوين الأعمدة تفضل لازقة في الحقول.
 */
function KeyName({ label, code }: { label: { text: string; translated: boolean }; code: string }) {
  if (code.trim() === '') return null
  return <span className="edit-row-name">{label.translated ? `بيظهر للعميل: ${label.text}` : 'كود من غير اسم عربي: هيظهر للعميل بحروفه'}</span>
}

/**
 * حقول نسخة الباقة في تلات مجموعات: السعر والفوترة، الحدود، الميزات. Controlled بالكامل. صفوف الحدود والميزات
 * جدول صغير: عناوين الأعمدة مرة واحدة فوق، وكل صف حقوله وزرار «حذف» نصي.
 */
export function VersionFields({
  draft,
  onChange,
}: {
  draft: VersionDraft
  onChange: (next: VersionDraft) => void
}) {
  const set = <K extends keyof VersionDraft>(key: K, value: VersionDraft[K]) =>
    onChange({ ...draft, [key]: value })

  const updateLimit = (id: number, patch: Partial<LimitRow>) =>
    set(
      'limits',
      draft.limits.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    )

  const updateFeature = (id: number, patch: Partial<FeatureRow>) =>
    set(
      'features',
      draft.features.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    )

  return (
    <>
      <FormGroup title="السعر والفوترة">
        <div className="grid-2">
          <Field label="السعر" hint="بالوحدة الكبيرة، مثلاً 199.50">
            <input className="ltr" dir="ltr" inputMode="decimal" value={draft.price} onChange={(event) => set('price', event.target.value)} required />
          </Field>
          <Field label="العملة" hint="3 حروف، مثلاً EGP">
            <input
              className="ltr"
              dir="ltr"
              value={draft.currency}
              maxLength={3}
              onChange={(event) => set('currency', event.target.value.toUpperCase())}
              required
            />
          </Field>
          <Field label="فترة الفوترة">
            <Select value={draft.billingPeriod} onChange={(event) => set('billingPeriod', event.target.value as BillingPeriod)}>
              {BILLING_PERIODS.map((period) => (
                <option key={period} value={period}>
                  {periodLabel[period]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="أيام التجربة المجانية" hint="0 = من غير تجربة">
            <input className="ltr" dir="ltr" inputMode="numeric" value={draft.trialDays} onChange={(event) => set('trialDays', event.target.value)} required />
          </Field>
        </div>
      </FormGroup>

      <FormGroup title="الحدود" note="اكتب كود الحد (مثلاً users)، والاسم اللي العميل بيشوفه بيظهر تحته.">
        {draft.limits.length === 0 ? (
          <p className="rows-empty">مفيش حدود في النسخة دي.</p>
        ) : (
          <div className="edit-rows edit-rows-limits">
            <div className="edit-rows-head" aria-hidden="true">
              <span>كود الحد</span>
              <span>القيمة</span>
            </div>
            {draft.limits.map((row) => (
              <div className="edit-row" key={row.id}>
                <input
                  className="ltr"
                  dir="ltr"
                  aria-label="اسم الحد"
                  placeholder="users"
                  value={row.key}
                  onChange={(event) => updateLimit(row.id, { key: event.target.value })}
                />
                <input
                  className="ltr"
                  dir="ltr"
                  aria-label="قيمة الحد"
                  inputMode="numeric"
                  value={row.unlimited ? '' : row.value}
                  disabled={row.unlimited}
                  placeholder={row.unlimited ? '' : '0'}
                  onChange={(event) => updateLimit(row.id, { value: event.target.value })}
                />
                <label className="check">
                  <input type="checkbox" checked={row.unlimited} onChange={(event) => updateLimit(row.id, { unlimited: event.target.checked })} />
                  غير محدود
                </label>
                <button
                  type="button"
                  className="btn-link"
                  aria-label="حذف الحد"
                  onClick={() =>
                    set(
                      'limits',
                      draft.limits.filter((item) => item.id !== row.id),
                    )
                  }
                >
                  حذف
                </button>
                <KeyName label={limitTitle(row.key.trim())} code={row.key} />
              </div>
            ))}
          </div>
        )}
        <button
          type="button"
          className="btn-link"
          onClick={() => set('limits', [...draft.limits, { id: newRowId(), key: '', value: '', unlimited: false }])}
        >
          إضافة حد
        </button>
      </FormGroup>

      <FormGroup title="الميزات والأقسام" note="اختار كود من القايمة أو اكتبه (أقسام نظام الشحن بتبدأ بـ module_)، والاسم اللي العميل بيشوفه بيظهر تحته.">
        <datalist id="known-feature-codes">
          {KNOWN_FEATURE_CODES.map((code) => (
            <option key={code} value={code}>
              {featureLabel(code).text}
            </option>
          ))}
        </datalist>
        {draft.features.length === 0 ? (
          <p className="rows-empty">مفيش ميزات في النسخة دي.</p>
        ) : (
          <div className="edit-rows edit-rows-features">
            <div className="edit-rows-head" aria-hidden="true">
              <span>كود الميزة</span>
            </div>
            {draft.features.map((row) => (
              <div className="edit-row" key={row.id}>
                <input
                  className="ltr"
                  dir="ltr"
                  aria-label="اسم الميزة"
                  placeholder="api_access"
                  list="known-feature-codes"
                  value={row.key}
                  onChange={(event) => updateFeature(row.id, { key: event.target.value })}
                />
                <label className="check">
                  <input type="checkbox" checked={row.enabled} onChange={(event) => updateFeature(row.id, { enabled: event.target.checked })} />
                  {FEATURE_STATE.on}
                </label>
                <button
                  type="button"
                  className="btn-link"
                  aria-label="حذف الميزة"
                  onClick={() =>
                    set(
                      'features',
                      draft.features.filter((item) => item.id !== row.id),
                    )
                  }
                >
                  حذف
                </button>
                <KeyName label={featureLabel(row.key.trim())} code={row.key} />
              </div>
            ))}
          </div>
        )}
        <button
          type="button"
          className="btn-link"
          onClick={() => set('features', [...draft.features, { id: newRowId(), key: '', enabled: true }])}
        >
          إضافة ميزة
        </button>
      </FormGroup>
    </>
  )
}
