import { useCallback, useMemo } from 'react'
import { filtersHref, readFilters } from './list-filters.ts'
import type { FilterSpec, FilterValues } from './list-filters.ts'
import { useHash } from './useRoute.ts'

/**
 * فلاتر صفحة من رابطها. `spec` ثابت برّه المكوّن. التغيير بيستبدل الرابط الحالي (من غير خطوة في زر الرجوع لكل حرف)،
 * و`key` بيعرّف القائمة: مفتاح جديد = أول صفحة وقراءة جديدة.
 */
export function useFilters<S extends FilterSpec>(spec: S) {
  const hash = useHash()
  const values = useMemo(() => readFilters(hash, spec), [hash, spec])
  const set = useCallback(
    (patch: Partial<FilterValues<S>>) => {
      const now = window.location.hash
      window.location.replace(filtersHref(now, { ...readFilters(now, spec), ...patch }))
    },
    [spec],
  )
  const clear = useCallback(() => window.location.replace(filtersHref(window.location.hash, {})), [])
  const key = filtersHref('', values)
  return { values, key, active: key !== '', set, clear }
}
