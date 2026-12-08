// أي ملف من dist يرد على أي مسار (ADR-0055). نفس القواعد المكتوبة في مثال nginx
// (infra/deployment/nginx.conf.example)، ومستخدمة في خادم الرحلات (e2e/server.mts) وفي فحص الصفحات
// (scripts/visual-check.mjs)، عشان الاختبارات تشوف نفس اللي الإنتاج بيعمله: مسار مش معروف = 404 حقيقي.
// دالة نقية: `exists` بتقول هل الملف موجود جوه dist.

export type StaticAnswer =
  /** ملف يتبعت بالحالة دي (200، أو 404 مع صفحة الـ 404 المصممة). */
  | { kind: 'file'; file: string; status: 200 | 404 }
  /** تحويل دائم للشكل الأساسي للعنوان (من غير شرطة في الآخر). */
  | { kind: 'redirect'; location: string }

const SYSTEM_PAGE = /^\/systems\/[a-z0-9][a-z0-9_-]{0,49}$/

/**
 * `pathname` من غير استعلام، وبادئ بـ `/`. الترتيب: الملف نفسه (assets، صور، robots.txt)، ثم صفحة بنفس
 * الاسم (`/plans` ← `plans.html`، `/app` ← `app.html`)، ثم الهيكل العام لصفحة نظام مالهاش HTML جاهز، وغير
 * كده 404. `/plans/` بيتحوّل لـ `/plans`. ملفات الصفحات نفسها (`/plans.html`، `/_system`) مش عناوين: 404.
 */
export function resolveStatic(pathname: string, exists: (file: string) => boolean): StaticAnswer {
  const missing: StaticAnswer = { kind: 'file', file: '404.html', status: 404 }
  if (!pathname.startsWith('/') || pathname.includes('..') || pathname.includes('\\') || pathname.includes('//')) return missing
  if (pathname === '/') return { kind: 'file', file: 'index.html', status: 200 }
  if (pathname.endsWith('/')) return { kind: 'redirect', location: pathname.replace(/\/+$/, '') }
  const relative = pathname.slice(1)
  if (relative.endsWith('.html') || relative.startsWith('_') || relative === 'index' || relative === '404') return missing
  if (exists(relative)) return { kind: 'file', file: relative, status: 200 }
  if (exists(`${relative}.html`)) return { kind: 'file', file: `${relative}.html`, status: 200 }
  if (SYSTEM_PAGE.test(pathname) && exists('_system.html')) return { kind: 'file', file: '_system.html', status: 200 }
  return missing
}
