import { uploadedImage } from './home-content.ts'

// نصوص الموقع المتعدّلة من اللوحة (ADR-0061). كل صفحة ليها نصوصها الأصلية في الكود ككائن؛ اللوحة بتحفظ بس
// النصوص اللي اتغيّرت، كـ «مسار ← نص» (`world.hub.title`)، والصفحة بتركّبها فوق الأصل وقت العرض. نص مش
// متغيّر = الأصلي، ومسار قديم مش موجود في الكود = بيتجاهل. ومعاهم لوجو الموقع (صورة من المكتبة، أو العلامة الأصلية).

export interface SiteTexts {
  values: Readonly<Record<string, string>>
  /** رابط نسخة الـ 960 من المكتبة، أو null = علامة AXOR الأصلية. */
  logo: string | null
}

export const NO_TEXTS: SiteTexts = { values: {}, logo: null }

/** النص ده كلام بيتقري (فيه حروف عربي)؟ الأكواد والمعرّفات والروابط اللاتيني مش بتتعدّل من هنا. */
export function isEditableText(value: string): boolean {
  return /[؀-ۿ]/.test(value)
}

/** أي شكل غريب من الخادم = مفيش تعديلات (الصفحة بالنصوص الأصلية). */
export function readTexts(value: unknown): SiteTexts {
  if (typeof value !== 'object' || value === null) return NO_TEXTS
  const { values, logo } = value as { values?: unknown; logo?: unknown }
  const clean: Record<string, string> = {}
  if (typeof values === 'object' && values !== null && !Array.isArray(values)) {
    for (const [path, text] of Object.entries(values)) {
      if (typeof text === 'string' && text.trim() !== '') clean[path] = text
    }
  }
  const okLogo = typeof logo === 'string' && uploadedImage(logo) !== null ? logo : null
  return { values: clean, logo: okLogo }
}

/** كل نص قابل للتعديل في كائن نصوص أصلي، بمساره. الترتيب نفس ترتيب الكائن (نفس ترتيب الصفحة تقريباً). */
export function textLeaves(defaults: unknown, prefix: string): Array<{ path: string; text: string }> {
  const out: Array<{ path: string; text: string }> = []
  const walk = (value: unknown, path: string) => {
    if (typeof value === 'string') {
      if (isEditableText(value)) out.push({ path, text: value })
    } else if (Array.isArray(value)) {
      value.forEach((item, index) => walk(item, `${path}.${index}`))
    } else if (typeof value === 'object' && value !== null) {
      for (const [key, item] of Object.entries(value)) walk(item, `${path}.${key}`)
    }
  }
  walk(defaults, prefix)
  return out
}

/** الأصل بعد تركيب التعديلات عليه. الأجزاء اللي ما اتغيّرش فيها حاجة بترجع هي نفسها (نفس المرجع). */
export function applyTexts<T>(defaults: T, prefix: string, values: Readonly<Record<string, string>>): T {
  if (!Object.keys(values).some((path) => path.startsWith(`${prefix}.`))) return defaults
  const walk = (value: unknown, path: string): unknown => {
    if (typeof value === 'string') {
      const changed = values[path]
      return changed !== undefined && isEditableText(value) ? changed : value
    }
    if (Array.isArray(value)) {
      const next = value.map((item, index) => walk(item, `${path}.${index}`))
      return next.every((item, index) => item === value[index]) ? value : next
    }
    if (typeof value === 'object' && value !== null) {
      let same = true
      const next: Record<string, unknown> = {}
      for (const [key, item] of Object.entries(value)) {
        next[key] = walk(item, `${path}.${key}`)
        if (next[key] !== item) same = false
      }
      return same ? value : next
    }
    return value
  }
  return walk(defaults, prefix) as T
}

/** للحفظ: بس النصوص اللي مختلفة عن الأصل وفيها كلام. */
export function changedTexts(
  leaves: ReadonlyArray<{ path: string; text: string }>,
  draft: Readonly<Record<string, string>>,
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const { path, text } of leaves) {
    const value = draft[path]?.trim()
    if (value !== undefined && value !== '' && value !== text) out[path] = value.replace(/\s+/g, ' ')
  }
  return out
}
