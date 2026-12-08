import { useEffect, useRef } from 'react'

/** مهلة قبل تحميل كود الشبكة لو المتصفح مفيهوش requestIdleCallback. */
const IDLE_FALLBACK_MS = 600

/**
 * شبكة الهيرو (ADR-0057، المرجع قسم 5): `canvas` زينة (`aria-hidden`) مقاسه من الـ CSS، فوجوده في الـ HTML
 * الجاهز ما بيزحزحش حاجة. كود الرسم بيتحمّل بـ dynamic import بعد أول رسم ووقت ما المتصفح يفضى، فمش في
 * الحزمة الأساسية؛ ولو التحميل فشل الهيرو بيفضل زي ما هو من غير شبكة.
 */
export function NetworkCanvas({ className }: { className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const element = canvas.current
    if (element === null) return
    let stop: (() => void) | null = null
    let cancelled = false
    const load = () => {
      void import('./network-canvas.ts').then(
        (module) => {
          if (!cancelled) stop = module.startNetwork(element)
        },
        () => {},
      )
    }
    const idle = typeof window.requestIdleCallback === 'function'
    const handle = idle ? window.requestIdleCallback(load, { timeout: 2000 }) : window.setTimeout(load, IDLE_FALLBACK_MS)
    return () => {
      cancelled = true
      if (idle) window.cancelIdleCallback(handle)
      else window.clearTimeout(handle)
      stop?.()
    }
  }, [])
  return <canvas ref={canvas} className={className === undefined ? 'network-canvas' : `network-canvas ${className}`} aria-hidden="true" />
}
