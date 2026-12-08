
// بيانات الموقع اللي لازم تتحدد من المدير ومينفعش تتألف. لحد ما تتحدد الصفحة بتقول الحقيقة (مش متاح).

/**
 * إيميل التواصل الرسمي. `null` = لسه ما اتحددش، وصفحة «تواصل معنا» بتقول كده بدل ما تعرض عنوان مخترع.
 * لما المدير يحدده: حط العنوان هنا بس، والصفحة بتعرضه كرابط `mailto:` بعد ما تتأكد إن شكله صالح.
 */
export const CONTACT_EMAIL: string | null = null

const EMAIL = /^[^\s@<>"'()[\]\\,;:]+@[^\s@<>"'()[\]\\,;:]+\.[A-Za-z]{2,}$/

/** نطاقات محجوزة للأمثلة والاختبار (RFC 2606 / 6761): عنوان عليها عمره ما يوصل لحد. */
const PLACEHOLDER_DOMAIN = /(^|\.)(example|test|invalid|localhost)$|(^|\.)example\.(com|net|org)$/i

/** العنوان ده مثال مش بريد حقيقي؟ (`support@axor.example` مثلاً). صفحة التواصل بتتعامل معاه كأنه مش موجود. */
export function isPlaceholderEmail(email: string | null): boolean {
  if (email === null) return false
  const at = email.lastIndexOf('@')
  return at >= 0 && PLACEHOLDER_DOMAIN.test(email.slice(at + 1).trim())
}

/** رابط `mailto:` لو العنوان صالح، وإلا null (عنوان غلط ما يتحولش لرابط). */
export function contactHref(email: string | null): string | null {
  if (email === null || !EMAIL.test(email) || email.length > 254) return null
  return `mailto:${email}`
}
