// ميل الكروت 3D مع الماوس (ADR-0067، الشكل في depth.css). مستمع واحد على المستند لكل الكروت، فالكروت اللي بتيجي بعدين
// (كتالوج، صفحة تانية) بتشتغل من غير أي تسجيل. القيم بتتكتب بـ CSSOM (`style.setProperty`)، والـ CSP بتسمح بده.
// الجدول والنموذج عمرهم ما بيميلوا: القايمة تحت للكروت بس.

/** الكروت اللي بتميل. أي كارت فيه حقل كتابة عليه تركيز بيفضل ثابت. */
export const TILT_SELECTOR = '.panel-holo, .web-plan, .web-system-fact, .info-card, .world-item, .world-point-card, .world-room, .kpi-grid > *'

/** أقصى ميل بالدرجات. الكارت العريض بيميل أقل، عشان حافته ما تتحركش أكتر من حافة الصغير. */
export const MAX_TILT = 7
const FULL_TILT_WIDTH = 320

export interface Tilt {
  rotateX: number
  rotateY: number
  /** مكان الضي على الكارت من 0 لـ 1. */
  x: number
  y: number
}

/** ميل الكارت لنقطة الماوس. مقاس صفر أو قيمة غير صالحة = من غير ميل. */
export function tiltOf(rect: { left: number; top: number; width: number; height: number }, clientX: number, clientY: number): Tilt {
  const x = (clientX - rect.left) / rect.width
  const y = (clientY - rect.top) / rect.height
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { rotateX: 0, rotateY: 0, x: 0.5, y: 0.5 }
  const px = Math.min(1, Math.max(0, x))
  const py = Math.min(1, Math.max(0, y))
  const max = MAX_TILT * Math.min(1, FULL_TILT_WIDTH / rect.width)
  return { rotateX: (0.5 - py) * 2 * max, rotateY: (px - 0.5) * 2 * max, x: px, y: py }
}

function apply(card: HTMLElement, tilt: Tilt): void {
  card.style.setProperty('--tilt-x', `${tilt.rotateX.toFixed(2)}deg`)
  card.style.setProperty('--tilt-y', `${tilt.rotateY.toFixed(2)}deg`)
  // الضي صورة خلفية أكبر من الكارت مرتين، فمكانها معكوس (`background-position`).
  card.style.setProperty('--sheen-x', `${((1 - tilt.x) * 100).toFixed(1)}%`)
  card.style.setProperty('--sheen-y', `${((1 - tilt.y) * 100).toFixed(1)}%`)
}

/** بيشغّل الميل للصفحة كلها وبيرجّع دالة الوقف. باللمس أو مع «تقليل الحركة» ما بيعملش حاجة. */
export function initTilt(): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {}
  let card: HTMLElement | null = null
  let frame = 0
  let point = { x: 0, y: 0 }

  const rest = () => {
    cancelAnimationFrame(frame)
    frame = 0
    card?.setAttribute('data-tilt', 'rest')
    card = null
  }
  const draw = () => {
    frame = 0
    if (card !== null) apply(card, tiltOf(card.getBoundingClientRect(), point.x, point.y))
  }
  const onMove = (event: PointerEvent) => {
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>(TILT_SELECTOR) : null
    const typing = target !== null && target.contains(document.activeElement) && document.activeElement?.matches('input, select, textarea') === true
    const next = typing ? null : target
    if (next !== card) {
      rest()
      card = next
      card?.setAttribute('data-tilt', 'on')
    }
    point = { x: event.clientX, y: event.clientY }
    if (card !== null && frame === 0) frame = requestAnimationFrame(draw)
  }

  document.addEventListener('pointermove', onMove, { passive: true })
  document.documentElement.addEventListener('pointerleave', rest)
  return () => {
    rest()
    document.removeEventListener('pointermove', onMove)
    document.documentElement.removeEventListener('pointerleave', rest)
  }
}
