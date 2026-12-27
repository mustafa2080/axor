import { useState } from 'react'

/** التنقل بالمؤشر: كومة مؤشرات، آخر عنصر هو الصفحة المعروضة (null = أول صفحة). `key` جديد (فلاتر اتغيّرت) = أول صفحة. */
export function useCursorTrail(key = '') {
  const [stack, setStack] = useState<{ key: string; cursors: (string | null)[] }>({ key, cursors: [null] })
  const cursors = stack.key === key ? stack.cursors : [null]
  const go = (next: (string | null)[]) => setStack({ key, cursors: next })
  return {
    cursor: cursors.at(-1) ?? null,
    isFirst: cursors.length === 1,
    /** كام صفحة قبل المعروضة. كلهم كاملين، فرقم أول صف = العدد ده في حجم الصفحة + 1. */
    before: cursors.length - 1,
    reset: () => go([null]),
    previous: cursors.length > 1 ? () => go(cursors.slice(0, -1)) : undefined,
    next: (cursor: string | null) => (cursor === null ? undefined : () => go([...cursors, cursor])),
  }
}
