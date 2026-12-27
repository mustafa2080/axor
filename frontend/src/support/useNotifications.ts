import { useCallback, useEffect, useRef, useState } from 'react'
import type { NotificationsApi } from '../api/support.ts'

export interface Notifications<T> {
  items: readonly T[]
  unread: number
  markSeen: () => void
  /** بعد عملية على الشاشة غيّرت القايمة (رد على طلب). */
  refresh: () => void
}

/**
 * إشعارات المستخدم، للشركة أو لموظف المنصة: بتتقري عند كل تنقل (`trigger`) ولما يرجع للتبويب، من غير مؤقّت بيسأل
 * الخادم على طول. فشل القراءة ما بيظهرش خطأ: الجرس بيفضل على آخر حاجة عرفها. `api` لازم يكون ثابت بين الرسمات.
 */
export function useNotifications<T extends { at: string; unread: boolean }>(api: NotificationsApi<T>, trigger: string): Notifications<T> {
  const [state, setState] = useState<{ items: readonly T[]; unread: number }>({ items: [], unread: 0 })
  // آخر قراية بدأت هي اللي بتتعرض: رد قديم وصل متأخر ما يرجّعش القايمة لورا.
  const latest = useRef(0)
  const refresh = useCallback(() => {
    const mine = (latest.current += 1)
    api.read().then(
      (next) => {
        if (mine === latest.current) setState(next)
      },
      () => undefined,
    )
  }, [api])
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    refresh()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      latest.current += 1
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refresh, trigger])
  // المقروء لحد أحدث إشعار اتعرض، مش لحد دلوقتي: إعلان اتنشر بعد ما القايمة اتقرت لسه محدش شافه.
  const until = state.items[0]?.at
  const markSeen = useCallback(() => {
    if (until === undefined) return
    api.seen(until).then(
      () => setState((current) => ({ ...current, unread: current.items.filter((item) => item.unread && item.at > until).length })),
      () => undefined,
    )
  }, [api, until])
  return { ...state, markSeen, refresh }
}
