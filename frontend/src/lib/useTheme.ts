import { useSyncExternalStore } from 'react'
import { DEFAULT_THEME, THEME_COLOR, THEME_STORAGE_KEY, nextTheme, parseStoredTheme, resolveTheme } from './theme.ts'
import type { Theme } from './theme.ts'

// الوضع الحالي محفوظ على <html data-theme> (theme-init.js بيضبطه قبل أول رسم). المكوّنات بتقراه من هنا،
// فأي زرار تبديل في أي مكان بيحدّث الباقي.

const listeners = new Set<() => void>()

function current(): Theme {
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : DEFAULT_THEME
}

function apply(theme: Theme): void {
  document.documentElement.setAttribute('data-theme', theme)
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content = THEME_COLOR[theme]
  }
  for (const notify of listeners) notify()
}

/** التبديل بيخزّن اختيار المستخدم الصريح؛ لو التخزين ممنوع الوضع بيتغيّر للجلسة دي بس. */
export function toggleTheme(): void {
  const theme = nextTheme(current())
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // التخزين ممنوع (وضع خصوصية مثلاً): التغيير للجلسة بس.
  }
  apply(theme)
}

/** الاختيار المخزّن (أو الداكن لو مفيش أو التخزين ممنوع). */
function storedTheme(): Theme {
  try {
    return resolveTheme(parseStoredTheme(localStorage.getItem(THEME_STORAGE_KEY)))
  } catch {
    return DEFAULT_THEME
  }
}

/**
 * الصفحات العامة وصفحات الحساب (دخول، تسجيل، روابط البريد) داكنة دايماً (ADR-0057): طول ما إطارها معروض
 * الوضع داكن من غير ما الاختيار المخزّن يتغيّر، وأول ما الإطار يتشال (المستخدم دخل لوحته) الاختيار المخزّن
 * بيرجع يتطبّق، فاللي مختار الفاتح بيلاقي لوحته فاتحة. بيرجّع دالة الإلغاء (لـ `useLayoutEffect`).
 */
export function lockDarkTheme(): () => void {
  if (current() !== 'dark') apply('dark')
  return () => {
    const theme = storedTheme()
    if (current() !== theme) apply(theme)
  }
}

// إعداد الجهاز ما بيغيّرش الوضع (ADR-0057): الداكن هو الأساس، والتغيير بييجي من زرار التبديل بس.
function subscribe(notify: () => void): () => void {
  listeners.add(notify)
  return () => {
    listeners.delete(notify)
  }
}

export function useTheme(): { theme: Theme; toggle: () => void } {
  const theme = useSyncExternalStore(subscribe, current, () => DEFAULT_THEME)
  return { theme, toggle: toggleTheme }
}
