import { useCallback, useEffect, useRef, useState } from 'react'
import type { WorldKey } from '../../lib/world-content.ts'
import { EMPTY_MEMORY, GUIDE_STORAGE_KEY, guideReducer, initialGuide, parseMemory, remember, serializeMemory } from './guide-state.ts'
import type { GuideAction, GuideMemory, GuideState } from './guide-state.ts'

// حالة المرشد لصفحة عالم: بتتقرا من sessionStorage بعد التحميل وبتتحفظ مع كل تغيير.

function readMemory(): GuideMemory {
  try {
    return parseMemory(window.sessionStorage.getItem(GUIDE_STORAGE_KEY))
  } catch {
    return EMPTY_MEMORY
  }
}

function writeMemory(memory: GuideMemory): void {
  try {
    window.sessionStorage.setItem(GUIDE_STORAGE_KEY, serializeMemory(memory))
  } catch {
    // التخزين مش متاح (وضع خاص مثلاً): المرشد بيشتغل من غير حفظ.
  }
}

export interface GuideControl {
  /** null قبل ما الصفحة تتحمّل في المتصفح. */
  state: GuideState | null
  dispatch: (action: GuideAction) => void
  /** آخر تغيير كان بفعل الزائر (مش فتح الصفحة): ساعتها بس المرشد بينزّل للقسم. */
  acted: boolean
}

export function useGuide(world: WorldKey, count: number): GuideControl {
  const [state, setState] = useState<GuideState | null>(null)
  const [acted, setActed] = useState(false)
  const memory = useRef<GuideMemory>(EMPTY_MEMORY)

  useEffect(() => {
    memory.current = readMemory()
    setState(initialGuide(world, memory.current, count))
    setActed(false)
  }, [world, count])

  const dispatch = useCallback(
    (action: GuideAction) => {
      setActed(true)
      setState((previous) => {
        if (previous === null) return previous
        const next = guideReducer(previous, action, count)
        memory.current = remember(memory.current, world, next)
        writeMemory(memory.current)
        return next
      })
    },
    [world, count],
  )
  return { state, dispatch, acted }
}

