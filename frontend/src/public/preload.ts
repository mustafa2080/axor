import type { PublicPlan, PublicProduct } from '../api/company.ts'
import type { PageKey } from '../lib/page-content.ts'

// بيانات الصفحات العامة اللي الـ HTML الجاهز اتبنى بيها (ADR-0055). وقت الـ build سكربت الـ prerender بيجيبها من
// الـ API (لو `PRERENDER_API_ORIGIN` متحدد) ويرسم الصفحة بيها ويكتبها جوه الصفحة كـ JSON؛ في المتصفح بتتقرا
// قبل الـ hydration فأول رسم يطابق الـ HTML بالظبط. بعدها كل hook بيجيب النسخة الحالية من الـ API ويحدّث هنا،
// فالتنقل بين الصفحات العامة بيعرض آخر نسخة معروفة فوراً بدل هيكل التحميل. من غير بيانات (build من غير API،
// أو التطبيق نفسه) كل حاجة بتشتغل زي الأول: تحميل ثم عرض.

export interface CatalogSnapshot {
  products: PublicProduct[]
  plansByProduct: Record<string, PublicPlan[]>
}

export interface Preload {
  catalog?: CatalogSnapshot
  /** `content` زي ما الخادم رجّعه من `/site/home` (unknown: بيعدّي على `readHomeContent`). */
  home?: { content: unknown }
  /** `content` زي ما الخادم رجّعه من `/site/pages/<key>`؛ null = الصفحة ما اتنشرتش. */
  pages?: Partial<Record<PageKey, { content: unknown }>>
  /** نصوص الموقع المتعدّلة واللوجو (ADR-0061)، زي ما الخادم رجّعهم من `/site/pages/texts`. */
  texts?: { content: unknown }
}

let current: Preload = {}
const listeners = new Set<() => void>()

function changed(): void {
  for (const notify of listeners) notify()
}

export function getPreload(): Readonly<Preload> {
  return current
}

/** بيبدّل البيانات كلها (قبل الـ hydration، وقبل رسم كل صفحة في الـ prerender، وفي الاختبارات). */
export function setPreload(preload: Preload): void {
  current = preload
  changed()
}

export function rememberCatalog(catalog: CatalogSnapshot): void {
  current = { ...current, catalog }
  changed()
}

export function rememberHome(content: unknown): void {
  current = { ...current, home: { content } }
  changed()
}

export function rememberPage(key: PageKey, content: unknown): void {
  current = { ...current, pages: { ...current.pages, [key]: { content } } }
  changed()
}

export function rememberTexts(content: unknown): void {
  current = { ...current, texts: { content } }
  changed()
}

/** id عنصر الـ JSON جوه الصفحة. بلوك بيانات (`type="application/json"`)، مش كود: المتصفح ما بينفّذوش. */
export const PRELOAD_ELEMENT_ID = 'axor-preload'

/** بيقرا بيانات الصفحة من الـ HTML. أي شكل غريب = من غير بيانات (والصفحة بتحمّل من الـ API زي العادة). */
export function readPreloadElement(doc: Pick<Document, 'getElementById'>): Preload | null {
  const text = doc.getElementById(PRELOAD_ELEMENT_ID)?.textContent
  if (text === undefined || text === null || text === '') return null
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Preload) : null
  } catch {
    return null
  }
}


/** للي عايز يعرف لما البيانات المعروفة تتغيّر (عنوان الصفحة بيتبني منها). */
export function subscribePreload(notify: () => void): () => void {
  listeners.add(notify)
  return () => listeners.delete(notify)
}
