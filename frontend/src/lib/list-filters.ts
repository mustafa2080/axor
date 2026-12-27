// فلاتر القوائم في رابط الصفحة (ADR-0068): `#/audit?action=tenant.suspended&from=2026-12-01`. الرابط نفسه بيرجّع نفس
// القائمة بعد التحديث أو لما يتبعت لزميل. القيمة اللي مش مفهومة بتتشال هنا، والخادم بيتحقق تاني.
import { hashPath } from './routes.ts'
import { searchQuery } from './list-tools.ts'

type Parse<T extends string = string> = (raw: string) => T | null
export type FilterSpec = Readonly<Record<string, Parse>>
export type FilterValues<S extends FilterSpec> = { [K in keyof S]: ReturnType<S[K]> }

export const byText: Parse = searchQuery
export const byOption =
  <T extends string>(options: readonly T[]): Parse<T> =>
  (raw) =>
    options.find((option) => option === raw) ?? null
export const byCode: Parse = (raw) => (/^[a-z0-9][a-z0-9_.-]{0,99}$/i.test(raw) ? raw : null)
export const byId: Parse = (raw) => (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(raw) ? raw.toLowerCase() : null)
/** يوم حقيقي بصيغة YYYY-MM-DD. السنين الأقل من 2000 هي سنة لسه بتتكتب (0002، 0020، 0202). */
export const byDay: Parse = (raw) => {
  if (!/^2[01]\d{2}-\d{2}-\d{2}$/.test(raw)) return null
  const at = new Date(`${raw}T00:00:00Z`)
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === raw ? raw : null
}

export function readFilters<S extends FilterSpec>(hash: string, spec: S): FilterValues<S> {
  const at = hash.indexOf('?')
  const query = new URLSearchParams(at < 0 ? '' : hash.slice(at + 1))
  return Object.fromEntries(Object.entries(spec).map(([name, parse]) => [name, parse(query.get(name) ?? '')])) as FilterValues<S>
}

/** رابط الصفحة بالقيم دي. الفاضي ما بيتكتبش. */
export function filtersHref(hash: string, values: Readonly<Record<string, string | null>>): string {
  const query = new URLSearchParams()
  for (const [name, value] of Object.entries(values)) if (value !== null) query.set(name, value)
  const text = query.toString()
  return text === '' ? hashPath(hash) : `${hashPath(hash)}?${text}`
}

/** مدى الأيام: لو طرف عدّى التاني، التاني بيتحرك معاه، فالمدى ما بيبقاش مقلوب أبداً. */
export function dayRange(current: { from: string | null; to: string | null }, patch: { from?: string | null; to?: string | null }): { from: string | null; to: string | null } {
  const next = { ...current, ...patch }
  if (next.from === null || next.to === null || next.from <= next.to) return next
  return patch.from === undefined ? { from: next.to, to: next.to } : { from: next.from, to: next.from }
}
