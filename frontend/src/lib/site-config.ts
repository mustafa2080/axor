// إعدادات الموقع وقت الـ build (ADR-0055). عنوان الموقع الحقيقي لسه مش معروف، فكل حاجة محتاجاه (canonical،
// og:url، صورة المشاركة، sitemap، JSON-LD) بتتبني منه لو اتحدد، وبتتشال لو لأ. والفهرسة مفتاح واحد.
//
//   VITE_SITE_ORIGIN=https://axor.example     عنوان الموقع، https ومن غير مسار.
//   VITE_SITE_INDEXING=on                     يسمح لمحركات البحث تفهرس الصفحات العامة.
//
// الافتراضي: الفهرسة مقفولة. بتتفتح بس لو الاتنين متحددين مع بعض، عشان نسخة تجريبية (staging) ما تتفهرسش بالغلط.
// صفحات التطبيق (`/app`) و404 دايماً noindex مهما كان الإعداد.

export interface SiteConfig {
  /** `https://host` من غير شرطة في الآخر، أو null لو مش متحدد أو شكله غلط. */
  origin: string | null
  /** true = الصفحات العامة `index,follow`. محتاج origin. */
  indexing: boolean
}

/** عنوان الموقع لو صالح: https، اسم نطاق، من غير مسار ولا استعلام ولا بيانات دخول. وإلا null. */
export function parseSiteOrigin(value: string | undefined): string | null {
  if (value === undefined || value.trim() === '') return null
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') return null
  if ((url.pathname !== '/' && url.pathname !== '') || url.search !== '' || url.hash !== '') return null
  return url.origin
}

export function readSiteConfig(env: { VITE_SITE_ORIGIN?: string | undefined; VITE_SITE_INDEXING?: string | undefined }): SiteConfig {
  const origin = parseSiteOrigin(env.VITE_SITE_ORIGIN)
  return { origin, indexing: origin !== null && env.VITE_SITE_INDEXING === 'on' }
}

/** إعدادات الـ build الحالي. */
export const SITE_CONFIG: SiteConfig = readSiteConfig({
  VITE_SITE_ORIGIN: import.meta.env.VITE_SITE_ORIGIN as string | undefined,
  VITE_SITE_INDEXING: import.meta.env.VITE_SITE_INDEXING as string | undefined,
})
