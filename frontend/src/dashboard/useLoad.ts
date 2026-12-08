import { useCallback, useEffect, useRef, useState } from 'react'
import { errorMessage } from '../lib/labels.ts'

export type LoadState<T> = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: T }

interface Slot<T> {
  key: string
  state: LoadState<T>
}

/**
 * قراءة واحدة بحالاتها (تحميل، خطأ، جاهز). `key` بيعرّف الطلب: لما يتغيّر بنحمّل من جديد، ورد طلب قديم
 * ما بيكتبش فوق الجديد. `reload` بيعيد القراءة من غير ما يمسح المعروض (بعد عملية كتابة)، و`retry` بيرجّع
 * لحالة التحميل (زرار «إعادة المحاولة»).
 */
export function useLoad<T>(key: string, load: () => Promise<T>): { state: LoadState<T>; reload: () => Promise<void>; retry: () => void; refreshing: boolean } {
  const [slot, setSlot] = useState<Slot<T>>({ key, state: { status: 'loading' } })
  const [refreshing, setRefreshing] = useState(false)
  const latest = useRef(0)
  const loader = useRef(load)
  useEffect(() => {
    loader.current = load
  })

  const fetchState = useCallback(async (): Promise<LoadState<T>> => {
    try {
      return { status: 'ready', data: await loader.current() }
    } catch (error) {
      return { status: 'error', message: errorMessage(error) }
    }
  }, [])

  useEffect(() => {
    const ticket = (latest.current += 1)
    void fetchState().then((next) => {
      if (latest.current === ticket) setSlot({ key, state: next })
    })
    return () => {
      latest.current += 1
    }
  }, [key, fetchState])

  const again = useCallback(
    async (quiet: boolean) => {
      const ticket = (latest.current += 1)
      if (quiet) setRefreshing(true)
      else setSlot({ key, state: { status: 'loading' } })
      const next = await fetchState()
      if (latest.current !== ticket) return
      setSlot({ key, state: next })
      setRefreshing(false)
    },
    [key, fetchState],
  )

  // مفتاح جديد = تحميل من أول، من غير ما نعرض بيانات المفتاح القديم لحظة.
  const state: LoadState<T> = slot.key === key ? slot.state : { status: 'loading' }
  const reload = useCallback(() => again(true), [again])
  const retry = useCallback(() => void again(false), [again])
  return { state, reload, retry, refreshing }
}
