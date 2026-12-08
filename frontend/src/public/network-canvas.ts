// رسم شبكة الهيرو على canvas ثنائي الأبعاد (ADR-0057، المرجع قسم 5). الملف ده بيتحمّل بـ dynamic import بعد أول
// رسم للصفحة (مش في الحزمة الأساسية)، ومفيهوش React. الحسابات في `network-sim.ts`.
// الألوان بتتقرا وقت التشغيل من خصائص CSS (`--accent` و`--text`) على العنصر نفسه، والشفافية بـ globalAlpha،
// فمفيش لون مكتوب هنا. الحجم من الـ CSS (العنصر مطلق جوه الهيرو)، فمفيش إزاحة للتخطيط.

import { FRAME_MS, LINK_DISTANCE, PARALLAX_PX, backingSize, createNodes, frameDue, linksOf, nodeCountFor, parallaxOffset, stepNodes } from './network-sim.ts'
import type { NetNode } from './network-sim.ts'

const NODE_RADIUS = 1.6
const LINK_ALPHA = 0.34
const NODE_ALPHA = 0.8
/** نسبة اقتراب الإزاحة من هدفها في كل إطار (حركة ناعمة مع المؤشر). */
const PARALLAX_EASE = 0.06

/**
 * بيشغّل الشبكة على `canvas` ويرجّع دالة إيقاف. بيقف لما العنصر يخرج من الشاشة أو التبويب يتخفى، ومع
 * «تقليل الحركة» بيرسم إطار واحد ثابت من غير حلقة ولا متابعة للمؤشر.
 */
export function startNetwork(canvas: HTMLCanvasElement): () => void {
  const context = canvas.getContext('2d')
  if (context === null) return () => {}
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  let nodes: NetNode[] = []
  let width = 0
  let height = 0
  let ratio = 1
  let line = ''
  let dot = ''
  let frame = 0
  let last = 0
  let visible = true
  let shiftX = 0
  let shiftY = 0
  let targetX = 0
  let targetY = 0

  function measure(): void {
    const box = canvas.getBoundingClientRect()
    width = box.width
    height = box.height
    const size = backingSize(width, height, window.devicePixelRatio)
    ratio = size.ratio
    canvas.width = size.width
    canvas.height = size.height
    const style = getComputedStyle(canvas)
    line = style.getPropertyValue('--accent').trim()
    dot = style.getPropertyValue('--text').trim()
    const count = nodeCountFor(width, height)
    if (nodes.length !== count) nodes = createNodes(count, Math.random)
  }

  function draw(): void {
    if (context === null || width === 0 || height === 0 || line === '' || dot === '') return
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, width, height)
    context.lineWidth = 1
    context.strokeStyle = line
    for (const link of linksOf(nodes, width, height, LINK_DISTANCE)) {
      const from = nodes[link.a]
      const to = nodes[link.b]
      if (from === undefined || to === undefined) continue
      context.globalAlpha = link.strength * LINK_ALPHA
      context.beginPath()
      context.moveTo(from.x * width + shiftX, from.y * height + shiftY)
      context.lineTo(to.x * width + shiftX, to.y * height + shiftY)
      context.stroke()
    }
    context.globalAlpha = NODE_ALPHA
    context.fillStyle = line
    for (const node of nodes) {
      context.beginPath()
      context.arc(node.x * width + shiftX, node.y * height + shiftY, NODE_RADIUS, 0, Math.PI * 2)
      context.fill()
    }
    context.globalAlpha = 1
  }

  function tick(now: number): void {
    frame = 0
    if (!visible || document.hidden) return
    if (frameDue(now, last, FRAME_MS)) {
      nodes = stepNodes(nodes, (now - last) / 1000)
      last = now
      shiftX += (targetX - shiftX) * PARALLAX_EASE
      shiftY += (targetY - shiftY) * PARALLAX_EASE
      draw()
    }
    frame = requestAnimationFrame(tick)
  }

  function resume(): void {
    if (reduced || frame !== 0 || !visible || document.hidden) return
    last = performance.now()
    frame = requestAnimationFrame(tick)
  }

  function onPointer(event: PointerEvent): void {
    targetX = parallaxOffset(event.clientX / Math.max(1, window.innerWidth), PARALLAX_PX)
    targetY = parallaxOffset(event.clientY / Math.max(1, window.innerHeight), PARALLAX_PX)
  }

  measure()
  draw()

  const resize = new ResizeObserver(() => {
    measure()
    draw()
  })
  resize.observe(canvas)

  if (reduced) return () => resize.disconnect()

  const seen = new IntersectionObserver((entries) => {
    visible = entries.some((entry) => entry.isIntersecting)
    resume()
  })
  seen.observe(canvas)
  document.addEventListener('visibilitychange', resume)
  window.addEventListener('pointermove', onPointer, { passive: true })
  resume()

  return () => {
    if (frame !== 0) cancelAnimationFrame(frame)
    frame = 0
    visible = false
    resize.disconnect()
    seen.disconnect()
    document.removeEventListener('visibilitychange', resume)
    window.removeEventListener('pointermove', onPointer)
  }
}
