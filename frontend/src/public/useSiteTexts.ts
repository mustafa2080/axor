import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { getPublicTexts } from '../api/site.ts'
import { NO_TEXTS, applyTexts, readTexts } from '../lib/site-texts.ts'
import type { SiteTexts } from '../lib/site-texts.ts'
import { getPreload, rememberTexts, subscribePreload } from './preload.ts'

// طلب واحد لكل تحميل للصفحة، مشترك بين كل الأجزاء اللي بتستخدم النصوص (الشريط، الـ footer، الصفحة).
let requested = false

/**
 * نصوص الموقع المتعدّلة (ADR-0061). أول رسم بالنسخة المعروفة (من الـ HTML الجاهز) أو بالأصل، والحالية بتتجاب
 * وراها مرة واحدة. أي فشل = النصوص الأصلية، من غير رسالة: الزائر ما يحتاجش يعرف.
 */
export function useSiteTexts(): SiteTexts {
  const known = useSyncExternalStore(subscribePreload, () => getPreload().texts, () => getPreload().texts)
  useEffect(() => {
    if (requested) return
    requested = true
    getPublicTexts().then(
      (setting) => rememberTexts(setting.content),
      () => {
        requested = false
      },
    )
  }, [])
  return useMemo(() => (known === undefined ? NO_TEXTS : readTexts(known.content)), [known])
}

/** نصوص صفحة بعد تركيب تعديلات اللوحة على الأصل (`prefix` زي `plans`). */
export function usePageTexts<T>(prefix: string, defaults: T): T {
  const { values } = useSiteTexts()
  return useMemo(() => applyTexts(defaults, prefix, values), [defaults, prefix, values])
}
