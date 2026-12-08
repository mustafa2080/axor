import { useSyncExternalStore } from 'react'
import { matchMarketingPath, pathOf } from './site-routes.ts'

// عنوان الصفحة الحالية (`المسار?الاستعلام`) للصفحات العامة (ADR-0055). في المتصفح بيتابع زر الرجوع والتنقل
// من غير إعادة تحميل (`navigate`). وقت بناء الـ HTML (prerender) مفيش `window`، فالعنوان بيتحدد بـ
// `setServerLocation` قبل الرسم.

const NAVIGATE_EVENT = 'axor:navigate'

let serverLocation: string | null = null

/** للـ prerender وللاختبارات: العنوان اللي الصفحة هتترسم عليه من غير متصفح. null بيرجّع للمتصفح. */
export function setServerLocation(url: string | null): void {
  serverLocation = url
}

function subscribe(notify: () => void): () => void {
  window.addEventListener('popstate', notify)
  window.addEventListener(NAVIGATE_EVENT, notify)
  return () => {
    window.removeEventListener('popstate', notify)
    window.removeEventListener(NAVIGATE_EVENT, notify)
  }
}

const browserLocation = () => window.location.pathname + window.location.search
// وقت الـ hydration لازم نفس العنوان اللي الـ HTML اتبنى عليه: المسار من غير الاستعلام (الـ HTML الجاهز واحد
// للصفحة مهما كانت الفلاتر). بعد الـ hydration React بيعيد الرسم بالعنوان الكامل، فالفلاتر (`?view=cards`) بتتطبق.
const initialLocation = () => serverLocation ?? (typeof window === 'undefined' ? '/' : window.location.pathname)

/** `المسار?الاستعلام` للصفحة الحالية، وبيتحدّث مع كل تنقل. */
export function useSiteLocation(): string {
  return useSyncExternalStore(subscribe, browserLocation, initialLocation)
}

/**
 * تنقل لصفحة عامة من غير إعادة تحميل. لو المسار اتغيّر الصفحة بتطلع لأولها والتركيز بيروح للمحتوى (زي
 * تحميل صفحة جديدة)؛ لو الاستعلام بس اللي اتغيّر (فلتر نظام أو نشاط) مكان القراءة بيفضل زي ما هو.
 */
export function navigate(url: string): void {
  const before = window.location.pathname
  window.history.pushState(null, '', url)
  window.dispatchEvent(new Event(NAVIGATE_EVENT))
  if (window.location.pathname === before) return
  window.scrollTo(0, 0)
  const main = document.querySelector('main')
  if (main !== null) {
    main.setAttribute('tabindex', '-1')
    main.focus({ preventScroll: true })
  }
}

/** الحد الأدنى من حدث الضغط اللي `internalTarget` محتاجه (عشان يتختبر من غير DOM). */
export interface LinkClick {
  button: number
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
  defaultPrevented: boolean
}

/** الحد الأدنى من الرابط. */
export interface LinkTarget {
  origin: string
  pathname: string
  search: string
  hash: string
  target: string
  hasDownload: boolean
}

/**
 * العنوان اللي الضغطة دي تتنقل له من غير إعادة تحميل، أو null لو المتصفح هو اللي يتصرف: ضغطة بزرار تاني أو
 * مع Ctrl/Shift (تبويب جديد)، رابط لموقع تاني أو لتبويب تاني أو تنزيل، رابط للتطبيق (`/app#/login`) أو لأي
 * مسار مش صفحة تسويقية، أو رابط فيه `#` (المتصفح بينزل للجزء ده بنفسه).
 */
export function internalTarget(click: LinkClick, link: LinkTarget, origin: string): string | null {
  if (click.defaultPrevented || click.button !== 0 || click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return null
  if (link.origin !== origin || link.hasDownload || (link.target !== '' && link.target !== '_self')) return null
  if (link.hash !== '' || matchMarketingPath(pathOf(link.pathname)) === null) return null
  return link.pathname + link.search
}

/** بيشغّل التنقل من غير إعادة تحميل لكل روابط الصفحات العامة. بيرجّع دالة الإلغاء. */
export function interceptLinks(): () => void {
  const onClick = (event: MouseEvent) => {
    const anchor = event.target instanceof Element ? event.target.closest('a') : null
    if (anchor === null || !anchor.hasAttribute('href')) return
    const url = internalTarget(
      event,
      { origin: anchor.origin, pathname: anchor.pathname, search: anchor.search, hash: anchor.hash, target: anchor.target, hasDownload: anchor.hasAttribute('download') },
      window.location.origin,
    )
    if (url === null) return
    event.preventDefault()
    if (url !== browserLocation()) navigate(url)
  }
  document.addEventListener('click', onClick)
  return () => document.removeEventListener('click', onClick)
}
