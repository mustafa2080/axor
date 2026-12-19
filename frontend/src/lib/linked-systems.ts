import { ApiError } from '../api/client.ts'
import { errorMessage } from './labels.ts'

// الأنظمة المربوطة (ADR-0063): رسالة فشل الفتح، وإرسال الكود للنظام.

/** رسالة فشل الفتح. 403 و404 ليهم جملة واضحة؛ الباقي بالرسائل العامة. */
export function openErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'SYSTEM_ACCESS_DENIED') return 'اشتراك الشركة في النظام ده مش فعّال، فمش هينفع يتفتح دلوقتي.'
    if (error.code === 'FORBIDDEN') return 'فتح النظام لمالك الشركة ومديرها بس.'
    if (error.code === 'NOT_FOUND') return 'النظام ده مش مربوط دلوقتي. حدّث الصفحة.'
  }
  return errorMessage(error)
}

/**
 * يبعت الكود للنظام في form POST عادي (ADR-0063): الكود ما بيدخلش الرابط ولا السجل ولا التخزين، والمتصفح
 * بينتقل للنظام. الفورم مبني بـ DOM APIs ومتشال بعد الإرسال.
 */
export function postToSystem(action: string, code: string, doc: Document = document): void {
  const form = doc.createElement('form')
  form.method = 'post'
  form.action = action
  form.hidden = true
  const input = doc.createElement('input')
  input.type = 'hidden'
  input.name = 'code'
  input.value = code
  form.append(input)
  doc.body.append(form)
  form.submit()
  form.remove()
}
