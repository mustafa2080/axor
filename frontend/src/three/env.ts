import { pickTier } from './quality.ts'
import type { Tier } from './quality.ts'

// قراية حالة الجهاز من المتصفح (الجزء اللي مش نقي). `?3d=off` في العنوان بيقفل الـ 3D (للزائر وللاختبارات).

export function hasWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas')
    return (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) !== null
  } catch {
    return false
  }
}

export function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function detectTier(): Tier {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } }
  return pickTier({
    webgl: hasWebGL(),
    saveData: nav.connection?.saveData === true,
    cores: typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : undefined,
    memory: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : undefined,
    width: window.innerWidth,
    off: new URLSearchParams(window.location.search).get('3d') === 'off',
  })
}

/** حالة المشهد اللي بتتكتب على العنصر (`data-3d`) والـ CSS والاختبارات بيقروها. */
export type SceneStatus = 'off' | 'loading' | 'live' | 'static' | 'failed'

/**
 * بيستنى الصفحة تخلص تحميل (الصور اللي فوق الطيّة) والمتصفح يفضى قبل ما كود الـ 3D التقيل يتحمّل، عشان
 * ما يزاحمش أول رسم ولا الـ LCP.
 */
export function whenPageIdle(): Promise<void> {
  return new Promise<void>((resolve) => {
    const idle = () => (typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(() => resolve(), { timeout: 1500 }) : window.setTimeout(resolve, 300))
    if (document.readyState === 'complete') idle()
    else window.addEventListener('load', idle, { once: true })
  })
}

/** بيسيب المتصفح يرسم إطار ويرد على الزائر بين خطوتين تقال (تقسيم الشغل الطويل). */
export function nextFrame(): Promise<void> {
  return new Promise<void>((resolve) => {
    requestAnimationFrame(() => window.setTimeout(resolve, 0))
  })
}
