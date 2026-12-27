import { apiPage } from './client.ts'

/** صفحة من قائمة بتتقلّب بالمؤشر (keyset، ADR-0042). `nextCursor: null` = آخر صفحة. */
export interface CursorPage<T> {
  items: T[]
  nextCursor: string | null
}

/** قراءة صفحة من أي قائمة. الباراميتر الفاضي (null) ما بيتبعتش، والخادم الأقدم اللي ما بيبعتش meta = آخر صفحة. */
export async function listPage<T>(path: string, params: Readonly<Record<string, string | number | null | undefined>>): Promise<CursorPage<T>> {
  const query = new URLSearchParams()
  for (const [name, value] of Object.entries(params)) if (value !== null && value !== undefined) query.set(name, String(value))
  const page = await apiPage<T[], { nextCursor?: string | null } | undefined>(`${path}?${query.toString()}`)
  return { items: Array.isArray(page.data) ? page.data : [], nextCursor: page.meta?.nextCursor ?? null }
}
