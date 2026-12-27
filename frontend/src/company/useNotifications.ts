import { useCallback, useEffect, useState } from 'react'
import { getNotifications, markNotificationsSeen } from '../api/support.ts'
import type { CompanyNotification } from '../api/support.ts'

export interface Notifications {
  items: readonly CompanyNotification[]
  unread: number
  markSeen: () => void
}

/**
 * إشعارات المستخدم: بتتقري عند كل تنقل (`trigger`) ولما يرجع للتبويب، من غير مؤقّت بيسأل الخادم على طول. فشل
 * القراءة ما بيظهرش خطأ: الجرس بيفضل على آخر حاجة عرفها.
 */
export function useNotifications(trigger: string): Notifications {
  const [state, setState] = useState<{ items: readonly CompanyNotification[]; unread: number }>({ items: [], unread: 0 })
  useEffect(() => {
    let active = true
    const read = () => {
      getNotifications().then(
        (next) => active && setState(next),
        () => undefined,
      )
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') read()
    }
    read()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      active = false
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [trigger])
  // المقروء لحد أحدث إشعار اتعرض، مش لحد دلوقتي: إعلان اتنشر بعد ما القايمة اتقرت لسه محدش شافه.
  const until = state.items[0]?.at
  const markSeen = useCallback(() => {
    if (until === undefined) return
    markNotificationsSeen(until).then(
      () => setState((current) => ({ ...current, unread: current.items.filter((item) => item.unread && item.at > until).length })),
      () => undefined,
    )
  }, [until])
  return { ...state, markSeen }
}
