import { useCallback, useEffect, useRef, useState } from 'react'
import { errorMessage } from '../lib/labels.ts'

export type LoadState<T> = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: T }

interface Slot<T> {
  key: string
  state: LoadState<T>
}

/** كام قراءة سابقة بتفضل في الذاكرة لكل شاشة. الأقدم بيتشال. */
const REMEMBERED = 20

/**
 * قراءة واحدة بحالاتها (تحميل، خطأ، جاهز). `key` بيعرّف الطلب: لما يتغيّر بنحمّل من جديد، ورد طلب قديم
 * ما بيكتبش فوق الجديد. `reload` بيعيد القراءة من غير ما يمسح المعروض (بعد عملية كتابة)، و`retry` بيرجّع
 * لحالة التحميل (زرار «إعادة المحاولة»). `reload(true)` = تحديث محدش طلبه: لو فشل، المعروض بيفضل زي ما هو
 * (واللي بيتكتب جواه ما بيضيعش).
 *
 * الرجوع لمفتاح اتقرا قبل كده (صفحة سابقة، فلتر اتشال) بيعرض نسخته فوراً ويحدّثها من الخادم في الخلفية
 * (`refreshing`). النسخ دي عايشة مع الشاشة المفتوحة بس، وبتتنسي كلها مع `reload`: الكتابة ممكن تكون غيّرت أي صفحة.
 */
export function useLoad<T>(key: string, load: () => Promise<T>): { state: LoadState<T>; reload: (quiet?: boolean) => Promise<void>; retry: () => void; refreshing: boolean } {
  const [slot, setSlot] = useState<Slot<T>>({ key, state: { status: 'loading' } })
  const [seen, setSeen] = useState<ReadonlyMap<string, T>>(new Map())
  const [refreshing, setRefreshing] = useState(false)
  const latest = useRef(0)
  // الطلب المفتوح دلوقتي. `reload` ممكن تتنده بعد ما الفلتر اتغيّر (رد عملية كتابة اتأخر)، فبتقرا من هنا
  // المفتاح والقراءة مع بعض، مش من وقت الضغطة.
  const current = useRef({ key, load })
  useEffect(() => {
    current.current = { key, load }
  })

  const read = useCallback(async (forget: boolean, quiet = false) => {
    const ticket = (latest.current += 1)
    const { key, load } = current.current
    let state: LoadState<T>
    try {
      state = { status: 'ready', data: await load() }
    } catch (error) {
      state = { status: 'error', message: errorMessage(error) }
    }
    if (latest.current !== ticket) return
    setRefreshing(false)
    // الفشل الصامت بس لو فيه حاجة معروضة. لو التحديث جه والشاشة لسه بتحمّل، هو اللي حل محل القراءة الأولى،
    // فالخطأ لازم يظهر: من غير كده الشاشة كانت بتفضل «جاري التحميل» للأبد.
    const failedQuietly = quiet && state.status === 'error'
    setSlot((shown) => (failedQuietly && shown.key === key && shown.state.status === 'ready' ? shown : { key, state }))
    if (failedQuietly) return
    setSeen((before) => {
      const kept = [...(forget ? [] : before)].filter(([name]) => name !== key)
      return new Map(state.status === 'ready' ? [...kept, [key, state.data] as const].slice(-REMEMBERED) : kept)
    })
  }, [])

  useEffect(() => {
    void read(false)
    return () => {
      latest.current += 1
    }
  }, [read, key])

  const reload = useCallback((quiet = false) => {
    setRefreshing(true)
    return read(true, quiet)
  }, [read])
  const retry = useCallback(() => {
    setSlot({ key: current.current.key, state: { status: 'loading' } })
    void read(true)
  }, [read])

  // مفتاح جديد = تحميل من أول، من غير ما نعرض بيانات مفتاح تاني لحظة.
  const remembered = slot.key === key ? undefined : seen.get(key)
  const state: LoadState<T> = slot.key === key ? slot.state : remembered === undefined ? { status: 'loading' } : { status: 'ready', data: remembered }
  return { state, reload, retry, refreshing: refreshing || remembered !== undefined }
}
