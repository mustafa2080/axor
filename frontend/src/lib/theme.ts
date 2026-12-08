// الوضع الليلي/النهاري: دوال نقية عشان تتختبر من غير متصفح (الربط بالـ DOM في useTheme.ts).
// الداكن هو الأساس لكل زائر مهما كان إعداد جهازه (ADR-0057)؛ الاختيار الصريح للمستخدم بيتخزّن وبيغلب.

export type Theme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'axor-theme'

/** القيمة المخزّنة لو صالحة، وإلا null (أي قيمة غريبة = كأنه ما اختارش). */
export function parseStoredTheme(value: string | null): Theme | null {
  return value === 'light' || value === 'dark' ? value : null
}

export const DEFAULT_THEME: Theme = 'dark'

/** الاختيار المخزّن لو موجود، وإلا الداكن. إعداد الجهاز (فاتح/داكن) ما بيدخلش في القرار. */
export function resolveTheme(stored: Theme | null): Theme {
  return stored ?? DEFAULT_THEME
}

export function nextTheme(current: Theme): Theme {
  return current === 'dark' ? 'light' : 'dark'
}

/** لون `theme-color` (شريط المتصفح على الموبايل) لكل وضع. نفس قيم --bg في index.css (ADR-0057). */
export const THEME_COLOR: Record<Theme, string> = { light: '#f4f8fc', dark: '#010d20' }
